// app/lib/n11-yeni/artir.ts
//
// CNETMOBIL - "N11 (Yeni)" OTOMATİK ADET ARTIRMA (yeni cihaz ürüne eklenince N11 adedi kendiliğinden artar)
//
// Yalnız N11_YENI_YAZMA=on VE N11_YENI_OTOMATIK=on iken çalışır; arka planda, istek/ekranı bekletmez.
// FAZLA SATIŞ KORUMASI: yeni adet = N11'in CANLI adedi + eklenen cihaz sayısı, ve hiçbir zaman "olması gereken" adedi aşmaz.
// ("olması gereken" adedi doğrudan yazmak, N11'de olup panelde henüz atanmamış siparişleri sayarak fazla satışa yol açardı.)
// Canlı adet okunamazsa, ürün N11'de aktif değilse ya da zaten yeterliyse hiçbir şey yazılmaz. Hata olursa elle yöntem açıktır.

import type { Pool } from "pg";

import { sonIslemdenBuyana } from "./anahtar";
import { n11OtomatikAcik, n11UrunDurumuOku } from "./n11api";
import { urunHedefiHafif } from "./otomatik";
import { adetYaz, type AdetPlani } from "./yaz";

const bekle = (ms: number) => new Promise((coz) => setTimeout(coz, ms));

export type ArtirSonuc = "YAZILDI" | "KAPALI" | "GEREKSIZ" | "ATLANDI" | "OKUNAMADI";

export async function artirEklenenIcin(pool: Pool, urunId: string, eklenen: number, kullanici = "otomatik-ekle"): Promise<ArtirSonuc> {
  if (!n11OtomatikAcik()) return "KAPALI";
  if (!Number.isInteger(eklenen) || eklenen <= 0) return "GEREKSIZ";

  const hedef = await urunHedefiHafif(pool, urunId);

  if (hedef === null) return "ATLANDI";

  const ilan = (
    await pool.query(
      `SELECT external_stock_code AS kod, title FROM public.online_listings WHERE channel = 'N11' AND external_product_id = $1 ORDER BY last_synced_at DESC NULLS LAST, id DESC LIMIT 1`,
      [urunId]
    )
  ).rows[0];
  const stokKodu = String(ilan?.kod ?? "").trim();

  if (!stokKodu) return "ATLANDI";

  // Aynı ürüne 30 sn içinde ikinci gönderim yapılmaz; önceki gönderimin N11'de işlenmesi için kalan süre beklenir
  const gecen = await sonIslemdenBuyana(pool, urunId);

  if (gecen !== null && gecen < 30) await bekle(Math.ceil((30 - gecen) * 1000) + 1000);

  const canli = await n11UrunDurumuOku(stokKodu);

  if (!canli) return "OKUNAMADI";
  if (canli.status.toUpperCase() !== "ACTIVE") return "ATLANDI";

  const yeni = Math.min(hedef, canli.quantity + eklenen);

  if (yeni <= canli.quantity || yeni > 1000) return "GEREKSIZ";

  const plan: AdetPlani = {
    urunId,
    baslik: String(ilan?.title ?? ""),
    stokKodu,
    n11Adet: canli.quantity,
    hedef: yeni,
    fark: canli.quantity - yeni,
    yazilabilir: true,
    sebep: null,
    yazmaAcik: true,
  };

  await adetYaz(pool, urunId, plan.n11Adet, plan.hedef, kullanici, { plan, bekle: false });

  return "YAZILDI";
}

// Arka planda çalıştırır: beklenmez, hata yutulur (hata olursa ekrandaki elle "N11 adedini yap" yolu açık kalır)
export function artirArkaPlan(pool: Pool, urunId: string, eklenen: number, kullanici?: string): void {
  void artirEklenenIcin(pool, urunId, eklenen, kullanici)
    .then((sonuc) => console.log("N11_YENI_OTOMATIK_ARTIR:", JSON.stringify({ urunId, eklenen, sonuc })))
    .catch((error) => console.error("N11_YENI_OTOMATIK_ARTIR_ERROR:", urunId, error));
}
