// app/api/wingsm/adet-yarisma/_adet.ts
//
// CNETMOBIL - ARALIK 2026 "CİHAZ ADET YARIŞMASI" (CMR + Vodafone, kişi bazlı)
//
// Kurallar (kullanıcının duyurusu + açıklamaları, 2026-12-06):
//  - Sayım 1 Aralık - 31 Aralık. Kişi bazlı; sıralama = cihaz adedi ÷ kişi hedefi (yüzde). Hedefleri yönetici ELLE girer.
//  - CMR   : 1.el + 2.el cihaz satışları (adet; iade düşer). Sınıf listesi yönetici ekranından değiştirilebilir.
//  - Vodafone: TEMLİKLİ (temlik listesindeki cihazlar) + NAKİT (normal listede 1.el olup temlik listesinde olmayanlar) + TABLET.
//  - Ödül: 1. +10, 2. +8, 3. +5, 4. +3, 5. +1 puan (Değer Puana EKLENMEZ; ödül olarak yanında gösterilir).
//  - Mağaza kuralı: ödül alan ilk 3 kişide en az 2 FARKLI mağaza, ilk 5 kişide en az 3 FARKLI mağaza. Bozuluyorsa ödül kayar
//    (genel sıralama değişmez, kayan kişiye not düşülür).
//  - Mağaza müdürü kuralı YOK (müdürler de sıralamaya girer). Ön koşul yönetici tarafından yazılır (bilgi metni).
//  - Personel her gün 12:30'da yayınlanan raporu görür (yayın başlangıcı: publishFrom); yönetici istediği an canlı hesap yapar.
//
// WingSM'e hiçbir şey yazılmaz; resmi Değer Puan kayıtlarına DOKUNULMAZ. Dosya "_" ile başladığı için route sayılmaz.

import type { Pool } from "pg";

import { computeAndSaveDegerPuanReport, toWingsmDate, type ImeiSaleRow } from "../_deger-puan-compute";
import { normalizeName, personnelIdentityKey } from "../_deger-puan-personnel";
import { CMR_BRANCH_LABELS } from "../gidisat/_gidisat";
import { VODAFONE_DEPOTS, fetchDepotLists, normalizeClass } from "../vodafone/_vodafone";
import { addDays, archivePublished, ensureYarismaTables, getYarismaTargets, saveYarismaTargets, todayInTurkey, type YarismaTarget } from "../yarisma/_yarisma";

export type AdetKanal = "cmr" | "vdf";

export type AdetConfig = {
  id: string;
  kanal: AdetKanal;
  title: string;
  startDate: string;
  endDate: string;
  countFrom: string;
  publishFrom: string; // personele ilk yayın günü (dahil)
  siniflar: string[]; // sayılan WingSM sınıfları (küçük harf, boşluksuz: "1el", "2el", "1eltablet" ...)
  puanlar: number[]; // 1., 2., 3. ... için ödül puanı
  onKosul: string; // yönetici tarafından yazılan ön koşul metni (bilgi)
};

export const ADET_VARSAYILAN: Record<AdetKanal, AdetConfig> = {
  cmr: {
    id: "adet-2026-12-cmr",
    kanal: "cmr",
    title: "CMR Aralık 2026 Cihaz Adet Yarışması",
    startDate: "2026-12-01",
    endDate: "2026-12-31",
    countFrom: "2026-12-01",
    publishFrom: "2026-12-07",
    siniflar: ["1el", "2el", "4el"], // 4el = WingSM'de tabletlerin sınıf kodu
    puanlar: [10, 8, 5, 3, 1],
    onKosul: "",
  },
  vdf: {
    id: "adet-2026-12-vdf",
    kanal: "vdf",
    title: "Vodafone Aralık 2026 Cihaz Adet Yarışması",
    startDate: "2026-12-01",
    endDate: "2026-12-31",
    countFrom: "2026-12-01",
    publishFrom: "2026-12-07",
    siniflar: ["1el", "4el"], // 4el = WingSM'de tabletlerin sınıf kodu
    puanlar: [10, 8, 5, 3, 1],
    onKosul: "",
  },
};

export const ADET_MAGAZALAR: Record<AdetKanal, string[]> = {
  cmr: ["CMR MERKEZ", "CMR CADDE", "CMR SARAY", "CMR KAPAKLI"],
  vdf: VODAFONE_DEPOTS.map((depot) => depot.branchLabel),
};

