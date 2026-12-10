// app/api/faturalar/route.ts
//
// CNETMOBIL - Faturalar (Uyumsoft + e-Logo) aylık KDV raporu. DB'den okur; entegratörlere istek atmaz. SADECE YÖNETİCİ.

import { NextRequest } from "next/server";

import { getPool, json, requireAdminSession } from "@/app/api/wingsm/score-rules/_shared";
import { faturaRaporu } from "@/app/lib/fatura/senkron";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(request: NextRequest) {
  const auth = requireAdminSession(request);

  if (!auth.ok) return auth.response;

  try {
    return json({ success: true, rapor: await faturaRaporu(getPool()) });
  } catch (error) {
    return json({ success: false, error: error instanceof Error ? error.message : "Fatura raporu hazırlanamadı." }, 200);
  }
}
