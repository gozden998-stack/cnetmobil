// app/lib/n11-yeni/siparis.ts
//
// CNETMOBIL - "N11 (Yeni)" MODÜL 4 / ADIM A: SİPARİŞ KUTUSU (okuma + otomatik IMEI atama; onay VARSAYILAN KAPALI)
//
// - Senkron: N11'den son 7 günün paketlerini OKUR (Created, Picking, Shipped, Delivered, iptal durumları) ve
//   n11_yeni_siparisler tablosuna yazar. Müşteri için yalnız ad ve şehir saklanır (TC, telefon, adres saklanmaz).
// - Otomatik IMEI atama: yeni (Created/Picking) bir sipariş kalemine, ürüne bağlı açık ve stokta olan IMEI'lerden
//   adet kadar IMEI atanır (sipariş onaydan ÖNCE atanır). Önce siparişteki stok kodu (çoğunlukla son girilen IMEI)
//   uygunsa o, sonra panele en eski giren IMEI. Atanan IMEI "olması gereken" adetten düşer (N11 adedi sipariş anında
//   kendiliğinden düştüğü için). İptal/iade (Cancelled, UnPacked, UnSupplied) olursa atama iptal edilir, IMEI havuza döner.
// - Kargo N11 anlaşmalıdır; takip bilgisi N11'den gelir, panelden girilmez.
// - Onay (Created -> Picking) N11'e YAZAR: yalnız N11_YENI_YAZMA=on iken ve yönetici isteğiyle çalışır.

import type { Pool } from "pg";

import { ensureN11YeniTables, islemEkle } from "./anahtar";
import { n11PaketleriGetir, n11SiparisOnayla, type N11PaketDurumu } from "./n11api";
import { enqueueChannelClose, kickChannelCloseQueue } from "../channel-close/queue";
import { DURUM_ACIKLAMA, N11_SAYILAN_DURUMLAR, stokDurumHaritasi } from "./urunler";

const GUN_MS = 24 * 60 * 60 * 1000;
const SENKRON_GUN = 7;
const DURUMLAR: N11PaketDurumu[] = ["Created", "Picking", "Shipped", "Delivered", "Cancelled", "UnPacked", "UnSupplied"];
const ATANABILIR = new Set(["Created", "Picking"]);
const IPTAL = new Set(["Cancelled", "UnPacked", "UnSupplied"]);

const text = (value: unknown) => String(value ?? "").trim();

// paket: N11'den okunan paket sayısı (durum başına), kalem: aynı durumda okunan sipariş kalemi, atlanan: kalem numarası olmadığı için işlenemeyen kalem
export type SiparisSenkronSonucu = { okunan: number; yeni: number; atanan: number; eksik: number; iptalEdilen: number; hatalar: string[]; paket: Record<string, number>; kalem: Record<string, number>; atlanan: number; cift: number; alanlar: string[] };

type AdayImei = { imei: string };

// Ürüne bağlı, açık anahtarlı, stokta olan ve başka bir siparişe atanmamış IMEI'ler (panele en eski giren önce)
export async function atanabilirImeiler(pool: Pool, urunId: string): Promise<AdayImei[]> {
  const sonuc = await pool.query(
    `SELECT c.imei FROM public.n11_yeni_cihazlar c
     WHERE c.urun_id = $1 AND c.n11_acik = true
       AND NOT EXISTS (SELECT 1 FROM public.n11_yeni_atamalar a WHERE a.imei = c.imei AND a.durum = 'ATANDI')
     ORDER BY c.created_at ASC, c.imei ASC`,
    [urunId]
  );

  const imeiler: string[] = sonuc.rows.map((row: any) => String(row.imei));
  const harita = await stokDurumHaritasi(pool, imeiler);

  const uygun = imeiler.filter((imei) => N11_SAYILAN_DURUMLAR.includes(harita.get(imei) ?? ""));

  // Ara depodaki (yolda) cihazlar en sona: önce elde olan stok atanır (sıra korunur)
  return [...uygun.filter((imei) => harita.get(imei) !== "YOLDA"), ...uygun.filter((imei) => harita.get(imei) === "YOLDA")].map((imei) => ({ imei }));
}

