// app/api/stok-sayim/route.ts
//
// CNETMOBIL - Depo sayımı uçları (SADECE YÖNETİCİ). Stok kaydını DEĞİŞTİRMEZ; yalnız kendi stok_sayim* tablolarına yazar.
//
// GET  /api/stok-sayim?depo=CNET          -> o depodaki son sayımlar
// GET  /api/stok-sayim?id=12              -> sayım özeti + son okutmalar
// GET  /api/stok-sayim?id=12&rapor=1      -> özet + eksik listesi + fazla listesi (tam rapor)
// POST { action: "baslat", depo }         -> yeni sayım (o depoda açık olan varsa onu döndürür)
// POST { action: "okut", id, imei }       -> tek barkod okutma
// POST { action: "bitir", id }            -> sayımı kapatır

import { NextRequest } from "next/server";

import { getPool, json, requireAdminSession } from "@/app/api/wingsm/score-rules/_shared";
import { SAYIM_DEPOLARI, eksikListe, fazlaListe, getSayim, imeiOkut, listSayimlar, sayimBaslat, sayimBitir, sonOkumalar } from "@/app/lib/stok-sayim";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

const hata = (error: unknown, fallback: string) => json({ success: false, error: error instanceof Error ? error.message : fallback }, 200);

const depoGecerli = (depo: string) => (SAYIM_DEPOLARI as readonly string[]).includes(depo);

export async function GET(request: NextRequest) {
  const auth = requireAdminSession(request);

  if (!auth.ok) return auth.response;

  try {
    const pool = getPool();
    const params = request.nextUrl.searchParams;
    const idParam = params.get("id");

    if (!idParam) {
      const depo = String(params.get("depo") || "").trim().toUpperCase();

      return json({ success: true, depolar: SAYIM_DEPOLARI, sayimlar: await listSayimlar(pool, depo && depoGecerli(depo) ? depo : null) });
    }

    const id = Number(idParam);
    const sayim = Number.isInteger(id) && id > 0 ? await getSayim(pool, id) : null;

    if (!sayim) return json({ success: false, error: "Sayım bulunamadı." }, 200);

    if (params.get("rapor") === "1") {
      const [eksik, fazla] = await Promise.all([eksikListe(pool, id), fazlaListe(pool, id)]);

      return json({ success: true, sayim, eksik, fazla });
    }

    return json({ success: true, sayim, son: await sonOkumalar(pool, id) });
  } catch (error) {
    return hata(error, "Sayım okunamadı.");
  }
}

export async function POST(request: NextRequest) {
  const auth = requireAdminSession(request);

  if (!auth.ok) return auth.response;

  let body: Record<string, unknown> = {};

  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return json({ success: false, error: "Geçersiz istek." }, 200);
  }

  const kim = `yönetici${auth.session.userId ? ` #${auth.session.userId}` : ""}`;

  try {
    const pool = getPool();
    const action = String(body.action || "");

    if (action === "baslat") {
      const depo = String(body.depo || "").trim().toUpperCase();

      if (!depoGecerli(depo)) return json({ success: false, error: "Geçersiz depo." }, 200);

      const sonuc = await sayimBaslat(pool, depo, kim);

      return json({ success: true, sayim: sonuc.sayim, yeni: sonuc.yeni, son: await sonOkumalar(pool, sonuc.sayim.id) });
    }

    const id = Number(body.id);

    if (!Number.isInteger(id) || id <= 0) return json({ success: false, error: "Sayım numarası gerekli." }, 200);

    if (action === "okut") {
      const sonuc = await imeiOkut(pool, id, String(body.imei ?? ""), kim);

      return json({ success: true, okutma: sonuc, sayim: await getSayim(pool, id) });
    }

    if (action === "bitir") {
      const sayim = await sayimBitir(pool, id);

      if (!sayim) return json({ success: false, error: "Sayım bulunamadı." }, 200);

      return json({ success: true, sayim });
    }

    return json({ success: false, error: "Bilinmeyen işlem." }, 200);
  } catch (error) {
    return hata(error, "Sayım işlemi başarısız.");
  }
}
