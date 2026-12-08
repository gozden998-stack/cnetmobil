// app/lib/n11-yeni/ilan.ts
//
// CNETMOBIL - "N11 (Yeni)" MODÜL 3 / ADIM B: YENİ N11 İLANI AÇMA (IMEI bazlı, katalogdan, önizlemeli)
//
// Akış: (1) IMEI stoktaki cihazı getirir, marka/model/hafıza/renk/grade/garanti dolar; (2) aynı varyant N11'de zaten varsa
// yeni ilan AÇILMAZ (N11 aynı catalogId'yi aynı satıcıda ikinci kez açtırmaz): cihaz mevcut ürüne eklenir; (3) yoksa N11
// kataloğunda "Yenilenmiş ..." ürünü aranır, kullanıcı seçer (seçim hatırlanır); (4) önizleme; (5) onayla gönder.
// Hızlı yükleme: catalogId ile; başlık, görsel ve özellikleri katalog doldurur. Stok kodu = IMEI, adet 1.
// Kategori, kargo şablonu, hazırlık günü ve KDV mağazanın mevcut ürünlerinden/kanal ayarından okunur.
// Gönderim N11'e YAZAR: yalnız N11_YENI_YAZMA=on iken; ilan N11'de oluşunca IMEI otomatik ürüne bağlanır (bekleyenleriBagla).

import type { Pool } from "pg";

import { bekleyenleriBagla, ensureN11YeniTables, islemEkle, islemGuncelle } from "./anahtar";
import { n11GorevSorgula, n11UrunOlustur, n11YazmaAcik } from "./n11api";
import { soapCagir, xmlBloklar, xmlDeger, xmlKac } from "./n11soap";
import { renkGrubu } from "./renk";
import { getN11UrunListe } from "./urunler";

const norm = (value: unknown) =>
  String(value ?? "")
    .toLocaleLowerCase("tr-TR")
    .replace(/ı/g, "i")
    .replace(/ş/g, "s")
    .replace(/ğ/g, "g")
    .replace(/ü/g, "u")
    .replace(/ö/g, "o")
    .replace(/ç/g, "c")
    .replace(/[^a-z0-9]/g, "");

const text = (value: unknown) => String(value ?? "").trim();

export type Varyant = { marka: string; model: string; hafiza: string; renk: string; grade: string; garanti: string };

// ------------------------------------------------------------ ETİKET STANDARDI (N11 yenilenmiş cihaz başlığı)

export function bellekEtiketi(value: unknown): string {
  const ham = text(value);
  const n = norm(ham);
  let eslesme = n.match(/^(\d+)gb$/);

  if (eslesme) return `${eslesme[1]} GB`;

  eslesme = n.match(/^(\d+)tb$/);

  if (eslesme) return `${eslesme[1]} TB`;

  return ham;
}

export function gradeEtiketi(value: unknown): string {
  const n = norm(value);

  if (/^a(kalite|kalitesi|grade)?$/.test(n)) return "A Kalite";
  if (/^b(kalite|kalitesi|grade)?$/.test(n)) return "B Kalite";
  if (/^c(kalite|kalitesi|grade)?$/.test(n)) return "C Kalite";

  return "";
}

export function garantiEtiketi(value: unknown): string {
  const ham = text(value);
  const n = norm(ham);
  let eslesme = n.match(/^(\d{1,2})ay(garantili)?$/);

  if (eslesme) return `${Number(eslesme[1])} Ay Garantili`;

  eslesme = n.match(/^(\d{1,2})yil(garantili)?$/);

  if (eslesme) return `${Number(eslesme[1]) * 12} Ay Garantili`;

  if (/^\d{1,2}$/.test(n)) return `${Number(n)} Ay Garantili`;

  return ham;
}

// Stoktaki model adı kirli gelebilir ("YENILENMIS SAMSUNG GALAXY S24 FE"): "yenilenmiş" ve marka sözcükleri çıkarılır.
export function modelTemizle(model: unknown, marka: unknown): string {
  const markaN = norm(marka);

  return text(model)
    .split(" ")
    .filter((parca) => parca !== "" && norm(parca) !== "yenilenmis" && !(markaN !== "" && norm(parca) === markaN))
    .join(" ");
}