async function ata(pool: Pool, satir: { orderLineId: string; urunId: string; stokKodu: string; adet: number }, kullanici: string): Promise<{ atanan: number; eksik: number; imeiler: string[] }> {
  const mevcut = Number((await pool.query(`SELECT count(*)::int AS n FROM public.n11_yeni_atamalar WHERE order_line_id = $1 AND durum = 'ATANDI'`, [satir.orderLineId])).rows[0]?.n) || 0;
  let gerek = Math.max(0, satir.adet - mevcut);

  if (gerek === 0) return { atanan: 0, eksik: 0, imeiler: [] };

  const adaylar = await atanabilirImeiler(pool, satir.urunId);

  // Siparişteki stok kodu bir IMEI ise ve uygunsa önce o
  adaylar.sort((a, b) => Number(b.imei === satir.stokKodu) - Number(a.imei === satir.stokKodu));

  let atanan = 0;
  const atananImeiler: string[] = [];

  for (const aday of adaylar) {
    if (gerek === 0) break;

    try {
      await pool.query(`INSERT INTO public.n11_yeni_atamalar (order_line_id, imei, durum, created_by) VALUES ($1, $2, 'ATANDI', $3)`, [satir.orderLineId, aday.imei, kullanici]);
      atanan += 1;
      gerek -= 1;
      atananImeiler.push(aday.imei);
    } catch (error: any) {
      // Aynı anda başka bir işlem bu IMEI'yi aldıysa (benzersiz indeks) sıradakine geç
      if (error?.code !== "23505") throw error;
    }
  }

  return { atanan, eksik: gerek, imeiler: atananImeiler };
}

