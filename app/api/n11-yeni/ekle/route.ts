// app/api/n11-yeni/ekle/route.ts
//
// CNETMOBIL - "N11 (Yeni)" Modül 3 / Adım A: mevcut N11 ürününe cihaz ekleme (SADECE YÖNETİCİ, N11'e YAZMAZ)
//
// GET ?urun=<N11 ürün no>            -> bu ürüne eklenebilecek (stokta, başka ürüne bağlı olmayan) IMEI'ler
// POST { urunId, imeiler: [...] }    -> IMEI'leri ürüne bağla (yalnız panel tablosu); olması gereken adet artar.
// N11'deki adedi artırmak ayrı adımdır (ürün detayındaki "N11 adedini X yap").

import { NextRequest } from "next/server";

import { getPool, json, requireAdminSession } from "@/app/api/wingsm/score-rules/_shared";
import { cihazEkle, eklemeTanisi, eklenebilirCihazlar } from "@/app/lib/n11-yeni/ekle";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(request: NextRequest) {
  const auth = requireAdminSession(request);

  if (!auth.ok) return auth.response;

  try {
    const urunId = String(request.nextUrl.searchParams.get("urun") ?? "").trim();

    if (!urunId) return json({ success: false, error: "Ürün numarası gerekli." }, 400);

    const pool = getPool();
    const cihazlar = await eklenebilirCihazlar(pool, urunId, request.nextUrl.searchParams.get("hepsi") === "1");
    // Teşhis bilgisi (neden az cihaz var); hata verirse liste yine döner
    const tani = await eklemeTanisi(pool, urunId).catch((error) => {
      console.error("N11_YENI_EKLEME_TANISI_ERROR:", error);

      return null;
    });

    return json({ success: true, cihazlar, tani });
  } catch (error) {
    console.error("N11_YENI_EKLE_ERROR:", error);

    return json({ success: false, error: error instanceof Error ? error.message : "Cihazlar okunamadı." }, 200);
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
    const sonuc = await cihazEkle(getPool(), String(body?.urunId ?? "").trim(), Array.isArray(body?.imeiler) ? body.imeiler.map(String) : [], `yonetici:${auth.session.userId ?? "-"}`);

    return json({ success: true, ...sonuc });
  } catch (error) {
    console.error("N11_YENI_EKLE_POST_ERROR:", error);

    return json({ success: false, error: error instanceof Error ? error.message : "Cihaz eklenemedi." }, 200);
  }
}
