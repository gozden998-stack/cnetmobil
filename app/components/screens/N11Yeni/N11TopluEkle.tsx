"use client";

// CNETMOBIL - "N11 (Yeni)" Toplu cihaz ekleme (yönetici)
// IMEI listesi yapıştırılır / Excel-CSV yüklenir -> panel üç gruba ayırır:
//   1) mevcut N11 ürününe eklenecekler (tek tıkla, yalnız panel tablosu; N11'e yazmaz)
//   2) yeni ilan gereken varyantlar (ilan sihirbazı ilk IMEI ile açılır, diğerleri ilan oluşunca otomatik bağlanır)
//   3) engelliler (nedeniyle birlikte)

import React, { useState } from "react";
import * as XLSX from "xlsx";

type Varyant = { marka: string; model: string; hafiza: string; renk: string; grade: string; garanti: string };
type Satir = { imei: string; durum: "EKLENIR" | "YENI_ILAN" | "RENK_SOR" | "ENGEL"; varyant: Varyant | null; urunId: string; baslik: string; sebep: string };
type UrunGrubu = { urunId: string; baslik: string; imeiler: string[] };
type YeniGrup = { anahtar: string; varyant: Varyant; imeiler: string[]; gradeBelirsiz: boolean };
type RenkAdayi = { urunId: string; baslik: string; renk: string; acik: boolean; devralindi: boolean };
type RenkGrubu = YeniGrup & { adaylar: RenkAdayi[] };
type Plan = {
  satirlar: Satir[];
  urunGruplari: UrunGrubu[];
  yeniGruplar: YeniGrup[];
  renkGruplari: RenkGrubu[];
  ozet: { toplam: number; eklenecek: number; yeniIlan: number; renkSor: number; engelli: number; tekrar: number };
};
type EkleSonucu = { eklenen: number; atlanan: { imei: string; sebep: string }[]; urunler: { urunId: string; eklenen: number; hedef: number }[] };

const varyantMetni = (v: Varyant) => [v.marka, v.model, v.hafiza, v.renk, v.grade && `Grade ${v.grade}`, v.garanti].filter(Boolean).join(" · ");

