"use client";

// CNETMOBIL - "N11 (Yeni)" İlan aç (yönetici)
// Stoktaki bir IMEI için N11'de yeni ilan: cihaz → aynı varyant var mı → katalog seç → fiyat/KDV/kargo → önizle → gönder.
// N11'e gönderme varsayılan kapalıdır (N11_YENI_YAZMA=on). Aynı varyant N11'de varsa yeni ilan açılmaz, cihaz o ürüne eklenir.

import React, { useCallback, useEffect, useState } from "react";

type Varyant = { marka: string; model: string; hafiza: string; renk: string; grade: string; garanti: string };

type Cihaz = { imei: string; varyant: Varyant; pil: string; depo: string; gradeBelirsiz: boolean; ham: { grade: string; garanti: string } };

type Varsayilan = { vatRate: number | null; hazirlikGunu: number | null; kargoSablonu: string; kategoriId: number | null; kategoriUrunSayisi: number };

type Aday = {
  katalogId: string;
  kategoriId: string;
  baslik: string;
  usc: string;
  kullanilmis: boolean;
  mevcutUrun?: { urunId: string; baslik: string; acik: boolean } | null;
  yenilenmis: boolean;
  hatirlanan: boolean;
  eslesme: { model: boolean; hafiza: boolean; renk: boolean; grade: boolean; garanti: boolean };
  puan: number;
};

type Plan = { gecerli: boolean; hatalar: string[]; uyarilar: string[]; baslik: string; sku: Record<string, any> | null; yazmaAcik: boolean; mevcut?: { urunId: string; baslik: string; acik: boolean } | null };

type AcilanIlan = { imei: string; taskId: string; baslik: string; durum: string; urunId: string; mesaj: string; tarih: string };

const DURUM_ETIKET: Record<string, string> = { BEKLIYOR: "N11 işliyor", BAGLANDI: "Ürüne bağlandı", HATA: "Hata", REDDEDILDI: "Reddedildi" };

const tarihSaat = (iso: string) => new Date(iso).toLocaleString("tr-TR", { timeZone: "Europe/Istanbul", dateStyle: "short", timeStyle: "short" });

