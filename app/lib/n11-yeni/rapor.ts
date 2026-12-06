// app/lib/n11-yeni/rapor.ts
//
// CNETMOBIL - "N11 (Yeni)" MODÜL 8: RAPORLAR (SALT OKUNUR, panel tablosundan)
//
// Siparişler panele senkronlandığı günden itibaren birikir (her senkron son 7 günü okur; "Geçmişi yükle" 30 güne kadar doldurur);
// rapor bu kayıtlardan SİPARİŞ TARİHİNE göre hesaplanır. İptal edilen kalemler ciroya dahil edilmez. Ciro = birim fiyat x adet (N11 indirimleri/komisyon hariç;
// kesin mali tablo için N11 uzlaşma servisi sonraki aşamada).

import type { Pool } from "pg";

import { ensureN11YeniTables } from "./anahtar";

export type RaporGunu = { gun: string; kalem: number; adet: number; ciro: number; iptal: number };
export type RaporUrunu = { urunId: string; urunAdi: string; adet: number; ciro: number };
export type RaporDurumu = { durum: string; kalem: number };

export type N11Rapor = {
  gun: number;
  ilkKayit: string | null;
  toplam: { kalem: number; adet: number; ciro: number; iptal: number; iptalOrani: number };
  gunluk: RaporGunu[];
  urunler: RaporUrunu[];
  durumlar: RaporDurumu[];
  // Panelden N11'e gönderilen işlemlerin özeti (adet/fiyat/iade/soru)
  islemler: { tur: string; durum: string; adet: number }[];
};

const IPTAL = ["Cancelled", "UnPacked", "UnSupplied"];

export async function n11Rapor(pool: Pool, gun = 30): Promise<N11Rapor> {
  await ensureN11YeniTables(pool);

  const g = Math.max(1, Math.min(180, Math.floor(gun)));
  // Gün = SİPARİŞ TARİHİ (paket geçmişindeki Created kaydı). Eski kayıtlarda yoksa son hareket tarihi kullanılır.
  const tarih = "COALESCE(siparis_tarihi, son_hareket, created_at)";
  const kosul = `WHERE ${tarih} > now() - make_interval(days => $1)`;

  const [gunluk, urunler, durumlar, ilk, islemler] = await Promise.all([
    pool.query(
      `SELECT (${tarih} AT TIME ZONE 'Europe/Istanbul')::date AS gun,
              count(*) FILTER (WHERE durum <> ALL($2::text[]))::int AS kalem,
              COALESCE(sum(adet) FILTER (WHERE durum <> ALL($2::text[])), 0)::int AS adet,
              COALESCE(sum(fiyat * adet) FILTER (WHERE durum <> ALL($2::text[])), 0)::float AS ciro,
              count(*) FILTER (WHERE durum = ANY($2::text[]))::int AS iptal
       FROM public.n11_yeni_siparisler ${kosul}
       GROUP BY 1 ORDER BY 1 DESC`,
      [g, IPTAL]
    ),
    pool.query(
      `SELECT urun_id, max(urun_adi) AS urun_adi, COALESCE(sum(adet), 0)::int AS adet, COALESCE(sum(fiyat * adet), 0)::float AS ciro
       FROM public.n11_yeni_siparisler ${kosul} AND durum <> ALL($2::text[])
       GROUP BY urun_id ORDER BY adet DESC, ciro DESC LIMIT 20`,
      [g, IPTAL]
    ),
    pool.query(`SELECT durum, count(*)::int AS kalem FROM public.n11_yeni_siparisler ${kosul} GROUP BY durum ORDER BY kalem DESC`, [g]),
    pool.query(`SELECT min(created_at) AS ilk FROM public.n11_yeni_siparisler`),
    pool.query(`SELECT tur, durum, count(*)::int AS adet FROM public.n11_yeni_islemler WHERE created_at > now() - make_interval(days => $1) GROUP BY tur, durum ORDER BY tur, durum`, [g]),
  ]);

  const gunler: RaporGunu[] = gunluk.rows.map((row: any) => ({
    gun: new Date(row.gun).toISOString().slice(0, 10),
    kalem: Number(row.kalem),
    adet: Number(row.adet),
    ciro: Number(row.ciro),
    iptal: Number(row.iptal),
  }));

  const toplam = gunler.reduce((sum, item) => ({ kalem: sum.kalem + item.kalem, adet: sum.adet + item.adet, ciro: sum.ciro + item.ciro, iptal: sum.iptal + item.iptal }), { kalem: 0, adet: 0, ciro: 0, iptal: 0 });
  const tumKalem = toplam.kalem + toplam.iptal;

  return {
    gun: g,
    ilkKayit: ilk.rows[0]?.ilk ? new Date(ilk.rows[0].ilk).toISOString() : null,
    toplam: { ...toplam, iptalOrani: tumKalem > 0 ? Math.round((toplam.iptal / tumKalem) * 1000) / 10 : 0 },
    gunluk: gunler,
    urunler: urunler.rows.map((row: any) => ({ urunId: String(row.urun_id ?? ""), urunAdi: String(row.urun_adi ?? ""), adet: Number(row.adet), ciro: Number(row.ciro) })),
    durumlar: durumlar.rows.map((row: any) => ({ durum: String(row.durum), kalem: Number(row.kalem) })),
    islemler: islemler.rows.map((row: any) => ({ tur: String(row.tur), durum: String(row.durum), adet: Number(row.adet) })),
  };
}
