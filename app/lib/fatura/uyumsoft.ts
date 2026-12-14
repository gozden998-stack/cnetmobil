// app/lib/fatura/uyumsoft.ts
//
// CNETMOBIL - Uyumsoft e-Fatura entegrasyonu (SADECE OKUR: GetInboxInvoiceList / GetOutboxInvoiceList)
// Liste cevabı tutarları doğrudan verir; ay ay çekilip durum bazında özetlenir.
// KDV hesabına yalnız "Approved" (onaylı) faturalar girer; "Draft" (gönderilmemiş taslak) ayrıca uyarı olarak sayılır.
// Ortam değişkenleri (şirket başına bir önek): <ÖNEK>_KULLANICI, <ÖNEK>_SIFRE (isteğe bağlı <ÖNEK>_ADRES; yoksa UYUMSOFT_ADRES, o da yoksa varsayılan adres).
//   CENNET     -> UYUMSOFT_KULLANICI / UYUMSOFT_SIFRE
//   CNETMOBIL -> UYUMSOFT_CNETMOBIL_KULLANICI / UYUMSOFT_CNETMOBIL_SIFRE

const SAYFA_BOYUTU = 100;

export type UyumsoftYon = "GELEN" | "GIDEN";

export type UyumsoftAyOzet = {
  adet: number;
  matrah: number;
  kdv: number;
  toplam: number;
  // Onaylı olmayan (taslak dışı) faturalar: iptal, hata, onay bekleyen vb.
  digerAdet: number;
  taslakAdet: number;
  taslakKdv: number;
};

export type UyumsoftHesap = { kod: string; ad: string; onEk: string; elogo: boolean };

// Şirketler: ilki mevcut (Cennet, e-Logo da bu şirkete ait); yenisi için ayrı Uyumsoft kullanıcı/şifre öneki.
export const UYUMSOFT_HESAPLARI: UyumsoftHesap[] = [
  { kod: "CENNET", ad: "Cennet", onEk: "UYUMSOFT", elogo: true },
  { kod: "CNETMOBIL", ad: "Cnetmobil", onEk: "UYUMSOFT_CNETMOBIL", elogo: false },
];

const ilkHesap = UYUMSOFT_HESAPLARI[0];

export function uyumsoftHazir(onEk: string = ilkHesap.onEk) {
  return Boolean(String(process.env[`${onEk}_KULLANICI`] || "").trim() && String(process.env[`${onEk}_SIFRE`] || ""));
}

const kac = (metin: string) => metin.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const bos = (ad: string) => `<${ad} xsi:nil="true"/>`;
const etiket = (xml: string, ad: string) => xml.match(new RegExp(`<(?:\\w+:)?${ad}[^>]*>([^<]*)</(?:\\w+:)?${ad}>`))?.[1] ?? "";

function zarf(islem: string, sorgu: string, onEk: string) {
  const kullanici = String(process.env[`${onEk}_KULLANICI`] || "").trim();
  const sifre = String(process.env[`${onEk}_SIFRE`] || "");
  const simdi = new Date();
  const bitis = new Date(simdi.getTime() + 5 * 60 * 1000);

  return (
    `<?xml version="1.0" encoding="utf-8"?>` +
    `<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema">` +
    `<soap:Header><wsse:Security soap:mustUnderstand="1" xmlns:wsse="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-secext-1.0.xsd" xmlns:wsu="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-utility-1.0.xsd">` +
    `<wsu:Timestamp wsu:Id="TS-1"><wsu:Created>${simdi.toISOString()}</wsu:Created><wsu:Expires>${bitis.toISOString()}</wsu:Expires></wsu:Timestamp>` +
    `<wsse:UsernameToken wsu:Id="UT-1"><wsse:Username>${kac(kullanici)}</wsse:Username>` +
    `<wsse:Password Type="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-username-token-profile-1.0#PasswordText">${kac(sifre)}</wsse:Password></wsse:UsernameToken>` +
    `</wsse:Security></soap:Header>` +
    `<soap:Body><${islem} xmlns="http://tempuri.org/">${sorgu}</${islem}></soap:Body></soap:Envelope>`
  );
}

