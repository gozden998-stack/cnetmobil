// app/api/n11-yeni/urunler/route.ts
//
// CNETMOBIL - "N11 (Yeni)" 1. PARÇA: N11 ürünleri + IMEI detayı (SALT OKUNUR, SADECE YÖNETİCİ)
//
// GET                 -> tüm N11 ürünleri (liste + özet)
// GET ?urun=<N11 no>  -> tek ürün: bağlı IMEI'ler ve stok durumları
// N11'e ve veritabanına hiçbir şey yazılmaz.

import { NextRequest } from "next/server";

import { getPool, json, requireAdminSession } from "@/app/api/wingsm/score-rules/_shared";
import { getN11UrunDetay, getN11UrunListe } from "@/app/lib/n11-yeni/urunler";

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

      return json({ success: true, detay });
    }

    return json({ success: true, ...(await getN11UrunListe(pool)) });
  } catch (error) {
    console.error("N11_YENI_URUNLER_ERROR:", error);

    return json({ success: false, error: error instanceof Error ? error.message : "N11 ürünleri okunamadı." }, 200);
  }
}
