"use client";

// CNETMOBIL - Aralık Cihaz Adet Yarışması (CMR + Vodafone)
// Personel/mağaza: her gün 12:30'da yayınlanan raporu görür (gün seçici ile geçmiş günler).
// Yönetici: aynı ekranın altında ayarlar, hedef listesi, canlı (test) hesap ve elle yayınlama bölümü.

import React, { useCallback, useEffect, useState } from "react";

import { DayPicker, dayPickLabel, dayPickToGun, formatIsoDate, istanbulToday, type DayPick } from "./degerPuanGunSecici";

type Row = Record<string, any>;
type Kanal = "cmr" | "vdf";

const fmt = (value: unknown, digits = 0) => (value === null || value === undefined ? "-" : Number(value).toLocaleString("tr-TR", { maximumFractionDigits: digits, minimumFractionDigits: digits }));
const dateTr = (iso: unknown) => (iso ? String(iso).split("-").reverse().join(".") : "-");
const same = (a: unknown, b: unknown) => String(a ?? "").trim().toLocaleUpperCase("tr-TR") === String(b ?? "").trim().toLocaleUpperCase("tr-TR");
const KIRILIM_ADI: Record<string, string> = { temlikli: "temlikli", nakit: "nakit", tablet: "tablet" };

function kirilimMetni(kirilim: Row | undefined) {
  const parcalar = Object.entries(kirilim ?? {})
    .filter(([, adet]) => Number(adet) !== 0)
    .map(([ad, adet]) => `${adet} ${KIRILIM_ADI[ad] ?? ad}`);

  return parcalar.length > 1 ? parcalar.join(" + ") : "";
}

