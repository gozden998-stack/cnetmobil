// app/lib/stok-sayim.ts
//
// CNETMOBIL - Depo sayımı (SADECE YÖNETİCİ). Barkod okuyucuyla okutulan IMEI'ler, sayım başladığı andaki stokla karşılaştırılır.
// Stok = panelde AVAILABLE + WingSM IN_STOCK + 15 haneli IMEI (Stok BTK / Raporlama ile aynı tanım).
// Sayım stok kaydını DEĞİŞTİRMEZ ve WingSM'e/pazaryerlerine istek atmaz; yalnız kendi tablolarına (stok_sayim*) yazar.

import type { Pool, QueryResultRow } from "pg";

export const SAYIM_DEPOLARI = ["CNET", "MERKEZ", "CMR", "CADDE", "KAPAKLI", "SARAY"] as const;

export type SayimSonuc = "TAMAM" | "BASKA_DEPO" | "DURUM_FARKLI" | "YOK";

export type SayimOzet = {
  id: number;
  depo: string;
  durum: "ACIK" | "KAPALI";
  baslatan: string | null;
  baslangic: string;
  bitis: string | null;
  beklenen: number;
  tamam: number;
  fazla: number;
  eksik: number;
};

export type OkumaSatiri = { imei: string; sonuc: SayimSonuc; urun: string | null; bilgi: string | null; okutma: string };

let ready = false;

export async function ensureSayimTables(pool: Pool) {
  if (ready) return;

  await pool.query(`
    CREATE TABLE IF NOT EXISTS public.stok_sayim (
      id SERIAL PRIMARY KEY,
      depo TEXT NOT NULL,
      durum TEXT NOT NULL DEFAULT 'ACIK' CHECK (durum IN ('ACIK', 'KAPALI')),
      baslatan TEXT,
      baslangic TIMESTAMPTZ NOT NULL DEFAULT now(),
      bitis TIMESTAMPTZ,
      beklenen_adet INTEGER NOT NULL DEFAULT 0
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS public.stok_sayim_beklenen (
      sayim_id INTEGER NOT NULL REFERENCES public.stok_sayim(id) ON DELETE CASCADE,
      imei TEXT NOT NULL,
      urun TEXT,
      grade TEXT,
      PRIMARY KEY (sayim_id, imei)
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS public.stok_sayim_okuma (
      id SERIAL PRIMARY KEY,
      sayim_id INTEGER NOT NULL REFERENCES public.stok_sayim(id) ON DELETE CASCADE,
      imei TEXT NOT NULL,
      sonuc TEXT NOT NULL CHECK (sonuc IN ('TAMAM', 'BASKA_DEPO', 'DURUM_FARKLI', 'YOK')),
      urun TEXT,
      bilgi TEXT,
      okutma TIMESTAMPTZ NOT NULL DEFAULT now(),
      okutan TEXT,
      UNIQUE (sayim_id, imei)
    )
  `);

  ready = true;
}

const urunAdi = (row: { brand?: string | null; model?: string | null; memory?: string | null; color?: string | null }) =>
  [row.brand, row.model, row.memory, row.color].map((p) => String(p ?? "").trim()).filter(Boolean).join(" ") || null;

const SAYIM_SELECT = `
  SELECT s.id, s.depo, s.durum, s.baslatan, s.baslangic, s.bitis, s.beklenen_adet AS beklenen,
         COALESCE(o.tamam, 0)::int AS tamam, COALESCE(o.fazla, 0)::int AS fazla
  FROM public.stok_sayim s
  LEFT JOIN (
    SELECT sayim_id,
           COUNT(*) FILTER (WHERE sonuc = 'TAMAM') AS tamam,
           COUNT(*) FILTER (WHERE sonuc <> 'TAMAM') AS fazla
    FROM public.stok_sayim_okuma GROUP BY sayim_id
  ) o ON o.sayim_id = s.id
`;

function ozetSatiri(row: QueryResultRow): SayimOzet {
  const beklenen = Number(row.beklenen) || 0;
  const tamam = Number(row.tamam) || 0;

  return {
    id: Number(row.id),
    depo: String(row.depo),
    durum: row.durum === "KAPALI" ? "KAPALI" : "ACIK",
    baslatan: row.baslatan ?? null,
    baslangic: new Date(row.baslangic).toISOString(),
    bitis: row.bitis ? new Date(row.bitis).toISOString() : null,
    beklenen,
    tamam,
    fazla: Number(row.fazla) || 0,
    eksik: Math.max(0, beklenen - tamam),
  };
}

