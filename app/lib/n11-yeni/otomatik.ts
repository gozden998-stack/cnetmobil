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

import { ensureN11YeniTables, islemEkle, sonIslemdenBuyana } from "./anahtar";
import { n11OtomatikAcik, n11UrunDurumuOku } from "./n11api";
import { getN11UrunListe, N11_SAYILAN_DURUMLAR, stokDurumHaritasi, type N11UrunSatir } from "./urunler";
import { adetPlaniGetir, adetYaz, urunDurumunuYenile, type AdetPlani } from "./yaz";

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

// WingSM satışı yakalanır yakalanmaz (dakikalık zamanlayıcıyı beklemeden): satılan IMEI'lerin bağlı olduğu ürünlerde N11 adedi
// olması gerekenden fazlaysa o ürünlere hemen kesin adet gönderilir. Yalnız otomatik yazma açıkken çalışır.
// HIZLI YOL: tüm ürün listesi hesaplanmaz; yalnız o ürünün bağlı IMEI'leri okunur (birkaç hafif sorgu), N11'in canlı adedi okunur,
// fazlaysa adet gönderilir ve N11 görevinin sonucu BEKLENMEZ (sonuç dakikalık zamanlayıcıda canlı okumayla doğrulanır).
// Yalnız fazlalık düşürülür; bayat kopya yüzünden adet artırılmaz.
const SATIS_URUN_LIMITI = 30;
const SATIS_PARALEL = 3;

export type SatisUzlastirSonuc = { urun: number; yazilan: number; hatalar: string[] };

// Ürünün "olması gereken" adedi (getN11UrunListe ile aynı kural, tek ürün için). Devralınmamış üründe null.
export async function urunHedefiHafif(pool: Pool, urunId: string): Promise<number | null> {
  const [cihazlar, urun] = await Promise.all([
    pool.query(`SELECT imei FROM public.n11_yeni_cihazlar WHERE urun_id = $1 AND n11_acik = true`, [urunId]),
    pool.query(`SELECT imesiz_adet FROM public.n11_yeni_urunler WHERE urun_id = $1`, [urunId]),
  ]);
  const imeiler = (cihazlar.rows as any[]).map((row) => String(row.imei));
  const toplamKayit = Number((await pool.query(`SELECT count(*)::int AS n FROM public.n11_yeni_cihazlar WHERE urun_id = $1`, [urunId])).rows[0]?.n) || 0;

  if (toplamKayit === 0 && urun.rows.length === 0) return null;

  const atanmis = new Set<string>(
    imeiler.length > 0 ? ((await pool.query(`SELECT imei FROM public.n11_yeni_atamalar WHERE durum = 'ATANDI' AND imei = ANY($1::text[])`, [imeiler])).rows as any[]).map((row) => String(row.imei)) : []
  );
  const harita = await stokDurumHaritasi(pool, imeiler);
  const sayilan = imeiler.filter((imei) => !atanmis.has(imei) && N11_SAYILAN_DURUMLAR.includes(harita.get(imei) ?? "")).length;

  return sayilan + (Number(urun.rows[0]?.imesiz_adet) || 0);
}

async function hizliDusur(pool: Pool, urunId: string, kullanici: string): Promise<"YAZILDI" | "GEREKSIZ" | "OKUNAMADI" | "ATLANDI"> {
  const hedef = await urunHedefiHafif(pool, urunId);

  if (hedef === null) return "ATLANDI";

  const ilan = (
    await pool.query(
      `SELECT external_stock_code AS kod, title FROM public.online_listings WHERE channel = 'N11' AND external_product_id = $1 ORDER BY last_synced_at DESC NULLS LAST, id DESC LIMIT 1`,
      [urunId]
    )
  ).rows[0];
  const stokKodu = String(ilan?.kod ?? "").trim();

  if (!stokKodu) return "ATLANDI";

  const canli = await n11UrunDurumuOku(stokKodu);

  if (!canli) return "OKUNAMADI";

  // Panel kopyasını canlıya eşitle (dakikalık zamanlayıcıyı beklemeden ekran da doğru görünsün)
  await urunDurumunuYenile(pool, urunId, stokKodu, canli.quantity).catch(() => false);

  if (canli.quantity <= hedef || hedef > 1000) return "GEREKSIZ";

  const gecen = await sonIslemdenBuyana(pool, urunId);

  // Aynı ürüne 30 sn içinde ikinci gönderim yapılmaz; dakikalık zamanlayıcı kalanını tamamlar
  if (gecen !== null && gecen < 30) return "ATLANDI";

  const plan: AdetPlani = {
    urunId,
    baslik: String(ilan?.title ?? ""),
    stokKodu,
    n11Adet: canli.quantity,
    hedef,
    fark: canli.quantity - hedef,
    yazilabilir: true,
    sebep: null,
    yazmaAcik: true,
  };

  await adetYaz(pool, urunId, plan.n11Adet, plan.hedef, kullanici, { plan, bekle: false });

  return "YAZILDI";
}

export async function satilanlariUzlastir(pool: Pool, imeiler: string[], kullanici = "satis"): Promise<SatisUzlastirSonuc> {
  const sonuc: SatisUzlastirSonuc = { urun: 0, yazilan: 0, hatalar: [] };

  if (!n11OtomatikAcik() || imeiler.length === 0) return sonuc;

  await ensureN11YeniTables(pool);

  const bagli = await pool.query(`SELECT DISTINCT urun_id FROM public.n11_yeni_cihazlar WHERE imei = ANY($1::text[])`, [imeiler]);
  const kuyruk = Array.from(new Set((bagli.rows as any[]).map((row) => String(row.urun_id)))).slice(0, SATIS_URUN_LIMITI);

  sonuc.urun = kuyruk.length;

  const isci = async () => {
    for (let urunId = kuyruk.shift(); urunId; urunId = kuyruk.shift()) {
      try {
        const durum = await hizliDusur(pool, urunId, kullanici);

        if (durum === "YAZILDI") sonuc.yazilan += 1;
        else if (durum === "OKUNAMADI") sonuc.hatalar.push(`${urunId}: N11 canlı adedi okunamadı, dakikalık zamanlayıcı tekrar dener.`);
      } catch (error) {
        sonuc.hatalar.push(`${urunId}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  };

  await Promise.all(Array.from({ length: SATIS_PARALEL }, isci));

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
