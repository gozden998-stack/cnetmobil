// app/lib/n11-yeni/yaz.ts
//
// CNETMOBIL - "N11 (Yeni)" Modül 2 / Adım B: OLMASI GEREKEN ADEDİ N11'E YAZMA (tek ürün, onaylı, kayıtlı)
//
// Hedef adet (açık anahtarlı stoktaki IMEI'ler + IMEI'siz adet) N11'deki adetten farklıysa, yönetici ürün bazında
// onaylayınca N11'e KESİN adet gönderilir (+1/-1 değil). Her gönderim n11_yeni_islemler tablosuna yazılır.
// Güvenlik: yalnız devralınmış ve satışta olan ürün; N11 adedi plan görüldüğünden beri değiştiyse reddedilir;
// aynı ürüne 30 saniye içinde ikinci gönderim reddedilir; VARSAYILAN KAPALI: yalnız N11_YENI_YAZMA=on iken yazar.
// N11 görevi asenkrondur: gerçek adet bir sonraki N11 yenilemesinde panele yansır (panel adedi yerelde değiştirilmez).

import type { Pool } from "pg";

import { islemEkle, islemGuncelle, sonIslemdenBuyana } from "./anahtar";
import { n11GorevSorgula, n11StokAdediGonder, n11UrunDurumuOku, n11YazmaAcik } from "./n11api";
import { getN11UrunListe, type N11UrunSatir } from "./urunler";

export type AdetPlani = {
  urunId: string;
  baslik: string;
  stokKodu: string;
  n11Adet: number;
  hedef: number;
  fark: number;
  // Gönderilebilir mi; değilse neden
  yazilabilir: boolean;
  sebep: string | null;
  yazmaAcik: boolean;
};

export function planla(urun: N11UrunSatir | undefined): AdetPlani | null {
  if (!urun) return null;

  const fark = urun.n11Adet - urun.hedef;
  let sebep: string | null = null;

  if (!urun.devralindi) sebep = "Ürün henüz devralınmadı.";
  else if (!urun.acik && !(urun.n11Adet === 0 && urun.urunDurumu.toUpperCase() === "ACTIVE" && urun.hedef > 0)) sebep = `Ürün N11'de satışta değil (ürün: ${urun.urunDurumu || "-"}, satış: ${urun.satisDurumu || "-"}, senkron: ${urun.syncDurumu || "-"}).`;
  else if (!urun.stokKodu) sebep = "Ürünün stok kodu yok.";
  else if (fark === 0) sebep = "N11 adedi zaten olması gereken adetle aynı.";
  else if (urun.hedef > 1000) sebep = "Hedef adet 1000'i aşamaz.";

  return {
    urunId: urun.urunId,
    baslik: urun.baslik,
    stokKodu: urun.stokKodu,
    n11Adet: urun.n11Adet,
    hedef: urun.hedef,
    fark,
    yazilabilir: sebep === null,
    sebep,
    yazmaAcik: n11YazmaAcik(),
  };
}

export async function adetPlaniGetir(pool: Pool, urunId: string): Promise<AdetPlani | null> {
  const liste = await getN11UrunListe(pool);

  return planla(liste.urunler.find((urun) => urun.urunId === urunId));
}

export type AdetYazSonucu = { taskId: string | null; taskStatus: string; islemId: string; plan: AdetPlani; uygulandi: boolean };

const bekle = (ms: number) => new Promise((coz) => setTimeout(coz, ms));

