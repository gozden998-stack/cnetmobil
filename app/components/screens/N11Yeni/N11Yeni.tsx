"use client";

// CNETMOBIL - "N11 (Yeni)" 1. PARÇA (yönetici, SALT OKUNUR)
// N11 ürünleri + her ürünün bağlı IMEI'leri. N11'e ve veritabanına hiçbir şey yazılmaz;
// IMEI anahtarları ve yazma özellikleri sonraki parçalarda açılacak.

import React, { useCallback, useEffect, useMemo, useState } from "react";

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
  imeiler: string[];
};

type Ozet = { urun: number; acik: number; kapali: number; n11Adet: number; stokta: number; farkliUrun: number };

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
  kaynaklar: ("GUNCEL_KOD" | "ESKI_KOD" | "HAVUZ_LISTESI")[];
};

type Detay = { urun: Urun; cihazlar: Cihaz[]; kayitlar: { stokKodu: string; adet: number; sonSenkron: string | null }[] };

const SAYFA_BOYUT = 50;

const sayi = (value: number) => value.toLocaleString("tr-TR");
const tl = (value: number | null) => (value === null ? "-" : `₺${Math.round(value).toLocaleString("tr-TR")}`);
const tarihSaat = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("tr-TR", { timeZone: "Europe/Istanbul", dateStyle: "short", timeStyle: "short" }) : "-";

const DURUM_STIL: Record<string, string> = {
  STOKTA: "border-emerald-200 bg-emerald-50 text-emerald-700",
  TALEPTE: "border-blue-200 bg-blue-50 text-blue-700",
  TRANSFER: "border-violet-200 bg-violet-50 text-violet-700",
  SATILDI: "border-slate-300 bg-slate-100 text-slate-600",
  KAYIP: "border-rose-200 bg-rose-50 text-rose-700",
  KAYITSIZ: "border-amber-200 bg-amber-50 text-amber-700",
  DIGER: "border-amber-200 bg-amber-50 text-amber-700",
};

const KAYNAK_ETIKET: Record<string, string> = { GUNCEL_KOD: "Güncel stok kodu", ESKI_KOD: "Eski stok kodu", HAVUZ_LISTESI: "Havuz listesi" };

