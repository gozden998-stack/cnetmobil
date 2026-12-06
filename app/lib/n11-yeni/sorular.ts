// app/lib/n11-yeni/sorular.ts
//
// CNETMOBIL - "N11 (Yeni)" MODÜL 6: MÜŞTERİ SORULARI (N11 ProductService, SOAP)
//
// Listeleme OKUR. Cevap yazma N11'e YAZAR: yalnız N11_YENI_YAZMA=on iken ve yönetici isteğiyle çalışır; kayıt tutulur.
// Sorular genel olarak ürün sayfasında yayınlanır; cevap herkese görünür olabilir, bu yüzden göndermeden önce onay istenir.

import type { Pool } from "pg";

import { islemEkle } from "./anahtar";
import { n11YazmaAcik } from "./n11api";
import { soapCagir, xmlBloklar, xmlDeger, xmlKac } from "./n11soap";

// panelde: soru, panelimizde kayıtlı bir N11 ürününe mi ait (değilse eski/başka bir ürüne ait olabilir)
export type Soru = { id: string; urunId: string; urunAdi: string; konu: string; soru: string; cevap: string; panelde: boolean };

export type SoruListesi = { sorular: Soru[]; sayfa: number; sayfaSayisi: number; toplam: number };

const GUN_MS = 24 * 60 * 60 * 1000;

const tarihGGAAYYYY = (ms: number) => {
  const parcalar = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Istanbul", day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(ms));

  return parcalar; // dd/mm/yyyy
};

// N11 kuralı: "Ürün soruları 1 dakikada bir kez listelenebilmektedir." Bu yüzden sonuçlar sunucuda 60 sn önbellekte tutulur,
// N11'e iki çağrı arası en az 61 sn bırakılır; sınır aşılırsa (ya da N11 reddederse) eldeki önbellek yaşıyla birlikte gösterilir.
const SINIR_MS = 61_000;
type OnbellekKaydi = { zaman: number; liste: SoruListesi };
const onbellek = new Map<string, OnbellekKaydi>();
const devamEden = new Map<string, Promise<SoruListesi>>();
let sonN11Cagri = 0;

export type SoruListesiOnbellekli = SoruListesi & { yasSn: number; onbellekten: boolean };

const sinirHatasi = (hata: unknown) => /1 dakikada bir|dakikada bir kez/i.test(hata instanceof Error ? hata.message : String(hata));

export async function soruListele(pool: Pool, durum: "OPEN" | "CLOSED" = "OPEN", sayfa = 0): Promise<SoruListesiOnbellekli> {
  const anahtar = `${durum}:${Math.max(0, Math.floor(sayfa))}`;
  const kayit = onbellek.get(anahtar);
  const simdi = Date.now();
  const yasSn = (zaman: number) => Math.max(0, Math.round((simdi - zaman) / 1000));

  // Taze önbellek: N11'e gidilmez
  if (kayit && simdi - kayit.zaman < SINIR_MS) {
    return { ...kayit.liste, yasSn: yasSn(kayit.zaman), onbellekten: true };
  }

  // N11'e son çağrıdan bu yana 1 dakika geçmediyse yeni çağrı yapılmaz
  if (simdi - sonN11Cagri < SINIR_MS) {
    if (kayit) return { ...kayit.liste, yasSn: yasSn(kayit.zaman), onbellekten: true };

    throw new Error(`N11 soruları dakikada bir kez listeliyor. ${Math.ceil((SINIR_MS - (simdi - sonN11Cagri)) / 1000)} sn sonra tekrar dene.`);
  }

  const mevcut = devamEden.get(anahtar);

  if (mevcut) return { ...(await mevcut), yasSn: 0, onbellekten: false };

  sonN11Cagri = simdi;

  const is = soruListeleN11(pool, durum, sayfa);

  devamEden.set(anahtar, is);

  try {
    const liste = await is;

    onbellek.set(anahtar, { zaman: Date.now(), liste });

    return { ...liste, yasSn: 0, onbellekten: false };
  } catch (error) {
    // N11 dakika sınırı hatası verdiyse eldeki (eski olsa da) listeyi göster
    if (sinirHatasi(error)) {
      sonN11Cagri = Date.now();

      if (kayit) return { ...kayit.liste, yasSn: yasSn(kayit.zaman), onbellekten: true };

      throw new Error("N11 soruları dakikada bir kez listeliyor. 1 dakika sonra tekrar dene.");
    }

    // Başka hata: sınır süresi harcanmasın
    sonN11Cagri = 0;
    throw error;
  } finally {
    devamEden.delete(anahtar);
  }
}

