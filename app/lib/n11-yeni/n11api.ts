// app/lib/n11-yeni/n11api.ts
//
// CNETMOBIL - "N11 (Yeni)" N11 API istemcisi (yazma): stok adedi gönderme
// Eski N11 koduna bağımlı değildir (eski kod ileride silinecek).
// N11 REST: POST /ms/product/tasks/price-stock-update  { payload: { integrator, skus: [{ stockCode, quantity }] } }
// Sonuç asenkrondur (task); gerçek adet bir sonraki N11 yenilemesinde panele yansır.

const URL_STOK = "https://api.n11.com/ms/product/tasks/price-stock-update";
const ENTEGRATOR = "CNETMOBIL";

export type N11GorevSonucu = {
  taskId: string | null;
  taskStatus: string;
  taskType: string;
  reasons: unknown[];
  requestPayload: unknown;
  responsePayload: unknown;
};

function kimlik() {
  const appKey = String(process.env.N11_APP_KEY || "").trim();
  const appSecret = String(process.env.N11_APP_SECRET || "").trim();

  if (!appKey || !appSecret) throw new Error("N11_APP_KEY veya N11_APP_SECRET eksik.");

  return { appKey, appSecret };
}

// GÜVENLİK ANAHTARI (varsayılan KAPALI): panel N11'e adet/stok yazmaz. Yazmayı açmak için ortam değişkeni
// N11_YENI_YAZMA=on olmalı. Her yazma ayrıca yönetici onayıyla yapılır; otomatik yazma için N11_YENI_OTOMATIK=on da gerekir.
export function n11YazmaAcik() {
  return String(process.env.N11_YENI_YAZMA || "").trim().toLowerCase() === "on";
}

export function n11OtomatikAcik() {
  return n11YazmaAcik() && String(process.env.N11_YENI_OTOMATIK || "").trim().toLowerCase() === "on";
}

