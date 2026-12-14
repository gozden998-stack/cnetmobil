"use client";

// CNETMOBIL - Faturalar (yönetici, salt okunur; şirket sekmeli: Cennet, Cnetmobil): Uyumsoft (+ Cennet için e-Logo) gelen/giden fatura toplamları ve aylık KDV (hesaplanan - indirilecek, devreden KDV)
// Veriler DB'den okunur; "Şimdi güncelle" entegratörlerden okuyup DB'ye yazar (entegratörlere yazılmaz).

import React, { useCallback, useEffect, useMemo, useState } from "react";

type Kaynak = "UYUMSOFT" | "ELOGO_EFATURA" | "ELOGO_EARSIV";

type Satir = {
  sirket: string;
  kaynak: Kaynak;
  yon: "GELEN" | "GIDEN";
  ay: string;
  adet: number;
  matrah: number;
  kdv: number;
  toplam: number;
  digerAdet: number;
  taslakAdet: number;
  taslakKdv: number;
};

type Sirket = {
  kod: string;
  ad: string;
  envOnEk: string;
  elogoVar: boolean;
  uyumsoftHazir: boolean;
  uyumsoftSon: string | null;
  uyumsoftHata: string | null;
};

type Durum = {
  uyumsoftHazir: boolean;
  elogoHazir: boolean;
  uyumsoftSon: string | null;
  elogoSon: string | null;
  elogoIlerleme: string | null;
  elogoTamam: boolean;
  uyumsoftHata: string | null;
  elogoHata: string | null;
};

type Rapor = {
  yil: number;
  sirketler: Sirket[];
  satirlar: Satir[];
  durum: Durum;
};

const AYLAR = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
const AY_KISA = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"];
const KAYNAK_ETIKET: Record<Kaynak, string> = { UYUMSOFT: "Uyumsoft", ELOGO_EFATURA: "e-Logo e-Fatura", ELOGO_EARSIV: "e-Logo e-Arşiv" };
const KAYNAKLAR: Kaynak[] = ["UYUMSOFT", "ELOGO_EFATURA", "ELOGO_EARSIV"];

const MAVI = "#2563eb";
const YESIL = "#10b981";
const KIRMIZI = "#ef4444";

const tl = (n: number) => n.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const zaman = (iso: string | null) => (iso ? new Date(iso).toLocaleString("tr-TR", { timeZone: "Europe/Istanbul", dateStyle: "short", timeStyle: "short" }) : "—");

type AyHesap = {
  ay: number;
  anahtar: string;
  gidenKdv: number;
  gelenKdv: number;
  gidenMatrah: number;
  gelenMatrah: number;
  net: number;
  odenecek: number;
  devreden: number;
  taslakAdet: number;
  taslakKdv: number;
};

function hesapla(rapor: Rapor): AyHesap[] {
  const sonuc: AyHesap[] = [];
  let devreden = 0;

  for (let ay = 1; ay <= 12; ay += 1) {
    const anahtar = `${rapor.yil}-${String(ay).padStart(2, "0")}`;
    const satirlar = rapor.satirlar.filter((s) => s.ay === anahtar);

    if (satirlar.length === 0) continue;

    const topla = (yon: "GELEN" | "GIDEN", alan: "kdv" | "matrah") => satirlar.filter((s) => s.yon === yon).reduce((t, s) => t + s[alan], 0);
    const gidenKdv = topla("GIDEN", "kdv");
    const gelenKdv = topla("GELEN", "kdv");
    const net = gidenKdv - gelenKdv;
    const fark = net - devreden;

    // Net pozitifse önceki aylardan devreden KDV'den düşülür; kalan ödenir. Negatifse devreden artar.
    const odenecek = fark > 0 ? fark : 0;

    devreden = fark > 0 ? 0 : -fark;

    sonuc.push({
      ay,
      anahtar,
      gidenKdv,
      gelenKdv,
      gidenMatrah: topla("GIDEN", "matrah"),
      gelenMatrah: topla("GELEN", "matrah"),
      net,
      odenecek,
      devreden,
      taslakAdet: satirlar.reduce((t, s) => t + s.taslakAdet, 0),
      taslakKdv: satirlar.reduce((t, s) => t + s.taslakKdv, 0),
    });
  }

  return sonuc;
}

