// app/lib/stok-rapor.ts
//
// CNETMOBIL - Komple stok raporu (SALT OKUNUR): grade dağılımı x yenileme uygunluğu (BTK) x online kanal durumu
//
// Stok = panelde AVAILABLE + WingSM'de IN_STOCK + 15 haneli IMEI (Stok BTK Kontrol ekranıyla aynı).
// Hiçbir yere yazılmaz, Garantili'ye / pazaryerlerine istek atılmaz (BTK sonucu DB'deki son sorgudan, kanal durumu DB'den okunur).

import type { Pool } from "pg";

import { getChannelStatusForImeis, type ImeiKanallari, type KanalKodu } from "./online/channel-status";
import { ensureBtkTable } from "./garantili/btk";

export const GRADE_SIRASI = ["MÜKEMMEL", "ÇOK İYİ", "İYİ", "OUTLET"] as const;
export const KANALLAR: KanalKodu[] = ["N11", "IDEFIX", "IKAS", "GARANTILI"];

export type BtkGrup = "UYGUN" | "UYGUN_DEGIL" | "SORGULANMAMIS";

export type RaporSatir = {
  grade: string;
  depo: string;
  btk: BtkGrup;
  // En az bir kanalda ACIK (satışta)
  onlineAcik: boolean;
  // Açık değil ama en az bir kanalda BEKLIYOR (açılıyor)
  onlineBekliyor: boolean;
  kanal: Record<KanalKodu, boolean>;
};

export type GradeOzet = {
  grade: string;
  toplam: number;
  btk: Record<BtkGrup, number>;
  onlineAcik: number;
  onlineBekliyor: number;
  onlineKapali: number;
  // Yenilemeye uygun ama hiçbir kanalda açık değil (fırsat)
  uygunAmaKapali: number;
  kanal: Record<KanalKodu, number>;
};

export type DepoOzet = { depo: string; toplam: number; uygun: number; uygunDegil: number; sorgulanmamis: number; onlineAcik: number; gradeler: Record<string, number> };

// N11'de satışta görünen ilanların stokla uyumu (adet != cihaz farkını açıklar)
export type N11StokDisi = { imei: string; baslik: string; adet: number; cihazDurumu: string };

// N11 IMEI tutmaz: ilanda tek stok kodu (son girilen IMEI) + adet vardır. IMEI'yi ancak
// stok kodundan ya da ilanın availableImeis listesinden biliriz; adetin geri kalanı IMEI'sizdir.
export type N11Ozet = {
  acikIlan: number;
  acikAdet: number;
  // IMEI'si bilinen adet (stok kodu IMEI ya da availableImeis listesi)
  imeliAdet: number;
  // IMEI'li adetin stok durumu
  imeliStokta: number;
  imeliTalepte: number;
  imeliStokDisi: number;
  imeliKayitsiz: number;
  // IMEI'si bilinmeyen adet (N11 adedi - bilinen IMEI) ve bu adetlerin geldiği ilan sayısı
  imesizAdet: number;
  imesizIlan: number;
  // Stokta olmayıp N11'de açık IMEI'ler (talepte olanlar hariç)
  stokDisiListe: N11StokDisi[];
};

export type StokRapor = {
  n11: N11Ozet | null;
  toplam: number;
  btk: Record<BtkGrup, number>;
  onlineAcik: number;
  onlineBekliyor: number;
  onlineKapali: number;
  uygunAmaKapali: number;
  kanal: Record<KanalKodu, number>;
  gradeler: GradeOzet[];
  depolar: DepoOzet[];
  olusturuldu: string;
};

// "Mükemmel", "MUKEMMEL", " çok iyi " -> MÜKEMMEL / ÇOK İYİ ; bilinmeyen -> DİĞER, boş -> GRADESİZ
export function normalizeGrade(value: unknown): string {
  const text = String(value ?? "").trim().toLocaleUpperCase("tr-TR").replace(/\s+/g, " ");

  if (!text) return "GRADESİZ";

  const ascii = text.replace(/İ/g, "I").replace(/Ü/g, "U").replace(/Ç/g, "C").replace(/Ö/g, "O").replace(/Ş/g, "S").replace(/Ğ/g, "G");

  if (ascii === "MUKEMMEL") return "MÜKEMMEL";
  if (ascii === "COK IYI") return "ÇOK İYİ";
  if (ascii === "IYI") return "İYİ";
  if (ascii === "OUTLET") return "OUTLET";

  return "DİĞER";
}

const emptyBtk = (): Record<BtkGrup, number> => ({ UYGUN: 0, UYGUN_DEGIL: 0, SORGULANMAMIS: 0 });
const emptyKanal = (): Record<KanalKodu, number> => ({ N11: 0, IDEFIX: 0, IKAS: 0, GARANTILI: 0 });

