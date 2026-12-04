// app/lib/n11-yeni/n11soap.ts
//
// CNETMOBIL - "N11 (Yeni)" N11 SOAP istemcisi (İade ve Ürün/Soru servisleri)
// Uç adresler N11'in herkese açık WSDL dosyalarındaki soap:address değerleridir:
//   https://api.n11.com/ws/returnService/    https://api.n11.com/ws/productService/    https://api.n11.com/ws/catalogService/
// Yazan işlemler (onay, erteleme, ret, soru cevabı) çağıran modüllerde n11YazmaAcik() ile kapalıdır.

const TABAN = "https://api.n11.com/ws";

export type SoapServis = "returnService" | "productService" | "catalogService";

export function xmlKac(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function xmlCoz(value: string): string {
  return value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&")
    .trim();
}

// Etiketin ilk değeri (ad alanı önekleri yok sayılır)
export function xmlDeger(xml: string, etiket: string): string {
  const eslesme = new RegExp(`<(?:[\\w-]+:)?${etiket}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w-]+:)?${etiket}>`).exec(xml);

  return eslesme ? xmlCoz(eslesme[1]) : "";
}

// Aynı etiketin tüm blokları (iç XML)
export function xmlBloklar(xml: string, etiket: string): string[] {
  const kalip = new RegExp(`<(?:[\\w-]+:)?${etiket}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w-]+:)?${etiket}>`, "g");
  const sonuc: string[] = [];
  let eslesme: RegExpExecArray | null;

  while ((eslesme = kalip.exec(xml)) !== null) sonuc.push(eslesme[1]);

  return sonuc;
}

function kimlik() {
  const appKey = String(process.env.N11_APP_KEY || "").trim();
  const appSecret = String(process.env.N11_APP_SECRET || "").trim();

  if (!appKey || !appSecret) throw new Error("N11_APP_KEY veya N11_APP_SECRET eksik.");

  return { appKey, appSecret };
}

// istek: örn. "ClaimReturnListRequest"; icerik: auth'tan sonraki XML
export async function soapCagir(servis: SoapServis, istek: string, icerik: string): Promise<string> {
  const { appKey, appSecret } = kimlik();

  const xml = `<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:sch="http://www.n11.com/ws/schemas"><soapenv:Header/><soapenv:Body><sch:${istek}><auth><appKey>${xmlKac(appKey)}</appKey><appSecret>${xmlKac(appSecret)}</appSecret></auth>${icerik}</sch:${istek}></soapenv:Body></soapenv:Envelope>`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20_000);

  try {
    const response = await fetch(`${TABAN}/${servis}/`, {
      method: "POST",
      cache: "no-store",
      headers: { "Content-Type": "text/xml; charset=utf-8", Accept: "text/xml, application/xml", SOAPAction: "" },
      body: xml,
      signal: controller.signal,
    });

    const raw = await response.text();

    if (!response.ok) {
      throw new Error(`N11 ${servis}: ${xmlDeger(raw, "faultstring") || xmlDeger(raw, "errorMessage") || `HTTP ${response.status}`}`);
    }

    const sonuc = xmlBloklar(raw, "result")[0] ?? "";
    const durum = xmlDeger(sonuc, "status").toLowerCase();

    if (sonuc && durum && durum !== "success") {
      throw new Error(`N11: ${xmlDeger(sonuc, "errorMessage") || xmlDeger(sonuc, "errorCode") || durum}`);
    }

    return raw;
  } catch (error) {
    if (error instanceof Error && (error.name === "AbortError" || error.message.toLowerCase().includes("aborted"))) {
      throw new Error("N11 SOAP servisi 20 saniye içinde yanıt vermedi.");
    }

    throw error;
  } finally {
    clearTimeout(timeout);
  }
}