// secenek.gun: okunacak geçmiş gün (N11 en çok 1 ay). secenek.gecmis: yalnız rapor için geçmişi doldurur, IMEI ataması YAPILMAZ.
export async function siparisSenkronla(pool: Pool, kullanici = "otomatik", secenek: { gun?: number; gecmis?: boolean } = {}): Promise<SiparisSenkronSonucu> {
  await ensureN11YeniTables(pool);

  const sonuc: SiparisSenkronSonucu = { okunan: 0, yeni: 0, atanan: 0, eksik: 0, iptalEdilen: 0, hatalar: [], paket: {}, kalem: {}, atlanan: 0, cift: 0, alanlar: [] };
  const yeniAtananlar: string[] = [];
  // Bu turda aktif (iptal olmayan) durumda görülen kalemler: eski/yeniden paketlenen pakette kalan iptal kaydı bunları EZMEZ
  const aktifGorulen = new Set<string>();
  const simdi = Date.now();
  const gunSayisi = Math.max(1, Math.min(30, Math.floor(secenek.gun ?? SENKRON_GUN)));

  for (const durum of DURUMLAR) {
    let paketler: any[] = [];

    try {
      // Henüz kargoya verilmemiş (onay bekleyen / hazırlanan) siparişler 7 günden eski olsa da kaçmasın: N11'in en geniş aralığı (30 gün)
      const durumGun = ATANABILIR.has(durum) ? 30 : gunSayisi;

      paketler = await n11PaketleriGetir(durum, simdi - durumGun * GUN_MS, simdi);
    } catch (error) {
      sonuc.hatalar.push(error instanceof Error ? error.message : String(error));
      continue;
    }

    sonuc.paket[durum] = paketler.length;

    // GEÇİCİ TANI: N11 paketinde etiket/fatura bilgisi veren alan var mı görmek için yalnız alan ADLARI toplanır (değer yok)
    // Etiket basıldı bilgisi paket geçmişinde / kalem durum adında mı: bu iki alanın FARKLI DEĞERLERİ toplanır (kişisel veri değil)
    for (const paket of paketler) {
      for (const kayit of Array.isArray(paket?.packageHistories) ? paket.packageHistories : []) {
        const deger = `gecmis:${text(kayit?.status)}`;

        if (!sonuc.alanlar.includes(deger)) sonuc.alanlar.push(deger);
      }

      for (const satir of Array.isArray(paket?.lines) ? paket.lines : []) {
        const deger = `kalem:${text(satir?.orderItemLineItemStatusName)}`;

        if (!sonuc.alanlar.includes(deger)) sonuc.alanlar.push(deger);
      }

      const yontem = `yontem:${text(paket?.shipmentMethod)}`;

      if (!sonuc.alanlar.includes(yontem)) sonuc.alanlar.push(yontem);
    }

    for (const paket of paketler) {
      const satirlar: any[] = Array.isArray(paket?.lines) ? paket.lines : [];

      sonuc.kalem[durum] = (sonuc.kalem[durum] ?? 0) + satirlar.length;

      if (satirlar.length === 0) sonuc.atlanan += 1;

      for (const satir of satirlar) {
        const lineId = text(satir?.orderLineId);

        if (!/^\d+$/.test(lineId)) {
          sonuc.atlanan += 1;
          continue;
        }

        // Kargo kampanya kodu değişince kalem yeni pakete geçer, eski paket UnPacked/Cancelled kalır: aynı kalem iki durumda gelir.
        // Aktif paket kazanır (iptal durumları sonra okunduğu için aksi halde kalem Hazırlanıyor'dan düşer ve IMEI atamasi iptal olur).
        if (IPTAL.has(durum) && aktifGorulen.has(lineId)) {
          sonuc.cift += 1;
          continue;
        }

        if (!IPTAL.has(durum)) aktifGorulen.add(lineId);

        sonuc.okunan += 1;

        const hareket = Number(paket?.lastModifiedDate);
        // Sipariş tarihi = paket geçmişindeki "Created" kaydı (yoksa en eski kayıt). lastModifiedDate yalnız SON hareket tarihidir.
        const gecmis: any[] = Array.isArray(paket?.packageHistories) ? paket.packageHistories : [];
        const olusma = gecmis.find((kayit) => text(kayit?.status).toLowerCase() === "created")?.createdDate ?? Math.min(...gecmis.map((kayit) => Number(kayit?.createdDate)).filter((n) => Number.isFinite(n) && n > 0));
        const siparisTarihi = Number.isFinite(Number(olusma)) && Number(olusma) > 0 ? new Date(Number(olusma)) : null;
        const urunId = text(satir?.productId);
        const adet = Math.max(1, Number(satir?.quantity) || 1);

        const yazim = await pool.query(
          `INSERT INTO public.n11_yeni_siparisler
             (order_line_id, order_number, paket_id, urun_id, stok_kodu, urun_adi, adet, fiyat, durum, musteri, sehir, kargo_firma, takip_no, son_hareket, siparis_tarihi)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
           ON CONFLICT (order_line_id) DO UPDATE SET
             durum = EXCLUDED.durum, urun_id = EXCLUDED.urun_id, stok_kodu = EXCLUDED.stok_kodu, adet = EXCLUDED.adet,
             kargo_firma = EXCLUDED.kargo_firma, takip_no = EXCLUDED.takip_no, son_hareket = EXCLUDED.son_hareket, siparis_tarihi = COALESCE(EXCLUDED.siparis_tarihi, n11_yeni_siparisler.siparis_tarihi), updated_at = now()
           RETURNING (xmax = 0) AS yeni`,
          [
            lineId,
            text(paket?.orderNumber),
            text(paket?.id),
            urunId || null,
            text(satir?.stockCode),
            text(satir?.productName).slice(0, 300),
            adet,
            Number.isFinite(Number(satir?.price)) ? Number(satir.price) : null,
            durum,
            text(paket?.customerfullName).slice(0, 120) || null,
            text(paket?.shippingAddress?.city).slice(0, 60) || null,
            text(paket?.cargoProviderName).slice(0, 80) || null,
            text(paket?.cargoTrackingNumber || paket?.cargoSenderNumber).slice(0, 80) || null,
            Number.isFinite(hareket) && hareket > 0 ? new Date(hareket) : null,
            siparisTarihi,
          ]
        );

        if (yazim.rows[0]?.yeni) sonuc.yeni += 1;

        if (IPTAL.has(durum)) {
          const iptal = await pool.query(`UPDATE public.n11_yeni_atamalar SET durum = 'IPTAL', updated_at = now() WHERE order_line_id = $1 AND durum = 'ATANDI'`, [lineId]);

          sonuc.iptalEdilen += iptal.rowCount || 0;
        } else if (!secenek.gecmis && ATANABILIR.has(durum) && urunId) {
          try {
            const atama = await ata(pool, { orderLineId: lineId, urunId, stokKodu: text(satir?.stockCode), adet }, kullanici);

            sonuc.atanan += atama.atanan;
            yeniAtananlar.push(...atama.imeiler);
            sonuc.eksik += atama.eksik;
          } catch (error) {
            sonuc.hatalar.push(`Atama (${lineId}): ${error instanceof Error ? error.message : String(error)}`);
          }
        }
      }
    }
  }

  // Siparişe atanan (gerçekte satılan) IMEI'lerin İdefix ilanı kapansın. Sipariş kaleminin stok kodu çok IMEI'li üründe
  // satılan cihazı göstermez; bu yüzden kapatma atanan IMEI'den yapılır. Yalnız kuyruğa kayıt atılır (hata yutulur).
  if (yeniAtananlar.length > 0) {
    await enqueueChannelClose(pool, yeniAtananlar, ["IDEFIX"], "N11_YENI_ORDER");
    kickChannelCloseQueue(pool);
  }

  return sonuc;
}

