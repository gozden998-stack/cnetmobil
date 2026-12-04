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

export type Soru = { id: string; urunId: string; urunAdi: string; konu: string; soru: string; cevap: string };

export type SoruListesi = { sorular: Soru[]; sayfa: number; sayfaSayisi: number; toplam: number };

const GUN_MS = 24 * 60 * 60 * 1000;

const tarihGGAAYYYY = (ms: number) => {
  const parcalar = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Istanbul", day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(ms));

  return parcalar; // dd/mm/yyyy
};

export async function soruListele(durum: "OPEN" | "CLOSED" = "OPEN", sayfa = 0): Promise<SoruListesi> {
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
  }));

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
    await islemEkle(pool, { urunId: `soru:${id}`, stokKodu: "", onceki: 0, hedef: 0, kullanici, durum: "CEVAPLANDI", tur: "SORU_CEVAP", mesaj: metin.slice(0, 300) });
  } catch (error) {
    await islemEkle(pool, { urunId: `soru:${id}`, stokKodu: "", onceki: 0, hedef: 0, kullanici, durum: "HATA", tur: "SORU_CEVAP", mesaj: error instanceof Error ? error.message : String(error) }).catch(() => undefined);
    throw error;
  }
}
