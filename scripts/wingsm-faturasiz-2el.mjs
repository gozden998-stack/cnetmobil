// scripts/wingsm-faturasiz-2el.mjs
//
// CNETMOBIL - WingSM'den "faturası kesilmemiş 2. el satışlar" Excel raporu (YEREL, SALT OKUNUR).
// WingSM'e yalnız GET satış listesi atılır; hiçbir yere yazılmaz, panele/veritabanına dokunulmaz.
// Kural: sınıf = 2el, FaturaNo boş, iade değil; bir IMEI sonradan iade edildiyse (satış sonrası iade satırı) listeye girmez.
// Kişisel veri (müşteri adı, telefon, TC) çekilmez / dosyaya yazılmaz.
//
// Kullanım (PowerShell, proje klasöründe):
//   $env:WINGSM_BASE_URL = "http://...:4049"; $env:WINGSM_USER = "..."; $env:WINGSM_PASSWORD = "..."
//   node scripts/wingsm-faturasiz-2el.mjs            (2023-01'den bugüne)
//   node scripts/wingsm-faturasiz-2el.mjs 2024-06    (başlangıç ayını değiştir)
//   node scripts/wingsm-faturasiz-2el.mjs 2023-01 --yeniden   (önbelleği yok say, baştan çek)
//
// Ay ay çekilir; biten aylar geçici dosyaya (önbellek) yazılır, yarıda kalırsa aynı komutla kaldığı yerden devam eder.
// Çıktı: Masaüstü\faturasiz_2el_<tarih>.xlsx (masaüstü yoksa /tmp; CIKTI_KLASOR ile değiştirilir). Sayfalar: "Faturasiz 2el", "Ozet"
// Okunamayan ay/depo varsa (ör. WingSM IP kısıtı) eksik Excel YAZILMAZ; zorlamak için --kismi.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import * as XLSX from "xlsx";

const DEPOLAR = { MERKEZ: "001", CNET: "051", CMR: "003", CADDE: "009", SARAY: "010", KAPAKLI: "011" };

const baseUrl = String(process.env.WINGSM_BASE_URL || "").trim().replace(/\/+$/, "");
const kullanici = String(process.env.WINGSM_USER || "").trim();
const sifre = process.env.WINGSM_PASSWORD || "";

if (!baseUrl || !kullanici || !sifre) {
  console.error("WINGSM_BASE_URL, WINGSM_USER ve WINGSM_PASSWORD ortam değişkenleri gerekli (bkz. dosyanın başındaki kullanım).");
  process.exit(1);
}

const argumanlar = process.argv.slice(2);
const baslangic = argumanlar.find((a) => /^\d{4}-\d{2}$/.test(a)) || "2023-01";
const yeniden = argumanlar.includes("--yeniden");

const onbellekDosyasi = path.join(os.tmpdir(), "cnet-wingsm-faturasiz-2el.json");

// ---------- WingSM erişimi ----------

let token = null;
let tokenZamani = 0;

async function girisYap() {
  const cevap = await fetch(`${baseUrl}/api/authenticate`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ user: kullanici, password: sifre }),
    signal: AbortSignal.timeout(20000),
  });
  const ham = await cevap.text();
  let veri = {};

  try {
    veri = ham ? JSON.parse(ham) : {};
  } catch {
    throw new Error(`WingSM giriş cevabı JSON değil (HTTP ${cevap.status}).`);
  }

  const adaylar = [veri?.token, veri?.accessToken, veri?.access_token, veri?.data?.token, veri?.data?.accessToken, veri?.data?.access_token, typeof veri?.data === "string" ? veri.data : null];
  const bulunan = adaylar.find((x) => typeof x === "string" && x.trim());

  if (!cevap.ok || veri?.success === false || !bulunan) {
    const mesaj = String(veri?.message || veri?.error || `HTTP ${cevap.status}`);

    throw new Error(/no valid source/i.test(mesaj) ? `WingSM bu bilgisayarın adresini kabul etmiyor (IP kısıtı): ${mesaj}` : `WingSM girişi başarısız: ${mesaj}`);
  }

  token = bulunan.trim();
  tokenZamani = Date.now();
}

