// app/api/faturalar/senkron/route.ts
//
// CNETMOBIL - Faturalar senkronu: Uyumsoft + e-Logo'dan okuyup DB'ye yazar (entegratörlere YAZMAZ).
// Yetki: yönetici oturumu (ekrandaki "Şimdi güncelle") ya da Authorization: Bearer WINGSM_SYNC_SECRET (zamanlayıcı: scripts/fatura-cron.mjs).

import { NextRequest } from "next/server";
import crypto from "crypto";

import { getPool, json, requireAdminSession } from "@/app/api/wingsm/score-rules/_shared";
import { faturaSenkronla } from "@/app/lib/fatura/senkron";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const maxDuration = 300;

function cronYetkili(request: NextRequest) {
  const secret = String(process.env.WINGSM_SYNC_SECRET || "").trim();

  if (!secret) return false;

  const alinan = Buffer.from(String(request.headers.get("authorization") || ""), "utf8");
  const beklenen = Buffer.from(`Bearer ${secret}`, "utf8");

  return alinan.length === beklenen.length && crypto.timingSafeEqual(alinan, beklenen);
}

export async function POST(request: NextRequest) {
  if (!cronYetkili(request)) {
    const auth = requireAdminSession(request);

    if (!auth.ok) return auth.response;
  }

  try {
    const sonuc = await faturaSenkronla(getPool());

    return json({ success: true, ...sonuc });
  } catch (error) {
    return json({ success: false, error: error instanceof Error ? error.message : "Fatura senkronu başarısız." }, 200);
  }
}
