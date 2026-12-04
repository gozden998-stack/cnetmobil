"use client";

// CNETMOBIL - "N11 (Yeni)" Siparişler (yönetici)
// N11 siparişleri, otomatik atanan IMEI'ler, IMEI değiştirme, Excel indirme ve (kapalıysa devre dışı) N11'de onaylama.
// Müşteri için yalnız ad ve şehir gösterilir. N11 anlaşmalı kargo: takip bilgisi N11'den gelir.

import React, { useCallback, useEffect, useMemo, useState } from "react";

type SiparisImei = { imei: string; durum: string; durumAciklama: string };

type Siparis = {
  orderLineId: string;
  siparisNo: string;
  paketId: string;
  urunId: string;
  stokKodu: string;
  urunAdi: string;
  adet: number;
  fiyat: number | null;
  durum: string;
  musteri: string;
  sehir: string;
  kargoFirma: string;
  takipNo: string;
  sonHareket: string | null;
  imeiler: SiparisImei[];
  eksik: number;
};

type Grup = "yeni" | "hazirlaniyor" | "kargoda" | "teslim" | "iptal";

const GRUPLAR: { id: Grup; etiket: string; durumlar: string[] }[] = [
  { id: "yeni", etiket: "Yeni", durumlar: ["Created"] },
  { id: "hazirlaniyor", etiket: "Hazırlanıyor", durumlar: ["Picking"] },
  { id: "kargoda", etiket: "Kargoda", durumlar: ["Shipped"] },
  { id: "teslim", etiket: "Teslim edildi", durumlar: ["Delivered"] },
  { id: "iptal", etiket: "İptal / iade", durumlar: ["Cancelled", "UnPacked", "UnSupplied"] },
];

const DURUM_ETIKET: Record<string, string> = {
  Created: "Onay bekliyor",
  Picking: "Hazırlanıyor",
  Shipped: "Kargoda",
  Delivered: "Teslim edildi",
  Cancelled: "İptal",
  UnPacked: "Paket bozuldu",
  UnSupplied: "Tedarik edilemedi",
};

const sayi = (value: number) => value.toLocaleString("tr-TR");
const tl = (value: number | null) => (value === null ? "-" : `₺${Math.round(value).toLocaleString("tr-TR")}`);
const tarihSaat = (iso: string | null) => (iso ? new Date(iso).toLocaleString("tr-TR", { timeZone: "Europe/Istanbul", dateStyle: "short", timeStyle: "short" }) : "-");