export async function listSayimlar(pool: Pool, depo: string | null): Promise<SayimOzet[]> {
  await ensureSayimTables(pool);

  const result = await pool.query(`${SAYIM_SELECT} WHERE ($1::text IS NULL OR s.depo = $1) ORDER BY s.id DESC LIMIT 30`, [depo]);

  return result.rows.map(ozetSatiri);
}

export async function getSayim(pool: Pool, id: number): Promise<SayimOzet | null> {
  await ensureSayimTables(pool);

  const result = await pool.query(`${SAYIM_SELECT} WHERE s.id = $1`, [id]);

  return result.rows[0] ? ozetSatiri(result.rows[0]) : null;
}

export async function sonOkumalar(pool: Pool, id: number, limit = 25): Promise<OkumaSatiri[]> {
  const result = await pool.query(
    `SELECT imei, sonuc, urun, bilgi, okutma FROM public.stok_sayim_okuma WHERE sayim_id = $1 ORDER BY id DESC LIMIT $2`,
    [id, limit]
  );

  return result.rows.map((row: QueryResultRow) => ({ imei: row.imei, sonuc: row.sonuc, urun: row.urun, bilgi: row.bilgi, okutma: new Date(row.okutma).toISOString() }));
}

// Sistemde var, okutulmadı
export async function eksikListe(pool: Pool, id: number): Promise<{ imei: string; urun: string | null; grade: string | null }[]> {
  const result = await pool.query(
    `SELECT b.imei, b.urun, b.grade
     FROM public.stok_sayim_beklenen b
     LEFT JOIN public.stok_sayim_okuma o ON o.sayim_id = b.sayim_id AND o.imei = b.imei
     WHERE b.sayim_id = $1 AND o.imei IS NULL
     ORDER BY b.urun, b.imei
     LIMIT 5000`,
    [id]
  );

  return result.rows.map((row: QueryResultRow) => ({ imei: row.imei, urun: row.urun, grade: row.grade }));
}

// Okutuldu ama bu depoda beklenmiyor (başka depo, durum farklı, sistemde yok)
export async function fazlaListe(pool: Pool, id: number): Promise<OkumaSatiri[]> {
  const result = await pool.query(
    `SELECT imei, sonuc, urun, bilgi, okutma FROM public.stok_sayim_okuma WHERE sayim_id = $1 AND sonuc <> 'TAMAM' ORDER BY id LIMIT 5000`,
    [id]
  );

  return result.rows.map((row: QueryResultRow) => ({ imei: row.imei, sonuc: row.sonuc, urun: row.urun, bilgi: row.bilgi, okutma: new Date(row.okutma).toISOString() }));
}