export async function n11StokAdediGonder(stockCode: string, quantity: number): Promise<N11GorevSonucu> {
  if (!n11YazmaAcik()) throw new Error("N11'e yazma kapalı (açmak için N11_YENI_YAZMA=on gerekir).");

  if (!stockCode.trim()) throw new Error("Stok kodu boş.");
  if (!Number.isInteger(quantity) || quantity < 0 || quantity > 1000) throw new Error("Adet 0 ile 1000 arasında tam sayı olmalı.");

  const { appKey, appSecret } = kimlik();
  const requestPayload = { payload: { integrator: ENTEGRATOR, skus: [{ stockCode, quantity }] } };

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);

  try {
    const response = await fetch(URL_STOK, {
      method: "POST",
      cache: "no-store",
      headers: { appkey: appKey, appsecret: appSecret, Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify(requestPayload),
      signal: controller.signal,
    });

    const raw = await response.text();
    let responsePayload: any = null;

    try {
      responsePayload = raw ? JSON.parse(raw) : null;
    } catch {
      responsePayload = null;
    }

    if (!response.ok) {
      const mesaj = responsePayload?.message || responsePayload?.error || (raw.length <= 300 ? raw : "");

      throw new Error(mesaj ? `N11 API: ${mesaj}` : `N11 stok servisi HTTP ${response.status} döndürdü.`);
    }

    if (!responsePayload || typeof responsePayload !== "object") throw new Error("N11 stok servisi geçersiz cevap döndürdü.");

    return {
      taskId: responsePayload.id === null || responsePayload.id === undefined ? null : String(responsePayload.id),
      taskStatus: String(responsePayload.status || "").trim().toUpperCase(),
      taskType: String(responsePayload.type || "SKU_UPDATE").trim(),
      reasons: Array.isArray(responsePayload.reasons) ? responsePayload.reasons : [],
      requestPayload,
      responsePayload,
    };
  } catch (error) {
    if (error instanceof Error && (error.name === "AbortError" || error.message.toLowerCase().includes("aborted"))) {
      throw new Error("N11 API 15 saniye içinde yanıt vermedi.");
    }

    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

// ------------------------------------------------------------------
// SİPARİŞLER (N11 REST)
// ------------------------------------------------------------------

const URL_PAKET = "https://api.n11.com/rest/delivery/v1/shipmentPackages";
const URL_SIPARIS_GUNCELLE = "https://api.n11.com/rest/order/v1/update";

export type N11PaketDurumu = "Created" | "Picking" | "Shipped" | "Delivered" | "Cancelled" | "UnPacked" | "UnSupplied";

// SADECE OKUMA: bir durumdaki paketleri sayfa sayfa getirir (dakikada 1000 istek sınırı; status başına tek istek).
export async function n11PaketleriGetir(durum: N11PaketDurumu, baslangicMs: number, bitisMs: number, maxSayfa = 5): Promise<any[]> {
  const { appKey, appSecret } = kimlik();
  const paketler: any[] = [];

  for (let sayfa = 0; sayfa < maxSayfa; sayfa += 1) {
    const url = new URL(URL_PAKET);

    url.searchParams.set("startDate", String(baslangicMs));
    url.searchParams.set("endDate", String(bitisMs));
    url.searchParams.set("status", durum);
    url.searchParams.set("orderbyField", "true");
    url.searchParams.set("orderByDirection", "DESC");
    url.searchParams.set("page", String(sayfa));
    url.searchParams.set("size", "100");

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20_000);

    try {
      const response = await fetch(url.toString(), { method: "GET", cache: "no-store", headers: { appkey: appKey, appsecret: appSecret, Accept: "application/json" }, signal: controller.signal });
      const raw = await response.text();
      let payload: any = null;

      try {
        payload = raw ? JSON.parse(raw) : null;
      } catch {
        payload = null;
      }

      if (!response.ok) throw new Error(`N11 sipariş API hatası (${durum}): ${String(payload?.message || raw.slice(0, 200) || response.status)}`);

      const icerik: any[] = Array.isArray(payload?.content) ? payload.content : [];

      paketler.push(...icerik);

      if (icerik.length < 100) break;
    } finally {
      clearTimeout(timeout);
    }
  }

  return paketler;
}

export type N11SiparisOnaySonucu = { lineId: number; status: string; reasons: string };

// YAZMA (varsayılan KAPALI): Created sipariş kalemlerini Picking (onay) durumuna alır. UpdateOrder yalnız Picking destekler.
export async function n11SiparisOnayla(lineIds: number[]): Promise<N11SiparisOnaySonucu[]> {
  if (!n11YazmaAcik()) throw new Error("N11'e yazma kapalı (açmak için N11_YENI_YAZMA=on gerekir).");
  if (lineIds.length === 0 || lineIds.length > 50) throw new Error("Bir seferde 1 ile 50 sipariş kalemi onaylanabilir.");

  const { appKey, appSecret } = kimlik();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20_000);

  try {
    const response = await fetch(URL_SIPARIS_GUNCELLE, {
      method: "PUT",
      cache: "no-store",
      headers: { appkey: appKey, appsecret: appSecret, Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify({ lines: lineIds.map((lineId) => ({ lineId })), status: "Picking" }),
      signal: controller.signal,
    });
    const raw = await response.text();
    let payload: any = null;

    try {
      payload = raw ? JSON.parse(raw) : null;
    } catch {
      payload = null;
    }

    if (!response.ok) throw new Error(`N11 sipariş onay hatası: ${String(payload?.message || raw.slice(0, 200) || response.status)}`);

    const icerik: any[] = Array.isArray(payload?.content) ? payload.content : [];

    return icerik.map((item) => ({ lineId: Number(item?.lineId), status: String(item?.status || "").toUpperCase(), reasons: String(item?.reasons ?? "") }));
  } finally {
    clearTimeout(timeout);
  }
}

// ------------------------------------------------------------------
// FİYAT (N11 REST)
// ------------------------------------------------------------------

export type N11FiyatSatiri = { stockCode: string; salePrice: number; listPrice: number };

// YAZMA (varsayılan KAPALI): fiyat güncelleme görevi açar. N11, fiyatın noktadan sonra 2 hane ve listPrice >= salePrice
// olmasını ister; sayılar JSON'a tam 2 haneli yazılır (JSON.stringify 1999.50'yi 1999.5 yapar).
export async function n11FiyatGonder(satirlar: N11FiyatSatiri[]): Promise<N11GorevSonucu> {
  if (!n11YazmaAcik()) throw new Error("N11'e yazma kapalı (açmak için N11_YENI_YAZMA=on gerekir).");
  if (satirlar.length === 0 || satirlar.length > 200) throw new Error("Bir seferde 1 ile 200 ürünün fiyatı gönderilebilir.");

  for (const satir of satirlar) {
    if (!satir.stockCode.trim()) throw new Error("Stok kodu boş.");
    if (!(satir.salePrice > 0) || !(satir.listPrice >= satir.salePrice)) throw new Error(`Geçersiz fiyat (${satir.stockCode}): liste fiyatı satış fiyatından düşük olamaz.`);
  }

  const { appKey, appSecret } = kimlik();
  const skus = satirlar.map((satir) => `{"stockCode":${JSON.stringify(satir.stockCode)},"listPrice":${satir.listPrice.toFixed(2)},"salePrice":${satir.salePrice.toFixed(2)},"currencyType":"TL"}`).join(",");
  const body = `{"payload":{"integrator":${JSON.stringify(ENTEGRATOR)},"skus":[${skus}]}}`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20_000);

  try {
    const response = await fetch(URL_STOK, {
      method: "POST",
      cache: "no-store",
      headers: { appkey: appKey, appsecret: appSecret, Accept: "application/json", "Content-Type": "application/json" },
      body,
      signal: controller.signal,
    });
    const raw = await response.text();
    let responsePayload: any = null;

    try {
      responsePayload = raw ? JSON.parse(raw) : null;
    } catch {
      responsePayload = null;
    }

    if (!response.ok) throw new Error(`N11 API: ${String(responsePayload?.message || responsePayload?.error || raw.slice(0, 300) || response.status)}`);
    if (!responsePayload || typeof responsePayload !== "object") throw new Error("N11 fiyat servisi geçersiz cevap döndürdü.");

    return {
      taskId: responsePayload.id === null || responsePayload.id === undefined ? null : String(responsePayload.id),
      taskStatus: String(responsePayload.status || "").trim().toUpperCase(),
      taskType: String(responsePayload.type || "SKU_UPDATE").trim(),
      reasons: Array.isArray(responsePayload.reasons) ? responsePayload.reasons : [],
      requestPayload: JSON.parse(body),
      responsePayload,
    };
  } catch (error) {
    if (error instanceof Error && (error.name === "AbortError" || error.message.toLowerCase().includes("aborted"))) throw new Error("N11 API 20 saniye içinde yanıt vermedi.");

    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

// ------------------------------------------------------------------
// İLAN AÇMA (N11 REST)
// ------------------------------------------------------------------

const URL_URUN_OLUSTUR = "https://api.n11.com/ms/product/tasks/product-create";
const URL_GOREV_SORGU = "https://api.n11.com/ms/product/task-details/page-query";

// YAZMA (varsayılan KAPALI): ürün oluşturma görevi açar (hızlı yükleme: catalogId ile; görsel ve özellikleri katalog doldurur).
export async function n11UrunOlustur(sku: Record<string, unknown>): Promise<N11GorevSonucu> {
  if (!n11YazmaAcik()) throw new Error("N11'e yazma kapalı (açmak için N11_YENI_YAZMA=on gerekir).");

  const { appKey, appSecret } = kimlik();
  const requestPayload = { payload: { integrator: ENTEGRATOR, skus: [sku] } };
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20_000);

  try {
    const response = await fetch(URL_URUN_OLUSTUR, {
      method: "POST",
      cache: "no-store",
      headers: { appkey: appKey, appsecret: appSecret, Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify(requestPayload),
      signal: controller.signal,
    });
    const raw = await response.text();
    let responsePayload: any = null;

    try {
      responsePayload = raw ? JSON.parse(raw) : null;
    } catch {
      responsePayload = null;
    }

    if (!response.ok) throw new Error(`N11 API: ${String(responsePayload?.message || responsePayload?.error || raw.slice(0, 300) || response.status)}`);
    if (!responsePayload || typeof responsePayload !== "object") throw new Error("N11 ürün oluşturma servisi geçersiz cevap döndürdü.");

    return {
      taskId: responsePayload.id === null || responsePayload.id === undefined ? null : String(responsePayload.id),
      taskStatus: String(responsePayload.status || "").trim().toUpperCase(),
      taskType: String(responsePayload.type || "PRODUCT_CREATE").trim(),
      reasons: Array.isArray(responsePayload.reasons) ? responsePayload.reasons.map(String) : [],
      requestPayload,
      responsePayload,
    };
  } catch (error) {
    if (error instanceof Error && (error.name === "AbortError" || error.message.toLowerCase().includes("aborted"))) throw new Error("N11 API 20 saniye içinde yanıt vermedi.");

    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

export type N11GorevDetayi = { taskId: string; durum: string; satirlar: { stokKodu: string; durum: string; nedenler: string[] }[] };

// SADECE OKUMA: bir görevin sonucunu sorgular (itemCode = stok kodu)
export async function n11GorevSorgula(taskId: string): Promise<N11GorevDetayi> {
  const { appKey, appSecret } = kimlik();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20_000);

  try {
    const response = await fetch(URL_GOREV_SORGU, {
      method: "POST",
      cache: "no-store",
      headers: { appkey: appKey, appsecret: appSecret, Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify({ taskId: Number(taskId), pageable: { page: 0, size: 100 } }),
      signal: controller.signal,
    });
    const raw = await response.text();
    let payload: any = null;

    try {
      payload = raw ? JSON.parse(raw) : null;
    } catch {
      payload = null;
    }

    if (!response.ok) throw new Error(`N11 görev sorgusu: ${String(payload?.message || raw.slice(0, 200) || response.status)}`);

    const icerik: any[] = Array.isArray(payload?.skus?.content) ? payload.skus.content : [];

    return {
      taskId: String(payload?.taskId ?? taskId),
      durum: String(payload?.status || (icerik.length > 0 ? "PROCESSED" : "IN_QUEUE")).toUpperCase(),
      satirlar: icerik.map((item) => ({
        stokKodu: String(item?.itemCode ?? ""),
        durum: String(item?.status ?? "").toUpperCase(),
        nedenler: Array.isArray(item?.reasons) ? item.reasons.map(String) : [],
      })),
    };
  } finally {
    clearTimeout(timeout);
  }
}

// ------------------------------------------------------------------
// TEK ÜRÜN DURUMU (N11 REST, yalnız OKUR): stok koduna göre canlı adet + ürün/satış durumu
// ------------------------------------------------------------------

export type N11UrunDurumu = { status: string; saleStatus: string; quantity: number };

export async function n11UrunDurumuOku(stockCode: string): Promise<N11UrunDurumu | null> {
  if (!stockCode.trim()) return null;

  const { appKey, appSecret } = kimlik();
  const url = new URL("https://api.n11.com/ms/product-query");

  url.searchParams.set("stockCode", stockCode);
  url.searchParams.set("page", "0");
  url.searchParams.set("size", "20");

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);

  try {
    const response = await fetch(url.toString(), { method: "GET", cache: "no-store", headers: { appkey: appKey, appsecret: appSecret, Accept: "application/json" }, signal: controller.signal });

    if (!response.ok) return null;

    const payload: any = await response.json().catch(() => null);
    const icerik: any[] = Array.isArray(payload?.content) ? payload.content : [];
    const urun = icerik.find((item) => String(item?.stockCode || "").trim() === stockCode);

    if (!urun) return null;

    return { status: String(urun.status || "").trim(), saleStatus: String(urun.saleStatus || "").trim(), quantity: Math.max(0, Math.floor(Number(urun.quantity) || 0)) };
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}
