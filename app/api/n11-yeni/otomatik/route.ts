// app/api/n11-yeni/otomatik/route.ts
//
// CNETMOBIL - "N11 (Yeni)" Modül 2 / Adım C: otomatik uzlaştırma
//
// GET  (yönetici oturumu)            -> otomatik olarak ne yapılacağının listesi (yan etkisiz)
// POST (Authorization: Bearer WINGSM_SYNC_SECRET, zamanlayıcı) -> motoru çalıştırır:
//        varsayılan PLAN modu: yalnız plan kaydı yazar, N11'e HİÇBİR şey göndermez.
//        N11_YENI_YAZMA=on ve N11_YENI_OTOMATIK=on iken çalıştırma başına en fazla 5 ürüne kesin adet gönderir.
// Henüz hiçbir zamanlayıcıya bağlı değildir.

import { NextRequest } from "next/server";
import crypto from "crypto";

import { getPool, json, requireAdminSession } from "@/app/api/wingsm/score-rules/_shared";
import { n11OtomatikAcik, n11YazmaAcik } from "@/app/lib/n11-yeni/n11api";
import { otomatikAdaylariGetir, otomatikCalistir } from "@/app/lib/n11-yeni/otomatik";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

function cronYetkili(request: NextRequest) {
  const secret = String(process.env.WINGSM_SYNC_SECRET || "").trim();

  if (!secret) return false;

  const alinan = Buffer.from(String(request.headers.get("authorization") || ""), "utf8");
  const beklenen = Buffer.from(`Bearer ${secret}`, "utf8");

  return alinan.length === beklenen.length && crypto.timingSafeEqual(alinan, beklenen);
}

export async function GET(request: NextRequest) {
  const auth = requireAdminSession(request);

  if (!auth.ok) return auth.response;

  try {
    return json({ success: true, yazmaAcik: n11YazmaAcik(), otomatikAcik: n11OtomatikAcik(), adaylar: await otomatikAdaylariGetir(getPool()) });
  } catch (error) {
    return json({ success: false, error: error instanceof Error ? error.message : "Liste okunamadı." }, 200);
  }
}

export async function POST(request: NextRequest) {
  if (!cronYetkili(request)) return json({ success: false, error: "Yetkisiz." }, 401);

  try {
    return json({ success: true, ...(await otomatikCalistir(getPool())) });
  } catch (error) {
    console.error("N11_YENI_OTOMATIK_ERROR:", error);

    return json({ success: false, error: error instanceof Error ? error.message : "Otomatik uzlaştırma çalıştırılamadı." }, 500);
  }
}
