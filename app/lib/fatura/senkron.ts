// app/lib/fatura/senkron.ts
//
// CNETMOBIL - Faturalar: Uyumsoft + e-Logo verisini DB'ye alır ve aylık KDV raporunu üretir (SADECE OKUR: entegratörlere yazmaz)
//
//   fatura_aylik       : Uyumsoft aylık özet (kaynak, yön, ay)
//   fatura_elogo_belge : e-Logo belge belge (e-Fatura gelen/giden + e-Arşiv giden); tutarlar UBL'den
//   fatura_senkron_durum : ilerleme / son çalışma bilgisi
//
// Senkron zaman bütçeli çalışır: ilk kurulumda yıl başından bugüne kadar birkaç çalıştırmada tamamlanır;
// sonra her çalıştırma yalnız son günleri tarar. Aynı anda iki senkron çalışmaz (advisory lock).

import type { Pool } from "pg";

import { ElogoIstemci, elogoHazir } from "./elogo";
import { UYUMSOFT_HESAPLARI, uyumsoftAyOzeti, uyumsoftHazir, type UyumsoftHesap, type UyumsoftYon } from "./uyumsoft";

const KILIT_NO = 727401;
const ESZAMANLI = 5;
const GERI_TARAMA_GUN = 2;

let hazir = false;

