// app/api/stok-rapor/faturasiz-deneme/route.ts
//
// CNETMOBIL - WingSM satış listesi YAPI DENEMESİ (SALT OKUNUR, SADECE YÖNETİCİ).
// Amaç: "faturası kesilmemiş satışlar" raporunu kurmadan önce satır alanlarını ve boş fatura numarası oranını görmek.
// WingSM'e yalnız GET satış listesi atılır; hiçbir yere yazılmaz. Kişisel veri (müşteri, telefon, TC) çıktıya KONMAZ:
// yalnız alan adları, boş/dolu sayıları ve izinli alanlardan örnek (IMEI son 4 hane) döner.
//
// Kullanım (yönetici girişliyken tarayıcıda): /api/stok-rapor/faturasiz-deneme?ay=2024-03   (tüm depolar)
//                                              /api/stok-rapor/faturasiz-deneme?ay=2024-03&depo=001

import { NextRequest } from "next/server";

import { json, requireAdminSession } from "@/app/api/wingsm/score-rules/_shared";
import { WINGSM_DEPOT_MAP, getWingSMSalesList } from "@/app/lib/wingsm/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const maxDuration = 120;

// Çıktıda değeri gösterilebilen, kişisel olmayan alanlar
const IZINLI_ALANLAR = new Set(["Tarih", "FaturaNo", "FaturaSaat", "MalAd", "SirketAdI", "isIade", "SinifAd", "SinifKod", "FaturaTip", "BelgeTip", "BelgeTur"]);

function satirlariCikar(payload: unknown): Record<string, unknown>[] {
  const ziyaret = (deger: unknown, derinlik: number): Record<string, unknown>[] | null => {
    if (derinlik > 5 || deger === null || deger === undefined) return null;
    if (Array.isArray(deger)) return deger as Record<string, unknown>[];
    if (typeof deger !== "object") return null;

    for (const anahtar of ["data", "Data", "list", "List", "rows", "Rows", "items", "Items", "result", "Result"]) {
      if (Object.prototype.hasOwnProperty.call(deger, anahtar)) {
        const bulunan = ziyaret((deger as Record<string, unknown>)[anahtar], derinlik + 1);

        if (bulunan) return bulunan;
      }
    }

    return null;
  };

  return ziyaret(payload, 0) || [];
}

const bos = (v: unknown) => v === null || v === undefined || String(v).trim() === "" || String(v).trim() === "0";
const imeiGibi = (v: unknown) => /^\d{15}$/.test(String(v ?? "").trim());
const maskele = (v: unknown) => `…${String(v ?? "").slice(-4)}`;

export async function GET(request: NextRequest) {
  const auth = requireAdminSession(request);

  if (!auth.ok) return auth.response;

  const ay = String(request.nextUrl.searchParams.get("ay") || "").trim();
  const eslesme = /^(\d{4})-(\d{2})$/.exec(ay);

  if (!eslesme) return json({ success: false, error: "ay parametresi YYYY-AA biçiminde olmalı (örn. 2024-03)." }, 200);

  const yil = Number(eslesme[1]);
  const ayNo = Number(eslesme[2]);
  const baslangic = new Date(yil, ayNo - 1, 1);
  const bitis = new Date(yil, ayNo, 0, 23, 59, 59);

  const istenenDepo = String(request.nextUrl.searchParams.get("depo") || "").trim();
  const depolar = Object.entries(WINGSM_DEPOT_MAP).filter(([, kod]) => !istenenDepo || kod === istenenDepo);

  const sonuc: Record<string, unknown>[] = [];

  for (const [panelSube, depo] of depolar) {
    try {
      const yuk = await getWingSMSalesList({ sirket: depo, startDate: baslangic, endDate: bitis });
      const satirlar = satirlariCikar(yuk);

      const alanlar = new Map<string, { dolu: number; bos: number }>();
      let imeiAlani: string | null = null;
      let faturaAlani: string | null = null;
      let faturasiz = 0;
      let iade = 0;

      for (const satir of satirlar) {
        if (!satir || typeof satir !== "object") continue;

        for (const [anahtar, deger] of Object.entries(satir)) {
          const kayit = alanlar.get(anahtar) || { dolu: 0, bos: 0 };

          if (bos(deger)) kayit.bos += 1;
          else kayit.dolu += 1;

          alanlar.set(anahtar, kayit);

          if (!imeiAlani && imeiGibi(deger)) imeiAlani = anahtar;
          if (!faturaAlani && /fatura.?no/i.test(anahtar)) faturaAlani = anahtar;
        }

        if (satir.isIade) iade += 1;
      }

      // İADE satırları (WingSM'de kırmızı) sayımlara girmez; iadeSayisi ayrı gösterilir
      const satisSatirlari = satirlar.filter((satir) => satir && typeof satir === "object" && !(satir as Record<string, unknown>).isIade);

      if (faturaAlani) faturasiz = satisSatirlari.filter((s) => bos((s as Record<string, unknown>)[faturaAlani as string])).length;

      // Sınıf dağılımı: sınıf adı geçen alanlar (SinifAd, SinifI ...) için değer -> toplam / faturası boş / iade sayısı
      const sinifDagilimi: Record<string, { sinif: string; toplam: number; faturaBos: number }[]> = {};

      for (const anahtar of Array.from(alanlar.keys()).filter((ad) => /sinif/i.test(ad))) {
        const harita = new Map<string, { sinif: string; toplam: number; faturaBos: number }>();

        for (const satir of satisSatirlari) {
          const deger = String((satir as Record<string, unknown>)[anahtar] ?? "").trim() || "(boş)";
          const kayit = harita.get(deger) || { sinif: deger, toplam: 0, faturaBos: 0 };

          kayit.toplam += 1;
          if (faturaAlani && bos((satir as Record<string, unknown>)[faturaAlani])) kayit.faturaBos += 1;

          harita.set(deger, kayit);
        }

        sinifDagilimi[anahtar] = Array.from(harita.values()).sort((a, b) => b.toplam - a.toplam).slice(0, 25);
      }

      const ornekler = satirlar.slice(0, 3).map((satir) => {
        const ornek: Record<string, unknown> = {};

        for (const [anahtar, deger] of Object.entries(satir || {})) {
          if (IZINLI_ALANLAR.has(anahtar)) ornek[anahtar] = deger;
          else if (anahtar === imeiAlani) ornek[anahtar] = maskele(deger);
        }

        return ornek;
      });

      sonuc.push({
        depo,
        panelSube,
        satirSayisi: satirlar.length,
        satisSayisi: satisSatirlari.length,
        iadeSayisi: iade,
        imeiAlani,
        faturaAlani,
        faturaNoBosSatir: faturaAlani ? faturasiz : null,
        sinifDagilimi,
        alanlar: Array.from(alanlar.entries()).map(([ad, sayi]) => ({ ad, dolu: sayi.dolu, bos: sayi.bos })),
        ornekler,
      });
    } catch (error) {
      sonuc.push({ depo, panelSube, hata: error instanceof Error ? error.message : "Satış listesi alınamadı." });
    }
  }

  return json({ success: true, ay, sonuc }, 200);
}