const IKONLAR = {
  giden: "M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z",
  gelen: "M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4",
  net: "M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z",
  devreden: "M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z",
  matrah: "M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z",
};

function Ikon({ yol, renk, acik }: { yol: string; renk: string; acik: string }) {
  return (
    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl" style={{ backgroundColor: acik }}>
      <svg className="h-6 w-6" fill="none" stroke={renk} viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={yol} />
      </svg>
    </div>
  );
}

function Kart({ etiket, deger, alt, renk, ikon, ikonRenk, ikonAcik }: { etiket: string; deger: string; alt?: string; renk?: string; ikon: string; ikonRenk: string; ikonAcik: string }) {
  return (
    <div className="flex items-center gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <Ikon yol={ikon} renk={ikonRenk} acik={ikonAcik} />
      <div className="min-w-0">
        <div className="text-[11px] font-black uppercase tracking-widest text-slate-400">{etiket}</div>
        <div className="mt-0.5 truncate text-[22px] font-black leading-tight" style={{ color: renk ?? "#0f172a" }}>
          {deger}
        </div>
        {alt && <div className="mt-0.5 text-[12px] font-bold text-slate-500">{alt}</div>}
      </div>
    </div>
  );
}

function Panel({ baslik, children }: { baslik: string; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="mb-3 text-[14px] font-black text-slate-900">{baslik}</div>
      {children}
    </div>
  );
}

const ORANLAR = [20, 10, 1];