export const ADET_AUTO_DAKIKA = 12 * 60 + 30;

export const adetKanal = (value: unknown): AdetKanal | null => (value === "cmr" || value === "vdf" ? value : null);

// "1 EL TABLET" -> "1eltablet"
export const sinifAnahtari = (value: unknown) =>
  String(value ?? "")
    .toLocaleLowerCase("tr-TR")
    .replace(/ı/g, "i")
    .replace(/\s+/g, "");

// ------------------------------------------------------------------
// SAF FONKSİYONLAR (test edilebilir)
// ------------------------------------------------------------------

export type AdetKisi = {
  saticiAdi: string;
  saticiKod: string;
  branchLabel: string; // hedef listesindeki mağaza; yoksa en çok satış yaptığı mağaza
  adet: number;
  kirilim: Record<string, number>; // CMR: sınıf bazında; Vodafone: temlikli / nakit / tablet
  hedef: number | null;
  yuzde: number | null;
  siralama: number | null;
  odulPuani: number | null;
  not: string | null;
};

type Toplayici = { saticiAdi: string; saticiKod: string; magazalar: Map<string, number>; kirilim: Record<string, number> };

class Sayac {
  readonly kisiler = new Map<string, Toplayici>();
  readonly sinifDagilimi: Record<string, number> = {};

  ekle(saticiAdi: string, saticiKod: string, magaza: string, kalem: string, adet: number) {
    const anahtar = personnelIdentityKey(saticiAdi, saticiKod);
    const kayit = this.kisiler.get(anahtar) ?? { saticiAdi, saticiKod, magazalar: new Map<string, number>(), kirilim: {} };

    kayit.magazalar.set(magaza, (kayit.magazalar.get(magaza) ?? 0) + adet);
    kayit.kirilim[kalem] = (kayit.kirilim[kalem] ?? 0) + adet;
    this.kisiler.set(anahtar, kayit);
  }
}

// CMR: Değer Puan motorunun satış satırları (imeiRows). Yalnız seçili sınıflar, adet toplanır, iade düşer.
export function sayCmr(rows: ImeiSaleRow[], siniflar: string[]) {
  const sayac = new Sayac();
  const secili = new Set(siniflar.map(sinifAnahtari));

  for (const row of rows) {
    const sinif = sinifAnahtari(row.malSinif);

    sayac.sinifDagilimi[sinif || "(bos)"] = (sayac.sinifDagilimi[sinif || "(bos)"] ?? 0) + (row.isReturn ? -row.miktar : row.miktar);

    if (!secili.has(sinif)) continue;

    sayac.ekle(row.saticiAdi, row.saticiKod, row.branchLabel, sinif, row.isReturn ? -row.miktar : row.miktar);
  }

  return sayac;
}

export type AdetDepoSatis = { branchLabel: string; liste: Array<Record<string, unknown>>; temlik: Array<Record<string, unknown>> };

const satirAdedi = (row: Record<string, unknown>) => {
  const q = Number(row.MalMiktarI);

  if (!Number.isFinite(q) || q === 0) return 1;

  return q < 0 ? -Math.abs(q) : Math.abs(q);
};

