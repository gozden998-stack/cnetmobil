// app/api/wingsm/adet-yarisma/auto/route.ts
//
// CNETMOBIL - Cihaz Adet Yarışması - GÜNLÜK OTOMATİK YAYIN (CMR + Vodafone)
//
// Zamanlayıcı (deger-puan-auto-cron.mjs, 10 dakikada bir) çağırır; KARARI BU UÇ verir:
//   - publishFrom'dan (ya da başlangıcın ertesi gününden) bitişten bir gün öncesine kadar,
//   - Türkiye saatiyle 12:30'dan sonra, günde bir kez (kanal başına), dünün verisine kadar hesaplanır.
// GÜVENLİK: sadece sunucu-sunucu, Authorization: Bearer WINGSM_SYNC_SECRET.

import { NextRequest } from "next/server";
import crypto from "crypto";

import { getPool, json } from "../../score-rules/_shared";
import { ensureYarismaTables, istanbulDateAndMinutes } from "../../yarisma/_yarisma";
import { ADET_AUTO_DAKIKA, adetOtomatikGunMu, getAdetConfig, hesaplaAdet, type AdetKanal } from "../_adet";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

function isCronAuthorized(request: NextRequest) {
  const secret = String(process.env.WINGSM_SYNC_SECRET || "").trim();

  if (!secret) return false;

  const received = Buffer.from(String(request.headers.get("authorization") || ""), "utf8");
  const expected = Buffer.from(`Bearer ${secret}`, "utf8");

  return received.length === expected.length && crypto.timingSafeEqual(received, expected);
}

export async function POST(request: NextRequest) {
  if (!isCronAuthorized(request)) return json({ success: false, error: "Yetkisiz." }, 401);

  const { date: bugun, minutes } = istanbulDateAndMinutes(new Date());
  const pool = getPool();
  const sonuclar: Record<string, unknown> = {};

  try {
    await ensureYarismaTables(pool);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS public.yarisma_auto_runs (
        league_id TEXT NOT NULL,
        run_date DATE NOT NULL,
        started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        finished_at TIMESTAMPTZ,
        PRIMARY KEY (league_id, run_date)
      )
    `);

    for (const kanal of ["cmr", "vdf"] as AdetKanal[]) {
      try {
        const config = await getAdetConfig(pool, kanal);

        if (!adetOtomatikGunMu(bugun, config)) {
          sonuclar[kanal] = "YARISMA_DISI_GUN";
          continue;
        }

        if (minutes < ADET_AUTO_DAKIKA) {
          sonuclar[kanal] = "HENUZ_SAAT_DEGIL";
          continue;
        }

        const claim = await pool.query(
          `INSERT INTO public.yarisma_auto_runs (league_id, run_date, started_at)
           VALUES ($1, $2::date, now())
           ON CONFLICT (league_id, run_date) DO UPDATE SET started_at = now()
           WHERE public.yarisma_auto_runs.finished_at IS NULL AND public.yarisma_auto_runs.started_at < now() - interval '15 minutes'
           RETURNING run_date`,
          [config.id, bugun]
        );

        if (!claim.rows[0]) {
          sonuclar[kanal] = "BUGUN_ZATEN_HESAPLANDI";
          continue;
        }

        try {
          const sonuc: any = await hesaplaAdet(pool, config, "yayin");

          await pool.query(`UPDATE public.yarisma_auto_runs SET finished_at = now() WHERE league_id = $1 AND run_date = $2::date`, [config.id, bugun]);
          sonuclar[kanal] = sonuc?.empty ? "VERI_YOK" : "HESAPLANDI";
        } catch (error) {
          // Başarısızsa kayıt geri alınır: bir sonraki çağrıda tekrar denenir. Bir kanalın hatası diğerini engellemez.
          await pool.query(`DELETE FROM public.yarisma_auto_runs WHERE league_id = $1 AND run_date = $2::date AND finished_at IS NULL`, [config.id, bugun]).catch(() => undefined);
          console.error(`ADET_YARISMA_AUTO_ERROR (${kanal}):`, error);
          sonuclar[kanal] = `HATA: ${error instanceof Error ? error.message : String(error)}`;
        }
      } catch (error) {
        sonuclar[kanal] = `HATA: ${error instanceof Error ? error.message : String(error)}`;
      }
    }

    return json({ success: true, today: bugun, sonuclar });
  } catch (error) {
    console.error("ADET_YARISMA_AUTO_ERROR:", error);

    return json({ success: false, error: error instanceof Error ? error.message : "Otomatik yarışma hesabı başarısız." }, 500);
  }
}
