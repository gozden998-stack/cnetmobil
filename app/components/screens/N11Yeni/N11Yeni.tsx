"use client";

// CNETMOBIL - "N11 (Yeni)" 1. PARÇA (yönetici, SALT OKUNUR) - sade görünüm
// N11 ürünleri + her ürünün bağlı IMEI'leri. N11'e ve veritabanına hiçbir şey yazılmaz;
// IMEI anahtarları ve yazma özellikleri sonraki parçalarda açılacak.

import React, { useCallback, useEffect, useMemo, useState } from "react";

import N11Fiyatlar from "./N11Fiyatlar";
import N11IlanAc from "./N11IlanAc";
import N11TopluEkle from "./N11TopluEkle";
import N11Iadeler from "./N11Iadeler";
import N11Raporlar from "./N11Raporlar";
import N11Siparisler from "./N11Siparisler";
import N11Sorular from "./N11Sorular";

type Urun = {
  urunId: string;
  baslik: string;
  marka: string;
  model: string;
  hafiza: string;
  renk: string;
  grade: string;
  garanti: string;
  stokKodu: string;
  fiyat: number | null;
  listeFiyat: number | null;
  n11Adet: number;
  acik: boolean;
  urunDurumu: string;
  satisDurumu: string;
  syncDurumu: string;
  sonSenkron: string | null;
  uye: number;
  stokta: number;
  talepte: number;
  yolda?: number;
  imeiler: string[];
  devralindi: boolean;
  hedef: number;
  aktifStokta: number;
  imesizAdet: number;
};

type Ozet = { urun: number; acik: number; kapali: number; n11Adet: number; stokta: number; farkliUrun: number; devralUrun: number; hedef: number };

type Cihaz = {
  imei: string;
  durum: string;
  durumAciklama: string;
  depo: string;
  marka: string;
  model: string;
  hafiza: string;
  renk: string;
  grade: string;
  pil: string;
  garanti: string;
  n11Sayilir: boolean;
  kayitli: boolean;
  acik: boolean;
  kaynaklar: ("GUNCEL_KOD" | "ESKI_KOD" | "HAVUZ_LISTESI" | "PANEL")[];
};

type EklemeTanisi = { modelUyan: number; serbest: number; buUrune: number; baskaUrune: number; baskaUrunler: { urunId: string; baslik: string; adet: number }[]; talepte: number; diger: number };
type EklenebilirCihaz = { imei: string; marka: string; model: string; hafiza: string; renk: string; grade: string; garanti: string; pil: string; depo: string; oneri: boolean };

type Plan = { urunId: string; baslik: string; stokKodu: string; n11Adet: number; hedef: number; fark: number; yazilabilir: boolean; sebep: string | null; yazmaAcik: boolean };

type Islem = { id: string; urunId: string; stokKodu: string; onceki: number | null; hedef: number | null; durum: string; taskId: string | null; mesaj: string | null; tarih: string; kullanici: string | null };

type Detay = {
  urun: Urun;
  cihazlar: Cihaz[];
  kayitlar: { stokKodu: string; adet: number; sonSenkron: string | null }[];
  islemler?: Islem[];
  plan?: Plan | null;
};

const SAYFA_BOYUT = 50;

const sayi = (value: number) => value.toLocaleString("tr-TR");
const tl = (value: number | null) => (value === null ? "-" : `₺${Math.round(value).toLocaleString("tr-TR")}`);
const tarihSaat = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("tr-TR", { timeZone: "Europe/Istanbul", dateStyle: "short", timeStyle: "short" }) : "-";

const DURUM_STIL: Record<string, string> = {
  STOKTA: "bg-emerald-50 text-emerald-700",
  TALEPTE: "bg-blue-50 text-blue-700",
  YOLDA: "bg-cyan-50 text-cyan-700",
  TRANSFER: "bg-violet-50 text-violet-700",
  SATILDI: "bg-slate-100 text-slate-600",
  KAYIP: "bg-rose-50 text-rose-700",
  KAYITSIZ: "bg-amber-50 text-amber-700",
  DIGER: "bg-amber-50 text-amber-700",
};

const KAYNAK_ETIKET: Record<string, string> = { GUNCEL_KOD: "güncel stok kodu", ESKI_KOD: "eski stok kodu", HAVUZ_LISTESI: "havuz listesi", PANEL: "panelden eklendi" };

