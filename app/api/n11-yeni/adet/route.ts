// app/api/n11-yeni/adet/route.ts
//
// CNETMOBIL - "N11 (Yeni)" Modül 2 / Adım B: olması gereken adedi N11'e yaz (SADECE YÖNETİCİ, TEK ÜRÜN)
//
// POST { urunId, beklenenN11Adet, beklenenHedef }  -> N11'e KESİN adet gönderir (görev açar, N11 asenkron işler)
// Plan ekranda görülen değerler (beklenenN11Adet / beklenenHedef) sunucudaki güncel değerlerle birebir uyuşmazsa
// reddedilir. Her gönderim n11_yeni_islemler tablosuna yazılır. VARSAYILAN KAPALI: N11_YENI_YAZMA=on olmadıkça N11'e hiçbir şey gönderilmez.

import { NextRequest } from "next/server";

import { getPool, json, requireAdminSession } from "@/app/api/wingsm/score-rules/_shared";
import { adetYaz } from "@/app/lib/n11-yeni/yaz";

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

  const urunId = String(body?.urunId ?? "").trim();
  const beklenenN11Adet = Number(body?.beklenenN11Adet);
  const beklenenHedef = Number(body?.beklenenHedef);

  if (!urunId || !Number.isInteger(beklenenN11Adet) || !Number.isInteger(beklenenHedef)) {
    return json({ success: false, error: "Ürün, N11 adedi ve hedef adet gerekli." }, 400);
  }

  try {
    const sonuc = await adetYaz(getPool(), urunId, beklenenN11Adet, beklenenHedef, `yonetici:${auth.session.userId ?? "-"}`);

    return json({ success: true, taskId: sonuc.taskId, taskStatus: sonuc.taskStatus, islemId: sonuc.islemId, uygulandi: sonuc.uygulandi });
  } catch (error) {
    console.error("N11_YENI_ADET_ERROR:", error);

    return json({ success: false, error: error instanceof Error ? error.message : "Adet yazılamadı." }, 200);
  }
}