// Tamamı büyük harfle yazılmış metni N11 başlık biçimine çevirir ("GALAXY S24 FE" -> "Galaxy S24 FE", "SİYAH" -> "Siyah").
// Rakam içeren ya da en çok 2 harfli sözcükler (S24, FE, SE) olduğu gibi kalır; iPhone özel durumdur.
export function baslikHarfi(deger: unknown): string {
  const metin = text(deger);

  if (metin === "" || metin !== metin.toLocaleUpperCase("tr-TR")) return metin;

  return metin
    .split(" ")
    .map((parca) => {
      if (parca === "") return parca;
      if (norm(parca) === "iphone") return "iPhone";
      if (parca.length <= 2 || /[0-9]/.test(parca)) return parca;

      return parca.charAt(0) + parca.slice(1).toLocaleLowerCase("tr-TR");
    })
    .join(" ");
}

export const varyantAnahtari = (v: Varyant) => [v.marka, modelTemizle(v.model, v.marka), bellekEtiketi(v.hafiza), v.renk, gradeEtiketi(v.grade) || v.grade, garantiEtiketi(v.garanti)].map(norm).join("|");

// Renk eş anlamlı grupları renk.ts içinde (yalnız eşleştirmede kullanılır; katalog/ilan anahtarı değişmez)
export { renkGrubu };

export const eslesmeAnahtari = (v: Varyant) => [v.marka, modelTemizle(v.model, v.marka), bellekEtiketi(v.hafiza), renkGrubu(v.renk), gradeEtiketi(v.grade) || v.grade, garantiEtiketi(v.garanti)].map(norm).join("|");

const productMainId = (v: Varyant) =>
  ["CNET", v.marka, modelTemizle(v.model, v.marka), bellekEtiketi(v.hafiza)]
    .map((parca) => norm(parca).toUpperCase())
    .filter(Boolean)
    .join("-")
    .slice(0, 120);

export const ilanBasligi = (v: Varyant) => ["Yenilenmiş", v.marka, modelTemizle(v.model, v.marka), bellekEtiketi(v.hafiza), v.renk, gradeEtiketi(v.grade) || v.grade, garantiEtiketi(v.garanti)].map(text).filter(Boolean).join(" ");

// ------------------------------------------------------------ MAĞAZA VARSAYILANLARI

export type MagazaVarsayilanlari = {
  vatRate: number | null;
  hazirlikGunu: number | null;
  kargoSablonu: string;
  kategoriId: number | null;
  kategoriUrunSayisi: number;
};

export async function magazaVarsayilanlari(pool: Pool): Promise<MagazaVarsayilanlari> {
  const kanal = (
    await pool.query(
      `SELECT c.default_vat_rate, c.default_preparing_day, c.default_shipment_template,
              (SELECT ol.preparing_day FROM public.online_listings ol WHERE ol.channel = 'N11' AND ol.preparing_day IS NOT NULL AND ol.preparing_day > 0 ORDER BY ol.last_synced_at DESC NULLS LAST, ol.updated_at DESC LIMIT 1) AS yedek_hazirlik,
              (SELECT ol.shipment_template FROM public.online_listings ol WHERE ol.channel = 'N11' AND NULLIF(TRIM(ol.shipment_template), '') IS NOT NULL ORDER BY ol.last_synced_at DESC NULLS LAST, ol.updated_at DESC LIMIT 1) AS yedek_sablon
       FROM public.online_channels c WHERE c.channel = 'N11' LIMIT 1`
    )
  ).rows[0];

  const kategori = (
    await pool.query(
      `SELECT category_id, count(*)::int AS adet FROM public.online_listings
       WHERE channel = 'N11' AND category_id IS NOT NULL AND (title ILIKE '%Yenilen%' OR title ILIKE '%Renewed%')
       GROUP BY category_id ORDER BY adet DESC, category_id ASC LIMIT 1`
    )
  ).rows[0];

  const kdv = Number(kanal?.default_vat_rate);
  const hazirlik = Number(kanal?.default_preparing_day) || Number(kanal?.yedek_hazirlik) || 0;
  const kategoriId = Number(kategori?.category_id);

  return {
    vatRate: [0, 1, 10, 20].includes(kdv) && kanal?.default_vat_rate !== null && kanal?.default_vat_rate !== undefined ? kdv : null,
    hazirlikGunu: hazirlik > 0 ? hazirlik : null,
    kargoSablonu: text(kanal?.default_shipment_template) || text(kanal?.yedek_sablon),
    kategoriId: Number.isInteger(kategoriId) && kategoriId > 0 ? kategoriId : null,
    kategoriUrunSayisi: Number(kategori?.adet) || 0,
  };
}

// ------------------------------------------------------------ CİHAZ + VARYANT

export type IlanCihazi = {
  imei: string;
  varyant: Varyant;
  pil: string;
  depo: string;
  // Standart etiketle (A/B/C Kalite) eşleşemeyen stok grade'i: kullanıcı seçmeli
  gradeBelirsiz: boolean;
  ham: { grade: string; garanti: string };
};