function Siralama({ standing, prizes, myBranch, tumu, setTumu, hedefGoster }: { standing: Row[]; prizes: Row[]; myBranch?: string; tumu: boolean; setTumu: (value: boolean) => void; hedefGoster?: boolean }) {
  const gorunen = tumu ? standing : standing.slice(0, 10);

  return (
    <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <table className="w-full min-w-[620px] text-left">
        <thead>
          <tr className="border-b border-slate-200 text-[12px] font-black uppercase text-slate-500">
            <th className="px-3 py-2">Sıra</th>
            <th className="px-3 py-2">Personel</th>
            <th className="px-3 py-2">Mağaza</th>
            <th className="px-3 py-2 text-right">Adet</th>
            {hedefGoster && <th className="px-3 py-2 text-right">Hedef</th>}
            <th className="px-3 py-2 text-right">Hedef %</th>
            <th className="px-3 py-2 text-right">Ödül puanı</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {gorunen.map((kisi) => {
            const benim = same(kisi.branchLabel, myBranch);
            const odul = prizes.find((item) => item.winner && item.winner === kisi.saticiAdi);
            const kirilim = kirilimMetni(kisi.kirilim);

            return (
              <tr key={`${kisi.saticiAdi}-${kisi.siralama}`} className={`text-[13px] text-slate-800 ${benim ? "bg-blue-50/60" : ""}`}>
                <td className="px-3 py-2 font-black">{kisi.siralama}</td>
                <td className="px-3 py-2 font-bold">{kisi.saticiAdi}</td>
                <td className="px-3 py-2 font-semibold">{kisi.branchLabel}</td>
                <td className="px-3 py-2 text-right font-semibold">
                  {fmt(kisi.adet)}
                  {kirilim && <span className="ml-1 text-[11px] font-semibold text-slate-400">({kirilim})</span>}
                </td>
                {hedefGoster && <td className="px-3 py-2 text-right font-semibold">{fmt(kisi.hedef)}</td>}
                <td className="px-3 py-2 text-right font-black">{kisi.yuzde === null || kisi.yuzde === undefined ? "-" : `%${fmt(kisi.yuzde, 1)}`}</td>
                <td className="px-3 py-2 text-right">
                  {odul ? <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-black text-amber-800">+{odul.puan}</span> : <span className="text-slate-300">-</span>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {standing.length > 10 && (
        <button type="button" onClick={() => setTumu(!tumu)} className="mt-3 text-[13px] font-black text-blue-700 hover:underline">
          {tumu ? "İlk 10'u göster" : `Tümünü göster (${standing.length} kişi)`}
        </button>
      )}
    </div>
  );
}

function OdulKartlari({ prizes, bos }: { prizes: Row[]; bos: boolean }) {
  return (
    <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-5">
      {prizes.map((odul) => (
        <div key={odul.rank} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="text-[12px] font-black uppercase text-amber-600">{odul.rank}. Ödül</div>
          <div className="text-[18px] font-black text-slate-900">+{odul.puan} puan</div>
          <div className="mt-1 text-[13px] font-bold text-slate-600">{odul.winner ? `${odul.winner}${odul.branchLabel ? ` · ${odul.branchLabel}` : ""}` : bos ? "Henüz belli değil" : "-"}</div>
          {odul.note && <div className="mt-1 text-[11px] font-semibold text-slate-400">{odul.note}</div>}
        </div>
      ))}
    </div>
  );
}

export default function AdetYarismasi({ kanal, admin = false }: { kanal: Kanal; admin?: boolean }) {
  const [data, setData] = useState<Row | null>(null);
  const [error, setError] = useState("");
  const [tumu, setTumu] = useState(false);
  const [pick, setPick] = useState<DayPick>({ kind: "bugun" });
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    try {
      const gun = dayPickToGun(pick);
      const response = await fetch(`/api/wingsm/adet-yarisma/sonuc?kanal=${kanal}${gun ? `&gun=${gun}` : ""}`, { cache: "no-store", credentials: "same-origin" });
      const payload = await response.json().catch(() => null);

      if (!payload?.success) throw new Error(payload?.error || `HTTP ${response.status}`);

      setData(payload);
      setError("");
    } catch (e: any) {
      setError(e?.message || "Yarışma bilgisi alınamadı.");
    } finally {
      setLoading(false);
    }
  }, [kanal, pick]);

  useEffect(() => {
    setLoading(true);
    void load();

    const timer = window.setInterval(() => void load(), 120_000);

    return () => window.clearInterval(timer);
  }, [load]);

  if (error) return <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-[13px] font-bold text-rose-700">{error}</div>;
  if (!data) return <div className="p-6 text-center text-[13px] font-semibold text-slate-400">Yükleniyor...</div>;

  const config: Row = data.config ?? {};
  const standing: Row[] = Array.isArray(data.standing) ? data.standing : [];
  const prizes: Row[] = Array.isArray(data.prizes) && data.prizes.length ? data.prizes : (Array.isArray(config.puanlar) ? config.puanlar : []).map((puan: number, index: number) => ({ rank: index + 1, puan, winner: null }));
  const hasResult = data.hasResult !== false && standing.length > 0;
  const bugun = istanbulToday();
  const kalanGun = config.endDate ? Math.max(0, Math.round((Date.parse(`${config.endDate}T00:00:00Z`) - Date.parse(`${bugun}T00:00:00Z`)) / 86_400_000) + 1) : 0;

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-amber-200 bg-gradient-to-r from-amber-50 via-white to-amber-50 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="text-[20px] font-black text-slate-900">🏆 {config.title || "Cihaz Adet Yarışması"}</div>
            <div className="mt-1 text-[13px] font-semibold text-slate-600">
              {dateTr(config.startDate)} - {dateTr(config.endDate)} · <b>{kalanGun} gün kaldı</b>
              {data.computedAt ? ` · Yayın: ${new Date(data.computedAt).toLocaleString("tr-TR", { timeZone: "Europe/Istanbul" })}` : ""}
            </div>
          </div>
          <div>
            <div className="mb-1 text-[10px] font-bold text-slate-500">Gün</div>
            <DayPicker label={dayPickLabel(pick)} disabled={loading} minDate={data.minGun} maxDate={bugun} onSelect={setPick} />
          </div>
        </div>
        <div className="mt-2 text-[12px] font-semibold text-slate-500">
          Sıralama, kişinin cihaz adedinin kendi hedefine oranına (%) göre yapılır; iadeler adetten düşer. İlk 3&apos;te en az 2, ilk 5&apos;te en az 3 farklı mağaza olmalıdır; kural bozulursa sıradaki farklı mağazadan kişi ödüle kayar. Ödül puanları Değer Puan&apos;a eklenmez, ayrıca gösterilir.
        </div>
        {config.onKosul && <div className="mt-2 rounded-lg bg-white/70 px-3 py-2 text-[12px] font-bold text-slate-700">Ön koşul: {config.onKosul}</div>}
      </div>

      <OdulKartlari prizes={prizes} bos={!hasResult} />

      {data.baslamadi ? (
        <div className="flex min-h-[200px] flex-col items-center justify-center rounded-2xl bg-white px-6 py-10 text-center shadow-sm">
          <div className="text-5xl">🚀</div>
          <div className="mt-3 text-2xl font-black text-[#1b2559]">Yarışma yakında başlıyor</div>
          <p className="mt-2 max-w-md text-sm font-semibold text-slate-500">İlk rapor {data.minGun ? formatIsoDate(data.minGun) : ""} günü saat 12:30&apos;da yayınlanır.</p>
        </div>
      ) : data.donemSonu ? (
        <div className="flex min-h-[200px] flex-col items-center justify-center rounded-2xl bg-white px-6 py-10 text-center shadow-sm">
          <div className="text-5xl">📢</div>
          <div className="mt-3 text-2xl font-black text-[#1b2559]">Yayın sona erdi</div>
          <p className="mt-2 max-w-md text-sm font-semibold text-slate-500">Sıralama {data.sonYayinGunu ? formatIsoDate(data.sonYayinGunu) : ""} tarihine kadar yayınlandı. Nihai sonuç yönetici tarafından paylaşılacaktır.</p>
        </div>
      ) : data.bekleniyor ? (
        <div className="flex min-h-[200px] flex-col items-center justify-center rounded-2xl bg-white px-6 py-10 text-center shadow-sm">
          <div className="text-5xl">⏳</div>
          <div className="mt-3 text-2xl font-black text-[#1b2559]">Rapor bekleniyor</div>
          <p className="mt-2 max-w-md text-sm font-semibold text-slate-500">Sıralama her gün saat 12:30&apos;da otomatik yayınlanır; yayınlanınca burada görünecek.</p>
        </div>
      ) : data.bulunamadi ? (
        <div className="rounded-2xl border border-slate-200 bg-white px-5 py-8 text-center text-sm font-bold text-slate-500">{data.gun ? `${formatIsoDate(data.gun)} tarihi için` : "Bu tarih için"} kayıtlı rapor bulunamadı.</div>
      ) : !hasResult ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center text-[13px] font-semibold text-slate-500">Sıralama ilk hesaplandığında burada görünecek.</div>
      ) : (
        <>
          {data.range && (
            <div className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-2.5 text-sm font-bold text-blue-900">
              {dateTr(data.range.from)} - {dateTr(data.range.to)} arası satışlar
            </div>
          )}
          <Siralama standing={standing} prizes={prizes} myBranch={data.myBranch} tumu={tumu} setTumu={setTumu} />
        </>
      )}

      {admin && <YoneticiPaneli kanal={kanal} onDegisti={() => void load()} />}
    </div>
  );
}

