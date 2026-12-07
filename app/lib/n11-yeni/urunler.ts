// app/lib/n11-yeni/urunler.ts
//
// CNETMOBIL - "N11 (Yeni)" 1. PARÇA: N11 ÜRÜNLERİ (SADECE OKUMA)
//
// N11 IMEI tutmaz: bir ürünün (N11 ürün numarası) tek stok kodu (son girilen IMEI) ve bir adedi vardır.
// Bir ürünün üyeleri = o ürün numarasına bağlı tüm 15 haneli IMEI stok kodları (yenileme stok kodu değişince
// eski kayıtları saklar) + ilan içindeki availableImeis listesi. Üyelerin stok durumu stock_devices'tan okunur.
// Bu dosya N11'e HİÇBİR şey yazmaz, veritabanına da yazmaz. Yazma özellikleri sonraki parçalarda gelir.

import type { Pool } from "pg";

import { araDepodakiImeiler } from "../wingsm/ara-depo";
import { bekleyenleriBagla, devralindi, getAnahtarDurumu } from "./anahtar";

export type N11UrunSatir = {
  urunId: string;
  baslik: string;
  marka: string;
  model: string;
  hafiza: string;
  renk: string;
  grade: string;
  garanti: string;
  stokKodu: string;
  fiyat: number | null;
  listeFiyat: number | null;
  // N11'deki adet (son yenilemeden)
  n11Adet: number;
  // N11'de satışta: SYNCED + Active + On_Sale + adet > 0 (Online ekranındaki "Satıştaki ilan" ile aynı)
  acik: boolean;
  urunDurumu: string;
  satisDurumu: string;
  syncDurumu: string;
  sonSenkron: string | null;
  // Bağlı IMEI sayıları (üyeler)
  uye: number;
  stokta: number;
  talepte: number;
  // WingSM ara depoda (transferde) olup hedef adede sayılan cihaz sayısı
  yolda: number;
  imeiler: string[];
  // Ürün devralındı mı (anahtar tabloları dolu) ve N11'de OLMASI GEREKEN adet:
  //   devralındıysa  = açık anahtarlı + stokta/talepte IMEI sayısı + IMEI'siz adet
  //   devralınmadıysa = stoktaki/talepteki bağlı IMEI sayısı
  devralindi: boolean;
  hedef: number;
  aktifStokta: number;
  imesizAdet: number;
};

export type N11UrunOzet = {
  urun: number;
  acik: number;
  kapali: number;
  n11Adet: number;
  stokta: number;
  // N11 adedi hedef adetten farklı olan açık ürünler
  farkliUrun: number;
  devralUrun: number;
  hedef: number;
};

export type N11UrunListe = { urunler: N11UrunSatir[]; ozet: N11UrunOzet };

const num = (value: unknown): number | null => {
  const parsed = Number(value);

  return value === null || value === undefined || !Number.isFinite(parsed) ? null : parsed;
};

const text = (value: unknown) => String(value ?? "").trim();

// N11 adedine sayılan stok durumları: stokta, talepte (depoda) ve WingSM ara depoda (transferde, yolda)
export const N11_SAYILAN_DURUMLAR = ["STOKTA", "TALEPTE", "YOLDA"];

// Panelde kayıp/transfer/diğer görünen ama WingSM 900 ARA DEPO'da bulunan cihazlar "YOLDA" sayılır
const YOLDA_OLABILIR = ["KAYIP", "DIGER", "TRANSFER"];

// Ürünün güncel kaydı: aynı ürün numarasındaki kayıtlardan en son yenilenen
const SON_CTE = `
  son AS (
    SELECT DISTINCT ON (l.external_product_id)
           l.external_product_id AS pid,
           l.title, l.brand, l.model, l.memory, l.color, l.grade, l.warranty,
           l.external_stock_code AS kod,
           l.sale_price, l.list_price,
           COALESCE(l.quantity, 0)::int AS q,
           l.product_status, l.sale_status, l.sync_status, l.last_synced_at
    FROM public.online_listings l
    WHERE l.channel = 'N11' AND l.external_product_id IS NOT NULL
    ORDER BY l.external_product_id, l.last_synced_at DESC NULLS LAST, l.id DESC
  )
`;

