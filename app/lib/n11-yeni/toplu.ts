// app/lib/n11-yeni/toplu.ts
//
// CNETMOBIL - "N11 (Yeni)" TOPLU CİHAZ EKLEME (N11'e YAZMAZ)
//
// IMEI listesi üç gruba ayrılır:
//   EKLENIR   : aynı varyant N11'de var ve ürün devralınmış -> cihaz ürüne bağlanır (yalnız panel tablosu; N11 adedi artırması ayrı, onaylı adım)
//   YENI_ILAN : aynı varyant N11'de yok -> varyant başına BİR ilan açılır (katalogdan, önizlemeli); aynı varyanttaki diğer IMEI'ler
//               ilan oluşunca otomatik ürüne bağlanır (bkz. ilan.ts / bekleyenleriBagla)
//   ENGEL     : stokta değil, zaten bağlı, ilan açılıyor vb. (nedeniyle birlikte listelenir)

import type { Pool } from "pg";

import { ensureN11YeniTables } from "./anahtar";
import { cihazEkle } from "./ekle";
import { baslikHarfi, bellekEtiketi, garantiEtiketi, gradeEtiketi, modelTemizle, varyantAnahtari, type Varyant } from "./ilan";
import { getN11UrunListe } from "./urunler";

const SINIR = 500;

export type TopluSatir = {
  imei: string;
  durum: "EKLENIR" | "YENI_ILAN" | "ENGEL";
  varyant: Varyant | null;
  urunId: string;
  baslik: string;
  sebep: string;
};

export type TopluUrunGrubu = { urunId: string; baslik: string; imeiler: string[] };
export type TopluYeniGrup = { anahtar: string; varyant: Varyant; imeiler: string[]; gradeBelirsiz: boolean };

export type TopluPlan = {
  satirlar: TopluSatir[];
  urunGruplari: TopluUrunGrubu[];
  yeniGruplar: TopluYeniGrup[];
  ozet: { toplam: number; eklenecek: number; yeniIlan: number; engelli: number; tekrar: number };
};

const text = (value: unknown) => String(value ?? "").trim();

// Satır başına grade yazılabilir: "350000000000001 A" / "350000000000001;B Kalite" (tek başına A/B/C harfi aranır)
export function imeiListesiniAyikla(ham: string): { imeiler: string[]; tekrar: number; gradeler: Record<string, string> } {
  const parcalar: string[] = [];
  const gradeler: Record<string, string> = {};

  for (const satir of ham.split("\n")) {
    const bulunan = satir.split(/[^0-9]+/).filter((parca) => parca.length >= 8);
    const harf = satir.match(/(?:^|[^0-9A-Za-z])([abcABC])(?:$|[^0-9A-Za-z])/);

    for (const parca of bulunan) {
      parcalar.push(parca);

      if (harf && /^[0-9]{15}$/.test(parca)) gradeler[parca] = gradeEtiketi(harf[1]);
    }
  }

  const tekil = Array.from(new Set(parcalar));

  return { imeiler: tekil, tekrar: parcalar.length - tekil.length, gradeler };
}

