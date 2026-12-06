"use client";

// CNETMOBIL - "N11 (Yeni)" Raporlar (yönetici, salt okunur)
// Panele senkronlanmış N11 siparişlerinden günlük satış, ürün sıralaması, durum dağılımı; panelden yapılan N11 işlemleri.

import React, { useCallback, useEffect, useState } from "react";

type Rapor = {
  gun: number;
  ilkKayit: string | null;
  toplam: { kalem: number; adet: number; ciro: number; iptal: number; iptalOrani: number };
  gunluk: { gun: string; kalem: number; adet: number; ciro: number; iptal: number }[];
  urunler: { urunId: string; urunAdi: string; adet: number; ciro: number }[];
  durumlar: { durum: string; kalem: number }[];
  islemler: { tur: string; durum: string; adet: number }[];
};

const DURUM_ETIKET: Record<string, string> = { Created: "Onay bekliyor", Picking: "Hazırlanıyor", Shipped: "Kargoda", Delivered: "Teslim edildi", Cancelled: "İptal", UnPacked: "Paket bozuldu", UnSupplied: "Tedarik edilemedi" };
const TUR_ETIKET: Record<string, string> = { ADET: "Adet güncelleme", OTOMATIK_PLAN: "Otomatik plan (yazılmadı)", SIPARIS_ONAY: "Sipariş onayı", IADE_ONAY: "İade onayı", IADE_ERTELE: "İade erteleme", IADE_RET: "İade reddi", SORU_CEVAP: "Soru cevabı", FIYAT: "Fiyat güncelleme" };

const sayi = (value: number) => value.toLocaleString("tr-TR");
const tl = (value: number) => `₺${Math.round(value).toLocaleString("tr-TR")}`;
const tarihTr = (iso: string) => iso.split("-").reverse().join(".");

function Kart({ etiket, deger, alt }: { etiket: string; deger: string; alt?: string }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="text-[12px] font-semibold text-slate-500">{etiket}</div>
      <div className="mt-1 text-[26px] font-black leading-tight text-slate-900">{deger}</div>
      {alt && <div className="text-[12px] font-semibold text-slate-400">{alt}</div>}
    </div>
  );
}