// Üyeler: ürün numarasına bağlı tüm IMEI stok kodları + availableImeis listeleri
const UYELER_CTE = `
  uyeler AS (
    SELECT DISTINCT x.pid, x.imei
    FROM (
      SELECT l.external_product_id AS pid, l.external_stock_code AS imei
      FROM public.online_listings l
      WHERE l.channel = 'N11' AND l.external_product_id IS NOT NULL AND l.external_stock_code ~ '^[0-9]{15}$'
      UNION ALL
      SELECT l.external_product_id, e.imei
      FROM public.online_listings l,
           jsonb_array_elements_text(
             CASE WHEN jsonb_typeof(l.raw_data -> 'availableImeis') = 'array' THEN l.raw_data -> 'availableImeis' ELSE '[]'::jsonb END
           ) AS e(imei)
      WHERE l.channel = 'N11' AND l.external_product_id IS NOT NULL AND e.imei ~ '^[0-9]{15}$'
    ) x
  )
`;

// Her IMEI için en uygun stok kaydı (varsa stokta olan, yoksa en yeni)
const DURUM_CTE = `
  durum AS (
    SELECT u.pid, u.imei, d.status, d.wing_status
    FROM uyeler u
    LEFT JOIN LATERAL (
      SELECT sd.status, sd.wing_status
      FROM public.stock_devices sd
      WHERE sd.imei = u.imei
      ORDER BY (sd.wing_status = 'IN_STOCK' AND sd.status IN ('AVAILABLE', 'REQUESTED')) DESC, sd.id DESC
      LIMIT 1
    ) d ON true
  )
`;

export async function getN11UrunListe(pool: Pool): Promise<N11UrunListe> {
  const result = await pool.query(
    `WITH ${SON_CTE}, ${UYELER_CTE}, ${DURUM_CTE},
     ozet AS (
       SELECT pid,
              count(*)::int AS uye,
              (count(*) FILTER (WHERE status = 'AVAILABLE' AND wing_status = 'IN_STOCK'))::int AS stokta,
              (count(*) FILTER (WHERE status = 'REQUESTED' AND wing_status = 'IN_STOCK'))::int AS talepte,
              array_agg(imei ORDER BY imei) AS imeiler
       FROM durum
       GROUP BY pid
     )
     SELECT s.*, COALESCE(o.uye, 0) AS uye, COALESCE(o.stokta, 0) AS stokta, COALESCE(o.talepte, 0) AS talepte,
            COALESCE(o.imeiler, ARRAY[]::text[]) AS imeiler
     FROM son s
     LEFT JOIN ozet o ON o.pid = s.pid
     ORDER BY s.q DESC, s.last_synced_at DESC NULLS LAST`
  );

  const urunler: N11UrunSatir[] = result.rows.map((row: any) => {
    const q = Number(row.q) || 0;
    const acik =
      q > 0 &&
      text(row.sync_status).toUpperCase() === "SYNCED" &&
      text(row.product_status).toUpperCase() === "ACTIVE" &&
      text(row.sale_status).toUpperCase() === "ON_SALE";

    return {
      urunId: text(row.pid),
      baslik: text(row.title) || [row.brand, row.model, row.memory, row.color].map(text).filter(Boolean).join(" "),
      marka: text(row.brand),
      model: text(row.model),
      hafiza: text(row.memory),
      renk: text(row.color),
      grade: text(row.grade),
      garanti: text(row.warranty),
      stokKodu: text(row.kod),
      fiyat: num(row.sale_price),
      listeFiyat: num(row.list_price),
      n11Adet: q,
      acik,
      urunDurumu: text(row.product_status),
      satisDurumu: text(row.sale_status),
      syncDurumu: text(row.sync_status),
      sonSenkron: row.last_synced_at ? new Date(row.last_synced_at).toISOString() : null,
      uye: Number(row.uye) || 0,
      stokta: Number(row.stokta) || 0,
      talepte: Number(row.talepte) || 0,
      yolda: 0,
      imeiler: Array.isArray(row.imeiler) ? row.imeiler.map(text) : [],
      devralindi: false,
      hedef: (Number(row.stokta) || 0) + (Number(row.talepte) || 0),
      aktifStokta: (Number(row.stokta) || 0) + (Number(row.talepte) || 0),
      imesizAdet: 0,
    };
  });

  // Panelden açılıp N11'de oluşmuş yeni ilanları ürüne bağla (hata verirse liste yine açılır)
  await bekleyenleriBagla(pool).catch((error) => console.error("N11_YENI_BEKLEYEN_BAGLA_ERROR:", error));

  // Anahtar tabloları (devralınan ürünler): hedef adet = açık + stokta IMEI + IMEI'siz adet
  const anahtar = await getAnahtarDurumu(pool);
  const stokHarita = await stokDurumHaritasi(pool, Array.from(anahtar.cihazByImei.keys()));

  // Devralınmamış ürünlerde ara depodaki (transferdeki) cihazları da hedef adede ekle
  const devralinmayanImeiler = Array.from(new Set(urunler.filter((urun) => !devralindi(anahtar, urun.urunId)).flatMap((urun) => urun.imeiler)));
  const araDepoda = await araDepodakiImeiler(pool, devralinmayanImeiler);
  const yoldaHarita = araDepoda.size > 0 ? await stokDurumHaritasi(pool, Array.from(araDepoda)) : new Map<string, string>();

  for (const urun of urunler) {
    if (!devralindi(anahtar, urun.urunId)) {
      urun.yolda = urun.imeiler.filter((imei) => yoldaHarita.get(imei) === "YOLDA").length;
      urun.hedef += urun.yolda;
      urun.aktifStokta += urun.yolda;

      continue;
    }

    const kayitli = anahtar.imeilerByUrun.get(urun.urunId) ?? [];
    const sayilanlar = kayitli.filter((imei) => anahtar.cihazByImei.get(imei)?.acik && !anahtar.atanmis.has(imei) && N11_SAYILAN_DURUMLAR.includes(stokHarita.get(imei) ?? ""));
    const aktifStokta = sayilanlar.length;
    const imesiz = anahtar.imesizByUrun.get(urun.urunId) ?? 0;

    urun.devralindi = true;
    urun.aktifStokta = aktifStokta;
    urun.yolda = sayilanlar.filter((imei) => stokHarita.get(imei) === "YOLDA").length;
    urun.imesizAdet = imesiz;
    urun.hedef = aktifStokta + imesiz;
  }

  const ozet: N11UrunOzet = { urun: urunler.length, acik: 0, kapali: 0, n11Adet: 0, stokta: 0, farkliUrun: 0, devralUrun: 0, hedef: 0 };

  for (const urun of urunler) {
    if (urun.acik) {
      ozet.acik += 1;
      ozet.n11Adet += urun.n11Adet;
      ozet.stokta += urun.stokta + urun.talepte;
      ozet.hedef += urun.hedef;

      if (urun.devralindi) ozet.devralUrun += 1;
      if (urun.n11Adet !== urun.hedef) ozet.farkliUrun += 1;
    } else {
      ozet.kapali += 1;
    }
  }

  return { urunler, ozet };
}