export type MevcutUrun = { urunId: string; baslik: string; acik: boolean };

async function stokCihazi(pool: Pool, imei: string) {
  const sonuc = await pool.query(
    `SELECT sd.imei, sd.brand, sd.model, sd.memory, sd.color, sd.grade, sd.warranty, sd.battery_percent, sd.current_branch_code, sd.status, sd.wing_status
     FROM public.stock_devices sd WHERE sd.imei = $1
     ORDER BY (sd.wing_status = 'IN_STOCK' AND sd.status = 'AVAILABLE') DESC, sd.id DESC LIMIT 1`,
    [imei]
  );

  return sonuc.rows[0] as any | undefined;
}

// IMEI'nin yeni ilan için uygun olup olmadığını denetler; uygun değilse nedenini döndürür
async function imeiEngeli(pool: Pool, imei: string): Promise<string | null> {
  const bagli = await pool.query(`SELECT 1 FROM public.n11_yeni_cihazlar WHERE imei = $1 LIMIT 1`, [imei]);

  if (bagli.rows.length > 0) return "Bu IMEI zaten bir N11 ürününe bağlı.";

  const bekleyen = await pool.query(`SELECT durum FROM public.n11_yeni_bekleyen WHERE imei = $1 AND durum IN ('BEKLIYOR', 'BAGLANDI') LIMIT 1`, [imei]);

  if (bekleyen.rows.length > 0) return "Bu IMEI için ilan zaten açılmış ya da açılıyor.";

  const ilan = await pool.query(`SELECT 1 FROM public.online_listings WHERE channel = 'N11' AND external_stock_code = $1 AND COALESCE(quantity, 0) > 0 LIMIT 1`, [imei]);

  if (ilan.rows.length > 0) return "Bu IMEI N11'de zaten açık bir ilanın stok kodu.";

  return null;
}

export async function ilanCihazi(pool: Pool, imei: string): Promise<{ cihaz: IlanCihazi; engel: string | null }> {
  await ensureN11YeniTables(pool);

  if (!/^\d{15}$/.test(imei)) throw new Error("IMEI 15 haneli olmalı.");

  const satir = await stokCihazi(pool, imei);

  if (!satir) throw new Error("Bu IMEI stokta bulunamadı.");

  const stokta = text(satir.status) === "AVAILABLE" && text(satir.wing_status) === "IN_STOCK";
  const grade = gradeEtiketi(satir.grade);

  const cihaz: IlanCihazi = {
    imei,
    varyant: {
      marka: baslikHarfi(satir.brand),
      model: baslikHarfi(modelTemizle(satir.model, satir.brand)),
      hafiza: bellekEtiketi(satir.memory),
      renk: baslikHarfi(satir.color),
      grade,
      garanti: garantiEtiketi(satir.warranty),
    },
    pil: satir.battery_percent === null || satir.battery_percent === undefined ? "" : `%${satir.battery_percent}`,
    depo: text(satir.current_branch_code),
    gradeBelirsiz: grade === "",
    ham: { grade: text(satir.grade), garanti: text(satir.warranty) },
  };

  return { cihaz, engel: stokta ? await imeiEngeli(pool, imei) : "Bu cihaz stokta değil (panel AVAILABLE + WingSM IN_STOCK olmalı)." };
}

// Aynı varyant N11'de zaten varsa onu döndürür (yeni ilan yerine cihaz eklenir)
export async function mevcutVaryant(pool: Pool, v: Varyant): Promise<MevcutUrun | null> {
  const anahtar = eslesmeAnahtari(v);
  const urun = (await getN11UrunListe(pool)).urunler.find((u) => eslesmeAnahtari({ marka: u.marka, model: u.model, hafiza: u.hafiza, renk: u.renk, grade: u.grade, garanti: u.garanti }) === anahtar);

  return urun ? { urunId: urun.urunId, baslik: urun.baslik, acik: urun.acik } : null;
}

// ------------------------------------------------------------ KATALOG ARAMA

export type KatalogAdayi = {
  katalogId: string;
  kategoriId: string;
  baslik: string;
  usc: string;
  // Mağazada başka bir ürün için zaten kullanılıyor (N11 ikinci kez açtırmaz)
  kullanilmis: boolean;
  // Kullanılıyorsa hangi N11 ürünü (cihaz yeni ilan yerine o ürüne eklenebilir)
  mevcutUrun: MevcutUrun | null;
  yenilenmis: boolean;
  // Daha önce bu varyant için seçilmiş
  hatirlanan: boolean;
  eslesme: { model: boolean; hafiza: boolean; renk: boolean; grade: boolean; garanti: boolean };
  puan: number;
};