// Vodafone: temlik listesindeki seçili sınıflar = TEMLİKLİ; normal listedeki seçili sınıflar (temlik listesinde BİREBİR aynısı olmayanlar) = NAKİT;
// sınıfı "tablet" içerenler ayrıca TABLET olarak gösterilir. Hepsi adet toplamına girer.
export function sayVodafone(sales: AdetDepoSatis[], siniflar: string[]) {
  const sayac = new Sayac();
  const secili = new Set(siniflar.map(sinifAnahtari));
  const tabletMi = (sinif: string) => sinif.includes("tablet") || sinif === "4el";

  for (const depo of sales) {
    // Temlik listesinde olan satırlar normal listede de gelirse iki kez sayılmasın (çoklu küme çıkarma)
    const temlikAnahtar = new Map<string, number>();

    for (const row of depo.temlik) {
      const key = JSON.stringify(row);

      temlikAnahtar.set(key, (temlikAnahtar.get(key) ?? 0) + 1);
    }

    for (const row of depo.temlik) {
      const sinif = sinifAnahtari(normalizeClass(row.MalSinif));

      sayac.sinifDagilimi[`temlik:${sinif || "(bos)"}`] = (sayac.sinifDagilimi[`temlik:${sinif || "(bos)"}`] ?? 0) + satirAdedi(row);

      if (!secili.has(sinif)) continue;

      sayac.ekle(String(row.SaticiAdI ?? "").trim(), String(row.SaticiKod ?? "").trim(), depo.branchLabel, tabletMi(sinif) ? "tablet" : "temlikli", satirAdedi(row));
    }

    for (const row of depo.liste) {
      const sinif = sinifAnahtari(normalizeClass(row.MalSinif));
      const key = JSON.stringify(row);
      const kalan = temlikAnahtar.get(key) ?? 0;

      if (kalan > 0) {
        temlikAnahtar.set(key, kalan - 1);
        continue;
      }

      sayac.sinifDagilimi[`liste:${sinif || "(bos)"}`] = (sayac.sinifDagilimi[`liste:${sinif || "(bos)"}`] ?? 0) + satirAdedi(row);

      if (!secili.has(sinif)) continue;

      sayac.ekle(String(row.SaticiAdI ?? "").trim(), String(row.SaticiKod ?? "").trim(), depo.branchLabel, tabletMi(sinif) ? "tablet" : "nakit", satirAdedi(row));
    }
  }

  return sayac;
}

// Satış sayımı + yönetici hedefleri -> sıralama (hedefi olmayan kişi listelenir ama sıralanmaz)
export function adetSiralamasi(sayac: Sayac, hedefler: YarismaTarget[]): AdetKisi[] {
  const kisiler = new Map<string, AdetKisi>();

  for (const [anahtar, kayit] of sayac.kisiler) {
    let enCok = "";
    let enCokAdet = -Infinity;

    for (const [magaza, adet] of kayit.magazalar) {
      if (adet > enCokAdet) {
        enCok = magaza;
        enCokAdet = adet;
      }
    }

    kisiler.set(anahtar, {
      saticiAdi: kayit.saticiAdi,
      saticiKod: kayit.saticiKod,
      branchLabel: enCok,
      adet: Array.from(kayit.magazalar.values()).reduce((toplam, adet) => toplam + adet, 0),
      kirilim: kayit.kirilim,
      hedef: null,
      yuzde: null,
      siralama: null,
      odulPuani: null,
      not: null,
    });
  }

  // Hedefi olan kişi (satışı olmasa da) listeye girer; mağazası hedef listesinden gelir
  for (const hedef of hedefler) {
    const anahtar = normalizeName(hedef.saticiAdi);
    const mevcut = kisiler.get(anahtar);

    if (mevcut) {
      mevcut.hedef = hedef.hedef;
      mevcut.branchLabel = hedef.branchLabel;
    } else {
      kisiler.set(anahtar, { saticiAdi: hedef.saticiAdi, saticiKod: "", branchLabel: hedef.branchLabel, adet: 0, kirilim: {}, hedef: hedef.hedef, yuzde: null, siralama: null, odulPuani: null, not: null });
    }
  }

  const liste = Array.from(kisiler.values());

  for (const kisi of liste) kisi.yuzde = kisi.hedef !== null && kisi.hedef > 0 ? (kisi.adet / kisi.hedef) * 100 : null;

  const sirali = liste.filter((kisi) => kisi.yuzde !== null).sort((a, b) => (b.yuzde ?? 0) - (a.yuzde ?? 0) || b.adet - a.adet || a.saticiAdi.localeCompare(b.saticiAdi, "tr-TR"));

  sirali.forEach((kisi, index) => {
    kisi.siralama = index + 1;
  });

  return liste.sort((a, b) => {
    if (a.siralama !== null && b.siralama !== null) return a.siralama - b.siralama;
    if (a.siralama !== null) return -1;
    if (b.siralama !== null) return 1;

    return b.adet - a.adet;
  });
}

export type AdetOdul = { rank: number; puan: number; winner: string | null; siralama: number | null; branchLabel: string | null; note: string | null };