// ------------------------------------------------------------------
// YÖNETİCİ PANELİ
// ------------------------------------------------------------------

function YoneticiPaneli({ kanal, onDegisti }: { kanal: Kanal; onDegisti: () => void }) {
  const [state, setState] = useState<Row | null>(null);
  const [mesaj, setMesaj] = useState<{ tip: "ok" | "hata"; metin: string } | null>(null);
  const [mesgul, setMesgul] = useState("");
  const [form, setForm] = useState<Row>({});
  const [hedefMetni, setHedefMetni] = useState("");
  const [tumu, setTumu] = useState(false);

  const yukle = useCallback(async () => {
    try {
      const response = await fetch(`/api/wingsm/adet-yarisma?kanal=${kanal}`, { cache: "no-store", credentials: "same-origin" });
      const payload = await response.json().catch(() => null);

      if (!payload?.success) throw new Error(payload?.error || `HTTP ${response.status}`);

      setState(payload);
      setForm({
        startDate: payload.config.startDate,
        endDate: payload.config.endDate,
        countFrom: payload.config.countFrom,
        publishFrom: payload.config.publishFrom,
        siniflar: (payload.config.siniflar ?? []).join(", "),
        puanlar: (payload.config.puanlar ?? []).join(", "),
        onKosul: payload.config.onKosul ?? "",
      });
      setHedefMetni((payload.targets ?? []).map((satir: Row) => `${satir.saticiAdi} ; ${satir.branchLabel} ; ${satir.hedef}`).join("\n"));
    } catch (e: any) {
      setMesaj({ tip: "hata", metin: e?.message || "Yönetici bilgisi alınamadı." });
    }
  }, [kanal]);

  useEffect(() => {
    void yukle();
  }, [yukle]);

  const gonder = async (action: string, ek: Row = {}, basari?: string) => {
    setMesgul(action);
    setMesaj(null);

    try {
      const response = await fetch("/api/wingsm/adet-yarisma", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kanal, action, ...ek }),
      });
      const payload = await response.json().catch(() => null);

      if (!payload?.success) throw new Error(payload?.error || `HTTP ${response.status}`);

      setMesaj({ tip: "ok", metin: basari || "Tamam." });
      await yukle();

      if (action === "yayinla") onDegisti();
    } catch (e: any) {
      setMesaj({ tip: "hata", metin: e?.message || "İşlem başarısız." });
    } finally {
      setMesgul("");
    }
  };

  if (!state) return <div className="rounded-2xl border border-slate-200 bg-white p-4 text-[13px] font-semibold text-slate-400">{mesaj ? mesaj.metin : "Yönetici paneli yükleniyor..."}</div>;

  const sonuc: Row | null = state.result && !state.result.empty ? state.result : null;
  const standing: Row[] = Array.isArray(sonuc?.standing) ? sonuc!.standing.filter((kisi: Row) => kisi.siralama !== null && kisi.siralama !== undefined) : [];
  const prizes: Row[] = Array.isArray(sonuc?.prizes) ? sonuc!.prizes : [];
  const alan = "w-full rounded-lg border border-slate-200 px-3 py-2 text-[13px] font-semibold text-slate-800";
  const etiket = "mb-1 block text-[11px] font-black uppercase text-slate-500";

  return (
    <div className="space-y-4 rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50/60 p-4">
      <div className="text-[14px] font-black uppercase text-slate-700">Yönetici paneli (personel görmez)</div>

      {mesaj && <div className={`rounded-xl border px-4 py-2.5 text-[13px] font-bold ${mesaj.tip === "ok" ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-rose-200 bg-rose-50 text-rose-700"}`}>{mesaj.metin}</div>}

      <div className="rounded-2xl border border-slate-200 bg-white p-4">
        <div className="mb-3 text-[13px] font-black text-slate-800">Ayarlar</div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[
            ["startDate", "Başlangıç"],
            ["endDate", "Bitiş"],
            ["countFrom", "Saymaya başla"],
            ["publishFrom", "İlk yayın günü"],
          ].map(([anahtar, ad]) => (
            <label key={anahtar}>
              <span className={etiket}>{ad}</span>
              <input type="date" className={alan} value={form[anahtar] ?? ""} onChange={(e) => setForm({ ...form, [anahtar]: e.target.value })} />
            </label>
          ))}
          <label className="sm:col-span-2">
            <span className={etiket}>Sayılan sınıflar (virgülle){kanal === "vdf" ? " - tablet sınıf kodunu buradan ekle" : ""}</span>
            <input className={alan} value={form.siniflar ?? ""} onChange={(e) => setForm({ ...form, siniflar: e.target.value })} />
          </label>
          <label className="sm:col-span-2">
            <span className={etiket}>Ödül puanları (1., 2., 3. ... virgülle)</span>
            <input className={alan} value={form.puanlar ?? ""} onChange={(e) => setForm({ ...form, puanlar: e.target.value })} />
          </label>
          <label className="sm:col-span-4">
            <span className={etiket}>Ön koşul metni (sadece bilgi, hesaplanmaz)</span>
            <input className={alan} value={form.onKosul ?? ""} onChange={(e) => setForm({ ...form, onKosul: e.target.value })} />
          </label>
        </div>
        <button type="button" disabled={Boolean(mesgul)} onClick={() => void gonder("ayar", form, "Ayarlar kaydedildi.")} className="mt-3 rounded-lg bg-blue-600 px-4 py-2 text-[12px] font-black uppercase text-white disabled:opacity-50">
          {mesgul === "ayar" ? "Kaydediliyor..." : "Ayarları kaydet"}
        </button>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-4">
        <div className="mb-1 text-[13px] font-black text-slate-800">Hedefler ({(state.targets ?? []).length} kişi)</div>
        <div className="mb-2 text-[11px] font-semibold text-slate-500">
          Her satır: <b>Personel adı ; Mağaza ; Hedef</b> (Excel&apos;den yapıştırılabilir). Kaydedince liste TAMAMEN bu metinle değişir. Mağazalar: {(state.magazalar ?? []).join(", ")}
        </div>
        <textarea className={`${alan} h-48 font-mono`} value={hedefMetni} onChange={(e) => setHedefMetni(e.target.value)} placeholder="Ahmet Yılmaz ; CMR MERKEZ ; 20" />
        <button type="button" disabled={Boolean(mesgul)} onClick={() => void gonder("hedefKaydet", { metin: hedefMetni }, "Hedefler kaydedildi.")} className="mt-2 rounded-lg bg-blue-600 px-4 py-2 text-[12px] font-black uppercase text-white disabled:opacity-50">
          {mesgul === "hedefKaydet" ? "Kaydediliyor..." : "Hedefleri kaydet"}
        </button>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-4">
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <div className="text-[13px] font-black text-slate-800">Canlı hesap (yalnız sen görürsün)</div>
          <button type="button" disabled={Boolean(mesgul)} onClick={() => void gonder("hesapla", {}, "Hesaplandı.")} className="rounded-lg bg-slate-800 px-4 py-2 text-[12px] font-black uppercase text-white disabled:opacity-50">
            {mesgul === "hesapla" ? "Hesaplanıyor..." : "Hesapla"}
          </button>
          <button
            type="button"
            disabled={Boolean(mesgul)}
            onClick={() => {
              if (window.confirm("Bu hesap YAYINLANACAK ve personel bugünün raporu olarak görecek. Emin misin?")) void gonder("yayinla", {}, "Yayınlandı; personel artık bu raporu görüyor.");
            }}
            className="rounded-lg bg-amber-500 px-4 py-2 text-[12px] font-black uppercase text-white disabled:opacity-50"
          >
            {mesgul === "yayinla" ? "Yayınlanıyor..." : "Şimdi yayınla"}
          </button>
          <span className="text-[11px] font-semibold text-slate-500">
            Son yayın: {state.published?.computedAt ? new Date(state.published.computedAt).toLocaleString("tr-TR", { timeZone: "Europe/Istanbul" }) : "yok"}
          </span>
        </div>

        {!sonuc ? (
          <div className="text-[12px] font-semibold text-slate-400">{state.result?.message || "Henüz hesap yapılmadı."}</div>
        ) : (
          <div className="space-y-3">
            <div className="text-[12px] font-semibold text-slate-500">
              {dateTr(sonuc.range?.from)} - {dateTr(sonuc.range?.to)} · hesap: {sonuc.computedAt ? new Date(sonuc.computedAt).toLocaleString("tr-TR", { timeZone: "Europe/Istanbul" }) : "-"}
            </div>
            <OdulKartlari prizes={prizes} bos />
            <Siralama standing={standing} prizes={prizes} tumu={tumu} setTumu={setTumu} hedefGoster />

            {Array.isArray(sonuc.hedefsizKisiler) && sonuc.hedefsizKisiler.length > 0 && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-[12px] font-semibold text-amber-900">
                <b>Hedefi girilmemiş, satış yapan kişiler (sıralamaya girmedi):</b>{" "}
                {sonuc.hedefsizKisiler.map((kisi: Row) => `${kisi.saticiAdi} (${kisi.branchLabel}, ${kisi.adet})`).join(" · ")}
              </div>
            )}

            {sonuc.sinifDagilimi && (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-[12px] font-semibold text-slate-600">
                <b>Dönemdeki sınıf dağılımı (sayılan sınıfları kontrol et):</b>{" "}
                {Object.entries(sonuc.sinifDagilimi as Row)
                  .sort((a, b) => Number(b[1]) - Number(a[1]))
                  .map(([sinif, adet]) => `${sinif}: ${adet}`)
                  .join(" · ")}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