// IMEI -> STOKTA | TALEPTE | YOLDA | TRANSFER | SATILDI | KAYIP | KAYITSIZ | DIGER (en uygun stok kaydına göre)
// YOLDA: panelde kayıp/transfer/diğer görünür ama WingSM 900 ARA DEPO'da (transferde) bulunur
export async function stokDurumHaritasi(pool: Pool, imeiler: string[]): Promise<Map<string, string>> {
  const harita = new Map<string, string>();

  if (imeiler.length === 0) return harita;

  const stok = await pool.query(
    `SELECT DISTINCT ON (sd.imei) sd.imei, sd.status, sd.wing_status
     FROM public.stock_devices sd
     WHERE sd.imei = ANY($1::text[])
     ORDER BY sd.imei, (sd.wing_status = 'IN_STOCK' AND sd.status IN ('AVAILABLE', 'REQUESTED')) DESC, sd.id DESC`,
    [imeiler]
  );

  for (const imei of imeiler) harita.set(imei, "KAYITSIZ");

  for (const row of stok.rows as any[]) harita.set(text(row.imei), durumOf(row.status, row.wing_status).durum);

  const yolaAdaylar = imeiler.filter((imei) => YOLDA_OLABILIR.includes(harita.get(imei) ?? ""));

  if (yolaAdaylar.length > 0) {
    const araDepoda = await araDepodakiImeiler(pool, yolaAdaylar);

    for (const imei of araDepoda) harita.set(imei, "YOLDA");
  }

  return harita;
}

