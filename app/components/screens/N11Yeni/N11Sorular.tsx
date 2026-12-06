"use client";

// CNETMOBIL - "N11 (Yeni)" Müşteri soruları (yönetici)
// N11 ürün sorularını listeler; cevap yazma N11'e yazar (varsayılan kapalı). Cevap ürün sayfasında herkese görünebilir.

import React, { useCallback, useEffect, useState } from "react";

type Soru = { id: string; urunId: string; urunAdi: string; konu: string; soru: string; cevap: string; panelde: boolean };

export default function N11Sorular() {
  const [sorular, setSorular] = useState<Soru[]>([]);
  const [durum, setDurum] = useState<"OPEN" | "CLOSED">("OPEN");
  const [sayfa, setSayfa] = useState(0);
  const [sayfaSayisi, setSayfaSayisi] = useState(1);
  const [toplam, setToplam] = useState(0);
  const [yazmaAcik, setYazmaAcik] = useState(false);
  const [loading, setLoading] = useState(false);
  const [islemde, setIslemde] = useState(false);
  const [error, setError] = useState("");
  const [mesaj, setMesaj] = useState("");
  const [cevaplar, setCevaplar] = useState<Record<string, string>>({});
  const [yasSn, setYasSn] = useState<number | null>(null);
  const [arama, setArama] = useState("");
  const [panelFiltre, setPanelFiltre] = useState<"hepsi" | "panelde" | "disarida">("hepsi");

  const yukle = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const response = await fetch(`/api/n11-yeni/sorular?durum=${durum}&sayfa=${sayfa}`, { cache: "no-store", credentials: "same-origin" });
      const payload = await response.json().catch(() => null);

      if (!payload?.success) throw new Error(payload?.error || `HTTP ${response.status}`);

      setSorular(Array.isArray(payload.sorular) ? payload.sorular : []);
      setSayfaSayisi(Number(payload.sayfaSayisi) || 1);
      setToplam(Number(payload.toplam) || 0);
      setYazmaAcik(Boolean(payload.yazmaAcik));
      setYasSn(payload.onbellekten ? Number(payload.yasSn) || 0 : null);
    } catch (e: any) {
      setError(e?.message || "Sorular okunamadı.");
      setSorular([]);
    } finally {
      setLoading(false);
    }
  }, [durum, sayfa]);

  useEffect(() => {
    void yukle();
  }, [yukle]);

  const cevapla = async (soru: Soru) => {
    const metin = (cevaplar[soru.id] ?? "").trim();

    if (!window.confirm(`Cevap N11'e gönderilecek ve ürün sayfasında görünebilir:\n\n${metin}\n\nGönderilsin mi?`)) return;

    setIslemde(true);
    setMesaj("");

    try {
      const response = await fetch("/api/n11-yeni/sorular", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: soru.id, cevap: metin }) });
      const payload = await response.json().catch(() => null);

      if (!payload?.success) throw new Error(payload?.error || `HTTP ${response.status}`);

      setMesaj("Cevap gönderildi.");
      setCevaplar((onceki) => ({ ...onceki, [soru.id]: "" }));
      await yukle();
    } catch (e: any) {
      setMesaj(e?.message || "Cevap gönderilemedi.");
    } finally {
      setIslemde(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-[20px] font-black text-slate-900">Müşteri Soruları</div>
          <div className="text-[12px] font-semibold text-slate-500">Cevap N11&apos;e yazar. {!yazmaAcik && "Şu an N11'e yazma kapalı (N11_YENI_YAZMA=on gerekir)."}</div>
        </div>
        <button type="button" onClick={() => void yukle()} disabled={loading} className="rounded-lg border border-slate-200 px-4 py-2 text-[13px] font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
          {loading ? "Okunuyor..." : "Yenile"}
        </button>
      </div>

      {yasSn !== null && !error && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-2 text-[12px] font-semibold text-slate-600">
          N11 soruları dakikada bir kez listeliyor; bu liste {yasSn} sn önce alındı. Yeni sorular için 1 dakika sonra Yenile'ye bas.
        </div>
      )}
      {error && <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[13px] font-bold text-rose-700">{error}</div>}
      {mesaj && <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] font-bold text-amber-800">{mesaj}</div>}

      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="mb-3 flex gap-2">
          {(
            [
              ["OPEN", "Cevap bekleyen"],
              ["CLOSED", "Cevaplanan (son 30 gün)"],
            ] as const
          ).map(([id, etiket]) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setDurum(id);
                setSayfa(0);
              }}
              className={`rounded-full px-4 py-1.5 text-[13px] font-bold ${durum === id ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}
            >
              {etiket}
            </button>
          ))}
        </div>

        <div className="mb-3 flex flex-wrap items-center gap-2">
          <input value={arama} onChange={(event) => setArama(event.target.value)} placeholder="Ürün veya soru ara" className="h-10 min-w-[220px] flex-1 rounded-lg border border-slate-200 px-3 text-[13px] font-semibold outline-none focus:border-slate-400" />
          <select value={panelFiltre} onChange={(event) => setPanelFiltre(event.target.value as typeof panelFiltre)} className="h-10 rounded-lg border border-slate-200 px-3 text-[13px] font-semibold">
            <option value="hepsi">Tüm sorular</option>
            <option value="panelde">Panelimizdeki ürünler</option>
            <option value="disarida">Panelde olmayan ürünler</option>
          </select>
        </div>

        {loading && sorular.length === 0 ? (
          <div className="py-10 text-center text-[14px] font-bold text-slate-400">Sorular okunuyor...</div>
        ) : sorular.length === 0 ? (
          <div className="py-10 text-center text-[14px] font-bold text-slate-400">{durum === "OPEN" ? "Cevap bekleyen soru yok." : "Cevaplanmış soru yok."}</div>
        ) : (
          <div className="space-y-3">
            {sorular
              .filter((soru) => (panelFiltre === "panelde" ? soru.panelde : panelFiltre === "disarida" ? !soru.panelde : true))
              .filter((soru) => !arama.trim() || `${soru.urunAdi} ${soru.soru} ${soru.konu}`.toLocaleLowerCase("tr-TR").includes(arama.trim().toLocaleLowerCase("tr-TR")))
              .map((soru) => (
              <div key={soru.id} className="rounded-xl border border-slate-200 p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="text-[13px] font-black text-slate-900">{soru.urunAdi || `Ürün ${soru.urunId}`}</div>
                  <span className="font-mono text-[11px] font-semibold text-slate-400">{soru.urunId}</span>
                  {!soru.panelde && <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-[12px] font-bold text-amber-700">Panelde bu ürün yok</span>}
                </div>
                {soru.konu && <div className="text-[12px] font-semibold text-slate-500">Konu: {soru.konu}</div>}
                <div className="mt-2 rounded-lg bg-slate-50 p-3 text-[14px] font-semibold text-slate-800">{soru.soru || "-"}</div>

                {soru.cevap ? (
                  <div className="mt-2 rounded-lg bg-emerald-50 p-3 text-[13px] font-semibold text-emerald-900">Cevap: {soru.cevap}</div>
                ) : (
                  <div className="mt-2 flex flex-wrap items-end gap-2">
                    <textarea
                      value={cevaplar[soru.id] ?? ""}
                      onChange={(event) => setCevaplar((onceki) => ({ ...onceki, [soru.id]: event.target.value.slice(0, 2000) }))}
                      placeholder="Cevabını yaz"
                      rows={2}
                      className="min-w-[260px] flex-1 rounded-lg border border-slate-200 p-2 text-[13px] font-semibold outline-none focus:border-slate-400"
                    />
                    <button
                      type="button"
                      disabled={islemde || !yazmaAcik || (cevaplar[soru.id] ?? "").trim().length < 3}
                      onClick={() => void cevapla(soru)}
                      className="rounded-lg bg-violet-600 px-4 py-2 text-[13px] font-black text-white hover:bg-violet-700 disabled:opacity-40"
                    >
                      Cevapla
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[12px] font-semibold text-slate-500">
          <div>{toplam} soru</div>
          <div className="flex items-center gap-2">
            <button type="button" disabled={sayfa <= 0} onClick={() => setSayfa((value) => Math.max(0, value - 1))} className="rounded-lg border border-slate-200 px-3 py-1.5 disabled:opacity-40">
              ‹
            </button>
            <span>
              {sayfa + 1} / {sayfaSayisi}
            </span>
            <button type="button" disabled={sayfa + 1 >= sayfaSayisi} onClick={() => setSayfa((value) => value + 1)} className="rounded-lg border border-slate-200 px-3 py-1.5 disabled:opacity-40">
              ›
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