function Etiket({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <span className={`inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-[12px] font-bold ${className || "bg-slate-100 text-slate-600"}`}>{children}</span>;
}

// "12AY", "12 ay" -> "12 Ay Garantili" (yalnız ay sayısı anlaşılırsa; aksi halde olduğu gibi bırakır)
function garantiDuzelt(deger: string): string {
  const sade = deger.toLocaleLowerCase("tr-TR").split(" ").join("").replace("garantili", "").replace("ay", "");

  return sade !== "" && sade.length <= 2 && !Number.isNaN(Number(sade)) ? `${Number(sade)} Ay Garantili` : deger;
}

const girdiSinifi = "mt-1 block h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-[13px] font-semibold outline-none focus:border-slate-400";

// baslangicImei/ekImeiler: toplu eklemeden gelir (ilk IMEI için ilan açılır, aynı varyanttaki ek IMEI'ler ilan oluşunca otomatik bağlanır)
export default function N11IlanAc({ baslangicImei, baslangicGrade, ekImeiler, onBitti }: { baslangicImei?: string; baslangicGrade?: string; ekImeiler?: string[]; onBitti?: () => void } = {}) {
  const [imei, setImei] = useState("");
  const [cihaz, setCihaz] = useState<Cihaz | null>(null);
  const [engel, setEngel] = useState<string | null>(null);
  const [mevcut, setMevcut] = useState<{ urunId: string; baslik: string; acik: boolean } | null>(null);
  const [varsayilan, setVarsayilan] = useState<Varsayilan | null>(null);
  const [yazmaAcik, setYazmaAcik] = useState(false);

  const [varyant, setVaryant] = useState<Varyant>({ marka: "", model: "", hafiza: "", renk: "", grade: "", garanti: "" });
  const [adaylar, setAdaylar] = useState<Aday[] | null>(null);
  const [aramaBasliklari, setAramaBasliklari] = useState<string[]>([]);
  const [secilenKatalog, setSecilenKatalog] = useState<Aday | null>(null);

  const [satis, setSatis] = useState("");
  const [liste, setListe] = useState("");
  const [vatRate, setVatRate] = useState("");
  const [hazirlik, setHazirlik] = useState("");
  const [kargo, setKargo] = useState("");

  const [plan, setPlan] = useState<Plan | null>(null);
  const [islemde, setIslemde] = useState(false);
  const [mesaj, setMesaj] = useState("");
  const [hata, setHata] = useState("");
  const [ilanlar, setIlanlar] = useState<AcilanIlan[]>([]);
  const [sorgulaniyor, setSorgulaniyor] = useState(false);
  const [sorguMesaji, setSorguMesaji] = useState("");

  const ilanlariYukle = useCallback(async (sorgula = false) => {
    if (sorgula) {
      setSorgulaniyor(true);
      setSorguMesaji("");
    }

    try {
      const response = await fetch(`/api/n11-yeni/ilan?acilan=1${sorgula ? "&sorgula=1" : ""}`, { cache: "no-store", credentials: "same-origin" });
      const payload = await response.json().catch(() => null);

      if (payload?.success) {
        const liste: AcilanIlan[] = payload.ilanlar ?? [];

        setIlanlar(liste);

        if (sorgula) {
          const bekleyen = liste.filter((ilan) => ilan.durum === "BEKLIYOR").length;
          const hatali = liste.filter((ilan) => ilan.durum === "HATA").length;

          setSorguMesaji(
            `Sorgulandı (${new Date().toLocaleTimeString("tr-TR", { timeZone: "Europe/Istanbul", hour: "2-digit", minute: "2-digit" })}): ${bekleyen} bekliyor, ${hatali} hatalı.${bekleyen > 0 ? " Bekleyen ilan N11'de oluştuysa Online ekranında YENİLE'ye basınca bağlanır." : ""}`
          );
        }
      } else if (sorgula) {
        setSorguMesaji(String(payload?.error || "Sorgu başarısız."));
      }
    } catch {
      if (sorgula) setSorguMesaji("Sorgu yapılamadı (bağlantı hatası).");
    } finally {
      if (sorgula) setSorgulaniyor(false);
    }
  }, []);

  useEffect(() => {
    void ilanlariYukle();
  }, [ilanlariYukle]);

  useEffect(() => {
    if (baslangicImei) {
      setImei(baslangicImei);
      void cihazGetir(baslangicImei);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baslangicImei]);

  const post = async (govde: Record<string, unknown>) => {
    setIslemde(true);
    setHata("");

    try {
      const response = await fetch("/api/n11-yeni/ilan", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(govde) });
      const payload = await response.json().catch(() => null);

      if (!payload?.success) throw new Error(payload?.error || `HTTP ${response.status}`);

      return payload as Record<string, any>;
    } catch (e: any) {
      setHata(e?.message || "İşlem yapılamadı.");

      return null;
    } finally {
      setIslemde(false);
    }
  };

  const cihazGetir = async (imeiDegeri?: string) => {
    const hedefImei = (imeiDegeri ?? imei).trim();

    setIslemde(true);
    setHata("");
    setMesaj("");
    setCihaz(null);
    setEngel(null);
    setMevcut(null);
    setAdaylar(null);
    setSecilenKatalog(null);
    setPlan(null);

    try {
      const response = await fetch(`/api/n11-yeni/ilan?imei=${encodeURIComponent(hedefImei)}`, { cache: "no-store", credentials: "same-origin" });
      const payload = await response.json().catch(() => null);

      if (!payload?.success) throw new Error(payload?.error || `HTTP ${response.status}`);

      setCihaz(payload.cihaz);
      setVaryant(baslangicGrade ? { ...payload.cihaz.varyant, grade: baslangicGrade } : payload.cihaz.varyant);
      setEngel(payload.engel ?? null);
      setMevcut(payload.mevcut ?? null);
      setVarsayilan(payload.varsayilan);
      setYazmaAcik(Boolean(payload.yazmaAcik));
      setVatRate(payload.varsayilan?.vatRate === null || payload.varsayilan?.vatRate === undefined ? "" : String(payload.varsayilan.vatRate));
      setHazirlik(payload.varsayilan?.hazirlikGunu ? String(payload.varsayilan.hazirlikGunu) : "");
      setKargo(payload.varsayilan?.kargoSablonu ?? "");
    } catch (e: any) {
      setHata(e?.message || "Cihaz okunamadı.");
    } finally {
      setIslemde(false);
    }
  };

  const mevcutaEkle = async (hedefUrun: { urunId: string; baslik: string; acik: boolean } | null = mevcut) => {
    if (!hedefUrun || !cihaz) return;

    setIslemde(true);
    setHata("");

    try {
      const response = await fetch("/api/n11-yeni/anahtar", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "ekle", urunId: hedefUrun.urunId, imeiler: [cihaz.imei] }) });
      const payload = await response.json().catch(() => null);

      if (!payload?.success) throw new Error(payload?.error || `HTTP ${response.status}`);

      if (payload.atlanan?.length) throw new Error(payload.atlanan.map((item: { sebep: string }) => item.sebep).join(" "));

      setMesaj(`Cihaz "${hedefUrun.baslik}" ürününe eklendi. Olması gereken adet ${payload.hedef} oldu. N11 adedi otomatik artırılır (otomatik yazma açıksa, birkaç saniye içinde). Artmazsa Ürünler sekmesinde ürünün detayında "N11 adedini ${payload.hedef} yap" ile güncelle.`);
      setCihaz(null);
      setImei("");
    } catch (e: any) {
      setHata(e?.message || "Cihaz eklenemedi.");
    } finally {
      setIslemde(false);
    }
  };

  const katalogAra = async () => {
    setPlan(null);
    setSecilenKatalog(null);

    const sonuc = await post({ action: "katalogAra", varyant });

    if (sonuc) {
      setAdaylar(sonuc.adaylar as Aday[]);
      setAramaBasliklari(sonuc.arananBasliklar as string[]);
    }
  };

  const girdi = () => ({
    imei: cihaz?.imei ?? imei.trim(),
    varyant,
    katalogId: secilenKatalog?.katalogId ?? "",
    katalogBasligi: secilenKatalog?.baslik ?? "",
    katalogUsc: secilenKatalog?.usc ?? "",
    satis: Number(satis.replace(",", ".")),
    liste: liste.trim() ? Number(liste.replace(",", ".")) : null,
    vatRate: Number(vatRate),
    hazirlikGunu: Number(hazirlik),
    kargoSablonu: kargo,
    ekImeiler: ekImeiler ?? [],
  });

  const onizle = async () => {
    const sonuc = await post({ action: "plan", ...girdi() });

    if (sonuc) setPlan(sonuc.plan as Plan);
  };

  const ilanAc = async () => {
    if (!plan?.gecerli) return;

    if (secilenKatalog && !secilenKatalog.eslesme.model && !window.confirm(`DİKKAT: Seçtiğin katalog ürününün adı cihazın modeliyle uyuşmuyor görünüyor.\n\nCihaz: ${plan.baslik}\nKatalog: ${secilenKatalog.baslik}\n\nDoğru ürün olduğundan emin misin?`)) return;

    if (!window.confirm(`${plan.baslik}\n\nSatış fiyatı ₺${plan.sku?.salePrice}, stok kodu (IMEI) ${plan.sku?.stockCode}.\nBu ilan N11'de AÇILACAK. Onaylıyor musun?`)) return;

    const sonuc = await post({ action: "ac", ...girdi() });

    if (sonuc) {
      setMesaj(`İlan N11'e gönderildi (görev ${sonuc.taskId}). N11 işleyince ürün bir sonraki yenilemede (en geç ~15 dk) oluşur ve cihaz otomatik bağlanır. Aşağıdaki listeden durumu sorgulayabilirsin.`);
      setCihaz(null);
      setAdaylar(null);
      setSecilenKatalog(null);
      setPlan(null);
      setImei("");
      await ilanlariYukle();
      onBitti?.();
    }
  };

  const degisti = (alan: keyof Varyant, deger: string) => {
    setVaryant((onceki) => ({ ...onceki, [alan]: deger }));
    setAdaylar(null);
    setSecilenKatalog(null);
    setPlan(null);
  };

  const engelsiz = cihaz && !engel;

  return (
    <div className="space-y-4">
      <div>
        <div className="text-[20px] font-black text-slate-900">N11&apos;de İlan Aç</div>
        <div className="text-[12px] font-semibold text-slate-500">
          Stoktaki bir IMEI için N11&apos;de yeni ilan açar. Aynı varyant N11&apos;de varsa yeni ilan açılmaz, cihaz o ürüne eklenir. {!yazmaAcik && "N11'e gönderme şu an kapalı (N11_YENI_YAZMA=on gerekir); önizleme çalışır."}
        </div>
      </div>

      {ekImeiler && ekImeiler.length > 0 && (
        <div className="rounded-xl border border-violet-200 bg-violet-50 px-4 py-3 text-[13px] font-bold text-violet-900">
          Toplu ekleme: bu varyanttan {ekImeiler.length} IMEI daha var. İlan oluşunca onlar da otomatik bu ürüne bağlanacak.
        </div>
      )}
      {hata && <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[13px] font-bold text-rose-700">{hata}</div>}
      {mesaj && <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] font-bold text-amber-800">{mesaj}</div>}

      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="mb-2 text-[14px] font-black text-slate-900">1) Cihaz</div>
        <div className="flex flex-wrap items-center gap-2">
          <input value={imei} onChange={(event) => setImei(event.target.value.replace(/\D/g, "").slice(0, 15))} placeholder="IMEI (15 hane)" className="h-10 w-64 rounded-lg border border-slate-200 px-3 font-mono text-[13px] font-semibold outline-none focus:border-slate-400" />
          <button type="button" disabled={islemde || imei.length !== 15} onClick={() => void cihazGetir()} className="rounded-lg bg-slate-900 px-4 py-2 text-[13px] font-black text-white disabled:opacity-40">
            Cihazı getir
          </button>
        </div>

        {cihaz && (
          <div className="mt-4 space-y-3">
            {engel && <div className="rounded-lg bg-rose-50 p-3 text-[13px] font-bold text-rose-700">{engel}</div>}

            {mevcut && !engel && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-violet-50 p-3">
                <div className="text-[13px] font-bold text-violet-900">
                  Bu varyant N11&apos;de zaten var: {mevcut.baslik}
                  <div className="text-[12px] font-semibold text-violet-800">N11 aynı katalog ürününü ikinci kez açtırmaz. Cihazı bu ürüne ekleyebilirsin (N11 adedi otomatik artırılır).</div>
                </div>
                <button type="button" disabled={islemde} onClick={() => void mevcutaEkle(mevcut)} className="rounded-lg bg-violet-600 px-4 py-2 text-[13px] font-black text-white hover:bg-violet-700 disabled:opacity-40">
                  Bu ürüne ekle
                </button>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
              {(
                [
                  ["marka", "Marka"],
                  ["model", "Model"],
                  ["hafiza", "Hafıza"],
                  ["renk", "Renk"],
                ] as const
              ).map(([alan, etiket]) => (
                <label key={alan} className="text-[12px] font-bold text-slate-600">
                  {etiket}
                  <input value={varyant[alan]} onChange={(event) => degisti(alan, event.target.value)} className={girdiSinifi} />
                </label>
              ))}
              <label className="text-[12px] font-bold text-slate-600">
                Grade
                <select value={varyant.grade} onChange={(event) => degisti("grade", event.target.value)} className={girdiSinifi}>
                  <option value="">Seç{cihaz.gradeBelirsiz ? ` (stokta: ${cihaz.ham.grade || "-"})` : ""}</option>
                  <option value="A Kalite">A Kalite</option>
                  <option value="B Kalite">B Kalite</option>
                  <option value="C Kalite">C Kalite</option>
                </select>
              </label>
              <label className="text-[12px] font-bold text-slate-600">
                Garanti
                <input value={varyant.garanti} onChange={(event) => degisti("garanti", event.target.value)} onBlur={() => degisti("garanti", garantiDuzelt(varyant.garanti))} placeholder="12 Ay Garantili" className={girdiSinifi} />
              </label>
            </div>
            <div className="text-[12px] font-semibold text-slate-400">
              IMEI {cihaz.imei}
              {cihaz.pil ? ` · pil ${cihaz.pil}` : ""}
              {cihaz.depo ? ` · ${cihaz.depo}` : ""} · N11 başlığı: <b className="text-slate-600">{["Yenilenmiş", varyant.marka, varyant.model, varyant.hafiza, varyant.renk, varyant.grade, varyant.garanti].filter(Boolean).join(" ")}</b>
            </div>
          </div>
        )}
      </div>

      {engelsiz && !mevcut && (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
            <div className="text-[14px] font-black text-slate-900">2) N11 kataloğundan ürün seç</div>
            <button type="button" disabled={islemde || !varyant.marka || !varyant.model} onClick={() => void katalogAra()} className="rounded-lg bg-violet-600 px-4 py-2 text-[13px] font-black text-white hover:bg-violet-700 disabled:opacity-40">
              {islemde && !adaylar ? "Aranıyor..." : "Katalogda ara"}
            </button>
          </div>

          {adaylar && (
            <>
              <div className="mb-2 text-[11px] font-semibold text-slate-400">Aranan: {aramaBasliklari.join(" · ")}</div>
              {adaylar.length === 0 ? (
                <div className="rounded-lg bg-amber-50 p-3 text-[13px] font-bold text-amber-800">Katalogda eşleşen yenilenmiş ürün bulunamadı. Marka, model, hafıza ve renk yazımını kontrol edip tekrar ara.</div>
              ) : (
                <div className="max-h-[320px] overflow-auto rounded-lg border border-slate-100">
                  <table className="w-full text-[13px]">
                    <tbody>
                      {adaylar.map((aday) => {
                        const secilemez = aday.kullanilmis || !aday.yenilenmis;

                        return (
                          <tr key={aday.katalogId} className={`border-t border-slate-100 first:border-t-0 ${secilemez ? "opacity-60" : ""}`}>
                            <td className="w-8 px-3 py-2">
                              <input type="radio" name="katalog" disabled={secilemez} checked={secilenKatalog?.katalogId === aday.katalogId} onChange={() => { setSecilenKatalog(aday); setPlan(null); }} />
                            </td>
                            <td className="py-2 pr-3">
                              <div className="font-bold text-slate-900">{aday.baslik}</div>
                              <div className="font-mono text-[11px] font-semibold text-slate-400">katalog {aday.katalogId}{aday.usc ? ` · barkod ${aday.usc}` : ""}</div>
                            </td>
                            <td className="py-2 pr-3">
                              <div className="flex flex-wrap gap-1">
                                {aday.hatirlanan && <Etiket className="bg-violet-50 text-violet-700">Daha önce seçildi</Etiket>}
                                {aday.kullanilmis && <Etiket className="bg-rose-50 text-rose-700">Mağazada kullanılıyor</Etiket>}
                                {aday.kullanilmis && aday.mevcutUrun && aday.eslesme.model && aday.eslesme.hafiza && aday.eslesme.renk && aday.eslesme.grade && aday.eslesme.garanti && (
                                  <button type="button" disabled={islemde} onClick={() => void mevcutaEkle(aday.mevcutUrun ?? null)} className="rounded-md bg-violet-600 px-2 py-0.5 text-[11px] font-black text-white hover:bg-violet-700 disabled:opacity-40">
                                    Cihazı bu ürüne ekle
                                  </button>
                                )}
                                {!aday.yenilenmis && <Etiket className="bg-rose-50 text-rose-700">Yenilenmiş değil</Etiket>}
                                {!aday.eslesme.model && <Etiket className="bg-amber-50 text-amber-700">Model farklı (kontrol et)</Etiket>}
                                {aday.eslesme.renk && <Etiket className="bg-emerald-50 text-emerald-700">Renk</Etiket>}
                                {aday.eslesme.hafiza && <Etiket className="bg-emerald-50 text-emerald-700">Hafıza</Etiket>}
                                {aday.eslesme.grade && <Etiket className="bg-emerald-50 text-emerald-700">Grade</Etiket>}
                                {aday.eslesme.garanti && <Etiket className="bg-emerald-50 text-emerald-700">Garanti</Etiket>}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {engelsiz && !mevcut && secilenKatalog && (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="mb-2 text-[14px] font-black text-slate-900">3) Fiyat ve ilan ayarları</div>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <label className="text-[12px] font-bold text-slate-600">
              Satış fiyatı (₺)
              <input value={satis} onChange={(event) => { setSatis(event.target.value.replace(/[^\d,.]/g, "")); setPlan(null); }} className={girdiSinifi} />
            </label>
            <label className="text-[12px] font-bold text-slate-600">
              Liste fiyatı (₺, ops.)
              <input value={liste} onChange={(event) => { setListe(event.target.value.replace(/[^\d,.]/g, "")); setPlan(null); }} className={girdiSinifi} />
            </label>
            <label className="text-[12px] font-bold text-slate-600">
              KDV %
              <select value={vatRate} onChange={(event) => { setVatRate(event.target.value); setPlan(null); }} className={girdiSinifi}>
                <option value="">Seç</option>
                {[0, 1, 10, 20].map((oran) => (
                  <option key={oran} value={oran}>
                    %{oran}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-[12px] font-bold text-slate-600">
              Hazırlık günü
              <input value={hazirlik} onChange={(event) => { setHazirlik(event.target.value.replace(/\D/g, "").slice(0, 2)); setPlan(null); }} className={girdiSinifi} />
            </label>
            <label className="text-[12px] font-bold text-slate-600">
              Kargo şablonu
              <input value={kargo} onChange={(event) => { setKargo(event.target.value); setPlan(null); }} className={girdiSinifi} />
            </label>
          </div>
          {varsayilan && (varsayilan.vatRate === null || !varsayilan.hazirlikGunu || !varsayilan.kargoSablonu) && (
            <div className="mt-2 text-[12px] font-semibold text-amber-700">Mağaza varsayılanlarından bazıları okunamadı; boş kalan alanları elle doldur.</div>
          )}

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button type="button" disabled={islemde || !satis} onClick={() => void onizle()} className="rounded-lg bg-slate-900 px-4 py-2 text-[13px] font-black text-white disabled:opacity-40">
              4) Önizle
            </button>
            {plan?.gecerli && (
              <button type="button" disabled={islemde || !plan.yazmaAcik} onClick={() => void ilanAc()} className="rounded-lg bg-emerald-600 px-4 py-2 text-[13px] font-black text-white hover:bg-emerald-700 disabled:opacity-40">
                5) N11&apos;de ilanı aç
              </button>
            )}
          </div>

          {plan && (
            <div className="mt-3 space-y-2">
              {plan.hatalar.map((metin) => (
                <div key={metin} className="rounded-lg bg-rose-50 p-2.5 text-[13px] font-bold text-rose-700">
                  {metin}
                </div>
              ))}
              {plan.mevcut && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-violet-50 p-3">
                  <div className="text-[13px] font-bold text-violet-900">
                    Bu cihaz yeni ilan değil, mevcut ürüne eklenecek: {plan.mevcut.baslik}
                    <div className="text-[12px] font-semibold text-violet-800">Olması gereken adet artar; N11 adedi de otomatik artırılır (otomatik yazma açıksa).</div>
                  </div>
                  <button type="button" disabled={islemde} onClick={() => void mevcutaEkle(plan.mevcut ?? null)} className="rounded-lg bg-violet-600 px-4 py-2 text-[13px] font-black text-white hover:bg-violet-700 disabled:opacity-40">
                    Bu ürüne ekle
                  </button>
                </div>
              )}
              {plan.uyarilar.map((metin) => (
                <div key={metin} className="rounded-lg bg-amber-50 p-2.5 text-[13px] font-bold text-amber-800">
                  {metin}
                </div>
              ))}
              {plan.gecerli && plan.sku && (
                <div className="rounded-lg bg-slate-50 p-3 text-[13px] font-semibold text-slate-700">
                  <div className="font-black text-slate-900">{plan.baslik}</div>
                  <div>
                    Stok kodu (IMEI): <span className="font-mono">{plan.sku.stockCode}</span> · adet 1 · katalog {plan.sku.catalogId} · kategori {plan.sku.categoryId}
                  </div>
                  <div>
                    Satış ₺{plan.sku.salePrice} · liste ₺{plan.sku.listPrice} · KDV %{plan.sku.vatRate} · hazırlık {plan.sku.preparingDay} gün · kargo {plan.sku.shipmentTemplate}
                  </div>
                  <div className="text-[12px] text-slate-400">Başlık, görseller ve özellikler N11 kataloğundan gelir. {!plan.yazmaAcik && "N11'e gönderme şu an kapalı."}</div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
          <div className="text-[14px] font-black text-slate-900">Panelden açılan ilanlar</div>
          <button type="button" disabled={sorgulaniyor} onClick={() => void ilanlariYukle(true)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-[12px] font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
            {sorgulaniyor ? "Sorgulanıyor…" : "Durumu sorgula"}
          </button>
        </div>
        {sorguMesaji && <div className="mb-2 rounded-lg bg-slate-50 px-3 py-2 text-[12px] font-bold text-slate-600">{sorguMesaji}</div>}
        {ilanlar.length === 0 ? (
          <div className="py-4 text-center text-[13px] font-bold text-slate-400">Henüz panelden açılan ilan yok.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[620px] text-[13px]">
              <tbody>
                {ilanlar.map((ilan) => (
                  <tr key={ilan.imei} className="border-t border-slate-100 first:border-t-0">
                    <td className="py-2 pr-3">
                      <div className="font-bold text-slate-900">{ilan.baslik || "-"}</div>
                      <div className="font-mono text-[11px] font-semibold text-slate-400">{ilan.imei} · {tarihSaat(ilan.tarih)}{ilan.taskId ? ` · görev ${ilan.taskId}` : ""}</div>
                    </td>
                    <td className="py-2 pr-3">
                      <Etiket className={ilan.durum === "BAGLANDI" ? "bg-emerald-50 text-emerald-700" : ilan.durum === "BEKLIYOR" ? "bg-amber-50 text-amber-700" : "bg-rose-50 text-rose-700"}>{DURUM_ETIKET[ilan.durum] ?? ilan.durum}</Etiket>
                    </td>
                    <td className="py-2 text-[12px] font-semibold text-slate-500">{ilan.urunId ? `N11 ürün no ${ilan.urunId}` : ilan.mesaj}</td>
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