// Devir adayları: SATIŞTAKİ ürünler ve her birinin şu an stokta/talepte olan bağlı IMEI'leri
export async function getN11DevralAdaylari(pool: Pool): Promise<{ urunId: string; n11Adet: number; stoktaImeiler: string[] }[]> {
  const liste = await getN11UrunListe(pool);
  const acikUrunler = liste.urunler.filter((urun) => urun.acik);
  const harita = await stokDurumHaritasi(pool, Array.from(new Set(acikUrunler.flatMap((urun) => urun.imeiler))));

  return acikUrunler.map((urun) => ({
    urunId: urun.urunId,
    n11Adet: urun.n11Adet,
    stoktaImeiler: urun.imeiler.filter((imei) => N11_SAYILAN_DURUMLAR.includes(harita.get(imei) ?? "")),
  }));
}

export type N11CihazKaynak = "GUNCEL_KOD" | "ESKI_KOD" | "HAVUZ_LISTESI" | "PANEL";

export type N11CihazSatir = {
  imei: string;
  // STOKTA | TALEPTE | YOLDA | TRANSFER | SATILDI | KAYIP | KAYITSIZ | DIGER
  durum: string;
  durumAciklama: string;
  depo: string;
  marka: string;
  model: string;
  hafiza: string;
  renk: string;
  grade: string;
  pil: string;
  garanti: string;
  // Bu IMEI şu an N11 adedine sayılması gereken bir cihaz mı (stokta/talepte VE anahtarı açık)
  n11Sayilir: boolean;
  // Anahtar tablosunda kayıtlı mı ve anahtarı açık mı (devralınmamış üründe kayıt yoktur)
  kayitli: boolean;
  acik: boolean;
  // Açık bir N11 siparişine atandı (N11 adedi zaten düştü; hedefe sayılmaz)
  atandi: boolean;
  kaynaklar: N11CihazKaynak[];
};

export type N11UrunDetay = {
  urun: N11UrunSatir;
  // Son N11 adet gönderimleri (yeni -> eski); route doldurur
  islemler?: import("./anahtar").N11Islem[];
  plan?: import("./yaz").AdetPlani | null;
  cihazlar: N11CihazSatir[];
  // Bu ürün numarasına ait kayıtlar (güncel + eski stok kodları)
  kayitlar: { stokKodu: string; adet: number; sonSenkron: string | null }[];
};

// Durum kodu -> kısa Türkçe açıklama (sipariş ekranı da kullanır)
export const DURUM_ACIKLAMA: Record<string, string> = {
  STOKTA: "Stokta",
  TALEPTE: "Talepte (depoda)",
  YOLDA: "Ara depoda (transferde)",
  TRANSFER: "Transfer bekliyor",
  SATILDI: "Satıldı",
  KAYIP: "Kayıp / WingSM'de yok",
  KAYITSIZ: "Stok kaydı yok",
  DIGER: "Diğer",
};

function durumOf(status: unknown, wing: unknown): { durum: string; aciklama: string } {
  const s = text(status).toUpperCase();
  const w = text(wing).toUpperCase();

  if (!s) return { durum: "KAYITSIZ", aciklama: "Stok kaydı yok" };
  if (s === "AVAILABLE" && w === "IN_STOCK") return { durum: "STOKTA", aciklama: "Stokta" };
  if (s === "REQUESTED" && w === "IN_STOCK") return { durum: "TALEPTE", aciklama: "Talepte (depoda)" };
  if (s === "TRANSFER_WAITING") return { durum: "TRANSFER", aciklama: "Transfer bekliyor" };
  if (s === "SOLD") return { durum: "SATILDI", aciklama: w === "IN_STOCK" ? "Satılmış (WingSM'de hâlâ stokta görünüyor)" : "Satıldı" };
  if (s === "MISSING") return { durum: "KAYIP", aciklama: "Kayıp / WingSM'de yok" };

  return { durum: "DIGER", aciklama: `${s}${w ? ` / ${w}` : ""}` };
}

