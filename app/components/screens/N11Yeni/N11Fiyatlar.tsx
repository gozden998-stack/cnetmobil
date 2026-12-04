"use client";

// CNETMOBIL - "N11 (Yeni)" Fiyatlar (yönetici)
// Toplu fiyat güncelleme: şablonu indir, Excel/CSV'de yeni fiyatları yaz, yükle, önizle, onayla. N11'e gönderme varsayılan kapalıdır.
// N11'de ürün başına tek fiyat vardır; fiyat ürünün tüm cihazları için geçerlidir.

import React, { useState } from "react";
import * as XLSX from "xlsx";

type Girdi = { urunId: string; yeniSatis: number; yeniListe: number | null };

type PlanSatiri = {
  urunId: string;
  baslik: string;
  stokKodu: string;
  eskiSatis: number | null;
  eskiListe: number | null;
  yeniSatis: number;
  yeniListe: number;
  yuzde: number | null;
  gecerli: boolean;
  sebep: string | null;
  uyari: string | null;
};

const tl = (value: number | null) => (value === null ? "-" : `₺${value.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);

// "12.999,50" / "12999,5" / "12999.50" -> 12999.5
function sayiOku(deger: unknown): number | null {
  let metin = String(deger ?? "").trim().replace(/\s+/g, "").replace(/[₺TLtl]/g, "");

  if (!metin) return null;

  if (metin.includes(",") && metin.includes(".")) metin = metin.replace(/\./g, "").replace(",", ".");
  else if (metin.includes(",")) metin = metin.replace(",", ".");

  const sayi = Number(metin);

  return Number.isFinite(sayi) ? sayi : null;
}

const normal = (value: unknown) =>
  String(value ?? "")
    .toLocaleLowerCase("tr-TR")
    .replace(/ı/g, "i")
    .replace(/ş/g, "s")
    .replace(/ğ/g, "g")
    .replace(/ü/g, "u")
    .replace(/ö/g, "o")
    .replace(/ç/g, "c")
    .trim();

// Satırları okur: başlıkta "urun no", "yeni satis", "yeni liste" aranır; yoksa A = ürün no, B = yeni satış, C = yeni liste
function satirlariCoz(rows: unknown[][]): Girdi[] {
  if (rows.length === 0) return [];

  const baslik = rows[0].map(normal);
  const ara = (parca: string) => baslik.findIndex((hucre) => hucre.includes(parca));
  const basligiVar = ara("urun no") >= 0 || ara("yeni satis") >= 0;

  const kUrun = basligiVar ? Math.max(0, ara("urun no")) : 0;
  const kSatis = basligiVar ? ara("yeni satis") : 1;
  const kListe = basligiVar ? ara("yeni liste") : 2;
  const veri = basligiVar ? rows.slice(1) : rows;
  const sonuc: Girdi[] = [];

  for (const satir of veri) {
    const urunId = String(satir[kUrun] ?? "").trim().replace(/\.0+$/, "");
    const yeniSatis = kSatis >= 0 ? sayiOku(satir[kSatis]) : null;

    if (!urunId || yeniSatis === null) continue;

    sonuc.push({ urunId, yeniSatis, yeniListe: kListe >= 0 ? sayiOku(satir[kListe]) : null });
  }

  return sonuc;
}

export default function N11Fiyatlar() {
  const [girdiler, setGirdiler] = useState<Girdi[]>([]);
  const [plan, setPlan] = useState<PlanSatiri[] | null>(null);
  const [yazmaAcik, setYazmaAcik] = useState(false);
  const [islemde, setIslemde] = useState(false);
  const [mesaj, setMesaj] = useState("");
  const [tekUrun, setTekUrun] = useState("");
  const [tekFiyat, setTekFiyat] = useState("");

  const sablonIndir = async () => {
    setIslemde(true);
    setMesaj("");

    try {
      const response = await fetch("/api/n11-yeni/urunler", { cache: "no-store", credentials: "same-origin" });
      const payload = await response.json().catch(() => null);

      if (!payload?.success) throw new Error(payload?.error || `HTTP ${response.status}`);

      const satirlar = (payload.urunler as any[])
        .filter((urun) => urun.acik)
        .map((urun) => ({ "N11 urun no": urun.urunId, Urun: urun.baslik, "Mevcut satis": urun.fiyat ?? "", "Mevcut liste": urun.listeFiyat ?? "", "Yeni satis": "", "Yeni liste (istege bagli)": "" }));
      const sayfa = XLSX.utils.json_to_sheet(satirlar);
      const kitap = XLSX.utils.book_new();

      XLSX.utils.book_append_sheet(kitap, sayfa, "Fiyatlar");
      XLSX.writeFile(kitap, `n11_fiyat_sablonu_${new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Istanbul" })}.xlsx`);
    } catch (e: any) {
      setMesaj(e?.message || "Şablon hazırlanamadı.");
    } finally {
      setIslemde(false);
    }
  };

  const dosyaYukle = async (dosya: File | null) => {
    if (!dosya) return;

    setMesaj("");
    setPlan(null);

    try {
      const kitap = XLSX.read(await dosya.arrayBuffer(), { type: "array" });
      const rows = XLSX.utils.sheet_to_json<unknown[]>(kitap.Sheets[kitap.SheetNames[0]], { header: 1, defval: "", raw: false });
      const cozulen = satirlariCoz(rows);

      if (cozulen.length === 0) throw new Error("Dosyada geçerli satır bulunamadı. 'N11 urun no' ve 'Yeni satis' sütunlarını doldur.");
      if (cozulen.length > 200) throw new Error("Bir seferde en fazla 200 satır yüklenebilir.");

      setGirdiler(cozulen);
      setMesaj(`${cozulen.length} satır okundu. Önizle'ye bas.`);
    } catch (e: any) {
      setMesaj(e?.message || "Dosya okunamadı.");
    }
  };

  const tekEkle = () => {
    const fiyat = sayiOku(tekFiyat);

    if (!tekUrun.trim() || fiyat === null) {
      setMesaj("N11 ürün no ve geçerli bir fiyat gir.");

      return;
    }

    setGirdiler((onceki) => [...onceki, { urunId: tekUrun.trim(), yeniSatis: fiyat, yeniListe: null }]);
    setTekUrun("");
    setTekFiyat("");
    setPlan(null);
  };

  const post = async (action: "plan" | "yaz") => {
    setIslemde(true);
    setMesaj("");

    try {
      const response = await fetch("/api/n11-yeni/fiyat", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, satirlar: girdiler }) });
      const payload = await response.json().catch(() => null);

      if (!payload?.success) throw new Error(payload?.error || `HTTP ${response.status}`);

      return payload as Record<string, any>;
    } catch (e: any) {
      setMesaj(e?.message || "İşlem yapılamadı.");

      return null;
    } finally {
      setIslemde(false);
    }
  };

  const onizle = async () => {
    const sonuc = await post("plan");

    if (sonuc) {
      setPlan(sonuc.plan as PlanSatiri[]);
      setYazmaAcik(Boolean(sonuc.yazmaAcik));
    }
  };

  const gonder = async () => {
    const gecerli = (plan ?? []).filter((satir) => satir.gecerli);

    if (!window.confirm(`${gecerli.length} ürünün fiyatı N11'e gönderilecek. Onaylıyor musun?`)) return;

    const sonuc = await post("yaz");

    if (sonuc) {
      setMesaj(`${sonuc.gonderilen} ürünün fiyatı N11'e gönderildi (görev ${sonuc.taskId}). N11 işleyince fiyat bir sonraki yenilemede (en geç ~15 dk) panelde güncellenir.`);
      setGirdiler([]);
      setPlan(null);
    }
  };

  const gecerliSayisi = (plan ?? []).filter((satir) => satir.gecerli).length;

  return (
    <div className="space-y-4">
      <div>
        <div className="text-[20px] font-black text-slate-900">N11 Fiyatları</div>
        <div className="text-[12px] font-semibold text-slate-500">
          N11&apos;de ürün başına tek fiyat vardır; fiyat o ürünün tüm cihazları için geçerlidir. Gönderim N11&apos;e yazar {yazmaAcik ? "" : "(şu an kapalı: N11_YENI_YAZMA=on gerekir)"}.
        </div>
      </div>

      {mesaj && <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] font-bold text-amber-800">{mesaj}</div>}

      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <button type="button" disabled={islemde} onClick={() => void sablonIndir()} className="rounded-lg border border-slate-200 px-4 py-2 text-[13px] font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
            1) Şablonu indir (Excel)
          </button>
          <label className="cursor-pointer rounded-lg border border-slate-200 px-4 py-2 text-[13px] font-bold text-slate-700 hover:bg-slate-50">
            2) Doldurulmuş dosyayı yükle (Excel/CSV)
            <input type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={(event) => void dosyaYukle(event.target.files?.[0] ?? null)} />
          </label>
          <span className="text-[12px] font-semibold text-slate-400">Şablonda sadece &quot;Yeni satis&quot; sütununu doldur (liste fiyatı isteğe bağlı).</span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[12px] font-bold text-slate-500">Tek ürün ekle:</span>
          <input value={tekUrun} onChange={(event) => setTekUrun(event.target.value.replace(/\D/g, ""))} placeholder="N11 ürün no" className="h-9 w-40 rounded-lg border border-slate-200 px-2 text-[13px] font-semibold" />
          <input value={tekFiyat} onChange={(event) => setTekFiyat(event.target.value)} placeholder="Yeni satış fiyatı" className="h-9 w-40 rounded-lg border border-slate-200 px-2 text-[13px] font-semibold" />
          <button type="button" onClick={tekEkle} className="rounded-lg bg-slate-900 px-3 py-1.5 text-[12px] font-black text-white">
            Ekle
          </button>
        </div>
      </div>

      {girdiler.length > 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <div className="text-[14px] font-black text-slate-900">{girdiler.length} satır</div>
            <div className="flex gap-2">
              <button type="button" onClick={() => { setGirdiler([]); setPlan(null); }} className="rounded-lg border border-slate-200 px-3 py-1.5 text-[12px] font-bold text-slate-600">
                Temizle
              </button>
              <button type="button" disabled={islemde} onClick={() => void onizle()} className="rounded-lg bg-violet-600 px-4 py-2 text-[13px] font-black text-white hover:bg-violet-700 disabled:opacity-50">
                {islemde ? "Hesaplanıyor..." : "3) Önizle"}
              </button>
              {plan && (
                <button type="button" disabled={islemde || gecerliSayisi === 0 || !yazmaAcik} onClick={() => void gonder()} className="rounded-lg bg-emerald-600 px-4 py-2 text-[13px] font-black text-white hover:bg-emerald-700 disabled:opacity-40">
                  4) N11&apos;e gönder ({gecerliSayisi})
                </button>
              )}
            </div>
          </div>

          {plan ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-[13px]">
                <thead>
                  <tr className="text-left text-[12px] font-semibold text-slate-400">
                    <th className="py-2 pr-3">Ürün</th>
                    <th className="px-3 py-2 text-right">Mevcut</th>
                    <th className="px-3 py-2 text-right">Yeni</th>
                    <th className="px-3 py-2 text-right">Değişim</th>
                    <th className="px-3 py-2">Sonuç</th>
                  </tr>
                </thead>
                <tbody>
                  {plan.map((satir, index) => (
                    <tr key={`${satir.urunId}-${index}`} className="border-t border-slate-100">
                      <td className="py-2.5 pr-3">
                        <div className="font-black text-slate-900">{satir.baslik || "-"}</div>
                        <div className="font-mono text-[11px] font-semibold text-slate-400">{satir.urunId}</div>
                      </td>
                      <td className="px-3 py-2.5 text-right font-semibold text-slate-600">{tl(satir.eskiSatis)}</td>
                      <td className="px-3 py-2.5 text-right font-black text-slate-900">{tl(satir.yeniSatis)}</td>
                      <td className={`px-3 py-2.5 text-right font-black ${satir.yuzde === null ? "text-slate-400" : satir.yuzde > 0 ? "text-rose-600" : "text-emerald-600"}`}>{satir.yuzde === null ? "-" : `%${satir.yuzde}`}</td>
                      <td className="px-3 py-2.5">
                        {satir.gecerli ? (
                          <span className={`rounded-full px-2.5 py-0.5 text-[12px] font-bold ${satir.uyari ? "bg-amber-50 text-amber-700" : "bg-emerald-50 text-emerald-700"}`}>{satir.uyari ?? "Gönderilebilir"}</span>
                        ) : (
                          <span className="rounded-full bg-rose-50 px-2.5 py-0.5 text-[12px] font-bold text-rose-700">{satir.sebep}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="text-[12px] font-semibold text-slate-500">Satırlar okundu. Önizle ile mevcut fiyatlarla karşılaştır.</div>
          )}
        </div>
      )}
    </div>
  );
}
