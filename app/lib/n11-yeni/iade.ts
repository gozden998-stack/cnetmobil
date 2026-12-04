// app/lib/n11-yeni/iade.ts
//
// CNETMOBIL - "N11 (Yeni)" MODÜL 5: İADE TALEPLERİ (N11 ReturnService, SOAP)
//
// Listeleme OKUR. Onay / erteleme / ret N11'e YAZAR: yalnız N11_YENI_YAZMA=on iken ve yönetici isteğiyle çalışır;
// her işlem n11_yeni_islemler tablosuna yazılır. Müşteri için yalnız ad gösterilir (telefon/e-posta alınmaz).
// İade edilen cihazın hangi IMEI olduğu, siparişe panelden atanmış IMEI'den (varsa) bulunur.

import type { Pool } from "pg";

import { ensureN11YeniTables, islemEkle } from "./anahtar";
import { n11YazmaAcik } from "./n11api";
import { soapCagir, xmlBloklar, xmlDeger, xmlKac } from "./n11soap";
import { DURUM_ACIKLAMA, stokDurumHaritasi } from "./urunler";

export type IadeDurumu = "REQUESTED" | "APPROVAL_WAITING" | "PENDING" | "PENDED" | "APPROVED" | "DENIED" | "CANCELLED" | "MANUAL_REFUND" | "ALL";

export type IadeImei = { imei: string; durum: string; durumAciklama: string };

export type IadeTalebi = {
  id: string;
  durum: string;
  siparisNo: string;
  sebep: string;
  aciklama: string;
  talepTarihi: string;
  kalanSure: string;
  urunId: string;
  urunAdi: string;
  adet: number;
  birimFiyat: number | null;
  odenen: number | null;
  kargoUcreti: string;
  kargoFirma: string;
  takipNo: string;
  gonderen: string;
  musteri: string;
  imeiler: IadeImei[];
};

export type IadeListesi = { talepler: IadeTalebi[]; sayfa: number; sayfaSayisi: number; toplam: number };

const sayiOrNull = (value: string) => {
  const sayi = Number(value);

  return value !== "" && Number.isFinite(sayi) ? sayi : null;
};

export async function iadeListele(pool: Pool, durum: IadeDurumu = "REQUESTED", sayfa = 0): Promise<IadeListesi> {
  const raw = await soapCagir(
    "returnService",
    "ClaimReturnListRequest",
    `<searchData><status>${xmlKac(durum)}</status><executer></executer><searchInfoType></searchInfoType><searchQuery></searchQuery><period><startDate></startDate><endDate></endDate></period><sender>ALL</sender></searchData><pagingData><currentPage>${Math.max(0, Math.floor(sayfa))}</currentPage></pagingData>`
  );

  const talepler: IadeTalebi[] = xmlBloklar(raw, "claimReturn").map((blok) => ({
    id: xmlDeger(blok, "claimReturnId"),
    durum: xmlDeger(blok, "status"),
    siparisNo: xmlDeger(blok, "orderNumber"),
    sebep: xmlDeger(blok, "returnReasonType"),
    aciklama: xmlDeger(blok, "returnReasonDescription"),
    talepTarihi: xmlDeger(blok, "requestDate"),
    kalanSure: xmlDeger(blok, "approvalRemainingTime"),
    urunId: xmlDeger(blok, "productId"),
    urunAdi: xmlDeger(blok, "productName"),
    adet: Number(xmlDeger(blok, "quantity")) || 1,
    birimFiyat: sayiOrNull(xmlDeger(blok, "unitPrice")),
    odenen: sayiOrNull(xmlDeger(blok, "finalPrice")),
    kargoUcreti: xmlDeger(blok, "deliveryFeeType"),
    kargoFirma: xmlDeger(blok, "shipmentCompany"),
    takipNo: xmlDeger(blok, "trackingNumber"),
    gonderen: xmlDeger(blok, "sender"),
    musteri: xmlDeger(blok, "buyerName"),
    imeiler: [],
  }));

  // Siparişe panelden IMEI atanmışsa iade edilen cihazı bul
  const siparisNolari = Array.from(new Set(talepler.map((talep) => talep.siparisNo).filter(Boolean)));

  if (siparisNolari.length > 0) {
    await ensureN11YeniTables(pool);

    const atamalar = await pool.query(
      `SELECT s.order_number, a.imei FROM public.n11_yeni_atamalar a
       JOIN public.n11_yeni_siparisler s ON s.order_line_id = a.order_line_id
       WHERE s.order_number = ANY($1::text[]) AND a.durum IN ('ATANDI', 'DEGISTI')`,
      [siparisNolari]
    );

    const harita = await stokDurumHaritasi(pool, Array.from(new Set(atamalar.rows.map((row: any) => String(row.imei)))));

    for (const talep of talepler) {
      talep.imeiler = atamalar.rows
        .filter((row: any) => String(row.order_number) === talep.siparisNo)
        .map((row: any) => {
          const durumKodu = harita.get(String(row.imei)) ?? "KAYITSIZ";

          return { imei: String(row.imei), durum: durumKodu, durumAciklama: DURUM_ACIKLAMA[durumKodu] ?? durumKodu };
        });
    }
  }

  const sayfaBilgisi = xmlBloklar(raw, "pagingData")[0] ?? "";

  return {
    talepler,
    sayfa: Number(xmlDeger(sayfaBilgisi, "currentPage")) || 0,
    sayfaSayisi: Number(xmlDeger(sayfaBilgisi, "pageCount")) || 1,
    toplam: Number(xmlDeger(sayfaBilgisi, "totalCount")) || talepler.length,
  };
}