// ------------------------------------------------------------------ LİSTE

export type SiparisImei = { imei: string; durum: string; durumAciklama: string; depo: string };

export type SiparisSatir = {
  orderLineId: string;
  siparisNo: string;
  paketId: string;
  urunId: string;
  stokKodu: string;
  urunAdi: string;
  adet: number;
  fiyat: number | null;
  durum: string;
  musteri: string;
  sehir: string;
  kargoFirma: string;
  takipNo: string;
  sonHareket: string | null;
  imeiler: SiparisImei[];
  // Atanamayan adet (yetersiz ya da bağlı IMEI yok)
  eksik: number;
};

export async function siparisListesi(pool: Pool, gun = SENKRON_GUN): Promise<SiparisSatir[]> {
  await ensureN11YeniTables(pool);

  const sonuc = await pool.query(
    `SELECT s.*,
            COALESCE((SELECT array_agg(a.imei ORDER BY a.id) FROM public.n11_yeni_atamalar a WHERE a.order_line_id = s.order_line_id AND a.durum = 'ATANDI'), ARRAY[]::text[]) AS imeiler
     FROM public.n11_yeni_siparisler s
     WHERE COALESCE(s.son_hareket, s.created_at) > now() - make_interval(days => $1)
        -- onay bekleyen / hazırlanan siparişler kaç günlük olursa olsun listelenir (kargoya verilmemiş iş)
        OR s.durum IN ('Created', 'Picking')
     ORDER BY COALESCE(s.son_hareket, s.created_at) DESC
     LIMIT 600`,
    [Math.max(1, Math.min(60, gun))]
  );

  const tumImeiler: string[] = Array.from(new Set(sonuc.rows.flatMap((row: any) => (Array.isArray(row.imeiler) ? row.imeiler.map(String) : []))));
  const harita = await stokDurumHaritasi(pool, tumImeiler);

  // Cihazın şu an bulunduğu mağaza/depo (panel stok kaydı)
  const depoHaritasi = new Map<string, string>();

  if (tumImeiler.length > 0) {
    const depolar = await pool.query(
      `SELECT DISTINCT ON (sd.imei) sd.imei, sd.current_branch_code
       FROM public.stock_devices sd
       WHERE sd.imei = ANY($1::text[])
       ORDER BY sd.imei, (sd.wing_status = 'IN_STOCK' AND sd.status IN ('AVAILABLE', 'REQUESTED')) DESC, sd.id DESC`,
      [tumImeiler]
    );

    for (const row of depolar.rows as any[]) depoHaritasi.set(text(row.imei), text(row.current_branch_code));
  }

  return sonuc.rows.map((row: any) => {
    const imeiler: SiparisImei[] = (Array.isArray(row.imeiler) ? row.imeiler.map(String) : []).map((imei: string) => {
      const durum = harita.get(imei) ?? "KAYITSIZ";

      return { imei, durum, durumAciklama: DURUM_ACIKLAMA[durum] ?? durum, depo: depoHaritasi.get(imei) ?? "" };
    });
    const aktif = !IPTAL.has(text(row.durum)) && ATANABILIR.has(text(row.durum));

    return {
      orderLineId: String(row.order_line_id),
      siparisNo: text(row.order_number),
      paketId: text(row.paket_id),
      urunId: text(row.urun_id),
      stokKodu: text(row.stok_kodu),
      urunAdi: text(row.urun_adi),
      adet: Number(row.adet) || 1,
      fiyat: row.fiyat === null ? null : Number(row.fiyat),
      durum: text(row.durum),
      musteri: text(row.musteri),
      sehir: text(row.sehir),
      kargoFirma: text(row.kargo_firma),
      takipNo: text(row.takip_no),
      sonHareket: row.son_hareket ? new Date(row.son_hareket).toISOString() : null,
      imeiler,
      eksik: aktif ? Math.max(0, (Number(row.adet) || 1) - imeiler.length) : 0,
    };
  });
}