// Mağazada kullanılan katalog numaraları -> o kataloğu kullanan N11 ürün numarası (en son yenilenen kayıt)
async function kullanilanKataloglar(pool: Pool): Promise<Map<string, string>> {
  const sonuc = await pool.query(
    `SELECT DISTINCT ON (cid) cid AS id, external_product_id AS urun_id
     FROM (
       SELECT COALESCE(NULLIF(raw_data -> 'n11' ->> 'catalogId', ''), NULLIF(raw_data ->> 'selectedCatalogId', '')) AS cid,
              external_product_id, last_synced_at, id
       FROM public.online_listings WHERE channel = 'N11'
     ) k
     WHERE cid IS NOT NULL
     ORDER BY cid, last_synced_at DESC NULLS LAST, id DESC`
  );

  return new Map(sonuc.rows.map((row: any) => [String(row.id ?? ""), String(row.urun_id ?? "")] as [string, string]).filter(([id]) => id !== ""));
}

// Model eşleşmesi kelime bazlı: "Galaxy S24 FE" / "iPhone 11" başlıktaki kelimelerle karşılaştırılır; Pro/Max/Plus/Mini/Ultra/FE gibi
// ayırt edici kelimeler iki tarafta aynı olmalı (iPhone 11 ile iPhone 11 Pro karışmasın). Sıra ve ara sözcükler (5G, Apple) önemsenmez.
const MODEL_AYIRICI = new Set(["pro", "max", "plus", "mini", "ultra", "fe", "se", "lite", "edge", "flip", "fold", "air", "neo"]);

function modelKelimeleri(metin: string): string[] {
  return String(metin ?? "")
    .replace(/[+]/g, " plus ")
    .split(/[\s\-_/()]+/)
    .map((parca) => norm(parca))
    .filter(Boolean);
}

export function katalogModelUyar(model: string, baslik: string): boolean {
  const modelN = norm(model);
  const baslikN = norm(baslik);

  if (modelN === "") return false;

  const modelKel = modelKelimeleri(model);
  const baslikKel = modelKelimeleri(baslik);
  const baslikKumesi = new Set(baslikKel);

  if (modelKel.length > 0 && modelKel.every((kelime) => baslikKumesi.has(kelime))) {
    const ayirici = (kelimeler: string[]) => kelimeler.filter((kelime) => MODEL_AYIRICI.has(kelime)).sort().join(",");

    // Başlıkta fazladan ayırt edici kelime varsa (Pro, Max...) farklı modeldir
    return ayirici(modelKel) === ayirici(baslikKel);
  }

  // Eski davranış: bitişik yazım içinde geçiyorsa uyar (ör. "iphone11" / "S24FE")
  return baslikN.includes(modelN);
}

async function katalogAramasi(basliklar: string[], marka: string, kategoriId: number): Promise<{ katalogId: string; kategoriId: string; baslik: string; usc: string }[]> {
  const isler = [
    ...basliklar.map((baslik) => ({ baslik, marka })),
    // marka filtresi bazen sonucu beklenmedik daraltır: en kapsamlı başlığı markasız da ara
    { baslik: basliklar[0], marka: "" },
  ];

  const sonuclar = await Promise.allSettled(
    isler.map((is) =>
      soapCagir(
        "catalogService",
        "SearchCatalogRequest",
        `<productTitles>${xmlKac(is.baslik)}</productTitles><categoryId>${kategoriId}</categoryId><uscs></uscs><brandName>${xmlKac(is.marka)}</brandName><catalogIds></catalogIds><currentPage>0</currentPage>`
      )
    )
  );

  const tekil = new Map<string, { katalogId: string; kategoriId: string; baslik: string; usc: string }>();
  let basarili = 0;
  let sonHata = "";

  for (const sonuc of sonuclar) {
    if (sonuc.status !== "fulfilled") {
      sonHata = sonuc.reason instanceof Error ? sonuc.reason.message : String(sonuc.reason);
      continue;
    }

    basarili += 1;

    for (const blok of xmlBloklar(sonuc.value, "product")) {
      const katalogId = xmlDeger(blok, "catalogId");
      const baslik = xmlDeger(blok, "productTitle");

      if (!katalogId || !baslik || tekil.has(katalogId)) continue;

      tekil.set(katalogId, { katalogId, kategoriId: xmlDeger(blok, "categoryId"), baslik, usc: xmlDeger(blok, "usc") });
    }
  }

  if (basarili === 0 && sonHata) throw new Error(sonHata);

  return Array.from(tekil.values());
}

