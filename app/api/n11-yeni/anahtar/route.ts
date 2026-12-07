// app/api/n11-yeni/anahtar/route.ts
//
// CNETMOBIL - "N11 (Yeni)" Modül 2 / Adım A: IMEI anahtarları ve hedef adet (SADECE YÖNETİCİ)
//
// POST { action: "devral" }                                  -> mevcut açık ürünlerin stoktaki bağlı IMEI'lerini anahtar olarak kaydet
// POST { action: "cihaz", urunId, imei, acik }               -> bir IMEI'nin "N11'de açık" anahtarını değiştir
// POST { action: "imesiz", urunId, adet }                    -> ürünün IMEI'siz adedini değiştir
// POST { action: "ekle", urunId, imeiler: [...] }            -> mevcut ürüne stoklu IMEI'leri bağla (bkz. lib/n11-yeni/ekle.ts)
// POST { action: "bagla", urunId, imeiler: [...] }          -> IMEI'siz adetleri gerçek IMEI'lere bağla (IMEI'siz adet azalır, olması gereken değişmez)
// Yalnızca panelin kendi tablolarına (n11_yeni_*) yazar. N11'e ve WingSM'e HİÇBİR istek atılmaz;
// N11'de olması gereken adet (hedef) hesaplanır ve gösterilir, N11'e yazma sonraki adımdır.

import { NextRequest } from "next/server";

import { getPool, json, requireAdminSession } from "@/app/api/wingsm/score-rules/_shared";
import { cihazAnahtariKaydet, imesizAdetKaydet, mevcutlariDevral } from "@/app/lib/n11-yeni/anahtar";
import { cihazBagla, cihazEkle } from "@/app/lib/n11-yeni/ekle";
import { getN11DevralAdaylari, getN11UrunDetay } from "@/app/lib/n11-yeni/urunler";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function POST(request: NextRequest) {
  const auth = requireAdminSession(request);

  if (!auth.ok) return auth.response;

  let body: any = null;

  try {
    body = await request.json();
  } catch {
    return json({ success: false, error: "Geçersiz istek." }, 400);
  }

  const kullanici = `yonetici:${auth.session.userId ?? "-"}`;

  try {
    const pool = getPool();

    if (body?.action === "devral") {
      const sonuc = await mevcutlariDevral(pool, await getN11DevralAdaylari(pool), kullanici);

      return json({ success: true, ...sonuc });
    }

    if (body?.action === "cihaz") {
      const urunId = String(body.urunId ?? "").trim();
      const imei = String(body.imei ?? "").trim();

      if (!urunId || !/^\d{15}$/.test(imei) || typeof body.acik !== "boolean") {
        return json({ success: false, error: "Ürün, IMEI (15 hane) ve anahtar değeri gerekli." }, 400);
      }

      const detay = await getN11UrunDetay(pool, urunId);

      if (!detay) return json({ success: false, error: "Bu N11 ürünü bulunamadı." }, 200);

      if (!detay.urun.devralindi) {
        return json({ success: false, error: "Bu ürün henüz devralınmadı. Önce ürünler listesinde 'Mevcut IMEI'leri devral' işlemini yap." }, 200);
      }

      const cihaz = detay.cihazlar.find((item) => item.imei === imei);

      if (!cihaz) return json({ success: false, error: "Bu IMEI bu ürüne bağlı değil." }, 200);

      await cihazAnahtariKaydet(pool, imei, urunId, body.acik, kullanici);

      return json({ success: true });
    }

    if (body?.action === "imesiz") {
      const urunId = String(body.urunId ?? "").trim();
      const adet = Number(body.adet);

      if (!urunId || !Number.isInteger(adet) || adet < 0 || adet > 1000) {
        return json({ success: false, error: "IMEI'siz adet 0 ile 1000 arasında tam sayı olmalı." }, 400);
      }

      const detay = await getN11UrunDetay(pool, urunId);

      if (!detay) return json({ success: false, error: "Bu N11 ürünü bulunamadı." }, 200);

      if (!detay.urun.devralindi) {
        return json({ success: false, error: "Bu ürün henüz devralınmadı. Önce ürünler listesinde 'Mevcut IMEI'leri devral' işlemini yap." }, 200);
      }

      await imesizAdetKaydet(pool, urunId, adet, kullanici);

      return json({ success: true });
    }

    if (body?.action === "ekle") {
      const sonuc = await cihazEkle(pool, String(body.urunId ?? "").trim(), Array.isArray(body.imeiler) ? body.imeiler.map(String) : [], kullanici);

      return json({ success: true, ...sonuc });
    }

    if (body?.action === "bagla") {
      const sonuc = await cihazBagla(pool, String(body.urunId ?? "").trim(), Array.isArray(body.imeiler) ? body.imeiler.map(String) : [], kullanici);

      return json({ success: true, ...sonuc });
    }

    return json({ success: false, error: "Bilinmeyen işlem." }, 400);
  } catch (error) {
    console.error("N11_YENI_ANAHTAR_ERROR:", error);

    return json({ success: false, error: error instanceof Error ? error.message : "İşlem yapılamadı." }, 200);
  }
}
