// app/lib/fatura/elogo.ts
//
// CNETMOBIL - e-Logo (PostBoxService SOAP) istemcisi: e-Fatura gelen/giden ve e-Arşiv (giden) — SADECE OKUR
//   Login, getInvoiceList, getInvoice, GetDocumentList, GetDocumentData, Logout
// Liste cevabı yalnız UUID verir; tutarlar her belgenin UBL dosyasından okunur.
// e-Arşiv listesi tek GÜN ister (DATEBY=1, BEGINDATE=ENDDATE). Durum (iptal/taslak) bilgisi gelmez.
// Ortam değişkenleri: ELOGO_KULLANICI, ELOGO_SIFRE (web servis kullanıcısı; isteğe bağlı ELOGO_ADRES, ELOGO_SOURCE, ELOGO_APPSTR, ELOGO_VERSION).

import zlib from "node:zlib";

export type ElogoBelge = {
  tarih: string;
  tip: string;
  para: string;
  toplam: number;
  matrah: number;
  kdv: number;
};

export function elogoHazir() {
  return Boolean(String(process.env.ELOGO_KULLANICI || "").trim() && String(process.env.ELOGO_SIFRE || ""));
}

const kac = (metin: string) => metin.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const hataMesaji = (govde: string) => govde.match(/<(?:\w+:)?faultstring[^>]*>([^<]*)</)?.[1] ?? "";
const etiket = (xml: string, ad: string) => xml.match(new RegExp(`<(?:\\w+:)?${ad}[^>]*>([^<]*)</`))?.[1] ?? "";
const sayi = (xml: string, ad: string) => Number(etiket(xml, ad)) || 0;
const par = (liste: string[]) => `<paramList xmlns:a="http://schemas.microsoft.com/2003/10/Serialization/Arrays">${liste.map((p) => `<a:string>${kac(p)}</a:string>`).join("")}</paramList>`;

// base64'ten gelen içerik: ZIP (içinde XML), GZIP ya da düz XML olabilir
function xmlCikar(tampon: Buffer) {
  try {
    if (tampon.length > 4 && tampon[0] === 0x50 && tampon[1] === 0x4b) {
      const yontem = tampon.readUInt16LE(8);
      const boyut = tampon.readUInt32LE(18);
      const adUzunluk = tampon.readUInt16LE(26);
      const ekUzunluk = tampon.readUInt16LE(28);
      const bas = 30 + adUzunluk + ekUzunluk;
      const veri = tampon.subarray(bas, boyut > 0 ? bas + boyut : undefined);

      return (yontem === 8 ? zlib.inflateRawSync(veri) : veri).toString("utf8");
    }

    if (tampon.length > 2 && tampon[0] === 0x1f && tampon[1] === 0x8b) return zlib.gunzipSync(tampon).toString("utf8");

    const metin = tampon.toString("utf8");

    return metin.trimStart().startsWith("<") ? metin : "";
  } catch {
    return "";
  }
}

function ublOku(xml: string): ElogoBelge {
  return {
    tarih: etiket(xml, "IssueDate"),
    tip: etiket(xml, "InvoiceTypeCode"),
    para: xml.match(/<(?:\w+:)?PayableAmount[^>]*currencyID="([^"]+)"/)?.[1] ?? "TRY",
    toplam: sayi(xml, "PayableAmount"),
    matrah: sayi(xml, "TaxExclusiveAmount"),
    kdv: sayi(xml, "TaxAmount"),
  };
}

export class ElogoIstemci {
  private oturum = "";

  private async cagir(islem: string, icerik: string) {
    const adres = String(process.env.ELOGO_ADRES || "https://pb.elogo.com.tr/PostBoxService.svc").trim();
    const yanit = await fetch(adres, {
      method: "POST",
      headers: { "Content-Type": "text/xml; charset=utf-8", SOAPAction: `"http://tempuri.org/IPostBoxService/${islem}"` },
      body: `<?xml version="1.0" encoding="utf-8"?><soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body><${islem} xmlns="http://tempuri.org/">${icerik}</${islem}></soap:Body></soap:Envelope>`,
      cache: "no-store",
      signal: AbortSignal.timeout(90_000),
    });

    return yanit.text();
  }

