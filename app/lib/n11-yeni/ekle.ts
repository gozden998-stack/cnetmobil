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
import { artirArkaPlan } from "./artir";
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

type UrunKimlik = { baslik: string; model: string; hafiza: string };

// Model adındaki gürültü kelimeleri ve hafıza ibareleri (stokta "YENILENMIS APPLE IPHONE 11", N11'de "iPhone 11")
const GURULTU = new Set(["yenilenmis", "yenilenmi", "apple", "gb", "tb", "32", "64", "128", "256", "512", "1024"]);
// Modeli değiştiren ekler: bunlar iki tarafta da aynı olmalı (iPhone 11 ≠ iPhone 11 Pro)
const VARYANT = new Set(["pro", "max", "mini", "plus", "ultra", "se", "fe", "lite", "flip", "fold", "edge", "neo", "air", "slim"]);

function modelKelimeleri(value: unknown): string[] {
  return String(value ?? "")
    .toLocaleLowerCase("tr-TR")
    .replace(/ı/g, "i")
    .replace(/İ/g, "i")
    .replace(/[+]/g, " plus ")
    .split(/[^a-z0-9]+/)
    .filter((kelime) => kelime && !GURULTU.has(kelime));
}

// Ürün modeli stok modelinin içinde art arda geçmeli ve varyant ekleri (pro/max/mini...) birebir aynı olmalı.
// Stoktaki fazladan kelimeler (renk vb.) yok sayılır: "YENILENMIS APPLE IPHONE 11 SIYAH" = "iPhone 11".
export function modelEslesir(urunModel: string, stokModel: string): boolean {
  const urun = modelKelimeleri(urunModel);
  const stok = modelKelimeleri(stokModel);

  if (urun.length === 0 || stok.length < urun.length) return false;

  const varyantlar = (kelimeler: string[]) => kelimeler.filter((kelime) => VARYANT.has(kelime)).sort().join(",");

  if (varyantlar(urun) !== varyantlar(stok)) return false;

  for (let i = 0; i + urun.length <= stok.length; i += 1) {
    if (urun.every((kelime, j) => stok[i + j] === kelime)) return true;
  }

  return false;
}

// Stok kaydı ürünle model + hafıza olarak örtüşüyor mu (öneri ve teşhis aynı kuralı kullanır)
function modelHafizaUyar(urun: UrunKimlik, row: any) {
  const baslik = normal(`${urun.baslik} ${urun.model}`);
  const hafiza = normal(urun.hafiza).replace(/gb$/, "");
  const model = normal(row.model);
  const bellek = normal(row.memory).replace(/gb$/, "");
  // Üründe model bilgisi varsa kelime bazlı eşleşme (iPhone 11 / iPhone 11 Pro karışmasın); yoksa başlıkta geçmesi yeterli
  const modelUyar = model.length >= 3 && (normal(urun.model) ? modelEslesir(urun.model, String(row.model ?? "")) : baslik.includes(model));
  const hafizaUyar = !hafiza || !bellek || hafiza === bellek;

  return modelUyar && hafizaUyar;
}

async function stoktakiler(pool: Pool, imeiler?: string[]) {
  const sonuc = await pool.query(
    `SELECT sd.imei, sd.brand, sd.model, sd.memory, sd.color, sd.grade, sd.warranty, sd.battery_percent, sd.current_branch_code
     FROM public.stock_devices sd
     WHERE sd.status = 'AVAILABLE' AND sd.wing_status = 'IN_STOCK' AND sd.imei ~ '^[0-9]{15}$'
       AND NOT EXISTS (SELECT 1 FROM public.n11_yeni_cihazlar c WHERE c.imei = sd.imei)
       ${imeiler ? "AND sd.imei = ANY($1::text[])" : ""}
     ORDER BY sd.model, sd.memory, sd.color, sd.imei
     ${imeiler ? "" : "LIMIT 30000"}`,
    imeiler ? [imeiler] : []
  );

  return sonuc.rows as any[];
}

// hepsi=true (IMEI bağla): model/hafıza uymayanlar da listelenir (oneri=false), uyanlar en üstte; en çok 5000 cihaz
export async function eklenebilirCihazlar(pool: Pool, urunId: string, hepsi = false): Promise<EklenebilirCihaz[]> {
  await ensureN11YeniTables(pool);

  const urun = (await getN11UrunListe(pool)).urunler.find((item) => item.urunId === urunId);

  if (!urun) throw new Error("Bu N11 ürünü bulunamadı.");

  const renk = normal(urun.renk);

  const adaylar = (await stoktakiler(pool)).map((row) => {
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
        oneri: modelHafizaUyar(urun, row),
      } as EklenebilirCihaz,
      renkUyar: renk !== "" && normal(row.color) === renk,
    };
  });

  return adaylar
    .filter((aday) => hepsi || aday.cihaz.oneri)
    .sort((a, b) => Number(b.cihaz.oneri) - Number(a.cihaz.oneri) || Number(b.renkUyar) - Number(a.renkUyar) || (hepsi ? `${a.cihaz.model} ${a.cihaz.hafiza}`.localeCompare(`${b.cihaz.model} ${b.cihaz.hafiza}`, "tr") : 0) || a.cihaz.imei.localeCompare(b.cihaz.imei))
    .slice(0, hepsi ? 5000 : 300)
    .map((aday) => aday.cihaz);
}

