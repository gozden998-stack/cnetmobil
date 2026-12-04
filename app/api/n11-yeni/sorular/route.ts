// app/api/n11-yeni/sorular/route.ts
//
// CNETMOBIL - "N11 (Yeni)" Modül 6: müşteri soruları (SADECE YÖNETİCİ)
//
// GET ?durum=OPEN|CLOSED&sayfa=0   -> N11'den sorular (OKUR; CLOSED son 30 gün)
// POST { id, cevap }               -> soruyu cevapla. N11'e YAZAR; VARSAYILAN KAPALI (N11_YENI_YAZMA=on gerekir).

import { NextRequest } from "next/server";

import { getPool, json, requireAdminSession } from "@/app/api/wingsm/score-rules/_shared";
import { n11YazmaAcik } from "@/app/lib/n11-yeni/n11api";
import { soruCevapla, soruListele } from "@/app/lib/n11-yeni/sorular";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(request: NextRequest) {
  const auth = requireAdminSession(request);

  if (!auth.ok) return auth.response;

  try {
    const params = request.nextUrl.searchParams;
    const durum = String(params.get("durum") || "OPEN").toUpperCase() === "CLOSED" ? "CLOSED" : "OPEN";

    return json({ success: true, yazmaAcik: n11YazmaAcik(), ...(await soruListele(getPool(), durum, Number(params.get("sayfa")) || 0)) });
  } catch (error) {
    console.error("N11_YENI_SORULAR_ERROR:", error);

    return json({ success: false, error: error instanceof Error ? error.message : "Sorular okunamadı." }, 200);
  }
}

export async function POST(request: NextRequest) {
  const auth = requireAdminSession(request);

  if (!auth.ok) return auth.response;

  let body: any = null;

  try {
    body = await request.json();
  } catch {
    return json({ success: false, error: "Geçersiz istek." }, 400);
  }

  try {
    await soruCevapla(getPool(), String(body?.id ?? "").trim(), String(body?.cevap ?? ""), `yonetici:${auth.session.userId ?? "-"}`);

    return json({ success: true });
  } catch (error) {
    console.error("N11_YENI_SORULAR_POST_ERROR:", error);

    return json({ success: false, error: error instanceof Error ? error.message : "Cevap gönderilemedi." }, 200);
  }
}