// Panelin N11 kopyasındaki adet + ürün/satış durumunu N11'in canlı değerine eşitler (yalnız N11'i OKUR, yalnız panel kopyasına yazar).
// N11 canlı okunamazsa: adet > 0 ise "Out_Of_Stock" olan satış durumu "On_Sale" yapılır, adet 0 ise "Out_Of_Stock" yapılır.
// Döner: kopya değişti mi.
export async function urunDurumunuYenile(pool: Pool, urunId: string, stokKodu: string, beklenenAdet: number | null): Promise<boolean> {
  const canli = await n11UrunDurumuOku(stokKodu);
  let adet: number;
  let satis: string | null = null;
  let durum: string | null = null;

  if (canli && (beklenenAdet === null || canli.quantity === beklenenAdet)) {
    adet = canli.quantity;
    satis = canli.saleStatus || null;
    durum = canli.status || null;
  } else if (beklenenAdet !== null) {
    adet = beklenenAdet;
    satis = beklenenAdet > 0 ? "On_Sale" : "Out_Of_Stock";
  } else if (canli) {
    adet = canli.quantity;
    satis = canli.saleStatus || null;
    durum = canli.status || null;
  } else {
    return false;
  }

  const sonuc = await pool.query(
    `UPDATE public.online_listings
     SET quantity = $3, sale_status = COALESCE($4, sale_status), product_status = COALESCE($5, product_status)
     WHERE channel = 'N11' AND external_product_id = $1 AND external_stock_code = $2
       AND (quantity IS DISTINCT FROM $3 OR sale_status IS DISTINCT FROM COALESCE($4, sale_status) OR product_status IS DISTINCT FROM COALESCE($5, product_status))`,
    [urunId, stokKodu, adet, satis, durum]
  );

  return (sonuc.rowCount ?? 0) > 0;
}

// N11 görevi işlenene kadar kısa süre (en çok ~12 sn) bekler. Görev BAŞARILI olursa panel kopyasındaki adet hemen güncellenir
// (bir sonraki toplu N11 çekimi zaten aynı değeri yazar). Reddedilirse hata döner, kopyaya dokunulmaz.
async function gorevSonucunuBekle(pool: Pool, islemId: string, taskId: string, urunId: string, stokKodu: string, hedef: number): Promise<boolean> {
  for (let deneme = 0; deneme < 6; deneme += 1) {
    await bekle(deneme === 0 ? 1500 : 2000);

    let detay;

    try {
      detay = await n11GorevSorgula(taskId);
    } catch {
      continue;
    }

    const satir = detay.satirlar.find((item) => item.stokKodu === stokKodu) ?? detay.satirlar[0];
    const durum = satir?.durum ?? "";

    if (durum === "SUCCESS") {
      // Adet + satış durumu birlikte güncellenir (stok 0'dan yukarı çıkınca N11 ürünü yeniden satışa açar)
      await urunDurumunuYenile(pool, urunId, stokKodu, hedef).catch((error) => console.error("N11_YENI_DURUM_YENILE_ERROR:", error));
      await islemGuncelle(pool, islemId, "UYGULANDI", taskId, null);

      return true;
    }

    // "1 sku işlenmeye alındı." gibi sıraya alma bilgisi ret değildir: sonuç netleşene kadar beklenir
    const nedenMetni = (satir?.nedenler ?? []).join(" | ");
    const sirada = nedenMetni.toLocaleLowerCase("tr-TR").includes("işlenmeye alındı");

    if (!sirada && (["FAIL", "REJECT", "PARTIAL_SUCCESS", "ERROR"].includes(durum) || detay.durum === "REJECT")) {
      const mesaj = `${nedenMetni || "N11 stok güncellemesini işlerken reddetti."} [görev: ${detay.durum} / ürün: ${durum || "-"}]`;

      await islemGuncelle(pool, islemId, "REDDEDILDI", taskId, mesaj);

      throw new Error(mesaj);
    }
  }

  return false;
}

