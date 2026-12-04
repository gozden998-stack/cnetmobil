"use client";

// CNETMOBIL - "N11 (Yeni)" İadeler (yönetici)
// N11'e gelen iade talepleri; onay / erteleme / ret (N11'e yazar, varsayılan kapalı). Müşteri için yalnız ad gösterilir.

import React, { useCallback, useEffect, useState } from "react";

type Imei = { imei: string; durum: string; durumAciklama: string };

type Talep = {
  id: string;
  durum: string;
  siparisNo: string;
  sebep: string;
  aciklama: string;
  talepTarihi: string;
  kalanSure: string;
  urunId: string;
  urunAdi: string;
  adet: number;
  birimFiyat: number | null;
  odenen: number | null;
  kargoUcreti: string;
  kargoFirma: string;
  takipNo: string;
  gonderen: string;
  musteri: string;
  imeiler: Imei[];
};

type Sebep = { id: string; deger: string };

const DURUMLAR: [string, string][] = [
  ["REQUESTED", "Yeni talepler"],
  ["APPROVAL_WAITING", "Değerlendirme bekliyor"],
  ["PENDED", "Ertelenenler"],
  ["APPROVED", "Onaylananlar"],
  ["DENIED", "Reddedilenler"],
  ["ALL", "Hepsi"],
];

const DURUM_ETIKET: Record<string, string> = {
  REQUESTED: "Talep geldi",
  APPROVAL_WAITING: "Değerlendirme bekliyor",
  CANCELLED: "İptal edildi",
  DENIED: "Reddedildi",
  PENDING: "Erteleme istendi",
  PENDED: "Ertelendi",
  APPROVED: "Onaylandı",
  MANUAL_REFUND: "Manuel iade",
};

const tl = (value: number | null) => (value === null ? "-" : `₺${Math.round(value).toLocaleString("tr-TR")}`);

