// scripts/n11-yeni-cron.mjs
//
// CNETMOBIL - "N11 (Yeni)" zamanlayıcı tetikleyicisi
//
// Coolify "Scheduled Task" olarak şu komutla çalıştırılır (önerilen sıklık: her dakika, * * * * *):
//
//   node scripts/n11-yeni-cron.mjs
//
// /api/n11-yeni/cron ucunu çağırır:
//   1) N11 siparişlerini OKUR ve yeni sipariş kalemlerine otomatik IMEI atar (yalnız panel tablolarına yazar).
//   2) Otomatik uzlaştırma motoru: varsayılan PLAN modu, N11'e HİÇBİR şey göndermez.
//      (N11'e yazması için Coolify'da N11_YENI_YAZMA=on VE N11_YENI_OTOMATIK=on gerekir.)
//
// Gerekli ortam değişkenleri (diğer zamanlayıcılarla aynı): APP_URL, WINGSM_SYNC_SECRET.

const appUrl = String(process.env.APP_URL || "").trim().replace(/\/+$/, "");
const secret = String(process.env.WINGSM_SYNC_SECRET || "").trim();

if (!appUrl) {
  console.error("[N11 YENI CRON] APP_URL bulunamadi.");
  process.exit(1);
}

if (!secret) {
  console.error("[N11 YENI CRON] WINGSM_SYNC_SECRET bulunamadi.");
  process.exit(1);
}

const controller = new AbortController();
const timeout = setTimeout(() => controller.abort(), 3 * 60 * 1000);

try {
  const response = await fetch(`${appUrl}/api/n11-yeni/cron`, {
    method: "POST",
    headers: { Accept: "application/json", Authorization: `Bearer ${secret}` },
    cache: "no-store",
    signal: controller.signal,
  });

  const data = await response.json().catch(() => null);

  if (!data) {
    console.error(`[N11 YENI CRON] Gecersiz cevap. HTTP ${response.status}`);
    process.exit(1);
  }

  const s = data.siparis || {};
  const o = data.otomatik || {};
  const c = data.canli || {};

  console.log(
    `[N11 YENI CRON] siparis okunan=${s.okunan ?? "-"} yeni=${s.yeni ?? "-"} atanan=${s.atanan ?? "-"} eksik=${s.eksik ?? "-"} iptal=${s.iptalEdilen ?? "-"} paket(C/P)=${s.paket?.Created ?? "-"}/${s.paket?.Picking ?? "-"} kalem(C/P)=${s.kalem?.Created ?? "-"}/${s.kalem?.Picking ?? "-"} atlanan=${s.atlanan ?? "-"} cift=${s.cift ?? "-"} | ` +
      `canli okunan=${c.okunan ?? "-"} degisen=${c.degisen ?? "-"} hata=${c.hatalar ?? "-"} | uzlastirma mod=${o.mod ?? "-"} aday=${o.aday ?? "-"} planlanan=${o.planlanan ?? "-"} yazilan=${o.yazilan ?? "-"}`
  );

  // Bekleyen ilan varsa N11 ürün senkronunu (online_listings) çalıştır: yeni ürün panele düşsün, cihaz ürüne bağlansın
  if (data.urunSenkronuGerekli) {
    const senkronSifre = String(process.env.N11_SYNC_SECRET || "").trim();

    if (!senkronSifre) {
      console.error("[N11 YENI CRON] Bekleyen ilan var ama N11_SYNC_SECRET tanimli degil: urun senkronu atlandi.");
    } else {
      try {
        const sr = await fetch(`${appUrl}/api/online/n11/import`, { method: "POST", headers: { Accept: "application/json", Authorization: `Bearer ${senkronSifre}` }, cache: "no-store", signal: controller.signal });
        const sd = await sr.json().catch(() => null);

        console.log(`[N11 YENI CRON] urun senkronu http=${sr.status} ok=${sd?.success ?? "-"} urun=${sd?.fetchedUniqueProducts ?? "-"} ${sd?.success ? "" : String(sd?.error || "").slice(0, 200)}`);
      } catch (error) {
        console.error("[N11 YENI CRON] Urun senkronu basarisiz:", error?.name === "AbortError" ? "zaman asimi" : error instanceof Error ? error.message : error);
      }
    }
  }

  for (const mesaj of [...(data.hatalar || []), ...(s.hatalar || []), ...(o.hatalar || [])]) console.error(`[N11 YENI CRON] ${mesaj}`);

  if (!response.ok || data.success !== true) process.exit(1);
} catch (error) {
  console.error("[N11 YENI CRON] Istek basarisiz:", error?.name === "AbortError" ? "zaman asimi" : error instanceof Error ? error.message : error);
  process.exit(1);
} finally {
  clearTimeout(timeout);
}
