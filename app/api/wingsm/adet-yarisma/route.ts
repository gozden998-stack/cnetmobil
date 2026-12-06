// app/api/wingsm/adet-yarisma/route.ts
//
// CNETMOBIL - Aralık 2026 Cihaz Adet Yarışması (SADECE YÖNETİCİ)
//
// GET  ?kanal=cmr|vdf                      -> ayar + hedefler + yöneticinin son canlı (test) sonucu + son yayın bilgisi (hesap yapmaz)
// POST { kanal, action: "hesapla" }        -> canlı (test) hesap: yalnız yönetici görür
// POST { kanal, action: "yayinla" }        -> hesabı YAYIN olarak kaydeder (personel bugünün raporu olarak görür); 12:30 otomatiğini beklemez
// POST { kanal, action: "ayar", ... }      -> tarihler, sayılan sınıflar, ödül puanları, ön koşul metni
// POST { kanal, action: "hedefKaydet", metin } -> "Ad ; Mağaza ; Hedef" satırlarıyla hedef listesini TAMAMEN değiştirir
// WingSM'e yazılmaz; resmi Değer Puan raporu/arşivi değişmez.

import { NextRequest } from "next/server";

import { DegerPuanInputError } from "@/app/api/wingsm/_deger-puan-compute";
import { getPool, json, requireAdminSession } from "@/app/api/wingsm/score-rules/_shared";
import { isIsoDate } from "@/app/api/wingsm/yarisma/_yarisma";

import { adetKanal, ADET_MAGAZALAR, getAdetConfig, getAdetHedefleri, getAdetSonuc, hedefMetniniCoz, hesaplaAdet, saveAdetConfig, saveAdetHedefleri, sinifAnahtari } from "./_adet";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(request: NextRequest) {
  const auth = requireAdminSession(request);

  if (!auth.ok) return auth.response;

  const kanal = adetKanal(request.nextUrl.searchParams.get("kanal"));

  if (!kanal) return json({ success: false, error: "Kanal geçersiz." }, 400);

  try {
    const pool = getPool();
    const config = await getAdetConfig(pool, kanal);
    const yayin: any = await getAdetSonuc(pool, config.id, "yayin");

    return json({
      success: true,
      config,
      magazalar: ADET_MAGAZALAR[kanal],
      targets: await getAdetHedefleri(pool, config),
      result: await getAdetSonuc(pool, config.id, "test"),
      published: yayin ? { computedAt: yayin.computedAt, range: yayin.range ?? null } : null,
    });
  } catch (error) {
    return json({ success: false, error: error instanceof Error ? error.message : "Yarışma okunamadı." }, 200);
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

  const kanal = adetKanal(body?.kanal);

  if (!kanal) return json({ success: false, error: "Kanal geçersiz." }, 400);

  try {
    const pool = getPool();
    const config = await getAdetConfig(pool, kanal);

    if (body?.action === "ayar") {
      for (const alan of ["startDate", "endDate", "countFrom", "publishFrom"] as const) {
        if (body[alan] === undefined) continue;
        if (!isIsoDate(body[alan])) return json({ success: false, error: `${alan} geçerli bir tarih olmalı (YYYY-AA-GG).` }, 400);

        config[alan] = body[alan];
      }

      if (config.countFrom > config.endDate || config.startDate > config.endDate) return json({ success: false, error: "Tarih sırası geçersiz (başlangıç bitişten sonra olamaz)." }, 400);

      if (body.siniflar !== undefined) {
        const liste = (Array.isArray(body.siniflar) ? body.siniflar : String(body.siniflar).split(/[,;\n]+/)).map((deger: unknown) => sinifAnahtari(deger)).filter(Boolean);

        if (liste.length === 0 || liste.length > 20) return json({ success: false, error: "En az 1, en çok 20 sınıf girilmeli." }, 400);

        config.siniflar = Array.from(new Set<string>(liste));
      }

      if (body.puanlar !== undefined) {
        const puanlar = (Array.isArray(body.puanlar) ? body.puanlar : String(body.puanlar).split(/[,;\s]+/)).filter((deger: unknown) => String(deger).trim() !== "").map(Number);

        if (puanlar.length < 1 || puanlar.length > 10 || puanlar.some((puan: number) => !Number.isFinite(puan) || puan < 0 || puan > 1000)) return json({ success: false, error: "Ödül puanları 1-10 adet, 0-1000 arası sayı olmalı." }, 400);

        config.puanlar = puanlar;
      }

      if (body.onKosul !== undefined) config.onKosul = String(body.onKosul).slice(0, 600);
      if (body.title !== undefined && String(body.title).trim()) config.title = String(body.title).trim().slice(0, 120);

      await saveAdetConfig(pool, config);

      return json({ success: true, config });
    }

    if (body?.action === "hedefKaydet") {
      const cozum = hedefMetniniCoz(kanal, String(body.metin ?? ""));

      if (!cozum.ok) return json({ success: false, error: cozum.error }, 400);

      await saveAdetHedefleri(pool, config, cozum.rows);

      return json({ success: true, targets: await getAdetHedefleri(pool, config) });
    }

    if (body?.action === "hesapla") return json({ ...(await hesaplaAdet(pool, config, "test")), success: true });

    if (body?.action === "yayinla") return json({ ...(await hesaplaAdet(pool, config, "yayin")), success: true });

    return json({ success: false, error: "Bilinmeyen işlem." }, 400);
  } catch (error) {
    if (error instanceof DegerPuanInputError) return json({ success: false, error: error.message }, 400);

    console.error("ADET_YARISMA_ERROR:", error);

    return json({ success: false, error: error instanceof Error ? error.message : "Yarışma hesaplanamadı." }, 200);
  }
}
