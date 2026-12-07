// app/lib/n11-yeni/otomatik.ts
//
// CNETMOBIL - "N11 (Yeni)" Modül 2 / Adım C: OTOMATİK UZLAŞTIRMA MOTORU (varsayılan: SADECE PLAN, N11'e YAZMAZ)
//
// Devralınmış ve satışta olan ürünlerde N11 adedi "olması gereken" adetten FAZLA ise (satılmış/kayıp cihazların
// N11'de açık kalması) bu ürünler aday olur. Satılan cihaz stoktan düştüğü için olması gereken adet kendiliğinden
// azalır; motor farkı yakalar.
//   - Varsayılan (PLAN): her aday için n11_yeni_islemler tablosuna 'PLAN' kaydı yazılır (aynı plan 6 saat içinde tekrar
//     yazılmaz). N11'e HİÇBİR istek atılmaz, stok düşürülmez, ilan kapatılmaz.
//   - YAZ: yalnız N11_YENI_YAZMA=on VE N11_YENI_OTOMATIK=on iken, çalıştırma başına en fazla 5 ürüne kesin adet gönderir.
// Adedi ARTIRMA otomatik yapılmaz (aşırı satış riski); artırma yalnız yönetici onayıyla elle yapılır.

import type { Pool } from "pg";

import { ensureN11YeniTables, islemEkle } from "./anahtar";
import { n11OtomatikAcik, n11UrunDurumuOku } from "./n11api";
import { getN11UrunListe, type N11UrunSatir } from "./urunler";
import { adetPlaniGetir, adetYaz, urunDurumunuYenile } from "./yaz";

const YAZ_LIMITI = 5;
const PLAN_TEKRAR_SAAT = 6;

// Panelin N11 adet kopyası saatlik toplu çekimle gelir (bayat olabilir). Bu işlev her dakika N11'in CANLI adedini okuyup
// kopyayı günceller (N11'e yazmaz): adedi olması gerekenden farklı açık ürünlerin hepsi + diğerlerinin 1/10'u (her ürün ~10 dk'da bir).
const CANLI_FARKLI_LIMIT = 60;
const CANLI_DILIM = 10;
const CANLI_PARALEL = 4;

export type CanliYenileSonuc = { okunan: number; degisen: number; hatalar: number };

export async function canliAdetYenile(pool: Pool): Promise<CanliYenileSonuc> {
  const acik = (await getN11UrunListe(pool)).urunler.filter((urun) => urun.acik && urun.stokKodu);
  const dilim = Math.floor(Date.now() / 60_000) % CANLI_DILIM;
  const secilen = new Map<string, N11UrunSatir>();

  for (const urun of acik.filter((item) => item.n11Adet !== item.hedef).slice(0, CANLI_FARKLI_LIMIT)) secilen.set(urun.urunId, urun);

  [...acik]
    .sort((a, b) => a.urunId.localeCompare(b.urunId))
    .forEach((urun, index) => {
      if (index % CANLI_DILIM === dilim) secilen.set(urun.urunId, urun);
    });

  const kuyruk = Array.from(secilen.values());
  const sonuc: CanliYenileSonuc = { okunan: 0, degisen: 0, hatalar: 0 };

  const isci = async () => {
    for (let urun = kuyruk.shift(); urun; urun = kuyruk.shift()) {
      try {
        if (await urunDurumunuYenile(pool, urun.urunId, urun.stokKodu, null)) sonuc.degisen += 1;
        sonuc.okunan += 1;
      } catch (error) {
        sonuc.hatalar += 1;
        console.error("N11_YENI_CANLI_ADET_ERROR:", urun.urunId, error);
      }
    }
  };

  await Promise.all(Array.from({ length: CANLI_PARALEL }, isci));

  return sonuc;
}

// Otomatik yazmanın TEK güvenli kapısı: N11'in CANLI adedi okunur; okunamazsa yazılmaz. Panel kopyası canlıya eşitlenir,
// plan yeniden hesaplanır ve yalnız N11 adedi olması gerekenden FAZLA ise (düşürme) yazılır. Hiçbir zaman adet artırmaz.
export async function guvenliDusur(pool: Pool, urunId: string, stokKodu: string, kullanici: string): Promise<"YAZILDI" | "GEREKSIZ" | "OKUNAMADI"> {
  const canli = await n11UrunDurumuOku(stokKodu);

  if (!canli) return "OKUNAMADI";

  await urunDurumunuYenile(pool, urunId, stokKodu, canli.quantity).catch((error) => console.error("N11_YENI_GUVENLI_DUSUR_YENILE_ERROR:", error));

  const plan = await adetPlaniGetir(pool, urunId);

  if (!plan || !plan.yazilabilir || plan.n11Adet <= plan.hedef) return "GEREKSIZ";

  await adetYaz(pool, urunId, plan.n11Adet, plan.hedef, kullanici);

  return "YAZILDI";
}