export async function katalogAra(pool: Pool, v: Varyant): Promise<{ adaylar: KatalogAdayi[]; kategoriId: number; arananBasliklar: string[] }> {
  await ensureN11YeniTables(pool);

  const varsayilan = await magazaVarsayilanlari(pool);

  if (!varsayilan.kategoriId) throw new Error("Yenilenmiş telefon kategorisi mevcut N11 ürünlerinden bulunamadı.");

  const model = modelTemizle(v.model, v.marka);
  const hafiza = bellekEtiketi(v.hafiza);
  const grade = gradeEtiketi(v.grade) || v.grade;
  const garanti = garantiEtiketi(v.garanti);

  const basliklar = Array.from(
    new Set([
      ["Yenilenmiş", v.marka, model, hafiza, grade, `(${garanti})`, v.renk],
      ["Yenilenmiş", v.marka, model, hafiza, grade, garanti, v.renk],
      ["Yenilenmiş", v.marka, model, hafiza],
      ["Yenilenmiş", v.marka, model, hafiza, v.renk],
    ].map((parcalar) => parcalar.map(text).filter(Boolean).join(" ")))
  );

  const [bulunanlar, kullanilan, hatirlanan, urunListesi] = await Promise.all([
    katalogAramasi(basliklar, v.marka, varsayilan.kategoriId),
    kullanilanKataloglar(pool),
    pool.query(`SELECT katalog_id FROM public.n11_yeni_katalog WHERE anahtar = $1`, [varyantAnahtari(v)]),
    getN11UrunListe(pool).then((liste) => liste.urunler).catch(() => [] as Awaited<ReturnType<typeof getN11UrunListe>>["urunler"]),
  ]);

  const hatirlananId = text(hatirlanan.rows[0]?.katalog_id);
  const modelN = norm(model);
  const hafizaN = norm(hafiza);
  const renkN = norm(v.renk);
  const gradeN = norm(grade);
  const garantiN = norm(garanti).replace(/garantili$/, "");

  const adaylar: KatalogAdayi[] = bulunanlar.map((urun) => {
    const baslikN = norm(urun.baslik);
    const eslesme = {
      model: katalogModelUyar(model, urun.baslik),
      hafiza: hafizaN !== "" && baslikN.includes(hafizaN),
      // Renk eş anlamlıları aynı sayılır (Natural = Naturel Titanyum, Gece Yarısı = Siyah ...)
      renk: renkN !== "" && (baslikN.includes(renkN) || (renkGrubu(v.renk) !== "" && renkGrubu(urun.baslik) === renkGrubu(v.renk))),
      grade: gradeN !== "" && baslikN.includes(gradeN),
      garanti: garantiN !== "" && baslikN.includes(garantiN),
    };
    const yenilenmis = baslikN.includes("yenilen");

    return {
      ...urun,
      kullanilmis: kullanilan.has(urun.katalogId),
      mevcutUrun: (() => {
        const bagli = urunListesi.find((item) => item.urunId === kullanilan.get(urun.katalogId));

        return bagli ? { urunId: bagli.urunId, baslik: bagli.baslik, acik: bagli.acik } : null;
      })(),
      yenilenmis,
      hatirlanan: urun.katalogId === hatirlananId,
      eslesme,
      puan: (yenilenmis ? 10 : -20) + (eslesme.model ? 8 : -8) + (eslesme.hafiza ? 6 : -6) + (eslesme.renk ? 4 : 0) + (eslesme.grade ? 2 : 0) + (eslesme.garanti ? 2 : 0),
    };
  });

  adaylar.sort((a, b) => Number(b.hatirlanan) - Number(a.hatirlanan) || Number(a.kullanilmis) - Number(b.kullanilmis) || b.puan - a.puan || a.baslik.localeCompare(b.baslik, "tr"));

  return { adaylar: adaylar.slice(0, 30), kategoriId: varsayilan.kategoriId, arananBasliklar: basliklar };
}

// ------------------------------------------------------------ ÖNİZLEME VE GÖNDERİM

export type IlanGirdisi = {
  imei: string;
  varyant: Varyant;
  katalogId: string;
  katalogBasligi?: string;
  katalogUsc?: string;
  satis: number;
  liste?: number | null;
  vatRate: number;
  hazirlikGunu: number;
  kargoSablonu: string;
  // Toplu eklemede aynı varyanttan, ilan oluşunca ürüne otomatik bağlanacak diğer IMEI'ler
  ekImeiler?: string[];
};

export type IlanPlani = {
  ekSayisi: number;
  gecerli: boolean;
  hatalar: string[];
  uyarilar: string[];
  baslik: string;
  sku: Record<string, unknown> | null;
  yazmaAcik: boolean;
  mevcut: MevcutUrun | null;
};

