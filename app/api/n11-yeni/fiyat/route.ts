// app/api/n11-yeni/fiyat/route.ts
//
// CNETMOBIL - "N11 (Yeni)" Modül 7: fiyat yönetimi (SADECE YÖNETİCİ)
//
// POST { action: "plan", satirlar: [{ urunId, yeniSatis, yeniListe? }] } -> önizleme (N11'e hiçbir şey göndermez)
// POST { action: "yaz",  satirlar: [...] }                                -> geçerli satırların fiyatını N11'e gönderir.
//        N11'e YAZAR; VARSAYILAN KAPALI (N11_YENI_YAZMA=on gerekir). En fazla 200 satır.

import { NextRequest } from "next/server";

import { getPool, json, requireAdminSession } from "@/app/api/wingsm/score-rules/_shared";
import { fiyatPlani, fiyatYaz, type FiyatGirdisi } from "@/app/lib/n11-yeni/fiyat";
import { n11YazmaAcik } from "@/app/lib/n11-yeni/n11api";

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

  const ham: any[] = Array.isArray(body?.satirlar) ? body.satirlar : [];

  if (ham.length === 0 || ham.length > 200) return json({ success: false, error: "1 ile 200 arasında satır gerekli." }, 400);

  const satirlar: FiyatGirdisi[] = ham.map((satir) => ({
    urunId: String(satir?.urunId ?? "").trim(),
    yeniSatis: Number(satir?.yeniSatis),
    yeniListe: satir?.yeniListe === null || satir?.yeniListe === undefined || satir?.yeniListe === "" ? null : Number(satir.yeniListe),
  }));

  try {
    const pool = getPool();

    if (body?.action === "plan") return json({ success: true, yazmaAcik: n11YazmaAcik(), plan: await fiyatPlani(pool, satirlar) });

    if (body?.action === "yaz") return json({ success: true, ...(await fiyatYaz(pool, satirlar, `yonetici:${auth.session.userId ?? "-"}`)) });

    return json({ success: false, error: "Bilinmeyen işlem." }, 400);
  } catch (error) {
    console.error("N11_YENI_FIYAT_ERROR:", error);

    return json({ success: false, error: error instanceof Error ? error.message : "Fiyat işlemi yapılamadı." }, 200);
  }
}
