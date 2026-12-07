// app/lib/n11-yeni/ekle.ts
//
// CNETMOBIL - "N11 (Yeni)" MODÜL 3 / ADIM A: MEVCUT N11 ÜRÜNÜNE CİHAZ EKLEME (N11'e YAZMAZ)
//
// Stokta olan bir IMEI, aynı ürün olan mevcut bir N11 ürününe bağlanır: panelin n11_yeni_cihazlar tablosuna anahtarı
// açık olarak kaydedilir. "Olması gereken" adet 1 artar; N11'deki adedi artırmak ayrı, onaylı bir adımdır
// ("N11 adedini X yap", varsayılan kapalı). N11 aynı ürünü farklı IMEI ile görünce stok kodunu değiştirip adedi artırdığı
// için yeni ilan açılmaz. HENÜZ N11'de olmayan yeni bir ürünü açmak bu adımda YOKTUR (N11 panelinden bir kez açılır).
// IMEI'nin stokta (panel AVAILABLE + WingSM IN_STOCK) olması gerekir; stok girişi WingSM'den gelir.

import type { Pool } from "pg";

import { ensureN11YeniTables, imesizAdetKaydet, mevcutlariDevral } from "./anahtar";
import { getN11DevralAdaylari, getN11UrunListe } from "./urunler";

export type EklenebilirCihaz = {
  imei: string;
  marka: string;
  model: string;
  hafiza: string;
  renk: string;
  grade: string;
  garanti: string;
  pil: string;
  depo: string;
  // Ürünle model/hafıza örtüşüyor mu (öneri sıralaması)
  oneri: boolean;
};

const normal = (value: unknown) =>
  String(value ?? "")
    .toLocaleLowerCase("tr-TR")
    .replace(/ı/g, "i")
    .replace(/[^a-z0-9]/g, "");

async function stoktakiler(pool: Pool, imeiler?: string[]) {
  const sonuc = await pool.query(
    `SELECT sd.imei, sd.brand, sd.model, sd.memory, sd.color, sd.grade, sd.warranty, sd.battery_percent, sd.current_branch_code
     FROM public.stock_devices sd
     WHERE sd.status = 'AVAILABLE' AND sd.wing_status = 'IN_STOCK' AND sd.imei ~ '^[0-9]{15}$'
       AND NOT EXISTS (SELECT 1 FROM public.n11_yeni_cihazlar c WHERE c.imei = sd.imei)
       ${imeiler ? "AND sd.imei = ANY($1::text[])" : ""}
     ORDER BY sd.model, sd.memory, sd.color, sd.imei
     ${imeiler ? "" : "LIMIT 3000"}`,
    imeiler ? [imeiler] : []
  );

  return sonuc.rows as any[];
}

export async function eklenebilirCihazlar(pool: Pool, urunId: string): Promise<EklenebilirCihaz[]> {
  await ensureN11YeniTables(pool);

  const urun = (await getN11UrunListe(pool)).urunler.find((item) => item.urunId === urunId);

  if (!urun) throw new Error("Bu N11 ürünü bulunamadı.");

  const baslik = normal(`${urun.baslik} ${urun.model}`);
  const hafiza = normal(urun.hafiza).replace(/gb$/, "");
  const renk = normal(urun.renk);

  const adaylar = (await stoktakiler(pool)).map((row) => {
    const model = normal(row.model);
    const bellek = normal(row.memory).replace(/gb$/, "");
    // Üründe model bilgisi varsa birebir eşleşme (iPhone 13 / iPhone 13 Pro karışmasın); yoksa başlıkta geçmesi yeterli
    const urunModel = normal(urun.model);
    const modelUyar = model.length >= 3 && (urunModel ? model === urunModel : baslik.includes(model));
    const hafizaUyar = !hafiza || !bellek || hafiza === bellek;

    return {
      cihaz: {
        imei: String(row.imei),
        marka: String(row.brand ?? ""),
        model: String(row.model ?? ""),
        hafiza: String(row.memory ?? ""),
        renk: String(row.color ?? ""),
        grade: String(row.grade ?? ""),
        garanti: String(row.warranty ?? ""),
        pil: row.battery_percent === null || row.battery_percent === undefined ? "" : `%${row.battery_percent}`,
        depo: String(row.current_branch_code ?? ""),
        oneri: modelUyar && hafizaUyar,
      } as EklenebilirCihaz,
      renkUyar: renk !== "" && normal(row.color) === renk,
    };
  });

  return adaylar
    .filter((aday) => aday.cihaz.oneri)
    .sort((a, b) => Number(b.renkUyar) - Number(a.renkUyar) || a.cihaz.imei.localeCompare(b.cihaz.imei))
    .slice(0, 300)
    .map((aday) => aday.cihaz);
}