const tarihSayisi = (d) => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;

function satirlariCikar(yuk) {
  const ziyaret = (deger, derinlik) => {
    if (derinlik > 5 || deger === null || deger === undefined) return null;
    if (Array.isArray(deger)) return deger;
    if (typeof deger !== "object") return null;

    for (const anahtar of ["data", "Data", "list", "List", "rows", "Rows", "items", "Items", "result", "Result"]) {
      if (Object.prototype.hasOwnProperty.call(deger, anahtar)) {
        const bulunan = ziyaret(deger[anahtar], derinlik + 1);

        if (bulunan) return bulunan;
      }
    }

    return null;
  };

  return ziyaret(yuk, 0) || [];
}

async function satisListesi(depo, bas, bit) {
  // Token yaklaşık 15 dk geçerli; 12 dk sonra yenile
  if (!token || Date.now() - tokenZamani > 12 * 60 * 1000) await girisYap();

  const adres = `${baseUrl}/api/b2b/satis/list/${encodeURIComponent(depo)}?tarih=${tarihSayisi(bas)}&tarih2=${tarihSayisi(bit)}`;

  for (let deneme = 0; deneme < 3; deneme += 1) {
    try {
      let cevap = await fetch(adres, { headers: { Accept: "application/json", "x-access-token": token }, signal: AbortSignal.timeout(180000) });

      if (cevap.status === 401 || cevap.status === 403) {
        await girisYap();
        cevap = await fetch(adres, { headers: { Accept: "application/json", "x-access-token": token }, signal: AbortSignal.timeout(180000) });
      }

      const ham = await cevap.text();

      let veri = null;

      try {
        veri = ham ? JSON.parse(ham) : null;
      } catch {
        throw new Error(`JSON değil (HTTP ${cevap.status}): ${ham.slice(0, 120)}`);
      }

      // HTTP 200 olsa bile uygulama seviyesinde hata dönebilir (ör. "no valid source" = IP kısıtı)
      if (!cevap.ok || veri?.success === false) {
        throw new Error(`HTTP ${cevap.status} ${String(veri?.message || veri?.error || ham.slice(0, 120))}`);
      }

      const satirlar = satirlariCikar(veri);

      // İlk istekte cevabın biçimini bir kez göster (teşhis)
      if (!global.__ilkCevapYazildi) {
        global.__ilkCevapYazildi = true;
        console.log(`   (ilk cevap: HTTP ${cevap.status}, anahtarlar: ${veri && typeof veri === "object" ? Object.keys(veri).join(",") : typeof veri}, satır: ${satirlar.length})`);
      }

      return satirlar;
    } catch (hata) {
      if (deneme === 2) throw hata;
    }
  }

  return [];
}

// ---------- Yardımcılar ----------

const metin = (v) => String(v ?? "").trim();
const sayi = (v) => {
  const n = Number(v);

  return Number.isFinite(n) && n > 0 ? n : null;
};

function zamanCoz(tarih, saat) {
  const e = /^(\d{2})[/.](\d{2})[/.](\d{4})/.exec(tarih);

  if (!e) return null;

  const s = /^\d{2}:\d{2}(:\d{2})?$/.test(saat) ? (saat.length === 5 ? `${saat}:00` : saat) : "00:00:00";

  return { zaman: `${e[3]}-${e[2]}-${e[1]}T${s}`, tarih: `${e[1]}.${e[2]}.${e[3]}` };
}

function aylariSirala(ilk) {
  const bugun = new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Istanbul" }).slice(0, 7);
  const liste = [];
  let [yil, ay] = ilk.split("-").map(Number);

  while (`${yil}-${String(ay).padStart(2, "0")}` <= bugun) {
    liste.push(`${yil}-${String(ay).padStart(2, "0")}`);
    ay += 1;

    if (ay > 12) {
      ay = 1;
      yil += 1;
    }
  }

  return liste;
}

// ---------- Çekme ----------

let onbellek = {};

if (!yeniden && fs.existsSync(onbellekDosyasi)) {
  try {
    onbellek = JSON.parse(fs.readFileSync(onbellekDosyasi, "utf8"));
  } catch {
    onbellek = {};
  }
}

