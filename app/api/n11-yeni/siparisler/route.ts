// app/api/n11-yeni/siparisler/route.ts
//
// CNETMOBIL - "N11 (Yeni)" Modül 4: sipariş kutusu (SADECE YÖNETİCİ)
//
// GET                          -> siparişler (panel tablosundan; N11'e istek atmaz) + yazma anahtarı durumu
// GET ?adaylar=<N11 ürün no>   -> o ürün için siparişe atanabilecek IMEI'ler (IMEI değiştirme listesi)
// POST { action: "senkron" }                                  -> N11'den son 7 günün siparişlerini OKUR, yeni kalemlere IMEI atar
// POST { action: "imeiDegistir", orderLineId, eskiImei, yeniImei } -> atanan IMEI'yi değiştir (yalnız panel tablosu)
// POST { action: "onayla", lineIds: [...] }                   -> Created kalemleri N11'de onaylar (Picking). N11'e YAZAR;
//                                                                VARSAYILAN KAPALI: N11_YENI_YAZMA=on olmalı.
// Müşterinin TC/telefon/adres bilgisi saklanmaz ve döndürülmez.

import { NextRequest } from "next/server";

import { getPool, json, requireAdminSession } from "@/app/api/wingsm/score-rules/_shared";
import { n11YazmaAcik } from "@/app/lib/n11-yeni/n11api";
import { atanabilirImeiler, imeiDegistir, siparisListesi, siparisOnayla, siparisSenkronla } from "@/app/lib/n11-yeni/siparis";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(request: NextRequest) {
  const auth = requireAdminSession(request);

  if (!auth.ok) return auth.response;

  try {
    const pool = getPool();
    const urunId = request.nextUrl.searchParams.get("adaylar");

    if (urunId) return json({ success: true, adaylar: await atanabilirImeiler(pool, urunId) });

    return json({ success: true, yazmaAcik: n11YazmaAcik(), siparisler: await siparisListesi(pool) });
  } catch (error) {
    console.error("N11_YENI_SIPARISLER_ERROR:", error);

    return json({ success: false, error: error instanceof Error ? error.message : "Siparişler okunamadı." }, 200);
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

  try {
    const pool = getPool();

    if (body?.action === "senkron") return json({ success: true, ...(await siparisSenkronla(pool, kullanici, body?.gecmis === true ? { gun: 30, gecmis: true } : {})) });

    if (body?.action === "imeiDegistir") {
      await imeiDegistir(pool, String(body.orderLineId ?? ""), String(body.eskiImei ?? ""), String(body.yeniImei ?? ""), kullanici);

      return json({ success: true });
    }

    if (body?.action === "onayla") {
      const lineIds: string[] = Array.isArray(body.lineIds) ? body.lineIds.map(String) : [];

      return json({ success: true, sonuclar: await siparisOnayla(pool, lineIds, kullanici) });
    }

    return json({ success: false, error: "Bilinmeyen işlem." }, 400);
  } catch (error) {
    console.error("N11_YENI_SIPARISLER_POST_ERROR:", error);

    return json({ success: false, error: error instanceof Error ? error.message : "İşlem yapılamadı." }, 200);
  }
}
