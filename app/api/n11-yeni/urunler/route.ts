// app/api/n11-yeni/urunler/route.ts
//
// CNETMOBIL - "N11 (Yeni)" 1. PARÇA: N11 ürünleri + IMEI detayı (SALT OKUNUR, SADECE YÖNETİCİ)
//
// GET                 -> tüm N11 ürünleri (liste + özet)
// GET ?urun=<N11 no>  -> tek ürün: bağlı IMEI'ler, stok durumları, adet planı ve son N11 gönderimleri
// N11'e hiçbir şey yazılmaz (ilk okumada panelin kendi n11_yeni_* tabloları yoksa oluşturulur).

import { NextRequest } from "next/server";

import { getPool, json, requireAdminSession } from "@/app/api/wingsm/score-rules/_shared";
import { mevcutlariDevral, sonIslemler } from "@/app/lib/n11-yeni/anahtar";
import { getN11DevralAdaylari, getN11UrunDetay, getN11UrunListe } from "@/app/lib/n11-yeni/urunler";
import { planla } from "@/app/lib/n11-yeni/yaz";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(request: NextRequest) {
  const auth = requireAdminSession(request);

  if (!auth.ok) return auth.response;

  try {
    const pool = getPool();
    const urunId = request.nextUrl.searchParams.get("urun");

    if (urunId) {
      const detay = await getN11UrunDetay(pool, urunId);

      if (!detay) return json({ success: false, error: "Bu N11 ürünü bulunamadı." }, 200);

      detay.islemler = await sonIslemler(pool, urunId);
      detay.plan = planla(detay.urun);

      return json({ success: true, detay });
    }

    let liste = await getN11UrunListe(pool);

    // Satıştaki ama henüz devralınmamış ürünler (yeni açılanlar dahil) kendiliğinden devralınır: stoktaki bağlı IMEI'ler panele anahtar olarak
    // yazılır, kalan adet IMEI'siz sayılır. N11'e hiçbir şey yazılmaz, adetler değişmez; tekrar çalıştırmak güvenlidir.
    if (liste.ozet.acik > liste.ozet.devralUrun) {
      try {
        const devir = await mevcutlariDevral(pool, await getN11DevralAdaylari(pool), "OTOMATIK");

        if (devir.urun > 0) liste = await getN11UrunListe(pool);
      } catch (devirHatasi) {
        console.error("N11_YENI_OTOMATIK_DEVIR_ERROR:", devirHatasi);
      }
    }

    return json({ success: true, ...liste });
  } catch (error) {
    console.error("N11_YENI_URUNLER_ERROR:", error);

    return json({ success: false, error: error instanceof Error ? error.message : "N11 ürünleri okunamadı." }, 200);
  }
}