const aylar = aylariSirala(baslangic);
const buAy = aylar[aylar.length - 1];
const hatalar = [];
let imeiYok = 0;

console.log(`WingSM faturasız 2. el raporu | ${aylar[0]} → ${buAy} | ${aylar.length} ay`);

for (let i = 0; i < aylar.length; i += 1) {
  const ay = aylar[i];

  // Biten aylar önbellekten; içinde bulunulan ay her seferinde yeniden çekilir
  if (onbellek[ay] && ay !== buAy) {
    console.log(`[${i + 1}/${aylar.length}] ${ay} | önbellekten (${onbellek[ay].olaylar.length} olay)`);
    continue;
  }

  const [yil, ayNo] = ay.split("-").map(Number);
  const bas = new Date(yil, ayNo - 1, 1);
  const bit = new Date(yil, ayNo, 0, 23, 59, 59);
  const olaylar = [];
  let ayImeiYok = 0;
  let ayHata = false;
  let hamToplam = 0;

  for (const [sube, depo] of Object.entries(DEPOLAR)) {
    try {
      const satirlar = await satisListesi(depo, bas, bit);

      hamToplam += satirlar.length;

      for (const satir of satirlar) {
        if (!satir || typeof satir !== "object") continue;
        if (metin(satir.MalSinif).toLocaleLowerCase("tr-TR") !== "2el") continue;

        const imei = metin(satir.MalSeriNo).replace(/\D/g, "");

        if (!/^\d{15}$/.test(imei)) {
          ayImeiYok += 1;
          continue;
        }

        const z = zamanCoz(metin(satir.Tarih), metin(satir.FaturaSaat) || (metin(satir.IslemTarihi).split(" ")[1] ?? ""));

        if (!z) continue;

        olaylar.push({
          imei,
          tur: satir.isIade ? "IADE" : "SATIS",
          zaman: z.zaman,
          tarih: z.tarih,
          sube,
          urun: metin(satir.MalAd),
          tutar: sayi(satir.SatisTutari) ?? sayi(satir.NetTutarI),
          satisNo: metin(satir.RefNo),
          faturali: metin(satir.FaturaNo) !== "",
        });
      }
    } catch (hata) {
      ayHata = true;
      hatalar.push(`${ay} ${sube}: ${hata instanceof Error ? hata.message : hata}`);
      console.log(`   ! ${sube} okunamadı: ${hata instanceof Error ? hata.message : hata}`);
    }
  }

  const faturasizAy = olaylar.filter((o) => o.tur === "SATIS" && !o.faturali).length;

  console.log(`[${i + 1}/${aylar.length}] ${ay} | ham satır: ${hamToplam} | 2el olay: ${olaylar.length} | faturasız satış satırı: ${faturasizAy}${ayHata ? " | EKSİK (hata var)" : ""}`);

  // Hatalı ay önbelleğe alınmaz (bir sonraki çalıştırmada yeniden denenir)
  if (!ayHata && hamToplam > 0) {
    onbellek[ay] = { olaylar, imeiYok: ayImeiYok };
    fs.writeFileSync(onbellekDosyasi, JSON.stringify(onbellek));
  }
}

// ---------- Birleştir: sonradan iade edilenleri ele ----------

const tumOlaylar = [];

for (const ay of aylar) {
  if (!onbellek[ay]) continue;

  tumOlaylar.push(...onbellek[ay].olaylar);
  imeiYok += onbellek[ay].imeiYok || 0;
}

const grup = new Map();

for (const olay of tumOlaylar) {
  const liste = grup.get(olay.imei) ?? [];

  liste.push(olay);
  grup.set(olay.imei, liste);
}

const sonuc = [];
let iadeEdilen = 0;

for (const liste of grup.values()) {
  liste.sort((a, b) => (a.zaman === b.zaman ? (a.tur === b.tur ? 0 : a.tur === "SATIS" ? -1 : 1) : a.zaman < b.zaman ? -1 : 1));

  let aktif = null;

  for (const olay of liste) {
    if (olay.tur === "SATIS") aktif = olay;
    else {
      if (aktif) iadeEdilen += 1;
      aktif = null;
    }
  }

  if (aktif && !aktif.faturali) sonuc.push(aktif);
}