function Etiket({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <span className={`inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-[12px] font-bold ${className || "bg-slate-100 text-slate-600"}`}>{children}</span>;
}

function csvIndir(liste: Talep[]) {
  const esc = (value: unknown) => `"${String(value ?? "").replace(/"/g, '""')}"`;
  const satirlar = [
    ["Iade no", "Siparis no", "Tarih", "Musteri", "Urun", "Adet", "Odenen", "Sebep", "Durum", "IMEI"].map(esc).join(";"),
    ...liste.map((t) => [t.id, t.siparisNo, t.talepTarihi, t.musteri, t.urunAdi, t.adet, t.odenen ?? "", t.sebep, DURUM_ETIKET[t.durum] ?? t.durum, t.imeiler.map((i) => i.imei).join(" / ")].map(esc).join(";")),
  ];
  const blob = new Blob(["﻿" + satirlar.join("\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");

  a.href = url;
  a.download = `n11_iadeler_${new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Istanbul" })}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export default function N11Iadeler() {
  const [talepler, setTalepler] = useState<Talep[]>([]);
  const [durum, setDurum] = useState("REQUESTED");
  const [sayfa, setSayfa] = useState(0);
  const [sayfaSayisi, setSayfaSayisi] = useState(1);
  const [toplam, setToplam] = useState(0);
  const [yazmaAcik, setYazmaAcik] = useState(false);
  const [loading, setLoading] = useState(false);
  const [islemde, setIslemde] = useState(false);
  const [error, setError] = useState("");
  const [mesaj, setMesaj] = useState("");

  const [sebepler, setSebepler] = useState<{ ret: Sebep[]; erteleme: Sebep[] } | null>(null);
  const [acik, setAcik] = useState<{ id: string; tur: "ertele" | "reddet" } | null>(null);
  const [sebepId, setSebepId] = useState("");
  const [gun, setGun] = useState("3");
  const [not, setNot] = useState("");

  const yukle = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const response = await fetch(`/api/n11-yeni/iadeler?durum=${durum}&sayfa=${sayfa}`, { cache: "no-store", credentials: "same-origin" });
      const payload = await response.json().catch(() => null);

      if (!payload?.success) throw new Error(payload?.error || `HTTP ${response.status}`);

      setTalepler(Array.isArray(payload.talepler) ? payload.talepler : []);
      setSayfaSayisi(Number(payload.sayfaSayisi) || 1);
      setToplam(Number(payload.toplam) || 0);
      setYazmaAcik(Boolean(payload.yazmaAcik));
    } catch (e: any) {
      setError(e?.message || "İadeler okunamadı.");
      setTalepler([]);
    } finally {
      setLoading(false);
    }
  }, [durum, sayfa]);

  useEffect(() => {
    void yukle();
  }, [yukle]);

  const post = async (govde: Record<string, unknown>) => {
    setIslemde(true);
    setMesaj("");

    try {
      const response = await fetch("/api/n11-yeni/iadeler", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(govde) });
      const payload = await response.json().catch(() => null);

      if (!payload?.success) throw new Error(payload?.error || `HTTP ${response.status}`);

      return true;
    } catch (e: any) {
      setMesaj(e?.message || "İşlem yapılamadı.");

      return false;
    } finally {
      setIslemde(false);
    }
  };

  const formAc = async (id: string, tur: "ertele" | "reddet") => {
    setAcik({ id, tur });
    setSebepId("");
    setNot("");

    if (!sebepler) {
      try {
        const response = await fetch("/api/n11-yeni/iadeler?sebepler=1", { cache: "no-store", credentials: "same-origin" });
        const payload = await response.json().catch(() => null);

        if (payload?.success) setSebepler({ ret: payload.ret ?? [], erteleme: payload.erteleme ?? [] });
        else setMesaj(payload?.error || "Sebepler okunamadı.");
      } catch {
        setMesaj("Sebepler okunamadı.");
      }
    }
  };

  const onayla = async (talep: Talep) => {
    if (!window.confirm(`İade talebi ${talep.id} (${talep.urunAdi}) ONAYLANACAK. Onaylıyor musun?`)) return;

    if (await post({ action: "onayla", id: talep.id })) {
      setMesaj("İade onaylandı.");
      await yukle();
    }
  };

  const formKaydet = async () => {
    if (!acik) return;

    const govde = acik.tur === "ertele" ? { action: "ertele", id: acik.id, sebepId, gun: Number(gun), not } : { action: "reddet", id: acik.id, sebepId, not };

    if (!window.confirm(acik.tur === "ertele" ? "Değerlendirme ertelenecek. Onaylıyor musun?" : "İade talebi REDDEDİLECEK. Onaylıyor musun?")) return;

    if (await post(govde)) {
      setMesaj(acik.tur === "ertele" ? "Değerlendirme ertelendi." : "İade reddedildi.");
      setAcik(null);
      await yukle();
    }
  };

  const liste = acik?.tur === "ertele" ? sebepler?.erteleme ?? [] : sebepler?.ret ?? [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-[20px] font-black text-slate-900">N11 İadeleri</div>
          <div className="text-[12px] font-semibold text-slate-500">Onay, erteleme ve ret N11&apos;e yazar. {!yazmaAcik && "Şu an N11'e yazma kapalı (N11_YENI_YAZMA=on gerekir)."}</div>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={() => csvIndir(talepler)} disabled={talepler.length === 0} className="rounded-lg border border-slate-200 px-4 py-2 text-[13px] font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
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
          {DURUMLAR.map(([id, etiket]) => (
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

        {loading && talepler.length === 0 ? (
          <div className="py-10 text-center text-[14px] font-bold text-slate-400">İadeler okunuyor...</div>
        ) : talepler.length === 0 ? (
          <div className="py-10 text-center text-[14px] font-bold text-slate-400">Bu durumda iade talebi yok.</div>
        ) : (
          <div className="space-y-3">
            {talepler.map((talep) => (
              <div key={talep.id} className="rounded-xl border border-slate-200 p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="text-[15px] font-black text-slate-900">{talep.urunAdi || "Ürün"}</div>
                    <div className="text-[12px] font-semibold text-slate-500">
                      Sipariş <span className="font-mono">{talep.siparisNo}</span> · {talep.musteri || "-"} · {talep.adet} adet · ödenen {tl(talep.odenen)}
                    </div>
                    <div className="mt-1 text-[12px] font-semibold text-slate-600">
                      Sebep: {talep.sebep || "-"}
                      {talep.aciklama ? ` · "${talep.aciklama}"` : ""}
                    </div>
                    <div className="mt-1 text-[11px] font-semibold text-slate-400">
                      Talep {talep.talepTarihi || "-"}
                      {talep.kalanSure ? ` · değerlendirme için kalan: ${talep.kalanSure}` : ""}
                      {talep.kargoFirma ? ` · ${talep.kargoFirma}${talep.takipNo ? ` ${talep.takipNo}` : ""}` : ""}
                      {talep.kargoUcreti ? ` · kargo: ${talep.kargoUcreti}` : ""}
                    </div>
                  </div>
                  <Etiket className={talep.durum === "REQUESTED" || talep.durum === "APPROVAL_WAITING" ? "bg-amber-50 text-amber-700" : talep.durum === "DENIED" ? "bg-rose-50 text-rose-700" : talep.durum === "APPROVED" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"}>
                    {DURUM_ETIKET[talep.durum] ?? talep.durum}
                  </Etiket>
                </div>

                <div className="mt-2 text-[12px] font-semibold text-slate-500">
                  {talep.imeiler.length > 0 ? (
                    <>
                      Siparişten atanan IMEI:{" "}
                      {talep.imeiler.map((imei) => (
                        <span key={imei.imei} className="mr-2">
                          <span className="font-mono font-bold text-slate-800">{imei.imei}</span> ({imei.durumAciklama})
                        </span>
                      ))}
                    </>
                  ) : (
                    "IMEI bilinmiyor (bu sipariş panelden IMEI atanmadan önce gelmiş olabilir)."
                  )}
                </div>

                {(talep.durum === "REQUESTED" || talep.durum === "APPROVAL_WAITING" || talep.durum === "PENDED") && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button type="button" disabled={islemde || !yazmaAcik} onClick={() => void onayla(talep)} className="rounded-lg bg-emerald-600 px-3 py-1.5 text-[12px] font-black text-white hover:bg-emerald-700 disabled:opacity-40">
                      Onayla
                    </button>
                    <button type="button" disabled={islemde || !yazmaAcik} onClick={() => void formAc(talep.id, "ertele")} className="rounded-lg border border-slate-200 px-3 py-1.5 text-[12px] font-black text-slate-700 hover:bg-slate-50 disabled:opacity-40">
                      Ertele
                    </button>
                    <button type="button" disabled={islemde || !yazmaAcik} onClick={() => void formAc(talep.id, "reddet")} className="rounded-lg border border-rose-200 px-3 py-1.5 text-[12px] font-black text-rose-700 hover:bg-rose-50 disabled:opacity-40">
                      Reddet
                    </button>
                  </div>
                )}

                {acik && acik.id === talep.id && (
                  <div className="mt-3 flex flex-wrap items-end gap-2 rounded-lg bg-slate-50 p-3">
                    <label className="text-[12px] font-bold text-slate-600">
                      {acik.tur === "ertele" ? "Erteleme sebebi" : "Ret sebebi"}
                      <select value={sebepId} onChange={(event) => setSebepId(event.target.value)} className="mt-1 block h-9 min-w-[220px] rounded-lg border border-slate-200 px-2 text-[13px] font-semibold">
                        <option value="">Seç</option>
                        {liste.map((sebep) => (
                          <option key={sebep.id} value={sebep.id}>
                            {sebep.deger}
                          </option>
                        ))}
                      </select>
                    </label>
                    {acik.tur === "ertele" && (
                      <label className="text-[12px] font-bold text-slate-600">
                        Gün
                        <input value={gun} onChange={(event) => setGun(event.target.value.replace(/\D/g, "").slice(0, 2))} className="mt-1 block h-9 w-16 rounded-lg border border-slate-200 px-2 text-[13px] font-semibold" />
                      </label>
                    )}
                    <label className="min-w-[220px] flex-1 text-[12px] font-bold text-slate-600">
                      Açıklama
                      <input value={not} onChange={(event) => setNot(event.target.value)} className="mt-1 block h-9 w-full rounded-lg border border-slate-200 px-2 text-[13px] font-semibold" />
                    </label>
                    <button type="button" disabled={islemde || !sebepId} onClick={() => void formKaydet()} className="rounded-lg bg-violet-600 px-4 py-2 text-[12px] font-black text-white disabled:opacity-40">
                      Gönder
                    </button>
                    <button type="button" onClick={() => setAcik(null)} className="text-[12px] font-bold text-slate-500">
                      Vazgeç
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[12px] font-semibold text-slate-500">
          <div>{toplam} talep</div>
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