// Toplu eklemede ek IMEI'lerden ilan oluşunca ürüne bağlanabilecek olanlar (stokta, hiçbir N11 ürününe bağlı değil, ilan beklemiyor)
async function ekImeiGecerli(pool: Pool, imeiler: string[]): Promise<string[]> {
  const liste = Array.from(new Set(imeiler.map(text).filter((imei) => /^[0-9]{15}$/.test(imei))));

  if (liste.length === 0) return [];

  const sonuc = await pool.query(
    `SELECT DISTINCT sd.imei FROM public.stock_devices sd
     WHERE sd.imei = ANY($1::text[]) AND sd.status = 'AVAILABLE' AND sd.wing_status = 'IN_STOCK'
       AND NOT EXISTS (SELECT 1 FROM public.n11_yeni_cihazlar c WHERE c.imei = sd.imei)
       AND NOT EXISTS (SELECT 1 FROM public.n11_yeni_bekleyen b WHERE b.imei = sd.imei AND b.durum IN ('BEKLIYOR', 'BAGLANDI'))`,
    [liste]
  );

  return sonuc.rows.map((row: any) => String(row.imei));
}

export async function ilanPlani(pool: Pool, girdi: IlanGirdisi): Promise<IlanPlani> {
  await ensureN11YeniTables(pool);

  const hatalar: string[] = [];
  const uyarilar: string[] = [];
  let mevcutUrun: MevcutUrun | null = null;
  const v: Varyant = { marka: text(girdi.varyant?.marka), model: modelTemizle(girdi.varyant?.model, girdi.varyant?.marka), hafiza: bellekEtiketi(girdi.varyant?.hafiza), renk: text(girdi.varyant?.renk), grade: gradeEtiketi(girdi.varyant?.grade) || text(girdi.varyant?.grade), garanti: garantiEtiketi(girdi.varyant?.garanti) };
  const imei = text(girdi.imei);

  if (!/^\d{15}$/.test(imei)) hatalar.push("IMEI 15 haneli olmalı.");
  if (!v.marka || !v.model || !v.hafiza || !v.renk) hatalar.push("Marka, model, hafıza ve renk zorunlu.");
  if (!gradeEtiketi(v.grade)) hatalar.push("Grade A Kalite, B Kalite ya da C Kalite olmalı.");
  if (!/Ay Garantili$/.test(v.garanti)) hatalar.push("Garanti 'N Ay Garantili' biçiminde olmalı (örnek: 12 Ay Garantili).");

  if (hatalar.length === 0) {
    const cihaz = await ilanCihazi(pool, imei).catch((error: Error) => ({ cihaz: null, engel: error.message }));

    if (cihaz.engel) hatalar.push(cihaz.engel);

    const mevcut = await mevcutVaryant(pool, v);

    mevcutUrun = mevcut;

    // Az önce açılan (N11 henüz ürünü oluşturup panele yansıtmamış) aynı varyant: ikinci ilan açılmaz
    if (!mevcut) {
      const acilan = await pool.query(`SELECT imei FROM public.n11_yeni_bekleyen WHERE durum IN ('BEKLIYOR', 'BAGLANDI') AND urun_adi = $1 AND imei <> $2 LIMIT 1`, [ilanBasligi(v), imei]);

      if (acilan.rows.length > 0) hatalar.push(`Bu varyant için ilan zaten açılıyor (IMEI ${String(acilan.rows[0].imei)}). N11 ürünü oluşunca bu cihazı o ürüne ekle (ürün listede görününce IMEI bağla / Toplu cihaz ekle).`);
    }

    if (mevcut) hatalar.push(`Bu varyant N11'de zaten var ("${mevcut.baslik}"). N11 aynı katalog ürününü ikinci kez açtırmaz: cihazı o ürüne ekle.`);
  }

  const katalogId = Number(girdi.katalogId);
  const satis = Math.round(Number(girdi.satis) * 100) / 100;
  const liste = girdi.liste && Number(girdi.liste) > 0 ? Math.round(Number(girdi.liste) * 100) / 100 : satis;
  const varsayilan = await magazaVarsayilanlari(pool);

  if (!Number.isInteger(katalogId) || katalogId <= 0) hatalar.push("Katalog ürünü seçilmedi.");
  else if ((await kullanilanKataloglar(pool)).has(String(katalogId))) hatalar.push("Bu katalog ürünü mağazada başka bir ürün için zaten kullanılıyor.");

  if (!varsayilan.kategoriId) hatalar.push("Yenilenmiş telefon kategorisi bulunamadı.");
  if (!Number.isFinite(satis) || satis <= 0 || satis > 1_000_000) hatalar.push("Satış fiyatı geçersiz.");
  if (liste < satis) hatalar.push("Liste fiyatı satış fiyatından düşük olamaz.");
  if (![0, 1, 10, 20].includes(Number(girdi.vatRate))) hatalar.push("KDV oranı 0, 1, 10 ya da 20 olmalı.");
  if (!Number.isInteger(Number(girdi.hazirlikGunu)) || Number(girdi.hazirlikGunu) < 1 || Number(girdi.hazirlikGunu) > 30) hatalar.push("Hazırlık günü 1 ile 30 arasında olmalı.");
  if (!text(girdi.kargoSablonu)) hatalar.push("Kargo şablonu boş olamaz.");

  const ekIstenen = Array.from(new Set((girdi.ekImeiler ?? []).map(text).filter((e) => e !== "" && e !== imei)));
  const ekGecerli = ekIstenen.length > 0 ? await ekImeiGecerli(pool, ekIstenen) : [];

  if (ekIstenen.length > ekGecerli.length) uyarilar.push(`${ekIstenen.length - ekGecerli.length} ek IMEI stokta değil ya da başka ürüne bağlı; ilan oluşunca bağlanmayacak.`);

  const ilanBasligiMetni = ilanBasligi(v);

  if (hatalar.length === 0 && varsayilan.kargoSablonu && text(girdi.kargoSablonu) !== varsayilan.kargoSablonu) uyarilar.push(`Kargo şablonu mağaza varsayılanından (${varsayilan.kargoSablonu}) farklı.`);
  if (hatalar.length === 0 && varsayilan.vatRate !== null && Number(girdi.vatRate) !== varsayilan.vatRate) uyarilar.push(`KDV oranı mağaza varsayılanından (%${varsayilan.vatRate}) farklı.`);

  const sku =
    hatalar.length === 0 && varsayilan.kategoriId
      ? {
          description: ilanBasligiMetni,
          categoryId: varsayilan.kategoriId,
          productMainId: productMainId(v),
          preparingDay: Number(girdi.hazirlikGunu),
          shipmentTemplate: text(girdi.kargoSablonu),
          maxPurchaseQuantity: 1,
          stockCode: imei,
          catalogId: katalogId,
          barcode: null,
          quantity: 1,
          images: [],
          attributes: [],
          salePrice: satis,
          listPrice: liste,
          vatRate: Number(girdi.vatRate),
        }
      : null;

  return { ekSayisi: ekGecerli.length, gecerli: hatalar.length === 0, hatalar, uyarilar, baslik: ilanBasligiMetni, sku, yazmaAcik: n11YazmaAcik(), mevcut: mevcutUrun };
}