// secenek.plan: hazır plan verilirse tüm ürün listesi yeniden hesaplanmaz (satış anı hızlı yolu); secenek.bekle=false: N11 görevinin
// sonucu beklenmez (gönderim kaydı yazılır, sonuç dakikalık zamanlayıcıda canlı adet okumasıyla doğrulanır).
export async function adetYaz(pool: Pool, urunId: string, beklenenN11Adet: number, beklenenHedef: number, kullanici: string, secenek: { plan?: AdetPlani; bekle?: boolean } = {}): Promise<AdetYazSonucu> {
  if (!n11YazmaAcik()) throw new Error("N11'e yazma kapalı (açmak için N11_YENI_YAZMA=on gerekir).");

  const plan = secenek.plan ?? (await adetPlaniGetir(pool, urunId));

  if (!plan) throw new Error("Bu N11 ürünü bulunamadı.");
  if (!plan.yazilabilir) throw new Error(plan.sebep || "Bu ürün için adet yazılamaz.");

  // Plan görüldükten sonra bir şey değiştiyse (N11 yenilemesi, anahtar) eski plana göre yazılmaz
  if (plan.n11Adet !== beklenenN11Adet || plan.hedef !== beklenenHedef) {
    throw new Error(`Plan değişti (N11 ${plan.n11Adet}, olması gereken ${plan.hedef}). Sayfayı yenileyip tekrar kontrol et.`);
  }

  const gecen = await sonIslemdenBuyana(pool, urunId);

  if (gecen !== null && gecen < 30) throw new Error("Bu ürüne az önce yazıldı. 30 saniye bekle.");

  const islemId = await islemEkle(pool, { urunId, stokKodu: plan.stokKodu, onceki: plan.n11Adet, hedef: plan.hedef, kullanici });

  try {
    const sonuc = await n11StokAdediGonder(plan.stokKodu, plan.hedef);

    if (sonuc.taskStatus === "REJECT") {
      const mesaj = sonuc.reasons.length ? sonuc.reasons.map(String).join(" | ") : "N11 stok güncellemesini reddetti.";

      await islemGuncelle(pool, islemId, "REDDEDILDI", sonuc.taskId, mesaj);

      throw new Error(mesaj);
    }

    if (sonuc.taskStatus !== "IN_QUEUE" || !sonuc.taskId) {
      const mesaj = `N11 beklenmeyen cevap döndürdü: ${sonuc.taskStatus || "durum yok"}`;

      await islemGuncelle(pool, islemId, "HATA", sonuc.taskId, mesaj);

      throw new Error(mesaj);
    }

    await islemGuncelle(pool, islemId, "GONDERILDI", sonuc.taskId, null);

    // Eski N11 ekranındaki görev sorgusu görebilsin diye görev kaydı da yazılır (hata verirse işlem bozulmaz)
    try {
      const ilan = await pool.query(
        `SELECT id FROM public.online_listings WHERE channel = 'N11' AND external_product_id = $1 ORDER BY last_synced_at DESC NULLS LAST, id DESC LIMIT 1`,
        [urunId]
      );

      if (ilan.rows[0]) {
        await pool.query(
          `INSERT INTO public.online_tasks (channel, task_id, task_type, task_status, stock_code, online_listing_id, request_payload, response_payload, reasons, created_at)
           VALUES ('N11', $1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8::jsonb, now())
           ON CONFLICT (channel, task_id) DO NOTHING`,
          [sonuc.taskId, sonuc.taskType, sonuc.taskStatus, plan.stokKodu, ilan.rows[0].id, JSON.stringify(sonuc.requestPayload), JSON.stringify(sonuc.responsePayload), JSON.stringify(sonuc.reasons)]
        );
      }
    } catch (error) {
      console.error("N11_YENI_TASK_KAYIT_ERROR:", error);
    }

    const uygulandi = secenek.bekle === false ? false : await gorevSonucunuBekle(pool, islemId, sonuc.taskId, urunId, plan.stokKodu, plan.hedef);

    return { taskId: sonuc.taskId, taskStatus: sonuc.taskStatus, islemId, plan, uygulandi };
  } catch (error) {
    // Ağ/zaman aşımı gibi hatalarda kayıt GONDERILIYOR kalmasın
    const mesaj = error instanceof Error ? error.message : String(error);

    // Daha önce REDDEDILDI/HATA olarak işaretlenmişse üzerine yazılmaz
    await pool
      .query(`UPDATE public.n11_yeni_islemler SET durum = 'HATA', mesaj = $2 WHERE id = $1 AND durum = 'GONDERILIYOR'`, [islemId, mesaj.slice(0, 1000)])
      .catch(() => undefined);

    throw error;
  }
}
