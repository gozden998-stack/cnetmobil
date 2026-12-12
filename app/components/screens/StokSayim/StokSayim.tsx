"use client";

// CNETMOBIL - Depo sayımı (SADECE YÖNETİCİ): barkod okuyucuyla IMEI okut, sayım başındaki stokla karşılaştır.
// Stok kaydını DEĞİŞTİRMEZ; yalnız fark gösterir (eksik = sistemde var okutulmadı, fazla = okutuldu ama bu depoda beklenmiyor).

import React, { useCallback, useEffect, useRef, useState } from "react";

type Sonuc = "TAMAM" | "BASKA_DEPO" | "DURUM_FARKLI" | "YOK";

type Sayim = {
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

type Okuma = { imei: string; sonuc: Sonuc; urun: string | null; bilgi: string | null; okutma: string };
type Eksik = { imei: string; urun: string | null; grade: string | null };

type Gorunum = { imei: string; sonuc: Sonuc | "TEKRAR" | "GECERSIZ"; urun: string | null; bilgi: string | null };

const SONUC_STIL: Record<Gorunum["sonuc"], { etiket: string; kutu: string; ses: number }> = {
  TAMAM: { etiket: "Tamam", kutu: "border-emerald-200 bg-emerald-50 text-emerald-800", ses: 880 },
  TEKRAR: { etiket: "Tekrar", kutu: "border-amber-200 bg-amber-50 text-amber-800", ses: 440 },
  BASKA_DEPO: { etiket: "Başka depo", kutu: "border-amber-200 bg-amber-50 text-amber-800", ses: 330 },
  DURUM_FARKLI: { etiket: "Stokta değil", kutu: "border-orange-200 bg-orange-50 text-orange-800", ses: 330 },
  YOK: { etiket: "Sistemde yok", kutu: "border-rose-200 bg-rose-50 text-rose-800", ses: 200 },
  GECERSIZ: { etiket: "Geçersiz", kutu: "border-rose-200 bg-rose-50 text-rose-800", ses: 200 },
};

const tarihSaat = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("tr-TR", { timeZone: "Europe/Istanbul", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "—";

function csvIndir(sayim: Sayim, eksik: Eksik[], fazla: Okuma[]) {
  const kacis = (v: string | null | undefined) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const satirlar = [["Tür", "IMEI", "Ürün", "Not"].join(";")];

  eksik.forEach((e) => satirlar.push(["EKSİK (sistemde var, okutulmadı)", `'${e.imei}`, kacis(e.urun), kacis(e.grade)].join(";")));
  fazla.forEach((f) => satirlar.push([`FAZLA (${SONUC_STIL[f.sonuc].etiket})`, `'${f.imei}`, kacis(f.urun), kacis(f.bilgi)].join(";")));

  const blob = new Blob(["﻿" + satirlar.join("\r\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");

  a.href = url;
  a.download = `sayim_${sayim.depo}_${sayim.id}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export default function StokSayim() {
  const [depolar, setDepolar] = useState<string[]>(["CNET"]);
  const [depo, setDepo] = useState("CNET");
  const [gecmis, setGecmis] = useState<Sayim[]>([]);
  const [sayim, setSayim] = useState<Sayim | null>(null);
  const [son, setSon] = useState<Gorunum[]>([]);
  const [rapor, setRapor] = useState<{ eksik: Eksik[]; fazla: Okuma[] } | null>(null);
  const [deger, setDeger] = useState("");
  const [error, setError] = useState("");
  const [yukleniyor, setYukleniyor] = useState(false);
  const [ses, setSes] = useState(true);

  const girisRef = useRef<HTMLInputElement | null>(null);
  const kuyruk = useRef<string[]>([]);
  const isliyor = useRef(false);
  const sayimRef = useRef<Sayim | null>(null);
  const audioRef = useRef<AudioContext | null>(null);

  sayimRef.current = sayim;

  const odakla = useCallback(() => {
    window.setTimeout(() => girisRef.current?.focus(), 30);
  }, []);

  const bip = useCallback(
    (frekans: number) => {
      if (!ses) return;

      try {
        const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;

        audioRef.current = audioRef.current ?? new Ctx();

        const ctx = audioRef.current;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();

        osc.frequency.value = frekans;
        gain.gain.value = 0.08;
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.12);
      } catch {
        // ses çalınamadıysa sessiz geç
      }
    },
    [ses]
  );

  const gecmisYukle = useCallback(async (hedefDepo: string) => {
    try {
      const response = await fetch(`/api/stok-sayim?depo=${encodeURIComponent(hedefDepo)}`, { cache: "no-store", credentials: "same-origin" });
      const data = await response.json();

      if (!data?.success) throw new Error(data?.error || "Sayımlar okunamadı.");

      if (Array.isArray(data.depolar)) setDepolar(data.depolar);

      setGecmis(data.sayimlar || []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Sayımlar okunamadı.");
    }
  }, []);

  useEffect(() => {
    void gecmisYukle(depo);
  }, [depo, gecmisYukle]);

  const sayimAc = useCallback(
    async (id: number) => {
      setError("");
      setRapor(null);
      setYukleniyor(true);

      try {
        const response = await fetch(`/api/stok-sayim?id=${id}`, { cache: "no-store", credentials: "same-origin" });
        const data = await response.json();

        if (!data?.success) throw new Error(data?.error || "Sayım açılamadı.");

        setSayim(data.sayim);
        setSon((data.son || []).map((o: Okuma) => ({ imei: o.imei, sonuc: o.sonuc, urun: o.urun, bilgi: o.bilgi })));
        odakla();
      } catch (e) {
        setError(e instanceof Error ? e.message : "Sayım açılamadı.");
      } finally {
        setYukleniyor(false);
      }
    },
    [odakla]
  );

  const baslat = async () => {
    setError("");
    setRapor(null);
    setYukleniyor(true);

    try {
      const response = await fetch("/api/stok-sayim", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ action: "baslat", depo }),
      });
      const data = await response.json();

      if (!data?.success) throw new Error(data?.error || "Sayım başlatılamadı.");

      setSayim(data.sayim);
      setSon((data.son || []).map((o: Okuma) => ({ imei: o.imei, sonuc: o.sonuc, urun: o.urun, bilgi: o.bilgi })));
      void gecmisYukle(depo);
      odakla();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Sayım başlatılamadı.");
    } finally {
      setYukleniyor(false);
    }
  };

  // Okutmalar sırayla işlenir: barkod okuyucu çok hızlı art arda gönderse de hiçbiri kaybolmaz.
  const kuyruguIsle = useCallback(async () => {
    if (isliyor.current) return;

    isliyor.current = true;

    try {
      while (kuyruk.current.length > 0) {
        const hedef = sayimRef.current;
        const imei = kuyruk.current.shift() as string;

        if (!hedef || hedef.durum !== "ACIK") break;

        try {
          const response = await fetch("/api/stok-sayim", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            credentials: "same-origin",
            body: JSON.stringify({ action: "okut", id: hedef.id, imei }),
          });
          const data = await response.json();

          if (!data?.success) throw new Error(data?.error || "Okutma kaydedilemedi.");

          const o = data.okutma;
          const gorunum: Gorunum = !o.gecerli
            ? { imei, sonuc: "GECERSIZ", urun: null, bilgi: o.mesaj }
            : { imei: o.imei, sonuc: o.tekrar ? "TEKRAR" : o.sonuc, urun: o.urun, bilgi: o.tekrar ? "Bu sayımda zaten okutuldu" : o.bilgi };

          bip(SONUC_STIL[gorunum.sonuc].ses);
          setSon((onceki) => [gorunum, ...onceki].slice(0, 30));

          if (data.sayim) setSayim(data.sayim);
        } catch (e) {
          setError(e instanceof Error ? e.message : "Okutma kaydedilemedi.");
          bip(200);
        }
      }
    } finally {
      isliyor.current = false;
    }
  }, [bip]);

  const okut = (ham: string) => {
    const temiz = ham.trim();

    if (!temiz) return;

    kuyruk.current.push(temiz);
    void kuyruguIsle();
  };

  const bitir = async () => {
    if (!sayim) return;
    if (!window.confirm(`Sayım kapatılsın mı? Okunmayan ${sayim.eksik} cihaz "eksik" olarak raporlanır, sonra yeni okutma yapılamaz.`)) return;

    setYukleniyor(true);

    try {
      const response = await fetch("/api/stok-sayim", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ action: "bitir", id: sayim.id }),
      });
      const data = await response.json();

      if (!data?.success) throw new Error(data?.error || "Sayım kapatılamadı.");

      setSayim(data.sayim);
      void gecmisYukle(depo);
      await raporAc(data.sayim.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Sayım kapatılamadı.");
    } finally {
      setYukleniyor(false);
    }
  };

  const raporAc = async (id: number) => {
    setError("");

    try {
      const response = await fetch(`/api/stok-sayim?id=${id}&rapor=1`, { cache: "no-store", credentials: "same-origin" });
      const data = await response.json();

      if (!data?.success) throw new Error(data?.error || "Rapor okunamadı.");

      setSayim(data.sayim);
      setRapor({ eksik: data.eksik || [], fazla: data.fazla || [] });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Rapor okunamadı.");
    }
  };

  const acik = sayim?.durum === "ACIK";
  const yuzde = sayim && sayim.beklenen > 0 ? Math.min(100, Math.round((sayim.tamam / sayim.beklenen) * 100)) : 0;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <div>
          <h1 className="text-xl font-black text-slate-900">Depo sayımı</h1>
          <p className="text-[12px] font-bold text-slate-500">Barkodu okut, sistemdeki stokla karşılaştır. Stok kaydı değiştirilmez.</p>
        </div>

        <div className="ml-auto flex flex-wrap items-center gap-2">
          <select
            value={depo}
            onChange={(e) => {
              setDepo(e.target.value);
              setSayim(null);
              setRapor(null);
              setSon([]);
            }}
            disabled={acik}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-[13px] font-black text-slate-700 disabled:opacity-60"
          >
            {depolar.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>

          {!sayim && (
            <button type="button" onClick={() => void baslat()} disabled={yukleniyor} className="rounded-xl bg-cyan-600 px-5 py-2.5 text-[13px] font-black text-white hover:bg-cyan-700 disabled:opacity-50">
              {gecmis.some((g) => g.durum === "ACIK") ? "Açık sayıma devam et" : "Sayımı başlat"}
            </button>
          )}

          {sayim && (
            <button
              type="button"
              onClick={() => {
                setSayim(null);
                setRapor(null);
                setSon([]);
                void gecmisYukle(depo);
              }}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-[13px] font-black text-slate-700 hover:bg-slate-50"
            >
              Sayım listesi
            </button>
          )}

          <label className="flex items-center gap-1.5 text-[12px] font-bold text-slate-600">
            <input type="checkbox" checked={ses} onChange={(e) => setSes(e.target.checked)} /> Ses
          </label>
        </div>
      </div>

      {error && <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[13px] font-bold text-rose-700">{error}</div>}

      {!sayim && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-3 text-[13px] font-black text-slate-700">{depo} son sayımlar</div>
          {gecmis.length === 0 ? (
            <div className="text-[13px] font-bold text-slate-500">Bu depoda henüz sayım yok. “Sayımı başlat” ile ilkini aç.</div>
          ) : (
            <div className="divide-y divide-slate-100">
              {gecmis.map((g) => (
                <div key={g.id} className="flex flex-wrap items-center gap-3 py-2.5 text-[13px]">
                  <span className="font-black text-slate-800">#{g.id}</span>
                  <span className={`rounded-md px-2 py-0.5 text-[11px] font-black ${g.durum === "ACIK" ? "bg-emerald-100 text-emerald-700" : "bg-slate-100 text-slate-600"}`}>{g.durum === "ACIK" ? "Açık" : "Kapalı"}</span>
                  <span className="text-slate-500">{tarihSaat(g.baslangic)}</span>
                  <span className="font-bold text-slate-700">
                    {g.tamam}/{g.beklenen} okundu · {g.eksik} eksik · {g.fazla} fazla
                  </span>
                  <div className="ml-auto flex gap-2">
                    {g.durum === "ACIK" ? (
                      <button type="button" onClick={() => void sayimAc(g.id)} className="rounded-lg bg-cyan-600 px-3 py-1.5 text-[12px] font-black text-white hover:bg-cyan-700">
                        Devam et
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setSayim(g);
                          void raporAc(g.id);
                        }}
                        className="rounded-lg border border-slate-200 px-3 py-1.5 text-[12px] font-black text-slate-700 hover:bg-slate-50"
                      >
                        Raporu aç
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {sayim && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[
              { ad: "Beklenen", v: sayim.beklenen, renk: "text-slate-900" },
              { ad: "Okutulan (tamam)", v: sayim.tamam, renk: "text-emerald-600" },
              { ad: "Kalan (eksik)", v: sayim.eksik, renk: "text-amber-600" },
              { ad: "Fazla", v: sayim.fazla, renk: "text-rose-600" },
            ].map((k) => (
              <div key={k.ad} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="text-[12px] font-bold text-slate-500">{k.ad}</div>
                <div className={`text-3xl font-black ${k.renk}`}>{k.v}</div>
              </div>
            ))}
          </div>

          <div className="h-2 overflow-hidden rounded-full bg-slate-200">
            <div className="h-full bg-emerald-500 transition-all" style={{ width: `${yuzde}%` }} />
          </div>

          {acik && (
            <div className="rounded-2xl border-2 border-cyan-400 bg-white p-4 shadow-sm">
              <div className="mb-2 flex items-center gap-2 text-[12px] font-bold text-slate-500">
                <span>
                  Sayım #{sayim.id} · {sayim.depo} · {tarihSaat(sayim.baslangic)}
                </span>
                <button type="button" onClick={() => void bitir()} disabled={yukleniyor} className="ml-auto rounded-lg bg-slate-900 px-4 py-2 text-[12px] font-black text-white hover:bg-slate-700 disabled:opacity-50">
                  Sayımı bitir
                </button>
              </div>
              <input
                ref={girisRef}
                autoFocus
                inputMode="numeric"
                autoComplete="off"
                value={deger}
                onChange={(e) => setDeger(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    okut(deger);
                    setDeger("");
                  }
                }}
                onBlur={odakla}
                placeholder="Barkodu okutun (IMEI)"
                className="w-full rounded-xl border border-slate-300 px-4 py-4 font-mono text-xl font-black text-slate-900 outline-none focus:border-cyan-500"
              />
            </div>
          )}

          {!acik && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-[13px] font-bold text-slate-600">
              Bu sayım kapalı ({tarihSaat(sayim.bitis)}). Aşağıda eksik ve fazla cihaz raporu var.
            </div>
          )}

          {acik && son.length > 0 && (
            <div className="space-y-1.5">
              {son.map((s, i) => (
                <div key={`${s.imei}-${i}`} className={`flex flex-wrap items-center gap-3 rounded-xl border px-3 py-2 text-[13px] ${SONUC_STIL[s.sonuc].kutu}`}>
                  <code className="font-mono text-[12px] font-black">{s.imei}</code>
                  <span className="font-bold">{s.urun || "—"}</span>
                  {s.bilgi && <span className="text-[12px] opacity-80">{s.bilgi}</span>}
                  <span className="ml-auto text-[12px] font-black">{SONUC_STIL[s.sonuc].etiket}</span>
                </div>
              ))}
            </div>
          )}

          {!rapor && !acik && (
            <button type="button" onClick={() => void raporAc(sayim.id)} className="rounded-xl bg-cyan-600 px-5 py-2.5 text-[13px] font-black text-white hover:bg-cyan-700">
              Raporu göster
            </button>
          )}

          {acik && (
            <button type="button" onClick={() => void raporAc(sayim.id)} className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-[13px] font-black text-slate-700 hover:bg-slate-50">
              Anlık eksik/fazla raporu
            </button>
          )}

          {rapor && (
            <div className="space-y-4">
              <div className="flex items-center gap-2">
                <div className="text-[14px] font-black text-slate-800">Rapor</div>
                <button type="button" onClick={() => csvIndir(sayim, rapor.eksik, rapor.fazla)} className="ml-auto rounded-xl border border-slate-200 bg-white px-4 py-2 text-[13px] font-black text-emerald-700 hover:bg-slate-50">
                  Excel (CSV) indir
                </button>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="mb-2 text-[13px] font-black text-amber-700">Eksik: sistemde var, okutulmadı ({rapor.eksik.length})</div>
                {rapor.eksik.length === 0 ? (
                  <div className="text-[13px] font-bold text-slate-500">Eksik cihaz yok.</div>
                ) : (
                  <div className="max-h-96 overflow-auto">
                    <table className="w-full text-left text-[12px]">
                      <tbody>
                        {rapor.eksik.map((e) => (
                          <tr key={e.imei} className="border-t border-slate-100">
                            <td className="py-1.5 pr-3 font-mono font-black">{e.imei}</td>
                            <td className="py-1.5 pr-3 font-bold text-slate-700">{e.urun || "—"}</td>
                            <td className="py-1.5 text-slate-500">{e.grade || ""}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="mb-2 text-[13px] font-black text-rose-700">Fazla: okutuldu ama bu depoda beklenmiyor ({rapor.fazla.length})</div>
                {rapor.fazla.length === 0 ? (
                  <div className="text-[13px] font-bold text-slate-500">Fazla cihaz yok.</div>
                ) : (
                  <div className="max-h-96 overflow-auto">
                    <table className="w-full text-left text-[12px]">
                      <tbody>
                        {rapor.fazla.map((f) => (
                          <tr key={f.imei} className="border-t border-slate-100">
                            <td className="py-1.5 pr-3 font-mono font-black">{f.imei}</td>
                            <td className="py-1.5 pr-3 font-bold text-slate-700">{f.urun || "—"}</td>
                            <td className="py-1.5 pr-3 text-slate-500">{f.bilgi || ""}</td>
                            <td className="py-1.5 font-black text-rose-700">{SONUC_STIL[f.sonuc].etiket}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
