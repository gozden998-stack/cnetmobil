"use client";

// CNETMOBIL - Komple stok raporu (yönetici, salt okunur): grade dağılımı, yenileme uygunluğu (BTK), online kanal durumu
// Veriler DB'den okunur; Garantili'ye / pazaryerlerine / WingSM'e istek atılmaz.

import React, { useCallback, useEffect, useState } from "react";

type BtkGrup = "UYGUN" | "UYGUN_DEGIL" | "SORGULANMAMIS";
type KanalKodu = "N11" | "IDEFIX" | "IKAS" | "GARANTILI";

type GradeOzet = {
  grade: string;
  toplam: number;
  btk: Record<BtkGrup, number>;
  onlineAcik: number;
  onlineBekliyor: number;
  onlineKapali: number;
  uygunAmaKapali: number;
  kanal: Record<KanalKodu, number>;
};

type DepoOzet = { depo: string; toplam: number; uygun: number; uygunDegil: number; sorgulanmamis: number; onlineAcik: number; gradeler: Record<string, number> };

type N11Ozet = {
  acikIlan: number;
  acikAdet: number;
  imeliAdet: number;
  imeliStokta: number;
  imeliTalepte: number;
  imeliYolda: number;
  imeliStokDisi: number;
  imeliKayitsiz: number;
  imesizAdet: number;
  imesizIlan: number;
  hedefAdet: number;
  farkliUrun: number;
  stokDisiListe: { imei: string; baslik: string; adet: number; cihazDurumu: string; urunId: string; islem: string }[];
};

type Rapor = {
  n11?: N11Ozet | null;
  toplam: number;
  btk: Record<BtkGrup, number>;
  onlineAcik: number;
  onlineBekliyor: number;
  onlineKapali: number;
  uygunAmaKapali: number;
  kanal: Record<KanalKodu, number>;
  gradeler: GradeOzet[];
  depolar: DepoOzet[];
  olusturuldu: string;
};

const KANAL_ETIKET: Record<KanalKodu, string> = { N11: "N11", IDEFIX: "İdefix", IKAS: "İKAS", GARANTILI: "Garantili" };

const GRADE_RENK: Record<string, string> = {
  "MÜKEMMEL": "#7c3aed",
  "ÇOK İYİ": "#2563eb",
  "İYİ": "#0891b2",
  OUTLET: "#f59e0b",
};
const gradeRenk = (grade: string) => GRADE_RENK[grade] ?? "#94a3b8";

const COLOR = { uygun: "#10b981", degil: "#f43f5e", acik: "#7c3aed" };

const sayi = (value: number) => value.toLocaleString("tr-TR");
const yuzde = (part: number, total: number) => (total > 0 ? Math.round((part / total) * 1000) / 10 : 0);

function Kutu({ baslik, alt, children }: { baslik: string; alt?: string; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="text-[15px] font-black text-slate-900">{baslik}</div>
      {alt && <div className="mb-4 mt-0.5 text-[12px] font-semibold text-slate-500">{alt}</div>}
      {!alt && <div className="mb-3" />}
      {children}
    </div>
  );
}

function Kart({ etiket, deger, alt, renk }: { etiket: string; deger: number; alt?: string; renk?: string }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="text-[11px] font-black uppercase tracking-widest text-slate-400">{etiket}</div>
      <div className="mt-1 text-[30px] font-black leading-none" style={{ color: renk ?? "#0f172a" }}>
        {sayi(deger)}
      </div>
      {alt && <div className="mt-1.5 text-[12px] font-bold text-slate-500">{alt}</div>}
    </div>
  );
}