sonuc.sort((a, b) => (a.zaman < b.zaman ? -1 : 1));

// ---------- Hata varsa Excel yazma ----------

const kismi = argumanlar.includes("--kismi");

if (hatalar.length && !kismi) {
  console.log("");
  console.log(`HATA: ${hatalar.length} ay/depo okunamadı, eksik rapor yazılmadı (eksik Excel'i yanlışlıkla kullanmamak için).`);
  for (const h of hatalar.slice(0, 6)) console.log("  - " + h);

  if (hatalar.some((h) => /no valid source/i.test(h))) {
    console.log("");
    console.log("WingSM bu bilgisayarın adresini kabul etmiyor (IP kısıtı). Betiği WingSM'e izinli sunucuda çalıştır.");
  }

  console.log("Eksik de olsa yazdırmak istersen komutun sonuna --kismi ekle. Aynı komutu tekrar çalıştırırsan okunanlar önbellekten gelir.");
  process.exit(1);
}

// ---------- Excel ----------

const satirDizisi = sonuc.map((s) => ({
  "Satış tarihi": s.tarih,
  Şube: s.sube,
  IMEI: s.imei,
  Ürün: s.urun,
  Tutar: s.tutar,
  "Satış no": s.satisNo,
  "BTK yenileme": "Sorgulanmadı",
}));

const ozetHaritasi = new Map();

for (const s of sonuc) {
  const yil = s.zaman.slice(0, 4);
  const anahtar = `${s.sube}|${yil}`;

  ozetHaritasi.set(anahtar, (ozetHaritasi.get(anahtar) || 0) + 1);
}

const ozetDizisi = Array.from(ozetHaritasi.entries())
  .map(([anahtar, adet]) => {
    const [sube, yil] = anahtar.split("|");

    return { Şube: sube, Yıl: Number(yil), Adet: adet };
  })
  .sort((a, b) => (a.Şube === b.Şube ? a.Yıl - b.Yıl : a.Şube < b.Şube ? -1 : 1));

const kitap = XLSX.utils.book_new();
const sayfa1 = XLSX.utils.json_to_sheet(satirDizisi);

sayfa1["!cols"] = [{ wch: 13 }, { wch: 10 }, { wch: 18 }, { wch: 42 }, { wch: 12 }, { wch: 12 }, { wch: 14 }];
XLSX.utils.book_append_sheet(kitap, sayfa1, "Faturasiz 2el");

const sayfa2 = XLSX.utils.json_to_sheet(ozetDizisi);

sayfa2["!cols"] = [{ wch: 12 }, { wch: 8 }, { wch: 8 }];
XLSX.utils.book_append_sheet(kitap, sayfa2, "Ozet");

const masaustu = path.join(os.homedir(), "Desktop");
// Sunucuda masaüstü yoktur: CIKTI_KLASOR verilmediyse geçici klasöre yazılır
const hedefKlasor = process.env.CIKTI_KLASOR || (fs.existsSync(masaustu) ? masaustu : os.tmpdir());
const dosyaAdi = path.join(hedefKlasor, `faturasiz_2el_${new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Istanbul" })}.xlsx`);

fs.writeFileSync(dosyaAdi, XLSX.write(kitap, { type: "buffer", bookType: "xlsx" }));

console.log("");
console.log(`Faturasız 2. el satış (iadesiz, IMEI bazlı): ${sonuc.length}`);
console.log(`Sonradan iade edildiği için elenen satış: ${iadeEdilen}`);
console.log(`IMEI'si olmayan veya 15 haneli olmayan 2el satır (listeye alınmadı): ${imeiYok}`);

if (hatalar.length) {
  console.log(`UYARI: ${hatalar.length} ay/depo okunamadı, rapor EKSİK olabilir. Aynı komutu tekrar çalıştırırsan yalnız eksik aylar yeniden denenir.`);
  for (const h of hatalar.slice(0, 10)) console.log("  - " + h);
}

console.log(`Dosya: ${dosyaAdi}`);
