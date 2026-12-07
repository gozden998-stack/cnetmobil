// app/lib/wingsm/ara-depo.ts
//
// CNETMOBIL - WingSM "900 ARA DEPO" (transferde / yolda olan cihazlar)
//
// WingSM'de mağazalar arası transfer ara depodan (900) geçer. Panel yalnızca 6 mağaza deposunu okuduğu
// için ara depodaki cihaz panelde "REQUESTED / MISSING" görünüp N11 "olması gereken" adedinden düşüyordu.
// Bu dosya ara depodaki IMEI'leri ayrı bir tabloda tutar; cihazın stok durumunu (stock_devices) DEĞİŞTİRMEZ.
// Tablo yalnızca N11 (Yeni) ekranında "Yolda" durumunu ve hedef adedini hesaplamak için okunur.
// WingSM'e hiçbir şey yazılmaz.

import type { Pool } from "pg";

export const ARA_DEPO_KODU = "900";

// Kayıt bu süreden eskiyse yok sayılır (senkron durursa eski veri cihazı sonsuza kadar "yolda" göstermesin)
export const ARA_DEPO_GECERLILIK_DK = 30;

export type AraDepoKayit = { imei: string; productCode: string };

const text = (value: unknown) => String(value ?? "").trim();

function imeiGecerli(value: unknown) {
  return /^[0-9]{14,16}$/.test(text(value));
}

// Ürün detayındaki listSeri satırlarından, ara depoda (900) stoğu olan geçerli IMEI'leri çıkarır (saf fonksiyon)
export function araDepoSeriAyikla(listSeri: unknown): string[] {
  if (!Array.isArray(listSeri)) return [];

  const sonuc = new Set<string>();

  for (const satir of listSeri) {
    if (text((satir as any)?.DepoKod) !== ARA_DEPO_KODU) continue;

    const miktar = Number((satir as any)?.StokMiktar);

    if (!Number.isFinite(miktar) || miktar <= 0) continue;

    const imei = text((satir as any)?.SeriNo);

    if (imeiGecerli(imei)) sonuc.add(imei);
  }

  return Array.from(sonuc);
}

let tabloHazir = false;

export async function araDepoTablosunuHazirla(pool: Pool) {
  if (tabloHazir) return;

  await pool.query(`
    CREATE TABLE IF NOT EXISTS public.wingsm_ara_depo_cihazlar (
      imei TEXT PRIMARY KEY,
      product_code TEXT,
      first_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      seen_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);

  tabloHazir = true;
}

// Bir senkron turunda ara depoda görülen IMEI'leri kaydeder.
// tamOkundu = ara depo listesi ve ilgili tüm ürün detayları hatasız okundu -> bu turda görünmeyenler silinir.
// Eksik okumada silme yapılmaz (okuma hatası yüzünden "yoldaki" cihazlar kaybolmasın); süre aşımı zaten korur.
export async function araDepoKaydet(pool: Pool, kayitlar: AraDepoKayit[], tamOkundu: boolean) {
  await araDepoTablosunuHazirla(pool);

  const benzersiz = new Map<string, string>();

  for (const kayit of kayitlar) {
    if (imeiGecerli(kayit.imei)) benzersiz.set(text(kayit.imei), text(kayit.productCode));
  }

  const baslangic = new Date();

  if (benzersiz.size > 0) {
    await pool.query(
      `INSERT INTO public.wingsm_ara_depo_cihazlar (imei, product_code, first_seen_at, seen_at)
       SELECT x.imei, x.product_code, $3::timestamptz, $3::timestamptz
       FROM unnest($1::text[], $2::text[]) AS x(imei, product_code)
       ON CONFLICT (imei) DO UPDATE SET product_code = EXCLUDED.product_code, seen_at = EXCLUDED.seen_at`,
      [Array.from(benzersiz.keys()), Array.from(benzersiz.values()), baslangic.toISOString()]
    );
  }

  let silinen = 0;

  if (tamOkundu) {
    const sonuc = await pool.query(`DELETE FROM public.wingsm_ara_depo_cihazlar WHERE seen_at < $1::timestamptz`, [baslangic.toISOString()]);

    silinen = sonuc.rowCount ?? 0;
  }

  return { kaydedilen: benzersiz.size, silinen };
}

// Şu an ara depoda olduğu bilinen (süresi dolmamış) IMEI'ler. Tablo yoksa veya hata olursa boş küme döner:
// bu özellik hiçbir zaman N11 ekranını / siparişi bozmamalı.
export async function araDepodakiImeiler(pool: Pool, imeiler: string[]): Promise<Set<string>> {
  const sonuc = new Set<string>();

  if (imeiler.length === 0) return sonuc;

  try {
    await araDepoTablosunuHazirla(pool);

    const satirlar = await pool.query(
      `SELECT imei FROM public.wingsm_ara_depo_cihazlar
       WHERE imei = ANY($1::text[]) AND seen_at > now() - ($2::int * interval '1 minute')`,
      [imeiler, ARA_DEPO_GECERLILIK_DK]
    );

    for (const satir of satirlar.rows as any[]) sonuc.add(text(satir.imei));
  } catch (error) {
    console.error("WINGSM_ARA_DEPO_OKU_ERROR:", error);
  }

  return sonuc;
}
