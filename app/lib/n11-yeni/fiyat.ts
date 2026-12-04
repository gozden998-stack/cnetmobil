// app/lib/n11-yeni/fiyat.ts
//
// CNETMOBIL - "N11 (Yeni)" MODÜL 7: FİYAT YÖNETİMİ (tek ve toplu, önizlemeli)
//
// Önizleme (plan) yalnız OKUR/HESAPLAR. Gönderim N11'e YAZAR: yalnız N11_YENI_YAZMA=on iken, yönetici onayıyla ve
// yalnız önizlemeden geçerli çıkan satırlar için yapılır; her ürün n11_yeni_islemler tablosuna yazılır.
// N11'de ürün başına tek fiyat vardır; fiyat ürünün (N11 ürün no) tüm cihazları için geçerlidir.
// Gönderim sonrası gerçek fiyat bir sonraki N11 yenilemesinde panele yansır.

import type { Pool } from "pg";

import { islemEkle, islemGuncelle } from "./anahtar";
import { n11FiyatGonder, n11YazmaAcik, type N11FiyatSatiri } from "./n11api";
import { getN11UrunListe } from "./urunler";

export type FiyatGirdisi = { urunId: string; yeniSatis: number; yeniListe?: number | null };

export type FiyatPlanSatiri = {
  urunId: string;
  baslik: string;
  stokKodu: string;
  eskiSatis: number | null;
  eskiListe: number | null;
  yeniSatis: number;
  yeniListe: number;
  yuzde: number | null;
  // Gönderilebilir mi; değilse neden
  gecerli: boolean;
  sebep: string | null;
  // Gönderilebilir ama dikkat: büyük değişim vb.
  uyari: string | null;
};

const YUZDE_UYARI = 25;

const yuvarla = (value: number) => Math.round(value * 100) / 100;

export async function fiyatPlani(pool: Pool, girdiler: FiyatGirdisi[]): Promise<FiyatPlanSatiri[]> {
  const liste = await getN11UrunListe(pool);
  const urunler = new Map(liste.urunler.map((urun) => [urun.urunId, urun]));
  const goruldu = new Set<string>();

  return girdiler.map((girdi) => {
    const urun = urunler.get(String(girdi.urunId).trim());
    const yeniSatis = yuvarla(Number(girdi.yeniSatis));
    // Yeni liste fiyatı girilmediyse mevcut liste fiyatı korunur (yeni satış fiyatından düşükse satışa eşitlenir)
    const yeniListe = girdi.yeniListe && Number(girdi.yeniListe) > 0 ? yuvarla(Number(girdi.yeniListe)) : Math.max(urun?.listeFiyat ?? 0, yeniSatis);

    let sebep: string | null = null;
    let uyari: string | null = null;

    if (!urun) sebep = "N11 ürünü bulunamadı.";
    else if (!urun.stokKodu) sebep = "Ürünün stok kodu yok.";
    else if (!urun.acik) sebep = "Ürün N11'de satışta değil.";
    else if (goruldu.has(urun.urunId)) sebep = "Aynı ürün listede birden fazla kez var.";
    else if (!Number.isFinite(yeniSatis) || yeniSatis <= 0) sebep = "Satış fiyatı geçersiz.";
    else if (yeniSatis > 1_000_000) sebep = "Satış fiyatı çok yüksek.";
    else if (yeniListe < yeniSatis) sebep = "Liste fiyatı satış fiyatından düşük olamaz.";

    if (urun) goruldu.add(urun.urunId);

    const eskiSatis = urun?.fiyat ?? null;
    const yuzde = eskiSatis && eskiSatis > 0 && Number.isFinite(yeniSatis) ? yuvarla(((yeniSatis - eskiSatis) / eskiSatis) * 100) : null;

    if (!sebep && yuzde !== null && Math.abs(yuzde) >= YUZDE_UYARI) uyari = `Fiyat %${Math.abs(yuzde)} ${yuzde > 0 ? "artıyor" : "düşüyor"}. Kontrol et.`;
    if (!sebep && eskiSatis !== null && yeniSatis === eskiSatis && yeniListe === (urun?.listeFiyat ?? yeniListe)) uyari = "Fiyat zaten aynı.";

    return {
      urunId: String(girdi.urunId).trim(),
      baslik: urun?.baslik ?? "",
      stokKodu: urun?.stokKodu ?? "",
      eskiSatis,
      eskiListe: urun?.listeFiyat ?? null,
      yeniSatis,
      yeniListe,
      yuzde,
      gecerli: sebep === null,
      sebep,
      uyari,
    };
  });
}

export type FiyatYazSonucu = { taskId: string | null; taskStatus: string; gonderilen: number };

export async function fiyatYaz(pool: Pool, girdiler: FiyatGirdisi[], kullanici: string): Promise<FiyatYazSonucu> {
  if (!n11YazmaAcik()) throw new Error("N11'e yazma kapalı (açmak için N11_YENI_YAZMA=on gerekir).");

  const plan = (await fiyatPlani(pool, girdiler)).filter((satir) => satir.gecerli);

  if (plan.length === 0) throw new Error("Gönderilebilir geçerli satır yok.");

  const satirlar: N11FiyatSatiri[] = plan.map((satir) => ({ stockCode: satir.stokKodu, salePrice: satir.yeniSatis, listPrice: satir.yeniListe }));
  const islemler: string[] = [];

  for (const satir of plan) {
    islemler.push(
      await islemEkle(pool, {
        urunId: satir.urunId,
        stokKodu: satir.stokKodu,
        onceki: 0,
        hedef: 0,
        kullanici,
        tur: "FIYAT",
        mesaj: `Satış ${satir.eskiSatis ?? "?"} → ${satir.yeniSatis}, liste ${satir.eskiListe ?? "?"} → ${satir.yeniListe}`,
      })
    );
  }

  try {
    const sonuc = await n11FiyatGonder(satirlar);

    if (sonuc.taskStatus === "REJECT") {
      const mesaj = sonuc.reasons.length ? sonuc.reasons.map(String).join(" | ") : "N11 fiyat güncellemesini reddetti.";

      for (const id of islemler) await islemGuncelle(pool, id, "REDDEDILDI", sonuc.taskId, mesaj);

      throw new Error(mesaj);
    }

    if (sonuc.taskStatus !== "IN_QUEUE" || !sonuc.taskId) {
      const mesaj = `N11 beklenmeyen cevap döndürdü: ${sonuc.taskStatus || "durum yok"}`;

      for (const id of islemler) await islemGuncelle(pool, id, "HATA", sonuc.taskId, mesaj);

      throw new Error(mesaj);
    }

    for (const id of islemler) await islemGuncelle(pool, id, "GONDERILDI", sonuc.taskId, null);

    return { taskId: sonuc.taskId, taskStatus: sonuc.taskStatus, gonderilen: plan.length };
  } catch (error) {
    const mesaj = error instanceof Error ? error.message : String(error);

    await pool.query(`UPDATE public.n11_yeni_islemler SET durum = 'HATA', mesaj = $2 WHERE id = ANY($1::bigint[]) AND durum = 'GONDERILIYOR'`, [islemler, mesaj.slice(0, 1000)]).catch(() => undefined);

    throw error;
  }
}
