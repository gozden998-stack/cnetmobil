// app/api/n11-yeni/cron/route.ts
//
// CNETMOBIL - "N11 (Yeni)" zamanlayıcı ucu (sunucu-sunucu, Authorization: Bearer WINGSM_SYNC_SECRET)
//
// 1) Siparişleri N11'den OKUR ve yeni kalemlere otomatik IMEI atar (yalnız panel tablolarına yazar).
// 2) Otomatik uzlaştırma motorunu çalıştırır: varsayılan PLAN modu, N11'e HİÇBİR şey göndermez.
// Henüz hiçbir zamanlayıcıya bağlı değildir (scripts/n11-yeni-cron.mjs bu ucu çağırır).

import { NextRequest } from "next/server";
import crypto from "crypto";

import { getPool, json } from "@/app/api/wingsm/score-rules/_shared";
import { bekleyenleriBagla } from "@/app/lib/n11-yeni/anahtar";
import { canliAdetYenile, otomatikCalistir } from "@/app/lib/n11-yeni/otomatik";
import { siparisSenkronla } from "@/app/lib/n11-yeni/siparis";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

function cronYetkili(request: NextRequest) {
  const secret = String(process.env.WINGSM_SYNC_SECRET || "").trim();

  if (!secret) return false;

  const alinan = Buffer.from(String(request.headers.get("authorization") || ""), "utf8");
  const beklenen = Buffer.from(`Bearer ${secret}`, "utf8");

  return alinan.length === beklenen.length && crypto.timingSafeEqual(alinan, beklenen);
}

export async function POST(request: NextRequest) {
  if (!cronYetkili(request)) return json({ success: false, error: "Yetkisiz." }, 401);

  const pool = getPool();
  const hatalar: string[] = [];
  let siparis: Awaited<ReturnType<typeof siparisSenkronla>> | null = null;
  let otomatik: Awaited<ReturnType<typeof otomatikCalistir>> | null = null;
  let canli: Awaited<ReturnType<typeof canliAdetYenile>> | null = null;

  try {
    siparis = await siparisSenkronla(pool, "otomatik");
  } catch (error) {
    hatalar.push(`Siparişler: ${error instanceof Error ? error.message : String(error)}`);
  }

  // Önce N11'in canlı adedini panel kopyasına al, uzlaştırma güncel veriyle karar versin
  try {
    canli = await canliAdetYenile(pool);
  } catch (error) {
    hatalar.push(`Canlı adet: ${error instanceof Error ? error.message : String(error)}`);
  }

  try {
    otomatik = await otomatikCalistir(pool, "otomatik");
  } catch (error) {
    hatalar.push(`Uzlaştırma: ${error instanceof Error ? error.message : String(error)}`);
  }

  // Panelden açılıp N11'de oluşmuş ilanları ürüne bağla; N11 ürün senkronu (online_listings) bekleyen ilan varsa dakikada bir, yoksa 3 dk'da bir tetiklenir
  let urunSenkronuGerekli = false;
  let baglanan = 0;

  try {
    baglanan = await bekleyenleriBagla(pool);

    const bekleyen = await pool.query(
      `SELECT
         (SELECT count(*)::int FROM public.n11_yeni_bekleyen WHERE durum = 'BEKLIYOR' AND created_at > now() - interval '3 hours') AS bekleyen,
         (SELECT max(last_synced_at) FROM public.online_listings WHERE channel = 'N11') AS son`
    );
    const satir = bekleyen.rows[0] ?? {};
    const sonMs = satir.son ? new Date(satir.son).getTime() : 0;

    const gecenMs = Date.now() - sonMs;

    // Bekleyen ilan varsa dakikada bir (ilan N11'de oluşur oluşmaz panele düşsün); yoksa da en az 3 dk'da bir (N11 panelinden elle açılan ürünler için)
    urunSenkronuGerekli = (Number(satir.bekleyen) > 0 && gecenMs > 50 * 1000) || gecenMs > 3 * 60 * 1000;
  } catch (error) {
    hatalar.push(`Bekleyen ilanlar: ${error instanceof Error ? error.message : String(error)}`);
  }

  return json({ success: hatalar.length === 0, siparis, canli, otomatik, baglanan, urunSenkronuGerekli, hatalar });
}