function Chip({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-bold ${className || "border-slate-200 bg-slate-50 text-slate-600"}`}>{children}</span>;
}

function kopyala(value: string) {
  try {
    void navigator.clipboard?.writeText(value);
  } catch {
    // panoya yazılamazsa sessiz geç
  }
}

function Kart({ etiket, deger, alt, renk }: { etiket: string; deger: string; alt?: string; renk?: string }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="text-[11px] font-black uppercase tracking-widest text-slate-400">{etiket}</div>
      <div className="mt-1 text-[28px] font-black leading-none" style={{ color: renk ?? "#0f172a" }}>
        {deger}
      </div>
      {alt && <div className="mt-1.5 text-[12px] font-bold text-slate-500">{alt}</div>}
    </div>
  );
}

// Fark etiketi: N11 adedi ile stoktaki bağlı IMEI sayısı
function FarkEtiketi({ urun }: { urun: Urun }) {
  const beklenen = urun.stokta + urun.talepte;
  const fark = urun.n11Adet - beklenen;

  if (!urun.acik) return null;
  if (fark === 0) return <Chip className="border-emerald-200 bg-emerald-50 text-emerald-700">Uyumlu</Chip>;

  return (
    <Chip className={fark > 0 ? "border-rose-200 bg-rose-50 text-rose-700" : "border-amber-200 bg-amber-50 text-amber-700"}>
      {fark > 0 ? `N11'de ${fark} fazla` : `${-fark} IMEI N11'de yok`}
    </Chip>
  );
}

export default function N11Yeni() {
  const [urunler, setUrunler] = useState<Urun[]>([]);
  const [ozet, setOzet] = useState<Ozet | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const [tab, setTab] = useState<"acik" | "kapali">("acik");
  const [arama, setArama] = useState("");
  const [sadeceFarkli, setSadeceFarkli] = useState(false);
  const [siralama, setSiralama] = useState<"adet" | "fark" | "guncel" | "ad">("adet");
  const [sayfa, setSayfa] = useState(1);

  const [secili, setSecili] = useState<string | null>(null);
  const [detay, setDetay] = useState<Detay | null>(null);
  const [detayYukleniyor, setDetayYukleniyor] = useState(false);
  const [detayHata, setDetayHata] = useState("");
  const [imeiArama, setImeiArama] = useState("");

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

  const detayAc = useCallback(async (urunId: string) => {
    setSecili(urunId);
    setDetay(null);
    setDetayHata("");
    setImeiArama("");
    setDetayYukleniyor(true);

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

  const fark = (urun: Urun) => urun.n11Adet - (urun.stokta + urun.talepte);

  const gorunen = useMemo(() => {
    const q = arama.trim().toLocaleLowerCase("tr-TR");

    const list = urunler.filter((urun) => {
      if (tab === "acik" ? !urun.acik : urun.acik) return false;
      if (sadeceFarkli && fark(urun) === 0) return false;
      if (!q) return true;

      return (
        urun.baslik.toLocaleLowerCase("tr-TR").includes(q) ||
        urun.urunId.includes(q) ||
        urun.stokKodu.toLocaleLowerCase("tr-TR").includes(q) ||
        urun.imeiler.some((imei) => imei.includes(q))
      );
    });

    list.sort((a, b) => {
      if (siralama === "fark") return Math.abs(fark(b)) - Math.abs(fark(a)) || b.n11Adet - a.n11Adet;
      if (siralama === "guncel") return String(b.sonSenkron ?? "").localeCompare(String(a.sonSenkron ?? ""));
      if (siralama === "ad") return a.baslik.localeCompare(b.baslik, "tr");

      return b.n11Adet - a.n11Adet || a.baslik.localeCompare(b.baslik, "tr");
    });

    return list;
  }, [urunler, tab, arama, sadeceFarkli, siralama]);

  useEffect(() => {
    setSayfa(1);
  }, [tab, arama, sadeceFarkli, siralama]);

  const sayfaSayisi = Math.max(1, Math.ceil(gorunen.length / SAYFA_BOYUT));
  const sayfaListe = gorunen.slice((sayfa - 1) * SAYFA_BOYUT, sayfa * SAYFA_BOYUT);

  // ---------------------------------------------------------------- DETAY
  if (secili) {
    const urun = detay?.urun ?? urunler.find((item) => item.urunId === secili) ?? null;
    const q = imeiArama.trim();
    const cihazlar = (detay?.cihazlar ?? []).filter((cihaz) => !q || cihaz.imei.includes(q));
    const sayilan = (detay?.cihazlar ?? []).filter((cihaz) => cihaz.n11Sayilir).length;

    return (
      <div className="space-y-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <button
                type="button"
                onClick={() => {
                  setSecili(null);
                  setDetay(null);
                }}
                className="mt-0.5 rounded-lg border border-slate-200 px-3 py-1.5 text-[13px] font-black text-slate-700 hover:bg-slate-50"
              >
                ← Geri
              </button>
              <div>
                <div className="text-[11px] font-black uppercase tracking-widest text-slate-400">Cihaz Detay</div>
                <div className="text-[18px] font-black text-slate-900">{urun?.baslik || "N11 ürünü"}</div>
                {urun && (
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {urun.grade && <Chip>{urun.grade}</Chip>}
                    {urun.renk && <Chip>{urun.renk}</Chip>}
                    {urun.hafiza && <Chip>{urun.hafiza}</Chip>}
                    {urun.garanti && <Chip>{urun.garanti}</Chip>}
                  </div>
                )}
              </div>
            </div>
            {urun && (
              <div className="flex flex-wrap gap-2 text-[12px] font-bold text-slate-600">
                <button type="button" onClick={() => kopyala(urun.urunId)} title="Kopyala" className="rounded-lg border border-slate-200 px-3 py-1.5 hover:bg-slate-50">
                  N11 ürün no: <span className="font-mono">{urun.urunId}</span>
                </button>
                <button type="button" onClick={() => kopyala(urun.stokKodu)} title="Kopyala" className="rounded-lg border border-slate-200 px-3 py-1.5 hover:bg-slate-50">
                  Stok kodu: <span className="font-mono">{urun.stokKodu || "-"}</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {detayHata && <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[13px] font-bold text-rose-700">{detayHata}</div>}
        {detayYukleniyor && <div className="py-10 text-center text-[14px] font-bold text-slate-400">Cihazlar okunuyor...</div>}

        {detay && urun && (
          <>
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 text-[13px] font-semibold text-slate-600">
              N11&apos;de <b>ürün başına tek ilan ve tek fiyat</b> vardır; fiyat bu ürünün tüm cihazları için geçerlidir. N11&apos;deki adet, bu ürüne bağlı ve
              <b> stokta olan IMEI sayısı</b> kadar olmalıdır. Bu ekran şu an <b>sadece okur</b>; IMEI anahtarları ve N11&apos;e yazma sonraki adımda açılacak.
            </div>

            <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
              <Kart etiket="N11 adedi" deger={sayi(urun.n11Adet)} alt={urun.acik ? "satışta" : `satışta değil (${urun.satisDurumu || urun.syncDurumu || "-"})`} renk="#7c3aed" />
              <Kart etiket="N11'e sayılacak IMEI" deger={sayi(sayilan)} alt="stokta + talepte" renk="#10b981" />
              <Kart etiket="Fark" deger={`${urun.n11Adet - sayilan > 0 ? "+" : ""}${urun.n11Adet - sayilan}`} alt="N11 adedi − sayılacak IMEI" renk={urun.n11Adet === sayilan ? "#10b981" : "#e11d48"} />
              <Kart etiket="Fiyat" deger={tl(urun.fiyat)} alt={urun.listeFiyat ? `liste ${tl(urun.listeFiyat)}` : undefined} />
              <Kart etiket="Son yenileme" deger={urun.sonSenkron ? new Date(urun.sonSenkron).toLocaleTimeString("tr-TR", { timeZone: "Europe/Istanbul", hour: "2-digit", minute: "2-digit" }) : "-"} alt={tarihSaat(urun.sonSenkron)} />
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                <div className="text-[15px] font-black text-slate-900">Bağlı IMEI&apos;ler ({sayi(detay.cihazlar.length)})</div>
                <input
                  value={imeiArama}
                  onChange={(event) => setImeiArama(event.target.value.replace(/\D/g, "").slice(0, 15))}
                  placeholder="IMEI ara..."
                  className="h-10 w-64 rounded-lg border border-slate-200 px-3 text-[13px] font-semibold outline-none focus:border-violet-400"
                />
              </div>

              {detay.cihazlar.length === 0 ? (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-[13px] font-bold text-amber-800">
                  Bu ürüne bağlı hiç IMEI bilinmiyor ({sayi(urun.n11Adet)} adet IMEI'siz). Bu adetler ileride IMEI'lerle eşleştirilecek.
                </div>
              ) : (
                <div className="overflow-x-auto rounded-xl border border-slate-100">
                  <table className="w-full min-w-[820px] text-[13px]">
                    <thead className="bg-slate-50">
                      <tr className="text-left text-[11px] font-black uppercase tracking-wider text-slate-400">
                        <th className="px-3 py-2">IMEI</th>
                        <th className="px-3 py-2">Cihaz</th>
                        <th className="px-3 py-2">Depo</th>
                        <th className="px-3 py-2">Durum</th>
                        <th className="px-3 py-2">N11&apos;e sayılır</th>
                        <th className="px-3 py-2">Nereden biliniyor</th>
                      </tr>
                    </thead>
                    <tbody>
                      {cihazlar.map((cihaz) => (
                        <tr key={cihaz.imei} className="border-t border-slate-100">
                          <td className="px-3 py-2">
                            <button type="button" onClick={() => kopyala(cihaz.imei)} title="Kopyala" className="font-mono text-[12px] font-bold text-slate-800 hover:text-violet-700">
                              {cihaz.imei}
                            </button>
                          </td>
                          <td className="px-3 py-2 text-slate-600">
                            {[cihaz.grade, cihaz.renk, cihaz.hafiza, cihaz.pil].filter(Boolean).join(" · ") || "-"}
                          </td>
                          <td className="px-3 py-2 font-bold text-slate-600">{cihaz.depo || "-"}</td>
                          <td className="px-3 py-2">
                            <Chip className={DURUM_STIL[cihaz.durum] ?? DURUM_STIL.DIGER}>{cihaz.durumAciklama}</Chip>
                          </td>
                          <td className="px-3 py-2">
                            <span
                              title="Şimdilik sadece gösterim: anahtar sonraki adımda açılacak"
                              className={`inline-flex h-5 w-9 items-center rounded-full px-0.5 opacity-70 ${cihaz.n11Sayilir ? "justify-end bg-emerald-500" : "justify-start bg-slate-300"}`}
                            >
                              <span className="h-4 w-4 rounded-full bg-white shadow" />
                            </span>
                            <span className={`ml-2 text-[11px] font-black ${cihaz.n11Sayilir ? "text-emerald-600" : "text-slate-400"}`}>{cihaz.n11Sayilir ? "Evet" : "Hayır"}</span>
                          </td>
                          <td className="px-3 py-2 text-[12px] font-semibold text-slate-500">{cihaz.kaynaklar.map((kaynak) => KAYNAK_ETIKET[kaynak]).join(", ")}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {detay.kayitlar.length > 1 && (
              <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="mb-2 text-[13px] font-black text-slate-800">Bu ürün numarasına bağlı stok kodu geçmişi</div>
                <div className="flex flex-wrap gap-2">
                  {detay.kayitlar.map((kayit, index) => (
                    <Chip key={`${kayit.stokKodu}-${index}`} className={index === 0 ? "border-violet-200 bg-violet-50 text-violet-700" : ""}>
                      <span className="font-mono">{kayit.stokKodu}</span>&nbsp;· adet {kayit.adet} · {tarihSaat(kayit.sonSenkron)}
                      {index === 0 ? " (güncel)" : ""}
                    </Chip>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    );
  }

  // ---------------------------------------------------------------- LİSTE
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-[18px] font-black text-slate-900">N11 Ürünleri (Yeni)</div>
          <div className="text-[12px] font-semibold text-slate-500">
            Salt okunur: her satır bir N11 ürünüdür. &quot;Cihazlar&quot; ile ürüne bağlı IMEI&apos;leri görürsün. N11&apos;e hiçbir şey yazılmaz.
          </div>
        </div>
        <button type="button" onClick={() => void yukle()} disabled={loading} className="rounded-xl bg-violet-600 px-5 py-2.5 text-[14px] font-black text-white hover:bg-violet-700 disabled:opacity-50">
          {loading ? "Okunuyor..." : "Yenile ↻"}
        </button>
      </div>

      {error && <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[13px] font-bold text-rose-700">{error}</div>}

      {ozet && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Kart etiket="Satıştaki ürün" deger={sayi(ozet.acik)} alt={`${sayi(ozet.kapali)} kapalı`} renk="#7c3aed" />
          <Kart etiket="N11 adedi" deger={sayi(ozet.n11Adet)} alt="satıştaki ürünlerin toplamı" />
          <Kart etiket="Stoktaki bağlı IMEI" deger={sayi(ozet.stokta)} alt="N11'e sayılması gereken" renk="#10b981" />
          <Kart etiket="Adedi farklı ürün" deger={sayi(ozet.farkliUrun)} alt="N11 adedi ≠ bağlı IMEI" renk={ozet.farkliUrun > 0 ? "#e11d48" : "#10b981"} />
        </div>
      )}

      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          {(
            [
              ["acik", `Satışa Açık · ${ozet ? sayi(ozet.acik) : "-"}`],
              ["kapali", `Satışa Kapalı · ${ozet ? sayi(ozet.kapali) : "-"}`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`rounded-lg px-4 py-2 text-[13px] font-black ${tab === id ? "bg-violet-600 text-white" : "border border-slate-200 text-slate-700 hover:bg-slate-50"}`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="mb-3 flex flex-wrap items-center gap-2">
          <input
            value={arama}
            onChange={(event) => setArama(event.target.value)}
            placeholder="Ürün adı, IMEI, N11 ürün no ya da stok kodu ara..."
            className="h-10 min-w-[260px] flex-1 rounded-lg border border-slate-200 px-3 text-[13px] font-semibold outline-none focus:border-violet-400"
          />
          <label className="flex items-center gap-2 text-[13px] font-bold text-slate-700">
            <input type="checkbox" checked={sadeceFarkli} onChange={(event) => setSadeceFarkli(event.target.checked)} />
            Sadece adedi farklı olanlar
          </label>
          <select value={siralama} onChange={(event) => setSiralama(event.target.value as typeof siralama)} className="h-10 rounded-lg border border-slate-200 px-3 text-[13px] font-semibold">
            <option value="adet">Sırala: N11 adedi (çoktan aza)</option>
            <option value="fark">Sırala: fark (büyükten küçüğe)</option>
            <option value="guncel">Sırala: son yenileme</option>
            <option value="ad">Sırala: ürün adı</option>
          </select>
        </div>

        {loading && urunler.length === 0 ? (
          <div className="py-10 text-center text-[14px] font-bold text-slate-400">N11 ürünleri okunuyor...</div>
        ) : sayfaListe.length === 0 ? (
          <div className="py-10 text-center text-[14px] font-bold text-slate-400">Bu filtreyle ürün yok.</div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-100">
            <table className="w-full min-w-[900px] text-[13px]">
              <thead className="bg-slate-50">
                <tr className="text-left text-[11px] font-black uppercase tracking-wider text-slate-400">
                  <th className="px-3 py-2">Ürün</th>
                  <th className="px-3 py-2 text-right">N11 adet</th>
                  <th className="px-3 py-2 text-right">Bağlı IMEI (stokta)</th>
                  <th className="px-3 py-2">Durum</th>
                  <th className="px-3 py-2 text-right">Fiyat</th>
                  <th className="px-3 py-2 text-right">Aksiyon</th>
                </tr>
              </thead>
              <tbody>
                {sayfaListe.map((urun) => (
                  <tr key={urun.urunId} className="border-t border-slate-100 align-top">
                    <td className="px-3 py-2.5">
                      <div className="font-black text-slate-900">{urun.baslik}</div>
                      <div className="mt-1 flex flex-wrap gap-1">
                        {urun.grade && <Chip>{urun.grade}</Chip>}
                        {urun.renk && <Chip>{urun.renk}</Chip>}
                        {urun.hafiza && <Chip>{urun.hafiza}</Chip>}
                        {urun.garanti && <Chip>{urun.garanti}</Chip>}
                      </div>
                      <div className="mt-1 text-[11px] font-semibold text-slate-400">
                        N11 ürün no <span className="font-mono">{urun.urunId}</span> · stok kodu <span className="font-mono">{urun.stokKodu || "-"}</span>
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-right text-[18px] font-black text-slate-900">{sayi(urun.n11Adet)}</td>
                    <td className="px-3 py-2.5 text-right">
                      <div className="text-[18px] font-black text-emerald-600">{sayi(urun.stokta + urun.talepte)}</div>
                      <div className="text-[11px] font-semibold text-slate-400">{sayi(urun.uye)} IMEI bağlı</div>
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex flex-col items-start gap-1">
                        <Chip className={urun.acik ? "border-orange-200 bg-orange-50 text-orange-700" : "border-slate-200 bg-slate-50 text-slate-500"}>
                          N11 {urun.acik ? "açık" : "kapalı"}
                        </Chip>
                        <FarkEtiketi urun={urun} />
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-right font-black text-slate-800">{tl(urun.fiyat)}</td>
                    <td className="px-3 py-2.5 text-right">
                      <button type="button" onClick={() => void detayAc(urun.urunId)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-[12px] font-black text-slate-700 hover:bg-slate-50">
                        Cihazlar
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[12px] font-bold text-slate-500">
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
  );
}