// Ödül dağılımı + mağaza kuralı: ilk 3'te en az 2, ilk 5'te en az 3 FARKLI mağaza.
// Kural bozuluyorsa ilgili sıraya, sıralamadaki ilk uygun (yeni mağazadan) kişi alınır, atlanan kişi bir alt sıraya kayar.
// SIRALAMANIN KENDİSİ kaydırılır: standing yeniden dizilir ve siralama = ödül sırası olur (ilk 5 ödül sırasıyla gider);
// yüzdeye göre özgün sıra kişinin notunda yazar.
export function adetOdulleri(standing: AdetKisi[], puanlar: number[]): AdetOdul[] {
  const magaza = (kisi: AdetKisi) => normalizeName(kisi.branchLabel);
  const sirali = standing.filter((kisi) => kisi.siralama !== null).sort((a, b) => (a.siralama ?? 0) - (b.siralama ?? 0));
  const order = sirali.slice();
  const ozgunSira = new Map<AdetKisi, number>(sirali.map((kisi) => [kisi, kisi.siralama as number]));
  const notlar = new Map<AdetKisi, string>();

  if (order.length >= 3 && new Set(order.slice(0, 3).map(magaza)).size < 2) {
    const ilk = magaza(order[0]);
    const index = order.findIndex((kisi, i) => i >= 3 && magaza(kisi) !== ilk);

    if (index >= 0) {
      const [kisi] = order.splice(index, 1);

      order.splice(2, 0, kisi);
      notlar.set(kisi, `Mağaza kuralı: ilk 3'te en az 2 farklı mağaza olmalı (yüzdeye göre ${kisi.siralama}. sıradaydı).`);
    }
  }

  if (order.length >= 5 && new Set(order.slice(0, 5).map(magaza)).size < 3) {
    const kullanilan = new Set(order.slice(0, 5).map(magaza));
    const index = order.findIndex((kisi, i) => i >= 5 && !kullanilan.has(magaza(kisi)));

    if (index >= 0) {
      const [kisi] = order.splice(index, 1);

      order.splice(4, 0, kisi);
      notlar.set(kisi, `Mağaza kuralı: ilk 5'te en az 3 farklı mağaza olmalı (yüzdeye göre ${kisi.siralama}. sıradaydı).`);
    }
  }

  for (const kisi of standing) {
    kisi.odulPuani = null;
    kisi.not = null;
  }

  // Sıralamayı kaydır: yeni sıra = ödül sırası; kayan herkese (yukarı alınan ya da aşağı inen) not düşülür
  order.forEach((kisi, index) => {
    const ozgun = ozgunSira.get(kisi) ?? index + 1;

    kisi.siralama = index + 1;
    kisi.not = notlar.get(kisi) ?? (ozgun !== index + 1 ? `Mağaza kuralı nedeniyle kaydı (yüzdeye göre ${ozgun}. sıradaydı).` : null);
  });

  standing.sort((a, b) => (a.siralama === null && b.siralama === null ? 0 : a.siralama === null ? 1 : b.siralama === null ? -1 : a.siralama - b.siralama));

  return puanlar.map((puan, index) => {
    const kisi = order[index] ?? null;

    if (kisi) kisi.odulPuani = puan;

    return { rank: index + 1, puan, winner: kisi?.saticiAdi ?? null, siralama: kisi?.siralama ?? null, branchLabel: kisi?.branchLabel ?? null, note: kisi ? kisi.not : null };
  });
}