export type IlanAcSonucu = { taskId: string; baslik: string };

export async function ilanAc(pool: Pool, girdi: IlanGirdisi, kullanici: string): Promise<IlanAcSonucu> {
  if (!n11YazmaAcik()) throw new Error("N11'e yazma kapalı (açmak için N11_YENI_YAZMA=on gerekir).");

  const plan = await ilanPlani(pool, girdi);

  if (!plan.gecerli || !plan.sku) throw new Error(plan.hatalar.join(" "));

  const imei = text(girdi.imei);
  const islemId = await islemEkle(pool, { urunId: `ilan:${imei}`, stokKodu: imei, onceki: 0, hedef: 1, kullanici, tur: "ILAN_AC", mesaj: `${plan.baslik} · katalog ${girdi.katalogId} · satış ${plan.sku.salePrice}` });

  try {
    const sonuc = await n11UrunOlustur(plan.sku);

    if (sonuc.taskStatus === "REJECT") {
      const mesaj = sonuc.reasons.length ? sonuc.reasons.map(String).join(" | ") : "N11 ürün oluşturmayı reddetti.";

      await islemGuncelle(pool, islemId, "REDDEDILDI", sonuc.taskId, mesaj);

      throw new Error(mesaj);
    }

    if (sonuc.taskStatus !== "IN_QUEUE" || !sonuc.taskId) {
      const mesaj = `N11 beklenmeyen cevap döndürdü: ${sonuc.taskStatus || "durum yok"}`;

      await islemGuncelle(pool, islemId, "HATA", sonuc.taskId, mesaj);

      throw new Error(mesaj);
    }

    await islemGuncelle(pool, islemId, "GONDERILDI", sonuc.taskId, null);

    const ekler = await ekImeiGecerli(pool, (girdi.ekImeiler ?? []).filter((e) => text(e) !== imei));

    await pool.query(
      `INSERT INTO public.n11_yeni_bekleyen (imei, task_id, katalog_id, urun_adi, durum, created_by, ek_imeiler) VALUES ($1, $2, $3, $4, 'BEKLIYOR', $5, $6)
       ON CONFLICT (imei) DO UPDATE SET task_id = EXCLUDED.task_id, katalog_id = EXCLUDED.katalog_id, urun_adi = EXCLUDED.urun_adi, durum = 'BEKLIYOR', mesaj = NULL, urun_id = NULL, ek_imeiler = EXCLUDED.ek_imeiler, updated_at = now()`,
      [imei, sonuc.taskId, text(girdi.katalogId), plan.baslik, kullanici, ekler]
    );

    // Seçilen katalog bu varyant için hatırlanır (sonraki aramada ilk sırada çıkar)
    const v = girdi.varyant;

    await pool
      .query(
        `INSERT INTO public.n11_yeni_katalog (anahtar, katalog_id, kategori_id, baslik, usc) VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (anahtar) DO UPDATE SET katalog_id = EXCLUDED.katalog_id, kategori_id = EXCLUDED.kategori_id, baslik = EXCLUDED.baslik, usc = EXCLUDED.usc`,
        [varyantAnahtari({ marka: text(v.marka), model: text(v.model), hafiza: text(v.hafiza), renk: text(v.renk), grade: text(v.grade), garanti: text(v.garanti) }), text(girdi.katalogId), String(plan.sku.categoryId), text(girdi.katalogBasligi), text(girdi.katalogUsc)]
      )
      .catch(() => undefined);

    return { taskId: sonuc.taskId, baslik: plan.baslik };
  } catch (error) {
    const mesaj = error instanceof Error ? error.message : String(error);

    await pool.query(`UPDATE public.n11_yeni_islemler SET durum = 'HATA', mesaj = $2 WHERE id = $1 AND durum = 'GONDERILIYOR'`, [islemId, mesaj.slice(0, 1000)]).catch(() => undefined);

    throw error;
  }
}