export async function getN11UrunDetay(pool: Pool, urunId: string): Promise<N11UrunDetay | null> {
  const id = text(urunId);

  if (!id) return null;

  const liste = await getN11UrunListe(pool);
  const urun = liste.urunler.find((item) => item.urunId === id);

  if (!urun) return null;

  const kayitlarResult = await pool.query(
    `SELECT l.external_stock_code AS kod, COALESCE(l.quantity, 0)::int AS q, l.last_synced_at,
            CASE WHEN jsonb_typeof(l.raw_data -> 'availableImeis') = 'array' THEN l.raw_data -> 'availableImeis' ELSE '[]'::jsonb END AS liste
     FROM public.online_listings l
     WHERE l.channel = 'N11' AND l.external_product_id = $1
     ORDER BY l.last_synced_at DESC NULLS LAST, l.id DESC`,
    [id]
  );

  const kaynaklar = new Map<string, Set<N11CihazKaynak>>();
  const add = (imei: string, kaynak: N11CihazKaynak) => {
    if (!/^\d{15}$/.test(imei)) return;

    const set = kaynaklar.get(imei) ?? new Set<N11CihazKaynak>();

    set.add(kaynak);
    kaynaklar.set(imei, set);
  };

  kayitlarResult.rows.forEach((row: any, index: number) => {
    // İlk satır en son yenilenen = güncel kayıt
    add(text(row.kod), index === 0 ? "GUNCEL_KOD" : "ESKI_KOD");

    for (const imei of Array.isArray(row.liste) ? row.liste : []) add(text(imei), "HAVUZ_LISTESI");
  });

  const cihazlar: N11CihazSatir[] = [];
  const anahtar = await getAnahtarDurumu(pool);

  // Panelden eklenen / devralınan / ilanla bağlanan cihazlar (N11 kayıtlarında görünmeyebilir)
  for (const imei of anahtar.imeilerByUrun.get(id) ?? []) add(imei, "PANEL");

  const imeiler = Array.from(kaynaklar.keys());

  if (imeiler.length > 0) {
    const stok = await pool.query(
      `SELECT DISTINCT ON (sd.imei)
              sd.imei, sd.status, sd.wing_status, sd.current_branch_code,
              sd.brand, sd.model, sd.memory, sd.color, sd.grade, sd.battery_percent, sd.warranty
       FROM public.stock_devices sd
       WHERE sd.imei = ANY($1::text[])
       ORDER BY sd.imei, (sd.wing_status = 'IN_STOCK' AND sd.status IN ('AVAILABLE', 'REQUESTED')) DESC, sd.id DESC`,
      [imeiler]
    );

    const byImei = new Map<string, any>(stok.rows.map((row: any) => [text(row.imei), row]));
    const araDepoda = await araDepodakiImeiler(pool, imeiler);

    for (const imei of imeiler) {
      const row = byImei.get(imei);
      let { durum, aciklama } = durumOf(row?.status, row?.wing_status);

      // Panelde kayıp/transfer/diğer görünen ama WingSM ara depoda olan cihaz = yolda
      if (araDepoda.has(imei) && YOLDA_OLABILIR.includes(durum)) {
        durum = "YOLDA";
        aciklama = DURUM_ACIKLAMA.YOLDA;
      }

      const kayit = anahtar.cihazByImei.get(imei);
      const kayitli = Boolean(kayit && kayit.urunId === id);
      const stokludur = N11_SAYILAN_DURUMLAR.includes(durum);
      const acik = urun.devralindi ? kayitli && kayit!.acik : stokludur;
      const atandi = anahtar.atanmis.has(imei);

      cihazlar.push({
        imei,
        durum,
        durumAciklama: aciklama,
        depo: text(row?.current_branch_code),
        marka: text(row?.brand),
        model: text(row?.model),
        hafiza: text(row?.memory),
        renk: text(row?.color),
        grade: text(row?.grade),
        pil: row?.battery_percent === null || row?.battery_percent === undefined ? "" : `%${row.battery_percent}`,
        garanti: text(row?.warranty),
        n11Sayilir: stokludur && acik && !atandi,
        kayitli,
        acik,
        atandi,
        kaynaklar: Array.from(kaynaklar.get(imei) ?? []),
      });
    }
  }

  // Önce N11'e sayılacaklar, sonra diğerleri
  const sira: Record<string, number> = { STOKTA: 0, TALEPTE: 1, YOLDA: 2, TRANSFER: 3, KAYITSIZ: 4, DIGER: 5, KAYIP: 6, SATILDI: 7 };

  cihazlar.sort((a, b) => (sira[a.durum] ?? 9) - (sira[b.durum] ?? 9) || a.imei.localeCompare(b.imei));

  return {
    urun,
    cihazlar,
    kayitlar: kayitlarResult.rows.map((row: any) => ({
      stokKodu: text(row.kod),
      adet: Number(row.q) || 0,
      sonSenkron: row.last_synced_at ? new Date(row.last_synced_at).toISOString() : null,
    })),
  };
}
