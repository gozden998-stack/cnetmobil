"use client";

// CNETMOBIL - Faturalar (yönetici, salt okunur): Uyumsoft + e-Logo gelen/giden fatura toplamları ve aylık KDV (hesaplanan - indirilecek, devreden KDV)
// Veriler DB'den okunur; "Şimdi güncelle" entegratörlerden okuyup DB'ye yazar (entegratörlere yazılmaz).

import React, { useCallback, useEffect, useMemo, useState } from "react";

type Kaynak = "UYUMSOFT" | "ELOGO_EFATURA" | "ELOGO_EARSIV";

type Satir = {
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

type Rapor = {
  yil: number;
  satirlar: Satir[];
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

const AYLAR = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
const KAYNAK_ETIKET: Record<Kaynak, string> = { UYUMSOFT: "Uyumsoft", ELOGO_EFATURA: "e-Logo e-Fatura", ELOGO_EARSIV: "e-Logo e-Arşiv" };
const KAYNAKLAR: Kaynak[] = ["UYUMSOFT", "ELOGO_EFATURA", "ELOGO_EARSIV"];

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

function Kart({ etiket, deger, alt, renk }: { etiket: string; deger: string; alt?: string; renk?: string }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="text-[11px] font-black uppercase tracking-widest text-slate-400">{etiket}</div>
      <div className="mt-1 text-[24px] font-black leading-tight" style={{ color: renk ?? "#0f172a" }}>
        {deger}
      </div>
      {alt && <div className="mt-1.5 text-[12px] font-bold text-slate-500">{alt}</div>}
    </div>
  );
}

function csvIndir(rapor: Rapor, aylar: AyHesap[]) {
  const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const sayi = (n: number) => n.toFixed(2).replace(".", ",");
  const satirlar = [
    ["Ay", "Giden matrah", "Giden KDV (hesaplanan)", "Gelen matrah", "Gelen KDV (indirilecek)", "Net KDV", "Odenecek KDV", "Devreden KDV"].map(esc).join(";"),
    ...aylar.map((a) => [AYLAR[a.ay - 1], sayi(a.gidenMatrah), sayi(a.gidenKdv), sayi(a.gelenMatrah), sayi(a.gelenKdv), sayi(a.net), sayi(a.odenecek), sayi(a.devreden)].map(esc).join(";")),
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
  a.download = `faturalar_${rapor.yil}_aylik_kdv.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export default function Faturalar() {
  const [rapor, setRapor] = useState<Rapor | null>(null);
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

      setRapor(payload.rapor);
    } catch (e: any) {
      setError(e?.message || "Fatura raporu okunamadı.");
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
        const u = payload.uyumsoft || {};
        const parcalar: string[] = [];

        if (u.atlandi) parcalar.push(`Uyumsoft atlandı: ${u.atlandi}`);
        else if (u.hata) parcalar.push(`Uyumsoft hatası: ${u.hata}`);
        else parcalar.push(`Uyumsoft: ${u.yazilanAy ?? 0} ay güncellendi`);

        if (e.atlandi) parcalar.push(`e-Logo atlandı: ${e.atlandi}`);
        else if (e.hata) parcalar.push(`e-Logo hatası: ${e.hata}`);
        else parcalar.push(`e-Logo: ${e.eklenen ?? 0} yeni belge${e.okunamayan ? `, ${e.okunamayan} okunamadı` : ""}${e.tamam ? "" : " — devam ediyor, tekrar güncelle"}`);

        setBilgi(parcalar.join(" · "));
      }

      await load();
    } catch (e: any) {
      setError(e?.message || "Güncelleme başarısız.");
    } finally {
      setGuncelleniyor(false);
    }
  };

  const aylar = useMemo(() => (rapor ? hesapla(rapor) : []), [rapor]);
  const buAy = useMemo(() => new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Istanbul" }).slice(0, 7), []);
  const kapaliAylar = aylar.filter((a) => a.anahtar < buAy);
  const sonKapali = kapaliAylar[kapaliAylar.length - 1];
  const gidenToplam = kapaliAylar.reduce((t, a) => t + a.gidenKdv, 0);
  const gelenToplam = kapaliAylar.reduce((t, a) => t + a.gelenKdv, 0);
  const taslakAdet = aylar.reduce((t, a) => t + a.taslakAdet, 0);
  const taslakKdv = aylar.reduce((t, a) => t + a.taslakKdv, 0);
  const durum = rapor?.durum;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-[18px] font-black text-slate-900">Faturalar{rapor ? ` ${rapor.yil}` : ""}</div>
          <div className="text-[12px] font-semibold text-slate-500">
            Uyumsoft (sadece onaylı) + e-Logo e-Fatura + e-Arşiv. KDV = giden (hesaplanan) − gelen (indirilecek); eksi çıkarsa devreden KDV.
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {rapor && (
            <button type="button" onClick={() => csvIndir(rapor, aylar)} className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-[13px] font-black text-slate-700 hover:bg-slate-50">
              Excel (CSV) indir
            </button>
          )}
          <button type="button" onClick={() => void load()} disabled={loading || guncelleniyor} className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-[13px] font-black text-slate-700 hover:bg-slate-50 disabled:opacity-50">
            {loading ? "Okunuyor..." : "Yenile ↻"}
          </button>
          <button type="button" onClick={() => void guncelle()} disabled={guncelleniyor} className="rounded-xl bg-violet-600 px-5 py-2.5 text-[13px] font-black text-white hover:bg-violet-700 disabled:opacity-50">
            {guncelleniyor ? "Güncelleniyor (1-2 dk)..." : "Şimdi güncelle"}
          </button>
        </div>
      </div>

      {error && <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[13px] font-bold text-rose-700">{error}</div>}
      {bilgi && <div className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-[13px] font-bold text-blue-800">{bilgi}</div>}

      {durum && (!durum.uyumsoftHazir || !durum.elogoHazir) && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] font-bold text-amber-800">
          Sunucuda tanımlı olmayan ortam değişkeni var:
          {!durum.uyumsoftHazir ? " UYUMSOFT_KULLANICI / UYUMSOFT_SIFRE" : ""}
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
          e-Logo belgeleri henüz tam okunmadı (okunan gün: {durum.elogoIlerleme ?? "—"} öncesi tamam). Zamanlayıcı birkaç çalışmada tamamlar; "Şimdi güncelle" ile hızlandırabilirsin. Eksik veri KDV'yi etkiler.
        </div>
      )}

      {!rapor && loading && <div className="py-10 text-center text-[14px] font-bold text-slate-400">Okunuyor...</div>}

      {rapor && aylar.length === 0 && !loading && (
        <div className="rounded-2xl border border-slate-200 bg-white px-5 py-10 text-center text-[14px] font-bold text-slate-500">
          Henüz veri yok. Ortam değişkenlerini tanımladıktan sonra "Şimdi güncelle"ye bas.
        </div>
      )}

      {rapor && aylar.length > 0 && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Kart etiket="Hesaplanan KDV (giden)" deger={tl(gidenToplam)} alt={kapaliAylar.length ? `${AYLAR[kapaliAylar[0].ay - 1]} – ${AYLAR[sonKapali.ay - 1]}` : "kapanmış ay yok"} />
            <Kart etiket="İndirilecek KDV (gelen)" deger={tl(gelenToplam)} alt="aynı dönem" />
            <Kart etiket="Net KDV" deger={tl(gidenToplam - gelenToplam)} alt="giden − gelen" renk={gidenToplam - gelenToplam > 0 ? "#dc2626" : "#059669"} />
            <Kart
              etiket={sonKapali ? `${AYLAR[sonKapali.ay - 1]} sonu devreden KDV` : "Devreden KDV"}
              deger={tl(sonKapali?.devreden ?? 0)}
              alt={sonKapali && sonKapali.odenecek > 0 ? `O ay ödenecek: ${tl(sonKapali.odenecek)}` : "ödenecek yok"}
              renk={(sonKapali?.devreden ?? 0) > 0 ? "#059669" : undefined}
            />
          </div>

          {taslakAdet > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] font-bold text-amber-800">
              Uyumsoft'ta GÖNDERİLMEMİŞ {taslakAdet} taslak fatura var (KDV toplamı {tl(taslakKdv)}). Gönderilince ilgili ayın KDV'sine eklenir; bu rakamlara dahil değildir.
            </div>
          )}

          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="text-[15px] font-black text-slate-900">Aylık KDV</div>
            <div className="mb-3 mt-0.5 text-[12px] font-semibold text-slate-500">Devreden KDV, sonraki ayın hesaplanan KDV'sinden düşülür. Devam eden ay eksiktir; kapanmış aylar esas alınır.</div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] text-[13px]">
                <thead>
                  <tr className="text-right text-[11px] font-black uppercase tracking-wider text-slate-400">
                    <th className="px-3 py-2 text-left">Ay</th>
                    <th className="px-3 py-2">Giden matrah</th>
                    <th className="px-3 py-2">Giden KDV</th>
                    <th className="px-3 py-2">Gelen matrah</th>
                    <th className="px-3 py-2">Gelen KDV</th>
                    <th className="px-3 py-2">Net KDV</th>
                    <th className="px-3 py-2">Ödenecek</th>
                    <th className="px-3 py-2">Devreden</th>
                  </tr>
                </thead>
                <tbody>
                  {aylar.map((a) => (
                    <tr key={a.anahtar} className={`border-t border-slate-100 text-right font-semibold ${a.anahtar >= buAy ? "bg-slate-50 text-slate-400" : "text-slate-800"}`}>
                      <td className="px-3 py-2 text-left font-black">
                        {AYLAR[a.ay - 1]}
                        {a.anahtar >= buAy ? " (devam ediyor)" : ""}
                      </td>
                      <td className="px-3 py-2">{tl(a.gidenMatrah)}</td>
                      <td className="px-3 py-2">{tl(a.gidenKdv)}</td>
                      <td className="px-3 py-2">{tl(a.gelenMatrah)}</td>
                      <td className="px-3 py-2">{tl(a.gelenKdv)}</td>
                      <td className="px-3 py-2" style={{ color: a.net > 0 ? "#dc2626" : "#059669" }}>
                        {tl(a.net)}
                      </td>
                      <td className="px-3 py-2 font-black">{a.odenecek > 0 ? tl(a.odenecek) : "—"}</td>
                      <td className="px-3 py-2 font-black">{a.devreden > 0 ? tl(a.devreden) : "—"}</td>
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

          <div className="text-[12px] font-semibold text-slate-500">
            Son güncelleme — Uyumsoft: {zaman(durum?.uyumsoftSon ?? null)} · e-Logo: {zaman(durum?.elogoSon ?? null)}. e-Logo'da fatura durumu (iptal) bilgisi gelmediği için iptal edilmiş e-Arşiv/e-Fatura'lar toplama girmiş olabilir. Bu bir tahmindir; beyanname yerine geçmez.
          </div>
        </>
      )}
    </div>
  );
}