// ------------------------------------------------------------ AÇILAN İLANLAR

export type BekleyenIlan = { imei: string; taskId: string; baslik: string; durum: string; urunId: string; mesaj: string; tarih: string };

// Son açılan ilanlar; sorgula=true ise bekleyenlerin N11 görev sonucu sorgulanır (OKUR) ve hata varsa kaydedilir
export async function acilanIlanlar(pool: Pool, sorgula = false): Promise<BekleyenIlan[]> {
  await ensureN11YeniTables(pool);

  // N11'de oluşmuş (online_listings'e düşmüş) ilanları ürüne bağla; ürün listesi açılmasa da durum güncellensin
  await bekleyenleriBagla(pool).catch((error) => console.error("N11_YENI_BEKLEYEN_BAGLA_ERROR:", error));

  if (sorgula) {
    const bekleyen = await pool.query(`SELECT imei, task_id FROM public.n11_yeni_bekleyen WHERE durum = 'BEKLIYOR' AND task_id IS NOT NULL ORDER BY created_at DESC LIMIT 5`);

    for (const row of bekleyen.rows as any[]) {
      try {
        const detay = await n11GorevSorgula(String(row.task_id));
        const satir = detay.satirlar.find((item) => item.stokKodu === String(row.imei)) ?? detay.satirlar[0];

        // "1 sku işlenmeye alındı" N11'in sıraya alma bilgisidir, hata değildir: kayıt bekliyor kalır
        const nedenMetni = (satir?.nedenler ?? []).join(" | ").toLocaleLowerCase("tr-TR");
        const sirada = nedenMetni.includes("işlenmeye alındı");

        if (satir && satir.durum && satir.durum !== "SUCCESS" && !sirada) {
          await pool.query(`UPDATE public.n11_yeni_bekleyen SET durum = 'HATA', mesaj = $2, updated_at = now() WHERE imei = $1 AND durum = 'BEKLIYOR'`, [row.imei, satir.nedenler.join(" | ").slice(0, 800) || satir.durum]);
        }
      } catch {
        // sorgu başarısızsa kayıt bekliyor kalır
      }
    }
  }

  const sonuc = await pool.query(`SELECT imei, task_id, urun_adi, durum, urun_id, mesaj, created_at FROM public.n11_yeni_bekleyen ORDER BY created_at DESC LIMIT 30`);

  return sonuc.rows.map((row: any) => ({
    imei: String(row.imei),
    taskId: String(row.task_id ?? ""),
    baslik: String(row.urun_adi ?? ""),
    durum: String(row.durum),
    urunId: String(row.urun_id ?? ""),
    mesaj: String(row.mesaj ?? ""),
    tarih: new Date(row.created_at).toISOString(),
  }));
}