export type IadeSebep = { id: string; deger: string };

let sebepOnbellek: { ret: IadeSebep[]; erteleme: IadeSebep[]; zaman: number } | null = null;

// Ret ve erteleme sebepleri (N11'den; 1 saat bellekte tutulur)
export async function iadeSebepleri(): Promise<{ ret: IadeSebep[]; erteleme: IadeSebep[] }> {
  if (sebepOnbellek && Date.now() - sebepOnbellek.zaman < 3_600_000) return { ret: sebepOnbellek.ret, erteleme: sebepOnbellek.erteleme };

  const ayikla = (raw: string, etiket: string): IadeSebep[] => xmlBloklar(raw, etiket).map((blok) => ({ id: xmlDeger(blok, "id"), deger: xmlDeger(blok, "value") })).filter((sebep) => sebep.id);

  const [retRaw, ertelemeRaw] = await Promise.all([
    soapCagir("returnService", "ClaimReturnDenyReasonTypesRequest", ""),
    soapCagir("returnService", "ClaimReturnPendingReasonTypesRequest", ""),
  ]);

  sebepOnbellek = { ret: ayikla(retRaw, "denyReasonTypeData"), erteleme: ayikla(ertelemeRaw, "pendingReasonTypeData"), zaman: Date.now() };

  return { ret: sebepOnbellek.ret, erteleme: sebepOnbellek.erteleme };
}

function yazmaKontrol(id: string) {
  if (!n11YazmaAcik()) throw new Error("N11'e yazma kapalı (açmak için N11_YENI_YAZMA=on gerekir).");
  if (!/^\d+$/.test(id)) throw new Error("Geçersiz iade talebi numarası.");
}

async function kayit(pool: Pool, id: string, tur: string, durum: string, mesaj: string, kullanici: string) {
  await islemEkle(pool, { urunId: `iade:${id}`, stokKodu: "", onceki: 0, hedef: 0, kullanici, durum, tur, mesaj });
}

export async function iadeOnayla(pool: Pool, id: string, kullanici: string) {
  yazmaKontrol(id);

  try {
    await soapCagir("returnService", "ClaimReturnApproveRequest", `<claimReturnId>${id}</claimReturnId><splitQuantity></splitQuantity>`);
    await kayit(pool, id, "IADE_ONAY", "ONAYLANDI", "İade talebi onaylandı.", kullanici);
  } catch (error) {
    await kayit(pool, id, "IADE_ONAY", "HATA", error instanceof Error ? error.message : String(error), kullanici).catch(() => undefined);
    throw error;
  }
}

export async function iadeErtele(pool: Pool, id: string, sebepId: string, gun: number, not: string, kullanici: string) {
  yazmaKontrol(id);

  if (!/^\d+$/.test(sebepId)) throw new Error("Erteleme sebebi seçilmedi.");
  if (!Number.isInteger(gun) || gun < 1 || gun > 30) throw new Error("Erteleme günü 1 ile 30 arasında olmalı.");

  try {
    await soapCagir(
      "returnService",
      "ClaimReturnPendingRequest",
      `<claimReturnId>${id}</claimReturnId><pendingReasonId>${sebepId}</pendingReasonId><pendingDayCount>${gun}</pendingDayCount><pendingReasonNote>${xmlKac(not.slice(0, 500))}</pendingReasonNote>`
    );
    await kayit(pool, id, "IADE_ERTELE", "ERTELENDI", `${gun} gün ertelendi: ${not.slice(0, 200)}`, kullanici);
  } catch (error) {
    await kayit(pool, id, "IADE_ERTELE", "HATA", error instanceof Error ? error.message : String(error), kullanici).catch(() => undefined);
    throw error;
  }
}

// Ret: yalnız kargo kampanyası ile iade gönderimi (CAMPAIGN). Takip numarası ile ret (CUSTOM) şimdilik N11 panelinden yapılır.
export async function iadeReddet(pool: Pool, id: string, sebepId: string, not: string, kullanici: string) {
  yazmaKontrol(id);

  if (!/^\d+$/.test(sebepId)) throw new Error("Ret sebebi seçilmedi.");
  if (not.trim().length < 5) throw new Error("Ret açıklaması en az 5 karakter olmalı.");

  try {
    await soapCagir(
      "returnService",
      "ClaimReturnDenyRequest",
      `<claimReturnId>${id}</claimReturnId><denyReasonId>${sebepId}</denyReasonId><denyReasonNote>${xmlKac(not.slice(0, 500))}</denyReasonNote><returnShipmentType>CAMPAIGN</returnShipmentType>`
    );
    await kayit(pool, id, "IADE_RET", "REDDEDILDI", not.slice(0, 200), kullanici);
  } catch (error) {
    await kayit(pool, id, "IADE_RET", "HATA", error instanceof Error ? error.message : String(error), kullanici).catch(() => undefined);
    throw error;
  }
}
