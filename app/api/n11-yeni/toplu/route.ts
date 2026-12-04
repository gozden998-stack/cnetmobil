// app/api/n11-yeni/toplu/route.ts
//
// CNETMOBIL - "N11 (Yeni)" toplu cihaz ekleme (SADECE YÖNETİCİ, N11'e YAZMAZ)
//
// POST { action: "plan", metin }                  -> yapıştırılan/yüklenen IMEI listesini gruplar: mevcut ürüne eklenecek / yeni ilan gereken / engelli
// POST { action: "ekle", gruplar: [{urunId, imeiler}] } -> mevcut ürünlere toplu ekler (yalnız panel tablosu)
// Yeni ilan gereken varyantlar için ilan, İlan sihirbazından (ekImeiler ile) açılır.

import { NextRequest } from "next/server";

import { getPool, json, requireAdminSession } from "@/app/api/wingsm/score-rules/_shared";
import { imeiListesiniAyikla, renkEslemeKaydet, topluEkle, topluPlan } from "@/app/lib/n11-yeni/toplu";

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

  try {
    const pool = getPool();

    if (body?.action === "plan") {
      const { imeiler, tekrar, gradeler } = imeiListesiniAyikla(String(body.metin ?? "").slice(0, 200_000));

      return json({ success: true, ...(await topluPlan(pool, imeiler, tekrar, { varsayilan: String(body.grade ?? ""), gradeler })) });
    }

    if (body?.action === "renk-esle") {
      await renkEslemeKaydet(
        pool,
        { marka: String(body.marka ?? ""), model: String(body.model ?? ""), stokRenk: String(body.stokRenk ?? ""), n11Renk: String(body.n11Renk ?? "") },
        `yonetici:${auth.session.userId ?? "-"}`
      );

      return json({ success: true });
    }

    if (body?.action === "ekle") {
      const gruplar = (Array.isArray(body.gruplar) ? body.gruplar : []).map((grup: any) => ({
        urunId: String(grup?.urunId ?? "").trim(),
        imeiler: Array.isArray(grup?.imeiler) ? grup.imeiler.map(String) : [],
      }));

      return json({ success: true, ...(await topluEkle(pool, gruplar, `yonetici:${auth.session.userId ?? "-"}`)) });
    }

    return json({ success: false, error: "Bilinmeyen işlem." }, 400);
  } catch (error) {
    console.error("N11_YENI_TOPLU_ERROR:", error);

    return json({ success: false, error: error instanceof Error ? error.message : "Toplu işlem yapılamadı." }, 200);
  }
}