export async function ensureFaturaTables(pool: Pool) {
  if (hazir) return;

  await pool.query(`
    CREATE TABLE IF NOT EXISTS public.fatura_aylik (
      sirket TEXT NOT NULL DEFAULT 'CENNET',
      kaynak TEXT NOT NULL,
      yon TEXT NOT NULL,
      ay DATE NOT NULL,
      adet INTEGER NOT NULL DEFAULT 0,
      matrah NUMERIC(18,2) NOT NULL DEFAULT 0,
      kdv NUMERIC(18,2) NOT NULL DEFAULT 0,
      toplam NUMERIC(18,2) NOT NULL DEFAULT 0,
      diger_adet INTEGER NOT NULL DEFAULT 0,
      taslak_adet INTEGER NOT NULL DEFAULT 0,
      taslak_kdv NUMERIC(18,2) NOT NULL DEFAULT 0,
      guncellendi TIMESTAMPTZ NOT NULL DEFAULT now(),
      PRIMARY KEY (sirket, kaynak, yon, ay)
    )
  `);
  // Eski kurulum: şirket sütunu yoksa ekle (mevcut kayıtlar CENNET olur), birincil anahtarı şirketli yap
  await pool.query(`ALTER TABLE public.fatura_aylik ADD COLUMN IF NOT EXISTS sirket TEXT NOT NULL DEFAULT 'CENNET'`);
  await pool.query(`
    DO $$
    BEGIN
      PERFORM pg_advisory_xact_lock(727402);
      IF (SELECT count(*) FROM information_schema.key_column_usage
           WHERE table_schema = 'public' AND table_name = 'fatura_aylik' AND constraint_name = 'fatura_aylik_pkey') < 4 THEN
        ALTER TABLE public.fatura_aylik DROP CONSTRAINT fatura_aylik_pkey;
        ALTER TABLE public.fatura_aylik ADD PRIMARY KEY (sirket, kaynak, yon, ay);
      END IF;
    END $$;
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS public.fatura_elogo_belge (
      uuid TEXT PRIMARY KEY,
      tur TEXT NOT NULL,
      yon TEXT NOT NULL,
      tarih DATE NOT NULL,
      tip TEXT,
      para TEXT,
      matrah NUMERIC(18,2) NOT NULL DEFAULT 0,
      kdv NUMERIC(18,2) NOT NULL DEFAULT 0,
      toplam NUMERIC(18,2) NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);
  await pool.query(`CREATE INDEX IF NOT EXISTS fatura_elogo_belge_tarih_idx ON public.fatura_elogo_belge (tur, yon, tarih)`);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS public.fatura_senkron_durum (
      anahtar TEXT PRIMARY KEY,
      deger TEXT,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);

  hazir = true;
}

async function durumOku(pool: Pool, anahtar: string) {
  const sonuc = await pool.query(`SELECT deger FROM public.fatura_senkron_durum WHERE anahtar = $1`, [anahtar]);

  return (sonuc.rows[0]?.deger as string | undefined) ?? null;
}

async function durumYaz(pool: Pool, anahtar: string, deger: string) {
  await pool.query(
    `INSERT INTO public.fatura_senkron_durum (anahtar, deger, updated_at) VALUES ($1, $2, now())
     ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger, updated_at = now()`,
    [anahtar, deger]
  );
}

// ---------- tarih yardımcıları (Europe/Istanbul) ----------

const iki = (n: number) => String(n).padStart(2, "0");

function istanbulBugun() {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Istanbul" });
}

function gunEkle(tarih: string, gun: number) {
  const d = new Date(`${tarih}T00:00:00Z`);

  d.setUTCDate(d.getUTCDate() + gun);

  return d.toISOString().slice(0, 10);
}

function ayinSonu(tarih: string) {
  const yil = Number(tarih.slice(0, 4));
  const ay = Number(tarih.slice(5, 7));

  return `${yil}-${iki(ay)}-${iki(new Date(Date.UTC(yil, ay, 0)).getUTCDate())}`;
}

function gunler(baslangic: string, bitis: string) {
  const liste: string[] = [];

  for (let g = baslangic; g <= bitis; g = gunEkle(g, 1)) liste.push(g);

  return liste;
}

// ---------- Uyumsoft ----------

type UyumsoftSonuc = { yazilanAy: number; hata?: string };

// Durum anahtarı: ilk şirket (Cennet) eski adlarla, diğerleri şirket koduyla (uyumsoft_cnetmobil1_son)
function uyumsoftAnahtar(hesap: UyumsoftHesap, son: "son" | "hata") {
  return hesap.kod === UYUMSOFT_HESAPLARI[0].kod ? `uyumsoft_${son}` : `uyumsoft_${hesap.kod.toLowerCase()}_${son}`;
}

async function uyumsoftSenkron(pool: Pool, hesap: UyumsoftHesap, yil: number, butceBitis: number): Promise<UyumsoftSonuc> {
  const bugun = istanbulBugun();
  const buAy = Number(bugun.slice(5, 7));
  const sonAy = yil === Number(bugun.slice(0, 4)) ? buAy : 12;
  const mevcut = await pool.query(`SELECT DISTINCT extract(month FROM ay)::int AS ay FROM public.fatura_aylik WHERE sirket = $2 AND kaynak = 'UYUMSOFT' AND extract(year FROM ay) = $1`, [yil, hesap.kod]);
  const dolu = new Set<number>(mevcut.rows.map((r) => Number(r.ay)));
  let yazilan = 0;

  // Eksik aylar + bu ay + geçen ay (geç gelen/onaylanan faturalar için)
  const aylar = Array.from({ length: sonAy }, (_, i) => i + 1).filter((ay) => !dolu.has(ay) || ay >= sonAy - 1);

  try {
    for (const ay of aylar) {
      if (Date.now() > butceBitis) break;

      for (const yon of ["GELEN", "GIDEN"] as UyumsoftYon[]) {
        const ozet = await uyumsoftAyOzeti(yon, yil, ay, hesap.onEk);

        await pool.query(
          `INSERT INTO public.fatura_aylik (sirket, kaynak, yon, ay, adet, matrah, kdv, toplam, diger_adet, taslak_adet, taslak_kdv, guncellendi)
           VALUES ($10, 'UYUMSOFT', $1, $2, $3, $4, $5, $6, $7, $8, $9, now())
           ON CONFLICT (sirket, kaynak, yon, ay) DO UPDATE SET adet = EXCLUDED.adet, matrah = EXCLUDED.matrah, kdv = EXCLUDED.kdv, toplam = EXCLUDED.toplam,
             diger_adet = EXCLUDED.diger_adet, taslak_adet = EXCLUDED.taslak_adet, taslak_kdv = EXCLUDED.taslak_kdv, guncellendi = now()`,
          [yon, `${yil}-${iki(ay)}-01`, ozet.adet, ozet.matrah, ozet.kdv, ozet.toplam, ozet.digerAdet, ozet.taslakAdet, ozet.taslakKdv, hesap.kod]
        );
      }

      yazilan += 1;
    }

    await durumYaz(pool, uyumsoftAnahtar(hesap, "son"), new Date().toISOString());
    await durumYaz(pool, uyumsoftAnahtar(hesap, "hata"), "");

    return { yazilanAy: yazilan };
  } catch (error) {
    const mesaj = error instanceof Error ? error.message : String(error);

    await durumYaz(pool, uyumsoftAnahtar(hesap, "hata"), mesaj);

    return { yazilanAy: yazilan, hata: mesaj };
  }
}

// ---------- e-Logo ----------

type BelgeIs = { uuid: string; tur: "EFATURA" | "EARSIV"; yon: "GELEN" | "GIDEN"; gun: string };
type ElogoSonuc = { eklenen: number; okunamayan: number; tamam: boolean; ilerleme: string; hata?: string };

async function sinirliCalistir<T>(liste: T[], isle: (oge: T) => Promise<void>, butceBitis: number) {
  let sira = 0;

  await Promise.all(
    Array.from({ length: ESZAMANLI }, async () => {
      while (sira < liste.length && Date.now() < butceBitis) {
        const oge = liste[sira];

        sira += 1;
        await isle(oge);
      }
    })
  );
}

async function elogoSenkron(pool: Pool, yil: number, butceBitis: number): Promise<ElogoSonuc> {
  const bugun = istanbulBugun();
  const yilBasi = `${yil}-01-01`;
  const kayitliIlerleme = (await durumOku(pool, "elogo_ilerleme")) || yilBasi;
  let ilerleme = kayitliIlerleme < yilBasi ? yilBasi : kayitliIlerleme;
  let baslangic = ilerleme;
  let eklenen = 0;
  let okunamayan = 0;
  let tamam = true;
  const istemci = new ElogoIstemci();

  try {
    await istemci.girisYap();

    while (baslangic <= bugun) {
      if (Date.now() > butceBitis) {
        tamam = false;
        break;
      }

      const parcaBitis = ayinSonu(baslangic) < bugun ? ayinSonu(baslangic) : bugun;
      const isler: BelgeIs[] = [];

      for (const [yon, opTur] of [["GELEN", "RECV"], ["GIDEN", "SEND"]] as const) {
        for (const uuid of await istemci.efaturaListesi(opTur, baslangic, parcaBitis)) isler.push({ uuid, tur: "EFATURA", yon, gun: baslangic });
      }

      let listeTamam = true;

      for (const gun of gunler(baslangic, parcaBitis)) {
        if (Date.now() > butceBitis) {
          listeTamam = false;
          break;
        }

        for (const uuid of await istemci.earsivListesi(gun)) isler.push({ uuid, tur: "EARSIV", yon: "GIDEN", gun });
      }

      if (!listeTamam) {
        tamam = false;
        break;
      }

      const bilinen = new Set<string>();

      if (isler.length > 0) {
        const sonuc = await pool.query(`SELECT uuid FROM public.fatura_elogo_belge WHERE uuid = ANY($1::text[])`, [isler.map((i) => i.uuid)]);

        for (const satir of sonuc.rows) bilinen.add(String(satir.uuid));
      }

      const eksik = isler.filter((i) => !bilinen.has(i.uuid));
      let islenen = 0;
      let parcaOkunamayan = 0;

      await sinirliCalistir(
        eksik,
        async (is) => {
          let belge = null;

          for (let deneme = 0; deneme < 2 && !belge; deneme += 1) {
            try {
              belge = is.tur === "EFATURA" ? await istemci.efaturaBelgesi(is.uuid) : await istemci.earsivBelgesi(is.uuid);
            } catch {
              belge = null;
            }
          }

          islenen += 1;

          if (!belge) {
            parcaOkunamayan += 1;
            return;
          }

          await pool.query(
            `INSERT INTO public.fatura_elogo_belge (uuid, tur, yon, tarih, tip, para, matrah, kdv, toplam)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) ON CONFLICT (uuid) DO NOTHING`,
            [is.uuid, is.tur, is.yon, /^\d{4}-\d{2}-\d{2}$/.test(belge.tarih) ? belge.tarih : is.gun, belge.tip, belge.para, belge.matrah, belge.kdv, belge.toplam]
          );
          eklenen += 1;
        },
        butceBitis
      );

      okunamayan += parcaOkunamayan;

      // Bütçe yetmediyse bu parçada işlenmeyen belge kaldı: ilerlemeyi ilerletme, sonraki çalıştırma devam eder
      if (islenen < eksik.length) {
        tamam = false;
        break;
      }

      const yeni = gunEkle(parcaBitis, 1);
      const sinir = gunEkle(bugun, -GERI_TARAMA_GUN);
      const hedef = yeni < sinir ? yeni : sinir;

      if (hedef > ilerleme) {
        ilerleme = hedef;
        await durumYaz(pool, "elogo_ilerleme", ilerleme);
      }

      baslangic = yeni;
    }

    await durumYaz(pool, "elogo_son", new Date().toISOString());
    await durumYaz(pool, "elogo_hata", "");
    await durumYaz(pool, "elogo_tamam", tamam ? "1" : "0");

    return { eklenen, okunamayan, tamam, ilerleme };
  } catch (error) {
    const mesaj = error instanceof Error ? error.message : String(error);

    await durumYaz(pool, "elogo_hata", mesaj);

    return { eklenen, okunamayan, tamam: false, ilerleme, hata: mesaj };
  } finally {
    await istemci.cikisYap();
  }
}

// ---------- ana giriş ----------

export type SenkronSonuc = {
  calisti: boolean;
  mesaj?: string;
  uyumsoft?: UyumsoftSonuc | { atlandi: string };
  // Şirket koduna göre Uyumsoft sonuçları (uyumsoft = ilk şirket)
  hesaplar?: Record<string, UyumsoftSonuc | { atlandi: string }>;
  elogo?: ElogoSonuc | { atlandi: string };
};

export async function faturaSenkronla(pool: Pool, butceMs = 110_000): Promise<SenkronSonuc> {
  await ensureFaturaTables(pool);

  const istemci = await pool.connect();

  try {
    const kilit = await istemci.query(`SELECT pg_try_advisory_lock($1) AS ok`, [KILIT_NO]);

    if (!kilit.rows[0]?.ok) return { calisti: false, mesaj: "Başka bir senkron çalışıyor." };

    const yil = Number(istanbulBugun().slice(0, 4));
    const butceBitis = Date.now() + butceMs;
    const sonuc: SenkronSonuc = { calisti: true };

    sonuc.hesaplar = {};

    for (const hesap of UYUMSOFT_HESAPLARI) {
      sonuc.hesaplar[hesap.kod] = uyumsoftHazir(hesap.onEk)
        ? await uyumsoftSenkron(pool, hesap, yil, butceBitis)
        : { atlandi: `${hesap.onEk}_KULLANICI / ${hesap.onEk}_SIFRE tanımlı değil.` };
    }

    sonuc.uyumsoft = sonuc.hesaplar[UYUMSOFT_HESAPLARI[0].kod];
    sonuc.elogo = elogoHazir() ? await elogoSenkron(pool, yil, butceBitis) : { atlandi: "ELOGO_KULLANICI / ELOGO_SIFRE tanımlı değil." };

    return sonuc;
  } finally {
    await istemci.query(`SELECT pg_advisory_unlock($1)`, [KILIT_NO]).catch(() => undefined);
    istemci.release();
  }
}

// ---------- rapor ----------

export type FaturaSatir = {
  sirket: string;
  kaynak: "UYUMSOFT" | "ELOGO_EFATURA" | "ELOGO_EARSIV";
  yon: "GELEN" | "GIDEN";
  ay: string; // YYYY-MM
  adet: number;
  matrah: number;
  kdv: number;
  toplam: number;
  digerAdet: number;
  taslakAdet: number;
  taslakKdv: number;
};

export type FaturaSirket = {
  kod: string;
  ad: string;
  envOnEk: string;
  elogoVar: boolean;
  uyumsoftHazir: boolean;
  uyumsoftSon: string | null;
  uyumsoftHata: string | null;
};

export type FaturaRapor = {
  yil: number;
  sirketler: FaturaSirket[];
  satirlar: FaturaSatir[];
  durum: {
    uyumsoftHazir: boolean;
    elogoHazir: boolean;
    uyumsoftSon: string | null;
    elogoSon: string | null;
    elogoIlerleme: string | null;
    elogoTamam: boolean;
    uyumsoftHata: string | null;
    elogoHata: string | null;
  };
};

export async function faturaRaporu(pool: Pool): Promise<FaturaRapor> {
  await ensureFaturaTables(pool);

  const yil = Number(istanbulBugun().slice(0, 4));
  const yilBasi = `${yil}-01-01`;
  const uyumsoft = await pool.query(
    `SELECT sirket, kaynak, yon, to_char(ay, 'YYYY-MM') AS ay, adet, matrah, kdv, toplam, diger_adet, taslak_adet, taslak_kdv
       FROM public.fatura_aylik WHERE ay >= $1`,
    [yilBasi]
  );
  const elogo = await pool.query(
    `SELECT 'CENNET' AS sirket, CASE tur WHEN 'EFATURA' THEN 'ELOGO_EFATURA' ELSE 'ELOGO_EARSIV' END AS kaynak, yon, to_char(tarih, 'YYYY-MM') AS ay,
            count(*) FILTER (WHERE coalesce(tip, '') <> 'IADE')::int AS adet,
            coalesce(sum(matrah) FILTER (WHERE coalesce(tip, '') <> 'IADE'), 0) AS matrah,
            coalesce(sum(kdv) FILTER (WHERE coalesce(tip, '') <> 'IADE'), 0) AS kdv,
            coalesce(sum(toplam) FILTER (WHERE coalesce(tip, '') <> 'IADE'), 0) AS toplam,
            count(*) FILTER (WHERE tip = 'IADE')::int AS diger_adet, 0 AS taslak_adet, 0 AS taslak_kdv
       FROM public.fatura_elogo_belge WHERE tarih >= $1 GROUP BY 1, 2, 3, 4`,
    [yilBasi]
  );
  const satirlar: FaturaSatir[] = [...uyumsoft.rows, ...elogo.rows].map((r) => ({
    sirket: String(r.sirket),
    kaynak: r.kaynak,
    yon: r.yon,
    ay: String(r.ay),
    adet: Number(r.adet),
    matrah: Number(r.matrah),
    kdv: Number(r.kdv),
    toplam: Number(r.toplam),
    digerAdet: Number(r.diger_adet),
    taslakAdet: Number(r.taslak_adet),
    taslakKdv: Number(r.taslak_kdv),
  }));
  const durum = await pool.query(`SELECT anahtar, deger FROM public.fatura_senkron_durum`);
  const d = new Map<string, string>(durum.rows.map((r) => [String(r.anahtar), String(r.deger ?? "")]));

  const sirketler: FaturaSirket[] = UYUMSOFT_HESAPLARI.map((h) => ({
    kod: h.kod,
    ad: h.ad,
    envOnEk: h.onEk,
    elogoVar: h.elogo,
    uyumsoftHazir: uyumsoftHazir(h.onEk),
    uyumsoftSon: d.get(uyumsoftAnahtar(h, "son")) || null,
    uyumsoftHata: d.get(uyumsoftAnahtar(h, "hata")) || null,
  }));

  return {
    yil,
    sirketler,
    satirlar,
    durum: {
      uyumsoftHazir: uyumsoftHazir(),
      elogoHazir: elogoHazir(),
      uyumsoftSon: d.get("uyumsoft_son") || null,
      elogoSon: d.get("elogo_son") || null,
      elogoIlerleme: d.get("elogo_ilerleme") || null,
      elogoTamam: d.get("elogo_tamam") === "1",
      uyumsoftHata: d.get("uyumsoft_hata") || null,
      elogoHata: d.get("elogo_hata") || null,
    },
  };
}
