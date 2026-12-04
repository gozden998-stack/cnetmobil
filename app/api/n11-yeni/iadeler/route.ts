// app/api/n11-yeni/iadeler/route.ts
//
// CNETMOBIL - "N11 (Yeni)" Modül 5: iade talepleri (SADECE YÖNETİCİ)
//
// GET ?durum=REQUESTED&sayfa=0   -> N11'den iade talepleri (OKUR) + yazma anahtarı durumu
// GET ?sebepler=1                -> ret ve erteleme sebepleri (OKUR)
// POST { action: "onayla", id }                              -> iadeyi onayla        } N11'e YAZAR; VARSAYILAN KAPALI
// POST { action: "ertele", id, sebepId, gun, not }           -> değerlendirmeyi ertele } (N11_YENI_YAZMA=on gerekir)
// POST { action: "reddet", id, sebepId, not }                -> iadeyi reddet (kargo kampanyası ile)

import { NextRequest } from "next/server";

import { getPool, json, requireAdminSession } from "@/app/api/wingsm/score-rules/_shared";
import { iadeErtele, iadeListele, iadeOnayla, iadeReddet, iadeSebepleri, type IadeDurumu } from "@/app/lib/n11-yeni/iade";
import { n11YazmaAcik } from "@/app/lib/n11-yeni/n11api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

const DURUMLAR = new Set(["REQUESTED", "APPROVAL_WAITING", "PENDING", "PENDED", "APPROVED", "DENIED", "CANCELLED", "MANUAL_REFUND", "ALL"]);

export async function GET(request: NextRequest) {
  const auth = requireAdminSession(request);

  if (!auth.ok) return auth.response;

  try {
    const params = request.nextUrl.searchParams;

    if (params.get("sebepler")) return json({ success: true, ...(await iadeSebepleri()) });

    const durum = String(params.get("durum") || "REQUESTED").toUpperCase();

    if (!DURUMLAR.has(durum)) return json({ success: false, error: "Geçersiz iade durumu." }, 400);

    return json({ success: true, yazmaAcik: n11YazmaAcik(), ...(await iadeListele(getPool(), durum as IadeDurumu, Number(params.get("sayfa")) || 0)) });
  } catch (error) {
    console.error("N11_YENI_IADELER_ERROR:", error);

    return json({ success: false, error: error instanceof Error ? error.message : "İadeler okunamadı." }, 200);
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

  const kullanici = `yonetici:${auth.session.userId ?? "-"}`;
  const id = String(body?.id ?? "").trim();

  try {
    const pool = getPool();

    if (body?.action === "onayla") {
      await iadeOnayla(pool, id, kullanici);

      return json({ success: true });
    }

    if (body?.action === "ertele") {
      await iadeErtele(pool, id, String(body.sebepId ?? ""), Number(body.gun), String(body.not ?? ""), kullanici);

      return json({ success: true });
    }

    if (body?.action === "reddet") {
      await iadeReddet(pool, id, String(body.sebepId ?? ""), String(body.not ?? ""), kullanici);

      return json({ success: true });
    }

    return json({ success: false, error: "Bilinmeyen işlem." }, 400);
  } catch (error) {
    console.error("N11_YENI_IADELER_POST_ERROR:", error);

    return json({ success: false, error: error instanceof Error ? error.message : "İşlem yapılamadı." }, 200);
  }
}
