// app/api/stok-rapor/faturasiz-indir/route.ts
//
// CNETMOBIL - sunucuda üretilen "faturasız 2. el satış" Excel'ini tarayıcıdan indirmek için (SALT OKUNUR, SADECE YÖNETİCİ).
// scripts/wingsm-faturasiz-2el.mjs sunucuda /tmp/faturasiz_2el_YYYY-MM-DD.xlsx üretir; bu uç en yenisini verir.
// Yalnız sabit klasördeki (geçici klasör) bu adlı dosyalar verilir; kullanıcıdan yol/dosya adı ALINMAZ.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { NextRequest } from "next/server";

import { json, requireAdminSession } from "@/app/api/wingsm/score-rules/_shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

const DOSYA_DESENI = /^faturasiz_2el_\d{4}-\d{2}-\d{2}\.xlsx$/;

export async function GET(request: NextRequest) {
  const auth = requireAdminSession(request);

  if (!auth.ok) return auth.response;

  try {
    const klasor = os.tmpdir();
    const adaylar = fs.readdirSync(klasor).filter((ad) => DOSYA_DESENI.test(ad)).sort();
    const secilen = adaylar[adaylar.length - 1];

    if (!secilen) {
      return json({ success: false, error: "Sunucuda faturasız 2. el Excel dosyası bulunamadı. Betik çalıştırılmamış ya da dosya silinmiş olabilir." }, 200);
    }

    const icerik = fs.readFileSync(path.join(klasor, secilen));

    return new Response(new Uint8Array(icerik), {
      status: 200,
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${secilen}"`,
        "Content-Length": String(icerik.length),
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return json({ success: false, error: error instanceof Error ? error.message : "Dosya okunamadı." }, 200);
  }
}
