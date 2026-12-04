// app/lib/n11-yeni/renk.ts
//
// CNETMOBIL - "N11 (Yeni)" renk eşleştirme grupları (yalnız ESLEŞTİRMEDE kullanılır; ilan/katalog anahtarı değişmez)
//
// Stoktaki renk yazımı ile N11'deki renk adı çoğu zaman farklıdır (ALTIN/Gold, MAAVİ/Mavi, Natural/Natürel Titanyum,
// Gece Yarısı/Siyah, Yıldız Işığı/Beyaz ...). Burada yalnız KESİN eş anlamlılar aynı gruba alınır; gri/grafit, lacivert/mavi
// gibi belirsizler ayrı kalır. Gerisini yönetici toplu ekranda bir kez seçer ve panel hatırlar (n11_yeni_renk_esleme).

const sade = (value: unknown) =>
  String(value ?? "")
    .toLocaleLowerCase("tr-TR")
    .replace(/ı/g, "i")
    .replace(/İ/g, "i")
    .replace(/ş/g, "s")
    .replace(/ğ/g, "g")
    .replace(/ü/g, "u")
    .replace(/ö/g, "o")
    .replace(/ç/g, "c")
    .replace(/[^a-z0-9 ]/g, " ")
    // titanyum yazım hataları dahil (titanyu, tita, itanyum ...) renk sayılmaz
    .replace(/\b(titan\w*|tita|itanyum)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const KURALLAR: [RegExp, string][] = [
  [/\bmor\b|purple|\blila\b|lilac/, "mor"],
  [/altin|gold/, "altin"],
  [/siyah|syah|black|gece yar|midnight/, "siyah"],
  [/beyaz|white|yildiz isig|starlight/, "beyaz"],
  [/natural|naturel/, "natural"],
  [/\bcol\b|desert/, "col"],
  [/grafit|grafik|graphite/, "grafit"],
  [/\bgri\b|gray|grey|uzay gris/, "gri"],
  [/gumus|silver/, "gumus"],
  [/laciv/, "lacivert"],
  [/ma+vi|blue/, "mavi"],
  [/kirmizi|\bred\b/, "kirmizi"],
  [/\bsari\b|yellow/, "sari"],
  [/yesil|green|zumrut/, "yesil"],
  [/pembe|pink|\brose\b|roze/, "pembe"],
  [/turuncu|orange/, "turuncu"],
];

export function renkGrubu(renk: unknown): string {
  const s = sade(renk);

  for (const [kural, grup] of KURALLAR) {
    if (kural.test(s)) return grup;
  }

  return s.replace(/ /g, "");
}