// Excel'den yapıştırılan "Ad Soyad <TAB/;> Mağaza <TAB/;> Hedef" satırları
export function hedefMetniniCoz(kanal: AdetKanal, metin: string): { ok: true; rows: YarismaTarget[] } | { ok: false; error: string } {
  const izinli = ADET_MAGAZALAR[kanal];
  const rows: YarismaTarget[] = [];
  const gorulen = new Set<string>();

  for (const [index, hamSatir] of String(metin ?? "").split(/\r?\n/).entries()) {
    const satir = hamSatir.trim();

    if (!satir) continue;

    const parcalar = satir.split(/\t|;/).map((parca) => parca.trim());

    if (parcalar.length < 3) return { ok: false, error: `${index + 1}. satır: "Ad Soyad ; Mağaza ; Hedef" biçiminde olmalı (Excel'den yapıştırırsan sütunlar otomatik ayrılır).` };

    const saticiAdi = parcalar[0].replace(/\s+/g, " ");
    const magazaGirdi = normalizeName(parcalar[1]);
    const tam = izinli.find((etiket) => normalizeName(etiket) === magazaGirdi);
    const kismi = magazaGirdi ? izinli.filter((etiket) => normalizeName(etiket).includes(magazaGirdi)) : [];
    const magaza = tam ?? (kismi.length === 1 ? kismi[0] : undefined);
    const hedef = Number(parcalar[2].replace(",", "."));

    if (!saticiAdi || saticiAdi.length > 100) return { ok: false, error: `${index + 1}. satır: kişi adı boş ya da çok uzun.` };
    if (!magaza) return { ok: false, error: `${index + 1}. satır (${saticiAdi}): mağaza "${parcalar[1]}" tanınmadı. Geçerli: ${izinli.join(", ")}.` };
    if (!Number.isFinite(hedef) || hedef < 0 || hedef > 100_000) return { ok: false, error: `${index + 1}. satır (${saticiAdi}): hedef geçersiz.` };

    const anahtar = normalizeName(saticiAdi);

    if (gorulen.has(anahtar)) return { ok: false, error: `${index + 1}. satır: "${saticiAdi}" listede birden fazla kez var.` };

    gorulen.add(anahtar);
    rows.push({ saticiAdi, branchLabel: magaza, hedef });
  }

  if (rows.length > 400) return { ok: false, error: "En fazla 400 kişi girilebilir." };

  return { ok: true, rows };
}

// ------------------------------------------------------------------
// ZAMAN KURALLARI
// ------------------------------------------------------------------

// Son otomatik yayın günü: bitişten bir gün önce (diğer liglerle aynı kural).
export const adetSonYayinGunu = (config: Pick<AdetConfig, "endDate">) => addDays(config.endDate, -1);

export function adetOtomatikGunMu(bugun: string, config: Pick<AdetConfig, "startDate" | "endDate" | "publishFrom">) {
  const ilk = config.publishFrom > addDays(config.startDate, 1) ? config.publishFrom : addDays(config.startDate, 1);

  return bugun >= ilk && bugun <= adetSonYayinGunu(config);
}

// Mağaza/personel görünümü: hedef rakamı, satıcı kodu verilmez; yalnız sıralamaya girenler.
export function adetMagazaGorunumu(sonuc: Record<string, any>) {
  const standing: any[] = Array.isArray(sonuc.standing) ? sonuc.standing : [];

  return {
    success: true,
    hasResult: true,
    config: { title: sonuc.config?.title, startDate: sonuc.config?.startDate, endDate: sonuc.config?.endDate, puanlar: sonuc.config?.puanlar, onKosul: sonuc.config?.onKosul, kanal: sonuc.config?.kanal },
    range: sonuc.range,
    computedAt: sonuc.computedAt,
    prizes: sonuc.prizes,
    standing: standing
      .filter((kisi) => kisi.siralama !== null && kisi.siralama !== undefined)
      .map((kisi) => ({ siralama: kisi.siralama, saticiAdi: kisi.saticiAdi, branchLabel: kisi.branchLabel, adet: kisi.adet, kirilim: kisi.kirilim, yuzde: kisi.yuzde, odulPuani: kisi.odulPuani, not: kisi.not })),
  };
}

// ------------------------------------------------------------------
// VERİTABANI + HESAP
// ------------------------------------------------------------------

export async function getAdetConfig(pool: Pool, kanal: AdetKanal): Promise<AdetConfig> {
  await ensureYarismaTables(pool);

  const varsayilan = ADET_VARSAYILAN[kanal];
  const row = (await pool.query(`SELECT config FROM public.yarisma_leagues WHERE id = $1`, [varsayilan.id])).rows[0];

  if (!row) {
    await pool.query(`INSERT INTO public.yarisma_leagues (id, config) VALUES ($1, $2::jsonb) ON CONFLICT (id) DO NOTHING`, [varsayilan.id, JSON.stringify(varsayilan)]);

    return varsayilan;
  }

  const kayitli = { ...varsayilan, ...(row.config as Partial<AdetConfig>), id: varsayilan.id, kanal };

  // İlk sürümün varsayılan sınıf listesi (4el yok) elle değiştirilmediyse yeni varsayılana geçer
  const ilkSurum = kanal === "cmr" ? ["1el", "2el"] : ["1el", "1eltablet"];

  if (JSON.stringify(kayitli.siniflar) === JSON.stringify(ilkSurum)) kayitli.siniflar = varsayilan.siniflar;

  return kayitli;
}

