// scripts/fatura-cron.mjs
//
// CNETMOBIL - "Faturalar" zamanlayıcı tetikleyicisi (Uyumsoft + e-Logo -> DB; entegratörlere YAZMAZ)
//
// Coolify "Scheduled Task" olarak şu komutla çalıştırılır (önerilen sıklık: her 15 dakika, */15 * * * *):
//
//   node scripts/fatura-cron.mjs
//
// /api/faturalar/senkron ucunu çağırır. İlk kurulumda yıl başından bugüne kadar birkaç çalıştırmada tamamlanır.
// Gerekli ortam değişkenleri: APP_URL, WINGSM_SYNC_SECRET (zamanlayıcıların ortağı).
// Uygulama tarafında: UYUMSOFT_KULLANICI, UYUMSOFT_SIFRE (Cennet), UYUMSOFT_CNETMOBIL_KULLANICI, UYUMSOFT_CNETMOBIL_SIFRE (Cnetmobil),
// ELOGO_KULLANICI, ELOGO_SIFRE (yoksa o kaynak atlanır).

const appUrl = String(process.env.APP_URL || "").trim().replace(/\/+$/, "");
const secret = String(process.env.WINGSM_SYNC_SECRET || "").trim();

if (!appUrl) {
  console.error("[FATURA CRON] APP_URL bulunamadi.");
  process.exit(1);
}

if (!secret) {
  console.error("[FATURA CRON] WINGSM_SYNC_SECRET bulunamadi.");
  process.exit(1);
}

const controller = new AbortController();
const timeout = setTimeout(() => controller.abort(), 6 * 60 * 1000);

try {
  const response = await fetch(`${appUrl}/api/faturalar/senkron`, {
    method: "POST",
    headers: { Accept: "application/json", Authorization: `Bearer ${secret}` },
    cache: "no-store",
    signal: controller.signal,
  });
  const data = await response.json().catch(() => null);

  if (!data) {
    console.error(`[FATURA CRON] Gecersiz cevap. HTTP ${response.status}`);
    process.exit(1);
  }

  if (!data.calisti) {
    console.log(`[FATURA CRON] ${data.mesaj || data.error || "calismadi"}`);
  } else {
    const e = data.elogo || {};
    const hesaplar = data.hesaplar || { CENNET: data.uyumsoft || {} };
    const uyumsoftMetin = Object.entries(hesaplar)
      .map(([kod, u]) => `uyumsoft ${kod} ay=${u.yazilanAy ?? "-"} ${u.atlandi ? `atlandi(${u.atlandi}) ` : ""}${u.hata ? `HATA(${u.hata}) ` : ""}`)
      .join("| ");

    console.log(
      `[FATURA CRON] ${uyumsoftMetin}| ` +
        `elogo eklenen=${e.eklenen ?? "-"} okunamayan=${e.okunamayan ?? "-"} tamam=${e.tamam ?? "-"} ilerleme=${e.ilerleme ?? "-"} ${e.atlandi ? `atlandi(${e.atlandi}) ` : ""}${e.hata ? `HATA(${e.hata})` : ""}`
    );
  }

  if (!response.ok || data.success !== true) process.exit(1);
} catch (error) {
  console.error("[FATURA CRON] Istek basarisiz:", error?.name === "AbortError" ? "zaman asimi" : error instanceof Error ? error.message : error);
  process.exit(1);
} finally {
  clearTimeout(timeout);
}