export async function topluPlan(pool: Pool, imeiler: string[], tekrar = 0, grade: { varsayilan?: string; gradeler?: Record<string, string> } = {}): Promise<TopluPlan> {
  await ensureN11YeniTables(pool);

  const liste = Array.from(new Set(imeiler.map(text).filter(Boolean)));

  if (liste.length === 0) throw new Error("IMEI listesi boş.");
  if (liste.length > SINIR) throw new Error(`Bir seferde en fazla ${SINIR} IMEI işlenebilir.`);

  const gecerliBicim = liste.filter((imei) => /^[0-9]{15}$/.test(imei));

  const [stok, bagli, bekleyen, ilan, urunListesi] = await Promise.all([
    pool.query(
      `SELECT DISTINCT ON (sd.imei) sd.imei, sd.brand, sd.model, sd.memory, sd.color, sd.grade, sd.warranty, sd.status, sd.wing_status
       FROM public.stock_devices sd WHERE sd.imei = ANY($1::text[])
       ORDER BY sd.imei, (sd.wing_status = 'IN_STOCK' AND sd.status = 'AVAILABLE') DESC, sd.id DESC`,
      [gecerliBicim]
    ),
    pool.query(`SELECT imei FROM public.n11_yeni_cihazlar WHERE imei = ANY($1::text[])`, [gecerliBicim]),
    pool.query(`SELECT imei FROM public.n11_yeni_bekleyen WHERE imei = ANY($1::text[]) AND durum IN ('BEKLIYOR', 'BAGLANDI')`, [gecerliBicim]),
    pool.query(`SELECT DISTINCT external_stock_code AS imei FROM public.online_listings WHERE channel = 'N11' AND external_stock_code = ANY($1::text[]) AND COALESCE(quantity, 0) > 0`, [gecerliBicim]),
    getN11UrunListe(pool),
  ]);

  const stokHaritasi = new Map<string, any>(stok.rows.map((row: any) => [String(row.imei), row]));
  const bagliSet = new Set(bagli.rows.map((row: any) => String(row.imei)));
  const bekleyenSet = new Set(bekleyen.rows.map((row: any) => String(row.imei)));
  const ilanSet = new Set(ilan.rows.map((row: any) => String(row.imei)));

  const urunAnahtari = new Map<string, (typeof urunListesi.urunler)[number]>();

  for (const urun of urunListesi.urunler) {
    const anahtar = varyantAnahtari({ marka: urun.marka, model: urun.model, hafiza: urun.hafiza, renk: urun.renk, grade: urun.grade, garanti: urun.garanti });

    if (!urunAnahtari.has(anahtar)) urunAnahtari.set(anahtar, urun);
  }

  const satirlar: TopluSatir[] = [];
  const urunGruplari = new Map<string, TopluUrunGrubu>();
  const yeniGruplar = new Map<string, TopluYeniGrup>();

  for (const imei of liste) {
    const engel = (sebep: string): TopluSatir => ({ imei, durum: "ENGEL", varyant: null, urunId: "", baslik: "", sebep });

    if (!/^[0-9]{15}$/.test(imei)) {
      satirlar.push(engel("IMEI 15 haneli değil."));
      continue;
    }

    const row = stokHaritasi.get(imei);

    if (!row) {
      satirlar.push(engel("Stokta bulunamadı."));
      continue;
    }

    if (text(row.status) !== "AVAILABLE" || text(row.wing_status) !== "IN_STOCK") {
      satirlar.push(engel("Stokta değil (panel AVAILABLE + WingSM IN_STOCK olmalı)."));
      continue;
    }

    if (bagliSet.has(imei)) {
      satirlar.push(engel("Zaten bir N11 ürününe bağlı."));
      continue;
    }

    if (bekleyenSet.has(imei)) {
      satirlar.push(engel("Bu IMEI için ilan zaten açılmış ya da açılıyor."));
      continue;
    }

    if (ilanSet.has(imei)) {
      satirlar.push(engel("Bu IMEI N11'de zaten açık bir ilanın stok kodu."));
      continue;
    }

    const gradeAdi = gradeEtiketi(grade.gradeler?.[imei]) || gradeEtiketi(grade.varsayilan) || gradeEtiketi(row.grade);
    const varyant: Varyant = {
      marka: baslikHarfi(row.brand),
      model: baslikHarfi(modelTemizle(row.model, row.brand)),
      hafiza: bellekEtiketi(row.memory),
      renk: baslikHarfi(row.color),
      grade: gradeAdi,
      garanti: garantiEtiketi(row.warranty),
    };
    const anahtar = varyantAnahtari(varyant);
    const urun = urunAnahtari.get(anahtar);

    if (urun) {
      if (!urun.devralindi) {
        satirlar.push({ imei, durum: "ENGEL", varyant, urunId: urun.urunId, baslik: urun.baslik, sebep: "Varyant N11'de var ama ürün henüz devralınmadı (Ürünler'de 'Mevcut IMEI'leri devral')." });
        continue;
      }

      satirlar.push({ imei, durum: "EKLENIR", varyant, urunId: urun.urunId, baslik: urun.baslik, sebep: "" });

      const grup = urunGruplari.get(urun.urunId) ?? { urunId: urun.urunId, baslik: urun.baslik, imeiler: [] };

      grup.imeiler.push(imei);
      urunGruplari.set(urun.urunId, grup);
      continue;
    }

    satirlar.push({ imei, durum: "YENI_ILAN", varyant, urunId: "", baslik: "", sebep: "" });

    const grup = yeniGruplar.get(anahtar) ?? { anahtar, varyant, imeiler: [], gradeBelirsiz: gradeAdi === "" };

    grup.imeiler.push(imei);
    yeniGruplar.set(anahtar, grup);
  }

  return {
    satirlar,
    urunGruplari: Array.from(urunGruplari.values()).sort((a, b) => a.baslik.localeCompare(b.baslik, "tr")),
    yeniGruplar: Array.from(yeniGruplar.values()).sort((a, b) => `${a.varyant.model} ${a.varyant.renk}`.localeCompare(`${b.varyant.model} ${b.varyant.renk}`, "tr")),
    ozet: {
      toplam: liste.length,
      eklenecek: satirlar.filter((satir) => satir.durum === "EKLENIR").length,
      yeniIlan: satirlar.filter((satir) => satir.durum === "YENI_ILAN").length,
      engelli: satirlar.filter((satir) => satir.durum === "ENGEL").length,
      tekrar,
    },
  };
}

export type TopluEkleSonucu = { eklenen: number; atlanan: { imei: string; sebep: string }[]; urunler: { urunId: string; eklenen: number; hedef: number }[] };

// Mevcut ürünlere toplu ekleme: her ürün için cihazEkle (stok, bağ ve devir kontrolleri orada tekrar yapılır)
export async function topluEkle(pool: Pool, gruplar: { urunId: string; imeiler: string[] }[], kullanici: string): Promise<TopluEkleSonucu> {
  const toplamImei = gruplar.reduce((sum, grup) => sum + grup.imeiler.length, 0);

  if (gruplar.length === 0 || gruplar.length > 200 || toplamImei === 0 || toplamImei > SINIR) throw new Error(`1 ile ${SINIR} arasında IMEI seçilmeli.`);

  const sonuc: TopluEkleSonucu = { eklenen: 0, atlanan: [], urunler: [] };

  for (const grup of gruplar) {
    try {
      const ekle = await cihazEkle(pool, text(grup.urunId), grup.imeiler.slice(0, 100), kullanici);

      sonuc.eklenen += ekle.eklenen.length;
      sonuc.atlanan.push(...ekle.atlanan);
      sonuc.urunler.push({ urunId: grup.urunId, eklenen: ekle.eklenen.length, hedef: ekle.hedef });
    } catch (error) {
      const sebep = error instanceof Error ? error.message : String(error);

      sonuc.atlanan.push(...grup.imeiler.map((imei) => ({ imei, sebep })));
    }
  }

  return sonuc;
}
