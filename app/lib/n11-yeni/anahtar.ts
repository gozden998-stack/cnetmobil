// app/lib/n11-yeni/anahtar.ts
//
// CNETMOBIL - "N11 (Yeni)" MODÜL 2 / ADIM A: IMEI ANAHTARLARI VE HEDEF ADET (N11'E YAZMAZ)
//
// N11 IMEI tutmaz; hangi IMEI hangi N11 ürününde, panelde (bu tablolarda) tutulur.
//   n11_yeni_cihazlar : imei -> N11 ürün no, "N11'de açık" anahtarı
//   n11_yeni_urunler  : ürün başına "IMEI'siz adet" (N11'deki adetlerden IMEI'si bilinmeyenler)
// Hedef adet (N11'de olması gereken) = açık anahtarlı + stokta olan IMEI sayısı + IMEI'siz adet.
// Bu dosya yalnız KENDİ tablolarını yazar; N11'e ve WingSM'e hiçbir istek atılmaz (N11'e yazma sonraki adımda).

import type { Pool } from "pg";

let hazir = false;

export async function ensureN11YeniTables(pool: Pool) {
  if (hazir) return;

  await pool.query(`
    CREATE TABLE IF NOT EXISTS public.n11_yeni_cihazlar (
      imei TEXT PRIMARY KEY,
      urun_id TEXT NOT NULL,
      n11_acik BOOLEAN NOT NULL DEFAULT true,
      kaynak TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_by TEXT,
      CONSTRAINT n11_yeni_cihazlar_imei_chk CHECK (imei ~ '^[0-9]{15}$')
    )
  `);
  await pool.query(`CREATE INDEX IF NOT EXISTS n11_yeni_cihazlar_urun_idx ON public.n11_yeni_cihazlar (urun_id)`);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS public.n11_yeni_urunler (
      urun_id TEXT PRIMARY KEY,
      imesiz_adet INTEGER NOT NULL DEFAULT 0 CHECK (imesiz_adet >= 0),
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_by TEXT
    )
  `);

  // N11'e gönderilen (ya da gönderilmeye çalışılan) her adet güncellemesinin kaydı
  await pool.query(`
    CREATE TABLE IF NOT EXISTS public.n11_yeni_islemler (
      id BIGSERIAL PRIMARY KEY,
      urun_id TEXT NOT NULL,
      stok_kodu TEXT,
      tur TEXT NOT NULL DEFAULT 'ADET',
      onceki_adet INTEGER,
      hedef_adet INTEGER,
      durum TEXT NOT NULL DEFAULT 'GONDERILIYOR',
      task_id TEXT,
      mesaj TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      created_by TEXT
    )
  `);
  await pool.query(`CREATE INDEX IF NOT EXISTS n11_yeni_islemler_urun_idx ON public.n11_yeni_islemler (urun_id, id DESC)`);

  // N11 sipariş satırları (müşteri için yalnız ad ve şehir; TC/telefon/adres SAKLANMAZ) ve IMEI atamaları
  await pool.query(`
    CREATE TABLE IF NOT EXISTS public.n11_yeni_siparisler (
      order_line_id BIGINT PRIMARY KEY,
      order_number TEXT NOT NULL,
      paket_id TEXT,
      urun_id TEXT,
      stok_kodu TEXT,
      urun_adi TEXT,
      adet INTEGER NOT NULL DEFAULT 1,
      fiyat NUMERIC,
      durum TEXT NOT NULL,
      musteri TEXT,
      sehir TEXT,
      kargo_firma TEXT,
      takip_no TEXT,
      son_hareket TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);
  await pool.query(`ALTER TABLE public.n11_yeni_siparisler ADD COLUMN IF NOT EXISTS siparis_tarihi TIMESTAMPTZ`);
  await pool.query(`CREATE INDEX IF NOT EXISTS n11_yeni_siparisler_durum_idx ON public.n11_yeni_siparisler (durum, son_hareket DESC)`);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS public.n11_yeni_atamalar (
      id BIGSERIAL PRIMARY KEY,
      order_line_id BIGINT NOT NULL,
      imei TEXT NOT NULL,
      durum TEXT NOT NULL DEFAULT 'ATANDI',
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      created_by TEXT,
      CONSTRAINT n11_yeni_atamalar_imei_chk CHECK (imei ~ '^[0-9]{15}$')
    )
  `);
  await pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS n11_yeni_atamalar_imei_aktif ON public.n11_yeni_atamalar (imei) WHERE durum = 'ATANDI'`);
  await pool.query(`CREATE INDEX IF NOT EXISTS n11_yeni_atamalar_satir_idx ON public.n11_yeni_atamalar (order_line_id)`);

  // Panelden N11'e gönderilen yeni ilanlar: N11 ürünü oluşturup bir sonraki yenilemede ürün numarası gelince IMEI otomatik bağlanır
  await pool.query(`
    CREATE TABLE IF NOT EXISTS public.n11_yeni_bekleyen (
      imei TEXT PRIMARY KEY,
      task_id TEXT,
      katalog_id TEXT,
      urun_adi TEXT,
      durum TEXT NOT NULL DEFAULT 'BEKLIYOR',
      urun_id TEXT,
      mesaj TEXT,
      ek_imeiler TEXT[],
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      created_by TEXT
    )
  `);
  // Tablo daha önce (ek_imeiler olmadan) oluştuysa sütunu ekler
  await pool.query(`ALTER TABLE public.n11_yeni_bekleyen ADD COLUMN IF NOT EXISTS ek_imeiler TEXT[]`);
  // Yöneticinin onayladığı renk eşleşmeleri: (marka, model, stoktaki renk) -> N11'deki renk. Toplu eklemede otomatik uygulanır
  await pool.query(`
    CREATE TABLE IF NOT EXISTS public.n11_yeni_renk_esleme (
      marka TEXT NOT NULL,
      model TEXT NOT NULL,
      stok_renk TEXT NOT NULL,
      n11_renk TEXT NOT NULL,
      created_by TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      PRIMARY KEY (marka, model, stok_renk)
    )
  `);
  // Seçilen katalog ürünleri: aynı varyant için tekrar arama yapmadan kullanılır
  await pool.query(`
    CREATE TABLE IF NOT EXISTS public.n11_yeni_katalog (
      anahtar TEXT PRIMARY KEY,
      katalog_id TEXT NOT NULL,
      kategori_id TEXT,
      baslik TEXT,
      usc TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);

  hazir = true;
}

// Panelden açılan ilanın N11 ürünü oluştuysa (stok kodu = IMEI olan ürün numarası geldi) IMEI'yi ürüne bağlar ve ürünü devralır.
export async function bekleyenleriBagla(pool: Pool): Promise<number> {
  await ensureN11YeniTables(pool);

  const bekleyen = await pool.query(`SELECT imei, ek_imeiler FROM public.n11_yeni_bekleyen WHERE durum IN ('BEKLIYOR', 'HATA')`);
  let baglanan = 0;

  for (const row of bekleyen.rows as any[]) {
    const imei = String(row.imei);
    const ilan = await pool.query(
      `SELECT external_product_id FROM public.online_listings WHERE channel = 'N11' AND external_stock_code = $1 AND external_product_id IS NOT NULL ORDER BY last_synced_at DESC NULLS LAST, id DESC LIMIT 1`,
      [imei]
    );
    const urunId = ilan.rows[0]?.external_product_id ? String(ilan.rows[0].external_product_id) : "";

    if (!urunId) continue;

    await pool.query(`INSERT INTO public.n11_yeni_cihazlar (imei, urun_id, n11_acik, kaynak, updated_by) VALUES ($1, $2, true, 'ILAN', 'otomatik') ON CONFLICT (imei) DO NOTHING`, [imei, urunId]);
    await pool.query(`INSERT INTO public.n11_yeni_urunler (urun_id, imesiz_adet, updated_by) VALUES ($1, 0, 'otomatik') ON CONFLICT (urun_id) DO NOTHING`, [urunId]);
    await pool.query(`UPDATE public.n11_yeni_bekleyen SET durum = 'BAGLANDI', urun_id = $2, updated_at = now() WHERE imei = $1`, [imei, urunId]);
    baglanan += 1;

    // Toplu eklemede aynı varyanttan sonra eklenecek IMEI'ler: stokta olanlar ürüne bağlanır (N11 adedi artırması ayrı, onaylı adım)
    let ekBaglanan = 0;

    for (const ek of Array.isArray(row.ek_imeiler) ? (row.ek_imeiler as string[]) : []) {
      const stokta = await pool.query(`SELECT 1 FROM public.stock_devices WHERE imei = $1 AND status = 'AVAILABLE' AND wing_status = 'IN_STOCK' LIMIT 1`, [String(ek)]);

      if (stokta.rows.length > 0) {
        const eklendi = await pool.query(`INSERT INTO public.n11_yeni_cihazlar (imei, urun_id, n11_acik, kaynak, updated_by) VALUES ($1, $2, true, 'ILAN', 'otomatik') ON CONFLICT (imei) DO NOTHING`, [String(ek), urunId]);

        ekBaglanan += eklendi.rowCount ?? 0;
      }
    }

    // İlanla gelen ek cihazlar için N11 adedi arka planda otomatik artırılır (otomatik yazma açıksa; N11 ilanı 1 adetle açar)
    if (ekBaglanan > 0) {
      void import("./artir").then((modul) => modul.artirArkaPlan(pool, urunId, ekBaglanan)).catch((error) => console.error("N11_YENI_EK_ARTIR_ERROR:", error));
    }
  }

  return baglanan;
}

export type N11Islem = {
  id: string;
  urunId: string;
  stokKodu: string;
  onceki: number | null;
  hedef: number | null;
  durum: string;
  taskId: string | null;
  mesaj: string | null;
  tarih: string;
  kullanici: string | null;
};

const islemSatiri = (row: any): N11Islem => ({
  id: String(row.id),
  urunId: String(row.urun_id),
  stokKodu: String(row.stok_kodu ?? ""),
  onceki: row.onceki_adet === null ? null : Number(row.onceki_adet),
  hedef: row.hedef_adet === null ? null : Number(row.hedef_adet),
  durum: String(row.durum),
  taskId: row.task_id === null ? null : String(row.task_id),
  mesaj: row.mesaj === null ? null : String(row.mesaj),
  tarih: new Date(row.created_at).toISOString(),
  kullanici: row.created_by === null ? null : String(row.created_by),
});

export async function islemEkle(
  pool: Pool,
  params: { urunId: string; stokKodu: string; onceki: number; hedef: number; kullanici: string; durum?: string; tur?: string; mesaj?: string | null }
): Promise<string> {
  await ensureN11YeniTables(pool);

  const sonuc = await pool.query(
    `INSERT INTO public.n11_yeni_islemler (urun_id, stok_kodu, onceki_adet, hedef_adet, created_by, durum, tur, mesaj) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [params.urunId, params.stokKodu, params.onceki, params.hedef, params.kullanici, params.durum ?? "GONDERILIYOR", params.tur ?? "ADET", params.mesaj ?? null]
  );

  return String(sonuc.rows[0].id);
}