// Saf hesap (test edilebilsin diye DB'den ayrı)
export function buildRapor(rows: RaporSatir[], olusturuldu = new Date().toISOString()): StokRapor {
  const gradeMap = new Map<string, GradeOzet>();
  const depoMap = new Map<string, DepoOzet>();

  const total: StokRapor = {
    n11: null,
    toplam: rows.length,
    btk: emptyBtk(),
    onlineAcik: 0,
    onlineBekliyor: 0,
    onlineKapali: 0,
    uygunAmaKapali: 0,
    kanal: emptyKanal(),
    gradeler: [],
    depolar: [],
    olusturuldu,
  };

  for (const row of rows) {
    let g = gradeMap.get(row.grade);

    if (!g) {
      g = { grade: row.grade, toplam: 0, btk: emptyBtk(), onlineAcik: 0, onlineBekliyor: 0, onlineKapali: 0, uygunAmaKapali: 0, kanal: emptyKanal() };
      gradeMap.set(row.grade, g);
    }

    let d = depoMap.get(row.depo);

    if (!d) {
      d = { depo: row.depo, toplam: 0, uygun: 0, uygunDegil: 0, sorgulanmamis: 0, onlineAcik: 0, gradeler: {} };
      depoMap.set(row.depo, d);
    }

    const kapali = !row.onlineAcik && !row.onlineBekliyor;
    const uygunAmaKapali = row.btk === "UYGUN" && !row.onlineAcik;

    g.toplam += 1;
    g.btk[row.btk] += 1;
    total.btk[row.btk] += 1;

    if (row.onlineAcik) {
      g.onlineAcik += 1;
      total.onlineAcik += 1;
      d.onlineAcik += 1;
    } else if (row.onlineBekliyor) {
      g.onlineBekliyor += 1;
      total.onlineBekliyor += 1;
    } else if (kapali) {
      g.onlineKapali += 1;
      total.onlineKapali += 1;
    }

    if (uygunAmaKapali) {
      g.uygunAmaKapali += 1;
      total.uygunAmaKapali += 1;
    }

    for (const kod of KANALLAR) {
      if (row.kanal[kod]) {
        g.kanal[kod] += 1;
        total.kanal[kod] += 1;
      }
    }

    d.toplam += 1;
    d.gradeler[row.grade] = (d.gradeler[row.grade] ?? 0) + 1;
    if (row.btk === "UYGUN") d.uygun += 1;
    else if (row.btk === "UYGUN_DEGIL") d.uygunDegil += 1;
    else d.sorgulanmamis += 1;
  }

  const gradeRank = (grade: string) => {
    const index = (GRADE_SIRASI as readonly string[]).indexOf(grade);

    return index === -1 ? 50 : index;
  };

  total.gradeler = Array.from(gradeMap.values()).sort((a, b) => gradeRank(a.grade) - gradeRank(b.grade) || a.grade.localeCompare(b.grade, "tr"));
  total.depolar = Array.from(depoMap.values()).sort((a, b) => b.toplam - a.toplam || a.depo.localeCompare(b.depo, "tr"));

  return total;
}

const CHUNK = 2500;

export async function getStokRapor(pool: Pool): Promise<StokRapor> {
  await ensureBtkTable(pool);

  const stock = await pool.query(
    `SELECT d.imei, d.grade, COALESCE(NULLIF(d.current_branch_code, ''), 'BİLİNMİYOR') AS depo, c.durum
     FROM public.stock_devices d
     LEFT JOIN public.garantili_btk_check c ON c.imei = d.imei
     WHERE d.status = 'AVAILABLE' AND d.wing_status = 'IN_STOCK' AND d.imei ~ '^[0-9]{15}$'
     LIMIT 30000`
  );

  const imeis: string[] = stock.rows.map((row: any) => String(row.imei));
  const kanallar: Record<string, ImeiKanallari> = {};

  for (let i = 0; i < imeis.length; i += CHUNK) {
    Object.assign(kanallar, await getChannelStatusForImeis(pool, imeis.slice(i, i + CHUNK)));
  }

  const rows: RaporSatir[] = stock.rows.map((row: any) => {
    const imei = String(row.imei);
    const status = kanallar[imei];
    const durumlar = KANALLAR.map((kod) => status?.[kod]?.durum ?? "YOK");

    return {
      grade: normalizeGrade(row.grade),
      depo: String(row.depo),
      btk: row.durum === "UYGUN" ? "UYGUN" : row.durum === "UYGUN_DEGIL" ? "UYGUN_DEGIL" : "SORGULANMAMIS",
      onlineAcik: durumlar.includes("ACIK"),
      onlineBekliyor: !durumlar.includes("ACIK") && durumlar.includes("BEKLIYOR"),
      kanal: {
        N11: durumlar[0] === "ACIK",
        IDEFIX: durumlar[1] === "ACIK",
        IKAS: durumlar[2] === "ACIK",
        GARANTILI: durumlar[3] === "ACIK",
      },
    };
  });

  const rapor = buildRapor(rows);

  // N11 uyum özeti rapora ek bilgidir; hata verirse rapor yine açılır.
  try {
    rapor.n11 = await getN11Ozet(pool);
  } catch (error) {
    console.error("STOK RAPOR N11 OZET ERROR:", error);
  }

  return rapor;
}