// Cevaplanan soru, önbellekteki açık listelerden çıkarılır (N11'i yeniden sormadan ekran güncel görünür)
function onbellektenCikar(id: string) {
  for (const [anahtar, kayit] of onbellek) {
    if (!anahtar.startsWith("OPEN:")) continue;

    const kalan = kayit.liste.sorular.filter((soru) => soru.id !== id);

    if (kalan.length !== kayit.liste.sorular.length) onbellek.set(anahtar, { zaman: kayit.zaman, liste: { ...kayit.liste, sorular: kalan, toplam: Math.max(0, kayit.liste.toplam - 1) } });
  }
}

async function soruListeleN11(pool: Pool, durum: "OPEN" | "CLOSED" = "OPEN", sayfa = 0): Promise<SoruListesi> {
  // Cevaplanmış sorularda tarih aralığı zorunludur: son 30 gün
  const tarihler = durum === "CLOSED" ? `<startDate>${tarihGGAAYYYY(Date.now() - 30 * GUN_MS)}</startDate><endDate>${tarihGGAAYYYY(Date.now())}</endDate>` : "";

  const raw = await soapCagir(
    "productService",
    "GetProductQuestionListRequest",
    `<productQuestionSearch><status>${durum}</status>${tarihler}</productQuestionSearch><pagingData><currentPage>${Math.max(0, Math.floor(sayfa))}</currentPage><pageSize>20</pageSize></pagingData>`
  );

  const sorular: Soru[] = xmlBloklar(raw, "productQuestion").map((blok) => ({
    id: xmlDeger(blok, "id"),
    urunId: xmlDeger(blok, "productId"),
    urunAdi: xmlDeger(blok, "productTitle"),
    konu: xmlDeger(blok, "questionSubject"),
    soru: xmlDeger(blok, "question"),
    cevap: xmlDeger(blok, "answer"),
    panelde: false,
  }));

  // Sorunun ürünü panelimizdeki N11 ürünlerinden biri mi?
  const urunIdleri = Array.from(new Set(sorular.map((soru) => soru.urunId).filter(Boolean)));

  if (urunIdleri.length > 0) {
    const kayitli = await pool.query(`SELECT DISTINCT external_product_id AS id FROM public.online_listings WHERE channel = 'N11' AND external_product_id = ANY($1::text[])`, [urunIdleri]);
    const set = new Set(kayitli.rows.map((row: any) => String(row.id)));

    for (const soru of sorular) soru.panelde = set.has(soru.urunId);
  }

  const sayfaBilgisi = xmlBloklar(raw, "pagingData")[0] ?? "";

  return {
    sorular,
    sayfa: Number(xmlDeger(sayfaBilgisi, "currentPage")) || 0,
    sayfaSayisi: Number(xmlDeger(sayfaBilgisi, "pageCount")) || 1,
    toplam: Number(xmlDeger(sayfaBilgisi, "totalCount")) || sorular.length,
  };
}

export async function soruCevapla(pool: Pool, id: string, cevap: string, kullanici: string) {
  if (!n11YazmaAcik()) throw new Error("N11'e yazma kapalı (açmak için N11_YENI_YAZMA=on gerekir).");
  if (!/^\d+$/.test(id)) throw new Error("Geçersiz soru numarası.");

  const metin = cevap.trim();

  if (metin.length < 3 || metin.length > 2000) throw new Error("Cevap 3 ile 2000 karakter arasında olmalı.");

  try {
    await soapCagir("productService", "SaveProductAnswerRequest", `<productQuestionId>${id}</productQuestionId><answer>${xmlKac(metin)}</answer>`);
    onbellektenCikar(id);
    await islemEkle(pool, { urunId: `soru:${id}`, stokKodu: "", onceki: 0, hedef: 0, kullanici, durum: "CEVAPLANDI", tur: "SORU_CEVAP", mesaj: metin.slice(0, 300) });
  } catch (error) {
    await islemEkle(pool, { urunId: `soru:${id}`, stokKodu: "", onceki: 0, hedef: 0, kullanici, durum: "HATA", tur: "SORU_CEVAP", mesaj: error instanceof Error ? error.message : String(error) }).catch(() => undefined);
    throw error;
  }
}