export async function islemGuncelle(pool: Pool, id: string, durum: string, taskId: string | null, mesaj: string | null) {
  await pool.query(`UPDATE public.n11_yeni_islemler SET durum = $2, task_id = $3, mesaj = $4 WHERE id = $1`, [id, durum, taskId, mesaj ? mesaj.slice(0, 1000) : null]);
}

export async function sonIslemler(pool: Pool, urunId: string, limit = 10): Promise<N11Islem[]> {
  await ensureN11YeniTables(pool);

  const sonuc = await pool.query(`SELECT * FROM public.n11_yeni_islemler WHERE urun_id = $1 ORDER BY id DESC LIMIT $2`, [urunId, limit]);

  return sonuc.rows.map(islemSatiri);
}

// Aynı ürüne çok sık yazılmasın (çift tıklama vb.): son işlemden bu yana geçen saniye
export async function sonIslemdenBuyana(pool: Pool, urunId: string): Promise<number | null> {
  await ensureN11YeniTables(pool);

  const sonuc = await pool.query(`SELECT EXTRACT(EPOCH FROM (now() - max(created_at)))::float AS sn FROM public.n11_yeni_islemler WHERE urun_id = $1`, [urunId]);
  const sn = sonuc.rows[0]?.sn;

  return sn === null || sn === undefined ? null : Number(sn);
}