  async girisYap() {
    const govde = await this.cagir(
      "Login",
      `<login xmlns:a="http://schemas.datacontract.org/2004/07/eFaturaWebService"><a:appStr>${kac(String(process.env.ELOGO_APPSTR || "").trim())}</a:appStr><a:passWord>${kac(String(process.env.ELOGO_SIFRE || ""))}</a:passWord><a:source>${kac(String(process.env.ELOGO_SOURCE || "").trim())}</a:source><a:userName>${kac(String(process.env.ELOGO_KULLANICI || "").trim())}</a:userName><a:version>${kac(String(process.env.ELOGO_VERSION || "1.0").trim())}</a:version></login>`
    );

    this.oturum = govde.match(/<(?:\w+:)?sessionID[^>]*>([^<]+)</)?.[1] ?? "";

    if (!this.oturum) throw new Error(`e-Logo giriş: ${hataMesaji(govde) || etiket(govde, "resultMsg") || "başarısız"}`);
  }

  async cikisYap() {
    if (!this.oturum) return;

    await this.cagir("Logout", `<sessionID>${kac(this.oturum)}</sessionID>`).catch(() => undefined);
    this.oturum = "";
  }

  // Oturum düşmüşse bir kez yeniden giriş yapıp tekrar dener
  private async oturumlu(islem: string, icerikUret: (oturum: string) => string) {
    let govde = await this.cagir(islem, icerikUret(this.oturum));

    if (/oturum|session/i.test(`${etiket(govde, "resultMsg")} ${hataMesaji(govde)}`)) {
      await this.girisYap();
      govde = await this.cagir(islem, icerikUret(this.oturum));
    }

    return govde;
  }

  async efaturaListesi(yon: "RECV" | "SEND", baslangic: string, bitis: string) {
    const govde = await this.oturumlu(
      "getInvoiceList",
      (s) => `<beginDate>${baslangic}T00:00:00</beginDate><endDate>${bitis}T23:59:59</endDate><opType>${yon}</opType><sessionID>${kac(s)}</sessionID><dateBy>byISSUEDATE</dateBy>`
    );

    if (hataMesaji(govde)) throw new Error(`e-Logo e-Fatura listesi (${baslangic}..${bitis}): ${hataMesaji(govde)}`);

    return Array.from(govde.matchAll(/<(?:\w+:)?string[^>]*>([^<]+)<\/(?:\w+:)?string>/g)).map((e) => e[1]);
  }

  async earsivListesi(gun: string) {
    const govde = await this.oturumlu("GetDocumentList", (s) => `<sessionID>${kac(s)}</sessionID>${par(["DOCUMENTTYPE=EARCHIVE", `BEGINDATE=${gun}`, `ENDDATE=${gun}`, "DATEBY=1"])}`);

    if (etiket(govde, "resultCode") !== "1") throw new Error(`e-Logo e-Arşiv listesi (${gun}): ${etiket(govde, "resultMsg") || hataMesaji(govde) || "bilinmeyen hata"}`);

    return Array.from(govde.matchAll(/<(?:\w+:)?Document\b[^>]*>([\s\S]*?)<\/(?:\w+:)?Document>/g)).map((e) => etiket(e[1], "documentUuid")).filter(Boolean);
  }

  async efaturaBelgesi(uuid: string): Promise<ElogoBelge | null> {
    const govde = await this.oturumlu("getInvoice", (s) => `<invoiceID>${kac(uuid)}</invoiceID><sessionID>${kac(s)}</sessionID>`);
    const deger = govde.match(/<(?:\w+:)?Value[^>]*>([^<]+)<\/(?:\w+:)?Value>/)?.[1] ?? "";
    const xml = deger ? xmlCikar(Buffer.from(deger, "base64")) : "";

    return xml ? ublOku(xml) : null;
  }

  async earsivBelgesi(uuid: string): Promise<ElogoBelge | null> {
    const govde = await this.oturumlu("GetDocumentData", (s) => `<sessionID>${kac(s)}</sessionID><uuid>${kac(uuid)}</uuid>${par(["DOCUMENTTYPE=EARCHIVE", "DATAFORMAT=XML"])}`);
    const deger = govde.match(/<(?:\w+:)?Value[^>]*>([^<]+)<\/(?:\w+:)?Value>/)?.[1] ?? "";
    const xml = deger ? xmlCikar(Buffer.from(deger, "base64")) : "";

    return xml ? ublOku(xml) : null;
  }
}