export type EkleSonucu = { eklenen: string[]; atlanan: { imei: string; sebep: string }[]; hedef: number };

// secenek.artir=false: N11 adedi otomatik artırılmaz (IMEI bağlamada "olması gereken" değişmez, artırma gerekmez)
export async function cihazEkle(pool: Pool, urunId: string, imeiler: string[], kullanici: string, secenek: { artir?: boolean } = {}): Promise<EkleSonucu> {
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

  // Yeni cihaz eklendi: N11 adedi arka planda otomatik artırılır (otomatik yazma açıksa; canlı adet + eklenen, "olması gereken"i aşmaz)
  if (secenek.artir !== false && sonuc.eklenen.length > 0) artirArkaPlan(pool, urunId, sonuc.eklenen.length);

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

  const sonuc = await cihazEkle(pool, urunId, temiz, kullanici, { artir: false });
  const kalan = Math.max(0, urun.imesizAdet - sonuc.eklenen.length);

  if (sonuc.eklenen.length > 0) await imesizAdetKaydet(pool, urunId, kalan, kullanici);

  return { baglanan: sonuc.eklenen, atlanan: sonuc.atlanan, imesizAdet: sonuc.eklenen.length > 0 ? kalan : urun.imesizAdet, hedef: urun.hedef };
}

export type EklemeTanisi = {
  // Stok kaydında model + hafıza bu ürünle örtüşen toplam cihaz (satılmışlar hariç)
  modelUyan: number;
  // Listede görünen: stokta, hiçbir N11 ürününe bağlı değil
  serbest: number;
  // Zaten bu N11 ürününe bağlı
  buUrune: number;
  // Başka N11 ürünlerine bağlı (en çok cihazı olan ürünler)
  baskaUrune: number;
  baskaUrunler: { urunId: string; baslik: string; adet: number }[];
  // Talepte (bayi talebi, depoda) - listeye alınmaz, bağlanamaz
  talepte: number;
  // Kayıp / transfer / diğer durumlar
  diger: number;
};

// "Neden listede az cihaz var" teşhisi: model/hafıza uyan cihazların nereye dağıldığını sayar (yalnız okur)
export async function eklemeTanisi(pool: Pool, urunId: string): Promise<EklemeTanisi> {
  await ensureN11YeniTables(pool);

  const liste = (await getN11UrunListe(pool)).urunler;
  const urun = liste.find((item) => item.urunId === urunId);

  if (!urun) throw new Error("Bu N11 ürünü bulunamadı.");

  const satirlar = (
    await pool.query(
      `SELECT sd.imei, sd.model, sd.memory, sd.status, sd.wing_status, c.urun_id
       FROM public.stock_devices sd
       LEFT JOIN public.n11_yeni_cihazlar c ON c.imei = sd.imei
       WHERE sd.imei ~ '^[0-9]{15}$' AND sd.status <> 'SOLD'`
    )
  ).rows as any[];

  const tani: EklemeTanisi = { modelUyan: 0, serbest: 0, buUrune: 0, baskaUrune: 0, baskaUrunler: [], talepte: 0, diger: 0 };
  const baskaSayac = new Map<string, number>();
  const gorulen = new Set<string>();

  for (const row of satirlar) {
    const imei = String(row.imei);

    if (gorulen.has(imei) || !modelHafizaUyar(urun, row)) continue;

    gorulen.add(imei);
    tani.modelUyan += 1;

    const bagliUrun = row.urun_id ? String(row.urun_id) : "";
    const stoklu = String(row.wing_status) === "IN_STOCK";

    if (bagliUrun === urunId) tani.buUrune += 1;
    else if (bagliUrun) {
      tani.baskaUrune += 1;
      baskaSayac.set(bagliUrun, (baskaSayac.get(bagliUrun) ?? 0) + 1);
    } else if (String(row.status) === "AVAILABLE" && stoklu) tani.serbest += 1;
    else if (String(row.status) === "REQUESTED" && stoklu) tani.talepte += 1;
    else tani.diger += 1;
  }

  tani.baskaUrunler = Array.from(baskaSayac.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([id, adet]) => ({ urunId: id, baslik: liste.find((item) => item.urunId === id)?.baslik ?? id, adet }));

  return tani;
}