export type EkleSonucu = { eklenen: string[]; atlanan: { imei: string; sebep: string }[]; hedef: number };

export async function cihazEkle(pool: Pool, urunId: string, imeiler: string[], kullanici: string): Promise<EkleSonucu> {
  await ensureN11YeniTables(pool);

  const temiz = Array.from(new Set(imeiler.map((imei) => String(imei).trim()).filter(Boolean)));

  if (temiz.length === 0 || temiz.length > 100) throw new Error("1 ile 100 arasında IMEI seç.");

  let liste = await getN11UrunListe(pool);
  let urun = liste.urunler.find((item) => item.urunId === urunId);

  if (!urun) throw new Error("Bu N11 ürünü bulunamadı.");

  // Ürün henüz devralınmadıysa önce kendiliğinden devralınır (panel kaydı; N11'e yazmaz)
  if (!urun.devralindi) {
    const aday = (await getN11DevralAdaylari(pool)).find((item) => item.urunId === urunId) ?? { urunId, n11Adet: urun.n11Adet, stoktaImeiler: [] as string[] };

    await mevcutlariDevral(pool, [aday], kullanici);
    liste = await getN11UrunListe(pool);
    urun = liste.urunler.find((item) => item.urunId === urunId);

    if (!urun?.devralindi) throw new Error("Ürün devralınamadı.");
  }

  const gecerli = temiz.filter((imei) => /^\d{15}$/.test(imei));
  const stokta = new Set((await stoktakiler(pool, gecerli)).map((row) => String(row.imei)));
  const sonuc: EkleSonucu = { eklenen: [], atlanan: [], hedef: urun.hedef };

  for (const imei of temiz) {
    if (!/^\d{15}$/.test(imei)) {
      sonuc.atlanan.push({ imei, sebep: "IMEI 15 haneli olmalı." });
      continue;
    }

    if (!stokta.has(imei)) {
      sonuc.atlanan.push({ imei, sebep: "Stokta değil ya da başka bir N11 ürününe zaten bağlı." });
      continue;
    }

    const kayit = await pool.query(
      `INSERT INTO public.n11_yeni_cihazlar (imei, urun_id, n11_acik, kaynak, updated_by) VALUES ($1, $2, true, 'EKLE', $3) ON CONFLICT (imei) DO NOTHING`,
      [imei, urunId, kullanici]
    );

    if (kayit.rowCount) sonuc.eklenen.push(imei);
    else sonuc.atlanan.push({ imei, sebep: "Zaten bir N11 ürününe bağlı." });
  }

  sonuc.hedef = urun.hedef + sonuc.eklenen.length;

  return sonuc;
}

export type BaglaSonucu = { baglanan: string[]; atlanan: { imei: string; sebep: string }[]; imesizAdet: number; hedef: number };

// IMEI'siz adetleri gerçek IMEI'lere bağlar: seçilen stoklu IMEI'ler ürüne bağlanır ve IMEI'siz adet o kadar azalır.
// "Olması gereken" adet DEĞİŞMEZ (açık IMEI +k, IMEI'siz adet -k). N11'e ve WingSM'e hiçbir şey yazılmaz.
export async function cihazBagla(pool: Pool, urunId: string, imeiler: string[], kullanici: string): Promise<BaglaSonucu> {
  await ensureN11YeniTables(pool);

  const temiz = Array.from(new Set(imeiler.map((imei) => String(imei).trim()).filter(Boolean)));

  if (temiz.length === 0 || temiz.length > 100) throw new Error("1 ile 100 arasında IMEI seç.");

  const urun = (await getN11UrunListe(pool)).urunler.find((item) => item.urunId === urunId);

  if (!urun) throw new Error("Bu N11 ürünü bulunamadı.");
  if (!urun.devralindi) throw new Error("Bu ürün henüz devralınmadı. Önce ürünler listesinde 'Mevcut IMEI'leri devral' işlemini yap.");
  if (urun.imesizAdet <= 0) throw new Error("Bu ürünün IMEI'siz adedi yok.");
  if (temiz.length > urun.imesizAdet) throw new Error(`IMEI'siz adet ${urun.imesizAdet}; en fazla ${urun.imesizAdet} IMEI bağlanabilir (${temiz.length} seçildi).`);

  const sonuc = await cihazEkle(pool, urunId, temiz, kullanici);
  const kalan = Math.max(0, urun.imesizAdet - sonuc.eklenen.length);

  if (sonuc.eklenen.length > 0) await imesizAdetKaydet(pool, urunId, kalan, kullanici);

  return { baglanan: sonuc.eklenen, atlanan: sonuc.atlanan, imesizAdet: sonuc.eklenen.length > 0 ? kalan : urun.imesizAdet, hedef: urun.hedef };
}
