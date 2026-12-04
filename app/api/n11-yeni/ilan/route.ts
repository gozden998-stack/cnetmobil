// app/api/n11-yeni/ilan/route.ts
//
// CNETMOBIL - "N11 (Yeni)" Modül 3 / Adım B: yeni N11 ilanı açma (SADECE YÖNETİCİ)
//
// GET ?imei=<15 hane>              -> stoktaki cihazın bilgileri, mağaza varsayılanları, aynı varyant N11'de var mı (OKUR)
// GET ?acilan=1[&sorgula=1]        -> panelden açılan ilanlar (sorgula=1: bekleyenlerin N11 görev sonucunu OKUR)
// POST { action: "katalogAra", varyant }                  -> N11 kataloğunda yenilenmiş ürün ara (OKUR)
// POST { action: "plan", ...girdi }                       -> önizleme: doğrulama + N11'e gidecek istek (N11'e göndermez)
// POST { action: "ac", ...girdi }                         -> ilanı N11'e gönderir. N11'e YAZAR; VARSAYILAN KAPALI (N11_YENI_YAZMA=on).

import { NextRequest } from "next/server";

import { getPool, json, requireAdminSession } from "@/app/api/wingsm/score-rules/_shared";
import { acilanIlanlar, ilanAc, ilanCihazi, ilanPlani, katalogAra, magazaVarsayilanlari, mevcutVaryant, type IlanGirdisi, type Varyant } from "@/app/lib/n11-yeni/ilan";
import { n11YazmaAcik } from "@/app/lib/n11-yeni/n11api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(request: NextRequest) {
  const auth = requireAdminSession(request);

  if (!auth.ok) return auth.response;

  try {
    const pool = getPool();
    const params = request.nextUrl.searchParams;

    if (params.get("acilan")) return json({ success: true, ilanlar: await acilanIlanlar(pool, Boolean(params.get("sorgula"))) });

    const imei = String(params.get("imei") ?? "").trim();
    const { cihaz, engel } = await ilanCihazi(pool, imei);

    return json({ success: true, yazmaAcik: n11YazmaAcik(), cihaz, engel, varsayilan: await magazaVarsayilanlari(pool), mevcut: await mevcutVaryant(pool, cihaz.varyant) });
  } catch (error) {
    console.error("N11_YENI_ILAN_ERROR:", error);

    return json({ success: false, error: error instanceof Error ? error.message : "İşlem yapılamadı." }, 200);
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

  const girdi: IlanGirdisi = {
    imei: String(body?.imei ?? "").trim(),
    varyant: {
      marka: String(body?.varyant?.marka ?? ""),
      model: String(body?.varyant?.model ?? ""),
      hafiza: String(body?.varyant?.hafiza ?? ""),
      renk: String(body?.varyant?.renk ?? ""),
      grade: String(body?.varyant?.grade ?? ""),
      garanti: String(body?.varyant?.garanti ?? ""),
    } as Varyant,
    katalogId: String(body?.katalogId ?? "").trim(),
    katalogBasligi: String(body?.katalogBasligi ?? ""),
    katalogUsc: String(body?.katalogUsc ?? ""),
    satis: Number(body?.satis),
    liste: body?.liste === null || body?.liste === undefined || body?.liste === "" ? null : Number(body.liste),
    vatRate: Number(body?.vatRate),
    hazirlikGunu: Number(body?.hazirlikGunu),
    kargoSablonu: String(body?.kargoSablonu ?? ""),
    ekImeiler: Array.isArray(body?.ekImeiler) ? body.ekImeiler.map(String).slice(0, 500) : [],
  };

  try {
    const pool = getPool();

    if (body?.action === "katalogAra") return json({ success: true, ...(await katalogAra(pool, girdi.varyant)) });
    if (body?.action === "plan") return json({ success: true, plan: await ilanPlani(pool, girdi) });
    if (body?.action === "ac") return json({ success: true, ...(await ilanAc(pool, girdi, `yonetici:${auth.session.userId ?? "-"}`)) });

    return json({ success: false, error: "Bilinmeyen işlem." }, 400);
  } catch (error) {
    console.error("N11_YENI_ILAN_POST_ERROR:", error);

    return json({ success: false, error: error instanceof Error ? error.message : "İşlem yapılamadı." }, 200);
  }
}