// Yeni sayım: o depoda şu an stokta görünen cihazların anlık görüntüsünü alır. Depoda açık sayım varsa onu döndürür.
export async function sayimBaslat(pool: Pool, depo: string, baslatan: string): Promise<{ sayim: SayimOzet; yeni: boolean }> {
  await ensureSayimTables(pool);

  const acik = await pool.query(`SELECT id FROM public.stok_sayim WHERE depo = $1 AND durum = 'ACIK' ORDER BY id DESC LIMIT 1`, [depo]);

  if (acik.rows[0]) {
    const mevcut = await getSayim(pool, Number(acik.rows[0].id));

    if (mevcut) return { sayim: mevcut, yeni: false };
  }

  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const olustur = await client.query(`INSERT INTO public.stok_sayim (depo, baslatan) VALUES ($1, $2) RETURNING id`, [depo, baslatan]);
    const id = Number(olustur.rows[0].id);

    const stok = await client.query(
      `SELECT imei, brand, model, memory, color, grade
       FROM public.stock_devices
       WHERE status = 'AVAILABLE' AND wing_status = 'IN_STOCK' AND imei ~ '^[0-9]{15}$' AND current_branch_code = $1`,
      [depo]
    );

    for (const row of stok.rows) {
      await client.query(
        `INSERT INTO public.stok_sayim_beklenen (sayim_id, imei, urun, grade) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`,
        [id, row.imei, urunAdi(row), row.grade ?? null]
      );
    }

    await client.query(`UPDATE public.stok_sayim SET beklenen_adet = (SELECT COUNT(*) FROM public.stok_sayim_beklenen WHERE sayim_id = $1) WHERE id = $1`, [id]);
    await client.query("COMMIT");

    const sayim = await getSayim(pool, id);

    if (!sayim) throw new Error("Sayım oluşturulamadı.");

    return { sayim, yeni: true };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

export async function sayimBitir(pool: Pool, id: number): Promise<SayimOzet | null> {
  await ensureSayimTables(pool);
  await pool.query(`UPDATE public.stok_sayim SET durum = 'KAPALI', bitis = now() WHERE id = $1 AND durum = 'ACIK'`, [id]);

  return getSayim(pool, id);
}

export type OkutSonucu =
  | { gecerli: false; mesaj: string }
  | { gecerli: true; tekrar: boolean; sonuc: SayimSonuc; imei: string; urun: string | null; bilgi: string | null };

// Tek barkod okutma. Aynı IMEI ikinci kez okutulursa kayıt eklenmez (tekrar = true).
export async function imeiOkut(pool: Pool, id: number, hamBarkod: string, okutan: string): Promise<OkutSonucu> {
  await ensureSayimTables(pool);

  const imei = String(hamBarkod ?? "").replace(/\D/g, "");

  if (!/^\d{15}$/.test(imei)) return { gecerli: false, mesaj: `15 haneli IMEI değil (${String(hamBarkod ?? "").trim().slice(0, 24) || "boş"})` };

  const sayim = await pool.query(`SELECT depo, durum FROM public.stok_sayim WHERE id = $1`, [id]);

  if (!sayim.rows[0]) return { gecerli: false, mesaj: "Sayım bulunamadı." };
  if (sayim.rows[0].durum !== "ACIK") return { gecerli: false, mesaj: "Bu sayım kapalı, yeni okutma yapılamaz." };

  const depo = String(sayim.rows[0].depo);
  const onceki = await pool.query(`SELECT sonuc, urun, bilgi FROM public.stok_sayim_okuma WHERE sayim_id = $1 AND imei = $2`, [id, imei]);

  if (onceki.rows[0]) {
    return { gecerli: true, tekrar: true, sonuc: onceki.rows[0].sonuc, imei, urun: onceki.rows[0].urun ?? null, bilgi: onceki.rows[0].bilgi ?? null };
  }

  let sonuc: SayimSonuc;
  let urun: string | null = null;
  let bilgi: string | null = null;

  const beklenen = await pool.query(`SELECT urun FROM public.stok_sayim_beklenen WHERE sayim_id = $1 AND imei = $2`, [id, imei]);

  if (beklenen.rows[0]) {
    sonuc = "TAMAM";
    urun = beklenen.rows[0].urun ?? null;
  } else {
    const kayit = await pool.query(
      `SELECT brand, model, memory, color, status, wing_status, current_branch_code FROM public.stock_devices WHERE imei = $1 LIMIT 1`,
      [imei]
    );
    const satir = kayit.rows[0];

    if (!satir) {
      sonuc = "YOK";
      bilgi = "Sistemde bu IMEI'ye ait kayıt yok";
    } else {
      urun = urunAdi(satir);

      const sube = String(satir.current_branch_code ?? "").trim();

      if (sube && sube !== depo) {
        sonuc = "BASKA_DEPO";
        bilgi = `Sistemde ${sube} deposunda (${satir.status}/${satir.wing_status})`;
      } else {
        sonuc = "DURUM_FARKLI";
        bilgi = `Bu depoda ama stokta değil (${satir.status}/${satir.wing_status})`;
      }
    }
  }

  const eklenen = await pool.query(
    `INSERT INTO public.stok_sayim_okuma (sayim_id, imei, sonuc, urun, bilgi, okutan) VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (sayim_id, imei) DO NOTHING RETURNING id`,
    [id, imei, sonuc, urun, bilgi, okutan]
  );

  // Aynı anda gelen iki okutmadan ikincisi kaydedilemedi: tekrar say
  if (!eklenen.rows[0]) return { gecerli: true, tekrar: true, sonuc, imei, urun, bilgi };

  return { gecerli: true, tekrar: false, sonuc, imei, urun, bilgi };
}