// WingSM satışı yakalanır yakalanmaz (dakikalık zamanlayıcıyı beklemeden): satılan IMEI'lerin bağlı olduğu açık ürünlerde
// N11 adedi olması gerekenden fazlaysa o ürünlere hemen kesin adet gönderilir. Yalnız otomatik yazma açıkken çalışır.
// Önce N11'in canlı adedi okunur; böylece bayat kopya yüzünden adet artırılmaz (yalnız fazlalık düşürülür).
const SATIS_URUN_LIMITI = 30;

export type SatisUzlastirSonuc = { urun: number; yazilan: number; hatalar: string[] };

export async function satilanlariUzlastir(pool: Pool, imeiler: string[], kullanici = "satis"): Promise<SatisUzlastirSonuc> {
  const sonuc: SatisUzlastirSonuc = { urun: 0, yazilan: 0, hatalar: [] };

  if (!n11OtomatikAcik() || imeiler.length === 0) return sonuc;

  await ensureN11YeniTables(pool);

  const bagli = await pool.query(`SELECT DISTINCT urun_id FROM public.n11_yeni_cihazlar WHERE imei = ANY($1::text[])`, [imeiler]);
  const urunIdleri = new Set((bagli.rows as any[]).map((row) => String(row.urun_id)));

  if (urunIdleri.size === 0) return sonuc;

  const adaylar = (await getN11UrunListe(pool)).urunler.filter((urun) => urunIdleri.has(urun.urunId) && urun.acik && urun.devralindi && urun.stokKodu).slice(0, SATIS_URUN_LIMITI);

  sonuc.urun = adaylar.length;

  for (const urun of adaylar) {
    try {
      const durum = await guvenliDusur(pool, urun.urunId, urun.stokKodu, kullanici);

      if (durum === "YAZILDI") sonuc.yazilan += 1;
      else if (durum === "OKUNAMADI") sonuc.hatalar.push(`${urun.urunId}: N11 canlı adedi okunamadı, dakikalık zamanlayıcı tekrar dener.`);
    } catch (error) {
      sonuc.hatalar.push(`${urun.urunId}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  return sonuc;
}

export type OtomatikAday = { urunId: string; baslik: string; stokKodu: string; n11Adet: number; hedef: number; fark: number };

export type OtomatikSonuc = {
  mod: "PLAN" | "YAZ";
  aday: number;
  planlanan: number;
  yazilan: number;
  hatalar: string[];
};

export function otomatikAdaylar(urunler: N11UrunSatir[]): OtomatikAday[] {
  return urunler
    .filter((urun) => urun.acik && urun.devralindi && urun.stokKodu && urun.n11Adet > urun.hedef)
    .map((urun) => ({ urunId: urun.urunId, baslik: urun.baslik, stokKodu: urun.stokKodu, n11Adet: urun.n11Adet, hedef: urun.hedef, fark: urun.n11Adet - urun.hedef }))
    .sort((a, b) => b.fark - a.fark);
}

// Yan etkisiz: yönetici ekranı "otomatik olarak ne yapılırdı" listesini bununla gösterir.
export async function otomatikAdaylariGetir(pool: Pool): Promise<OtomatikAday[]> {
  return otomatikAdaylar((await getN11UrunListe(pool)).urunler);
}

export async function otomatikCalistir(pool: Pool, kullanici = "otomatik"): Promise<OtomatikSonuc> {
  await ensureN11YeniTables(pool);

  const adaylar = await otomatikAdaylariGetir(pool);
  const yaz = n11OtomatikAcik();
  const sonuc: OtomatikSonuc = { mod: yaz ? "YAZ" : "PLAN", aday: adaylar.length, planlanan: 0, yazilan: 0, hatalar: [] };

  if (yaz) {
    for (const aday of adaylar.slice(0, YAZ_LIMITI)) {
      try {
        // Panel kopyası bayat olabilir: canlı adet okunur, yalnız gerçekten fazlaysa düşürülür
        if ((await guvenliDusur(pool, aday.urunId, aday.stokKodu, kullanici)) === "YAZILDI") sonuc.yazilan += 1;
      } catch (error) {
        sonuc.hatalar.push(`${aday.urunId}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }

    return sonuc;
  }

  for (const aday of adaylar) {
    const varMi = await pool.query(
      `SELECT 1 FROM public.n11_yeni_islemler
       WHERE urun_id = $1 AND tur = 'OTOMATIK_PLAN' AND onceki_adet = $2 AND hedef_adet = $3
         AND created_at > now() - make_interval(hours => $4)
       LIMIT 1`,
      [aday.urunId, aday.n11Adet, aday.hedef, PLAN_TEKRAR_SAAT]
    );

    if (varMi.rows.length > 0) continue;

    await islemEkle(pool, {
      urunId: aday.urunId,
      stokKodu: aday.stokKodu,
      onceki: aday.n11Adet,
      hedef: aday.hedef,
      kullanici,
      durum: "PLAN",
      tur: "OTOMATIK_PLAN",
      mesaj: "Otomatik yazma kapalı: N11'e gönderilmedi, yalnız plan kaydedildi.",
    });
    sonuc.planlanan += 1;
  }

  return sonuc;
}
