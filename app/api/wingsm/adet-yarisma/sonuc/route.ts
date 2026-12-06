// app/api/wingsm/adet-yarisma/sonuc/route.ts
//
// CNETMOBIL - Cihaz Adet Yarışması - KAYITLI SONUCU OKU (hesap yapmaz)
//   GET ?kanal=cmr|vdf[&gun=YYYY-MM-DD][&kaynak=test]
//   Yönetici + ilgili kanalın girişleri (CMR mağazaları / VODAFONE KANALI) görür; diğerleri 403.
//   Personel YALNIZ her gün 12:30'daki otomatik "yayın" sonucunu görür (hedef rakamı, satıcı kodu verilmez).
//   Yönetici ?kaynak=test ile kendi canlı hesabını önizler.

import { NextRequest } from "next/server";

import { getPool, json, requireValidSession } from "../../score-rules/_shared";
import { CMR_BRANCH_LABELS } from "../../gidisat/_gidisat";
import { getPublishedForDay, isIsoDate, todayInTurkey } from "../../yarisma/_yarisma";
import { adetKanal, adetMagazaGorunumu, adetOtomatikGunMu, adetSonYayinGunu, getAdetConfig, getAdetSonuc } from "../_adet";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

const ayni = (a: unknown, b: unknown) => String(a ?? "").trim().toLocaleUpperCase("tr-TR") === String(b ?? "").trim().toLocaleUpperCase("tr-TR");

export async function GET(request: NextRequest) {
  const auth = requireValidSession(request);

  if (!auth.ok) return auth.response;

  const kanal = adetKanal(request.nextUrl.searchParams.get("kanal"));

  if (!kanal) return json({ success: false, error: "Kanal geçersiz." }, 400);

  const isAdmin = auth.session.role === "admin";
  const sube = String(auth.session.branch ?? "").trim();
  const izinli = kanal === "cmr" ? CMR_BRANCH_LABELS.some((etiket) => ayni(etiket, sube)) : ayni(sube, "VODAFONE KANALI");

  if (!isAdmin && !izinli) return json({ success: false, error: "Bu ekran sadece ilgili kanalın mağazalarına açıktır." }, 403);

  try {
    const pool = getPool();
    const config = await getAdetConfig(pool, kanal);
    const kaynak = isAdmin && request.nextUrl.searchParams.get("kaynak") === "test" ? "test" : "yayin";
    const bugun = todayInTurkey();
    const gunParam = request.nextUrl.searchParams.get("gun");
    const gun = isIsoDate(gunParam) && gunParam < bugun ? gunParam : bugun;
    const sonuc = kaynak === "test" ? await getAdetSonuc(pool, config.id, "test") : await getPublishedForDay(pool, config.id, gun);
    const bugunYok = gun === bugun && !sonuc;
    const sonYayin = adetSonYayinGunu(config);
    const gunBilgisi =
      kaynak === "test"
        ? {}
        : {
            gun,
            today: bugun,
            minGun: config.publishFrom,
            sonYayinGunu: sonYayin,
            // Yayın henüz başlamadıysa "bekleniyor" değil "yakında"
            baslamadi: bugun < config.publishFrom,
            bekleniyor: bugunYok && adetOtomatikGunMu(bugun, config),
            donemSonu: bugunYok && bugun > sonYayin,
            bulunamadi: gun !== bugun && !sonuc,
          };

    const ozetConfig = { title: config.title, startDate: config.startDate, endDate: config.endDate, puanlar: config.puanlar, onKosul: config.onKosul, kanal };

    if (!sonuc || (sonuc as any).empty || !Array.isArray((sonuc as any).standing)) {
      return json({ success: true, hasResult: false, config: ozetConfig, myBranch: sube, kaynak, ...gunBilgisi });
    }

    return json({ ...adetMagazaGorunumu(sonuc as Record<string, any>), myBranch: sube, kaynak, ...gunBilgisi });
  } catch (error) {
    console.error("ADET_YARISMA_SONUC_ERROR:", error);

    return json({ success: false, error: error instanceof Error ? error.message : "Sonuç alınamadı." }, 500);
  }
}