function Etiket({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <span className={`inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-[12px] font-bold ${className || "bg-slate-100 text-slate-600"}`}>{children}</span>;
}

function csvIndir(liste: Siparis[]) {
  const esc = (value: unknown) => `"${String(value ?? "").replace(/"/g, '""')}"`;
  const satirlar = [
    ["Siparis no", "Tarih", "Musteri", "Sehir", "Urun", "Adet", "Fiyat", "IMEI", "N11 durum", "Kargo", "Takip no"].map(esc).join(";"),
    ...liste.map((s) =>
      [s.siparisNo, tarihSaat(s.sonHareket), s.musteri, s.sehir, s.urunAdi, s.adet, s.fiyat ?? "", s.imeiler.map((i) => i.imei).join(" / "), DURUM_ETIKET[s.durum] ?? s.durum, s.kargoFirma, s.takipNo].map(esc).join(";")
    ),
  ];
  const blob = new Blob(["﻿" + satirlar.join("\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");

  a.href = url;
  a.download = `n11_siparisler_${new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Istanbul" })}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export default function N11Siparisler() {
  const [siparisler, setSiparisler] = useState<Siparis[]>([]);
  const [yazmaAcik, setYazmaAcik] = useState(false);
  const [loading, setLoading] = useState(false);
  const [islemde, setIslemde] = useState(false);
  const [error, setError] = useState("");
  const [mesaj, setMesaj] = useState("");

  const [grup, setGrup] = useState<Grup>("yeni");
  const [arama, setArama] = useState("");
  const [siralama, setSiralama] = useState<"yeni" | "eski" | "urun_az" | "urun_za" | "musteri_az" | "tutar_yuksek" | "tutar_dusuk">("yeni");
  const [imeiFiltre, setImeiFiltre] = useState<"hepsi" | "atanmamis" | "atanmis" | "wingsm">("hepsi");
  const [secilen, setSecilen] = useState<Set<string>>(new Set());

  // IMEI değiştirme: hangi kalem/IMEI için açık, adaylar ve seçim
  const [degisen, setDegisen] = useState<{ orderLineId: string; eskiImei: string; urunId: string } | null>(null);
  const [adaylar, setAdaylar] = useState<string[]>([]);
  const [yeniImei, setYeniImei] = useState("");

  const yukle = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const response = await fetch("/api/n11-yeni/siparisler", { cache: "no-store", credentials: "same-origin" });
      const payload = await response.json().catch(() => null);

      if (!payload?.success) throw new Error(payload?.error || `HTTP ${response.status}`);

      setSiparisler(Array.isArray(payload.siparisler) ? payload.siparisler : []);
      setYazmaAcik(Boolean(payload.yazmaAcik));
    } catch (e: any) {
      setError(e?.message || "Siparişler okunamadı.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void yukle();
  }, [yukle]);

  const post = useCallback(async (govde: Record<string, unknown>) => {
    setIslemde(true);
    setMesaj("");

    try {
      const response = await fetch("/api/n11-yeni/siparisler", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(govde) });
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

  const senkronla = async () => {
    const sonuc = await post({ action: "senkron" });

    if (sonuc) {
      setMesaj(
        `N11'den ${sonuc.okunan} kalem okundu: ${sonuc.yeni} yeni, ${sonuc.atanan} IMEI atandı${sonuc.eksik ? `, ${sonuc.eksik} adet atanamadı` : ""}${sonuc.iptalEdilen ? `, ${sonuc.iptalEdilen} atama iptal edildi` : ""}.${
          sonuc.hatalar?.length ? ` Uyarı: ${sonuc.hatalar.join(" | ")}` : ""
        }`
      );
      await yukle();
    }
  };

  const degistirAc = async (siparis: Siparis, eskiImei: string) => {
    setDegisen({ orderLineId: siparis.orderLineId, eskiImei, urunId: siparis.urunId });
    setYeniImei("");
    setAdaylar([]);

    try {
      const response = await fetch(`/api/n11-yeni/siparisler?adaylar=${encodeURIComponent(siparis.urunId)}`, { cache: "no-store", credentials: "same-origin" });
      const payload = await response.json().catch(() => null);

      if (payload?.success) setAdaylar((payload.adaylar as { imei: string }[]).map((aday) => aday.imei));
    } catch {
      setAdaylar([]);
    }
  };

  const degistirKaydet = async () => {
    if (!degisen || !yeniImei) return;

    const sonuc = await post({ action: "imeiDegistir", orderLineId: degisen.orderLineId, eskiImei: degisen.eskiImei, yeniImei });

    if (sonuc) {
      setMesaj("IMEI değiştirildi.");
      setDegisen(null);
      await yukle();
    }
  };

  const onayla = async (lineIds: string[]) => {
    if (lineIds.length === 0) return;

    if (!window.confirm(`${lineIds.length} sipariş kalemi N11'de ONAYLANACAK (Hazırlanıyor durumuna geçer). Onaylıyor musun?`)) return;

    const sonuc = await post({ action: "onayla", lineIds });

    if (sonuc) {
      const sonuclar = (sonuc.sonuclar ?? []) as { lineId: string; basarili: boolean; mesaj: string }[];
      const basarili = sonuclar.filter((item) => item.basarili).length;

      setMesaj(`${basarili}/${sonuclar.length} kalem onaylandı.${sonuclar.filter((item) => !item.basarili).map((item) => ` ${item.lineId}: ${item.mesaj}`).join("")}`);
      setSecilen(new Set());
      await yukle();
    }
  };

  const sayilar = useMemo(() => {
    const harita: Record<Grup, number> = { yeni: 0, hazirlaniyor: 0, kargoda: 0, teslim: 0, iptal: 0 };

    for (const siparis of siparisler) {
      const g = GRUPLAR.find((item) => item.durumlar.includes(siparis.durum));

      if (g) harita[g.id] += 1;
    }

    return harita;
  }, [siparisler]);

  const gorunen = useMemo(() => {
    const durumlar = GRUPLAR.find((item) => item.id === grup)?.durumlar ?? [];
    const q = arama.trim().toLocaleLowerCase("tr-TR");

    const list = siparisler.filter((siparis) => {
      if (!durumlar.includes(siparis.durum)) return false;
      if (imeiFiltre === "atanmamis" && siparis.eksik === 0) return false;
      if (imeiFiltre === "atanmis" && siparis.imeiler.length === 0) return false;
      if (imeiFiltre === "wingsm" && !(["Shipped", "Delivered"].includes(siparis.durum) && siparis.imeiler.some((imei) => ["STOKTA", "TALEPTE"].includes(imei.durum)))) return false;
      if (!q) return true;

      return (
        siparis.siparisNo.includes(q) ||
        siparis.musteri.toLocaleLowerCase("tr-TR").includes(q) ||
        siparis.urunAdi.toLocaleLowerCase("tr-TR").includes(q) ||
        siparis.imeiler.some((imei) => imei.imei.includes(q))
      );
    });

    const zaman = (siparis: Siparis) => String(siparis.sonHareket ?? "");

    list.sort((a, b) => {
      switch (siralama) {
        case "eski":
          return zaman(a).localeCompare(zaman(b));
        case "urun_az":
          return a.urunAdi.localeCompare(b.urunAdi, "tr", { numeric: true }) || zaman(b).localeCompare(zaman(a));
        case "urun_za":
          return b.urunAdi.localeCompare(a.urunAdi, "tr", { numeric: true }) || zaman(b).localeCompare(zaman(a));
        case "musteri_az":
          return a.musteri.localeCompare(b.musteri, "tr") || zaman(b).localeCompare(zaman(a));
        case "tutar_yuksek":
          return (b.fiyat ?? 0) * b.adet - (a.fiyat ?? 0) * a.adet;
        case "tutar_dusuk":
          return (a.fiyat ?? 0) * a.adet - (b.fiyat ?? 0) * b.adet;
        default:
          return zaman(b).localeCompare(zaman(a));
      }
    });

    return list;
  }, [siparisler, grup, arama, siralama, imeiFiltre]);

  const yeniGrupta = grup === "yeni";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-[20px] font-black text-slate-900">N11 Siparişleri</div>
          <div className="text-[12px] font-semibold text-slate-500">Yeni siparişlere IMEI otomatik atanır (onaydan önce). Kargo N11 anlaşmalıdır; takip bilgisi N11&apos;den gelir.</div>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={() => csvIndir(gorunen)} disabled={gorunen.length === 0} className="rounded-lg border border-slate-200 px-4 py-2 text-[13px] font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
            Excel indir
          </button>
          <button type="button" onClick={() => void senkronla()} disabled={islemde} className="rounded-lg bg-violet-600 px-4 py-2 text-[13px] font-black text-white hover:bg-violet-700 disabled:opacity-50">
            {islemde ? "Okunuyor..." : "N11'den yenile"}
          </button>
        </div>
      </div>

      {error && <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[13px] font-bold text-rose-700">{error}</div>}
      {mesaj && <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] font-bold text-amber-800">{mesaj}</div>}

      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          {GRUPLAR.map((g) => (
            <button
              key={g.id}
              type="button"
              onClick={() => {
                setGrup(g.id);
                setSecilen(new Set());
              }}
              className={`rounded-full px-4 py-1.5 text-[13px] font-bold ${grup === g.id ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}
            >
              {g.etiket} {sayi(sayilar[g.id])}
            </button>
          ))}
          <input
            value={arama}
            onChange={(event) => setArama(event.target.value)}
            placeholder="Sipariş no, müşteri, ürün veya IMEI ara"
            className="ml-2 h-10 min-w-[240px] flex-1 rounded-lg border border-slate-200 px-3 text-[13px] font-semibold outline-none focus:border-slate-400"
          />
          <select value={imeiFiltre} onChange={(event) => setImeiFiltre(event.target.value as typeof imeiFiltre)} className="h-10 rounded-lg border border-slate-200 px-3 text-[13px] font-semibold">
            <option value="hepsi">IMEI: hepsi</option>
            <option value="atanmamis">IMEI atanamayanlar</option>
            <option value="atanmis">IMEI atananlar</option>
            <option value="wingsm">WingSM satışı girilmeyenler</option>
          </select>
          <select value={siralama} onChange={(event) => setSiralama(event.target.value as typeof siralama)} className="h-10 rounded-lg border border-slate-200 px-3 text-[13px] font-semibold">
            <option value="yeni">Sırala: yeniden eskiye</option>
            <option value="eski">Sırala: eskiden yeniye</option>
            <option value="urun_az">Sırala: ürün A → Z</option>
            <option value="urun_za">Sırala: ürün Z → A</option>
            <option value="musteri_az">Sırala: müşteri A → Z</option>
            <option value="tutar_yuksek">Sırala: tutar (yüksekten düşüğe)</option>
            <option value="tutar_dusuk">Sırala: tutar (düşükten yükseğe)</option>
          </select>
        </div>

        {yeniGrupta && gorunen.length > 0 && (
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-4 py-2.5">
            <div className="text-[13px] font-bold text-slate-600">
              {secilen.size} kalem seçili {!yazmaAcik && <span className="ml-2 text-[12px] font-semibold text-amber-700">N11&apos;de onaylama şu an kapalı (N11_YENI_YAZMA=on gerekir)</span>}
            </div>
            <button
              type="button"
              disabled={islemde || secilen.size === 0 || !yazmaAcik}
              onClick={() => void onayla(Array.from(secilen))}
              className="rounded-lg bg-emerald-600 px-4 py-2 text-[13px] font-black text-white hover:bg-emerald-700 disabled:opacity-40"
            >
              Seçilenleri N11&apos;de onayla
            </button>
          </div>
        )}

        {loading && siparisler.length === 0 ? (
          <div className="py-10 text-center text-[14px] font-bold text-slate-400">Siparişler okunuyor...</div>
        ) : gorunen.length === 0 ? (
          <div className="py-10 text-center text-[14px] font-bold text-slate-400">
            {siparisler.length === 0 ? "Henüz sipariş yok. \"N11'den yenile\" ile son 7 günün siparişlerini çek." : "Bu filtreyle sipariş yok."}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-[13px]">
              <thead>
                <tr className="text-left text-[12px] font-semibold text-slate-400">
                  {yeniGrupta && <th className="w-8 py-2 pr-2"></th>}
                  <th className="py-2 pr-3">Sipariş</th>
                  <th className="px-3 py-2">Ürün</th>
                  <th className="px-3 py-2">IMEI</th>
                  <th className="px-3 py-2">Durum</th>
                </tr>
              </thead>
              <tbody>
                {gorunen.map((siparis) => (
                  <tr key={siparis.orderLineId} className="border-t border-slate-100 align-top">
                    {yeniGrupta && (
                      <td className="py-3 pr-2">
                        <input
                          type="checkbox"
                          checked={secilen.has(siparis.orderLineId)}
                          onChange={() =>
                            setSecilen((onceki) => {
                              const sonraki = new Set(onceki);

                              if (sonraki.has(siparis.orderLineId)) sonraki.delete(siparis.orderLineId);
                              else sonraki.add(siparis.orderLineId);

                              return sonraki;
                            })
                          }
                        />
                      </td>
                    )}
                    <td className="py-3 pr-3">
                      <div className="font-mono text-[13px] font-bold text-slate-900">{siparis.siparisNo}</div>
                      <div className="text-[12px] font-semibold text-slate-500">{[siparis.musteri, siparis.sehir].filter(Boolean).join(" · ") || "-"}</div>
                      <div className="text-[11px] font-semibold text-slate-400">{tarihSaat(siparis.sonHareket)}</div>
                    </td>
                    <td className="px-3 py-3">
                      <div className="font-black text-slate-900">{siparis.urunAdi || "-"}</div>
                      <div className="text-[12px] font-semibold text-slate-500">
                        {siparis.adet} adet · {tl(siparis.fiyat)}
                      </div>
                    </td>
                    <td className="px-3 py-3">
                      <div className="space-y-1">
                        {siparis.imeiler.map((imei) => {
                          const uyari = ["Shipped", "Delivered"].includes(siparis.durum) && ["STOKTA", "TALEPTE"].includes(imei.durum);

                          return (
                            <div key={imei.imei} className="flex flex-wrap items-center gap-2">
                              <span className="font-mono text-[13px] font-bold text-slate-900">{imei.imei}</span>
                              <Etiket className={uyari ? "bg-amber-50 text-amber-700" : imei.durum === "STOKTA" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"}>
                                {uyari ? "WingSM satışı girilmedi" : imei.durumAciklama}
                              </Etiket>
                              {["Created", "Picking"].includes(siparis.durum) && (
                                <button type="button" onClick={() => void degistirAc(siparis, imei.imei)} className="text-[12px] font-bold text-violet-700 hover:underline">
                                  Değiştir
                                </button>
                              )}
                            </div>
                          );
                        })}
                        {siparis.eksik > 0 && <Etiket className="bg-rose-50 text-rose-700">{siparis.eksik} adet için IMEI atanamadı</Etiket>}
                        {siparis.imeiler.length === 0 && siparis.eksik === 0 && <span className="text-[12px] font-semibold text-slate-400">-</span>}

                        {degisen && degisen.orderLineId === siparis.orderLineId && (
                          <div className="mt-1 flex flex-wrap items-center gap-2 rounded-lg bg-slate-50 p-2">
                            <select value={yeniImei} onChange={(event) => setYeniImei(event.target.value)} className="h-9 rounded-lg border border-slate-200 px-2 font-mono text-[12px] font-semibold">
                              <option value="">Yeni IMEI seç ({adaylar.length} uygun)</option>
                              {adaylar.map((aday) => (
                                <option key={aday} value={aday}>
                                  {aday}
                                </option>
                              ))}
                            </select>
                            <button type="button" disabled={islemde || !yeniImei} onClick={() => void degistirKaydet()} className="rounded-lg bg-violet-600 px-3 py-1.5 text-[12px] font-black text-white disabled:opacity-40">
                              Kaydet
                            </button>
                            <button type="button" onClick={() => setDegisen(null)} className="text-[12px] font-bold text-slate-500">
                              Vazgeç
                            </button>
                          </div>
                        )}
                      </div>
                    </td>
                    <td className="px-3 py-3">
                      <Etiket className={siparis.durum === "Created" ? "bg-amber-50 text-amber-700" : ["Cancelled", "UnPacked", "UnSupplied"].includes(siparis.durum) ? "bg-rose-50 text-rose-700" : "bg-slate-100 text-slate-600"}>
                        {DURUM_ETIKET[siparis.durum] ?? siparis.durum}
                      </Etiket>
                      {siparis.kargoFirma && (
                        <div className="mt-1 text-[11px] font-semibold text-slate-400">
                          {siparis.kargoFirma}
                          {siparis.takipNo ? ` · ${siparis.takipNo}` : ""}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