export type AnahtarDurumu = {
  // devralınan ürün: ürün numarası -> imesiz adet
  imesizByUrun: Map<string, number>;
  // imei -> { urunId, acik }
  cihazByImei: Map<string, { urunId: string; acik: boolean }>;
  // ürün -> tabloya kayıtlı IMEI'ler
  imeilerByUrun: Map<string, string[]>;
  // Açık bir N11 siparişine atanmış IMEI'ler (N11 adedi sipariş anında kendiliğinden düştüğü için hedefe sayılmaz)
  atanmis: Set<string>;
};

export async function getAnahtarDurumu(pool: Pool): Promise<AnahtarDurumu> {
  await ensureN11YeniTables(pool);

  const [cihazlar, urunler, atamalar] = await Promise.all([
    pool.query(`SELECT imei, urun_id, n11_acik FROM public.n11_yeni_cihazlar`),
    pool.query(`SELECT urun_id, imesiz_adet FROM public.n11_yeni_urunler`),
    pool.query(`SELECT imei FROM public.n11_yeni_atamalar WHERE durum = 'ATANDI'`),
  ]);

  const durum: AnahtarDurumu = { imesizByUrun: new Map(), cihazByImei: new Map(), imeilerByUrun: new Map(), atanmis: new Set(atamalar.rows.map((row: any) => String(row.imei))) };

  for (const row of urunler.rows as any[]) durum.imesizByUrun.set(String(row.urun_id), Number(row.imesiz_adet) || 0);

  for (const row of cihazlar.rows as any[]) {
    const urunId = String(row.urun_id);
    const imei = String(row.imei);

    durum.cihazByImei.set(imei, { urunId, acik: row.n11_acik === true });
    durum.imeilerByUrun.set(urunId, [...(durum.imeilerByUrun.get(urunId) ?? []), imei]);
  }

  return durum;
}

