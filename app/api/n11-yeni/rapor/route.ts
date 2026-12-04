// app/api/n11-yeni/rapor/route.ts
//
// CNETMOBIL - "N11 (Yeni)" Modül 8: raporlar (SADECE YÖNETİCİ, SALT OKUNUR)
// GET ?gun=30 -> panele senkronlanmış N11 siparişlerinden günlük/ürün/durum özeti + panelden yapılan işlemlerin özeti

import { NextRequest } from "next/server";

import { getPool, json, requireAdminSession } from "@/app/api/wingsm/score-rules/_shared";
import { n11Rapor } from "@/app/lib/n11-yeni/rapor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(request: NextRequest) {
  const auth = requireAdminSession(request);

  if (!auth.ok) return auth.response;

  try {
    return json({ success: true, rapor: await n11Rapor(getPool(), Number(request.nextUrl.searchParams.get("gun")) || 30) });
  } catch (error) {
    console.error("N11_YENI_RAPOR_ERROR:", error);

    return json({ success: false, error: error instanceof Error ? error.message : "Rapor hazırlanamadı." }, 200);
  }
}