// Devreden KDV bakiyesini eritmek için, her KDV oranında yapılması gereken satış (matrah = bakiye / oran)
function DevredenKarsilik({ bakiye, ayAdi, anlik }: { bakiye: number; ayAdi: string; anlik: boolean }) {
  if (bakiye <= 0) return <div className="py-6 text-center text-[13px] font-bold text-slate-400">Devreden KDV bakiyesi yok.</div>;

  return (
    <div>
      <div className="mb-3 rounded-xl bg-emerald-50 px-4 py-3">
        <div className="text-[11px] font-black uppercase tracking-widest text-emerald-700">{ayAdi} {anlik ? "ayı devreden KDV (anlık)" : "sonu devreden KDV"}</div>
        <div className="text-[22px] font-black text-emerald-700">{tl(bakiye)} ₺</div>
      </div>
      <table className="w-full text-[13px]">
        <thead>
          <tr className="text-right text-[11px] font-black uppercase tracking-wider text-slate-400">
            <th className="px-2 py-1.5 text-left">Oran</th>
            <th className="px-2 py-1.5">Matrah</th>
            <th className="px-2 py-1.5">KDV</th>
            <th className="px-2 py-1.5">Toplam</th>
          </tr>
        </thead>
        <tbody>
          {ORANLAR.map((oran) => {
            const matrah = (bakiye * 100) / oran;

            return (
              <tr key={oran} className="border-t border-slate-100 text-right font-semibold text-slate-700">
                <td className="px-2 py-2 text-left font-black text-slate-900">%{oran}</td>
                <td className="px-2 py-2">{tl(matrah)}</td>
                <td className="px-2 py-2">{tl(bakiye)}</td>
                <td className="px-2 py-2 font-black">{tl(matrah + bakiye)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="mt-2 text-[11px] font-semibold text-slate-500">
        Bu tutarda satış yapılırsa hesaplanan KDV devreden bakiyeye eşit olur ve bakiye sıfırlanır (aynı dönemde ek gider KDV&apos;si olmadığı varsayımıyla).
      </div>
    </div>
  );
}

function isaretli(n: number): string {
  const d = n || 0;
  return `${d > 0 ? "+" : ""}${tl(d)}`;
}

function NetGrafik({ aylar }: { aylar: AyHesap[] }) {
  const genislik = 380;
  const yukseklik = 170;
  const ust = 10;
  const alt = 24;
  const sol = 38;
  const alan = yukseklik - ust - alt;
  const sifirY = ust + alan / 2;
  const enBuyuk = Math.max(1, ...aylar.map((a) => Math.abs(a.net)));
  const adim = (genislik - sol) / Math.max(1, aylar.length);
  const yariKutu = alan / 2;
  const etiketMn = (v: number) => `${(v / 1_000_000).toLocaleString("tr-TR", { maximumFractionDigits: 1 })} Mn`;

  return (
    <svg viewBox={`0 0 ${genislik} ${yukseklik}`} className="w-full">
      {[1, 0, -1].map((k) => {
        const y = sifirY - k * yariKutu;

        return (
          <g key={k}>
            <line x1={sol} x2={genislik} y1={y} y2={y} stroke="#e2e8f0" strokeWidth="1" strokeDasharray={k === 0 ? "" : "3 3"} />
            <text x={sol - 4} y={y + 3} textAnchor="end" fontSize="9" fill="#94a3b8">
              {k === 0 ? "0" : etiketMn(k * enBuyuk)}
            </text>
          </g>
        );
      })}
      {aylar.map((a, i) => {
        const yukseklikBar = (Math.abs(a.net) / enBuyuk) * yariKutu;
        const x = sol + i * adim + adim * 0.2;
        const w = adim * 0.6;
        const alacak = a.net <= 0;

        return (
          <g key={a.anahtar}>
            <rect x={x} y={alacak ? sifirY - yukseklikBar : sifirY} width={w} height={Math.max(1, yukseklikBar)} rx="2" fill={alacak ? YESIL : KIRMIZI} opacity="0.8">
              <title>{`${AYLAR[a.ay - 1]}: ${isaretli(-a.net)}`}</title>
            </rect>
            <text x={x + w / 2} y={yukseklik - 8} textAnchor="middle" fontSize="9" fill="#64748b">
              {AY_KISA[a.ay - 1]}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

function csvIndir(rapor: Rapor, aylar: AyHesap[], sirketKod: string) {
  const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const sayi = (n: number) => n.toFixed(2).replace(".", ",");
  const satirlar = [
    ["Ay", "Giden matrah", "Giden KDV (hesaplanan)", "Gelen matrah", "Gelen KDV (indirilecek)", "Net KDV (+ alacak / - borc)", "Odenecek KDV", "Devreden KDV"].map(esc).join(";"),
    ...aylar.map((a) => [AYLAR[a.ay - 1], sayi(a.gidenMatrah), sayi(a.gidenKdv), sayi(a.gelenMatrah), sayi(a.gelenKdv), sayi(-a.net), sayi(a.odenecek), sayi(a.devreden)].map(esc).join(";")),
    "",
    ["Kaynak", "Yon", "Ay", "Adet", "Matrah", "KDV", "Toplam", "Diger adet", "Taslak adet", "Taslak KDV"].map(esc).join(";"),
    ...rapor.satirlar
      .slice()
      .sort((x, y) => x.ay.localeCompare(y.ay) || x.kaynak.localeCompare(y.kaynak) || x.yon.localeCompare(y.yon))
      .map((s) => [KAYNAK_ETIKET[s.kaynak], s.yon === "GELEN" ? "Gelen" : "Giden", s.ay, s.adet, sayi(s.matrah), sayi(s.kdv), sayi(s.toplam), s.digerAdet, s.taslakAdet, sayi(s.taslakKdv)].map(esc).join(";")),
  ];
  const blob = new Blob(["﻿" + satirlar.join("\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");

  a.href = url;
  a.download = `faturalar_${sirketKod.toLowerCase()}_${rapor.yil}_aylik_kdv.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export default function Faturalar() {
  const [hamRapor, setHamRapor] = useState<Rapor | null>(null);
  const [sirketKod, setSirketKod] = useState("");
  const [loading, setLoading] = useState(false);
  const [guncelleniyor, setGuncelleniyor] = useState(false);
  const [error, setError] = useState("");
  const [bilgi, setBilgi] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const response = await fetch("/api/faturalar", { cache: "no-store", credentials: "same-origin" });
      const payload = await response.json().catch(() => null);

      if (!payload?.success) throw new Error(payload?.error || `HTTP ${response.status}`);

      setHamRapor(payload.rapor);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Fatura raporu okunamadı.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const guncelle = async () => {
    setGuncelleniyor(true);
    setError("");
    setBilgi("");

    try {
      const response = await fetch("/api/faturalar/senkron", { method: "POST", cache: "no-store", credentials: "same-origin" });
      const payload = await response.json().catch(() => null);

      if (!payload?.success) throw new Error(payload?.error || `HTTP ${response.status}`);

      if (!payload.calisti) setBilgi(payload.mesaj || "Senkron çalışmadı.");
      else {
        const e = payload.elogo || {};
        type HesapSonuc = { atlandi?: string; hata?: string; yazilanAy?: number };
        const hesaplar: Record<string, HesapSonuc> = payload.hesaplar || { CENNET: payload.uyumsoft || {} };
        const parcalar: string[] = [];

        for (const [kod, u] of Object.entries(hesaplar)) {
          const ad = hamRapor?.sirketler.find((x) => x.kod === kod)?.ad ?? kod;

          if (u.atlandi) parcalar.push(`${ad} Uyumsoft atlandı: ${u.atlandi}`);
          else if (u.hata) parcalar.push(`${ad} Uyumsoft hatası: ${u.hata}`);
          else parcalar.push(`${ad} Uyumsoft: ${u.yazilanAy ?? 0} ay güncellendi`);
        }

        if (e.atlandi) parcalar.push(`e-Logo atlandı: ${e.atlandi}`);
        else if (e.hata) parcalar.push(`e-Logo hatası: ${e.hata}`);
        else parcalar.push(`e-Logo: ${e.eklenen ?? 0} yeni belge${e.okunamayan ? `, ${e.okunamayan} okunamadı` : ""}${e.tamam ? "" : " — devam ediyor, tekrar güncelle"}`);

        setBilgi(parcalar.join(" · "));
      }

      await load();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Güncelleme başarısız.");
    } finally {
      setGuncelleniyor(false);
    }
  };

  const sirketler = hamRapor?.sirketler ?? [];
  const sirket = sirketler.find((x) => x.kod === sirketKod) ?? sirketler[0];
  // Seçili şirketin satırları (aşağıdaki tüm hesaplar yalnız bunu görür)
  const rapor = useMemo<Rapor | null>(
    () => (hamRapor && sirket ? { ...hamRapor, satirlar: hamRapor.satirlar.filter((x) => x.sirket === sirket.kod) } : hamRapor),
    [hamRapor, sirket]
  );
  const aylar = useMemo(() => (rapor ? hesapla(rapor) : []), [rapor]);
  const buAy = useMemo(() => new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Istanbul" }).slice(0, 7), []);
  const kapaliAylar = aylar.filter((a) => a.anahtar < buAy);
  const sonKapali = kapaliAylar[kapaliAylar.length - 1];
  // Devreden bakiye kartı ve gerçek KDV paneli: veri olan son ay (devam eden ay dahil, anlık)
  const guncelAy = aylar[aylar.length - 1];
  const guncelDevam = guncelAy ? guncelAy.anahtar >= buAy : false;
  const gidenToplam = kapaliAylar.reduce((t, a) => t + a.gidenKdv, 0);
  const gelenToplam = kapaliAylar.reduce((t, a) => t + a.gelenKdv, 0);
  const gidenMatrah = kapaliAylar.reduce((t, a) => t + a.gidenMatrah, 0);
  const gelenMatrah = kapaliAylar.reduce((t, a) => t + a.gelenMatrah, 0);
  const net = gidenToplam - gelenToplam;
  // Gelen faturaların KDV dahil toplamı: yıl başından bugüne, anlık (devam eden ay dahil); yalnız onaylılar
  const gelenSatirlar = rapor ? rapor.satirlar.filter((x) => x.yon === "GELEN") : [];
  const gelenTutar = gelenSatirlar.reduce((t, x) => t + x.toplam, 0);
  const gelenAdet = gelenSatirlar.reduce((t, x) => t + x.adet, 0);
  const gelenBuAy = gelenSatirlar.filter((x) => x.ay === buAy).reduce((t, x) => t + x.toplam, 0);
  const taslakAdet = aylar.reduce((t, a) => t + a.taslakAdet, 0);
  const taslakKdv = aylar.reduce((t, a) => t + a.taslakKdv, 0);
  // e-Logo yalnız Cennet'e ait; diğer şirketlerde e-Logo uyarısı/durumu yok
  const durum: Durum | undefined =
    hamRapor && sirket
      ? sirket.elogoVar
        ? { ...hamRapor.durum, uyumsoftHazir: sirket.uyumsoftHazir, uyumsoftSon: sirket.uyumsoftSon, uyumsoftHata: sirket.uyumsoftHata }
        : { uyumsoftHazir: sirket.uyumsoftHazir, elogoHazir: true, uyumsoftSon: sirket.uyumsoftSon, elogoSon: null, elogoIlerleme: null, elogoTamam: true, uyumsoftHata: sirket.uyumsoftHata, elogoHata: null }
      : undefined;
  const donem = kapaliAylar.length ? `${AYLAR[kapaliAylar[0].ay - 1]} – ${AYLAR[sonKapali.ay - 1]}` : "kapanmış ay yok";

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-50">
            <svg className="h-6 w-6" fill="none" stroke={MAVI} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={IKONLAR.matrah} />
            </svg>
          </div>
          <div>
            <div className="text-[22px] font-black leading-tight text-slate-900">Faturalar{rapor ? ` ${rapor.yil}` : ""}</div>
            <div className="text-[12px] font-semibold text-slate-500">
              {sirket && !sirket.elogoVar ? "Uyumsoft (sadece onaylı)." : "Uyumsoft (sadece onaylı) + e-Logo e-Fatura + e-Arşiv."} KDV = giden (hesaplanan) − gelen (indirilecek); eksi çıkarsa devreden KDV.
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {rapor && (
            <button type="button" onClick={() => csvIndir(rapor, aylar, sirket?.kod ?? "")} className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-[13px] font-black text-emerald-700 hover:bg-slate-50">
              Excel (CSV) indir
            </button>
          )}
          <button type="button" onClick={() => void load()} disabled={loading || guncelleniyor} className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-[13px] font-black text-slate-700 hover:bg-slate-50 disabled:opacity-50">
            {loading ? "Okunuyor..." : "Yenile ↻"}
          </button>
          <button type="button" onClick={() => void guncelle()} disabled={guncelleniyor} className="rounded-xl bg-violet-600 px-5 py-2.5 text-[13px] font-black text-white hover:bg-violet-700 disabled:opacity-50">
            {guncelleniyor ? "Güncelleniyor (1-2 dk)..." : "Şimdi Güncelle"}
          </button>
        </div>
      </div>

      {sirketler.length > 1 && (
        <div className="flex flex-wrap gap-2">
          {sirketler.map((x) => (
            <button
              key={x.kod}
              type="button"
              onClick={() => setSirketKod(x.kod)}
              className={`rounded-xl border px-4 py-2 text-[13px] font-black ${sirket?.kod === x.kod ? "border-violet-600 bg-violet-600 text-white" : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"}`}
            >
              {x.ad}
            </button>
          ))}
        </div>
      )}

      {error && <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[13px] font-bold text-rose-700">{error}</div>}
      {bilgi && <div className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-[13px] font-bold text-blue-800">{bilgi}</div>}

      {durum && (!durum.uyumsoftHazir || !durum.elogoHazir) && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] font-bold text-amber-800">
          Sunucuda tanımlı olmayan ortam değişkeni var:
          {!durum.uyumsoftHazir ? ` ${sirket?.envOnEk ?? "UYUMSOFT"}_KULLANICI / ${sirket?.envOnEk ?? "UYUMSOFT"}_SIFRE` : ""}
          {!durum.elogoHazir ? " ELOGO_KULLANICI / ELOGO_SIFRE (web servis kullanıcısı)" : ""}. Tanımlanıp yeniden dağıtılınca ilgili kaynak okunur.
        </div>
      )}

      {durum && (durum.uyumsoftHata || durum.elogoHata) && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[13px] font-bold text-rose-700">
          {durum.uyumsoftHata ? `Uyumsoft: ${durum.uyumsoftHata}` : ""} {durum.elogoHata ? `e-Logo: ${durum.elogoHata}` : ""}
        </div>
      )}

      {durum && durum.elogoHazir && !durum.elogoTamam && durum.elogoSon && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] font-bold text-amber-800">
          e-Logo belgeleri henüz tam okunmadı (okunan gün: {durum.elogoIlerleme ?? "—"} öncesi tamam). Zamanlayıcı birkaç çalışmada tamamlar; &quot;Şimdi Güncelle&quot; ile hızlandırabilirsin. Eksik veri KDV&apos;yi etkiler.
        </div>
      )}

      {!rapor && loading && <div className="py-10 text-center text-[14px] font-bold text-slate-400">Okunuyor...</div>}

      {rapor && aylar.length === 0 && !loading && (
        <div className="rounded-2xl border border-slate-200 bg-white px-5 py-10 text-center text-[14px] font-bold text-slate-500">
          Henüz veri yok. Ortam değişkenlerini tanımladıktan sonra &quot;Şimdi Güncelle&quot;ye bas.
        </div>
      )}

      {rapor && aylar.length > 0 && (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
            <Kart etiket="Hesaplanan KDV (giden)" deger={tl(gidenToplam)} alt={donem} ikon={IKONLAR.giden} ikonRenk={MAVI} ikonAcik="#dbeafe" />
            <Kart etiket="İndirilecek KDV (gelen)" deger={tl(gelenToplam)} alt="Aynı dönem" ikon={IKONLAR.gelen} ikonRenk="#0891b2" ikonAcik="#cffafe" />
            <Kart
              etiket="Gelen faturalar (KDV dahil)"
              deger={tl(gelenTutar)}
              alt={`Anlık, onaylı ${gelenAdet.toLocaleString("tr-TR")} fatura · Bu ay: ${tl(gelenBuAy)}`}
              ikon={IKONLAR.matrah}
              ikonRenk="#ea580c"
              ikonAcik="#ffedd5"
            />
            <Kart
              etiket={net > 0 ? "Fazla hesaplanan KDV (borç)" : "Fazla indirilecek KDV (alacak)"}
              deger={tl(Math.abs(net))}
              alt={net > 0 ? "Giden fazla: ödenecek yönünde" : "Gelen fazla: devreden alacak yönünde"}
              renk={net > 0 ? "#dc2626" : "#059669"}
              ikon={IKONLAR.net}
              ikonRenk={net > 0 ? "#dc2626" : YESIL}
              ikonAcik={net > 0 ? "#fee2e2" : "#d1fae5"}
            />
            <Kart
              etiket={guncelAy ? `${AYLAR[guncelAy.ay - 1]} ${guncelDevam ? "ayı devreden KDV (anlık)" : "sonu devreden KDV"}` : "Devreden KDV"}
              deger={tl(guncelAy?.devreden ?? 0)}
              alt={guncelAy && guncelAy.odenecek > 0 ? `O ay ödenecek: ${tl(guncelAy.odenecek)}` : guncelDevam ? "Ödenecek yok (ay devam ediyor)" : "Ödenecek yok"}
              renk={(guncelAy?.devreden ?? 0) > 0 ? "#059669" : undefined}
              ikon={IKONLAR.devreden}
              ikonRenk="#7c3aed"
              ikonAcik="#ede9fe"
            />
          </div>

          {taslakAdet > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] font-bold text-amber-800">
              Uyumsoft&apos;ta GÖNDERİLMEMİŞ {taslakAdet} taslak fatura var (KDV toplamı {tl(taslakKdv)}). Gönderilince ilgili ayın KDV&apos;sine eklenir; bu rakamlara dahil değildir.
            </div>
          )}

          <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_400px]">
            <div className="space-y-5">
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <div className="text-[15px] font-black text-slate-900">Aylık KDV Analizi</div>
                <div className="mb-3 mt-0.5 text-[12px] font-semibold text-slate-500">Devreden KDV, sonraki ayın hesaplanan KDV&apos;sinden düşülür. Devam eden ay eksiktir; kapanmış aylar esas alınır.</div>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[820px] text-[13px]">
                    <thead>
                      <tr className="text-right text-[11px] font-black uppercase tracking-wider text-slate-400">
                        <th className="px-3 py-2 text-left">Ay</th>
                        <th className="px-3 py-2">Giden matrah</th>
                        <th className="px-3 py-2">Giden KDV</th>
                        <th className="px-3 py-2">Gelen matrah</th>
                        <th className="px-3 py-2">Gelen KDV</th>
                        <th className="px-3 py-2">Net KDV (+ alacak / − borç)</th>
                        <th className="px-3 py-2">Ödenecek</th>
                        <th className="px-3 py-2">Devreden</th>
                      </tr>
                    </thead>
                    <tbody>
                      {aylar.map((a) => (
                        <tr
                          key={a.anahtar}
                          className={`border-t border-slate-100 text-right font-semibold ${a.anahtar >= buAy ? "bg-slate-50 text-slate-400" : a === sonKapali ? "bg-blue-50 text-slate-800" : "text-slate-800"}`}
                        >
                          <td className="px-3 py-2 text-left font-black">
                            {AYLAR[a.ay - 1]}
                            {a.anahtar >= buAy ? " (devam ediyor)" : ""}
                          </td>
                          <td className="px-3 py-2">{tl(a.gidenMatrah)}</td>
                          <td className="px-3 py-2">{tl(a.gidenKdv)}</td>
                          <td className="px-3 py-2">{tl(a.gelenMatrah)}</td>
                          <td className="px-3 py-2">{tl(a.gelenKdv)}</td>
                          <td className="px-3 py-2" style={{ color: a.anahtar >= buAy ? undefined : a.net > 0 ? "#dc2626" : "#059669" }}>
                            {isaretli(-a.net)}
                          </td>
                          <td className="px-3 py-2 font-black">{a.odenecek > 0 ? tl(a.odenecek) : "–"}</td>
                          <td className="px-3 py-2 font-black">{a.devreden > 0 ? tl(a.devreden) : "–"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <details className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <summary className="cursor-pointer text-[15px] font-black text-slate-900">Kaynak kırılımı (adet, matrah, KDV)</summary>
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full min-w-[760px] text-[13px]">
                    <thead>
                      <tr className="text-right text-[11px] font-black uppercase tracking-wider text-slate-400">
                        <th className="px-3 py-2 text-left">Ay</th>
                        <th className="px-3 py-2 text-left">Kaynak</th>
                        <th className="px-3 py-2 text-left">Yön</th>
                        <th className="px-3 py-2">Adet</th>
                        <th className="px-3 py-2">Matrah</th>
                        <th className="px-3 py-2">KDV</th>
                        <th className="px-3 py-2">Toplam</th>
                        <th className="px-3 py-2">Diğer / iade</th>
                      </tr>
                    </thead>
                    <tbody>
                      {aylar.flatMap((a) =>
                        KAYNAKLAR.flatMap((k) =>
                          (["GIDEN", "GELEN"] as const).map((yon) => {
                            const s = rapor.satirlar.find((x) => x.ay === a.anahtar && x.kaynak === k && x.yon === yon);

                            if (!s) return null;

                            return (
                              <tr key={`${a.anahtar}-${k}-${yon}`} className="border-t border-slate-100 text-right font-semibold text-slate-700">
                                <td className="px-3 py-1.5 text-left">{AYLAR[a.ay - 1]}</td>
                                <td className="px-3 py-1.5 text-left">{KAYNAK_ETIKET[k]}</td>
                                <td className="px-3 py-1.5 text-left">{yon === "GIDEN" ? "Giden" : "Gelen"}</td>
                                <td className="px-3 py-1.5">{s.adet.toLocaleString("tr-TR")}</td>
                                <td className="px-3 py-1.5">{tl(s.matrah)}</td>
                                <td className="px-3 py-1.5">{tl(s.kdv)}</td>
                                <td className="px-3 py-1.5">{tl(s.toplam)}</td>
                                <td className="px-3 py-1.5">{s.digerAdet}</td>
                              </tr>
                            );
                          })
                        )
                      )}
                    </tbody>
                  </table>
                </div>
              </details>
            </div>

            <div className="space-y-5">
              <Panel baslik="Gerçek KDV (devreden bakiye karşılığı)">
                <DevredenKarsilik bakiye={guncelAy?.devreden ?? 0} ayAdi={guncelAy ? AYLAR[guncelAy.ay - 1] : ""} anlik={guncelDevam} />
              </Panel>

              <Panel baslik="Aylık Net KDV Trendi">
                <NetGrafik aylar={kapaliAylar} />
                <div className="mt-1 flex gap-4 text-[11px] font-bold text-slate-500">
                  <span className="flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: KIRMIZI }} />
                    Borç (ödenecek yönünde)
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: YESIL }} />
                    Alacak
                  </span>
                </div>
              </Panel>

              <Panel baslik="Özet Bilgiler">
                <div className="grid grid-cols-2 gap-3">
                  {[
                    { e: "Toplam giden matrah", d: gidenMatrah, i: IKONLAR.matrah, r: MAVI, a: "#dbeafe" },
                    { e: "Toplam gelen matrah", d: gelenMatrah, i: IKONLAR.gelen, r: "#0891b2", a: "#cffafe" },
                    { e: "Toplam giden KDV", d: gidenToplam, i: IKONLAR.giden, r: "#7c3aed", a: "#ede9fe" },
                    { e: "Toplam gelen KDV", d: gelenToplam, i: IKONLAR.devreden, r: YESIL, a: "#d1fae5" },
                  ].map((k) => (
                    <div key={k.e} className="flex items-center gap-3 rounded-xl border border-slate-100 bg-slate-50 p-3">
                      <Ikon yol={k.i} renk={k.r} acik={k.a} />
                      <div className="min-w-0">
                        <div className="text-[11px] font-bold text-slate-500">{k.e}</div>
                        <div className="truncate text-[14px] font-black text-slate-900">{tl(k.d)} ₺</div>
                      </div>
                    </div>
                  ))}
                </div>
              </Panel>
            </div>
          </div>

          <div className="text-[12px] font-semibold text-slate-500">
            {sirket && !sirket.elogoVar ? (
              <>Son güncelleme — Uyumsoft: {zaman(durum?.uyumsoftSon ?? null)}. Bu şirket için yalnız Uyumsoft okunur (e-Logo yok). Bu bir tahmindir; beyanname yerine geçmez.</>
            ) : (
              <>Son güncelleme — Uyumsoft: {zaman(durum?.uyumsoftSon ?? null)} · e-Logo: {zaman(durum?.elogoSon ?? null)}. e-Logo&apos;da fatura durumu (iptal) bilgisi gelmediği için iptal edilmiş e-Arşiv/e-Fatura&apos;lar toplama girmiş olabilir. Bu bir tahmindir; beyanname yerine geçmez.</>
            )}
          </div>
        </>
      )}
    </div>
  );
}