function csvIndir(rapor: Rapor) {
  const esc = (value: unknown) => `"${String(value ?? "").replace(/"/g, '""')}"`;
  const satirlar = [
    ["Tarih", "Siparis kalemi", "Adet", "Ciro", "Iptal"].map(esc).join(";"),
    ...rapor.gunluk.map((g) => [tarihTr(g.gun), g.kalem, g.adet, Math.round(g.ciro), g.iptal].map(esc).join(";")),
    "",
    ["Urun no", "Urun", "Adet", "Ciro"].map(esc).join(";"),
    ...rapor.urunler.map((u) => [u.urunId, u.urunAdi, u.adet, Math.round(u.ciro)].map(esc).join(";")),
  ];
  const blob = new Blob(["﻿" + satirlar.join("\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");

  a.href = url;
  a.download = `n11_rapor_${rapor.gun}_gun.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export default function N11Raporlar() {
  const [rapor, setRapor] = useState<Rapor | null>(null);
  const [gun, setGun] = useState(30);
  const [gecmisYukleniyor, setGecmisYukleniyor] = useState(false);
  const [bilgi, setBilgi] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const yukle = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const response = await fetch(`/api/n11-yeni/rapor?gun=${gun}`, { cache: "no-store", credentials: "same-origin" });
      const payload = await response.json().catch(() => null);

      if (!payload?.success) throw new Error(payload?.error || `HTTP ${response.status}`);

      setRapor(payload.rapor);
    } catch (e: any) {
      setError(e?.message || "Rapor okunamadı.");
    } finally {
      setLoading(false);
    }
  }, [gun]);

  useEffect(() => {
    void yukle();
  }, [yukle]);

  // N11'den son 30 günün siparişlerini okur (yalnız rapor için; IMEI ataması yapılmaz, N11'e yazılmaz)
  const gecmisiYukle = async () => {
    setGecmisYukleniyor(true);
    setError("");
    setBilgi("");

    try {
      const response = await fetch("/api/n11-yeni/siparisler", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "senkron", gecmis: true }) });
      const payload = await response.json().catch(() => null);

      if (!payload?.success) throw new Error(payload?.error || `HTTP ${response.status}`);

      setBilgi(`${payload.okunan} sipariş kalemi okundu, ${payload.yeni} yeni kayıt eklendi.${payload.hatalar?.length ? " Hata: " + payload.hatalar.join(" | ") : ""}`);
      await yukle();
    } catch (e: any) {
      setError(e?.message || "Geçmiş yüklenemedi.");
    } finally {
      setGecmisYukleniyor(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-[20px] font-black text-slate-900">N11 Raporları</div>
          <div className="text-[12px] font-semibold text-slate-500">
            Panele senkronlanan siparişlerden hesaplanır{rapor?.ilkKayit ? ` (ilk kayıt ${new Date(rapor.ilkKayit).toLocaleDateString("tr-TR", { timeZone: "Europe/Istanbul" })})` : ""}. Ciro = birim fiyat × adet, indirim ve komisyon hariç.
          </div>
        </div>
        <div className="flex gap-2">
          <select value={gun} onChange={(event) => setGun(Number(event.target.value))} className="h-10 rounded-lg border border-slate-200 px-3 text-[13px] font-semibold">
            <option value={7}>Son 7 gün</option>
            <option value={30}>Son 30 gün</option>
            <option value={90}>Son 90 gün</option>
          </select>
          <button type="button" disabled={gecmisYukleniyor || loading} onClick={() => void gecmisiYukle()} className="rounded-lg border border-slate-200 px-4 py-2 text-[13px] font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
            {gecmisYukleniyor ? "Okunuyor..." : "Geçmişi yükle (30 gün)"}
          </button>
          <button type="button" disabled={!rapor} onClick={() => rapor && csvIndir(rapor)} className="rounded-lg border border-slate-200 px-4 py-2 text-[13px] font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
            Excel indir
          </button>
          <button type="button" disabled={loading} onClick={() => void yukle()} className="rounded-lg border border-slate-200 px-4 py-2 text-[13px] font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
            {loading ? "Hesaplanıyor..." : "Yenile"}
          </button>
        </div>
      </div>

      {error && <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[13px] font-bold text-rose-700">{error}</div>}
      {bilgi && <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-[13px] font-bold text-emerald-800">{bilgi}</div>}

      {rapor && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Kart etiket="Ciro" deger={tl(rapor.toplam.ciro)} alt={`son ${rapor.gun} gün`} />
            <Kart etiket="Satılan adet" deger={sayi(rapor.toplam.adet)} alt={`${sayi(rapor.toplam.kalem)} sipariş kalemi`} />
            <Kart etiket="İptal / iade edilen" deger={sayi(rapor.toplam.iptal)} alt={`%${rapor.toplam.iptalOrani} iptal oranı`} />
            <Kart etiket="Ortalama sepet" deger={rapor.toplam.adet > 0 ? tl(rapor.toplam.ciro / rapor.toplam.adet) : "-"} alt="adet başına" />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="mb-2 text-[14px] font-black text-slate-900">Günlük satış</div>
              {rapor.gunluk.length === 0 ? (
                <div className="py-6 text-center text-[13px] font-bold text-slate-400">Bu aralıkta kayıt yok. Siparişler sekmesinden &quot;N11&apos;den yenile&quot; yap.</div>
              ) : (
                <div className="max-h-[360px] overflow-auto">
                  <table className="w-full text-[13px]">
                    <thead>
                      <tr className="text-left text-[12px] font-semibold text-slate-400">
                        <th className="py-1.5">Gün</th>
                        <th className="py-1.5 text-right">Adet</th>
                        <th className="py-1.5 text-right">Ciro</th>
                        <th className="py-1.5 text-right">İptal</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rapor.gunluk.map((g) => (
                        <tr key={g.gun} className="border-t border-slate-100">
                          <td className="py-1.5 font-semibold text-slate-700">{tarihTr(g.gun)}</td>
                          <td className="py-1.5 text-right font-black text-slate-900">{sayi(g.adet)}</td>
                          <td className="py-1.5 text-right font-semibold text-slate-700">{tl(g.ciro)}</td>
                          <td className="py-1.5 text-right font-semibold text-rose-600">{g.iptal || ""}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="mb-2 text-[14px] font-black text-slate-900">En çok satan ürünler</div>
              {rapor.urunler.length === 0 ? (
                <div className="py-6 text-center text-[13px] font-bold text-slate-400">Kayıt yok.</div>
              ) : (
                <div className="max-h-[360px] overflow-auto">
                  <table className="w-full text-[13px]">
                    <tbody>
                      {rapor.urunler.map((u) => (
                        <tr key={u.urunId} className="border-t border-slate-100 first:border-t-0">
                          <td className="py-1.5 pr-2 font-semibold text-slate-700">{u.urunAdi || u.urunId}</td>
                          <td className="py-1.5 text-right font-black text-slate-900">{sayi(u.adet)}</td>
                          <td className="py-1.5 pl-3 text-right font-semibold text-slate-500">{tl(u.ciro)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="mb-2 text-[14px] font-black text-slate-900">Sipariş durumları</div>
              <div className="flex flex-wrap gap-2">
                {rapor.durumlar.map((d) => (
                  <span key={d.durum} className="rounded-full bg-slate-100 px-3 py-1 text-[12px] font-bold text-slate-600">
                    {DURUM_ETIKET[d.durum] ?? d.durum}: {sayi(d.kalem)}
                  </span>
                ))}
                {rapor.durumlar.length === 0 && <span className="text-[13px] font-bold text-slate-400">Kayıt yok.</span>}
              </div>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="mb-2 text-[14px] font-black text-slate-900">Panelden yapılan N11 işlemleri</div>
              {rapor.islemler.length === 0 ? (
                <div className="text-[13px] font-bold text-slate-400">Bu aralıkta işlem yok.</div>
              ) : (
                <div className="space-y-0.5 text-[13px] font-semibold text-slate-700">
                  {rapor.islemler.map((i) => (
                    <div key={`${i.tur}-${i.durum}`}>
                      {TUR_ETIKET[i.tur] ?? i.tur} · {i.durum}: <b>{sayi(i.adet)}</b>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