// Ürün "devralındı" sayılır: ürün satırı ya da en az bir IMEI kaydı var
export const devralindi = (durum: AnahtarDurumu, urunId: string) => durum.imesizByUrun.has(urunId) || (durum.imeilerByUrun.get(urunId)?.length ?? 0) > 0;

export type DevralSonuc = { urun: number; cihaz: number; imesizToplam: number };

// Açık ürünlerin şu an stokta olan bağlı IMEI'lerini anahtar "açık" olarak kaydeder; ürün başına IMEI'siz adedi
// (N11 adedi - stoktaki bağlı IMEI) hesaplayıp yazar. Hedef adet = N11 adedi kalır: N11'de hiçbir şey değişmez.
// Zaten kayıtlı IMEI/ürünlere dokunmaz (tekrar çalıştırmak güvenlidir).
export async function mevcutlariDevral(
  pool: Pool,
  urunler: { urunId: string; n11Adet: number; stoktaImeiler: string[] }[],
  kullanici: string
): Promise<DevralSonuc> {
  await ensureN11YeniTables(pool);

  const sonuc: DevralSonuc = { urun: 0, cihaz: 0, imesizToplam: 0 };
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    // Bir IMEI tek ürüne yazılır: önceden kayıtlı olanlar kendi ürününde kalır, aynı turda ilk ürün alır.
    const sahip = new Map<string, string>(
      (await client.query(`SELECT imei, urun_id FROM public.n11_yeni_cihazlar`)).rows.map((row: any) => [String(row.imei), String(row.urun_id)])
    );

    for (const urun of urunler) {
      const uygun = urun.stoktaImeiler.filter((imei) => {
        const mevcut = sahip.get(imei);

        if (mevcut && mevcut !== urun.urunId) return false;

        sahip.set(imei, urun.urunId);

        return true;
      });

      const imesiz = Math.max(0, urun.n11Adet - uygun.length);

      const urunSonuc = await client.query(
        `INSERT INTO public.n11_yeni_urunler (urun_id, imesiz_adet, updated_by) VALUES ($1, $2, $3)
         ON CONFLICT (urun_id) DO NOTHING`,
        [urun.urunId, imesiz, kullanici]
      );

      if (urunSonuc.rowCount) {
        sonuc.urun += 1;
        sonuc.imesizToplam += imesiz;
      }

      for (const imei of uygun) {
        const cihazSonuc = await client.query(
          `INSERT INTO public.n11_yeni_cihazlar (imei, urun_id, n11_acik, kaynak, updated_by) VALUES ($1, $2, true, 'DEVIR', $3)
           ON CONFLICT (imei) DO NOTHING`,
          [imei, urun.urunId, kullanici]
        );

        sonuc.cihaz += cihazSonuc.rowCount || 0;
      }
    }

    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }

  return sonuc;
}

export async function cihazAnahtariKaydet(pool: Pool, imei: string, urunId: string, acik: boolean, kullanici: string) {
  await ensureN11YeniTables(pool);

  await pool.query(
    `INSERT INTO public.n11_yeni_cihazlar (imei, urun_id, n11_acik, kaynak, updated_by) VALUES ($1, $2, $3, 'ELLE', $4)
     ON CONFLICT (imei) DO UPDATE SET urun_id = EXCLUDED.urun_id, n11_acik = EXCLUDED.n11_acik, updated_at = now(), updated_by = EXCLUDED.updated_by`,
    [imei, urunId, acik, kullanici]
  );
}

export async function imesizAdetKaydet(pool: Pool, urunId: string, adet: number, kullanici: string) {
  await ensureN11YeniTables(pool);

  await pool.query(
    `INSERT INTO public.n11_yeni_urunler (urun_id, imesiz_adet, updated_by) VALUES ($1, $2, $3)
     ON CONFLICT (urun_id) DO UPDATE SET imesiz_adet = EXCLUDED.imesiz_adet, updated_at = now(), updated_by = EXCLUDED.updated_by`,
    [urunId, adet, kullanici]
  );
}