export async function saveAdetConfig(pool: Pool, config: AdetConfig) {
  await ensureYarismaTables(pool);
  await pool.query(
    `INSERT INTO public.yarisma_leagues (id, config, updated_at) VALUES ($1, $2::jsonb, now())
     ON CONFLICT (id) DO UPDATE SET config = EXCLUDED.config, updated_at = now()`,
    [config.id, JSON.stringify(config)]
  );
}

export async function getAdetHedefleri(pool: Pool, config: AdetConfig) {
  return getYarismaTargets(pool, config.id);
}

export async function saveAdetHedefleri(pool: Pool, config: AdetConfig, rows: YarismaTarget[]) {
  await saveYarismaTargets(pool, config.id, rows);
}

export type AdetSonucTuru = "yayin" | "test";

export async function getAdetSonuc(pool: Pool, id: string, kind: AdetSonucTuru) {
  await ensureYarismaTables(pool);

  const row = (await pool.query(`SELECT payload, computed_at FROM public.yarisma_results WHERE league_id = $1 AND kind = $2`, [id, kind])).rows[0];

  return row ? { ...(row.payload as Record<string, unknown>), computedAt: row.computed_at } : null;
}

// countFrom .. dün (en çok bitiş) aralığını WingSM'den okuyup hesaplar ve kaydeder. 'test': yalnız yönetici; 'yayin': personel + arşiv.
export async function hesaplaAdet(pool: Pool, config: AdetConfig, kind: AdetSonucTuru = "test") {
  await ensureYarismaTables(pool);

  const dun = addDays(todayInTurkey(), -1);
  const to = dun < config.endDate ? dun : config.endDate;

  if (to < config.countFrom) {
    return { success: true, empty: true, message: "Henüz sayılacak gün yok (rapor dünün verisine kadar hesaplanır).", config, range: { from: config.countFrom, to } };
  }

  let sayac: Sayac;

  if (config.kanal === "cmr") {
    const rapor: any = await computeAndSaveDegerPuanReport({ bastar: config.countFrom, bittar: to, skipSave: true, collectImeis: true });

    sayac = sayCmr(Array.isArray(rapor.imeiRows) ? rapor.imeiRows : [], config.siniflar);
  } else {
    const tarih = toWingsmDate(config.countFrom);
    const tarih2 = toWingsmDate(to);

    // Eksik veriyle yanlış sıralama yayınlamamak için bir depo bile okunamazsa tüm hesap durur.
    const sales: AdetDepoSatis[] = await Promise.all(
      VODAFONE_DEPOTS.map(async ({ depotCode, branchLabel }) => {
        try {
          const lists = await fetchDepotLists(depotCode, tarih, tarih2, ["liste", "temlik"]);

          return { branchLabel, liste: lists.liste, temlik: lists.temlik };
        } catch (error) {
          throw new Error(`${branchLabel} (${depotCode}) satışları alınamadı: ${error instanceof Error ? error.message : "bilinmeyen hata"}`);
        }
      })
    );

    sayac = sayVodafone(sales, config.siniflar);
  }

  const hedefler = await getAdetHedefleri(pool, config);
  const standing = adetSiralamasi(sayac, hedefler);
  const prizes = adetOdulleri(standing, config.puanlar);

  const payload = {
    success: true,
    config,
    range: { from: config.countFrom, to },
    standing,
    prizes,
    hedefSayisi: hedefler.length,
    hedefsizKisiler: standing.filter((kisi) => kisi.hedef === null).map((kisi) => ({ saticiAdi: kisi.saticiAdi, branchLabel: kisi.branchLabel, adet: kisi.adet })),
    sinifDagilimi: sayac.sinifDagilimi,
  };

  await pool.query(
    `INSERT INTO public.yarisma_results (league_id, kind, payload, computed_at) VALUES ($1, $2, $3::jsonb, now())
     ON CONFLICT (league_id, kind) DO UPDATE SET payload = EXCLUDED.payload, computed_at = now()`,
    [config.id, kind, JSON.stringify(payload)]
  );

  if (kind === "yayin") await archivePublished(pool, config.id, payload);

  return { ...payload, computedAt: new Date().toISOString() };
}