// ------------------------------------------------------------------ ONAY (N11'e YAZAR, varsayılan kapalı)

export type SiparisOnaySonucu = { lineId: string; basarili: boolean; mesaj: string };

export async function siparisOnayla(pool: Pool, lineIds: string[], kullanici: string): Promise<SiparisOnaySonucu[]> {
  await ensureN11YeniTables(pool);

  const temiz = Array.from(new Set(lineIds.map(text).filter((id) => /^\d+$/.test(id))));

  if (temiz.length === 0) throw new Error("Onaylanacak sipariş kalemi seçilmedi.");

  const satirlar = await pool.query(`SELECT order_line_id, urun_id, stok_kodu, durum FROM public.n11_yeni_siparisler WHERE order_line_id = ANY($1::bigint[])`, [temiz]);
  const bekleyen = satirlar.rows.filter((row: any) => text(row.durum) === "Created");

  if (bekleyen.length === 0) throw new Error("Seçilen kalemler onay bekleyen (Created) durumda değil.");

  const sonuclar = await n11SiparisOnayla(bekleyen.map((row: any) => Number(row.order_line_id)));
  const cikti: SiparisOnaySonucu[] = [];

  for (const row of bekleyen) {
    const lineId = String(row.order_line_id);
    const n11 = sonuclar.find((item) => String(item.lineId) === lineId);
    const basarili = n11?.status === "SUCCESS";

    if (basarili) await pool.query(`UPDATE public.n11_yeni_siparisler SET durum = 'Picking', updated_at = now() WHERE order_line_id = $1`, [lineId]);

    await islemEkle(pool, {
      urunId: text(row.urun_id),
      stokKodu: text(row.stok_kodu),
      onceki: 0,
      hedef: 0,
      kullanici,
      durum: basarili ? "ONAYLANDI" : "HATA",
      tur: "SIPARIS_ONAY",
      mesaj: `Sipariş kalemi ${lineId}: ${n11 ? n11.reasons || n11.status : "N11 cevabında yok"}`,
    });

    cikti.push({ lineId, basarili, mesaj: n11 ? n11.reasons || n11.status : "N11 cevabında yok" });
  }

  return cikti;
}