function Etiket({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <span className={`inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-[12px] font-bold ${className || "bg-slate-100 text-slate-600"}`}>{children}</span>;
}

// Görünen listeyi Excel'de açılacak CSV olarak indirir (UTF-8 BOM, ; ayraçlı)
function csvIndir(liste: Urun[]) {
  const esc = (value: unknown) => `"${String(value ?? "").replace(/"/g, '""')}"`;
  const satirlar = [
    ["Urun", "N11 urun no", "Stok kodu", "Renk", "Grade", "Garanti", "Fiyat", "N11 adet", "Olmasi gereken", "Fark", "Durum"].map(esc).join(";"),
    ...liste.map((urun) =>
      [urun.baslik, urun.urunId, urun.stokKodu, urun.renk, urun.grade, urun.garanti, urun.fiyat ?? "", urun.n11Adet, urun.hedef, urun.n11Adet - urun.hedef, urun.acik ? "Satista" : "Kapali"].map(esc).join(";")
    ),
  ];
  const blob = new Blob(["﻿" + satirlar.join("\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");

  a.href = url;
  a.download = `n11_urunler_${new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Istanbul" })}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

function kopyala(value: string) {
  try {
    void navigator.clipboard?.writeText(value);
  } catch {
    // panoya yazılamazsa sessiz geç
  }
}

const beklenen = (urun: Urun) => urun.hedef;

// Türkçe karakterleri sadeleştir (GECE YARISI = Gece Yarısı)
const sade = (value: string) =>
  (value || "")
    .toLocaleUpperCase("tr-TR")
    .replace(/İ/g, "I")
    .replace(/Ş/g, "S")
    .replace(/Ğ/g, "G")
    .replace(/Ü/g, "U")
    .replace(/Ö/g, "O")
    .replace(/Ç/g, "C")
    .replace(/[^A-Z0-9]/g, "");

// Grade adları: MÜKEMMEL = A (A Kalite), ÇOK İYİ = B (B Kalite), İYİ = C (C Kalite)
const gradeKodu = (value: string) => {
  const x = sade(value);

  if (!x) return "";
  if (x === "A" || x === "AKALITE" || x.includes("MUKEMMEL")) return "A";
  if (x === "B" || x === "BKALITE" || x.includes("COKIYI")) return "B";
  if (x === "C" || x === "CKALITE" || x === "IYI") return "C";

  return x;
};

// Boş değer = bilinmiyor (uyarı verme); dolu ise eşit olmalı
const renkBenzer = (a: string, b: string) => {
  const x = sade(a);
  const y = sade(b);

  return !x || !y || x.includes(y) || y.includes(x);
};
const gradeBenzer = (a: string, b: string) => {
  const x = gradeKodu(a);
  const y = gradeKodu(b);

  return !x || !y || x === y;
};
const farkOf = (urun: Urun) => urun.n11Adet - beklenen(urun);

// Tek durum etiketi: yeşil uyumlu, kırmızı N11'de fazla, sarı bizde fazla
function DurumEtiketi({ urun }: { urun: Urun }) {
  if (!urun.acik) return <Etiket className="bg-slate-100 text-slate-500">Satışta değil</Etiket>;

  const fark = farkOf(urun);

  if (fark === 0 && urun.imesizAdet > 0) return <Etiket className="bg-sky-50 text-sky-700">{urun.imesizAdet} IMEI&apos;siz adet var</Etiket>;
  if (fark === 0) return <Etiket className="bg-emerald-50 text-emerald-700">✓ Uyumlu</Etiket>;
  if (fark > 0) return <Etiket className="bg-rose-50 text-rose-700">N11&apos;de {fark} fazla</Etiket>;

  return <Etiket className="bg-amber-50 text-amber-700">{-fark} IMEI N11&apos;de yok</Etiket>;
}

function Sayi({ etiket, deger, renk }: { etiket: string; deger: string; renk?: string }) {
  return (
    <div className="rounded-xl px-4 py-3" style={{ backgroundColor: renk ? `${renk}14` : "#f1f5f9" }}>
      <div className="text-[12px] font-semibold text-slate-500">{etiket}</div>
      <div className="text-[26px] font-black leading-tight" style={{ color: renk ?? "#0f172a" }}>
        {deger}
      </div>
    </div>
  );
}

function UrunlerEkrani() {
  const [urunler, setUrunler] = useState<Urun[]>([]);
  const [ozet, setOzet] = useState<Ozet | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const [tab, setTab] = useState<"acik" | "kapali">("acik");
  const [arama, setArama] = useState("");
  const [filtre, setFiltre] = useState<"hepsi" | "kontrol" | "uyumlu" | "imesiz" | "fazla" | "eksik" | "devralinmamis">("hepsi");
  const [siralama, setSiralama] = useState<"adet_cok" | "adet_az" | "ad_az" | "ad_za" | "fiyat_yuksek" | "fiyat_dusuk" | "fark" | "guncel">("adet_cok");
  const [filtrePaneli, setFiltrePaneli] = useState(false);
  const [alan, setAlan] = useState({ marka: "", hafiza: "", grade: "", garanti: "", renk: "", fiyatMin: "", fiyatMax: "" });
  const [sayfa, setSayfa] = useState(1);

  const [secili, setSecili] = useState<string | null>(null);
  const [detay, setDetay] = useState<Detay | null>(null);
  const [detayYukleniyor, setDetayYukleniyor] = useState(false);
  const [detayHata, setDetayHata] = useState("");
  const [imeiArama, setImeiArama] = useState("");
  const [islemde, setIslemde] = useState(false);
  const [gorunum, setGorunum] = useState<"liste" | "ilan" | "fiyatlar" | "toplu">("liste");
  const [topluMetin, setTopluMetin] = useState("");
  const [ilanBaslangic, setIlanBaslangic] = useState<{ imei: string; ek: string[]; grade: string } | null>(null);
  const [fiyatGirdi, setFiyatGirdi] = useState<{ urunId: string; satis: string; liste: string } | null>(null);
  const [fiyatPlani, setFiyatPlani] = useState<{ gecerli: boolean; sebep: string | null; uyari: string | null; yuzde: number | null; yeniSatis: number; yeniListe: number } | null>(null);
  const [fiyatYazmaAcik, setFiyatYazmaAcik] = useState(false);
  const [mesaj, setMesaj] = useState("");
  // IMEI'siz adetleri gerçek IMEI'lere bağlama paneli
  const [baglaAcik, setBaglaAcik] = useState(false);
  const [baglaListe, setBaglaListe] = useState<EklenebilirCihaz[]>([]);
  const [baglaSecili, setBaglaSecili] = useState<string[]>([]);
  const [baglaYukleniyor, setBaglaYukleniyor] = useState(false);
  const [baglaTani, setBaglaTani] = useState<EklemeTanisi | null>(null);
  const [baglaAra, setBaglaAra] = useState("");
  // Grade filtresi: A = A Kalite + Mükemmel, B = B Kalite + Çok İyi, C = C Kalite + İyi
  const [baglaGrade, setBaglaGrade] = useState<"" | "A" | "B" | "C">("");

  const anahtarPost = useCallback(async (govde: Record<string, unknown>) => {
    setIslemde(true);
    setMesaj("");

    try {
      const response = await fetch("/api/n11-yeni/anahtar", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(govde),
      });
      const payload = await response.json().catch(() => null);

      if (!payload?.success) throw new Error(payload?.error || `HTTP ${response.status}`);

      return payload as Record<string, any>;
    } catch (e: any) {
      setMesaj(e?.message || "İşlem yapılamadı.");

      return null;
    } finally {
      setIslemde(false);
    }
  }, []);

  const yukle = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const response = await fetch("/api/n11-yeni/urunler", { cache: "no-store", credentials: "same-origin" });
      const payload = await response.json().catch(() => null);

      if (!payload?.success) throw new Error(payload?.error || `HTTP ${response.status}`);

      setUrunler(Array.isArray(payload.urunler) ? payload.urunler : []);
      setOzet(payload.ozet ?? null);
    } catch (e: any) {
      setError(e?.message || "N11 ürünleri okunamadı.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void yukle();
  }, [yukle]);

  // Esc ile detay penceresini kapat
  useEffect(() => {
    if (!secili) return;

    const tus = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setSecili(null);
        setDetay(null);
      }
    };

    window.addEventListener("keydown", tus);

    return () => window.removeEventListener("keydown", tus);
  }, [secili]);

  const detayAc = useCallback(async (urunId: string, sessiz = false) => {
    setSecili(urunId);
    if (!sessiz) {
      setDetay(null);
      setImeiArama("");
      setMesaj("");
      setBaglaAcik(false);
    }
    setDetayHata("");
    setDetayYukleniyor(!sessiz);

    try {
      const response = await fetch(`/api/n11-yeni/urunler?urun=${encodeURIComponent(urunId)}`, { cache: "no-store", credentials: "same-origin" });
      const payload = await response.json().catch(() => null);

      if (!payload?.success) throw new Error(payload?.error || `HTTP ${response.status}`);

      setDetay(payload.detay);
    } catch (e: any) {
      setDetayHata(e?.message || "Ürün detayı okunamadı.");
    } finally {
      setDetayYukleniyor(false);
    }
  }, []);

  const anahtarDegistir = async (urunId: string, imei: string, acik: boolean) => {
    const sonuc = await anahtarPost({ action: "cihaz", urunId, imei, acik });

    if (sonuc) {
      await Promise.all([yukle(), detayAc(urunId, true)]);
    }
  };

  // Ürüne bağlanabilecek stoklu IMEI'leri getirir; aynı renkte olanlar (IMEI'siz adet kadar) seçili gelir
  const baglaPaneliAc = async (urun: Urun) => {
    if (baglaAcik) {
      setBaglaAcik(false);

      return;
    }

    setBaglaAcik(true);
    setBaglaYukleniyor(true);
    setBaglaAra("");
    // Varsayılan: ürünün grade'i (A/B/C); tanınmazsa hepsi
    setBaglaGrade(["A", "B", "C"].includes(gradeKodu(urun.grade)) ? (gradeKodu(urun.grade) as "A" | "B" | "C") : "");
    setBaglaListe([]);
    setBaglaSecili([]);
    setBaglaTani(null);
    setMesaj("");

    try {
      const response = await fetch(`/api/n11-yeni/ekle?hepsi=1&urun=${encodeURIComponent(urun.urunId)}`, { cache: "no-store", credentials: "same-origin" });
      const payload = await response.json().catch(() => null);

      if (!payload?.success) throw new Error(payload?.error || `HTTP ${response.status}`);

      const liste: EklenebilirCihaz[] = Array.isArray(payload.cihazlar) ? payload.cihazlar : [];

      setBaglaListe(liste);
      setBaglaTani(payload.tani ?? null);
      setBaglaSecili(liste.filter((cihaz) => cihaz.oneri && Boolean(sade(cihaz.renk)) && Boolean(gradeKodu(cihaz.grade)) && renkBenzer(cihaz.renk, urun.renk) && gradeBenzer(cihaz.grade, urun.grade)).slice(0, urun.imesizAdet).map((cihaz) => cihaz.imei));
    } catch (e: any) {
      setMesaj(e?.message || "Cihazlar okunamadı.");
    } finally {
      setBaglaYukleniyor(false);
    }
  };

  const baglaOnayla = async (urun: Urun) => {
    if (baglaSecili.length === 0) return;

    const modelFarkli = baglaListe.filter((cihaz) => baglaSecili.includes(cihaz.imei) && !cihaz.oneri).length;
    const onay = window.confirm(`${modelFarkli > 0 ? `DİKKAT: Seçilenlerden ${modelFarkli} tanesinin modeli/hafızası bu ürünle uyuşmuyor!

` : ""}${baglaSecili.length} IMEI bu ürüne bağlanacak ve IMEI'siz adet ${baglaSecili.length} azalacak.\n"Olması gereken" adet değişmez, N11'e hiçbir şey gönderilmez.\n\nDevam edilsin mi?`);

    if (!onay) return;

    const sonuc = await anahtarPost({ action: "bagla", urunId: urun.urunId, imeiler: baglaSecili });

    if (sonuc) {
      const atlanan = Array.isArray(sonuc.atlanan) ? sonuc.atlanan.length : 0;

      setMesaj(`${sayi(sonuc.baglanan?.length ?? 0)} IMEI bağlandı${atlanan > 0 ? `, ${sayi(atlanan)} IMEI atlandı` : ""}.`);
      setBaglaAcik(false);
      await Promise.all([yukle(), detayAc(urun.urunId, true)]);
    }
  };

  const imesizDegistir = async (urunId: string, adet: number) => {
    if (adet < 0 || adet > 1000) return;

    const sonuc = await anahtarPost({ action: "imesiz", urunId, adet });

    if (sonuc) {
      await Promise.all([yukle(), detayAc(urunId, true)]);
    }
  };

  const adetYaz = async (plan: Plan) => {
    const onay = window.confirm(
      `${plan.baslik}

N11'deki adet ${plan.n11Adet} → ${plan.hedef} olarak değiştirilecek (stok kodu ${plan.stokKodu}).
Bu işlem N11'e gönderilir. Onaylıyor musun?`
    );

    if (!onay) return;

    setIslemde(true);
    setMesaj("");

    try {
      const response = await fetch("/api/n11-yeni/adet", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ urunId: plan.urunId, beklenenN11Adet: plan.n11Adet, beklenenHedef: plan.hedef }),
      });
      const payload = await response.json().catch(() => null);

      if (!payload?.success) throw new Error(payload?.error || `HTTP ${response.status}`);

      setMesaj(
        payload.uygulandi
          ? `N11 adedi ${plan.hedef} olarak güncellendi (görev ${payload.taskId} başarılı).`
          : `N11'e gönderildi (görev ${payload.taskId}). N11 henüz işlemedi; adet N11 işleyip panel yenilenince burada güncellenir.`
      );
      await detayAc(plan.urunId, true);
    } catch (e: any) {
      setMesaj(e?.message || "Adet gönderilemedi.");
      await detayAc(plan.urunId, true);
    } finally {
      setIslemde(false);
    }
  };

  // Filtre seçenekleri: listedeki benzersiz değerler (A→Z)
  const secenekler = useMemo(() => {
    const topla = (alanAdi: "marka" | "hafiza" | "grade" | "garanti" | "renk") =>
      Array.from(new Set(urunler.map((urun) => urun[alanAdi]).filter(Boolean))).sort((a, b) => a.localeCompare(b, "tr", { numeric: true }));

    return { marka: topla("marka"), hafiza: topla("hafiza"), grade: topla("grade"), garanti: topla("garanti"), renk: topla("renk") };
  }, [urunler]);

  const aktifFiltreSayisi = Object.values(alan).filter(Boolean).length;

  // Tek ürünün fiyatını önizle / N11'e gönder (N11'e gönderme varsayılan kapalı)
  const fiyatIstegi = async (action: "plan" | "yaz", urun: Urun) => {
    const girdi = fiyatGirdi && fiyatGirdi.urunId === urun.urunId ? fiyatGirdi : null;
    const satis = Number(String(girdi?.satis ?? urun.fiyat ?? "").replace(",", "."));
    const liste = girdi?.liste?.trim() ? Number(girdi.liste.replace(",", ".")) : null;

    setIslemde(true);
    setMesaj("");

    try {
      const response = await fetch("/api/n11-yeni/fiyat", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, satirlar: [{ urunId: urun.urunId, yeniSatis: satis, yeniListe: liste }] }),
      });
      const payload = await response.json().catch(() => null);

      if (!payload?.success) throw new Error(payload?.error || `HTTP ${response.status}`);

      if (action === "plan") {
        setFiyatPlani(payload.plan?.[0] ?? null);
        setFiyatYazmaAcik(Boolean(payload.yazmaAcik));
      } else {
        setMesaj(`Fiyat N11'e gönderildi (görev ${payload.taskId}). N11 işleyince fiyat bir sonraki yenilemede (en geç ~15 dk) burada güncellenir.`);
        setFiyatPlani(null);
        setFiyatGirdi(null);
        await detayAc(urun.urunId, true);
      }
    } catch (e: any) {
      setMesaj(e?.message || "Fiyat işlemi yapılamadı.");
    } finally {
      setIslemde(false);
    }
  };

  const fiyatGonder = async (urun: Urun) => {
    if (!window.confirm(`${urun.baslik}\n\nSatış fiyatı N11'de DEĞİŞTİRİLECEK (bu ürünün tüm cihazları için geçerli). Onaylıyor musun?`)) return;

    await fiyatIstegi("yaz", urun);
  };

  const gorunen = useMemo(() => {
    const q = arama.trim().toLocaleLowerCase("tr-TR");
    const enAz = alan.fiyatMin ? Number(alan.fiyatMin.replace(",", ".")) : null;
    const enCok = alan.fiyatMax ? Number(alan.fiyatMax.replace(",", ".")) : null;

    const list = urunler.filter((urun) => {
      if (tab === "acik" ? !urun.acik : urun.acik) return false;
      if (filtre === "kontrol" && farkOf(urun) === 0) return false;
      if (filtre === "uyumlu" && (!urun.acik || farkOf(urun) !== 0 || urun.imesizAdet > 0)) return false;
      if (filtre === "imesiz" && (!urun.acik || urun.imesizAdet <= 0)) return false;
      if (filtre === "fazla" && farkOf(urun) <= 0) return false;
      if (filtre === "eksik" && farkOf(urun) >= 0) return false;
      if (filtre === "devralinmamis" && urun.devralindi) return false;
      if (alan.marka && urun.marka !== alan.marka) return false;
      if (alan.hafiza && urun.hafiza !== alan.hafiza) return false;
      if (alan.grade && urun.grade !== alan.grade) return false;
      if (alan.garanti && urun.garanti !== alan.garanti) return false;
      if (alan.renk && urun.renk !== alan.renk) return false;
      if (enAz !== null && Number.isFinite(enAz) && (urun.fiyat ?? 0) < enAz) return false;
      if (enCok !== null && Number.isFinite(enCok) && (urun.fiyat ?? 0) > enCok) return false;
      if (!q) return true;

      return (
        urun.baslik.toLocaleLowerCase("tr-TR").includes(q) ||
        urun.urunId.includes(q) ||
        urun.stokKodu.toLocaleLowerCase("tr-TR").includes(q) ||
        urun.imeiler.some((imei) => imei.includes(q))
      );
    });

    const ada = (a: Urun, b: Urun) => a.baslik.localeCompare(b.baslik, "tr", { numeric: true });

    list.sort((a, b) => {
      switch (siralama) {
        case "adet_az":
          return a.n11Adet - b.n11Adet || ada(a, b);
        case "ad_az":
          return ada(a, b);
        case "ad_za":
          return ada(b, a);
        case "fiyat_yuksek":
          return (b.fiyat ?? 0) - (a.fiyat ?? 0) || ada(a, b);
        case "fiyat_dusuk":
          return (a.fiyat ?? 0) - (b.fiyat ?? 0) || ada(a, b);
        case "fark":
          return Math.abs(farkOf(b)) - Math.abs(farkOf(a)) || b.n11Adet - a.n11Adet || ada(a, b);
        case "guncel":
          return String(b.sonSenkron ?? "").localeCompare(String(a.sonSenkron ?? "")) || ada(a, b);
        default:
          return b.n11Adet - a.n11Adet || ada(a, b);
      }
    });

    return list;
  }, [urunler, tab, arama, filtre, siralama, alan]);

  useEffect(() => {
    setSayfa(1);
  }, [tab, arama, filtre, siralama, alan]);

  const sayfaSayisi = Math.max(1, Math.ceil(gorunen.length / SAYFA_BOYUT));
  const sayfaListe = gorunen.slice((sayfa - 1) * SAYFA_BOYUT, sayfa * SAYFA_BOYUT);

  // ---------------------------------------------------------------- İLAN AÇ / TOPLU FİYAT (Ürünler içinden)
  if (gorunum !== "liste") {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={() => {
            setGorunum("liste");
            setIlanBaslangic(null);
            void yukle();
          }}
          className="text-[13px] font-bold text-slate-500 hover:text-slate-800"
        >
          ‹ Ürünlere dön
        </button>
        {gorunum === "ilan" ? (
          <N11IlanAc
            key={ilanBaslangic?.imei ?? "bos"}
            baslangicImei={ilanBaslangic?.imei}
            baslangicGrade={ilanBaslangic?.grade}
            ekImeiler={ilanBaslangic?.ek}
            onBitti={ilanBaslangic ? () => setGorunum("toplu") : undefined}
          />
        ) : gorunum === "toplu" ? (
          <N11TopluEkle
            baslangicMetin={topluMetin}
            onMetin={setTopluMetin}
            onIlanAc={(imei, ek, grade) => {
              setIlanBaslangic({ imei, ek, grade });
              setGorunum("ilan");
            }}
          />
        ) : (
          <N11Fiyatlar />
        )}
      </div>
    );
  }

  // ---------------------------------------------------------------- DETAY
  let detayPenceresi: React.ReactNode = null;

  if (secili) {
    const urun = detay?.urun ?? urunler.find((item) => item.urunId === secili) ?? null;
    const q = imeiArama.trim();
    const cihazlar = (detay?.cihazlar ?? []).filter((cihaz) => !q || cihaz.imei.includes(q));
    const hedef = urun?.hedef ?? 0;
    const fark = urun ? urun.n11Adet - hedef : 0;

    const kapat = () => {
      setSecili(null);
      setDetay(null);
    };

    detayPenceresi = (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 sm:p-6" onMouseDown={(event) => event.target === event.currentTarget && kapat()}>
        <div className="min-w-0 w-full max-w-6xl max-h-[92vh] overflow-auto rounded-2xl bg-slate-50 p-4 shadow-2xl sm:p-5">
        {/* Pencere metni ekran uzaklastirilinca okunmaz hale gelmesin diye %30 buyuk */}
        <div className="space-y-4" style={{ zoom: 1.3 }}>
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <button type="button" onClick={kapat} className="mb-3 rounded-lg border border-slate-200 px-3 py-1.5 text-[13px] font-bold text-slate-600 hover:bg-slate-50">
            ✕ Kapat
          </button>

          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="text-[20px] font-black text-slate-900">{urun?.baslik || "N11 ürünü"}</div>
              {urun && <div className="mt-1 text-[13px] font-semibold text-slate-500">{[urun.renk, urun.grade, urun.garanti, tl(urun.fiyat)].filter(Boolean).join(" · ")}</div>}
            </div>
            {urun && detay && (
              <div>
                {urun.acik ? (
                  fark === 0 && urun.imesizAdet > 0 ? (
                    <Etiket className="bg-sky-50 text-sky-700">{urun.imesizAdet} IMEI&apos;siz adet var</Etiket>
                  ) : fark === 0 ? (
                    <Etiket className="bg-emerald-50 text-emerald-700">✓ Uyumlu</Etiket>
                  ) : fark > 0 ? (
                    <Etiket className="bg-rose-50 text-rose-700">N11&apos;de {fark} fazla</Etiket>
                  ) : (
                    <Etiket className="bg-amber-50 text-amber-700">{-fark} IMEI N11&apos;de yok</Etiket>
                  )
                ) : (
                  <Etiket className="bg-slate-100 text-slate-500">Satışta değil</Etiket>
                )}
              </div>
            )}
          </div>

          {detay && urun && (
            <div className="mt-4 grid grid-cols-3 gap-3">
              <Sayi etiket="N11'de" deger={sayi(urun.n11Adet)} />
              <Sayi etiket="Olması gereken" deger={sayi(hedef)} renk="#059669" />
              <Sayi etiket="Fark" deger={`${fark > 0 ? "+" : ""}${fark}`} renk={fark === 0 ? "#059669" : "#e11d48"} />
            </div>
          )}
        </div>

        {detayHata && <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[13px] font-bold text-rose-700">{detayHata}</div>}
        {mesaj && <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] font-bold text-amber-800">{mesaj}</div>}
        {detayYukleniyor && <div className="py-10 text-center text-[14px] font-bold text-slate-400">Cihazlar okunuyor...</div>}

        {detay && urun && (
          <>
            {urun.acik && (
              <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="text-[14px] font-black text-slate-900">Fiyat</div>
                    <div className="text-[12px] font-semibold text-slate-500">
                      N11&apos;de ürün başına tek fiyat vardır; fiyat bu ürünün tüm cihazları için geçerlidir. Şu an: satış {tl(urun.fiyat)} · liste {tl(urun.listeFiyat)}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-end gap-2">
                    <label className="text-[12px] font-bold text-slate-600">
                      Yeni satış (₺)
                      <input
                        value={fiyatGirdi && fiyatGirdi.urunId === urun.urunId ? fiyatGirdi.satis : urun.fiyat !== null ? String(urun.fiyat) : ""}
                        onChange={(event) => {
                          setFiyatGirdi({ urunId: urun.urunId, satis: event.target.value.replace(/[^0-9,.]/g, ""), liste: fiyatGirdi && fiyatGirdi.urunId === urun.urunId ? fiyatGirdi.liste : "" });
                          setFiyatPlani(null);
                        }}
                        className="mt-1 block h-9 w-32 rounded-lg border border-slate-200 px-2 text-[13px] font-semibold"
                      />
                    </label>
                    <label className="text-[12px] font-bold text-slate-600">
                      Liste (₺, ops.)
                      <input
                        value={fiyatGirdi && fiyatGirdi.urunId === urun.urunId ? fiyatGirdi.liste : ""}
                        onChange={(event) => {
                          setFiyatGirdi({ urunId: urun.urunId, satis: fiyatGirdi && fiyatGirdi.urunId === urun.urunId ? fiyatGirdi.satis : urun.fiyat !== null ? String(urun.fiyat) : "", liste: event.target.value.replace(/[^0-9,.]/g, "") });
                          setFiyatPlani(null);
                        }}
                        className="mt-1 block h-9 w-32 rounded-lg border border-slate-200 px-2 text-[13px] font-semibold"
                      />
                    </label>
                    <button type="button" disabled={islemde || !fiyatGirdi || fiyatGirdi.urunId !== urun.urunId} onClick={() => void fiyatIstegi("plan", urun)} className="h-9 rounded-lg bg-slate-900 px-3 text-[12px] font-black text-white disabled:opacity-40">
                      Önizle
                    </button>
                    {fiyatPlani?.gecerli && (
                      <button type="button" disabled={islemde || !fiyatYazmaAcik} onClick={() => void fiyatGonder(urun)} className="h-9 rounded-lg bg-emerald-600 px-3 text-[12px] font-black text-white disabled:opacity-40">
                        N11&apos;e gönder
                      </button>
                    )}
                  </div>
                </div>
                {fiyatPlani && (
                  <div className={`mt-3 rounded-lg p-2.5 text-[13px] font-bold ${fiyatPlani.gecerli ? (fiyatPlani.uyari ? "bg-amber-50 text-amber-800" : "bg-emerald-50 text-emerald-700") : "bg-rose-50 text-rose-700"}`}>
                    {fiyatPlani.gecerli
                      ? `Yeni satış ${tl(fiyatPlani.yeniSatis)} · liste ${tl(fiyatPlani.yeniListe)}${fiyatPlani.yuzde !== null ? ` · değişim %${fiyatPlani.yuzde}` : ""}${fiyatPlani.uyari ? ` · ${fiyatPlani.uyari}` : ""}${fiyatYazmaAcik ? "" : " · N11'e gönderme şu an kapalı"}`
                      : fiyatPlani.sebep}
                  </div>
                )}
              </div>
            )}

            {detay.plan && urun.devralindi && detay.plan.fark !== 0 && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 p-4">
                <div>
                  <div className="text-[14px] font-black text-rose-900">
                    N11&apos;de {sayi(detay.plan.n11Adet)} adet var, olması gereken {sayi(detay.plan.hedef)}
                  </div>
                  <div className="text-[12px] font-semibold text-rose-800">
                    {detay.plan.yazilabilir
                      ? "Onaylarsan N11'e olması gereken adet gönderilir. İşlem N11'de birkaç dakika içinde uygulanır."
                      : detay.plan.sebep}
                    {!detay.plan.yazmaAcik && " N11'e yazma şu an kapalı."}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={islemde || !detay.plan.yazilabilir || !detay.plan.yazmaAcik}
                  onClick={() => detay.plan && void adetYaz(detay.plan)}
                  className="rounded-lg bg-rose-600 px-4 py-2 text-[13px] font-black text-white hover:bg-rose-700 disabled:opacity-40"
                >
                  N11 adedini {sayi(detay.plan.hedef)} yap
                </button>
              </div>
            )}

            {urun.devralindi && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                <div>
                  <div className="text-[14px] font-black text-slate-900">IMEI&apos;siz adet</div>
                  <div className="text-[12px] font-semibold text-slate-500">
                    N11&apos;de IMEI&apos;si bilinmeyen adetler. Olması gereken = açık IMEI&apos;ler ({sayi(urun.aktifStokta)}) + IMEI&apos;siz adet ({sayi(urun.imesizAdet)}) = {sayi(urun.hedef)}{(urun.yolda ?? 0) > 0 ? ` (${sayi(urun.yolda ?? 0)} cihaz ara depoda / transferde, hedefe dahil)` : ""}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button type="button" disabled={islemde || urun.imesizAdet <= 0} onClick={() => void imesizDegistir(urun.urunId, urun.imesizAdet - 1)} className="h-9 w-9 rounded-lg border border-slate-200 text-[18px] font-black text-slate-700 hover:bg-slate-50 disabled:opacity-40">
                    −
                  </button>
                  <span className="w-10 text-center text-[20px] font-black text-slate-900">{sayi(urun.imesizAdet)}</span>
                  <button type="button" disabled={islemde} onClick={() => void imesizDegistir(urun.urunId, urun.imesizAdet + 1)} className="h-9 w-9 rounded-lg border border-slate-200 text-[18px] font-black text-slate-700 hover:bg-slate-50 disabled:opacity-40">
                    +
                  </button>
                  <button type="button" disabled={islemde || urun.imesizAdet <= 0} onClick={() => void baglaPaneliAc(urun)} className="ml-2 h-9 rounded-lg bg-slate-900 px-3 text-[13px] font-black text-white hover:bg-slate-700 disabled:opacity-40">
                    {baglaAcik ? "Kapat" : "IMEI bağla"}
                  </button>
                </div>
              </div>
            )}

            {urun.devralindi && baglaAcik && (
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <div className="mb-1 text-[15px] font-black text-slate-900">IMEI&apos;siz adetleri IMEI&apos;ye bağla</div>
                <div className="mb-3 text-[12px] font-semibold text-slate-500">
                  Stokta olan ve başka N11 ürününe bağlı olmayan TÜM cihazlar; model/hafızası uyanlar en üstte, uymayanlar kırmızı görünür (aramak için kutuyu kullan). En fazla {sayi(urun.imesizAdet)} IMEI seçilebilir. Renk ve grade&apos;i kontrol et; uyuşmayanlar sarı görünür (ÇOK İYİ = B Kalite, MÜKEMMEL = A Kalite, İYİ = C Kalite). Rengi ya da gradesi boş olan cihazlar otomatik seçilmez. Bu işlem N11&apos;e hiçbir şey göndermez, &quot;olması gereken&quot; adedi değiştirmez.
                </div>

                {!baglaYukleniyor && baglaTani && (
                  <div className="mb-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-[12px] font-semibold text-slate-600">
                    <div className="mb-1 font-black text-slate-800">Bu modelde ({sayi(baglaTani.modelUyan)} cihaz) dağılım</div>
                    <div>Listede görünen (stokta, bağlı değil): <b>{sayi(baglaTani.serbest)}</b></div>
                    <div>Zaten bu ürüne bağlı: <b>{sayi(baglaTani.buUrune)}</b></div>
                    <div>Başka N11 ürünlerine bağlı: <b>{sayi(baglaTani.baskaUrune)}</b></div>
                    {baglaTani.baskaUrunler.map((item) => (
                      <div key={item.urunId} className="pl-4 text-slate-500">
                        · {item.baslik} — {sayi(item.adet)} cihaz
                      </div>
                    ))}
                    <div>Talepte (bayi talebi, bağlanamaz): <b>{sayi(baglaTani.talepte)}</b></div>
                    <div>Diğer durumlar (kayıp / transfer vb.): <b>{sayi(baglaTani.diger)}</b></div>
                  </div>
                )}

                {baglaYukleniyor ? (
                  <div className="text-[13px] font-semibold text-slate-500">Cihazlar okunuyor…</div>
                ) : baglaListe.length === 0 ? (
                  <div className="text-[13px] font-semibold text-slate-500">Bu ürüne uyan, bağlanabilir stoklu cihaz bulunamadı.</div>
                ) : (
                  <>
                    <div className="mb-2 flex flex-wrap gap-2">
                      <select value={baglaGrade} onChange={(event) => setBaglaGrade(event.target.value as "" | "A" | "B" | "C")} className="h-9 rounded-lg border border-slate-200 px-3 text-[13px] font-semibold">
                        <option value="">Grade: hepsi</option>
                        <option value="A">A (A Kalite + Mükemmel)</option>
                        <option value="B">B (B Kalite + Çok İyi)</option>
                        <option value="C">C (C Kalite + İyi)</option>
                      </select>
                      <input
                        value={baglaAra}
                        onChange={(event) => setBaglaAra(event.target.value)}
                        placeholder="Ara: IMEI, model, renk, grade, mağaza"
                        className="h-9 min-w-[220px] flex-1 rounded-lg border border-slate-200 px-3 text-[13px] font-semibold outline-none focus:border-slate-400"
                      />
                    </div>
                    <div className="max-h-80 overflow-auto rounded-xl border border-slate-100">
                      <table className="w-full text-left text-[13px]">
                        <thead className="sticky top-0 bg-slate-50 text-[11px] font-bold uppercase text-slate-500">
                          <tr>
                            <th className="px-3 py-2"></th>
                            <th className="px-3 py-2">IMEI</th>
                            <th className="px-3 py-2">Model / Hafıza</th>
                            <th className="px-3 py-2">Renk</th>
                            <th className="px-3 py-2">Grade</th>
                            <th className="px-3 py-2">Pil</th>
                            <th className="px-3 py-2">Garanti</th>
                            <th className="px-3 py-2">Mağaza</th>
                          </tr>
                        </thead>
                        <tbody>
                          {baglaListe.filter((cihaz) => {
                            const aranan = sade(baglaAra);

                            if (baglaGrade && gradeKodu(cihaz.grade) !== baglaGrade && !baglaSecili.includes(cihaz.imei)) return false;

                            return !aranan || baglaSecili.includes(cihaz.imei) || sade(`${cihaz.imei} ${cihaz.model} ${cihaz.hafiza} ${cihaz.renk} ${cihaz.grade} ${cihaz.depo}`).includes(aranan);
                          }).slice(0, 600).map((cihaz) => {
                            const isaretli = baglaSecili.includes(cihaz.imei);
                            const renkUyar = renkBenzer(cihaz.renk, urun.renk);
                            const gradeUyar = gradeBenzer(cihaz.grade, urun.grade);

                            return (
                              <tr key={cihaz.imei} className="border-t border-slate-100">
                                <td className="px-3 py-2">
                                  <input
                                    type="checkbox"
                                    checked={isaretli}
                                    disabled={!isaretli && baglaSecili.length >= urun.imesizAdet}
                                    onChange={() => setBaglaSecili((onceki) => (onceki.includes(cihaz.imei) ? onceki.filter((imei) => imei !== cihaz.imei) : [...onceki, cihaz.imei]))}
                                  />
                                </td>
                                <td className="px-3 py-2 font-black text-slate-900">{cihaz.imei}</td>
                                <td className={`px-3 py-2 font-semibold ${cihaz.oneri ? "text-slate-700" : "bg-rose-50 text-rose-700"}`}>{[cihaz.model, cihaz.hafiza].filter(Boolean).join(" ")}</td>
                                <td className={`px-3 py-2 font-semibold ${renkUyar ? "text-slate-700" : "bg-amber-50 text-amber-700"}`}>{cihaz.renk || "-"}</td>
                                <td className={`px-3 py-2 font-semibold ${gradeUyar ? "text-slate-700" : "bg-amber-50 text-amber-700"}`}>{cihaz.grade || "-"}</td>
                                <td className="px-3 py-2 font-semibold text-slate-700">{cihaz.pil || "-"}</td>
                                <td className="px-3 py-2 font-semibold text-slate-700">{cihaz.garanti || "-"}</td>
                                <td className="px-3 py-2 font-semibold text-slate-700">{cihaz.depo || "-"}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                    <div className="mt-3 flex items-center justify-between gap-3">
                      <div className="text-[12px] font-semibold text-slate-500">
                        Seçili {sayi(baglaSecili.length)} / {sayi(urun.imesizAdet)}
                      </div>
                      <button type="button" disabled={islemde || baglaSecili.length === 0} onClick={() => void baglaOnayla(urun)} className="h-9 rounded-lg bg-emerald-600 px-4 text-[13px] font-black text-white hover:bg-emerald-700 disabled:opacity-40">
                        Seçilenleri bağla
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}

            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                <div className="text-[15px] font-black text-slate-900">Cihazlar ({sayi(detay.cihazlar.length)}) <span className="ml-1 text-[12px] font-bold text-slate-400">{sayi(detay.cihazlar.filter((c) => c.acik).length)} açık · {sayi(detay.cihazlar.filter((c) => !c.acik).length)} kapalı</span></div>
                <input
                  value={imeiArama}
                  onChange={(event) => setImeiArama(event.target.value.replace(/\D/g, "").slice(0, 15))}
                  placeholder="IMEI ara"
                  className="h-10 w-60 rounded-lg border border-slate-200 px-3 text-[13px] font-semibold outline-none focus:border-slate-400"
                />
              </div>

              {detay.cihazlar.length === 0 ? (
                <div className="rounded-xl bg-amber-50 p-4 text-[13px] font-semibold text-amber-800">
                  Bu ürüne bağlı IMEI bilinmiyor. N11&apos;deki {sayi(urun.n11Adet)} adet IMEI&apos;siz görünüyor.
                </div>
              ) : (
                <div className="max-h-[420px] overflow-y-auto rounded-xl border border-slate-100">
                  <div className="sticky top-0 z-10 grid grid-cols-[minmax(150px,1.1fr)_minmax(120px,1fr)_auto_44px] items-center gap-3 bg-slate-50 px-3 py-2 text-[11px] font-black uppercase tracking-wider text-slate-400">
                    <div>IMEI</div>
                    <div>Cihaz</div>
                    <div>Durum</div>
                    <div className="text-right">N11&apos;de</div>
                  </div>
                  {cihazlar.map((cihaz) => (
                    <div key={cihaz.imei} className="grid grid-cols-[minmax(150px,1.1fr)_minmax(120px,1fr)_auto_44px] items-center gap-3 border-t border-slate-100 px-3 py-2 hover:bg-slate-50">
                      <button type="button" onClick={() => kopyala(cihaz.imei)} title="Kopyala" className="text-left font-mono text-[13px] font-bold text-slate-900 hover:text-violet-700">
                        {cihaz.imei}
                      </button>
                      <div className="truncate text-[12px] font-semibold text-slate-500">{[cihaz.grade, cihaz.pil, cihaz.depo].filter(Boolean).join(" · ") || "-"}</div>
                      <Etiket className={DURUM_STIL[cihaz.durum] ?? DURUM_STIL.DIGER}>{cihaz.durumAciklama}</Etiket>
                      <div className="flex justify-end">
                        <button
                          type="button"
                          disabled={islemde || !urun.devralindi}
                          onClick={() => void anahtarDegistir(urun.urunId, cihaz.imei, !cihaz.acik)}
                          title={urun.devralindi ? (cihaz.acik ? "N11'de açık: kapatmak için tıkla" : "N11'de kapalı: açmak için tıkla") : "Önce ürünler listesinde 'Mevcut IMEI'leri devral' yap"}
                          className={`inline-flex h-5 w-9 items-center rounded-full px-0.5 transition ${cihaz.acik ? "justify-end bg-emerald-500" : "justify-start bg-slate-300"} ${urun.devralindi ? "cursor-pointer" : "cursor-not-allowed opacity-50"}`}
                        >
                          <span className="h-4 w-4 rounded-full bg-white" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
              <div className="mt-3 text-[12px] font-semibold text-slate-400">
                Anahtar yalnız panelde &quot;olması gereken&quot; adedi değiştirir. N11&apos;e yazma bir sonraki adımda eklenecek, şimdilik N11&apos;deki adet değişmez.
              </div>
            </div>

            <details className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <summary className="cursor-pointer text-[14px] font-black text-slate-700">Teknik detay</summary>
              <div className="mt-3 space-y-3 text-[13px] font-semibold text-slate-600">
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => kopyala(urun.urunId)} className="rounded-lg border border-slate-200 px-3 py-1.5 hover:bg-slate-50">
                    N11 ürün no: <span className="font-mono">{urun.urunId}</span>
                  </button>
                  <button type="button" onClick={() => kopyala(urun.stokKodu)} className="rounded-lg border border-slate-200 px-3 py-1.5 hover:bg-slate-50">
                    Stok kodu: <span className="font-mono">{urun.stokKodu || "-"}</span>
                  </button>
                  <span className="rounded-lg border border-slate-200 px-3 py-1.5">Son yenileme: {tarihSaat(urun.sonSenkron)}</span>
                </div>
                {detay.kayitlar.length > 1 && (
                  <div>
                    <div className="mb-1 text-[12px] font-bold text-slate-500">Stok kodu geçmişi</div>
                    <div className="flex flex-wrap gap-2">
                      {detay.kayitlar.map((kayit, index) => (
                        <Etiket key={`${kayit.stokKodu}-${index}`} className={index === 0 ? "bg-violet-50 text-violet-700" : ""}>
                          <span className="font-mono">{kayit.stokKodu}</span>&nbsp;· adet {kayit.adet}
                          {index === 0 ? " (güncel)" : ""}
                        </Etiket>
                      ))}
                    </div>
                  </div>
                )}
                {detay.islemler && detay.islemler.length > 0 && (
                  <div>
                    <div className="mb-1 text-[12px] font-bold text-slate-500">N11&apos;e gönderilen adetler</div>
                    <div className="space-y-0.5 text-[12px] font-medium">
                      {detay.islemler.map((islem) => (
                        <div key={islem.id}>
                          {tarihSaat(islem.tarih)} · {islem.onceki} → {islem.hedef} · <b>{islem.durum}</b>
                          {islem.taskId ? ` · görev ${islem.taskId}` : ""}
                          {islem.mesaj ? ` · ${islem.mesaj}` : ""}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                <div>
                  <div className="mb-1 text-[12px] font-bold text-slate-500">IMEI&apos;ler nereden biliniyor</div>
                  <div className="space-y-0.5 text-[12px] font-medium">
                    {detay.cihazlar.map((cihaz) => (
                      <div key={cihaz.imei}>
                        <span className="font-mono">{cihaz.imei}</span> · {cihaz.kaynaklar.map((kaynak) => KAYNAK_ETIKET[kaynak]).join(", ")}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </details>
          </>
        )}
        </div>
        </div>
      </div>
    );
  }

  // ---------------------------------------------------------------- LİSTE
  return (
    <>
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-[20px] font-black text-slate-900">N11 Ürünleri</div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setGorunum("ilan")} className="rounded-lg bg-violet-600 px-4 py-2 text-[13px] font-black text-white hover:bg-violet-700">
            + İlan / cihaz ekle
          </button>
          <button type="button" onClick={() => setGorunum("toplu")} className="rounded-lg border border-violet-200 px-4 py-2 text-[13px] font-bold text-violet-700 hover:bg-violet-50">
            Toplu cihaz ekle
          </button>
          <button type="button" onClick={() => setGorunum("fiyatlar")} className="rounded-lg border border-slate-200 px-4 py-2 text-[13px] font-bold text-slate-700 hover:bg-slate-50">
            Toplu fiyat (Excel)
          </button>
          <button type="button" onClick={() => csvIndir(gorunen)} disabled={gorunen.length === 0} className="rounded-lg border border-slate-200 px-4 py-2 text-[13px] font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
            Excel indir
          </button>
          <button type="button" onClick={() => void yukle()} disabled={loading} className="rounded-lg border border-slate-200 px-4 py-2 text-[13px] font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
            {loading ? "Okunuyor..." : "Yenile"}
          </button>
        </div>
      </div>

      {error && <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[13px] font-bold text-rose-700">{error}</div>}
      {mesaj && <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] font-bold text-amber-800">{mesaj}</div>}

      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          {(
            [
              ["acik", `Satışta ${ozet ? sayi(ozet.acik) : ""}`],
              ["kapali", `Kapalı ${ozet ? sayi(ozet.kapali) : ""}`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`rounded-full px-4 py-1.5 text-[13px] font-bold ${tab === id ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}
            >
              {label}
            </button>
          ))}
          <input
            value={arama}
            onChange={(event) => setArama(event.target.value)}
            placeholder="Ürün, IMEI veya SKU ara"
            className="ml-2 h-10 min-w-[220px] flex-1 rounded-lg border border-slate-200 px-3 text-[13px] font-semibold outline-none focus:border-slate-400"
          />
          <select value={filtre} onChange={(event) => setFiltre(event.target.value as typeof filtre)} className="h-10 rounded-lg border border-slate-200 px-3 text-[13px] font-semibold">
            <option value="hepsi">Durum: hepsi</option>
            <option value="kontrol">Kontrol gerekenler{ozet ? ` (${sayi(ozet.farkliUrun)})` : ""}</option>
            <option value="uyumlu">Uyumlu (hepsi IMEI&apos;li)</option>
            <option value="imesiz">IMEI&apos;siz adedi olanlar</option>
            <option value="fazla">N11&apos;de fazla</option>
            <option value="eksik">IMEI N11&apos;de eksik</option>
            <option value="devralinmamis">Devralınmamış</option>
          </select>
          <select value={siralama} onChange={(event) => setSiralama(event.target.value as typeof siralama)} className="h-10 rounded-lg border border-slate-200 px-3 text-[13px] font-semibold">
            <option value="adet_cok">Sırala: adet (çoktan aza)</option>
            <option value="adet_az">Sırala: adet (azdan çoğa)</option>
            <option value="ad_az">Sırala: ürün adı A → Z</option>
            <option value="ad_za">Sırala: ürün adı Z → A</option>
            <option value="fiyat_yuksek">Sırala: fiyat (yüksekten düşüğe)</option>
            <option value="fiyat_dusuk">Sırala: fiyat (düşükten yükseğe)</option>
            <option value="fark">Sırala: fark (büyükten küçüğe)</option>
            <option value="guncel">Sırala: son yenileme</option>
          </select>
          <button type="button" onClick={() => setFiltrePaneli((acik) => !acik)} className={`h-10 rounded-lg border px-4 text-[13px] font-bold ${filtrePaneli || aktifFiltreSayisi > 0 ? "border-violet-300 bg-violet-50 text-violet-700" : "border-slate-200 text-slate-700 hover:bg-slate-50"}`}>
            Filtrele{aktifFiltreSayisi > 0 ? ` (${aktifFiltreSayisi})` : ""}
          </button>
        </div>

        {filtrePaneli && (
          <div className="mb-3 grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-3 lg:grid-cols-4">
            {(
              [
                ["marka", "Marka", secenekler.marka],
                ["hafiza", "Hafıza", secenekler.hafiza],
                ["grade", "Grade", secenekler.grade],
                ["garanti", "Garanti", secenekler.garanti],
                ["renk", "Renk", secenekler.renk],
              ] as const
            ).map(([anahtar, etiket, liste]) => (
              <label key={anahtar} className="text-[12px] font-bold text-slate-600">
                {etiket}
                <select value={alan[anahtar]} onChange={(event) => setAlan((onceki) => ({ ...onceki, [anahtar]: event.target.value }))} className="mt-1 block h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-[13px] font-semibold">
                  <option value="">Hepsi</option>
                  {liste.map((deger) => (
                    <option key={deger} value={deger}>
                      {deger}
                    </option>
                  ))}
                </select>
              </label>
            ))}
            <label className="text-[12px] font-bold text-slate-600">
              Fiyat (₺) en az
              <input value={alan.fiyatMin} onChange={(event) => setAlan((onceki) => ({ ...onceki, fiyatMin: event.target.value.replace(/[^\d,.]/g, "") }))} className="mt-1 block h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-[13px] font-semibold" />
            </label>
            <label className="text-[12px] font-bold text-slate-600">
              Fiyat (₺) en çok
              <input value={alan.fiyatMax} onChange={(event) => setAlan((onceki) => ({ ...onceki, fiyatMax: event.target.value.replace(/[^\d,.]/g, "") }))} className="mt-1 block h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-[13px] font-semibold" />
            </label>
            <div className="flex items-end">
              <button type="button" onClick={() => setAlan({ marka: "", hafiza: "", grade: "", garanti: "", renk: "", fiyatMin: "", fiyatMax: "" })} disabled={aktifFiltreSayisi === 0} className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-[12px] font-bold text-slate-600 disabled:opacity-40">
                Filtreleri temizle
              </button>
            </div>
          </div>
        )}

        {loading && urunler.length === 0 ? (
          <div className="py-10 text-center text-[14px] font-bold text-slate-400">N11 ürünleri okunuyor...</div>
        ) : sayfaListe.length === 0 ? (
          <div className="py-10 text-center text-[14px] font-bold text-slate-400">Bu filtreyle ürün yok.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-[13px]">
              <thead>
                <tr className="text-left text-[12px] font-semibold text-slate-400">
                  <th className="py-2 pr-3">Ürün</th>
                  <th className="px-3 py-2 text-right">Adet</th>
                  <th className="px-3 py-2">Durum</th>
                  <th className="py-2 pl-3"></th>
                </tr>
              </thead>
              <tbody>
                {sayfaListe.map((urun) => (
                  <tr key={urun.urunId} className="border-t border-slate-100">
                    <td className="py-3 pr-3">
                      <div className="text-[14px] font-black text-slate-900">{urun.baslik}</div>
                      <div className="mt-0.5 text-[12px] font-semibold text-slate-500">{[urun.renk, urun.grade, urun.garanti, tl(urun.fiyat)].filter(Boolean).join(" · ")}</div>
                    </td>
                    <td className="px-3 py-3 text-right">
                      <div className="text-[20px] font-black leading-tight text-slate-900">{sayi(urun.n11Adet)}</div>
                      {urun.acik && farkOf(urun) !== 0 && <div className="text-[12px] font-semibold text-slate-400">olmalı {sayi(beklenen(urun))}</div>}
                      {urun.acik && urun.imesizAdet > 0 && (
                        <div className="text-[12px] font-semibold text-slate-400">
                          {sayi(urun.aktifStokta)} IMEI&apos;li + {sayi(urun.imesizAdet)} IMEI&apos;siz
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-3">
                      <DurumEtiketi urun={urun} />
                    </td>
                    <td className="py-3 pl-3 text-right">
                      <button type="button" onClick={() => void detayAc(urun.urunId)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-[13px] font-bold text-slate-700 hover:bg-slate-50">
                        Cihazlar ›
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[12px] font-semibold text-slate-500">
          <div>{sayi(gorunen.length)} ürün</div>
          <div className="flex items-center gap-2">
            <button type="button" disabled={sayfa <= 1} onClick={() => setSayfa((value) => Math.max(1, value - 1))} className="rounded-lg border border-slate-200 px-3 py-1.5 disabled:opacity-40">
              ‹
            </button>
            <span>
              {sayfa} / {sayfaSayisi}
            </span>
            <button type="button" disabled={sayfa >= sayfaSayisi} onClick={() => setSayfa((value) => Math.min(sayfaSayisi, value + 1))} className="rounded-lg border border-slate-200 px-3 py-1.5 disabled:opacity-40">
              ›
            </button>
          </div>
        </div>
      </div>
    </div>
    {detayPenceresi}
    </>
  );
}

// Üst sekmeler: Siparişler | İadeler | Ürünler (ilan/cihaz ekleme ve fiyat değiştirme Ürünler içinde) | Sorular | Raporlar
export default function N11Yeni() {
  const [bolum, setBolum] = useState<"siparisler" | "iadeler" | "urunler" | "sorular" | "raporlar">("siparisler");

  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        {(
          [
            ["siparisler", "Siparişler"],
            ["iadeler", "İadeler"],
            ["urunler", "Ürünler"],
            ["sorular", "Sorular"],
            ["raporlar", "Raporlar"],
          ] as const
        ).map(([id, etiket]) => (
          <button
            key={id}
            type="button"
            onClick={() => setBolum(id)}
            className={`rounded-xl px-5 py-2 text-[14px] font-black ${bolum === id ? "bg-violet-600 text-white" : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"}`}
          >
            {etiket}
          </button>
        ))}
      </div>

      {bolum === "siparisler" ? <N11Siparisler /> : bolum === "iadeler" ? <N11Iadeler /> : bolum === "urunler" ? <UrunlerEkrani /> : bolum === "sorular" ? <N11Sorular /> : <N11Raporlar />}
    </div>
  );
}