function sorgu(sayfa: number, baslangic: string, bitis: string, ekNitelik: string, sonEk: string) {
  return (
    `<query PageIndex="${sayfa}" PageSize="${SAYFA_BOYUTU}"${ekNitelik}>` +
    `<ExecutionStartDate>${baslangic}T00:00:00</ExecutionStartDate><ExecutionEndDate>${bitis}T23:59:59</ExecutionEndDate>` +
    `${bos("CreateStartDate")}${bos("CreateEndDate")}${bos("Status")}${bos("SortColumn")}${bos("SortMode")}${bos("IsArchived")}<IncludeTagList>false</IncludeTagList>${sonEk}</query>`
  );
}

async function cagir(islem: string, govde: string, onEk: string) {
  const adres = String(process.env[`${onEk}_ADRES`] || process.env.UYUMSOFT_ADRES || "https://efatura.uyumsoft.com.tr/Services/Integration").trim();
  const yanit = await fetch(adres, {
    method: "POST",
    headers: { "Content-Type": "text/xml; charset=utf-8", SOAPAction: `"http://tempuri.org/IIntegration/${islem}"` },
    body: zarf(islem, govde, onEk),
    cache: "no-store",
    signal: AbortSignal.timeout(60_000),
  });

  return { http: yanit.status, govde: await yanit.text(), sunucu: new URL(adres).host };
}

async function ayKayitlari(yon: UyumsoftYon, baslangic: string, bitis: string, onEk: string) {
  const islem = yon === "GELEN" ? "GetInboxInvoiceList" : "GetOutboxInvoiceList";
  const ekNitelik = yon === "GELEN" ? ` OnlyNewestInvoices="false"` : "";
  const sonEk = yon === "GELEN" ? "" : bos("Scenario");
  const kayitlar: string[] = [];
  let sayfa = 0;
  let toplamSayfa = 1;

  while (sayfa < toplamSayfa) {
    const sonuc = await cagir(islem, sorgu(sayfa, baslangic, bitis, ekNitelik, sonEk), onEk);
    const hata = sonuc.govde.match(/<(?:\w+:)?faultstring[^>]*>([^<]*)</)?.[1];

    if (hata || sonuc.http !== 200) {
      // HTTP hatasında cevabın başlığı/ilk satırı (örn. Cloudflare engeli) teşhis için eklenir; şifre içermez
      const ipucu = hata ? "" : sonuc.govde.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);

      throw new Error(`Uyumsoft ${islem} [${sonuc.sunucu}]: ${hata || `HTTP ${sonuc.http}${ipucu ? ` — ${ipucu}` : ""}`}`);
    }

    toplamSayfa = Number(sonuc.govde.match(/TotalPages="(\d+)"/)?.[1] ?? 0);

    for (const eslesme of sonuc.govde.matchAll(/<(?:\w+:)?Items\b[^>]*>([\s\S]*?)<\/(?:\w+:)?Items>/g)) kayitlar.push(eslesme[1]);

    sayfa += 1;
  }

  return kayitlar;
}

export async function uyumsoftAyOzeti(yon: UyumsoftYon, yil: number, ay: number, onEk: string = ilkHesap.onEk): Promise<UyumsoftAyOzet> {
  const iki = (n: number) => String(n).padStart(2, "0");
  const sonGun = new Date(Date.UTC(yil, ay, 0)).getUTCDate();
  const kayitlar = await ayKayitlari(yon, `${yil}-${iki(ay)}-01`, `${yil}-${iki(ay)}-${iki(sonGun)}`, onEk);
  const ozet: UyumsoftAyOzet = { adet: 0, matrah: 0, kdv: 0, toplam: 0, digerAdet: 0, taslakAdet: 0, taslakKdv: 0 };

  for (const blok of kayitlar) {
    const durum = etiket(blok, "Status");

    if (durum === "Draft") {
      ozet.taslakAdet += 1;
      ozet.taslakKdv += Number(etiket(blok, "TaxTotal")) || 0;
      continue;
    }

    if (durum !== "Approved") {
      ozet.digerAdet += 1;
      continue;
    }

    ozet.adet += 1;
    ozet.matrah += Number(etiket(blok, "TaxExclusiveAmount")) || 0;
    ozet.kdv += Number(etiket(blok, "TaxTotal")) || 0;
    ozet.toplam += Number(etiket(blok, "PayableAmount")) || 0;
  }

  return ozet;
}