// N11 panelinde bulup kapatmak için: IMEI, ilan, N11 ürün no, cihaz durumu (UTF-8 BOM'lu, ; ayraçlı CSV)
function n11ListeIndir(liste: N11Ozet["stokDisiListe"]) {
  const esc = (value: unknown) => `"${String(value ?? "").replace(/"/g, '""')}"`;
  const lines = [
    ["IMEI", "Ilan", "N11 urun no", "Cihaz durumu", "Islem"].map(esc).join(";"),
    ...liste.map((item) => [item.imei, item.baslik, item.urunId, item.cihazDurumu, item.islem].map(esc).join(";")),
  ];
  const blob = new Blob(["﻿" + lines.join("\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");

  a.href = url;
  a.download = `n11_stokta_olmayan_acik_${new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Istanbul" })}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export default function StokRapor() {
  const [rapor, setRapor] = useState<Rapor | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const response = await fetch("/api/stok-rapor", { cache: "no-store", credentials: "same-origin" });
      const payload = await response.json().catch(() => null);

      if (!payload?.success) throw new Error(payload?.error || `HTTP ${response.status}`);

      setRapor(payload.rapor);
    } catch (e: any) {
      setError(e?.message || "Stok raporu okunamadı.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const gradeKolonlari = rapor ? rapor.gradeler.map((g) => g.grade) : [];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-[18px] font-black text-slate-900">Stok Raporu</div>
          <div className="text-[12px] font-semibold text-slate-500">
            Stok = panelde AVAILABLE + WingSM IN_STOCK.
            {rapor ? ` Hazırlanma: ${new Date(rapor.olusturuldu).toLocaleString("tr-TR", { timeZone: "Europe/Istanbul", dateStyle: "short", timeStyle: "short" })}` : ""}
          </div>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="rounded-xl bg-violet-600 px-5 py-2.5 text-[14px] font-black text-white hover:bg-violet-700 disabled:opacity-50"
        >
          {loading ? "Hazırlanıyor..." : "Yenile ↻"}
        </button>
      </div>

      {error && <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[13px] font-bold text-rose-700">{error}</div>}

      {!rapor && loading && <div className="py-10 text-center text-[14px] font-bold text-slate-400">Tüm stok taranıyor...</div>}

      {rapor && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Kart etiket="Toplam stok" deger={rapor.toplam} alt="IMEI" />
            <Kart etiket="Online satışta açık" deger={rapor.onlineAcik} alt={`%${yuzde(rapor.onlineAcik, rapor.toplam)} · +${sayi(rapor.onlineBekliyor)} açılıyor`} renk={COLOR.acik} />
            <Kart etiket="Yenilemeye uygun" deger={rapor.btk.UYGUN} alt={`%${yuzde(rapor.btk.UYGUN, rapor.toplam)} · ${sayi(rapor.btk.SORGULANMAMIS)} sorgulanmamış`} renk={COLOR.uygun} />
            <Kart etiket="Uygun ama online kapalı" deger={rapor.uygunAmaKapali} alt="satışa açılabilir" renk="#ea580c" />
          </div>

          {rapor.n11 && (() => {
            const sorunlu = rapor.n11.imeliStokDisi + rapor.n11.imeliKayitsiz;

            return (
              <Kutu baslik="N11 stok uyumu (IMEI bazlı)" alt="N11 (Yeni) ekranıyla aynı veri. IMEI bağladıkça IMEI'siz adet azalır.">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <Kart etiket="N11 açık adet" deger={rapor.n11.acikAdet} alt={`${sayi(rapor.n11.acikIlan)} ilan · ${sayi(rapor.n11.imeliAdet)} IMEI'li`} renk={COLOR.acik} />
                  <Kart etiket="Olması gereken adet" deger={rapor.n11.hedefAdet} alt={`N11 adedi farklı olan ürün: ${sayi(rapor.n11.farkliUrun)}`} renk={rapor.n11.farkliUrun > 0 ? "#ea580c" : COLOR.uygun} />
                  <Kart etiket="Sorunlu" deger={sorunlu + rapor.n11.imesizAdet} alt={`${sayi(sorunlu)} stokta değil · ${sayi(rapor.n11.imesizAdet)} IMEI'siz`} renk={sorunlu + rapor.n11.imesizAdet > 0 ? COLOR.degil : undefined} />
                </div>

                {rapor.n11.stokDisiListe.length > 0 && (
                  <details className="mt-4">
                    <summary className="cursor-pointer text-[13px] font-black text-slate-800">
                      Stokta olmayıp N11'de açık duran cihazlar ({sayi(sorunlu)}
                      {sorunlu > rapor.n11.stokDisiListe.length ? `, ilk ${sayi(rapor.n11.stokDisiListe.length)} gösteriliyor` : ""})
                    </summary>
                    <div className="mt-2 flex justify-end">
                      <button type="button" onClick={() => n11ListeIndir(rapor.n11?.stokDisiListe ?? [])} className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[12px] font-black text-slate-700 hover:bg-slate-50">
                        Excel (CSV) indir
                      </button>
                    </div>
                    <div className="mt-2 max-h-[360px] overflow-auto rounded-xl border border-slate-100">
                      <table className="w-full min-w-[640px] text-[13px]">
                        <thead className="sticky top-0 bg-white">
                          <tr className="text-left text-[11px] font-black uppercase tracking-wider text-slate-400">
                            <th className="px-3 py-2">IMEI</th>
                            <th className="px-3 py-2">İlan</th>
                            <th className="px-3 py-2">N11 ürün no</th>
                            <th className="px-3 py-2">Cihaz durumu (panel / WingSM)</th>
                            <th className="px-3 py-2">İşlem</th>
                          </tr>
                        </thead>
                        <tbody>
                          {rapor.n11.stokDisiListe.map((item) => (
                            <tr key={item.imei} className="border-t border-slate-100">
                              <td className="px-3 py-1.5 font-mono text-[12px] font-bold text-slate-700">{item.imei}</td>
                              <td className="px-3 py-1.5 font-semibold text-slate-600">{item.baslik}</td>
                              <td className="px-3 py-1.5 font-mono text-[12px] font-bold text-slate-500">{item.urunId}</td>
                              <td className="px-3 py-1.5 font-bold text-rose-600">{item.cihazDurumu}</td>
                              <td className={`px-3 py-1.5 text-[12px] font-black ${item.islem === "ELLE BAK" ? "text-amber-600" : "text-emerald-600"}`}>{item.islem}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </details>
                )}
              </Kutu>
            );
          })()}

          <Kutu baslik="Grade'e göre stok" alt="Online kolonları o kanalda açık cihaz sayısıdır; bir cihaz birden fazla kanalda açık olabilir.">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-[13px]">
                <thead>
                  <tr className="text-left text-[11px] font-black uppercase tracking-wider text-slate-400">
                    <th className="pb-2">Grade</th>
                    <th className="pb-2 text-right">Stok</th>
                    <th className="pb-2 text-right text-emerald-600">Yenilemeye uygun</th>
                    <th className="pb-2 text-right text-violet-600">Online açık</th>
                    {(Object.keys(KANAL_ETIKET) as KanalKodu[]).map((kod) => (
                      <th key={kod} className="pb-2 text-right">
                        {KANAL_ETIKET[kod]}
                      </th>
                    ))}
                    <th className="pb-2 text-right text-orange-600">Uygun ama kapalı</th>
                  </tr>
                </thead>
                <tbody>
                  {rapor.gradeler.map((g) => (
                    <tr key={g.grade} className="border-t border-slate-100">
                      <td className="py-2 font-black" style={{ color: gradeRenk(g.grade) }}>
                        {g.grade}
                      </td>
                      <td className="py-2 text-right font-black text-slate-900">
                        {sayi(g.toplam)} <span className="text-[11px] font-bold text-slate-400">%{yuzde(g.toplam, rapor.toplam)}</span>
                      </td>
                      <td className="py-2 text-right font-bold text-emerald-600">{sayi(g.btk.UYGUN)}</td>
                      <td className="py-2 text-right font-black text-violet-600">{sayi(g.onlineAcik)}</td>
                      {(Object.keys(KANAL_ETIKET) as KanalKodu[]).map((kod) => (
                        <td key={kod} className="py-2 text-right font-bold text-slate-700">
                          {sayi(g.kanal[kod])}
                        </td>
                      ))}
                      <td className="py-2 text-right font-black text-orange-600">{sayi(g.uygunAmaKapali)}</td>
                    </tr>
                  ))}
                  <tr className="border-t-2 border-slate-200">
                    <td className="py-2 font-black text-slate-900">TOPLAM</td>
                    <td className="py-2 text-right font-black text-slate-900">{sayi(rapor.toplam)}</td>
                    <td className="py-2 text-right font-black text-emerald-600">{sayi(rapor.btk.UYGUN)}</td>
                    <td className="py-2 text-right font-black text-violet-600">{sayi(rapor.onlineAcik)}</td>
                    {(Object.keys(KANAL_ETIKET) as KanalKodu[]).map((kod) => (
                      <td key={kod} className="py-2 text-right font-black text-slate-900">
                        {sayi(rapor.kanal[kod])}
                      </td>
                    ))}
                    <td className="py-2 text-right font-black text-orange-600">{sayi(rapor.uygunAmaKapali)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </Kutu>

          <Kutu baslik="Mağaza / depo bazında" alt="Her depodaki stok, grade dağılımı, yenilemeye uygun ve online açık sayısı.">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-[13px]">
                <thead>
                  <tr className="text-left text-[11px] font-black uppercase tracking-wider text-slate-400">
                    <th className="pb-2">Depo</th>
                    <th className="pb-2 text-right">Stok</th>
                    {gradeKolonlari.map((grade) => (
                      <th key={grade} className="pb-2 text-right" style={{ color: gradeRenk(grade) }}>
                        {grade}
                      </th>
                    ))}
                    <th className="pb-2 text-right text-emerald-600">Uygun</th>
                    <th className="pb-2 text-right text-violet-600">Online açık</th>
                  </tr>
                </thead>
                <tbody>
                  {rapor.depolar.map((d) => (
                    <tr key={d.depo} className="border-t border-slate-100">
                      <td className="py-2 font-black text-slate-800">{d.depo}</td>
                      <td className="py-2 text-right font-black text-slate-900">{sayi(d.toplam)}</td>
                      {gradeKolonlari.map((grade) => (
                        <td key={grade} className="py-2 text-right font-bold text-slate-600">
                          {d.gradeler[grade] ? sayi(d.gradeler[grade]) : "-"}
                        </td>
                      ))}
                      <td className="py-2 text-right font-bold text-emerald-600">{sayi(d.uygun)}</td>
                      <td className="py-2 text-right font-black text-violet-600">{sayi(d.onlineAcik)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Kutu>
        </>
      )}
    </div>
  );
}