export default function N11TopluEkle({ onIlanAc, baslangicMetin = "", onMetin }: { onIlanAc: (baslangicImei: string, ekImeiler: string[], grade: string) => void; baslangicMetin?: string; onMetin?: (metin: string) => void }) {
  const [metin, setMetinDurum] = useState(baslangicMetin);
  const setMetin = (deger: string) => {
    setMetinDurum(deger);
    onMetin?.(deger);
  };
  const [grade, setGrade] = useState("");
  const [renkSecim, setRenkSecim] = useState<Record<string, string>>({});
  const [plan, setPlan] = useState<Plan | null>(null);
  const [sonuc, setSonuc] = useState<EkleSonucu | null>(null);
  const [islemde, setIslemde] = useState(false);
  const [mesaj, setMesaj] = useState("");
  const [hata, setHata] = useState("");

  const istek = async (govde: unknown) => {
    const response = await fetch("/api/n11-yeni/toplu", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(govde) });
    const data = await response.json();

    if (!response.ok || !data?.success) throw new Error(data?.error || "İşlem yapılamadı.");

    return data;
  };

  const dosyaYukle = async (dosya: File | null) => {
    if (!dosya) return;

    setHata("");
    setMesaj("");

    try {
      const kitap = XLSX.read(await dosya.arrayBuffer(), { type: "array" });
      const rows = XLSX.utils.sheet_to_json<unknown[]>(kitap.Sheets[kitap.SheetNames[0]], { header: 1, defval: "", raw: false });
      const okunan = rows.map((satir) => satir.map((hucre) => String(hucre ?? "")).join(" ")).join("\n");

      setMetin(okunan);
      setPlan(null);
      setSonuc(null);
      setMesaj("Dosya okundu. 'Kontrol et'e bas.");
    } catch (e: any) {
      setHata(e?.message || "Dosya okunamadı.");
    }
  };

  const kontrolEt = async () => {
    setIslemde(true);
    setHata("");
    setMesaj("");
    setSonuc(null);

    try {
      const data = await istek({ action: "plan", metin, grade });

      setPlan(data as Plan);
    } catch (e: any) {
      setHata(e?.message || "Kontrol yapılamadı.");
    } finally {
      setIslemde(false);
    }
  };

  const ekle = async (gruplar: UrunGrubu[]) => {
    setIslemde(true);
    setHata("");

    try {
      const data = await istek({ action: "ekle", gruplar: gruplar.map((grup) => ({ urunId: grup.urunId, imeiler: grup.imeiler })) });

      const yeniPlan = await istek({ action: "plan", metin, grade });

      setPlan(yeniPlan as Plan);
      setSonuc(data as EkleSonucu);
      setMesaj(`${(data as EkleSonucu).eklenen} cihaz ürünlere eklendi.`);
    } catch (e: any) {
      setHata(e?.message || "Ekleme yapılamadı.");
    } finally {
      setIslemde(false);
    }
  };

  // Seçilen N11 ürününün rengi, bu marka+model+stok rengi için kaydedilir (bir daha sorulmaz), liste yeniden kontrol edilir
  const renkEsle = async (grup: RenkGrubu) => {
    const aday = grup.adaylar.find((item) => item.urunId === renkSecim[grup.anahtar]);

    if (!aday) return;

    setIslemde(true);
    setHata("");
    setMesaj("");

    try {
      await istek({ action: "renk-esle", marka: grup.varyant.marka, model: grup.varyant.model, stokRenk: grup.varyant.renk, n11Renk: aday.renk });
      setPlan((await istek({ action: "plan", metin, grade })) as Plan);
      setMesaj(`${grup.varyant.model} ${grup.varyant.renk} -> N11 rengi ${aday.renk} olarak kaydedildi.`);
    } catch (e: any) {
      setHata(e?.message || "Renk eşleşmesi kaydedilemedi.");
    } finally {
      setIslemde(false);
    }
  };

  const engelliler = plan?.satirlar.filter((satir) => satir.durum === "ENGEL") ?? [];
  const devralGerek = engelliler.some((satir) => satir.sebep.includes("devralınmadı"));

  // Açık N11 ürünlerinin bağlı IMEI'lerini panele kaydeder (yalnız panel tabloları; N11'e yazmaz), sonra listeyi yeniden kontrol eder
  const devral = async () => {
    setIslemde(true);
    setHata("");
    setMesaj("");

    try {
      const response = await fetch("/api/n11-yeni/anahtar", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "devral" }) });
      const data = await response.json();

      if (!response.ok || !data?.success) throw new Error(data?.error || "Devralma yapılamadı.");

      setPlan((await istek({ action: "plan", metin, grade })) as Plan);
      setMesaj(`${data.urun} ürün, ${data.cihaz} cihaz devralındı. Liste yeniden kontrol edildi.`);
    } catch (e: any) {
      setHata(e?.message || "Devralma yapılamadı.");
    } finally {
      setIslemde(false);
    }
  };

  const engelIndir = () => {
    const kitap = XLSX.utils.book_new();
    const sayfa = XLSX.utils.json_to_sheet(engelliler.map((satir) => ({ IMEI: satir.imei, Sebep: satir.sebep, Urun: satir.baslik })));

    XLSX.utils.book_append_sheet(kitap, sayfa, "Engelliler");
    XLSX.writeFile(kitap, `n11_toplu_engelliler_${new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Istanbul" })}.xlsx`);
  };

  return (
    <div className="space-y-4">
      <div>
        <div className="text-[20px] font-black text-slate-900">Toplu cihaz ekle</div>
        <div className="text-[12px] font-semibold text-slate-500">
          IMEI listesini yapıştır ya da Excel/CSV yükle (en fazla 500). Panel her cihazı N11&apos;deki ürününe eşler; N11&apos;e hiçbir şey yazılmaz.
        </div>
      </div>

      <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
        <textarea
          value={metin}
          onChange={(event) => {
            setMetin(event.target.value);
            setPlan(null);
          }}
          rows={6}
          placeholder={"Her satıra bir IMEI. İstersen yanına grade yaz: 350000000000001 A"}
          className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-[13px] outline-none focus:border-violet-400"
        />
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" disabled={islemde || !metin.trim()} onClick={() => void kontrolEt()} className="rounded-lg bg-violet-600 px-4 py-2 text-[13px] font-black text-white hover:bg-violet-700 disabled:opacity-50">
            {islemde ? "Kontrol ediliyor..." : "Kontrol et"}
          </button>
          <select
            value={grade}
            onChange={(event) => {
              setGrade(event.target.value);
              setPlan(null);
            }}
            className="h-9 rounded-lg border border-slate-200 px-2 text-[13px] font-bold text-slate-700"
          >
            <option value="">Grade: stoktan al</option>
            <option value="A">Hepsi A Kalite</option>
            <option value="B">Hepsi B Kalite</option>
            <option value="C">Hepsi C Kalite</option>
          </select>
          <label className="cursor-pointer rounded-lg border border-slate-200 px-4 py-2 text-[13px] font-bold text-slate-700 hover:bg-slate-50">
            Excel / CSV yükle
            <input type="file" accept=".xlsx,.xls,.csv,.txt" className="hidden" onChange={(event) => void dosyaYukle(event.target.files?.[0] ?? null)} />
          </label>
        </div>
      </div>

      {hata && <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[13px] font-bold text-rose-700">{hata}</div>}
      {mesaj && <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] font-bold text-amber-800">{mesaj}</div>}

      {sonuc && sonuc.atlanan.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[12px] font-semibold text-amber-900">
          Eklenemeyenler: {sonuc.atlanan.slice(0, 20).map((item) => `${item.imei} (${item.sebep})`).join("; ")}
          {sonuc.atlanan.length > 20 ? ` ... +${sonuc.atlanan.length - 20}` : ""}
        </div>
      )}

      {plan && (
        <>
          <div className="flex flex-wrap gap-2 text-[12px] font-black">
            <span className="rounded-full bg-slate-100 px-3 py-1 text-slate-700">Toplam {plan.ozet.toplam}</span>
            <span className="rounded-full bg-emerald-100 px-3 py-1 text-emerald-800">Mevcut ürüne eklenecek {plan.ozet.eklenecek}</span>
            <span className="rounded-full bg-violet-100 px-3 py-1 text-violet-800">Yeni ilan gereken {plan.ozet.yeniIlan}</span>
            {plan.ozet.renkSor > 0 && <span className="rounded-full bg-sky-100 px-3 py-1 text-sky-800">Renk seçilecek {plan.ozet.renkSor}</span>}
            <span className="rounded-full bg-rose-100 px-3 py-1 text-rose-800">Engelli {plan.ozet.engelli}</span>
            {plan.ozet.tekrar > 0 && <span className="rounded-full bg-amber-100 px-3 py-1 text-amber-800">Tekrar eden {plan.ozet.tekrar} (atlandı)</span>}
          </div>

          {plan.urunGruplari.length > 0 && (
            <div className="rounded-2xl border border-emerald-200 bg-white p-4">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div className="text-[14px] font-black text-emerald-900">1) Mevcut N11 ürününe eklenecekler</div>
                <button type="button" disabled={islemde} onClick={() => void ekle(plan.urunGruplari)} className="rounded-lg bg-emerald-600 px-4 py-2 text-[13px] font-black text-white hover:bg-emerald-700 disabled:opacity-50">
                  Hepsini ekle ({plan.ozet.eklenecek})
                </button>
              </div>
              <div className="divide-y divide-slate-100">
                {plan.urunGruplari.map((grup) => (
                  <div key={grup.urunId} className="py-2">
                    <div className="text-[13px] font-bold text-slate-900">
                      {grup.baslik} <span className="text-slate-400">· {grup.imeiler.length} cihaz</span>
                    </div>
                    <div className="font-mono text-[11px] text-slate-500">{grup.imeiler.slice(0, 8).join(", ")}{grup.imeiler.length > 8 ? ` ... +${grup.imeiler.length - 8}` : ""}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {plan.renkGruplari.length > 0 && (
            <div className="rounded-2xl border border-sky-200 bg-white p-4">
              <div className="mb-1 text-[14px] font-black text-sky-900">Renk seçilecek</div>
              <div className="mb-2 text-[12px] font-semibold text-slate-500">
                Model, bellek ve grade N11&apos;de var ama renk adı tutmadı. Hangi N11 ürününe gideceğini seç; seçim hatırlanır, bir daha sorulmaz.
              </div>
              <div className="divide-y divide-slate-100">
                {plan.renkGruplari.map((grup) => (
                  <div key={grup.anahtar} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <div>
                      <div className="text-[13px] font-bold text-slate-900">
                        {varyantMetni(grup.varyant)} <span className="text-slate-400">· {grup.imeiler.length} cihaz</span>
                      </div>
                      <div className="font-mono text-[11px] text-slate-500">{grup.imeiler.slice(0, 6).join(", ")}{grup.imeiler.length > 6 ? ` ... +${grup.imeiler.length - 6}` : ""}</div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={renkSecim[grup.anahtar] ?? ""}
                        onChange={(event) => setRenkSecim((onceki) => ({ ...onceki, [grup.anahtar]: event.target.value }))}
                        className="h-9 max-w-[320px] rounded-lg border border-slate-200 px-2 text-[12px] font-bold text-slate-700"
                      >
                        <option value="">N11&apos;de hangi renk?</option>
                        {grup.adaylar.map((aday) => (
                          <option key={aday.urunId} value={aday.urunId}>
                            {aday.renk || "(renksiz)"} · {aday.baslik}{aday.acik ? "" : " (kapalı)"}
                          </option>
                        ))}
                      </select>
                      <button type="button" disabled={islemde || !renkSecim[grup.anahtar]} onClick={() => void renkEsle(grup)} className="rounded-lg bg-sky-600 px-3 py-2 text-[12px] font-black text-white hover:bg-sky-700 disabled:opacity-50">
                        Eşle
                      </button>
                      <button type="button" onClick={() => onIlanAc(grup.imeiler[0], grup.imeiler.slice(1), grup.varyant.grade)} className="rounded-lg border border-violet-200 px-3 py-2 text-[12px] font-bold text-violet-700 hover:bg-violet-50">
                        Yeni ilan aç
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {plan.yeniGruplar.length > 0 && (
            <div className="rounded-2xl border border-violet-200 bg-white p-4">
              <div className="mb-1 text-[14px] font-black text-violet-900">2) Yeni ilan gereken varyantlar</div>
              <div className="mb-2 text-[12px] font-semibold text-slate-500">
                Varyant başına bir ilan açılır (katalogdan, önizlemeli). Aynı varyanttaki diğer IMEI&apos;ler ilan oluşunca otomatik bu ürüne bağlanır.
              </div>
              <div className="divide-y divide-slate-100">
                {plan.yeniGruplar.map((grup) => (
                  <div key={grup.anahtar} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <div>
                      <div className="text-[13px] font-bold text-slate-900">
                        {varyantMetni(grup.varyant)} <span className="text-slate-400">· {grup.imeiler.length} cihaz</span>
                      </div>
                      {grup.gradeBelirsiz && <div className="text-[11px] font-bold text-amber-700">Grade belirsiz: sihirbazda kontrol et.</div>}
                      <div className="font-mono text-[11px] text-slate-500">{grup.imeiler.slice(0, 6).join(", ")}{grup.imeiler.length > 6 ? ` ... +${grup.imeiler.length - 6}` : ""}</div>
                    </div>
                    <button type="button" onClick={() => onIlanAc(grup.imeiler[0], grup.imeiler.slice(1), grup.varyant.grade)} className="rounded-lg bg-violet-600 px-3 py-2 text-[12px] font-black text-white hover:bg-violet-700">
                      İlan aç
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {engelliler.length > 0 && (
            <div className="rounded-2xl border border-rose-200 bg-white p-4">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div className="text-[14px] font-black text-rose-900">3) Engelliler ({engelliler.length})</div>
                <button type="button" onClick={engelIndir} className="rounded-lg border border-slate-200 px-3 py-1.5 text-[12px] font-bold text-slate-700 hover:bg-slate-50">
                  Excel indir
                </button>
              </div>
              {devralGerek && (
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-violet-200 bg-violet-50 px-3 py-2">
                  <div className="text-[12px] font-bold text-violet-900">Bazı ürünler henüz devralınmamış. Devralma yalnız panele kaydeder, N11&apos;e hiçbir şey yazmaz.</div>
                  <button type="button" disabled={islemde} onClick={() => void devral()} className="rounded-lg bg-violet-600 px-3 py-1.5 text-[12px] font-black text-white hover:bg-violet-700 disabled:opacity-50">
                    Mevcut IMEI&apos;leri devral
                  </button>
                </div>
              )}
              <div className="max-h-72 divide-y divide-slate-100 overflow-auto">
                {engelliler.map((satir) => (
                  <div key={satir.imei} className="flex flex-wrap gap-x-3 py-1.5 text-[12px]">
                    <span className="font-mono font-bold text-slate-800">{satir.imei}</span>
                    <span className="font-semibold text-rose-700">{satir.sebep}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