// Online ekranındaki "satışta" tanımıyla aynı: N11 ürün kodu var, SYNCED, Active, On_Sale, adet > 0
const N11_ACIK_WHERE = `
  l.channel = 'N11'
  AND l.external_product_id IS NOT NULL
  AND l.sync_status = 'SYNCED'
  AND UPPER(COALESCE(l.product_status, '')) = 'ACTIVE'
  AND UPPER(COALESCE(l.sale_status, '')) = 'ON_SALE'
  AND COALESCE(l.quantity, 0) > 0
`;

// IMEI bazlı açık adet: availableImeis listesi (varsa) yoksa stok kodu IMEI ise o. Kalan adet IMEI'siz sayılır.
const N11_IMEI_CTE = `
  acik AS (
    SELECT l.id,
           COALESCE(l.quantity, 0)::int AS q,
           l.external_stock_code AS kod,
           COALESCE(NULLIF(l.title, ''), TRIM(CONCAT_WS(' ', l.brand, l.model, l.memory, l.color))) AS baslik,
           CASE WHEN jsonb_typeof(l.raw_data -> 'availableImeis') = 'array' THEN l.raw_data -> 'availableImeis' ELSE '[]'::jsonb END AS liste
    FROM public.online_listings l
    WHERE ${N11_ACIK_WHERE}
  ),
  havuz AS (
    SELECT a.id, x.imei
    FROM acik a, jsonb_array_elements_text(a.liste) AS x(imei)
    WHERE x.imei ~ '^[0-9]{15}$'
  ),
  imeiler AS (
    SELECT id, imei FROM havuz
    UNION
    SELECT a.id, a.kod FROM acik a
    WHERE a.kod ~ '^[0-9]{15}$' AND NOT EXISTS (SELECT 1 FROM havuz h WHERE h.id = a.id)
  ),
  durum AS (
    SELECT i.id, i.imei, d.status, d.wing_status
    FROM imeiler i
    LEFT JOIN LATERAL (
      SELECT sd.status, sd.wing_status
      FROM public.stock_devices sd
      WHERE sd.imei = i.imei
      ORDER BY (sd.status = 'AVAILABLE' AND sd.wing_status = 'IN_STOCK') DESC, sd.id DESC
      LIMIT 1
    ) d ON true
  ),
  bilinen AS (
    SELECT id, count(*)::int AS n FROM imeiler GROUP BY id
  )
`;

export async function getN11Ozet(pool: Pool): Promise<N11Ozet> {
  const ozet = await pool.query(
    `WITH ${N11_IMEI_CTE}
     SELECT
       (SELECT count(*) FROM acik)::int AS acik_ilan,
       (SELECT COALESCE(sum(q), 0) FROM acik)::int AS acik_adet,
       count(*)::int AS imeli,
       (count(*) FILTER (WHERE status = 'AVAILABLE' AND wing_status = 'IN_STOCK'))::int AS stokta,
       (count(*) FILTER (WHERE status = 'REQUESTED'))::int AS talepte,
       (count(*) FILTER (WHERE status IS NULL))::int AS kayitsiz,
       (SELECT COALESCE(sum(GREATEST(a.q - COALESCE(b.n, 0), 0)), 0) FROM acik a LEFT JOIN bilinen b ON b.id = a.id)::int AS imesiz_adet,
       (SELECT count(*) FROM acik a LEFT JOIN bilinen b ON b.id = a.id WHERE a.q > COALESCE(b.n, 0))::int AS imesiz_ilan
     FROM durum`
  );

  const liste = await pool.query(
    `WITH ${N11_IMEI_CTE}
     SELECT du.imei, a.baslik,
            CASE WHEN du.status IS NULL THEN 'stok kaydı yok' ELSE CONCAT_WS(' / ', du.status, du.wing_status) END AS cihaz_durumu
     FROM durum du
     JOIN acik a ON a.id = du.id
     WHERE NOT (du.status = 'AVAILABLE' AND du.wing_status = 'IN_STOCK')
       AND du.status IS DISTINCT FROM 'REQUESTED'
     ORDER BY du.status NULLS FIRST, du.imei
     LIMIT 400`
  );

  const row = ozet.rows[0] ?? {};
  const imeli = Number(row.imeli) || 0;
  const stokta = Number(row.stokta) || 0;
  const talepte = Number(row.talepte) || 0;
  const kayitsiz = Number(row.kayitsiz) || 0;

  return {
    acikIlan: Number(row.acik_ilan) || 0,
    acikAdet: Number(row.acik_adet) || 0,
    imeliAdet: imeli,
    imeliStokta: stokta,
    imeliTalepte: talepte,
    imeliStokDisi: Math.max(0, imeli - stokta - talepte - kayitsiz),
    imeliKayitsiz: kayitsiz,
    imesizAdet: Number(row.imesiz_adet) || 0,
    imesizIlan: Number(row.imesiz_ilan) || 0,
    stokDisiListe: liste.rows.map((r: any) => ({
      imei: String(r.imei),
      baslik: String(r.baslik ?? ''),
      adet: 1,
      cihazDurumu: String(r.cihaz_durumu ?? ''),
    })),
  };
}
