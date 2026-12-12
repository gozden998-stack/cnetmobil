"use client";
import React, { useState, useEffect, useRef } from 'react';
import AnaSayfa from './AnaSayfa';
import YoneticiPaneli from './components/YoneticiPaneli';
import CepTablet from './components/screens/CepTablet';
import YNAList from './components/screens/YNAList';
import DisKanal from './components/screens/DisKanal';
import OdemeTalepleri from './components/screens/OdemeTalepleri';
import KampanyaliSifir from './components/screens/KampanyaliSifir';
import IkinciElApple from './components/screens/IkinciElApple';
import IkinciElAndroid from './components/screens/IkinciElAndroid';
import TeknikServis from './components/screens/TeknikServis';
import CihazAlim from './components/screens/CihazAlim';
import CihazTalep from './components/screens/CihazTalep/CihazTalep';
import VodafoneVitrin from './components/screens/CihazTalep/VodafoneVitrin';
import Online from './components/screens/Online/Online';
import Ikas from './components/screens/Ikas/Ikas';
import Idefix from './components/screens/Idefix/Idefix';
import Hepsiburada from './components/screens/Hepsiburada/Hepsiburada';
import Garantili from './components/screens/Garantili/Garantili';
import StokRapor from './components/screens/StokRapor/StokRapor';
import Faturalar from './components/screens/Faturalar/Faturalar';
import StokSayim from './components/screens/StokSayim/StokSayim';
import N11Yeni from './components/screens/N11Yeni/N11Yeni';
import Merkez from './components/screens/Merkez/Merkez';
import Ihale from './components/screens/Ihale/Ihale';
import Tedarik from './components/screens/Tedarik/Tedarik';
import Paratika from './components/screens/Paratika/Paratika';
import Depo from './components/screens/Depo';
import WingsmDegerPuan from './components/screens/WingsmDegerPuan';
import WingsmDegerPuanim from './components/screens/WingsmDegerPuanim';
import VodafoneRaporSonucu from './components/screens/VodafoneRaporSonucu';

const TABLO_ISMI = 'Google Sheets ile Kurumsal Alım Sistemi'; 

// ======================================================
// POSTGRESQL - TARAYICI SADECE KENDİ NEXT.JS API'MİZE BAĞLANIR
// PostgreSQL bilgileri yalnızca sunucudaki DATABASE_URL içinde kalır.
// ======================================================
type SheetRow = {
  id?: number;
  sheet_name: string;
  row_number: number;
  data: any[];
  updated_at?: string;
};

function trimTrailingEmptyCells(row: any[]): any[] {
  const result = [...row];
  while (
    result.length > 0 &&
    (result[result.length - 1] === '' ||
      result[result.length - 1] === null ||
      result[result.length - 1] === undefined)
  ) {
    result.pop();
  }
  return result;
}

function getRangeFromSheetRows(
  rows: SheetRow[],
  startRow: number,
  endRow: number,
  startCol: number,
  endColExclusive: number
): any[][] {
  const result = rows
    .filter((item) => item.row_number >= startRow && item.row_number <= endRow)
    .sort((a, b) => a.row_number - b.row_number)
    .map((item: any) => {
      const rowData = Array.isArray(item.data) ? item.data : [];
      return trimTrailingEmptyCells(rowData.slice(startCol, endColExclusive));
    });

  while (result.length > 0 && result[result.length - 1].length === 0) {
    result.pop();
  }

  return result;
}

function buildPanelData(rows: SheetRow[]) {
  const sheets: Record<string, SheetRow[]> = {};

  rows.forEach((row) => {
    if (!sheets[row.sheet_name]) sheets[row.sheet_name] = [];
    sheets[row.sheet_name].push(row);
  });

  return {
    Devices: getRangeFromSheetRows(sheets['Google Sheets ile Kurumsal Alım Sistemi'] || [], 2, 1000, 0, 6),
    Ayarlar: getRangeFromSheetRows(sheets['Ayarlar'] || [], 1, 100, 0, 2), // 25'te kalırsa sheet'e eklenen yeni oran satırları (Kasa_Cok_Iyi, Kamera_*) okunmuyordu
    Alimlar: getRangeFromSheetRows(sheets['Alimlar'] || [], 2, 500, 0, 8),
    Markalar: getRangeFromSheetRows(sheets['Markalar'] || [], 2, 50, 0, 2),
    CepTablet: getRangeFromSheetRows(sheets['CEP + TABLET+IOT SAAT LIST'] || [], 1, 1000, 0, 12),
    YNA: getRangeFromSheetRows(sheets['YNA LİST'] || [], 1, 1000, 0, 6),
    DisKanal: getRangeFromSheetRows(sheets['DIŞ KANAL SATIN ALMA'] || [], 1, 1000, 0, 3),
    Servis: getRangeFromSheetRows(sheets['Servis_Fiyatlari'] || [], 2, 1000, 0, 7),
    IkinciEl: getRangeFromSheetRows(sheets['2.EL FİYAT LİSTESİ'] || [], 1, 1000, 0, 24),
    Depo: getRangeFromSheetRows(sheets['DEPO'] || [], 1, 1000, 0, 3),
    Hedefler: getRangeFromSheetRows(sheets['HEDEFLER'] || [], 3, 100, 0, 13),
    MagazaGidisat: getRangeFromSheetRows(sheets['MagazaGidisat'] || [], 1, 100, 0, 7),
    PersonelGidisat: getRangeFromSheetRows(sheets['PersonelGidisat'] || [], 2, 100, 0, 12),
    THH: getRangeFromSheetRows(sheets['THH'] || [], 1, 1000, 0, 18),
    CihazTalep: getRangeFromSheetRows(sheets['CihazTalep'] || [], 1, 1000, 0, 15),
    CustomerDevices: getRangeFromSheetRows(sheets['CİHAZ SAT'] || [], 2, 1000, 0, 6),
    CustomerConfig: getRangeFromSheetRows(sheets['CİHAZ SAT'] || [], 2, 50, 13, 15),
  };
}

// ======================================================
// V6 - EKRAN BAZLI CACHE + SEÇİLİ EKRANLARDA REALTIME
// Anlık: Cihaz Talep, Cep + Tablet / Kampanyalı, YNA, Dış Kanal
// Diğer ekranlar: 1 dakika cache
// ======================================================
const SHEET_CACHE_KEY = 'cnet_pg_sheet_rows_cache_v7';
const SHEET_CACHE_META_KEY = 'cnet_pg_sheet_rows_cache_meta_v7';
const NORMAL_SCREEN_CACHE_MS = 1 * 60 * 1000;

const REALTIME_SHEETS = [
  'CihazTalep',
  'CEP + TABLET+IOT SAAT LIST',
  'YNA LİST',
  'DIŞ KANAL SATIN ALMA',
] as const;

const MODE_SHEETS: Record<string, string[]> = {
  ana_sayfa: ['Ayarlar', 'HEDEFLER', 'MagazaGidisat', 'PersonelGidisat'],
  alim: ['Google Sheets ile Kurumsal Alım Sistemi', 'Ayarlar', 'Alimlar', 'Markalar'],
  servis: ['Google Sheets ile Kurumsal Alım Sistemi', 'Ayarlar', 'Markalar', 'Servis_Fiyatlari'],
  cep_tablet: ['CEP + TABLET+IOT SAAT LIST'],
  kampanya_sifir: ['CEP + TABLET+IOT SAAT LIST'],
  yna_list: ['YNA LİST'],
  dis_kanal: ['DIŞ KANAL SATIN ALMA'],
  ikinci_el_apple: ['2.EL FİYAT LİSTESİ'],
  ikinci_el_android: ['2.EL FİYAT LİSTESİ'],
  imei_list: [], // Depo component kendi canlı verisini çeker.
  thh: ['THH'],
  cihaz_talep: ['CihazTalep'],
};

function replaceSheetsInRows(
  base: SheetRow[],
  incoming: SheetRow[],
  sheetNames: string[]
) {
  const names = new Set(sheetNames);
  return [
    ...base.filter((row) => !names.has(row.sheet_name)),
    ...incoming,
  ].sort((a, b) => {
    const sc = a.sheet_name.localeCompare(b.sheet_name, 'tr');
    return sc !== 0 ? sc : a.row_number - b.row_number;
  });
}

function saveSheetCache(rows: SheetRow[], sheetFetchedAt?: Record<string, number>) {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(SHEET_CACHE_KEY, JSON.stringify(rows));
    if (sheetFetchedAt) {
      localStorage.setItem(
        SHEET_CACHE_META_KEY,
        JSON.stringify({ sheetFetchedAt })
      );
    }
  } catch (e) {
    console.warn('Panel cache yazılamadı:', e);
  }
}

async function fetchSheetsDirect(sheetNames: string[]): Promise<SheetRow[]> {
  if (!sheetNames.length) return [];

  const startedAt = performance.now();
  const params = new URLSearchParams();
  sheetNames.forEach((name) => params.append('sheet', name));

  const response = await fetch(`/api/sheet-rows?${params.toString()}`, {
    method: 'GET',
    cache: 'no-store',
    headers: { Accept: 'application/json' },
  });

  const result = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(result?.error || `PostgreSQL API hatası (${response.status})`);
  }

  const allRows = Array.isArray(result?.rows) ? (result.rows as SheetRow[]) : [];

  try {
    const approxBytes = new Blob([JSON.stringify(allRows)]).size;
    console.info(
      `[POSTGRES V7] ${sheetNames.join(' + ')}: ${allRows.length} satır, ${(approxBytes / 1024).toFixed(1)} KB, ${(performance.now() - startedAt).toFixed(0)} ms`
    );
  } catch (_) {}

  return allRows;
}


type AdminEditableSheetTarget = {
  title: string;
  sheetName: string;
};

const ADMIN_EDITABLE_SHEETS: Record<string, AdminEditableSheetTarget> = {
  cep_tablet: {
    title: 'Cep + Tablet',
    sheetName: 'CEP + TABLET+IOT SAAT LIST',
  },
  yna_list: {
    title: 'YNA List',
    sheetName: 'YNA LİST',
  },
  dis_kanal: {
    title: 'Dış Kanal',
    sheetName: 'DIŞ KANAL SATIN ALMA',
  },
  ikinci_el_apple: {
    title: '2. El Listesi',
    sheetName: '2.EL FİYAT LİSTESİ',
  },
  ikinci_el_android: {
    title: '2. El Listesi',
    sheetName: '2.EL FİYAT LİSTESİ',
  },
};

function excelColumnName(indexZeroBased: number) {
  let n = indexZeroBased + 1;
  let result = '';

  while (n > 0) {
    const mod = (n - 1) % 26;
    result = String.fromCharCode(65 + mod) + result;
    n = Math.floor((n - 1) / 26);
  }

  return result;
}

function AdminDynamicSheetEditor({
  target,
  onClose,
  onSaved,
}: {
  target: AdminEditableSheetTarget;
  onClose: () => void;
  onSaved: () => Promise<void> | void;
}) {
  const [rows, setRows] = useState<SheetRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [editingRow, setEditingRow] = useState<number | null>(null);
  const [draft, setDraft] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');

  const loadRows = async () => {
    setLoading(true);
    setMessage('');

    try {
      const freshRows = await fetchSheetsDirect([target.sheetName]);

      setRows(
        freshRows
          .filter((row) => row.sheet_name === target.sheetName)
          .sort((a, b) => a.row_number - b.row_number)
      );
    } catch (error: any) {
      setMessage(error?.message || 'Liste alınamadı.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setEditingRow(null);
    setDraft([]);
    setSearch('');
    loadRows();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target.sheetName]);

  const headerRow =
    rows.find((row) => row.row_number === 1) ||
    rows[0];

  const maxColumns = Math.max(
    headerRow && Array.isArray(headerRow.data)
      ? headerRow.data.length
      : 0,
    ...rows.map((row) =>
      Array.isArray(row.data) ? row.data.length : 0
    ),
    1
  );

  const headers = Array.from(
    { length: maxColumns },
    (_, index) => {
      const value =
        headerRow && Array.isArray(headerRow.data)
          ? headerRow.data[index]
          : '';

      const text = String(value ?? '').trim();

      return text || `SÜTUN ${excelColumnName(index)}`;
    }
  );

  const dataRows = rows
    .filter((row) => row.row_number > 1)
    .filter((row) => {
      const values = Array.isArray(row.data) ? row.data : [];

      if (
        values.every(
          (value) => String(value ?? '').trim() === ''
        )
      ) {
        return false;
      }

      const q = search.trim().toLocaleLowerCase('tr-TR');
      if (!q) return true;

      return values.some((value) =>
        String(value ?? '')
          .toLocaleLowerCase('tr-TR')
          .includes(q)
      );
    });

  const startEdit = (row: SheetRow) => {
    const values = Array.isArray(row.data) ? row.data : [];

    setDraft(
      Array.from(
        { length: maxColumns },
        (_, index) => String(values[index] ?? '')
      )
    );

    setEditingRow(row.row_number);
    setMessage('');
  };

  const saveRow = async () => {
    if (editingRow === null) return;

    const row = rows.find(
      (item) => item.row_number === editingRow
    );

    if (!row) return;

    const original = Array.isArray(row.data) ? row.data : [];

    const changes = Array.from(
      { length: maxColumns },
      (_, index) => {
        const oldValue = String(original[index] ?? '');
        const newValue = String(draft[index] ?? '');

        if (oldValue === newValue) return null;

        return {
          columnNumber: index + 1,
          value: newValue,
        };
      }
    ).filter(
      (
        item
      ): item is { columnNumber: number; value: string } =>
        item !== null
    );

    if (!changes.length) {
      setEditingRow(null);
      setDraft([]);
      return;
    }

    setSaving(true);
    setMessage('');

    try {
      const response = await fetch('/api/panel-action', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          type: 'UPDATE_LIST_CELLS',
          sheetName: target.sheetName,
          rowNumber: editingRow,
          changes,
        }),
      });

      const result = await response.json().catch(() => ({}));

      if (!response.ok || result?.result !== 'success') {
        throw new Error(
          result?.message || 'Kayıt yapılamadı.'
        );
      }

      setRows((current) =>
        current.map((item: any) => {
          if (item.row_number !== editingRow) return item;

          return {
            ...item,
            data: Array.from(
              { length: maxColumns },
              (_, index) => String(draft[index] ?? '')
            ),
            updated_at: new Date().toISOString(),
          };
        })
      );

      setEditingRow(null);
      setDraft([]);
      setMessage('Kaydedildi.');

      await onSaved();

      window.setTimeout(() => setMessage(''), 2200);
    } catch (error: any) {
      setMessage(error?.message || 'Kayıt yapılamadı.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[250] overflow-hidden bg-slate-950/65 p-0 backdrop-blur-sm print:hidden sm:p-4">
      <div className="mx-auto flex h-full w-full max-w-[1800px] flex-col overflow-hidden rounded-none bg-white shadow-2xl sm:rounded-[22px]">
        <div className="flex shrink-0 flex-col gap-4 border-b border-slate-200 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="text-[10px] font-black uppercase tracking-[0.2em] text-blue-600">
              SUPER ADMIN DÜZENLE
            </div>
            <h2 className="mt-1 text-2xl font-black text-slate-900">
              {target.title}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Listede ara..."
              className="h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-4 text-base font-semibold outline-none focus:border-blue-500 sm:h-10 sm:w-auto sm:min-w-[220px] sm:text-sm"
            />

            <button
              type="button"
              onClick={loadRows}
              disabled={loading || saving}
              className="h-10 rounded-xl border border-slate-200 px-4 text-xs font-black text-slate-600 disabled:opacity-50"
            >
              YENİLE
            </button>

            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="h-10 rounded-xl bg-slate-900 px-4 text-xs font-black text-white disabled:opacity-50"
            >
              KAPAT
            </button>
          </div>
        </div>

        {message && (
          <div className={`mx-5 mt-4 rounded-xl border px-4 py-3 text-sm font-black ${
            message === 'Kaydedildi.'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
              : 'border-rose-200 bg-rose-50 text-rose-700'
          }`}>
            {message}
          </div>
        )}

        <div className="mobile-safe-scroll min-h-0 flex-1 overflow-auto p-3 sm:p-4 custom-scrollbar">
          {loading ? (
            <div className="flex h-full items-center justify-center text-sm font-black text-slate-400">
              Liste yükleniyor...
            </div>
          ) : (
            <table className="w-full min-w-[980px] table-fixed border-separate border-spacing-0 text-[10px] sm:min-w-0 sm:text-[11px]">
              <thead className="sticky top-0 z-20">
                <tr>
                  <th className="w-[52px] border-b border-r border-slate-700 bg-slate-900 px-2 py-2 text-left text-[11px] font-black text-white">
                    SATIR
                  </th>

                  {headers.map((header, index) => (
                    <th
                      key={`${header}-${index}`}
                      className="border-b border-r border-slate-700 bg-slate-900 px-2 py-2 text-left text-[11px] font-black text-white break-words"
                    >
                      <div className="truncate" title={header}>
                        {header}
                      </div>
                      <div className="mt-1 text-[11px] text-slate-400">
                        {excelColumnName(index)}
                      </div>
                    </th>
                  ))}

                  <th className="w-[118px] border-b border-l border-slate-700 bg-slate-900 px-2 py-2 text-right text-[11px] font-black text-white">
                    İŞLEM
                  </th>
                </tr>
              </thead>

              <tbody>
                {dataRows.map((row) => {
                  const isEditing = editingRow === row.row_number;
                  const rowData = Array.isArray(row.data) ? row.data : [];

                  return (
                    <tr key={row.row_number}>
                      <td className="border-b border-r border-slate-200 bg-slate-50 px-2 py-2 text-center font-black text-slate-500">
                        {row.row_number}
                      </td>

                      {headers.map((_, index) => (
                        <td
                          key={`${row.row_number}-${index}`}
                          className="border-b border-r border-slate-200 bg-white p-1.5 align-top break-words"
                        >
                          {isEditing ? (
                            <input
                              value={draft[index] ?? ''}
                              onChange={(e) =>
                                setDraft((current) => {
                                  const next = [...current];
                                  next[index] = e.target.value;
                                  return next;
                                })
                              }
                              className="h-9 w-full min-w-0 rounded-lg border border-blue-200 px-2 text-[10px] font-bold outline-none focus:border-blue-500"
                            />
                          ) : (
                            <div className="w-full whitespace-pre-wrap break-words font-semibold leading-4 text-slate-700">
                              {String(rowData[index] ?? '') || '-'}
                            </div>
                          )}
                        </td>
                      ))}

                      <td className="border-b border-l border-slate-200 bg-white p-1.5 text-right">
                        {isEditing ? (
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                if (!saving) {
                                  setEditingRow(null);
                                  setDraft([]);
                                }
                              }}
                              disabled={saving}
                              className="h-8 rounded-lg border border-slate-200 px-2 text-[11px] font-black"
                            >
                              İPTAL
                            </button>

                            <button
                              type="button"
                              onClick={saveRow}
                              disabled={saving}
                              className="h-8 rounded-lg bg-emerald-600 px-2 text-[11px] font-black text-white disabled:opacity-50"
                            >
                              {saving ? 'KAYDEDİLİYOR...' : 'KAYDET'}
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => startEdit(row)}
                            disabled={editingRow !== null}
                            className="h-8 w-full rounded-lg bg-blue-600 px-2 text-[11px] font-black text-white disabled:opacity-30"
                          >
                            DÜZENLE
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        <div className="shrink-0 border-t border-slate-200 bg-slate-50 px-5 py-3 text-[10px] font-bold text-slate-500">
          Yeni başlıklı sütun Google Sheets'ten PostgreSQL'e senkronlandıktan sonra burada otomatik çıkar.
        </div>
      </div>
    </div>
  );
}

const IP_HARITASI: any = {
  "78.188.91.172": "CMR SARAY",
  "46.196.12.101": "CMR KAPAKLI",
  "31.155.79.145": "CMR MERKEZ",
  "149.0.18.162": "CMR CADDE"
};

const MASTER_IPLER = [
  "95.70.226.118"
];

// ======================================================
// VODAFONE MAĞAZA IP'LERİ
// Vodafone Kanalı personel hesabı tek mail ile kullanılabilir.
// Ancak giriş yalnızca aşağıdaki 4 yetkili mağaza IP'sinden kabul edilir.
// Aynı VODAFONE KANALI hesabı Meydan / Saray / Erna / Tekira mağazalarında çalışır.
// ======================================================
const VODAFONE_IPLER: string[] = [
  "95.70.226.118", // Vodafone Meydan
  "95.70.220.18",  // Vodafone Saray
  "149.0.19.109",  // Vodafone Erna
  "94.54.124.85",  // Vodafone Tekira
];

// Bayi/partner erişimi için mevcut teknik şube anahtarını değiştirmiyoruz.
// Böylece mevcut kullanıcılar, fiyat mantığı ve ekran yetkileri bozulmaz.
// Kullanıcıya görünen isim aşağıda CNETMOBIL PARTNER olarak değiştirilir.
const PARTNER_BRANCH_KEY = "ZUMAY KANALI";
const PARTNER_DISPLAY_NAME = "CNETMOBIL PARTNER";

// Belirli model/hafıza kombinasyonları için nakit/takas teklif tavanı.
// Cihaz durumu (mükemmel dahil) ne olursa olsun bu tutar geçilmez.
const PURCHASE_PRICE_CAPS: Array<{ model: string; capacity: string; maxPrice: number }> = [
  { model: 'iPhone 13', capacity: '128GB', maxPrice: 25000 },
];

function getPurchasePriceCap(modelName: string, capacityLabel: string | undefined | null) {
  const normalizedCapacity = String(capacityLabel || '').replace(/\s+/g, '').toUpperCase();
  const rule = PURCHASE_PRICE_CAPS.find(
    (item) => item.model === modelName && item.capacity === normalizedCapacity
  );
  return rule ? rule.maxPrice : null;
}

// GEÇİCİ MUAFİYET (2026-12-01): bu şubelerin personeli IP kısıtına takılmaz (mağaza internetleri yok).
// İnternet düzelince bu listeyi boşalt: IP kontrolü kendiliğinden geri gelir.
// NOT: 'VODAFONE KANALI' tek ortak hesap olduğu için muafiyet Vodafone'un 4 mağazasının hepsini kapsar.
const IP_MUAF_SUBELER: string[] = ['CMR MERKEZ', 'VODAFONE KANALI'];

function personelIpYetkili(branch: string, currentIp: string) {
  if (IP_MUAF_SUBELER.includes(branch)) return true;

  if (MASTER_IPLER.includes(currentIp)) return true;

  if (branch === PARTNER_BRANCH_KEY) return true;

  if (branch === 'VODAFONE KANALI') {
    return VODAFONE_IPLER.length === 0 || VODAFONE_IPLER.includes(currentIp);
  }

  return IP_HARITASI[currentIp] === branch;
}

export default function CnetmobilCmrFinalUltimate() {
  const [authLoading, setAuthLoading] = useState(true); 
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [entryPass, setEntryPass] = useState('');
  const [loginEmail, setLoginEmail] = useState('');
  const [loginLoading, setLoginLoading] = useState(false);
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [authView, setAuthView] = useState<'login' | 'forgot' | 'reset'>('login');
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotMessage, setForgotMessage] = useState('');
  const [forgotLoading, setForgotLoading] = useState(false);
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newPasswordAgain, setNewPasswordAgain] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [resetLoading, setResetLoading] = useState(false);
  const [resetMessage, setResetMessage] = useState('');
  const [resetSuccess, setResetSuccess] = useState(false);
  
  const [isMasterAccess, setIsMasterAccess] = useState(false);
  const [isSuperAdminUser, setIsSuperAdminUser] = useState(false);
  const [accessRole, setAccessRole] = useState('');
  const [adminSheetEditor, setAdminSheetEditor] = useState<AdminEditableSheetTarget | null>(null);
  
  const [appMode, setAppMode] = useState<'ana_sayfa' | 'merkez' | 'online' | 'ikas' | 'idefix' | 'hepsiburada' | 'garantili' | 'alim' | 'paratika' | 'servis' | 'cep_tablet' | 'yna_list' | 'dis_kanal' | 'ikinci_el_apple' | 'ikinci_el_android' | 'imei_list' | 'kampanya_sifir' | 'thh' | 'cihaz_talep' | 'stok_rapor' | 'n11_yeni' | 'ihale' | 'wingsm_deger_puan' | 'tedarik' | 'odeme_talepleri' | 'faturalar' | 'stok_sayim'>('ana_sayfa');

  // Super Admin panelinden normal panelde belirli ekrana direkt geçiş:
  // /?view=normal&mode=dis_kanal
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const requestedMode =
      new URLSearchParams(window.location.search).get('mode');

    const allowedModes = [
      'ana_sayfa',
      'merkez',
      'online',
      'alim',
      'paratika',
      'servis',
      'cep_tablet',
      'yna_list',
      'dis_kanal',
      'ikinci_el_apple',
      'ikinci_el_android',
      'imei_list',
      'kampanya_sifir',
      'thh',
      'cihaz_talep',
      'ihale',
    ];

    if (requestedMode && allowedModes.includes(requestedMode)) {
      setAppMode(requestedMode as any);
      setStep(1);
    }
  }, []);

  const currentAdminEditableSheet = ADMIN_EDITABLE_SHEETS[appMode] || null;

  // --- THH MODÜLÜ STATE'LERİ ---
  const [thhData, setThhData] = useState<any[][]>([]);
  const initialThhForm = {
    rowIndex: null as number | null,
    adSoyad: '', musteriTelefon: '', basvuruTarihi: '', sayi: '', konu: '', kepAdresi: '',
    markaModel: '', imeiNo: '', faturaNo: '', faturaTutari: '', alisBilgileri: '',
    durumu: '', durumu2: '', durumu3: '', durumu4: '', sonuc: '',
    ucretIadesi: '', sonuc2: ''
  };
  const [thhForm, setThhForm] = useState(initialThhForm);
  const [thhSaving, setThhSaving] = useState(false);

  // --- CİHAZ TALEP STATE'LERİ ---
  // --- CİHAZ TALEP ---
  // Cihaz Talep verisi ve ekran araması parent'ta kalır.
  const [cihazTalepData, setCihazTalepData] = useState<any[][]>([]);
  const [cihazTalepSearch, setCihazTalepSearch] = useState('');
  const [cihazTalepPage, setCihazTalepPage] = useState(1);
  const [cihazTalepOpenActiveSignal, setCihazTalepOpenActiveSignal] = useState(0);

  const [cepTabletData, setCepTabletData] = useState<any[][]>([]);
  const [ynaData, setYnaData] = useState<any[][]>([]);
  const [disKanalData, setDisKanalData] = useState<any[][]>([]);
  const [ikinciElData, setIkinciElData] = useState<any[][]>([]); 
  
  const [magazaGidisatData, setMagazaGidisatData] = useState<any[][]>([]);
  const [personelData, setPersonelData] = useState<any[][]>([]);
  const [hedeflerData, setHedeflerData] = useState<any[][]>([]);
  const servisFiyatlariRef = useRef<any>({});
  const [servisFiyatlari, setServisFiyatlari] = useState<Record<string, {ekran?: string, ekranOrj?: string, ekranOled?: string, ekranCipli?: string, batarya?: string, arkaCam?: string, kasa?: string}>>({});

  const [db, setDb] = useState<any[]>([]);
  const [brandDb, setBrandDb] = useState<any[]>([]);
  const [config, setConfig] = useState<any>({});
  const [alimlar, setAlimlar] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [step, setStep] = useState(1);
  const [selectedBrand, setSelectedBrand] = useState('');
  const [selectedModelName, setSelectedModelName] = useState('');
  const [selectedCapacity, setSelectedCapacity] = useState<any>(null);
  const [selectedBranch, setSelectedBranch] = useState('CMR MERKEZ');
  const [selectedColor, setSelectedColor] = useState('Diğer'); 
  const [searchQuery, setSearchQuery] = useState('');

  const isAuctionOnlyUser = accessRole === 'ihale_kullanici';

  // Sadece ihale görüntüleme rolü başka ekrana geçemez.
  useEffect(() => {
    if (!isLoggedIn || !isAuctionOnlyUser) return;

    if (appMode !== 'ihale') {
      setAppMode('ihale');
    }

    if (step !== 1) {
      setStep(1);
    }
  }, [isLoggedIn, isAuctionOnlyUser, appMode, step]);
  const [mobileSubMenuOpen, setMobileSubMenuOpen] = useState(false);

  // MOBİL ANA MENÜ / DRAWER
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Mobil menü açıkken arka plan kaymasın.
  useEffect(() => {
    if (typeof document === 'undefined') return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = mobileMenuOpen ? 'hidden' : previousOverflow;

    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [mobileMenuOpen]);

  // Tablet / masaüstüne dönüldüğünde mobil drawer kapansın.
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handleResize = () => {
      if (window.innerWidth >= 1024) {
        setMobileMenuOpen(false);
      }
    };

    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const secondHandMenuButtonRef = useRef<HTMLButtonElement | null>(null);
  const [secondHandMenuPos, setSecondHandMenuPos] = useState({
    left: 0,
    top: 0,
    width: 220,
  });

  // FİYAT LİSTELERİ DROPDOWN (2. El Listesi'nden bağımsız, kendi ref/state'i)
  const fiyatListeleriMenuButtonRef = useRef<HTMLButtonElement | null>(null);
  const [fiyatListeleriMenuPos, setFiyatListeleriMenuPos] = useState({
    left: 0,
    top: 0,
    width: 220,
  });
  const [fiyatSubMenuOpen, setFiyatSubMenuOpen] = useState(false);

  // ENTEGRASYONLAR DROPDOWN
  // N11 mevcut çalışan Online component'ini kullanmaya devam eder.
  // N11, İkas ve İdefix ayrı entegrasyon ekranlarıdır; Hepsiburada şimdilik pasif.
  const [integrationsMenuOpen, setIntegrationsMenuOpen] = useState(false);
  const integrationsMenuButtonRef = useRef<HTMLButtonElement | null>(null);
  const [integrationsMenuPos, setIntegrationsMenuPos] = useState({
    left: 0,
    top: 0,
    width: 280,
  });

  // CİHAZ TALEP MAĞAZA DROPDOWN
  // Sadece üst menü seçimi için kullanılır.
  // Cihaz Talep ekranının mevcut görseli / modalları / çalışma yapısı değişmez.
  const [cihazTalepMenuOpen, setCihazTalepMenuOpen] = useState(false);
  const cihazTalepMenuButtonRef = useRef<HTMLButtonElement | null>(null);
  const [cihazTalepMenuPos, setCihazTalepMenuPos] = useState({
    left: 0,
    top: 0,
    width: 240,
  });
  const [cihazTalepSourceBranch, setCihazTalepSourceBranch] = useState<
    'CNET' | 'CMR' | 'CADDE' | 'KAPAKLI' | 'SARAY'
  >('CMR');
  const [customer, setCustomer] = useState({ name: '', phone: '', imei: '' });
  const [status, setStatus] = useState<any>({ power: null, screen: null, cosmetic: null, faceId: null, battery: null, sim: null, warranty: null, speaker: null, camera: null });
  const [prices, setPrices] = useState({ cash: 0, trade: 0 });
  const [isCustomOfferActive, setIsCustomOfferActive] = useState(false);
  const [customOffer, setCustomOffer] = useState<string>('');
  
  const [isCustomTradeOfferActive, setIsCustomTradeOfferActive] = useState(false);
  const [customTradeOffer, setCustomTradeOffer] = useState<string>('');
  
  const [purchaseType, setPurchaseType] = useState<'NAKİT' | 'TAKAS' | 'ALINMADI' | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [adminPass, setAdminPass] = useState('');
  const [newDevice, setNewDevice] = useState({ brand: 'Apple', name: '', cap: '', base: '', img: '', minPrice: '0' });
  const [isInstallmentModalOpen, setIsInstallmentModalOpen] = useState(false);
  const [installmentAmount, setInstallmentAmount] = useState('');
  
  // --- KASKO EKLENTİSİ ---
  const [isKaskoModalOpen, setIsKaskoModalOpen] = useState(false);
  const [kaskoAmount, setKaskoAmount] = useState('');

  const [adminSelectedBranch, setAdminSelectedBranch] = useState<string>('TÜM ŞUBELER');
  const [dateFilterType, setDateFilterType] = useState<string>('TÜM ZAMANLAR');
  const [customStartDate, setCustomStartDate] = useState<string>('');
  const [customEndDate, setCustomEndDate] = useState<string>('');

  const [ekspertizModalData, setEkspertizModalData] = useState<{customer: string, device: string, data: string} | null>(null);

  const [toastMessages, setToastMessages] = useState<{id: number, text: string, type: 'new' | 'price'}[]>([]);
  const prevDbRef = useRef<any[]>([]);
  const prevCepTabletRef = useRef<any[][]>([]);
  const toastIdCounter = useRef(0);

  // ======================================================
  // MAĞAZAYA GELEN YENİ CİHAZ TALEBİ + BİLDİRİM MERKEZİ
  // Toast 12 sn görünür, okunmamış sayaç kullanıcı açana kadar kalır.
  // Son 20 bildirim mağaza bazlı tarayıcıda saklanır.
  // ======================================================
  type DeviceRequestNotification = {
    id: string;
    requestId: string;
    requesterBranch: string;
    ownerBranch: string;
    deviceName: string;
    imei: string;
    status: string;
    createdAt: string;
    unread: boolean;
  };

  const [requestNotifications, setRequestNotifications] = useState<DeviceRequestNotification[]>([]);
  const [requestNotificationOpen, setRequestNotificationOpen] = useState(false);
  const seenIncomingRequestIdsRef = useRef<Set<string>>(new Set());
  const incomingRequestNotificationReadyRef = useRef(false);
  const requestNotificationBranchRef = useRef('');

  const requestNotificationStorageKey = (branch: string) =>
    `cnet_device_request_notifications_v1_${branch}`;

  const saveRequestNotifications = (
    branch: string,
    items: DeviceRequestNotification[]
  ) => {
    if (typeof window === 'undefined' || !branch) return;

    try {
      localStorage.setItem(
        requestNotificationStorageKey(branch),
        JSON.stringify(items.slice(0, 20))
      );
    } catch (error) {
      console.warn('Talep bildirimleri kaydedilemedi:', error);
    }
  };

  const unreadRequestNotificationCount =
    requestNotifications.filter((item) => item.unread).length;

  const openRequestNotificationCenter = () => {
    setRequestNotificationOpen((current) => {
      const next = !current;

      if (next) {
        setRequestNotifications((items) => {
          const marked = items.map((item) => ({
            ...item,
            unread: false,
          }));

          saveRequestNotifications(
            requestNotificationBranchRef.current,
            marked
          );

          return marked;
        });
      }

      return next;
    });
  };

  const requestNotificationStatusText = (status: string) => {
    const value = String(status || '')
      .trim()
      .toLocaleUpperCase('tr-TR');

    if (value === 'PENDING') return 'BEKLİYOR';
    if (value === 'SENT') return 'GÖNDERİLDİ';
    if (value === 'TRANSFER_WAITING') return 'TRANSFERDE';
    if (value === 'REJECTED') return 'REDDEDİLDİ';
    if (value === 'COMPLETED') return 'TAMAMLANDI';
    if (value === 'CANCELLED') return 'İPTAL';

    return value || 'BEKLİYOR';
  };

  const requestNotificationTimeText = (value: string) => {
    const time = new Date(value).getTime();

    if (!Number.isFinite(time)) return '';

    const diffMs = Math.max(0, Date.now() - time);
    const minute = Math.floor(diffMs / 60_000);

    if (minute < 1) return 'Şimdi';
    if (minute < 60) return `${minute} dk önce`;

    const hour = Math.floor(minute / 60);
    if (hour < 24) return `${hour} sa önce`;

    const day = Math.floor(hour / 24);
    if (day < 7) return `${day} gün önce`;

    return new Date(value).toLocaleString('tr-TR', { timeZone: "Europe/Istanbul",
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  useEffect(() => {
    if (!isLoggedIn) {
      seenIncomingRequestIdsRef.current = new Set();
      incomingRequestNotificationReadyRef.current = false;
      requestNotificationBranchRef.current = '';
      setRequestNotifications([]);
      setRequestNotificationOpen(false);
      return;
    }

    let cancelled = false;

    const checkIncomingDeviceRequests = async () => {
      try {
        const response = await fetch('/api/stock/requests', {
          method: 'GET',
          cache: 'no-store',
          credentials: 'same-origin',
        });

        const result = await response.json().catch(() => ({}));

        if (
          cancelled ||
          !response.ok ||
          !result?.success
        ) {
          return;
        }

        const myBranch = String(
          result?.currentUser?.stockBranchCode || ''
        )
          .trim()
          .toLocaleUpperCase('tr-TR');

        if (!myBranch) return;

        if (requestNotificationBranchRef.current !== myBranch) {
          requestNotificationBranchRef.current = myBranch;

          try {
            const saved = JSON.parse(
              localStorage.getItem(
                requestNotificationStorageKey(myBranch)
              ) || '[]'
            );

            setRequestNotifications(
              Array.isArray(saved)
                ? saved.slice(0, 20)
                : []
            );
          } catch (error) {
            console.warn('Talep bildirimleri okunamadı:', error);
            setRequestNotifications([]);
          }
        }

        const requests = Array.isArray(result?.requests)
          ? result.requests
          : [];

        const requestStatusMap = new Map<string, string>();

        requests.forEach((request: any) => {
          const requestId = String(request?.request_id || '');
          if (!requestId) return;

          requestStatusMap.set(
            requestId,
            String(request?.request_status || '')
          );
        });

        // Önceden gelen bildirimin durumu değiştiyse merkezde de güncelle.
        setRequestNotifications((items) => {
          let changed = false;

          const next = items.map((item) => {
            const currentStatus = requestStatusMap.get(item.requestId);

            if (!currentStatus || currentStatus === item.status) {
              return item;
            }

            changed = true;
            return {
              ...item,
              status: currentStatus,
            };
          });

          if (changed) {
            saveRequestNotifications(myBranch, next);
          }

          return changed ? next : items;
        });

        const incomingPending = requests.filter((request: any) => {
          const status = String(request?.request_status || '')
            .trim()
            .toLocaleUpperCase('tr-TR');

          const ownerBranch = String(request?.owner_branch_code || '')
            .trim()
            .toLocaleUpperCase('tr-TR');

          return status === 'PENDING' && ownerBranch === myBranch;
        });

        // İlk sorguda eski talepleri yeni bildirim gibi göstermiyoruz.
        if (!incomingRequestNotificationReadyRef.current) {
          seenIncomingRequestIdsRef.current = new Set(
            incomingPending.map((request: any) =>
              String(request?.request_id || '')
            )
          );

          incomingRequestNotificationReadyRef.current = true;
          return;
        }

        for (const request of incomingPending) {
          const requestId = String(request?.request_id || '');

          if (
            !requestId ||
            seenIncomingRequestIdsRef.current.has(requestId)
          ) {
            continue;
          }

          seenIncomingRequestIdsRef.current.add(requestId);

          const requesterBranch = String(
            request?.requester_branch_code || 'BAŞKA MAĞAZA'
          ).trim();

          const ownerBranch = String(
            request?.owner_branch_code || myBranch
          ).trim();

          const deviceName = [
            request?.brand,
            request?.model,
            request?.memory,
          ]
            .map((value) => String(value || '').trim())
            .filter(Boolean)
            .join(' ');

          const imei = String(request?.imei || '').trim();

          const centerItem: DeviceRequestNotification = {
            id: `request-${requestId}`,
            requestId,
            requesterBranch,
            ownerBranch,
            deviceName:
              deviceName || 'Stokunuzdaki cihaz',
            imei,
            status: String(
              request?.request_status || 'PENDING'
            ),
            createdAt:
              String(request?.requested_at || '') ||
              new Date().toISOString(),
            unread: true,
          };

          setRequestNotifications((items) => {
            const next = [
              centerItem,
              ...items.filter(
                (item) => item.requestId !== requestId
              ),
            ].slice(0, 20);

            saveRequestNotifications(myBranch, next);
            return next;
          });

          toastIdCounter.current += 1;
          const notificationId = toastIdCounter.current;

          setToastMessages((prev) => [
            ...prev,
            {
              id: notificationId,
              type: 'new',
              text:
                `🔔 YENİ CİHAZ TALEBİ: ${requesterBranch} mağazası ` +
                `${deviceName || 'stokunuzdaki bir cihazı'} talep etti.` +
                `${imei ? ` IMEI: ${imei}` : ''}`,
            },
          ]);

          window.setTimeout(() => {
            setToastMessages((prev) =>
              prev.filter((item) => item.id !== notificationId)
            );
          }, 12000);
        }
      } catch (error) {
        console.error('Cihaz talep bildirim kontrol hatası:', error);
      }
    };

    checkIncomingDeviceRequests();

    const intervalId = window.setInterval(
      checkIncomingDeviceRequests,
      5000
    );

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
    };
  }, [isLoggedIn]);

  const sheetRowsRef = useRef<SheetRow[]>([]);

  const branches = [
    { name: "CMR CADDE", phone: "905443214534" },
    { name: "CMR MERKEZ", phone: "905416801905" },
    { name: "CMR KAPAKLI", phone: "905327005959" },
    { name: "CMR SARAY", phone: "905416801905" },
    { name: "VODAFONE KANALI", phone: "905425420000" },
    { name: PARTNER_BRANCH_KEY, phone: "905000000000" }
  ];

  const brandAssets: any = {
    "Apple": { logo: "https://upload.wikimedia.org/wikipedia/commons/f/fa/Apple_logo_black.svg" },
    "Samsung": { logo: "https://upload.wikimedia.org/wikipedia/commons/2/24/Samsung_Logo.svg" },
    "Huawei": { logo: "https://upload.wikimedia.org/wikipedia/commons/e/e8/Huawei_logo.svg" },
    "Xiaomi": { logo: "https://upload.wikimedia.org/wikipedia/commons/a/ae/Xiaomi_logo_%282021-%29.svg" },
    "Oppo": { logo: "https://upload.wikimedia.org/wikipedia/commons/0/0d/Oppo_Logo.svg" },
    "Realme": { logo: "https://upload.wikimedia.org/wikipedia/commons/1/1a/Realme-Logo.png" },
    "Vivo": { logo: "https://upload.wikimedia.org/wikipedia/commons/e/e5/Vivo_logo.svg" },
    "Macbook": { logo: "https://www.freeiconspng.com/thumbs/laptop-icon/apple-laptop-icon-14.png" }
  };

  // isZumay adı child component uyumluluğu için korunuyor.
  // İşlevsel olarak artık CNETMOBIL PARTNER kanalını temsil ediyor.
  const isZumay = selectedBranch === PARTNER_BRANCH_KEY;
  const visibleBranchName = isZumay ? PARTNER_DISPLAY_NAME : selectedBranch;

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const token = new URLSearchParams(window.location.search).get('reset_token');
    if (token) {
      setResetToken(token);
      setAuthView('reset');
    }
  }, []);

  useEffect(() => {
    const verifySession = async () => {
      try {
        const res = await fetch('/api/auth', {
          method: 'GET',
          cache: 'no-store',
        });

        if (!res.ok) {
          setIsLoggedIn(false);
          setIsMasterAccess(false);
          setIsAdmin(false);
          setAccessRole('');
          setAuthLoading(false);
          return;
        }

        const session = await res.json();

        if (!session?.success) {
          setIsLoggedIn(false);
          setIsMasterAccess(false);
          setIsAdmin(false);
          setAccessRole('');
          setAuthLoading(false);
          return;
        }

        const sessionAccessRole = String(session.accessRole || session.role || '');
        setAccessRole(sessionAccessRole);

        if (sessionAccessRole === 'ihale_kullanici') {
          setSelectedBranch(String(session.branch || 'CMR MERKEZ'));
          setIsMasterAccess(false);
          setIsAdmin(false);
          setIsSuperAdminUser(false);
          setAppMode('ihale');
          setStep(1);
          setIsLoggedIn(true);
          setAuthLoading(false);
          return;
        }

        if (session.role === 'yonetici') {
          setIsMasterAccess(true);
          setIsAdmin(true);
          setSelectedBranch(session.branch || 'CMR MERKEZ');
          setIsLoggedIn(true);

          try {
            const meRes = await fetch('/api/me', {
              method: 'GET',
              cache: 'no-store',
            });
            const meData = await meRes.json().catch(() => ({}));
            const superAdmin = Boolean(meRes.ok && meData?.isSuperAdmin);
            setIsSuperAdminUser(superAdmin);
          } catch (error) {
            console.error('Super Admin kontrol hatası:', error);
            setIsSuperAdminUser(false);
          }

          setAuthLoading(false);
          return;
        }

        if (session.role === 'personel') {
          const branch = String(session.branch || '');

          if (branch === PARTNER_BRANCH_KEY) {
            setSelectedBranch(branch);
            setIsMasterAccess(false);
            setIsAdmin(false);
            setIsSuperAdminUser(false);
            setIsLoggedIn(true);
            setAuthLoading(false);
            return;
          }

          const currentIp = IP_MUAF_SUBELER.includes(branch)
            ? ''
            : String((await (await fetch('https://api.ipify.org?format=json')).json()).ip || '');

          if (personelIpYetkili(branch, currentIp)) {
            setSelectedBranch(branch);
            setIsMasterAccess(false);
            setIsAdmin(false);
            setIsSuperAdminUser(false);
            setIsLoggedIn(true);
            setAuthLoading(false);
            return;
          }

          // Yetkisiz mağaza ağı: sunucu tarafındaki HttpOnly oturumu da kapat.
          await fetch('/api/auth', { method: 'DELETE' });
          setIsLoggedIn(false);
          setIsMasterAccess(false);
          setIsAdmin(false);
        }
      } catch (error) {
        console.error('Session kontrol hatası:', error);
        setIsLoggedIn(false);
        setIsMasterAccess(false);
        setIsAdmin(false);
      }

      setAuthLoading(false);
    };

    verifySession();
  }, []);

  const handleLogin = async () => {
    if (!loginEmail.trim()) {
      alert('Lütfen e-posta adresinizi girin.');
      return;
    }

    if (!entryPass) {
      alert('Lütfen şifrenizi girin.');
      return;
    }

    setLoginLoading(true);

    try {
      const res = await fetch('/api/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: loginEmail.trim().toLowerCase(),
          password: entryPass,
        }),
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok || !data.success) {
        alert(data.message || 'E-posta veya şifre hatalı.');
        setLoginLoading(false);
        return;
      }

      const matchedBranch = String(data.branch || '');
      const loginAccessRole = String(data.accessRole || data.role || '');
      setAccessRole(loginAccessRole);

      if (loginAccessRole === 'ihale_kullanici') {
        setSelectedBranch(matchedBranch || 'CMR MERKEZ');
        setIsMasterAccess(false);
        setIsAdmin(false);
        setIsSuperAdminUser(false);
        setAppMode('ihale');
        setStep(1);
        setIsLoggedIn(true);
        setEntryPass('');
        setLoginLoading(false);
        return;
      }

      if (data.role === 'yonetici') {
        setIsMasterAccess(true);
        setIsAdmin(true);
        setSelectedBranch(matchedBranch || 'CMR MERKEZ');
        setIsLoggedIn(true);
        setEntryPass('');

        try {
          const meRes = await fetch('/api/me', {
            method: 'GET',
            cache: 'no-store',
          });
          const meData = await meRes.json().catch(() => ({}));
          const superAdmin = Boolean(meRes.ok && meData?.isSuperAdmin);
          setIsSuperAdminUser(superAdmin);
        } catch (error) {
          console.error('Super Admin kontrol hatası:', error);
          setIsSuperAdminUser(false);
        }

        setLoginLoading(false);
        return;
      }

      if (data.role !== 'personel' || !matchedBranch) {
        await fetch('/api/auth', { method: 'DELETE' });
        alert('Kullanıcı yetkisi doğrulanamadı.');
        setLoginLoading(false);
        return;
      }

      if (matchedBranch === PARTNER_BRANCH_KEY) {
        setSelectedBranch(matchedBranch);
        setIsMasterAccess(false);
        setIsAdmin(false);
        setIsSuperAdminUser(false);
        setIsLoggedIn(true);
        setEntryPass('');
        setLoginLoading(false);
        return;
      }

      const currentIp = IP_MUAF_SUBELER.includes(matchedBranch)
        ? ''
        : String((await (await fetch('https://api.ipify.org?format=json')).json()).ip || '');

      if (personelIpYetkili(matchedBranch, currentIp)) {
        setSelectedBranch(matchedBranch);
        setIsMasterAccess(false);
        setIsAdmin(false);
        setIsSuperAdminUser(false);
        setIsLoggedIn(true);
        setEntryPass('');
      } else {
        await fetch('/api/auth', { method: 'DELETE' });

        const guvenlikMesaji =
          matchedBranch === 'VODAFONE KANALI'
            ? `GÜVENLİK UYARISI: Vodafone Kanalı kullanıcısı yalnızca yetkili Vodafone mağaza Wi-Fi ağlarından giriş yapabilir. (IP: ${currentIp})`
            : `GÜVENLİK UYARISI: Bu mağazanın Wi-Fi ağına bağlanın! (IP: ${currentIp})`;

        alert(guvenlikMesaji);
      }
    } catch (error) {
      console.error('Login hatası:', error);
      alert('Bağlantı Hatası: Lütfen internetinizi kontrol edin.');
    }

    setLoginLoading(false);
  };

  const handleLogout = async () => {
    try {
      await fetch('/api/auth', { method: 'DELETE' });
    } catch (error) {
      console.error('Çıkış hatası:', error);
    }

    setIsLoggedIn(false);
    setEntryPass('');
    setLoginEmail('');
    setIsMasterAccess(false);
    setIsAdmin(false);
    setIsSuperAdminUser(false);
    setAccessRole('');
    setAppMode('ana_sayfa');
    setStep(1);
    setAuthView('login');
  };

  const handleForgotPassword = async () => {
    const email = forgotEmail.trim().toLowerCase();
    if (!email) {
      setForgotMessage('Lütfen e-posta adresinizi girin.');
      return;
    }

    setForgotLoading(true);
    setForgotMessage('');

    try {
      const res = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });

      const data = await res.json().catch(() => ({}));
      setForgotMessage(
        data.message ||
          'E-posta adresi sistemde kayıtlıysa şifre sıfırlama bağlantısı gönderildi.'
      );
    } catch (error) {
      console.error('Şifre sıfırlama maili hatası:', error);
      setForgotMessage('İstek alınamadı. Lütfen kısa süre sonra tekrar deneyin.');
    } finally {
      setForgotLoading(false);
    }
  };

  const handleResetPassword = async () => {
    setResetMessage('');
    setResetSuccess(false);

    if (!resetToken) {
      setResetMessage('Şifre sıfırlama bağlantısı geçersiz.');
      return;
    }

    if (newPassword.length < 8) {
      setResetMessage('Yeni şifre en az 8 karakter olmalıdır.');
      return;
    }

    if (!/[A-ZÇĞİÖŞÜ]/.test(newPassword)) {
      setResetMessage('Yeni şifre en az bir büyük harf içermelidir.');
      return;
    }

    if (!/[a-zçğıöşü]/.test(newPassword)) {
      setResetMessage('Yeni şifre en az bir küçük harf içermelidir.');
      return;
    }

    if (!/[0-9]/.test(newPassword)) {
      setResetMessage('Yeni şifre en az bir rakam içermelidir.');
      return;
    }

    if (newPassword !== newPasswordAgain) {
      setResetMessage('Yeni şifreler birbiriyle aynı değil.');
      return;
    }

    setResetLoading(true);

    try {
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: resetToken, password: newPassword }),
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok || !data.success) {
        setResetMessage(data.message || 'Şifre değiştirilemedi.');
        return;
      }

      setResetSuccess(true);
      setResetMessage(data.message || 'Şifreniz başarıyla değiştirildi.');
      setEntryPass('');

      if (typeof window !== 'undefined') {
        window.history.replaceState({}, '', window.location.pathname);
      }
    } catch (error) {
      console.error('Yeni şifre oluşturma hatası:', error);
      setResetMessage('Bağlantı hatası oluştu. Lütfen tekrar deneyin.');
    } finally {
      setResetLoading(false);
    }
  };

  const resetAll = () => {
    setStep(1);
    setSelectedBrand('');
    setSelectedModelName('');
    setSelectedCapacity(null);
    setSelectedColor('Diğer');
    setSearchQuery(''); 
    setCustomer({ name: '', phone: '', imei: '' });
    setStatus({ power: null, screen: null, cosmetic: null, faceId: null, battery: null, sim: null, warranty: null, speaker: null, camera: null });
    setIsCustomOfferActive(false);
    setCustomOffer('');
    setIsCustomTradeOfferActive(false);
    setCustomTradeOffer('');
    setPurchaseType(null);
    if(typeof window !== 'undefined') window.scrollTo(0,0);
  };

  const resetSelection = () => {
    setSelectedCapacity(null);
    setSelectedColor('Diğer');
    setSearchQuery(''); 
    setStatus({ power: null, screen: null, cosmetic: null, faceId: null, battery: null, sim: null, warranty: null, speaker: null, camera: null });
    setIsCustomOfferActive(false);
    setCustomOffer('');
    setIsCustomTradeOfferActive(false);
    setCustomTradeOffer('');
    setPurchaseType(null);
    if(typeof window !== 'undefined') window.scrollTo(0,0);
  };

  const applySheetRowsToPanel = (directRows: SheetRow[]) => {
    try {
      const allData = buildPanelData(directRows);

      let newNotifications: {id: number, text: string, type: 'new' | 'price'}[] = [];
      const isInitialLoad = prevDbRef.current.length === 0;

      if (!isInitialLoad && !loading) { 
          if (allData.Devices) {
              const currentDeviceNames = prevDbRef.current.map(d => d.name);
              const newDevices = allData.Devices.filter((d: any) => d[1] && !currentDeviceNames.includes(d[1]));
              
              const uniqueNewDevices = Array.from(new Set(newDevices.map((d: any) => d[1])));
              uniqueNewDevices.forEach(deviceName => {
                  toastIdCounter.current += 1;
                  newNotifications.push({ id: toastIdCounter.current, text: `🎉 STOĞA YENİ CİHAZ GELDİ: ${deviceName}`, type: 'new' });
              });
          }

          if (allData.CepTablet && prevCepTabletRef.current.length > 0) {
              const prevTabletMap = new Map();
              prevCepTabletRef.current.forEach(row => {
                  if (row[0]) prevTabletMap.set(row[0], { k: row[1], s: row[2] }); 
                  if (row[5]) prevTabletMap.set(row[5], { k: row[6], s: row[7] }); 
              });

              const changedPrices: string[] = [];
              allData.CepTablet.forEach((row: any) => {
                  if (row[0]) {
                      const prev = prevTabletMap.get(row[0]);
                      if (prev && (prev.k !== row[1] || prev.s !== row[2])) {
                          if(!changedPrices.includes(row[0])) changedPrices.push(row[0]);
                      }
                  }
                  if (row[5]) {
                      const prev = prevTabletMap.get(row[5]);
                      if (prev && (prev.k !== row[6] || prev.s !== row[7])) {
                          if(!changedPrices.includes(row[5])) changedPrices.push(row[5]);
                      }
                  }
              });

              if (changedPrices.length > 0) {
                  toastIdCounter.current += 1;
                  if (changedPrices.length > 3) {
                      newNotifications.push({ id: toastIdCounter.current, text: `🔄 SİSTEMDE FİYATLAR GÜNCELLENDİ (${changedPrices.length} cihaz)`, type: 'price' });
                  } else {
                      newNotifications.push({ id: toastIdCounter.current, text: `💰 FİYAT GÜNCELLENDİ: ${changedPrices.join(', ')}`, type: 'price' });
                  }
              }
          }
      }

      if (newNotifications.length > 0) {
          setToastMessages(prev => [...prev, ...newNotifications]);
          newNotifications.forEach(notification => {
              setTimeout(() => {
                  setToastMessages(prev => prev.filter(m => m.id !== notification.id));
              }, 8000);
          });
      }

      if (allData.Devices) {
          prevDbRef.current = allData.Devices.map((row: any) => ({
              brand: row[0] || '', name: row[1] || '', cap: row[2] || '',
              base: parseInt(row[3]) || 0, img: row[4]?.trim() || '', minPrice: parseInt(row[5]) || 0
          }));
      }
      if (allData.CepTablet) {
          prevCepTabletRef.current = allData.CepTablet;
      }

      if (allData.Devices) {
        setDb(allData.Devices.map((row: any) => ({
          brand: row[0] || '', name: row[1] || '', cap: row[2] || '',
          base: parseInt(row[3]) || 0, img: row[4]?.trim() || '', minPrice: parseInt(row[5]) || 0
        })));
      }

      if (allData.Ayarlar) {
        const m: any = {};
        allData.Ayarlar.forEach((row: any) => { 
          m[row[0]] = isNaN(Number(row[1])) ? row[1] : parseFloat(row[1]); 
        });
        if (m.Ekran_Kirik_Android === undefined && m.Ekran_Kirik !== undefined) m.Ekran_Kirik_Android = m.Ekran_Kirik;
        if (m.Kasa_Kotu_Android === undefined && m.Kasa_Kotu !== undefined) m.Kasa_Kotu_Android = m.Kasa_Kotu;
        setConfig(m);
      }

      if (allData.Alimlar) {
        setAlimlar(allData.Alimlar.map((val: any, index: number) => ({ data: val, sheetIndex: index + 2 })));
      }

      if (allData.Markalar) {
        setBrandDb(allData.Markalar.map((row: any) => ({ name: row[0], logo: row[1] })));
      }

      if (allData.CepTablet) setCepTabletData(allData.CepTablet);
      if (allData.YNA) setYnaData(allData.YNA);
      if (allData.DisKanal) setDisKanalData(allData.DisKanal);
      if (allData.IkinciEl) setIkinciElData(allData.IkinciEl);
      if (allData.THH) setThhData(allData.THH);
      if (allData.CihazTalep) setCihazTalepData(allData.CihazTalep);
      
      if (allData.MagazaGidisat) setMagazaGidisatData(allData.MagazaGidisat);
      if (allData.PersonelGidisat) setPersonelData(allData.PersonelGidisat);
      if (allData.Hedefler) setHedeflerData(allData.Hedefler);
      if (allData.Servis) {
        const loadedServis: any = {};
        allData.Servis.forEach((row: any) => {
          loadedServis[row[0]] = {
            ekranOrj: row[1] || '',
            ekranOled: row[2] || '',
            ekranCipli: row[3] || '',
            batarya: row[4] || '',
            arkaCam: row[5] || '',
            kasa: row[6] || ''
          };
        });
        setServisFiyatlari(loadedServis);
      }

      setLoading(false);
    } catch (e) {
      console.error("Panel state güncelleme hatası:", e);
      setLoading(false);
    }
  };

  const sheetFetchedAtRef = useRef<Record<string, number>>({});
  const cacheBootstrappedRef = useRef(false);

  const getSheetsForCurrentScreen = () => {
    // Yönetici paneli mevcut istatistik/config yapısını kullanıyor.
    if (step === 99) {
      return ['Ayarlar', 'Alimlar'];
    }
    return MODE_SHEETS[appMode] || [];
  };

  const loadSheetsForCurrentScreen = async (force = false) => {
    try {
      // İlk çalışmada V6 local cache'i anında ekrana uygula.
      if (!cacheBootstrappedRef.current && typeof window !== 'undefined') {
        cacheBootstrappedRef.current = true;
        try {
          const cachedRows = JSON.parse(localStorage.getItem(SHEET_CACHE_KEY) || '[]') as SheetRow[];
          const meta = JSON.parse(localStorage.getItem(SHEET_CACHE_META_KEY) || '{}');
          sheetFetchedAtRef.current = meta?.sheetFetchedAt || {};

          if (cachedRows.length) {
            sheetRowsRef.current = cachedRows;
            applySheetRowsToPanel(cachedRows);
          }
        } catch (e) {
          console.warn('V6 cache okunamadı:', e);
        }
      }

      const neededSheets = getSheetsForCurrentScreen();
      if (!neededSheets.length) {
        setLoading(false);
        return;
      }

      const now = Date.now();
      const realtimeSet = new Set<string>(REALTIME_SHEETS as readonly string[]);

      // Anlık ekranlar ekrana girildiğinde güncel sheet bir kez çekilir ve
      // ekran açıkken Realtime ile devam eder. Normal ekranlar 20 dk cache kullanır.
      const sheetsToFetch = neededSheets.filter((sheetName) => {
        if (force) return true;
        if (realtimeSet.has(sheetName)) return true;
        const lastFetched = Number(sheetFetchedAtRef.current[sheetName] || 0);
        return !lastFetched || now - lastFetched >= NORMAL_SCREEN_CACHE_MS;
      });

      if (!sheetsToFetch.length) {
        setLoading(false);
        return;
      }

      const freshRows = await fetchSheetsDirect(sheetsToFetch);
      const nextRows = replaceSheetsInRows(
        sheetRowsRef.current,
        freshRows,
        sheetsToFetch
      );

      sheetsToFetch.forEach((sheetName) => {
        sheetFetchedAtRef.current[sheetName] = now;
      });

      sheetRowsRef.current = nextRows;
      applySheetRowsToPanel(nextRows);
      saveSheetCache(nextRows, sheetFetchedAtRef.current);
    } catch (e) {
      console.error('PostgreSQL ekran veri yükleme hatası:', e);
      setLoading(false);
    }
  };

 const refreshDataCache = async () => {
  try {
    // Apps Script → Sheets → PostgreSQL senkronunun tamamlanması için kısa bekleme
    await new Promise((resolve) => setTimeout(resolve, 800));

    // Açık ekranın verisini PostgreSQL'den ZORLA yeniden çek
    await loadSheetsForCurrentScreen(true);
  } catch (e) {
    console.error('Yazma sonrası PostgreSQL yenileme hatası:', e);
  }
};

  // Ekran değiştiğinde yalnızca o ekranın ihtiyaç duyduğu sheet(ler)i kontrol et.
  useEffect(() => {
    loadSheetsForCurrentScreen();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appMode, step]);

  // V7: Supabase Realtime yerine kendi sunucumuzdan hafif polling.
  // Yalnızca kullanıcı anlık ekranlardan birindeyken çalışır.
  // Şimdilik 3 saniye; daha sonra WebSocket/SSE'ye çevrilebilir.
  useEffect(() => {
    if (step === 99) return;

    const activeRealtimeSheets = (MODE_SHEETS[appMode] || []).filter((sheetName) =>
      (REALTIME_SHEETS as readonly string[]).includes(sheetName)
    );

    if (!activeRealtimeSheets.length) return;

    let cancelled = false;
    let busy = false;

    const poll = async () => {
      if (cancelled || busy || document.visibilityState === 'hidden') return;
      busy = true;

      try {
        const freshRows = await fetchSheetsDirect(activeRealtimeSheets);
        if (cancelled) return;

        const nextRows = replaceSheetsInRows(
          sheetRowsRef.current,
          freshRows,
          activeRealtimeSheets
        );

        const now = Date.now();
        activeRealtimeSheets.forEach((sheetName) => {
          sheetFetchedAtRef.current[sheetName] = now;
        });

        sheetRowsRef.current = nextRows;
        saveSheetCache(nextRows, sheetFetchedAtRef.current);
        applySheetRowsToPanel(nextRows);
      } catch (e) {
        console.error('PostgreSQL anlık veri yenileme hatası:', e);
      } finally {
        busy = false;
      }
    };

    const timer = window.setInterval(poll, 3000);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appMode, step]);

  useEffect(() => {
    if (selectedCapacity && config.Guc_Yok !== undefined) {
      let price = selectedCapacity.base;
      if (status.power === 'Hayır') price *= (1 - ((config.Guc_Yok || 0) / 100));

      let ekranKirikYuzdesi = config.Ekran_Kirik || 0;
      if (selectedBrand?.toLowerCase() !== 'apple') {
          ekranKirikYuzdesi = config.Ekran_Kirik_Android !== undefined ? config.Ekran_Kirik_Android : (config.Ekran_Kirik || 0);
      }
      
      if (status.screen === 'Kırık') {
          price *= (1 - (ekranKirikYuzdesi / 100));
      } 
      else if (status.screen === 'Bilinmeyen Parça') {
          let bilinmeyenParcaYuzdesi = config.Bilinmeyen_Parca || 0;
          price *= (1 - (bilinmeyenParcaYuzdesi / 100));
      }

      if (status.screen === 'Çizikler var') price *= (1 - ((config.Ekran_Cizik || 0) / 100));
      if (status.cosmetic === 'Çok İyi') price *= (1 - ((config.Kasa_Cok_Iyi ?? config.Kasa_CokIyi ?? config.Kasa_Iyi ?? 0) / 100)); // Sheet'te Kasa_Cok_Iyi satırı yoksa İyi oranı uygulanır (fazla ödememek için)
      if (status.cosmetic === 'İyi') price *= (1 - ((config.Kasa_Iyi || 0) / 100));

      let kasaKotuYuzdesi = config.Kasa_Kotu || 0;
      if (selectedBrand?.toLowerCase() !== 'apple') {
          kasaKotuYuzdesi = config.Kasa_Kotu_Android !== undefined ? config.Kasa_Kotu_Android : (config.Kasa_Kotu || 0);
      }
      if (status.cosmetic === 'Kötü') price *= (1 - (kasaKotuYuzdesi / 100));

      if (status.faceId === 'Hayır') price *= (1 - ((config.FaceID_Bozuk || 0) / 100));
      if (status.battery === '0-85') price *= (1 - ((config.Pil_Dusuk || 0) / 100));
      if (status.battery === 'Bilinmeyen Parça') price *= (1 - ((config.Bilinmeyen_Batarya || 15) / 100));
      if (status.sim === 'Fiziksel + eSIM (YD)') price *= (1 - ((config.Yurt_Disi || 0) / 100));
      if (status.warranty === 'Yenilenmiş Cihaz') price *= (1 - ((config.Yenilenmis || 0) / 100));
      if (status.warranty === 'Garanti Yok') price *= (1 - ((config.Garanti_Yok || 0) / 100));

      if (status.speaker === 'Cızırtı var') price -= 500;
      if (status.speaker === 'Arızalı') price -= 1000;

      // Kamera: oranlar Sheet'ten (Kamera_Leke, Kamera_Calismiyor, Kamera_Bilinmeyen_Parca); satır yoksa benzer oran: leke -> Ekran_Cizik, çalışmıyor -> Ekran_Kirik, bilinmeyen -> Bilinmeyen_Parca
      if (status.camera === 'Kamerada leke') price *= (1 - ((config.Kamera_Leke ?? config.Ekran_Cizik ?? 0) / 100));
      if (status.camera === 'Çalışmıyor') price *= (1 - ((config.Kamera_Calismiyor ?? config.Ekran_Kirik ?? 0) / 100));
      if (status.camera === 'Bilinmeyen parça') price *= (1 - ((config.Kamera_Bilinmeyen_Parca ?? config.Bilinmeyen_Parca ?? 0) / 100));

      let colorBonus = 1;
      
      const isPerfectCondition = 
        status.cosmetic === 'Mükemmel' && 
        status.screen === 'Sağlam' && 
        (status.battery === '95-100' || status.battery === '85-95');

      if (selectedModelName === "iPhone 13" && selectedColor === 'Beyaz' && isPerfectCondition) {
        colorBonus = 1.05; 
      }

      let finalCash = Math.max(Math.round(price * colorBonus), selectedCapacity.minPrice || 0);

      if (selectedBranch === 'VODAFONE KANALI' || selectedBranch === PARTNER_BRANCH_KEY) {
          finalCash = Math.round(finalCash * 0.92);
      }

      let baremKesintisiYuzdesi = 0;

      if (finalCash > 50000) {
          baremKesintisiYuzdesi = config.Barem_50k_Uzeri !== undefined ? Number(config.Barem_50k_Uzeri) : 3;
      } else if (finalCash >= 25000 && finalCash <= 50000) {
          baremKesintisiYuzdesi = config.Barem_25k_50k !== undefined ? Number(config.Barem_25k_50k) : 7.5;
      } else if (finalCash >= 1000 && finalCash < 25000) {
          baremKesintisiYuzdesi = config.Barem_1k_25k !== undefined ? Number(config.Barem_1k_25k) : 12.5;
      }

      if (baremKesintisiYuzdesi > 0) {
          const kesilecekTutar = finalCash * (baremKesintisiYuzdesi / 100);
          finalCash = Math.round(finalCash - kesilecekTutar);
      }

      let takasDestekYuzdesi = 0;
      
      if (finalCash > 50000) {
          takasDestekYuzdesi = config.Takas_Barem_50k_Uzeri !== undefined ? Number(config.Takas_Barem_50k_Uzeri) : 3;
      } else if (finalCash >= 25000 && finalCash <= 50000) {
          takasDestekYuzdesi = config.Takas_Barem_25k_50k !== undefined ? Number(config.Takas_Barem_25k_50k) : 7.5;
      } else if (finalCash >= 1000 && finalCash < 25000) {
          takasDestekYuzdesi = config.Takas_Barem_1k_25k !== undefined ? Number(config.Takas_Barem_1k_25k) : 12.5;
      }

      let finalTrade = Math.round(finalCash * (1 + (takasDestekYuzdesi / 100)));

      const priceCap = getPurchasePriceCap(selectedModelName, selectedCapacity?.cap);
      if (priceCap !== null) {
        finalCash = Math.min(finalCash, priceCap);
        finalTrade = Math.min(finalTrade, priceCap);
      }

      setPrices({ cash: finalTrade > 0 ? finalCash : 0, trade: finalTrade > 0 ? finalTrade : 0 });
      
      if (customOffer && parseInt(customOffer) > finalCash) {
          setCustomOffer(finalCash.toString());
      }
      
      if (customTradeOffer && parseInt(customTradeOffer) > finalTrade) {
          setCustomTradeOffer(finalTrade.toString());
      }
    }
  }, [status, selectedCapacity, config, selectedColor, selectedModelName, selectedBranch, selectedBrand]); 

  const finalCashPrice = isCustomOfferActive && customOffer ? Math.min(parseInt(customOffer) || 0, prices.cash) : prices.cash;

  let disTakasYuzdesi = 0;
  if (finalCashPrice > 50000) {
      disTakasYuzdesi = config.Takas_Barem_50k_Uzeri !== undefined ? Number(config.Takas_Barem_50k_Uzeri) : 3;
  } else if (finalCashPrice >= 25000 && finalCashPrice <= 50000) {
      disTakasYuzdesi = config.Takas_Barem_25k_50k !== undefined ? Number(config.Takas_Barem_25k_50k) : 7.5;
  } else if (finalCashPrice >= 1000 && finalCashPrice < 25000) {
      disTakasYuzdesi = config.Takas_Barem_1k_25k !== undefined ? Number(config.Takas_Barem_1k_25k) : 12.5;
  }

  let calculatedTradePrice = Math.round(finalCashPrice * (1 + (disTakasYuzdesi / 100)));
  const tradePriceCap = getPurchasePriceCap(selectedModelName, selectedCapacity?.cap);
  if (tradePriceCap !== null) {
    calculatedTradePrice = Math.min(calculatedTradePrice, tradePriceCap);
  }
  const finalTradePrice = isCustomTradeOfferActive && customTradeOffer ? Math.min(parseInt(customTradeOffer) || 0, calculatedTradePrice) : calculatedTradePrice;

  const handleFinalProcess = async (actionType: 'print' | 'whatsapp' | 'NAKİT ALINDI' | 'TAKAS ALINDI' | 'ALINMADI') => {
    const now = new Date();
    const dateFormatter = new Intl.DateTimeFormat('tr-TR', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' });
    const timeFormatter = new Intl.DateTimeFormat('tr-TR', { timeZone: 'Europe/Istanbul', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
    const dateStr = dateFormatter.format(now);
    const timeStr = timeFormatter.format(now).replace(',', '');
    const dateTime = `${dateStr} ${timeStr}`;
    
    let actionLabel = actionType;
    if (actionType === 'print' || actionType === 'whatsapp') {
        actionLabel = purchaseType === 'NAKİT' ? 'NAKİT ALINDI' : 'TAKAS ALINDI';
    }

    const statusLabel = ` [${actionLabel}]`;
    const colorLabel = selectedModelName === "iPhone 13" ? ` - Renk: ${selectedColor}` : "";

    const ekspertizStr = [
      status.power ? `Güç:${status.power}` : '',
      status.screen ? `Ekran:${status.screen}` : '',
      status.cosmetic ? `Kasa:${status.cosmetic}` : '',
      status.battery ? `Pil:${status.battery}` : '',
      status.faceId ? `FaceID:${status.faceId}` : '',
      status.speaker ? `Ahize:${status.speaker}` : '',
      status.camera ? `Kamera:${status.camera}` : '',
      status.sim ? `Kayıt:${status.sim}` : '',
      status.warranty ? `Garanti:${status.warranty}` : ''
    ].filter(Boolean).join(' | ');

    const devicePayload = `${selectedModelName} (${selectedCapacity?.cap})${colorLabel}${statusLabel} #EKSPERTİZ# ${ekspertizStr}`;

    if (actionType === 'NAKİT ALINDI' || actionType === 'TAKAS ALINDI' || actionType === 'ALINMADI') {
        try {
          await fetch('/api/panel-action', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              type: "SAVE_ALIM",
              branch: selectedBranch,
              customer: customer.name,
              device: devicePayload,
              imei: customer.imei,
              cash: finalCashPrice,
              trade: finalTradePrice,
              date: dateTime
            })
          });

          alert("Yönetici paneline gönderildi");
          setTimeout(() => { refreshDataCache(); }, 2500);

        } catch (e) { console.error(e); }
    }

    if (actionType === 'print') {
      window.print();
    } else if (actionType === 'whatsapp') {
      const branch = branches.find(b => b.name === selectedBranch) || branches[0];
      const priceText = purchaseType === 'NAKİT' 
          ? `💰 *NAKİT ALIM:* ${finalCashPrice.toLocaleString()} TL` 
          : `🔄 *TAKAS ALIM:* ${finalTradePrice.toLocaleString()} TL`;
          
      const message = `📱 *${isZumay ? 'CNETMOBIL PARTNER' : 'CMR'} CİHAZ ALIM FORMU*%0A👤 *Müşteri:* ${customer.name}%0A🆔 *IMEI:* ${customer.imei}%0A📦 *Cihaz:* ${selectedModelName} (${selectedCapacity?.cap})${colorLabel}%0A${priceText}`;
      
      window.open(`https://wa.me/${branch?.phone}?text=${message}`, '_blank');
    }
  };

  const handleClearThhForm = () => setThhForm(initialThhForm);

  const handleSaveThh = async () => {
    if (!thhForm.adSoyad || !thhForm.basvuruTarihi) return alert("Tüketici Ad-Soyad ve Başvuru Tarihi zorunludur!");
    setThhSaving(true);
    try {
      await fetch('/api/panel-action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: "SAVE_THH", data: thhForm })
      });
      alert("THH Kaydı Başarıyla Eklendi!");
      handleClearThhForm();
      setTimeout(refreshDataCache, 1500);
    } catch (e) { alert("Kaydedilirken hata oluştu."); }
    setThhSaving(false);
  };

  const handleUpdateThh = async () => {
    if (!thhForm.rowIndex) return;
    setThhSaving(true);
    try {
      await fetch('/api/panel-action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: "UPDATE_THH", row: thhForm.rowIndex, data: thhForm })
      });
      alert("Kayıt Başarıyla Güncellendi!");
      handleClearThhForm();
      setTimeout(refreshDataCache, 1500);
    } catch (e) { alert("Güncellenirken hata oluştu."); }
    setThhSaving(false);
  };

  const handleDeleteThh = async () => {
    if (!thhForm.rowIndex) return;
    if (!confirm("Bu kaydı silmek istediğinize emin misiniz? Bu işlem geri alınamaz!")) return;
    setThhSaving(true);
    try {
      await fetch('/api/panel-action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: "DELETE_THH", row: thhForm.rowIndex })
      });
      alert("Kayıt Başarıyla Silindi!");
      handleClearThhForm();
      setTimeout(refreshDataCache, 1500);
    } catch (e) { alert("Silinirken hata oluştu."); }
    setThhSaving(false);
  };

  const deleteAlim = async (sheetIdx: number) => {
    if(!confirm("Bu işlemi silmek istiyor musunuz?")) return;
    setAlimlar(prev => prev.filter(item => item.sheetIndex !== sheetIdx));
    try {
      await fetch('/api/panel-action', { 
        method: 'POST', 
        headers: { 'Content-Type': 'application/json' }, 
        body: JSON.stringify({ type: "DELETE_ALIM", index: sheetIdx }) 
      });
      setTimeout(refreshDataCache, 2000);
    } catch (e) { console.error(e); }
  };

  const deleteAllAlimlar = async () => {
    if(!confirm("DİKKAT! Tüm alım geçmişi silinecek. Onaylıyor musunuz?")) return;
    try {
      await fetch('/api/panel-action', { 
        method: 'POST', 
        headers: { 'Content-Type': 'application/json' }, 
        body: JSON.stringify({ type: "DELETE_ALL_ALIM" }) 
      });
      alert("Tüm geçmiş temizlendi.");
      refreshDataCache();
    } catch (e) { console.error(e); }
  };

  const updateConfig = async (key: string, val: string) => {
    try {
      await fetch('/api/panel-action', { 
        method: 'POST', 
        headers: { 'Content-Type': 'application/json' }, 
        body: JSON.stringify({ type: "UPDATE_CONFIG", key, val }) 
      });
      alert(`${key === 'Duyuru_Metni' ? 'Duyuru' : key === 'Kampanya_Metni' ? 'Kampanya' : key} başarıyla güncellendi!`);
      
      setConfig((prev: any) => {
          const newVal = isNaN(Number(val)) ? val : parseFloat(val);
          return {...prev, [key]: newVal};
      });
    } catch (e) { console.error(e); }
  };

  const adminAddDevice = async () => {
    if(!newDevice.name || !newDevice.base) return alert("Eksik bilgi!");
    try {
      await fetch('/api/panel-action', { 
        method: 'POST', 
        headers: { 'Content-Type': 'application/json' }, 
        body: JSON.stringify({ type: "ADD_DEVICE", ...newDevice }) 
      });
      alert("Cihaz başarıyla eklendi!");
      setNewDevice({ brand: 'Apple', name: '', cap: '', base: '', img: '', minPrice: '0' });
      setTimeout(refreshDataCache, 1500);
    } catch (e) { console.error(e); }
  };

  const handleSendInstallmentToWhatsApp = (month: number, totalAmount: number) => {
    if (!customer.name || !customer.phone) {
      alert("Lütfen önce yukarıdaki Müşteri Adı Soyadı ve Telefon Numarası alanlarını doldurunuz.");
      return;
    }
    const formatliTutar = totalAmount.toLocaleString('tr-TR', { maximumFractionDigits: 0 });
    const message = `Müşteri: ${customer.name}\nTel: ${customer.phone}\nTaksit: ${month} Taksit ${formatliTutar} TL`;
    window.open(`https://wa.me/?text=${encodeURIComponent(message)}`, '_blank');
  };

  const handleServisWhatsApp = () => {
    const sFiyat = servisFiyatlari[selectedModelName];
    if (!sFiyat) return alert("Bu cihaz için fiyat girilmemiş.");
    const branch = branches.find(b => b.name === selectedBranch) || branches[0];
    
    const orjinalEkran = sFiyat.ekranOrj || sFiyat.ekran || '-';
    
    let ekranText = `📱 Ekran (Orijinal): ${orjinalEkran !== '-' ? orjinalEkran + ' TL' : '-'}%0A📱 Ekran (OLED): ${sFiyat.ekranOled ? sFiyat.ekranOled + ' TL' : '-'}`;
    
    if (selectedBrand?.toLowerCase() === 'apple') {
        ekranText += `%0A📱 Ekran (Çipli): ${sFiyat.ekranCipli ? sFiyat.ekranCipli + ' TL' : '-'}`;
    }

    const message = `🔧 *CMR TEKNİK SERVİS TEKLİFİ*%0A📱 *Cihaz:* ${selectedModelName}%0A%0A*Onarım Fiyatları:*%0A${ekranText}%0A🔋 Batarya Değişimi: ${sFiyat.batarya || '-'} TL%0A💠 Arka Cam Değişimi: ${sFiyat.arkaCam || '-'} TL%0A🛠 Kasa Değişimi: ${sFiyat.kasa || '-'} TL%0A%0A🕒 _Fiyatlarımız anlık olup değişkenlik gösterebilir._`;
    window.open(`https://wa.me/${branch?.phone}?text=${message}`, '_blank');
  };

  // Menü elemanları farklı yapılara sahip:
  // normal item / subItems / branchItems / integrationItems.
  // Burada sadece UI config tutulduğu için heterojen yapıyı bilinçli olarak any[] bırakıyoruz.
  const menuGroups: any[] = [
    {
      title: "ANA MODÜLLER",
      items: [
        { id: 'ana_sayfa', label: 'Ana Sayfa', visible: true },
        {
          id: 'integrations',
          label: 'ENTEGRASYONLAR',
          visible: isSuperAdminUser,
          integrationItems: [
            {
              id: 'merkez',
              label: 'Merkez',
              detail: 'IMEI, merkezi stok ve kanal dağıtımı',
              badge: 'ANA STOK',
              enabled: true
            },
            {
              id: 'online',
              label: 'N11',
              detail: 'Ürün, stok ve sipariş yönetimi',
              badge: 'AKTİF',
              enabled: true
            },
            {
              id: 'ikas',
              label: 'İkas',
              detail: 'Ürün, stok, fiyat ve sipariş yönetimi',
              badge: 'AKTİF',
              enabled: true
            },
            {
              id: 'idefix',
              label: 'İdefix',
              detail: 'Ürün, stok ve sipariş yönetimi',
              badge: 'AKTİF',
              enabled: true
            },
            {
              id: 'hepsiburada',
              label: 'Hepsiburada',
              detail: 'Ürün, stok ve açık siparişler (salt okunur)',
              badge: 'AKTİF',
              enabled: true
            },
            {
              id: 'garantili',
              label: 'Garantili',
              detail: 'IMEI bazlı cihaz, ilan ve siparişler (salt okunur)',
              badge: 'YENİ',
              enabled: true
            }
          ]
        },
        { id: 'alim', label: 'Cihaz Alım', visible: true },
        { id: 'odeme_talepleri', label: 'Ödeme Talepleri', visible: isZumay },
        { id: 'paratika', label: 'Paratika', visible: !isZumay },
        { id: 'ihale', label: 'Mağazalar Arası İhale', visible: !isZumay && (isAdmin || isMasterAccess || selectedBranch.startsWith('CMR') || selectedBranch === 'VODAFONE KANALI') },
        { id: 'servis', label: 'Teknik Servis', visible: selectedBranch !== 'VODAFONE KANALI' && !isZumay },
        { id: 'thh', label: 'THH Takip', visible: isMasterAccess },
        { id: 'wingsm_deger_puan', label: 'WingSM Değer Puan', visible: selectedBranch.startsWith('CMR') && isAdmin } // Personelde menüde yer kaplamasın (Ana Sayfa > Aylık Performans > Şirket Değer Puan > Tümünü Gör ile açar); yönetici menüden de girer
      ]
    },
    {
      title: "FİYAT LİSTELERİ",
      items: [
        {
          id: 'fiyat_listeleri',
          label: 'Fiyat Listeleri',
          dropdownTitle: 'Fiyat Listeleri',
          visible: true,
          subItems: [
            ...(!isZumay ? [
              { id: 'cep_tablet', label: 'Cep + Tablet' },
              { id: 'yna_list', label: 'YNA List' },
            ] : []),
            { id: 'dis_kanal', label: 'Dış Kanal' },
          ],
        },
        { 
          id: 'kampanya_sifir', 
          label: (
            <div className="flex flex-col items-center justify-center -space-y-0.5">
              <span className="font-black tracking-widest">KAMPANYALI</span>
              <span className="text-[11px] font-bold opacity-75">SIFIR LİSTE</span>
            </div>
          ), 
          visible: selectedBranch !== 'VODAFONE KANALI' && !isZumay 
        },
        {
          id: 'ikinci_el',
          label: '2. El Listesi',
          dropdownTitle: '2. El Fiyat Listesi',
          visible: selectedBranch !== 'VODAFONE KANALI' && !isZumay,
          subItems: [
            { id: 'ikinci_el_apple', label: 'Apple Liste' },
            { id: 'ikinci_el_android', label: 'Android Liste' }
          ]
        },
        {
          id: 'cihaz_talep',
          label: 'Cihaz Talep',
          visible: !isZumay,
          branchItems: selectedBranch === 'VODAFONE KANALI'
            ? [{ code: 'CNET', label: 'CNET', detail: 'Mükemmel cihazlar · Vodafone fiyatı' }]
            : [
            ...(isAdmin || isMasterAccess
              ? [{ code: 'MERKEZ', label: 'MERKEZ', detail: 'WingSM 001' }]
              : []),
            { code: 'CNET', label: 'CNET', detail: 'Merkez Depo' },
            { code: 'CMR', label: 'CMR', detail: 'CMR Mağaza' },
            { code: 'CADDE', label: 'CADDE', detail: 'Cadde Mağaza' },
            { code: 'KAPAKLI', label: 'KAPAKLI', detail: 'Kapaklı Mağaza' },
            { code: 'SARAY', label: 'SARAY', detail: 'Saray Mağaza' }
          ]
        },
        { id: 'stok_rapor', label: 'Raporlama', visible: isAdmin && !isZumay }, // Yalnız yönetici: komple stok raporu (grade / yenileme uygunluğu / online durum)
        { id: 'n11_yeni', label: 'N11 (Yeni)', visible: isAdmin && !isZumay }, // Yalnız yönetici: yeniden yazılan N11 modülü (1. parça: salt okunur ürün + IMEI listesi)
        { id: 'imei_list', label: 'Depo', visible: selectedBranch === 'VODAFONE KANALI' && !isZumay }
      ]
    }
  ];

  const visibleMenuGroups: any[] = isAuctionOnlyUser
    ? [
        {
          title: 'İHALE',
          items: [
            {
              id: 'ihale',
              label: 'Mağazalar Arası İhale',
              visible: true,
            },
          ],
        },
      ]
    : menuGroups;

  const topActiveRequestCount = cihazTalepData
    .slice(1)
    .filter((row: any[]) => {
      const branch = String(row?.[9] || '').trim();
      const statusText = String(row?.[11] || '')
        .trim()
        .toLocaleUpperCase('tr-TR');

      return (
        branch !== '' &&
        statusText !== 'GÖNDERİLDİ' &&
        statusText !== 'GONDERILDI' &&
        statusText !== 'RED EDİLDİ' &&
        statusText !== 'REDDEDİLDİ'
      );
    }).length;

  const branchInitials = isZumay
    ? 'CP'
    : String(selectedBranch || 'CMR')
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((part) => part.charAt(0))
        .join('')
        .toLocaleUpperCase('tr-TR')
        .slice(0, 2);

  const navIcon = (id: string) => {
    const common = "h-4 w-4";

    switch (id) {
      case 'ana_sayfa':
        return (
          <svg className={common} fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 11l9-8 9 8v9a1 1 0 01-1 1h-5v-6H9v6H4a1 1 0 01-1-1v-9z" />
          </svg>
        );
      case 'integrations':
        return (
          <svg className={common} fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V5a2 2 0 114 0v2m0 10v2a2 2 0 11-4 0v-2m8-5h2a2 2 0 110 4h-2M6 16H4a2 2 0 110-4h2m2-2h8v8H8z" />
          </svg>
        );
      case 'online':
        return (
          <svg className={common} fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16v12H4zM8 10h8M8 14h5M7 3v3M17 3v3" />
          </svg>
        );
      case 'alim':
        return (
          <svg className={common} fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 7h16v12H4zM8 3h8v4H8zM8 11h8" />
          </svg>
        );
      case 'servis':
        return (
          <svg className={common} fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14.7 6.3a4 4 0 01-5 5L4 17l3 3 5.7-5.7a4 4 0 005-5l-3 3-3-3 3-3z" />
          </svg>
        );
      case 'paratika':
        return (
          <svg className={common} fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <rect x="3" y="5" width="18" height="14" rx="2" strokeWidth="2" />
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 10h18M7 15h4" />
          </svg>
        );
      case 'ihale':
        return (
          <svg className={common} fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14.5 4.5l5 5m-9-1l5 5m-8.5 2L4 18.5 5.5 20 8.5 17M9 10l5.5-5.5 5 5L14 15l-5-5zm-5 10h10" />
          </svg>
        );
      case 'thh':
        return (
          <svg className={common} fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 4h12v16H6zM9 8h6M9 12h6M9 16h4" />
          </svg>
        );
      case 'cep_tablet':
        return (
          <svg className={common} fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <rect x="7" y="2" width="10" height="20" rx="2" strokeWidth="2" />
            <path strokeLinecap="round" strokeWidth="2" d="M11 18h2" />
          </svg>
        );
      case 'yna_list':
        return (
          <svg className={common} fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 4h14v16H5zM8 8h8M8 12h8M8 16h5" />
          </svg>
        );
      case 'dis_kanal':
        return (
          <svg className={common} fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 7h18l-2 12H5L3 7zM8 7V5a4 4 0 018 0v2" />
          </svg>
        );
      case 'fiyat_listeleri':
        return (
          <svg className={common} fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 3h8.586a2 2 0 011.414.586l7 7a2 2 0 010 2.828l-7.172 7.172a2 2 0 01-2.828 0l-7-7A2 2 0 013 11.586V3z" />
            <circle cx="7.5" cy="7.5" r="1.5" strokeWidth="2" />
          </svg>
        );
      case 'kampanya_sifir':
        return (
          <svg className={common} fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 3l2.4 4.9 5.4.8-3.9 3.8.9 5.4L12 15.4 7.2 18l.9-5.4-3.9-3.8 5.4-.8L12 3z" />
          </svg>
        );
      case 'ikinci_el':
        return (
          <svg className={common} fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 12a8 8 0 0114-5M20 12a8 8 0 01-14 5M18 3v4h-4M6 21v-4h4" />
          </svg>
        );
      case 'cihaz_talep':
        return (
          <svg className={common} fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4" />
          </svg>
        );
      case 'n11_yeni':
        return (
          <svg className={common} fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h10" />
          </svg>
        );
      case 'stok_rapor':
        return (
          <svg className={common} fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 20V10m6 10V4m6 16v-7m4 7H2" />
          </svg>
        );
      case 'imei_list':
        return (
          <svg className={common} fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 4h14v16H5zM8 8h8M8 12h8M8 16h8" />
          </svg>
        );
      case 'wingsm_deger_puan':
        return (
          <svg className={common} fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <circle cx="12" cy="12" r="8" strokeWidth="2" />
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 7v5l3.5 2" />
          </svg>
        );
      default:
        return (
          <svg className={common} fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <circle cx="12" cy="12" r="7" strokeWidth="2" />
          </svg>
        );
    }
  };

  const isYd = status.sim === 'Fiziksel + eSIM (YD)';
  const allSelected = Object.values(status).every(v => v !== null) && selectedCapacity;
  const canProceed = allSelected;
  const showDocs = purchaseType === 'NAKİT' || purchaseType === 'TAKAS';

  const baseBrands = ["Apple", "Samsung", "Xiaomi"];
  const displayBrands = Array.from(new Set([...baseBrands, ...brandDb.map(b => b.name), ...db.map(i => i.brand)]))
      .filter(brand => brand && brand.trim() !== "" && brand.toLowerCase() !== "marka");

  const getOffsetDate = (offsetDays: number) => {
    const d = new Date();
    d.setDate(d.getDate() - offsetDays);
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  };

  const todayStr = getOffsetDate(0);
  const yesterdayStr = getOffsetDate(1);
  const dayBeforeYesterdayStr = getOffsetDate(2);

  const filteredAlimlar = [...alimlar].reverse().filter(item => {
      if (adminSelectedBranch !== 'TÜM ŞUBELER') {
          let foundBranch = null;
          for (let i = 0; i < item.data.length; i++) {
              if (typeof item.data[i] === 'string' && (item.data[i].includes("CMR ") || item.data[i].includes("VODAFONE ") || item.data[i].includes("ZUMAY "))) {
                  foundBranch = item.data[i];
                  break;
              }
          }
          if (foundBranch !== adminSelectedBranch) return false;
      }

      if (dateFilterType !== 'TÜM ZAMANLAR') {
          let rawDate = String(item.data[6] || item.data[7] || '');
          for (let j = item.data.length - 1; j >= 0; j--) {
              const val = String(item.data[j] || '');
              if (val.includes('.') && val.includes(':') && val.length > 10 && /\d/.test(val)) {
                  rawDate = val; break;
              }
          }
          
          const datePart = rawDate.split(' ')[0];
          let itemDateFormatted = '';
          
          if (datePart && datePart.includes('.')) {
              const [d, m, y] = datePart.split('.');
              if(y && m && d) itemDateFormatted = `${y}-${m.padStart(2,'0')}-${d.padStart(2,'0')}`;
          } else if (datePart && datePart.includes('/')) {
              const parts = datePart.split('/');
              if (parts.length === 3) {
                  const [m, d, y] = parts;
                  itemDateFormatted = `${y}-${m.padStart(2,'0')}-${d.padStart(2,'0')}`;
              }
          }

          if (!itemDateFormatted) return false;

          if (dateFilterType === 'BUGÜN' && itemDateFormatted !== todayStr) return false;
          if (dateFilterType === 'DÜN' && itemDateFormatted !== yesterdayStr) return false;
          if (dateFilterType === 'ÖNCEKİ GÜN' && itemDateFormatted !== dayBeforeYesterdayStr) return false;
          if (dateFilterType === 'ÖZEL') {
              if (customStartDate && itemDateFormatted < customStartDate) return false;
              if (customEndDate && itemDateFormatted > customEndDate) return false;
          }
      }
      return true;
  });

  let dashboardStats = { alindi: 0, alinmadi: 0, diger: 0, total: 0 };
  filteredAlimlar.forEach(item => {
      dashboardStats.total += 1;
      const rowDataString = item.data.join(" ");
      if (rowDataString.includes('[NAKİT ALINDI]') || rowDataString.includes('[TAKAS ALINDI]') || rowDataString.includes('[ALINDI]')) {
          dashboardStats.alindi += 1;
      } else if (rowDataString.includes('[ALINMADI]')) {
          dashboardStats.alinmadi += 1;
      } else {
          dashboardStats.diger += 1;
      }
  });

  if (authLoading) return (
    <div className="h-screen flex flex-col items-center justify-center bg-slate-900 space-y-4">
      <div className="w-12 h-12 border-4 border-blue-600 border-t-transparent rounded-full animate-spin"></div>
      <div className="font-black text-white italic uppercase tracking-[0.3em]">OTURUM KONTROL EDİLİYOR...</div>
    </div>
  );

  if (loading && isLoggedIn) return (
    <div className="h-screen flex flex-col items-center justify-center bg-white space-y-4">
      <div className="w-12 h-12 border-4 border-blue-600 border-t-transparent rounded-full animate-spin"></div>
      <div className="font-black text-slate-900 italic uppercase tracking-[0.3em]">SİSTEM YÜKLENİYOR...</div>
    </div>
  );

  if (!isLoggedIn) {
    return (
      <div className="min-h-screen bg-[#edf2f7] px-4 py-6 sm:px-6 lg:px-8 flex items-center justify-center font-sans">
        <div className="w-full max-w-[1180px] min-h-0 sm:min-h-[690px] overflow-hidden rounded-[22px] sm:rounded-[28px] bg-white shadow-[0_30px_80px_rgba(15,23,42,0.18)] border border-slate-200 grid lg:grid-cols-[0.9fr_1.1fr]">
          {/* SOL MARKA ALANI */}
          <aside className="relative hidden lg:flex flex-col justify-between overflow-hidden bg-[#07192d] px-12 py-12 text-white">
            <div className="absolute inset-0 opacity-100" style={{ background: 'radial-gradient(circle at 18% 18%, rgba(59,130,246,0.24), transparent 34%), radial-gradient(circle at 80% 72%, rgba(30,64,175,0.22), transparent 38%), linear-gradient(145deg, #07192d 0%, #0b223d 55%, #061426 100%)' }} />
            <div className="absolute -right-20 top-16 h-80 w-44 rotate-[22deg] rounded-[42px] border border-white/10 bg-white/[0.035] shadow-2xl" />
            <div className="absolute right-20 top-48 h-72 w-40 -rotate-[17deg] rounded-[38px] border border-white/10 bg-white/[0.025]" />
            <div className="absolute -left-16 bottom-28 h-64 w-36 rotate-[20deg] rounded-[34px] border border-white/10 bg-white/[0.025]" />

            <div className="relative z-10">
              <img
                src={'/cnet.png' as string}
                alt="CNETMOBİL"
                className="h-[48px] w-auto object-contain brightness-0 invert"
              />
              <div className="mt-3 text-[15px] tracking-[0.02em] text-white/75">Bayi Paneli</div>
            </div>

            <div className="relative z-10 max-w-[340px] pb-3">
              <div className="mb-6 h-px w-16 bg-blue-400/80" />
              <h2 className="text-[34px] font-semibold leading-[1.5] tracking-[-0.02em]">
                Türkiye&apos;nin Yenilenmiş<br />
                Cep Telefonu Markası
                </h2>

               <div className="mt-5 text-[22px] font-black tracking-[0.08em] text-white">
               CNETMOBİL
               </div>
                
                
              
            </div>
          </aside>

          {/* SAĞ GİRİŞ ALANI */}
          <main className="flex items-center justify-center bg-white px-6 py-10 sm:px-10 lg:px-16">
            <div className="w-full max-w-[500px]">
              <div className="mb-9 lg:hidden">
                <img
                  src={'/cnet.png' as string}
                  alt="CNETMOBİL"
                  className="h-[40px] w-auto object-contain"
                />
                <div className="mt-2 text-xs font-medium tracking-wide text-slate-500">Bayi Paneli</div>
              </div>

              {authView === 'login' ? (
                <>
                  <div className="mb-8">
                    <h1 className="text-[30px] font-bold tracking-[-0.03em] text-slate-950">Hoş Geldiniz</h1>
                    <p className="mt-2 text-[14px] text-slate-500">
                      CNETMOBİL hesabınızın e-posta ve şifresiyle güvenli giriş yapın.
                    </p>
                  </div>

                  <div className="mb-5">
                    <label className="mb-2 block text-[12px] font-medium text-slate-500">E-posta adresiniz</label>
                    <div className="relative">
                      <div className="pointer-events-none absolute inset-y-0 left-0 flex w-12 items-center justify-center text-slate-400">
                        <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M3 6.75A2.75 2.75 0 015.75 4h12.5A2.75 2.75 0 0121 6.75v10.5A2.75 2.75 0 0118.25 20H5.75A2.75 2.75 0 013 17.25V6.75z" />
                          <path strokeLinecap="round" strokeLinejoin="round" d="M4 7l8 6 8-6" />
                        </svg>
                      </div>
                      <input
                        type="email"
                        autoComplete="email"
                        value={loginEmail}
                        onChange={(e) => setLoginEmail(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && handleLogin()}
                        disabled={loginLoading}
                        placeholder="ornek@cnetmobil.com.tr"
                        className="h-[52px] w-full rounded-xl border border-slate-200 bg-white pl-12 pr-4 text-[14px] text-slate-900 outline-none transition placeholder:text-slate-300 focus:border-blue-500 focus:ring-4 focus:ring-blue-500/10 disabled:opacity-60"
                      />
                    </div>
                  </div>

                  <div className="mb-3">
                    <label className="mb-2 block text-[12px] font-medium text-slate-500">
                      Şifreniz
                    </label>
                    <div className="relative">
                      <div className="pointer-events-none absolute inset-y-0 left-0 flex w-12 items-center justify-center text-slate-400">
                        <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24">
                          <rect x="5" y="10" width="14" height="10" rx="2" />
                          <path strokeLinecap="round" d="M8 10V7a4 4 0 018 0v3" />
                        </svg>
                      </div>
                      <input
                        type={showLoginPassword ? 'text' : 'password'}
                        autoComplete="current-password"
                        value={entryPass}
                        onChange={(e) => setEntryPass(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && handleLogin()}
                        disabled={loginLoading}
                        placeholder="••••••••••"
                        className="h-[52px] w-full rounded-xl border border-slate-200 bg-white pl-12 pr-12 text-[15px] text-slate-900 outline-none transition placeholder:tracking-[0.18em] placeholder:text-slate-300 focus:border-blue-500 focus:ring-4 focus:ring-blue-500/10 disabled:opacity-60"
                      />
                      <button
                        type="button"
                        onClick={() => setShowLoginPassword((v) => !v)}
                        className="absolute inset-y-0 right-0 flex w-12 items-center justify-center text-slate-400 transition hover:text-blue-600"
                        aria-label={showLoginPassword ? 'Şifreyi gizle' : 'Şifreyi göster'}
                      >
                        {showLoginPassword ? (
                          <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" d="M3 3l18 18M10.6 10.7A2 2 0 0013.3 13.4M9.9 4.2A10.6 10.6 0 0112 4c5.2 0 8.7 4.1 9 8a10.6 10.6 0 01-2.2 4.8M6.1 6.1C4.2 7.5 3.2 9.6 3 12c.3 3.9 3.8 8 9 8 1.3 0 2.5-.3 3.5-.7" />
                          </svg>
                        ) : (
                          <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" d="M3 12s3-7 9-7 9 7 9 7-3 7-9 7-9-7-9-7z" />
                            <circle cx="12" cy="12" r="2.5" />
                          </svg>
                        )}
                      </button>
                    </div>
                  </div>

                  <div className="mb-6 flex min-h-7 items-center justify-end">
                    <button
                      type="button"
                      onClick={() => {
                        setForgotEmail(loginEmail);
                        setForgotMessage('');
                        setAuthView('forgot');
                      }}
                      className="text-[13px] font-medium text-blue-600 hover:text-blue-700 hover:underline"
                    >
                      Şifremi Unuttum?
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={handleLogin}
                    disabled={loginLoading || !entryPass || !loginEmail.trim()}
                    className="flex h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-blue-600 text-[14px] font-semibold text-white shadow-[0_12px_28px_rgba(37,99,235,0.24)] transition hover:bg-blue-700 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {loginLoading ? (
                      <>
                        <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />
                        Kontrol Ediliyor...
                      </>
                    ) : (
                      <>
                        GİRİŞ YAP
                        <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M5 12h14m-5-5l5 5-5 5" />
                        </svg>
                      </>
                    )}
                  </button>

                  <div className="mt-10 flex items-center gap-4 text-[11px] text-slate-300">
                    <div className="h-px flex-1 bg-slate-100" />
                    <span>güvenli bağlantı</span>
                    <div className="h-px flex-1 bg-slate-100" />
                  </div>

                  <div className="mt-7 text-center text-[11px] font-medium tracking-wide text-slate-400">
                    CNETMOBİL Bayi Paneli
                  </div>
                </>
              ) : authView === 'forgot' ? (
                <>
                  <div className="mx-auto mb-6 flex h-20 w-20 items-center justify-center rounded-full bg-blue-50 text-blue-600">
                    <svg className="h-9 w-9" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M3 6.75A2.75 2.75 0 015.75 4h12.5A2.75 2.75 0 0121 6.75v10.5A2.75 2.75 0 0118.25 20H5.75A2.75 2.75 0 013 17.25V6.75z" />
                      <path strokeLinecap="round" strokeLinejoin="round" d="M4 7l8 6 8-6" />
                    </svg>
                  </div>

                  <div className="mb-8 text-center">
                    <h1 className="text-[30px] font-bold tracking-[-0.03em] text-slate-950">Şifremi Unuttum</h1>
                    <p className="mx-auto mt-3 max-w-[390px] text-[14px] leading-6 text-slate-500">
                      Hesabınıza ait e-posta adresini girin. Şifre sıfırlama bağlantısı e-posta adresinize gönderilecek.
                    </p>
                  </div>

                  <div className="mb-5">
                    <label className="mb-2 block text-[12px] font-medium text-slate-500">E-posta adresiniz</label>
                    <div className="relative">
                      <div className="pointer-events-none absolute inset-y-0 left-0 flex w-12 items-center justify-center text-slate-400">
                        <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M3 6.75A2.75 2.75 0 015.75 4h12.5A2.75 2.75 0 0121 6.75v10.5A2.75 2.75 0 0118.25 20H5.75A2.75 2.75 0 013 17.25V6.75z" />
                          <path strokeLinecap="round" strokeLinejoin="round" d="M4 7l8 6 8-6" />
                        </svg>
                      </div>
                      <input
                        type="email"
                        value={forgotEmail}
                        onChange={(e) => {
                          setForgotEmail(e.target.value);
                          setForgotMessage('');
                        }}
                        onKeyDown={(e) => e.key === 'Enter' && handleForgotPassword()}
                        placeholder="ornek@cnetmobil.com.tr"
                        className="h-[52px] w-full rounded-xl border border-slate-200 bg-white pl-12 pr-4 text-[14px] text-slate-900 outline-none transition placeholder:text-slate-300 focus:border-blue-500 focus:ring-4 focus:ring-blue-500/10"
                      />
                    </div>
                  </div>

                  {forgotMessage && (
                    <div className="mb-5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] leading-5 text-amber-800">
                      {forgotMessage}
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={handleForgotPassword}
                    disabled={!forgotEmail.trim() || forgotLoading}
                    className="flex h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-blue-600 text-[14px] font-semibold text-white shadow-[0_12px_28px_rgba(37,99,235,0.24)] transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {forgotLoading ? (
                      <>
                        <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />
                        GÖNDERİLİYOR...
                      </>
                    ) : (
                      'SIFIRLAMA LİNKİ GÖNDER'
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setAuthView('login');
                      setForgotMessage('');
                    }}
                    className="mt-7 flex items-center gap-2 text-[13px] font-medium text-blue-600 hover:text-blue-700"
                  >
                    <span>←</span> Giriş sayfasına dön
                  </button>

                  <div className="mt-12 text-center text-[11px] font-medium tracking-wide text-slate-400">
                    CNETMOBİL Bayi Paneli
                  </div>
                </>
              ) : (
                <>
                  <div className="mx-auto mb-6 flex h-20 w-20 items-center justify-center rounded-full bg-blue-50 text-blue-600">
                    <svg className="h-9 w-9" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24">
                      <rect x="5" y="10" width="14" height="10" rx="2" />
                      <path strokeLinecap="round" d="M8 10V7a4 4 0 018 0v3" />
                    </svg>
                  </div>

                  <div className="mb-7 text-center">
                    <h1 className="text-[30px] font-bold tracking-[-0.03em] text-slate-950">Yeni Şifre Belirle</h1>
                    <p className="mx-auto mt-3 max-w-[390px] text-[14px] leading-6 text-slate-500">
                      Lütfen yeni şifrenizi belirleyin.
                    </p>
                  </div>

                  {!resetSuccess && (
                    <>
                      <div className="mb-4">
                        <label className="mb-2 block text-[12px] font-medium text-slate-500">Yeni Şifre</label>
                        <div className="relative">
                          <input
                            type={showNewPassword ? 'text' : 'password'}
                            value={newPassword}
                            onChange={(e) => {
                              setNewPassword(e.target.value);
                              setResetMessage('');
                            }}
                            autoComplete="new-password"
                            placeholder="••••••••••"
                            className="h-[52px] w-full rounded-xl border border-slate-200 bg-white px-4 pr-12 text-[15px] text-slate-900 outline-none transition placeholder:tracking-[0.18em] placeholder:text-slate-300 focus:border-blue-500 focus:ring-4 focus:ring-blue-500/10"
                          />
                          <button
                            type="button"
                            onClick={() => setShowNewPassword((v) => !v)}
                            className="absolute inset-y-0 right-0 flex w-12 items-center justify-center text-slate-400 transition hover:text-blue-600"
                          >
                            <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" d="M3 12s3-7 9-7 9 7 9 7-3 7-9 7-9-7-9-7z" />
                              <circle cx="12" cy="12" r="2.5" />
                            </svg>
                          </button>
                        </div>
                      </div>

                      <div className="mb-5">
                        <label className="mb-2 block text-[12px] font-medium text-slate-500">Yeni Şifre Tekrar</label>
                        <input
                          type={showNewPassword ? 'text' : 'password'}
                          value={newPasswordAgain}
                          onChange={(e) => {
                            setNewPasswordAgain(e.target.value);
                            setResetMessage('');
                          }}
                          onKeyDown={(e) => e.key === 'Enter' && handleResetPassword()}
                          autoComplete="new-password"
                          placeholder="••••••••••"
                          className="h-[52px] w-full rounded-xl border border-slate-200 bg-white px-4 text-[15px] text-slate-900 outline-none transition placeholder:tracking-[0.18em] placeholder:text-slate-300 focus:border-blue-500 focus:ring-4 focus:ring-blue-500/10"
                        />
                      </div>

                      <div className="mb-5 space-y-2 text-[12px]">
                        <div className={newPassword.length >= 8 ? 'text-emerald-600' : 'text-slate-400'}>✓ En az 8 karakter olmalı</div>
                        <div className={/[A-ZÇĞİÖŞÜ]/.test(newPassword) ? 'text-emerald-600' : 'text-slate-400'}>✓ Büyük harf içermeli</div>
                        <div className={/[a-zçğıöşü]/.test(newPassword) ? 'text-emerald-600' : 'text-slate-400'}>✓ Küçük harf içermeli</div>
                        <div className={/[0-9]/.test(newPassword) ? 'text-emerald-600' : 'text-slate-400'}>✓ Rakam içermeli</div>
                      </div>
                    </>
                  )}

                  {resetMessage && (
                    <div className={`mb-5 rounded-xl border px-4 py-3 text-[13px] leading-5 ${resetSuccess ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-amber-200 bg-amber-50 text-amber-800'}`}>
                      {resetMessage}
                    </div>
                  )}

                  {!resetSuccess ? (
                    <button
                      type="button"
                      onClick={handleResetPassword}
                      disabled={resetLoading || !newPassword || !newPasswordAgain}
                      className="flex h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-blue-600 text-[14px] font-semibold text-white shadow-[0_12px_28px_rgba(37,99,235,0.24)] transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {resetLoading ? (
                        <>
                          <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />
                          DEĞİŞTİRİLİYOR...
                        </>
                      ) : (
                        'ŞİFREYİ DEĞİŞTİR'
                      )}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setAuthView('login');
                        setNewPassword('');
                        setNewPasswordAgain('');
                        setResetMessage('');
                        setResetSuccess(false);
                      }}
                      className="h-[52px] w-full rounded-xl bg-blue-600 text-[14px] font-semibold text-white shadow-[0_12px_28px_rgba(37,99,235,0.24)] transition hover:bg-blue-700"
                    >
                      GİRİŞ SAYFASINA DÖN
                    </button>
                  )}

                  <div className="mt-10 text-center text-[11px] font-medium tracking-wide text-slate-400">
                    CNETMOBİL Bayi Paneli
                  </div>
                </>
              )}
            </div>
          </main>
        </div>
      </div>
    );
  }

  return (
    <div className="cnet-mobile-root flex min-h-screen flex-col bg-[#F8FAFC] pb-[76px] font-sans text-slate-900 selection:bg-blue-100 transition-colors duration-500 lg:pb-0">
      <style>{`
        #print-area { display: none !important; }

        @media print {
          header, nav, main, footer, .print\\:hidden { display: none !important; }
          #print-area { display: block !important; visibility: visible !important; position: absolute !important; left: 0 !important; top: 0 !important; width: 100% !important; background: white !important; color: black !important; margin: 0 !important; padding: 40px !important; }
          #print-area * { visibility: visible !important; }
        }

        .btn-click {
          transition: all 0.2s cubic-bezier(0.4, 0, 0.2, 1);
          cursor: pointer;
          -webkit-tap-highlight-color: transparent;
        }

        .btn-click:active { transform: scale(0.96); }

        .custom-scrollbar::-webkit-scrollbar { width: 6px; height: 6px; }
        .custom-scrollbar::-webkit-scrollbar-thumb { background: #CBD5E1; border-radius: 10px; }
        .custom-scrollbar::-webkit-scrollbar-thumb:hover { background: #94A3B8; }

        .no-scrollbar::-webkit-scrollbar { display: none; }
        .no-scrollbar { -ms-overflow-style: none; scrollbar-width: none; }

        /* ==================================================
           MOBİL UX
           Masaüstü class'larına dokunmadan < 640 px iyileştirmeleri
           ================================================== */
        @media (max-width: 639px) {
          html {
            -webkit-text-size-adjust: 100%;
            text-size-adjust: 100%;
          }

          .cnet-mobile-root input,
          .cnet-mobile-root select,
          .cnet-mobile-root textarea {
            font-size: 16px !important;
          }

          .cnet-mobile-root button,
          .cnet-mobile-root a {
            -webkit-tap-highlight-color: transparent;
          }

          .cnet-mobile-root .mobile-content-shell {
            padding-left: 10px !important;
            padding-right: 10px !important;
            padding-top: 12px !important;
          }

          .cnet-mobile-root .mobile-touch-target {
            min-height: 44px;
            min-width: 44px;
          }

          .cnet-mobile-root .mobile-safe-scroll {
            overflow-x: auto !important;
            -webkit-overflow-scrolling: touch;
          }
        }

        @supports (padding-bottom: env(safe-area-inset-bottom)) {
          .cnet-mobile-bottom-safe {
            padding-bottom: max(8px, env(safe-area-inset-bottom));
          }
        }
      `}</style>

      {/* TOPBAR V2 */}
      <header
        className={`sticky top-0 z-[100] w-full print:hidden ${
          isZumay
            ? 'bg-gradient-to-r from-[#0f2748] via-[#174a7e] to-[#0f2748]'
            : 'bg-gradient-to-r from-[#10233f] via-[#15345d] to-[#10233f]'
        } shadow-[0_10px_30px_rgba(15,23,42,0.22)]`}
      >
        {/* ÜST SATIR */}
        <div className="border-b border-white/10">
          <div className="mx-auto flex min-h-[60px] max-w-[1920px] items-center justify-between gap-2 px-3 sm:min-h-[64px] sm:gap-4 sm:px-4 lg:px-6">
            <button
              type="button"
              onClick={() => {
                if (isAuctionOnlyUser) {
                  setAppMode('ihale');
                  setStep(1);
                  return;
                }

                resetAll();
                setAppMode('ana_sayfa');
              }}
              className="group flex shrink-0 items-center gap-3 text-left"
            >
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/10 ring-1 ring-white/10 transition group-hover:bg-white/15 sm:h-10 sm:w-10">
                <span className="text-sm font-black text-white">
                  {isZumay ? 'CP' : 'CM'}
                </span>
              </div>

              <div className="hidden sm:block">
                <div className="text-[22px] font-black leading-none tracking-tight text-white">
                  {isZumay ? (
                    <>
                      Cnet<span className="text-blue-300">mobil</span>
                      <span className="ml-2 text-[10px] font-black uppercase tracking-[0.18em] text-blue-200">
                        Partner
                      </span>
                    </>
                  ) : (
                    <>
                      Cnet
                      <span className="text-blue-400">mobil</span>
                    </>
                  )}
                </div>

                <div className="mt-1 text-[10px] font-black uppercase tracking-[0.38em] text-blue-200/70">
                  Türkiye&apos;nin Yenilenmiş Cep Telefonu Markası
                </div>
              </div>
            </button>

            <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
              {!isZumay && !isAuctionOnlyUser && step < 99 && (
                <>
                  <button
                    type="button"
                    onClick={() => setIsInstallmentModalOpen(true)}
                    aria-label="Taksit Hesapla"
                    title="Taksit Hesapla"
                    className="mobile-touch-target flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500 text-white shadow-lg shadow-amber-950/10 transition active:scale-95 md:hidden"
                  >
                    <svg className="h-4.5 w-4.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z" />
                    </svg>
                  </button>

                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => { setAppMode('faturalar'); setStep(1); }}
                      aria-label="Faturalar"
                      title="Faturalar"
                      className="mobile-touch-target flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-lg shadow-emerald-950/10 transition active:scale-95 md:hidden"
                    >
                      <svg className="h-4.5 w-4.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                      </svg>
                    </button>
                  )}

                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => { setAppMode('stok_sayim'); setStep(1); }}
                      aria-label="Sayım"
                      title="Sayım"
                      className="mobile-touch-target flex h-10 w-10 items-center justify-center rounded-xl bg-cyan-600 text-white shadow-lg shadow-cyan-950/10 transition active:scale-95 md:hidden"
                    >
                      <svg className="h-4.5 w-4.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />
                      </svg>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setIsKaskoModalOpen(true)}
                    aria-label="Kasko Hesapla"
                    title="Kasko Hesapla"
                    className="mobile-touch-target flex h-10 w-10 items-center justify-center rounded-xl bg-violet-600 text-white shadow-lg shadow-violet-950/10 transition active:scale-95 md:hidden"
                  >
                    <svg className="h-4.5 w-4.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
                    </svg>
                  </button>
                </>
              )}

              {!isZumay && !isAuctionOnlyUser && step < 99 && (isAdmin || isMasterAccess || selectedBranch === 'VODAFONE KANALI' || selectedBranch.startsWith('CMR')) && (
                <button
                  type="button"
                  onClick={() => { setAppMode('tedarik'); setStep(1); }}
                  aria-label="Mağaza Tedarik"
                  title="Mağaza Tedarik"
                  className="mobile-touch-target flex h-10 w-10 items-center justify-center rounded-xl bg-blue-600 text-white shadow-lg shadow-blue-950/10 transition active:scale-95 md:hidden"
                >
                  <svg className="h-4.5 w-4.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 8l-9-5-9 5 9 5 9-5zM3 8v8l9 5 9-5V8M12 13v8" />
                  </svg>
                </button>
              )}

              {!isZumay && !isAuctionOnlyUser && step < 99 && selectedBranch === 'VODAFONE KANALI' && (
                <a
                  href="https://portal.cennetelektronik.com"
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Cennet Bayi Paneli"
                  title="Cennet Bayi Paneli"
                  style={{ backgroundImage: 'repeating-linear-gradient(45deg, rgba(255,255,255,0.14) 0 3px, transparent 3px 8px), linear-gradient(90deg, #e60000, #a80000)' }}
                  className="mobile-touch-target flex h-10 w-10 items-center justify-center rounded-xl text-white shadow-lg shadow-red-950/20 transition active:scale-95 md:hidden"
                >
                  <svg className="h-4.5 w-4.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1h5" />
                  </svg>
                </a>
              )}

              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                aria-label="Menüyü aç"
                className="mobile-touch-target flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-white/80 transition active:scale-95 lg:hidden"
              >
                <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 7h16M4 12h16M4 17h16" />
                </svg>
              </button>

              {!isZumay && !isAuctionOnlyUser && step < 99 && (
                <>
                  <button
                    onClick={() => setIsInstallmentModalOpen(true)}
                    className="hidden h-10 items-center gap-2 rounded-xl bg-amber-500 px-4 text-[11px] font-black uppercase tracking-wide text-white shadow-lg shadow-amber-950/10 transition hover:bg-amber-400 md:flex"
                  >
                    <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z" />
                    </svg>
                    Taksit Hesapla
                  </button>

                  {isAdmin && (
                    <button
                      onClick={() => { setAppMode('faturalar'); setStep(1); }}
                      className="hidden h-10 items-center gap-2 rounded-xl bg-emerald-600 px-4 text-[11px] font-black uppercase tracking-wide text-white shadow-lg shadow-emerald-950/10 transition hover:bg-emerald-500 md:flex"
                    >
                      <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                      </svg>
                      Faturalar
                    </button>
                  )}

                  {isAdmin && (
                    <button
                      onClick={() => { setAppMode('stok_sayim'); setStep(1); }}
                      className="hidden h-10 items-center gap-2 rounded-xl bg-cyan-600 px-4 text-[11px] font-black uppercase tracking-wide text-white shadow-lg shadow-cyan-950/10 transition hover:bg-cyan-500 md:flex"
                    >
                      <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />
                      </svg>
                      Sayım
                    </button>
                  )}

                  <button
                    onClick={() => setIsKaskoModalOpen(true)}
                    className="hidden h-10 items-center gap-2 rounded-xl bg-violet-600 px-4 text-[11px] font-black uppercase tracking-wide text-white shadow-lg shadow-violet-950/10 transition hover:bg-violet-500 md:flex"
                  >
                    <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
                    </svg>
                    Kasko Hesapla
                  </button>
                </>
              )}

              {!isZumay && !isAuctionOnlyUser && step < 99 && (isAdmin || isMasterAccess || selectedBranch === 'VODAFONE KANALI' || selectedBranch.startsWith('CMR')) && (
                <button
                  onClick={() => { setAppMode('tedarik'); setStep(1); }}
                  className="hidden h-10 items-center gap-2 rounded-xl bg-blue-600 px-3 text-[11px] font-black uppercase tracking-wide text-white shadow-lg shadow-blue-950/10 transition hover:bg-blue-500 md:flex"
                >
                  <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 8l-9-5-9 5 9 5 9-5zM3 8v8l9 5 9-5V8M12 13v8" />
                  </svg>
                  Mağaza Tedarik
                </button>
              )}

              {!isZumay && !isAuctionOnlyUser && step < 99 && selectedBranch === 'VODAFONE KANALI' && (
                <a
                  href="https://portal.cennetelektronik.com"
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ backgroundImage: 'repeating-linear-gradient(45deg, rgba(255,255,255,0.14) 0 3px, transparent 3px 8px), linear-gradient(90deg, #e60000, #a80000)' }}
                  className="hidden h-10 items-center gap-2 rounded-xl px-3 text-[11px] font-black uppercase tracking-wide text-white shadow-lg shadow-red-950/20 transition hover:brightness-110 md:flex"
                >
                  <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1h5" />
                  </svg>
                  Cennet Bayi Paneli
                </a>
              )}

              {!isZumay && !isAuctionOnlyUser && step < 99 && (
                <>
                  <div className="relative">
                    <button
                      type="button"
                      title="Bildirimler"
                      aria-label="Bildirimler"
                      onClick={openRequestNotificationCenter}
                      className={`relative flex h-10 w-10 items-center justify-center rounded-xl border transition ${
                        requestNotificationOpen
                          ? 'border-blue-400/50 bg-blue-500/20 text-white'
                          : 'border-white/10 bg-white/5 text-white/75 hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 17h5l-1.4-1.4A2 2 0 0118 14.2V11a6 6 0 10-12 0v3.2a2 2 0 01-.6 1.4L4 17h5m2 0v1a1 1 0 002 0v-1" />
                      </svg>
                    </button>

                    {unreadRequestNotificationCount > 0 && (
                      <span className="absolute -right-1 -top-1 flex h-5 min-w-[20px] items-center justify-center rounded-full border-2 border-[#15345d] bg-rose-500 px-1 text-[10px] font-black text-white">
                        {unreadRequestNotificationCount > 99
                          ? '99+'
                          : unreadRequestNotificationCount}
                      </span>
                    )}
                  </div>
                </>
              )}

              <div className="hidden h-8 w-px bg-white/10 lg:block" />

              <div className="flex items-center gap-1 rounded-xl border border-white/10 bg-white/5 p-1 sm:gap-2 sm:rounded-2xl sm:p-1.5 sm:pr-2">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-[10px] font-black text-white shadow-lg shadow-blue-950/20">
                  {branchInitials || 'CM'}
                </div>

                <div className="hidden min-w-[120px] md:block">
                  {(isAdmin || isMasterAccess) ? (
                    <select
                      value={selectedBranch}
                      onChange={(e) => setSelectedBranch(e.target.value)}
                      className="w-full cursor-pointer bg-transparent text-[10px] font-black text-white outline-none"
                    >
                      {branches.map((b) => (
                        <option key={b.name} value={b.name} className="text-slate-900">
                          {b.name === PARTNER_BRANCH_KEY ? PARTNER_DISPLAY_NAME : b.name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <div className="truncate text-[10px] font-black text-white">
                      {visibleBranchName}
                    </div>
                  )}

                  <div className="mt-0.5 text-[10px] font-bold uppercase tracking-wider text-blue-200/60">
                    {isSuperAdminUser
                      ? 'Super Admin'
                      : isMasterAccess
                      ? 'CnetMobil Yönetici'
                      : isAuctionOnlyUser
                      ? 'İhale Kullanıcısı'
                      : 'Bayi Personeli'}
                  </div>
                </div>

                <svg className="hidden h-3 w-3 text-white/50 md:block" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                </svg>
              </div>

              {isSuperAdminUser && (
                <button
                  onClick={() => {
                    window.location.href = '/admin/users';
                  }}
                  title="Kullanıcılar & Yetkiler"
                  className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-violet-200 transition hover:bg-violet-500/20 hover:text-white"
                >
                  <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 20h5v-2a4 4 0 00-4-4h-1M9 20H2v-2a4 4 0 014-4h3m6-4a4 4 0 11-8 0 4 4 0 018 0zm6 1a3 3 0 10-4.5-2.6" />
                  </svg>
                </button>
              )}

              {isAdmin && step < 99 && (
                <button
                  onClick={() => setStep(99)}
                  title="Yönetici Paneli"
                  className="hidden h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-white/60 transition hover:bg-white/10 hover:text-white sm:flex"
                >
                  <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10.3 4.3a1.7 1.7 0 013.4 0 1.7 1.7 0 002.6 1.1 1.7 1.7 0 012.4 2.4 1.7 1.7 0 001.1 2.6 1.7 1.7 0 010 3.4 1.7 1.7 0 00-1.1 2.6 1.7 1.7 0 01-2.4 2.4 1.7 1.7 0 00-2.6 1.1 1.7 1.7 0 01-3.4 0 1.7 1.7 0 00-2.6-1.1 1.7 1.7 0 01-2.4-2.4 1.7 1.7 0 00-1.1-2.6 1.7 1.7 0 010-3.4 1.7 1.7 0 001.1-2.6 1.7 1.7 0 012.4-2.4 1.7 1.7 0 002.6-1.1zM15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                  </svg>
                </button>
              )}

              <button
                onClick={handleLogout}
                title="Çıkış Yap"
                className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-white/55 transition hover:bg-rose-500/20 hover:text-rose-200"
              >
                <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
                </svg>
              </button>
            </div>
          </div>
        </div>

        {/* MODÜL NAVBAR */}
        <div className="hidden border-b border-white/5 bg-black/5 lg:block">
          <div className="mx-auto flex max-w-[1920px] items-stretch justify-center overflow-visible px-5 no-scrollbar">
            {step < 99 &&
              visibleMenuGroups
                .flatMap((g: any) => g.items)
                .filter((i: any) => i.visible)
                .map((item: any) => {
                  const isActive =
                    appMode === item.id ||
                    (item.subItems &&
                      item.subItems.some((sub: any) => sub.id === appMode)) ||
                    (item.integrationItems &&
                      item.integrationItems.some(
                        (sub: any) => sub.enabled && sub.id === appMode
                      ));

                  const openIntegrationsMenu = () => {
                    const rect =
                      integrationsMenuButtonRef.current?.getBoundingClientRect();

                    if (rect) {
                      const width = 280;

                      setIntegrationsMenuPos({
                        left: Math.max(
                          12,
                          Math.min(
                            window.innerWidth - width - 12,
                            rect.left + rect.width / 2 - width / 2
                          )
                        ),
                        top: rect.bottom - 1,
                        width,
                      });
                    }

                    setIntegrationsMenuOpen(true);
                  };

                  const openSecondHandMenu = () => {
                    const rect =
                      secondHandMenuButtonRef.current?.getBoundingClientRect();

                    if (rect) {
                      const width = 220;

                      setSecondHandMenuPos({
                        left: Math.max(
                          12,
                          Math.min(
                            window.innerWidth - width - 12,
                            rect.left + rect.width / 2 - width / 2
                          )
                        ),
                        top: rect.bottom - 1,
                        width,
                      });
                    }

                    setMobileSubMenuOpen(true);
                  };

                  const openFiyatListeleriMenu = () => {
                    const rect =
                      fiyatListeleriMenuButtonRef.current?.getBoundingClientRect();

                    if (rect) {
                      const width = 220;

                      setFiyatListeleriMenuPos({
                        left: Math.max(
                          12,
                          Math.min(
                            window.innerWidth - width - 12,
                            rect.left + rect.width / 2 - width / 2
                          )
                        ),
                        top: rect.bottom - 1,
                        width,
                      });
                    }

                    setFiyatSubMenuOpen(true);
                  };

                  // item.subItems'a sahip menü öğesi birden fazla olabildiği için
                  // (2. El Listesi + Fiyat Listeleri), her biri kendi ref/state/aç-kapa
                  // fonksiyonlarını item.id'ye göre seçer; state/ref paylaşılmaz.
                  const subMenuConfig = item.subItems
                    ? item.id === 'fiyat_listeleri'
                      ? {
                          buttonRef: fiyatListeleriMenuButtonRef,
                          pos: fiyatListeleriMenuPos,
                          open: fiyatSubMenuOpen,
                          setOpen: setFiyatSubMenuOpen,
                          openMenu: openFiyatListeleriMenu,
                        }
                      : {
                          buttonRef: secondHandMenuButtonRef,
                          pos: secondHandMenuPos,
                          open: mobileSubMenuOpen,
                          setOpen: setMobileSubMenuOpen,
                          openMenu: openSecondHandMenu,
                        }
                    : null;

                  const openCihazTalepMenu = () => {
                    const rect =
                      cihazTalepMenuButtonRef.current?.getBoundingClientRect();

                    if (rect) {
                      const width = 240;

                      setCihazTalepMenuPos({
                        left: Math.max(
                          12,
                          Math.min(
                            window.innerWidth - width - 12,
                            rect.left + rect.width / 2 - width / 2
                          )
                        ),
                        top: rect.bottom - 1,
                        width,
                      });
                    }

                    setCihazTalepMenuOpen(true);
                  };

                  return (
                    <div
                      key={item.id}
                      className="group relative flex min-w-fit items-stretch"
                      onMouseEnter={() => {
                        if (typeof window === 'undefined' || window.innerWidth < 1024) {
                          return;
                        }

                        if (item.integrationItems) {
                          openIntegrationsMenu();
                        }

                        if (subMenuConfig) {
                          subMenuConfig.openMenu();
                        }

                        if (item.branchItems) {
                          openCihazTalepMenu();
                        }
                      }}
                      onMouseLeave={() => {
                        if (typeof window === 'undefined' || window.innerWidth < 1024) {
                          return;
                        }

                        if (item.integrationItems) {
                          setIntegrationsMenuOpen(false);
                        }

                        if (subMenuConfig) {
                          subMenuConfig.setOpen(false);
                        }

                        if (item.branchItems) {
                          setCihazTalepMenuOpen(false);
                        }
                      }}
                    >
                      {item.branchItems ? (
                        <>
                          <button
                            ref={cihazTalepMenuButtonRef}
                            type="button"
                            onClick={() => {
                              if (typeof window !== 'undefined' && window.innerWidth < 1024) {
                                setCihazTalepMenuOpen((open) => !open);
                                return;
                              }

                              openCihazTalepMenu();
                            }}
                            className={`relative flex min-w-[92px] flex-col items-center justify-center gap-1 px-3 py-2.5 text-[10px] font-black uppercase tracking-wide transition lg:min-w-[108px] lg:px-4 ${
                              isActive
                                ? 'bg-blue-500/20 text-white'
                                : 'text-blue-100/65 hover:bg-white/5 hover:text-white'
                            }`}
                          >
                            <span
                              className={`flex h-7 w-7 items-center justify-center rounded-lg transition ${
                                isActive ? 'bg-blue-500 text-white' : 'bg-white/5'
                              }`}
                            >
                              {navIcon(item.id)}
                            </span>

                            <span className="flex items-center gap-1 whitespace-nowrap">
                              Cihaz Talep
                              <svg
                                className={`h-2.5 w-2.5 opacity-60 transition-transform ${
                                  cihazTalepMenuOpen ? 'rotate-180' : ''
                                }`}
                                fill="none"
                                stroke="currentColor"
                                viewBox="0 0 24 24"
                              >
                                <path
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  strokeWidth={2}
                                  d="M19 9l-7 7-7-7"
                                />
                              </svg>
                            </span>

                            {isActive && (
                              <span className="absolute inset-x-2 bottom-0 h-[3px] rounded-t-full bg-gradient-to-r from-blue-400 via-cyan-300 to-fuchsia-400" />
                            )}
                          </button>

                          {cihazTalepMenuOpen && (
                            <div
                              className="fixed z-[99999] hidden overflow-hidden rounded-lg border border-slate-200 bg-white py-1 shadow-[0_14px_35px_rgba(15,23,42,0.18)] ring-1 ring-black/5 lg:flex lg:flex-col"
                              style={{
                                left: cihazTalepMenuPos.left,
                                top: cihazTalepMenuPos.top,
                                width: cihazTalepMenuPos.width,
                              }}
                            >
                              <div className="border-b border-slate-200 bg-slate-50/80 px-4 py-3">
                                <div className="text-[10px] font-black uppercase tracking-[0.18em] text-slate-400">
                                  Cihaz Talep
                                </div>
                                <div className="mt-0.5 text-[11px] font-black text-slate-900">
                                  Mağaza Seç
                                </div>
                              </div>

                              {item.branchItems.map((branchItem: any) => {
                                const branchActive =
                                  appMode === 'cihaz_talep' &&
                                  cihazTalepSourceBranch === branchItem.code;

                                return (
                                  <button
                                    type="button"
                                    key={branchItem.code}
                                    onClick={() => {
                                      setCihazTalepSourceBranch(
                                        branchItem.code as
                                          | 'CNET'
                                          | 'CMR'
                                          | 'CADDE'
                                          | 'KAPAKLI'
                                          | 'SARAY'
                                      );
                                      setAppMode('cihaz_talep');
                                      setStep(1);
                                      resetSelection();
                                      setCihazTalepMenuOpen(false);
                                    }}
                                    className={`group/sub flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-3 text-left transition last:border-b-0 ${
                                      branchActive
                                        ? 'bg-blue-50'
                                        : 'bg-white hover:bg-slate-50'
                                    }`}
                                  >
                                    <div className="min-w-0">
                                      <div
                                        className={`text-[10px] font-black uppercase tracking-wide ${
                                          branchActive
                                            ? 'text-blue-700'
                                            : 'text-slate-800 group-hover/sub:text-blue-700'
                                        }`}
                                      >
                                        {branchItem.label}
                                      </div>

                                      <div className="mt-0.5 text-[10px] font-bold text-slate-400">
                                        {branchItem.detail}
                                      </div>
                                    </div>

                                    <div
                                      className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[10px] font-black transition ${
                                        branchActive
                                          ? 'bg-blue-600 text-white'
                                          : 'bg-slate-100 text-slate-500 group-hover/sub:bg-blue-600 group-hover/sub:text-white'
                                      }`}
                                    >
                                      {branchActive ? '✓' : '→'}
                                    </div>
                                  </button>
                                );
                              })}
                            </div>
                          )}

                          {cihazTalepMenuOpen && (
                            <div className="fixed left-4 right-4 top-[132px] z-[9999] flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl lg:hidden">
                              <div className="border-b border-slate-200 bg-slate-50 px-5 py-3 text-[11px] font-black uppercase tracking-[0.18em] text-slate-500">
                                Cihaz Talep · Mağaza Seç
                              </div>

                              {item.branchItems.map((branchItem: any) => (
                                <button
                                  key={branchItem.code}
                                  type="button"
                                  onClick={() => {
                                    setCihazTalepSourceBranch(
                                      branchItem.code as
                                        | 'CNET'
                                        | 'CMR'
                                        | 'CADDE'
                                        | 'KAPAKLI'
                                        | 'SARAY'
                                    );
                                    setAppMode('cihaz_talep');
                                    setStep(1);
                                    resetSelection();
                                    setCihazTalepMenuOpen(false);
                                  }}
                                  className={`border-b border-slate-100 px-5 py-4 text-left last:border-0 ${
                                    cihazTalepSourceBranch === branchItem.code &&
                                    appMode === 'cihaz_talep'
                                      ? 'bg-blue-50'
                                      : 'bg-white'
                                  }`}
                                >
                                  <div className="text-[11px] font-black uppercase tracking-wide text-slate-900">
                                    {branchItem.label}
                                  </div>
                                  <div className="mt-1 text-[11px] font-bold text-slate-400">
                                    {branchItem.detail}
                                  </div>
                                </button>
                              ))}
                            </div>
                          )}
                        </>
                      ) : item.integrationItems ? (
                        <>
                          <button
                            ref={integrationsMenuButtonRef}
                            type="button"
                            onClick={() => {
                              if (
                                typeof window !== 'undefined' &&
                                window.innerWidth < 1024
                              ) {
                                setIntegrationsMenuOpen((open) => !open);
                                return;
                              }

                              openIntegrationsMenu();
                            }}
                            className={`relative flex min-w-[104px] flex-col items-center justify-center gap-1 px-3 py-2.5 text-[10px] font-black uppercase tracking-wide transition lg:min-w-[124px] lg:px-4 ${
                              isActive
                                ? 'bg-blue-500/20 text-white'
                                : 'text-blue-100/65 hover:bg-white/5 hover:text-white'
                            }`}
                          >
                            <span
                              className={`flex h-7 w-7 items-center justify-center rounded-lg transition ${
                                isActive ? 'bg-blue-500 text-white' : 'bg-white/5'
                              }`}
                            >
                              {navIcon(item.id)}
                            </span>

                            <span className="flex items-center gap-1 whitespace-nowrap">
                              Entegrasyonlar
                              <svg
                                className={`h-2.5 w-2.5 opacity-60 transition-transform ${
                                  integrationsMenuOpen ? 'rotate-180' : ''
                                }`}
                                fill="none"
                                stroke="currentColor"
                                viewBox="0 0 24 24"
                              >
                                <path
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  strokeWidth={2}
                                  d="M19 9l-7 7-7-7"
                                />
                              </svg>
                            </span>

                            {isActive && (
                              <span className="absolute inset-x-2 bottom-0 h-[3px] rounded-t-full bg-gradient-to-r from-blue-400 via-cyan-300 to-fuchsia-400" />
                            )}
                          </button>

                          {integrationsMenuOpen && (
                            <div
                              className="fixed z-[99999] hidden overflow-hidden rounded-xl border border-slate-200 bg-white py-1 shadow-[0_18px_45px_rgba(15,23,42,0.22)] ring-1 ring-black/5 lg:flex lg:flex-col"
                              style={{
                                left: integrationsMenuPos.left,
                                top: integrationsMenuPos.top,
                                width: integrationsMenuPos.width,
                              }}
                            >
                              <div className="border-b border-slate-200 bg-slate-50/90 px-4 py-3">
                                <div className="text-[10px] font-black uppercase tracking-[0.18em] text-slate-400">
                                  CNETMOBİL
                                </div>
                                <div className="mt-0.5 text-[11px] font-black text-slate-900">
                                  Entegrasyonlar
                                </div>
                                <div className="mt-1 text-[10px] font-bold text-slate-400">
                                  Satış kanalı seç
                                </div>
                              </div>

                              {item.integrationItems.map((integrationItem: any) => {
                                const integrationActive =
                                  integrationItem.enabled &&
                                  appMode === integrationItem.id;

                                return (
                                  <button
                                    type="button"
                                    key={integrationItem.id}
                                    disabled={!integrationItem.enabled}
                                    onClick={() => {
                                      if (!integrationItem.enabled) {
                                        return;
                                      }

                                      setAppMode(
                                        integrationItem.id as
                                          | 'merkez'
                                          | 'online'
                                          | 'ikas'
                                          | 'idefix'
                                          | 'hepsiburada'
                                          | 'garantili'
                                      );
                                      setStep(1);
                                      resetSelection();
                                      setIntegrationsMenuOpen(false);
                                    }}
                                    className={`group/sub flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-3 text-left transition last:border-b-0 ${
                                      !integrationItem.enabled
                                        ? 'cursor-not-allowed bg-slate-50/70 opacity-60'
                                        : integrationActive
                                        ? 'bg-blue-50'
                                        : 'bg-white hover:bg-slate-50'
                                    }`}
                                  >
                                    <div className="min-w-0">
                                      <div
                                        className={`text-[10px] font-black uppercase tracking-wide ${
                                          integrationActive
                                            ? 'text-blue-700'
                                            : integrationItem.enabled
                                            ? 'text-slate-800 group-hover/sub:text-blue-700'
                                            : 'text-slate-500'
                                        }`}
                                      >
                                        {integrationItem.label}
                                      </div>

                                      <div className="mt-0.5 truncate text-[10px] font-bold text-slate-400">
                                        {integrationItem.detail}
                                      </div>
                                    </div>

                                    {integrationItem.badge && (
                                      <span
                                        className={`shrink-0 rounded-full px-2 py-1 text-[10px] font-black uppercase tracking-wide ${
                                          integrationItem.badge === 'AKTİF'
                                            ? 'bg-emerald-100 text-emerald-700'
                                            : integrationItem.badge === 'KURULUM'
                                            ? 'bg-amber-100 text-amber-700'
                                            : 'bg-blue-100 text-blue-700'
                                        }`}
                                      >
                                        {integrationItem.badge}
                                      </span>
                                    )}
                                  </button>
                                );
                              })}
                            </div>
                          )}

                          {integrationsMenuOpen && (
                            <div className="fixed left-4 right-4 top-[132px] z-[9999] flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl lg:hidden">
                              <div className="border-b border-slate-200 bg-slate-50 px-5 py-3">
                                <div className="text-[11px] font-black uppercase tracking-[0.18em] text-slate-500">
                                  Entegrasyonlar
                                </div>
                                <div className="mt-1 text-[11px] font-bold text-slate-400">
                                  Satış kanalı seç
                                </div>
                              </div>

                              {item.integrationItems.map((integrationItem: any) => (
                                <button
                                  key={integrationItem.id}
                                  type="button"
                                  disabled={!integrationItem.enabled}
                                  onClick={() => {
                                    if (!integrationItem.enabled) {
                                      return;
                                    }

                                    setAppMode(
                                      integrationItem.id as
                                        | 'merkez'
                                        | 'online'
                                        | 'ikas'
                                          | 'idefix'
                                          | 'hepsiburada'
                                          | 'garantili'
                                    );
                                    setStep(1);
                                    resetSelection();
                                    setIntegrationsMenuOpen(false);
                                  }}
                                  className={`flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4 text-left last:border-0 ${
                                    !integrationItem.enabled
                                      ? 'cursor-not-allowed bg-slate-50 opacity-60'
                                      : appMode === integrationItem.id
                                      ? 'bg-blue-50'
                                      : 'bg-white'
                                  }`}
                                >
                                  <div>
                                    <div className="text-[11px] font-black uppercase tracking-wide text-slate-900">
                                      {integrationItem.label}
                                    </div>
                                    <div className="mt-1 text-[11px] font-bold text-slate-400">
                                      {integrationItem.detail}
                                    </div>
                                  </div>

                                  {integrationItem.badge && (
                                    <span
                                      className={`shrink-0 rounded-full px-2 py-1 text-[10px] font-black uppercase tracking-wide ${
                                        integrationItem.badge === 'AKTİF'
                                          ? 'bg-emerald-100 text-emerald-700'
                                          : integrationItem.badge === 'KURULUM'
                                          ? 'bg-amber-100 text-amber-700'
                                          : 'bg-blue-100 text-blue-700'
                                      }`}
                                    >
                                      {integrationItem.badge}
                                    </span>
                                  )}
                                </button>
                              ))}
                            </div>
                          )}
                        </>
                      ) : item.subItems && subMenuConfig ? (
                        <>
                          <button
                            ref={subMenuConfig.buttonRef}
                            type="button"
                            onClick={() => {
                              if (typeof window !== 'undefined' && window.innerWidth < 1024) {
                                subMenuConfig.setOpen((open: boolean) => !open);
                                return;
                              }

                              subMenuConfig.openMenu();
                            }}
                            className={`relative flex min-w-[92px] flex-col items-center justify-center gap-1 px-3 py-2.5 text-[10px] font-black uppercase tracking-wide transition lg:min-w-[108px] lg:px-4 ${
                              isActive
                                ? 'bg-blue-500/20 text-white'
                                : 'text-blue-100/65 hover:bg-white/5 hover:text-white'
                            }`}
                          >
                            <span
                              className={`flex h-7 w-7 items-center justify-center rounded-lg transition ${
                                isActive ? 'bg-blue-500 text-white' : 'bg-white/5'
                              }`}
                            >
                              {navIcon(item.id)}
                            </span>

                            <span className="flex items-center gap-1 whitespace-nowrap">
                              {item.label}
                              <svg
                                className={`h-2.5 w-2.5 opacity-60 transition-transform ${
                                  subMenuConfig.open ? 'rotate-180' : ''
                                }`}
                                fill="none"
                                stroke="currentColor"
                                viewBox="0 0 24 24"
                              >
                                <path
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  strokeWidth={2}
                                  d="M19 9l-7 7-7-7"
                                />
                              </svg>
                            </span>

                            {isActive && (
                              <span className="absolute inset-x-2 bottom-0 h-[3px] rounded-t-full bg-gradient-to-r from-blue-400 via-cyan-300 to-fuchsia-400" />
                            )}
                          </button>

                          {subMenuConfig.open && (
                            <div
                              className="fixed z-[99999] hidden overflow-hidden rounded-lg border border-slate-200 bg-white py-1 shadow-[0_14px_35px_rgba(15,23,42,0.18)] ring-1 ring-black/5 lg:flex lg:flex-col"
                              style={{
                                left: subMenuConfig.pos.left,
                                top: subMenuConfig.pos.top,
                                width: subMenuConfig.pos.width,
                              }}
                            >
                              <div className="border-b border-slate-200 bg-slate-50/80 px-4 py-3">
                                <div className="text-[10px] font-black uppercase tracking-[0.18em] text-slate-400">
                                  {item.dropdownTitle || item.label}
                                </div>
                                <div className="mt-0.5 text-[11px] font-black text-slate-900">
                                  Liste Seç
                                </div>
                              </div>

                              {item.subItems.map((sub: any) => (
                                <button
                                  type="button"
                                  key={sub.id}
                                  onClick={() => {
                                    setAppMode(sub.id as any);
                                    setStep(1);
                                    resetSelection();
                                    subMenuConfig.setOpen(false);
                                  }}
                                  className={`group/sub flex items-center justify-between border-b border-slate-100 px-4 py-3 text-left text-[10px] font-black uppercase tracking-wide transition last:border-b-0 ${
                                    appMode === sub.id
                                      ? 'bg-blue-50 text-blue-700'
                                      : 'bg-white text-slate-800 hover:bg-slate-50 hover:text-blue-700'
                                  }`}
                                >
                                  <span>{sub.label}</span>
                                  <span
                                    className={`flex h-6 w-6 items-center justify-center rounded-full text-[10px] font-black transition ${
                                      appMode === sub.id
                                        ? 'bg-blue-600 text-white'
                                        : 'bg-slate-100 text-slate-500 group-hover/sub:bg-blue-600 group-hover/sub:text-white'
                                    }`}
                                  >
                                    {appMode === sub.id ? '✓' : '→'}
                                  </span>
                                </button>
                              ))}
                            </div>
                          )}

                          {subMenuConfig.open && (
                            <div className="fixed left-4 right-4 top-[132px] z-[9999] flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl lg:hidden">
                              {item.subItems.map((sub: any) => (
                                <button
                                  key={sub.id}
                                  onClick={() => {
                                    setAppMode(sub.id as any);
                                    setStep(1);
                                    resetSelection();
                                    subMenuConfig.setOpen(false);
                                  }}
                                  className={`border-b border-slate-100 px-5 py-4 text-left text-[11px] font-black uppercase tracking-wider last:border-0 ${
                                    appMode === sub.id
                                      ? 'bg-blue-50 text-blue-700'
                                      : 'bg-white text-slate-900'
                                  }`}
                                >
                                  {sub.label}
                                </button>
                              ))}
                            </div>
                          )}
                        </>
                      ) : (
                        <button
                          onClick={() => {
                            setAppMode(item.id as any);
                            setStep(1);
                            resetSelection();
                          }}
                          className={`relative flex min-w-[92px] flex-col items-center justify-center gap-1 px-3 py-2.5 text-[10px] font-black uppercase tracking-wide transition lg:min-w-[108px] lg:px-4 ${
                            isActive
                              ? 'bg-blue-500/20 text-white'
                              : 'text-blue-100/65 hover:bg-white/5 hover:text-white'
                          }`}
                        >
                          <span
                            className={`flex h-7 w-7 items-center justify-center rounded-lg transition ${
                              isActive ? 'bg-blue-500 text-white' : 'bg-white/5'
                            }`}
                          >
                            {navIcon(item.id)}
                          </span>

                          <span className="whitespace-nowrap">{item.label}</span>

                          {isActive && (
                            <span className="absolute inset-x-2 bottom-0 h-[3px] rounded-t-full bg-gradient-to-r from-blue-400 via-cyan-300 to-fuchsia-400" />
                          )}
                        </button>
                      )}
                    </div>
                  );
                })}

            {step === 99 && (
              <div className="flex min-h-[52px] items-center px-4 text-[11px] font-black uppercase tracking-[0.18em] text-blue-200">
                Yönetici Paneli
              </div>
            )}
          </div>
        </div>
      </header>

      {/* =========================================================
          MOBİL MENÜ DRAWER
          Desktop navbar aynen kalır; bu alan sadece < 1024px görünür.
          ========================================================= */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-[100000] lg:hidden print:hidden">
          <button
            type="button"
            aria-label="Menüyü kapat"
            onClick={() => setMobileMenuOpen(false)}
            className="absolute inset-0 bg-slate-950/55 backdrop-blur-[2px]"
          />

          <aside className="absolute inset-y-0 left-0 flex w-[88%] max-w-[360px] flex-col overflow-hidden bg-white shadow-2xl animate-in slide-in-from-left duration-200">
            <div className="shrink-0 border-b border-slate-200 bg-gradient-to-br from-[#0f2748] via-[#174a7e] to-[#0f2748] px-5 pb-5 pt-5 text-white">
              <div className="flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    resetAll();
                    setAppMode('ana_sayfa');
                  }}
                  className="flex min-w-0 items-center gap-3 text-left"
                >
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white/10 ring-1 ring-white/15">
                    <span className="text-xs font-black">{isZumay ? 'CP' : 'CM'}</span>
                  </div>
                  <div className="min-w-0">
                    <div className="truncate text-lg font-black tracking-tight">
                      Cnet<span className="text-blue-300">mobil</span>
                      {isZumay && (
                        <span className="ml-1.5 text-[11px] uppercase tracking-[0.15em] text-blue-200">
                          Partner
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 truncate text-[11px] font-bold uppercase tracking-[0.15em] text-blue-100/60">
                      {visibleBranchName}
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  className="mobile-touch-target flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/10 text-white/80"
                  aria-label="Kapat"
                >
                  <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>

              {(isAdmin || isMasterAccess) && (
                <div className="mt-4">
                  <label className="mb-1.5 block text-[11px] font-black uppercase tracking-[0.2em] text-blue-100/60">
                    Mağaza Değiştir
                  </label>
                  <select
                    value={selectedBranch}
                    onChange={(e) => setSelectedBranch(e.target.value)}
                    className="h-11 w-full cursor-pointer rounded-xl border border-white/15 bg-white/10 px-3 text-sm font-black text-white outline-none"
                  >
                    {branches.map((b) => (
                      <option key={b.name} value={b.name} className="text-slate-900">
                        {b.name === PARTNER_BRANCH_KEY ? PARTNER_DISPLAY_NAME : b.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <div className="custom-scrollbar flex-1 overflow-y-auto px-3 py-4">
              {!isZumay && step < 99 && (
                <section className="mb-5">
                  <div className="mb-2 px-2 text-[11px] font-black uppercase tracking-[0.2em] text-slate-400">
                    Hızlı Araçlar
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        setIsInstallmentModalOpen(true);
                      }}
                      className="flex min-h-[68px] items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-3 text-left transition active:scale-[0.98]"
                    >
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-500 text-white">
                        <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z" />
                        </svg>
                      </span>
                      <span className="min-w-0">
                        <span className="block text-[11px] font-black text-amber-800">TAKSİT</span>
                        <span className="mt-0.5 block text-[11px] font-semibold text-amber-700/70">Hesapla</span>
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        setIsKaskoModalOpen(true);
                      }}
                      className="flex min-h-[68px] items-center gap-3 rounded-2xl border border-violet-200 bg-violet-50 px-3 text-left transition active:scale-[0.98]"
                    >
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-violet-600 text-white">
                        <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
                        </svg>
                      </span>
                      <span className="min-w-0">
                        <span className="block text-[11px] font-black text-violet-800">KASKO</span>
                        <span className="mt-0.5 block text-[11px] font-semibold text-violet-700/70">Hesapla</span>
                      </span>
                    </button>
                  </div>
                </section>
              )}

              {step === 99 ? (
                <div className="rounded-2xl border border-blue-100 bg-blue-50 p-4">
                  <div className="text-[10px] font-black uppercase tracking-[0.18em] text-blue-600">
                    Yönetici Paneli
                  </div>
                  <p className="mt-2 text-xs font-semibold leading-5 text-slate-600">
                    Normal menüye dönmek için aşağıdaki butonu kullanın.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setStep(1);
                      setMobileMenuOpen(false);
                    }}
                    className="mt-4 h-11 w-full rounded-xl bg-blue-600 text-xs font-black text-white"
                  >
                    NORMAL PANELE DÖN
                  </button>
                </div>
              ) : (
                <div className="space-y-5">
                  {visibleMenuGroups.map((group: any) => {
                    const visibleItems = group.items.filter((item: any) => item.visible);
                    if (!visibleItems.length) return null;

                    return (
                      <section key={group.title}>
                        <div className="mb-2 px-2 text-[11px] font-black uppercase tracking-[0.2em] text-slate-400">
                          {group.title}
                        </div>

                        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
                          {visibleItems.map((item: any) => {
                            if (item.integrationItems) {
                              return (
                                <div key={item.id} className="border-b border-slate-100 last:border-0">
                                  <div className="flex items-center gap-3 bg-slate-50 px-4 py-3 text-xs font-black text-slate-800">
                                    <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
                                      {navIcon(item.id)}
                                    </span>
                                    <span>{item.label}</span>
                                  </div>

                                  <div>
                                    {item.integrationItems
                                      .filter((sub: any) => sub.enabled)
                                      .map((sub: any) => (
                                        <button
                                          type="button"
                                          key={sub.id}
                                          onClick={() => {
                                            setAppMode(sub.id as any);
                                            setStep(1);
                                            resetSelection();
                                            setMobileMenuOpen(false);
                                          }}
                                          className={`flex min-h-[52px] w-full items-center justify-between gap-3 border-t border-slate-100 px-4 py-3 text-left ${
                                            appMode === sub.id ? 'bg-blue-50' : 'bg-white'
                                          }`}
                                        >
                                          <div className="min-w-0">
                                            <div className={`text-xs font-black ${appMode === sub.id ? 'text-blue-700' : 'text-slate-800'}`}>
                                              {sub.label}
                                            </div>
                                            <div className="mt-0.5 truncate text-[11px] font-semibold text-slate-400">
                                              {sub.detail}
                                            </div>
                                          </div>
                                          <span className="shrink-0 text-slate-300">→</span>
                                        </button>
                                      ))}
                                  </div>
                                </div>
                              );
                            }

                            if (item.branchItems) {
                              return (
                                <div key={item.id} className="border-b border-slate-100 last:border-0">
                                  <div className="flex items-center gap-3 bg-slate-50 px-4 py-3 text-xs font-black text-slate-800">
                                    <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
                                      {navIcon(item.id)}
                                    </span>
                                    <span>Cihaz Talep</span>
                                  </div>

                                  {item.branchItems.map((branchItem: any) => {
                                    const branchActive =
                                      appMode === 'cihaz_talep' &&
                                      cihazTalepSourceBranch === branchItem.code;

                                    return (
                                      <button
                                        type="button"
                                        key={branchItem.code}
                                        onClick={() => {
                                          setCihazTalepSourceBranch(branchItem.code);
                                          setAppMode('cihaz_talep');
                                          setStep(1);
                                          resetSelection();
                                          setMobileMenuOpen(false);
                                        }}
                                        className={`flex min-h-[52px] w-full items-center justify-between border-t border-slate-100 px-4 py-3 text-left ${
                                          branchActive ? 'bg-blue-50 text-blue-700' : 'bg-white text-slate-800'
                                        }`}
                                      >
                                        <div>
                                          <div className="text-xs font-black">{branchItem.label}</div>
                                          <div className="mt-0.5 text-[11px] font-semibold text-slate-400">
                                            {branchItem.detail}
                                          </div>
                                        </div>
                                        <span className="text-slate-300">→</span>
                                      </button>
                                    );
                                  })}
                                </div>
                              );
                            }

                            if (item.subItems) {
                              return (
                                <div key={item.id} className="border-b border-slate-100 last:border-0">
                                  <div className="flex items-center gap-3 bg-slate-50 px-4 py-3 text-xs font-black text-slate-800">
                                    <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
                                      {navIcon(item.id)}
                                    </span>
                                    <span>{item.label}</span>
                                  </div>

                                  {item.subItems.map((sub: any) => (
                                    <button
                                      type="button"
                                      key={sub.id}
                                      onClick={() => {
                                        setAppMode(sub.id as any);
                                        setStep(1);
                                        resetSelection();
                                        setMobileMenuOpen(false);
                                      }}
                                      className={`flex min-h-[52px] w-full items-center justify-between border-t border-slate-100 px-4 py-3 text-left text-xs font-black ${
                                        appMode === sub.id ? 'bg-blue-50 text-blue-700' : 'bg-white text-slate-800'
                                      }`}
                                    >
                                      <span>{sub.label}</span>
                                      <span className="text-slate-300">→</span>
                                    </button>
                                  ))}
                                </div>
                              );
                            }

                            return (
                              <button
                                type="button"
                                key={item.id}
                                onClick={() => {
                                  setAppMode(item.id as any);
                                  setStep(1);
                                  resetSelection();
                                  setMobileMenuOpen(false);
                                }}
                                className={`flex min-h-[56px] w-full items-center justify-between gap-3 border-b border-slate-100 px-4 py-3 text-left last:border-0 ${
                                  appMode === item.id ? 'bg-blue-50 text-blue-700' : 'bg-white text-slate-800'
                                }`}
                              >
                                <div className="flex min-w-0 items-center gap-3">
                                  <span
                                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                                      appMode === item.id
                                        ? 'bg-blue-600 text-white'
                                        : 'bg-slate-100 text-slate-500'
                                    }`}
                                  >
                                    {navIcon(item.id)}
                                  </span>
                                  <span className="truncate text-xs font-black">{item.label}</span>
                                </div>
                                <span className="text-slate-300">→</span>
                              </button>
                            );
                          })}
                        </div>
                      </section>
                    );
                  })}

                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => {
                        setStep(99);
                        setMobileMenuOpen(false);
                      }}
                      className="flex min-h-[54px] w-full items-center justify-between rounded-2xl border border-violet-200 bg-violet-50 px-4 text-left text-xs font-black text-violet-700"
                    >
                      <span>Yönetici Paneli</span>
                      <span>→</span>
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="cnet-mobile-bottom-safe shrink-0 border-t border-slate-200 bg-white p-3">
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  handleLogout();
                }}
                className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-rose-50 text-xs font-black text-rose-600"
              >
                <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
                </svg>
                ÇIKIŞ YAP
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* =========================================================
          MOBİL ALT MENÜ
          Parmakla tek elle erişim için sabit 4/5 ana aksiyon
          ========================================================= */}
      {!isAuctionOnlyUser && step < 99 && !isInstallmentModalOpen && !isKaskoModalOpen && (
        <nav
          className="cnet-mobile-bottom-safe fixed inset-x-0 bottom-0 z-[9990] border-t border-slate-200 bg-white/95 px-2 pt-1.5 shadow-[0_-10px_30px_rgba(15,23,42,0.08)] backdrop-blur-xl lg:hidden print:hidden"
        >
          <div className={`mx-auto grid max-w-lg ${isZumay ? 'grid-cols-4' : 'grid-cols-5'} gap-1`}>
            <button
              type="button"
              onClick={() => {
                if (isAuctionOnlyUser) {
                  setAppMode('ihale');
                  setStep(1);
                  return;
                }

                resetAll();
                setAppMode('ana_sayfa');
              }}
              className={`flex min-h-[54px] flex-col items-center justify-center gap-1 rounded-xl px-1 text-[11px] font-black ${
                appMode === 'ana_sayfa' ? 'text-blue-600' : 'text-slate-500'
              }`}
            >
              <span className={appMode === 'ana_sayfa' ? 'text-blue-600' : 'text-slate-400'}>
                {navIcon('ana_sayfa')}
              </span>
              <span>Ana Sayfa</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setAppMode('alim');
                setStep(1);
                resetSelection();
              }}
              className={`flex min-h-[54px] flex-col items-center justify-center gap-1 rounded-xl px-1 text-[11px] font-black ${
                appMode === 'alim' ? 'text-blue-600' : 'text-slate-500'
              }`}
            >
              <span className={appMode === 'alim' ? 'text-blue-600' : 'text-slate-400'}>
                {navIcon('alim')}
              </span>
              <span>Cihaz Alım</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setAppMode('dis_kanal');
                setStep(1);
                resetSelection();
              }}
              className={`flex min-h-[54px] flex-col items-center justify-center gap-1 rounded-xl px-1 text-[11px] font-black ${
                appMode === 'dis_kanal' ? 'text-blue-600' : 'text-slate-500'
              }`}
            >
              <span className={appMode === 'dis_kanal' ? 'text-blue-600' : 'text-slate-400'}>
                {navIcon('dis_kanal')}
              </span>
              <span>Dış Kanal</span>
            </button>

            {!isZumay && (
              <button
                type="button"
                onClick={() => {
                  if (selectedBranch === 'VODAFONE KANALI') {
                    setAppMode('imei_list');
                  } else {
                    setAppMode('cep_tablet');
                  }
                  setStep(1);
                  resetSelection();
                }}
                className={`flex min-h-[54px] flex-col items-center justify-center gap-1 rounded-xl px-1 text-[11px] font-black ${
                  (selectedBranch === 'VODAFONE KANALI' && appMode === 'imei_list') ||
                  (selectedBranch !== 'VODAFONE KANALI' && appMode === 'cep_tablet')
                    ? 'text-blue-600'
                    : 'text-slate-500'
                }`}
              >
                <span className="text-slate-400">
                  {navIcon(selectedBranch === 'VODAFONE KANALI' ? 'imei_list' : 'cep_tablet')}
                </span>
                <span>{selectedBranch === 'VODAFONE KANALI' ? 'Depo' : 'Fiyatlar'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="flex min-h-[54px] flex-col items-center justify-center gap-1 rounded-xl px-1 text-[11px] font-black text-slate-500"
            >
              <svg className="h-4 w-4 text-slate-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <circle cx="5" cy="12" r="1.5" fill="currentColor" stroke="none" />
                <circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none" />
                <circle cx="19" cy="12" r="1.5" fill="currentColor" stroke="none" />
              </svg>
              <span>Daha Fazla</span>
            </button>
          </div>
        </nav>
      )}

      {/* ANA İÇERİK ALANI */}
      <div className="relative flex w-full min-w-0 flex-1 flex-col overflow-x-hidden">
        <main
          className={`mobile-content-shell mx-auto w-full min-w-0 print:hidden ${
            (appMode === 'cihaz_talep' ||
              appMode === 'online' ||
              appMode === 'merkez' ||
              appMode === 'ikas' ||
              appMode === 'idefix' ||
              appMode === 'hepsiburada' ||
              appMode === 'garantili' ||
              appMode === 'stok_rapor' ||
              appMode === 'faturalar' ||
              appMode === 'stok_sayim' ||
              appMode === 'n11_yeni' ||
              appMode === 'paratika' ||
              appMode === 'ihale' ||
              appMode === 'tedarik') &&
            step < 99
              ? 'max-w-[1900px] p-3 sm:p-4 lg:p-5'
              : 'max-w-[1600px] p-4 sm:p-6 lg:p-10'
          }`}
        >
 
          {appMode === 'ana_sayfa' && step < 99 ? (
              isZumay ? (
                 <div className="animate-in fade-in duration-500">
                    {/* CNETMOBIL PARTNER HERO */}
                    <section className="overflow-hidden rounded-[22px] border border-blue-100 bg-white shadow-sm">
                      <img
                        src="/partner-hero.png"
                        alt="CNETMOBIL Partner"
                        className="block h-[150px] w-full object-cover object-left sm:h-auto sm:object-center"
                      />
                    </section>

                    {/* HIZLI İŞLEMLER - mevcut Zumay yetkileri korunur */}
                    <section className="mt-7">
                      <div className="mb-4 flex items-center justify-between gap-4">
                        <div>
                          <div className="text-[10px] font-black uppercase tracking-[0.22em] text-blue-600">
                            CNETMOBIL PARTNER
                          </div>
                          <h2 className="mt-1 text-2xl font-black tracking-tight text-slate-900 sm:text-3xl">
                            Hızlı İşlemler
                          </h2>
                        </div>

                        <div className="hidden rounded-full border border-blue-100 bg-blue-50 px-4 py-2 text-[10px] font-black uppercase tracking-wider text-blue-700 sm:block">
                          Partner Bayi Ekranı
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                        <button
                          type="button"
                          onClick={() => {
                            setAppMode('alim');
                            setStep(1);
                            resetSelection();
                          }}
                          className="group flex min-h-[142px] items-center gap-5 rounded-[22px] border border-slate-200 bg-white p-5 text-left shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-blue-200 hover:shadow-lg active:scale-[0.99] sm:p-6"
                        >
                          <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-blue-50 text-blue-600 ring-1 ring-blue-100 transition group-hover:bg-blue-600 group-hover:text-white">
                            <svg className="h-8 w-8" fill="none" stroke="currentColor" strokeWidth="1.9" viewBox="0 0 24 24">
                              <rect x="7" y="2.5" width="10" height="19" rx="2.2" />
                              <path strokeLinecap="round" d="M10 5.5h4M11 18.5h2" />
                            </svg>
                          </div>

                          <div className="min-w-0 flex-1">
                            <div className="text-lg font-black text-slate-900 sm:text-xl">
                              Cihaz Alımı
                            </div>
                            <p className="mt-1 text-sm font-medium leading-5 text-slate-500">
                              Müşteri cihazını değerlendirin, teklif oluşturun ve alım işlemini tamamlayın.
                            </p>
                          </div>

                          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-slate-50 text-slate-500 transition group-hover:bg-blue-50 group-hover:text-blue-600">
                            <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                            </svg>
                          </div>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setAppMode('dis_kanal');
                            setStep(1);
                            resetSelection();
                          }}
                          className="group flex min-h-[142px] items-center gap-5 rounded-[22px] border border-slate-200 bg-white p-5 text-left shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-blue-200 hover:shadow-lg active:scale-[0.99] sm:p-6"
                        >
                          <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-violet-50 text-violet-600 ring-1 ring-violet-100 transition group-hover:bg-violet-600 group-hover:text-white">
                            <svg className="h-8 w-8" fill="none" stroke="currentColor" strokeWidth="1.9" viewBox="0 0 24 24">
                              <circle cx="12" cy="5" r="2.2" />
                              <circle cx="6" cy="18" r="2.2" />
                              <circle cx="18" cy="18" r="2.2" />
                              <path strokeLinecap="round" strokeLinejoin="round" d="M12 7.2v4M12 11.2H6v4.6M12 11.2h6v4.6" />
                            </svg>
                          </div>

                          <div className="min-w-0 flex-1">
                            <div className="text-lg font-black text-slate-900 sm:text-xl">
                              Dış Kanal Listesi
                            </div>
                            <p className="mt-1 text-sm font-medium leading-5 text-slate-500">
                              Güncel dış kanal satın alma listesini hızlıca görüntüleyin.
                            </p>
                          </div>

                          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-slate-50 text-slate-500 transition group-hover:bg-violet-50 group-hover:text-violet-600">
                            <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                            </svg>
                          </div>
                        </button>
                      </div>

                    </section>
                 </div>
              ) : (
                 <AnaSayfa selectedBranch={selectedBranch} setAppMode={setAppMode} config={config} gidisatData={magazaGidisatData} personelData={personelData} hedeflerData={hedeflerData} isAdmin={Boolean(isAdmin)} />
              )
          ) : appMode === 'merkez' && step < 99 && isSuperAdminUser ? (
            <Merkez />
          ) : appMode === 'online' && step < 99 && isSuperAdminUser ? (
            <Online />
          ) : appMode === 'ikas' && step < 99 && isSuperAdminUser ? (
            <Ikas />
          ) : appMode === 'idefix' && step < 99 && isSuperAdminUser ? (
            <Idefix />
          ) : appMode === 'hepsiburada' && step < 99 && isSuperAdminUser ? (
            <Hepsiburada />
          ) : appMode === 'garantili' && step < 99 && isSuperAdminUser ? (
            <Garantili />
          ) : appMode === 'n11_yeni' && step < 99 && isAdmin ? (
            <N11Yeni />
          ) : appMode === 'stok_rapor' && step < 99 && isAdmin ? (
            <StokRapor />
          ) : appMode === 'faturalar' && step < 99 && isAdmin ? (
            <Faturalar />
          ) : appMode === 'stok_sayim' && step < 99 && isAdmin ? (
            <StokSayim />
          ) : appMode === 'paratika' && step < 99 && !isZumay ? (
            <Paratika />
          ) : appMode === 'imei_list' && step < 99 ? (
            <Depo />

          ) :

          appMode === 'kampanya_sifir' && step < 99 ? (
            <KampanyaliSifir data={cepTabletData} />
          ) :

          appMode === 'thh' && step < 99 && isMasterAccess ? (
            <div className="w-full max-w-[1500px] mx-auto space-y-6 animate-in fade-in duration-500">
              
              <div className="bg-white rounded-[24px] shadow-sm border border-slate-200 overflow-hidden">
                <div className="flex items-center justify-between px-8 py-5 border-b border-slate-100">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-full bg-indigo-600 text-white flex items-center justify-center">
                      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 13h6m-3-3v6m5 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" /></svg>
                    </div>
                    <div>
                      <h2 className="text-base font-black text-slate-800 uppercase tracking-widest">{thhForm.rowIndex ? 'DOSYAYI DÜZENLE' : 'YENİ DOSYA EKLE'}</h2>
                      <p className="text-[10px] text-slate-400 font-bold tracking-widest uppercase">Tüketici başvurusu bilgilerini eksiksiz doldurunuz.</p>
                    </div>
                  </div>
                  {thhForm.rowIndex && (
                    <button onClick={handleClearThhForm} className="text-slate-400 hover:text-red-500 transition-colors btn-click flex items-center gap-2 text-xs font-black bg-slate-50 px-4 py-2 rounded-lg">
                      İPTAL ET
                    </button>
                  )}
                </div>

                <div className="p-8 pb-4">
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
                    {[
                      { key: 'adSoyad', label: 'TÜKETİCİ AD-SOYAD', holder: 'Ad soyad giriniz' },
                      { key: 'musteriTelefon', label: 'MÜŞTERİ TELEFONU', holder: '5XX XXX XX XX' },
                      { key: 'basvuruTarihi', label: 'BAŞVURU TARİHİ', holder: 'gg.aa.yyyy', type: 'date' },
                      { key: 'sayi', label: 'SAYI', holder: 'Sayı giriniz' },
                      { key: 'konu', label: 'KONU', holder: 'Konu giriniz' },
                      { key: 'kepAdresi', label: 'KEP ADRESİ', holder: 'ornek@hs01.kep.tr' },
                      { key: 'markaModel', label: 'MARKA-MODEL', holder: 'Marka - Model' },
                      { key: 'imeiNo', label: 'İMEİ NO', holder: 'İmei numarasını giriniz' },
                      { key: 'faturaNo', label: 'FATURA NO', holder: 'Fatura numarası' },
                      { key: 'faturaTutari', label: 'FATURA TUTARI', holder: '0,00 ₺' },
                      { key: 'alisBilgileri', label: 'ALIŞ BİLGİLERİ', holder: 'Alış bilgilerini giriniz' },
                      { key: 'durumu', label: 'DURUMU', type: 'select', opts: ['Evraklar Yüklendi'] },
                      { key: 'durumu2', label: 'DURUMU 2', type: 'select', opts: ['Savunma Bekliyor'] },
                      { key: 'durumu3', label: 'DURUMU 3', type: 'select', opts: ['Savunma Geldi'] },
                      { key: 'durumu4', label: 'DURUMU 4', type: 'select', opts: ['Savunma Yüklendi'] },
                      { key: 'sonuc', label: 'SONUÇ', type: 'select', opts: ['Tüketici Talebinin Kabulüne', 'Tüketici Talebinin Reddine'] },
                      { key: 'ucretIadesi', label: 'İADE/DEĞİŞİM/ONARIM/RED', type: 'select', opts: ['Ücret İadesi', 'Değişim', 'Onarım', 'RED'] },
                      { key: 'sonuc2', label: 'SONUÇ 2', type: 'select', opts: ['Ödeme Yapıldı', 'Değişim Yapıldı', 'Ödeme Reddedildi'] }
                    ].map((field) => (
                      <div key={field.key} className="flex flex-col gap-1.5">
                        <label className="text-[10px] font-black text-slate-700 tracking-wider ml-1">{field.label}</label>
                        {field.type === 'select' ? (
                          <select 
                            className="w-full px-4 py-3 bg-white border border-slate-200 rounded-xl outline-none text-xs font-bold text-slate-700 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-50 transition-all cursor-pointer shadow-sm"
                            value={(thhForm as any)[field.key]} 
                            onChange={(e) => setThhForm({...thhForm, [field.key]: e.target.value})}
                          >
                            <option value="">Seçiniz...</option>
                            {field.opts?.map(o => <option key={o} value={o}>{o}</option>)}
                          </select>
                        ) : (
                          <input 
                            type={field.type || 'text'}
                            placeholder={field.holder}
                            className="w-full px-4 py-3 bg-white border border-slate-200 rounded-xl outline-none text-xs font-bold text-slate-700 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-50 transition-all placeholder-slate-300 shadow-sm"
                            value={(thhForm as any)[field.key]} 
                            onChange={(e) => setThhForm({...thhForm, [field.key]: e.target.value})}
                          />
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                <div className="p-4 bg-white border-t border-slate-100 flex flex-col md:flex-row justify-between items-center gap-4">
                  <div className="flex items-center gap-3 bg-indigo-50 text-indigo-800 px-4 py-3 rounded-xl flex-1 max-w-2xl border border-indigo-100">
                     <div className="w-6 h-6 rounded-full bg-indigo-600 text-white flex items-center justify-center font-black text-xs shrink-0">i</div>
                     <div>
                       <p className="text-[10px] font-black tracking-widest uppercase mb-0.5">BİLGİLENDİRME</p>
                       <p className="text-xs font-medium opacity-90">Tüm alanların doğru ve eksiksiz doldurulması sürecin takibi açısından önemlidir.</p>
                     </div>
                  </div>
                  
                  <div className="flex gap-2 w-full md:w-auto">
                    {thhForm.rowIndex && (
                      <button onClick={handleDeleteThh} disabled={thhSaving} className="bg-red-50 text-red-600 hover:bg-red-500 hover:text-white px-6 py-3 rounded-xl font-black text-[11px] tracking-widest uppercase transition-all shadow-sm btn-click disabled:opacity-50">
                         SİL
                      </button>
                    )}
                    <button onClick={thhForm.rowIndex ? handleUpdateThh : handleSaveThh} disabled={thhSaving} className="bg-indigo-600 hover:bg-indigo-700 text-white px-8 py-3 rounded-xl font-black text-[11px] tracking-widest uppercase transition-all shadow-md btn-click flex items-center justify-center gap-2 w-full md:w-auto disabled:opacity-50">
                       <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7H5a2 2 0 00-2 2v9a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-3m-1 4l-3 3m0 0l-3-3m3 3V4" /></svg>
                       {thhSaving ? 'İŞLENİYOR...' : (thhForm.rowIndex ? 'GÜNCELLE' : 'SİSTEME KAYDET')}
                    </button>
                  </div>
                </div>
              </div>

              <div className="bg-white rounded-[24px] shadow-sm border border-slate-200 overflow-hidden flex flex-col">
                <div className="flex flex-col md:flex-row items-start md:items-center justify-between px-8 py-5 border-b border-slate-100 gap-4">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-2xl bg-indigo-50 border border-indigo-100 text-indigo-600 flex items-center justify-center">
                      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 10h16M4 14h16M4 18h16" /></svg>
                    </div>
                    <div>
                      <h2 className="text-base font-black text-slate-800 uppercase tracking-widest">DOSYA KAYITLARI</h2>
                      <p className="text-[10px] text-slate-400 font-bold tracking-widest uppercase">Sisteme kayıtlı tüm dosyalar listelenmektedir.</p>
                    </div>
                  </div>
                  
                  <div className="flex items-center gap-3 w-full md:w-auto">
                    <div className="bg-slate-50 border border-slate-200 p-2.5 rounded-xl flex items-center w-full md:w-64 focus-within:bg-white focus-within:border-indigo-400 transition-all">
                      <svg className="w-4 h-4 text-slate-400 mr-2 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" /></svg>
                      <input type="text" placeholder="Ara..." className="bg-transparent border-none outline-none text-xs font-bold text-slate-700 w-full placeholder-slate-400" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} />
                    </div>
                  </div>
                </div>

                <div className="overflow-x-auto custom-scrollbar flex-1 min-h-[300px]">
                  <div className="min-w-max flex flex-col">
                    <div className="flex items-center bg-[#4338ca] text-white text-[11px] font-black tracking-widest uppercase px-4 py-3 shrink-0">
                      <div className="w-[160px] shrink-0 pl-2">TÜKETİCİ AD-SOYAD</div>
                      <div className="w-[120px] shrink-0">MÜŞTERİ TEL</div>
                      <div className="w-[110px] shrink-0">BAŞVURU TRH.</div>
                      <div className="w-[140px] shrink-0">SAYI</div>
                      <div className="w-[160px] shrink-0">KONU</div>
                      <div className="w-[160px] shrink-0">KEP ADRESİ</div>
                      <div className="w-[140px] shrink-0">MARKA-MODEL</div>
                      <div className="w-[130px] shrink-0">İMEİ NO</div>
                      <div className="w-[120px] shrink-0">FATURA NO</div>
                      <div className="w-[100px] shrink-0">FAT. TUTARI</div>
                      <div className="w-[120px] shrink-0">ALIŞ BİLGİSİ</div>
                      <div className="w-[140px] shrink-0">DURUMU</div>
                      <div className="w-[140px] shrink-0">DURUMU 2</div>
                      <div className="w-[140px] shrink-0">DURUMU 3</div>
                      <div className="w-[140px] shrink-0">DURUMU 4</div>
                      <div className="w-[180px] shrink-0">SONUÇ</div>
                      <div className="w-[140px] shrink-0">İADE/DEĞİŞİM</div>
                      <div className="w-[140px] shrink-0 text-center">SONUÇ 2</div>
                    </div>
                    
                    <div className="flex flex-col flex-1 pb-4">
                      {thhData.slice(1).filter(r => {
                         if (!searchQuery) return true;
                         const s = searchQuery.toLowerCase();
                         return (r[0]||'').toLowerCase().includes(s) || (r[17]||'').toLowerCase().includes(s) || (r[5]||'').toLowerCase().includes(s);
                      }).map((row, i) => {
                        const getBadge = (val: string) => {
                           if (!val) return null;
                           let bg = 'bg-slate-100 text-slate-700';
                           if (['Ücret İadesi', 'Ödeme Yapıldı', 'Değişim Yapıldı', 'RED VERİLDİ'].includes(val)) bg = 'bg-emerald-100 text-emerald-700';
                           if (['Ödeme Reddedildi'].includes(val)) bg = 'bg-red-100 text-red-700';
                           return <span className={`px-2.5 py-1 rounded-md shadow-sm whitespace-nowrap ${bg}`}>{val}</span>;
                        };

                        const isEditing = thhForm.rowIndex === i + 2;

                        return (
                          <div 
                            key={i} 
                            onClick={() => setThhForm({
                              rowIndex: i + 2, adSoyad: row[0]||'', musteriTelefon: row[17]||'', basvuruTarihi: row[1]||'', 
                              sayi: row[2]||'', konu: row[3]||'', kepAdresi: row[4]||'', markaModel: row[5]||'', 
                              imeiNo: row[6]||'', faturaNo: row[7]||'', faturaTutari: row[8]||'', alisBilgileri: row[9]||'', 
                              durumu: row[10]||'', durumu2: row[11]||'', durumu3: row[12]||'', durumu4: row[13]||'', 
                              sonuc: row[14]||'', ucretIadesi: row[15]||'', sonuc2: row[16]||''
                            })}
                            className={`flex items-center px-4 py-3 border-b border-slate-100 text-[10px] font-bold text-slate-700 cursor-pointer transition-colors hover:bg-indigo-50/50 ${isEditing ? 'bg-indigo-50 border-l-4 border-l-indigo-500' : 'bg-white hover:border-slate-200'}`}
                          >
                            <div className="w-[160px] shrink-0 pl-2 truncate font-black text-indigo-700">{row[0] || '-'}</div>
                            <div className="w-[120px] shrink-0 truncate font-black text-slate-900 tracking-widest">{row[17] || '-'}</div>
                            <div className="w-[110px] shrink-0 truncate">{row[1] || '-'}</div>
                            <div className="w-[140px] shrink-0 truncate">{row[2] || '-'}</div>
                            <div className="w-[160px] shrink-0 truncate pr-2" title={row[3]}>{row[3] || '-'}</div>
                            <div className="w-[160px] shrink-0 truncate text-blue-500">{row[4] || '-'}</div>
                            <div className="w-[140px] shrink-0 truncate pr-2">{row[5] || '-'}</div>
                            <div className="w-[130px] shrink-0 truncate">{row[6] || '-'}</div>
                            <div className="w-[120px] shrink-0 truncate">{row[7] || '-'}</div>
                            <div className="w-[100px] shrink-0 truncate">{row[8] || '-'}</div>
                            <div className="w-[120px] shrink-0 truncate">{row[9] || '-'}</div>
                            <div className="w-[140px] shrink-0 truncate pr-2">{getBadge(row[10]) || '-'}</div>
                            <div className="w-[140px] shrink-0 truncate pr-2">{getBadge(row[11]) || '-'}</div>
                            <div className="w-[140px] shrink-0 truncate pr-2">{getBadge(row[12]) || '-'}</div>
                            <div className="w-[140px] shrink-0 truncate pr-2">{getBadge(row[13]) || '-'}</div>
                            <div className="w-[180px] shrink-0 truncate pr-2">{getBadge(row[14]) || '-'}</div>
                            <div className="w-[140px] shrink-0 truncate pr-2">{getBadge(row[15]) || '-'}</div>
                            <div className="w-[140px] shrink-0 truncate text-center">{getBadge(row[16]) || '-'}</div>
                          </div>
                        )
                      })}

                      {thhData.length <= 1 && (
                        <div className="flex flex-col items-center justify-center p-12 text-slate-300">
                           <svg className="w-16 h-16 mb-4 opacity-50" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1} d="M3 7v10a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-6l-2-2H5a2 2 0 00-2 2z" /></svg>
                           <p className="font-black text-sm uppercase tracking-widest text-slate-400">Henüz Kayıt Bulunmuyor</p>
                           <p className="text-[10px] font-bold tracking-widest uppercase mt-2">Yeni bir dosya ekleyerek başlayabilirsiniz.</p>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          ) :

          appMode === 'ikinci_el_apple' && step < 99 ? (
            <IkinciElApple
              data={ikinciElData}
              canEdit={Boolean(isSuperAdminUser && currentAdminEditableSheet)}
              onEdit={() => {
                if (currentAdminEditableSheet) {
                  setAdminSheetEditor(currentAdminEditableSheet);
                }
              }}
            />
          ) :

          appMode === 'ikinci_el_android' && step < 99 ? (
            <IkinciElAndroid
              data={ikinciElData}
              canEdit={Boolean(isSuperAdminUser && currentAdminEditableSheet)}
              onEdit={() => {
                if (currentAdminEditableSheet) {
                  setAdminSheetEditor(currentAdminEditableSheet);
                }
              }}
            />
          ) :

          appMode === 'dis_kanal' && step < 99 ? (
            <DisKanal
              data={disKanalData}
              selectedBranch={selectedBranch}
              isZumay={isZumay}
              canEdit={Boolean(isSuperAdminUser && currentAdminEditableSheet)}
              onEdit={() => {
                if (currentAdminEditableSheet) {
                  setAdminSheetEditor(currentAdminEditableSheet);
                }
              }}
            />
          ) :

          appMode === 'cep_tablet' && step < 99 ? (
            <CepTablet
              data={cepTabletData}
              canEdit={Boolean(isSuperAdminUser && currentAdminEditableSheet)}
              onEdit={() => {
                if (currentAdminEditableSheet) {
                  setAdminSheetEditor(currentAdminEditableSheet);
                }
              }}
            />
          ) :

          appMode === 'yna_list' && step < 99 ? (
            <YNAList
              data={ynaData}
              canEdit={Boolean(isSuperAdminUser && currentAdminEditableSheet)}
              onEdit={() => {
                if (currentAdminEditableSheet) {
                  setAdminSheetEditor(currentAdminEditableSheet);
                }
              }}
            />
          ) :

          appMode === 'cihaz_talep' && step < 99 && selectedBranch === 'VODAFONE KANALI' && !isAdmin && !isMasterAccess ? (
            <VodafoneVitrin />
          ) :

          appMode === 'cihaz_talep' && step < 99 ? (
            <CihazTalep
              cihazTalepData={cihazTalepData}
              setCihazTalepData={setCihazTalepData}
              cihazTalepSearch={cihazTalepSearch}
              setCihazTalepSearch={setCihazTalepSearch}
              cihazTalepPage={cihazTalepPage}
              setCihazTalepPage={setCihazTalepPage}
              openActiveRequestsSignal={cihazTalepOpenActiveSignal}
              selectedBranch={selectedBranch}
              stockSourceBranch={cihazTalepSourceBranch}
              isAdmin={isAdmin}
              isMasterAccess={isMasterAccess}
              isSuperAdminUser={isSuperAdminUser}
              refreshDataCache={refreshDataCache}
              sheetFetchedAtRef={sheetFetchedAtRef}
              loadSheetsForCurrentScreen={loadSheetsForCurrentScreen}
            />
          ) :

          appMode === 'ihale' && step < 99 ? (
            <Ihale
              isAdmin={Boolean(isAdmin || isMasterAccess)}
              selectedBranch={selectedBranch}
            />
          ) :

          appMode === 'tedarik' && step < 99 ? (
            <Tedarik
              isAdmin={Boolean(isAdmin || isMasterAccess)}
              selectedBranch={selectedBranch}
            />
          ) :

          appMode === 'servis' && step < 99 ? (
            <TeknikServis
              brands={displayBrands}
              brandDb={brandDb}
              brandAssets={brandAssets}
              devices={db}
              prices={servisFiyatlari}
              branches={branches}
              selectedBranch={selectedBranch}
            />
          ) :

          appMode === 'wingsm_deger_puan' && step < 99 ? (
            isAdmin ? (
              <WingsmDegerPuan />
            ) : selectedBranch === 'VODAFONE KANALI' ? (
              <VodafoneRaporSonucu yonetici={false} />
            ) : (
              <WingsmDegerPuanim />
            )
          ) :

          step === 99 ? (
            <div className="animate-in fade-in slide-in-from-bottom-4 duration-500">
              {isAdmin && (
                <div className="mb-6 bg-white border border-slate-200 p-4 rounded-[28px] shadow-sm flex flex-col md:flex-row gap-4 items-center justify-between">
                   <div className="flex items-center gap-3 w-full md:w-auto overflow-x-auto no-scrollbar">
                      <select value={adminSelectedBranch} onChange={(e) => setAdminSelectedBranch(e.target.value)} className="bg-slate-50 text-slate-800 text-[10px] uppercase font-black tracking-widest p-3 rounded-xl outline-none border border-slate-200 min-w-[150px]">
                        <option value="TÜM ŞUBELER">TÜM ŞUBELER</option>
                        {branches.map(b => <option key={b.name} value={b.name}>{b.name}</option>)}
                      </select>
                      <select value={dateFilterType} onChange={(e) => setDateFilterType(e.target.value)} className="bg-slate-50 text-slate-800 text-[10px] uppercase font-black tracking-widest p-3 rounded-xl outline-none border border-slate-200 min-w-[150px]">
                         <option value="TÜM ZAMANLAR">TÜM ZAMANLAR</option>
                         <option value="BUGÜN">BUGÜN</option>
                         <option value="DÜN">DÜN</option>
                         <option value="ÖNCEKİ GÜN">ÖNCEKİ GÜN</option>
                         <option value="ÖZEL">ÖZEL</option>
                      </select>

                      {dateFilterType === 'ÖZEL' && (
                        <div className="flex items-center gap-2">
                           <input type="date" value={customStartDate} onChange={(e) => setCustomStartDate(e.target.value)} className="bg-slate-50 text-slate-800 text-xs p-3 rounded-xl border border-slate-200 outline-none focus:border-blue-500" />
                           <input type="date" value={customEndDate} onChange={(e) => setCustomEndDate(e.target.value)} className="bg-slate-50 text-slate-800 text-xs p-3 rounded-xl border border-slate-200 outline-none focus:border-blue-500" />
                        </div>
                      )}
                   </div>

                   <div className="flex items-center gap-3 w-full md:w-auto shrink-0">
                      <button onClick={() => {setStep(1); setIsAdmin(false); if(isMasterAccess) handleLogout();}} className="bg-red-50 text-red-600 hover:bg-red-600 hover:text-white px-6 py-3 rounded-xl font-black uppercase tracking-widest text-[10px] transition-all border border-red-100 whitespace-nowrap flex items-center justify-center gap-2 btn-click">
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
                        PANELİ KAPAT
                      </button>
                   </div>
                </div>
              )}

              <YoneticiPaneli
                isAdmin={isAdmin}
                setAdminPass={setAdminPass}
                handleLogin={handleLogin}
                adminSelectedBranch={adminSelectedBranch}
                dateFilterType={dateFilterType}
                dashboardStats={dashboardStats}
                config={config}
                updateConfig={updateConfig}
                filteredAlimlar={filteredAlimlar}
                deleteAllAlimlar={deleteAllAlimlar}
                deleteAlim={deleteAlim}
                setEkspertizModalData={setEkspertizModalData}
              />
            </div>
          ) : appMode === 'alim' && step < 99 ? (
            <CihazAlim
              step={step}
              setStep={setStep}
              appMode={appMode}
              isZumay={isZumay}
              displayBrands={displayBrands}
              brandDb={brandDb}
              brandAssets={brandAssets}
              db={db}
              searchQuery={searchQuery}
              setSearchQuery={setSearchQuery}
              selectedBrand={selectedBrand}
              setSelectedBrand={setSelectedBrand}
              selectedModelName={selectedModelName}
              setSelectedModelName={setSelectedModelName}
              selectedCapacity={selectedCapacity}
              setSelectedCapacity={setSelectedCapacity}
              selectedColor={selectedColor}
              setSelectedColor={setSelectedColor}
              customer={customer}
              setCustomer={setCustomer}
              status={status}
              setStatus={setStatus}
              prices={prices}
              purchaseType={purchaseType}
              setPurchaseType={setPurchaseType}
              isCustomOfferActive={isCustomOfferActive}
              setIsCustomOfferActive={setIsCustomOfferActive}
              customOffer={customOffer}
              setCustomOffer={setCustomOffer}
              isCustomTradeOfferActive={isCustomTradeOfferActive}
              setIsCustomTradeOfferActive={setIsCustomTradeOfferActive}
              customTradeOffer={customTradeOffer}
              setCustomTradeOffer={setCustomTradeOffer}
              resetSelection={resetSelection}
              allSelected={allSelected}
              calculatedTradePrice={calculatedTradePrice}
              finalCashPrice={finalCashPrice}
              finalTradePrice={finalTradePrice}
              canProceed={canProceed}
              showDocs={showDocs}
              isYd={isYd}
              handleFinalProcess={handleFinalProcess}
              servisFiyatlari={servisFiyatlari}
              handleServisWhatsApp={handleServisWhatsApp}
            />
          ) : appMode === 'odeme_talepleri' && step < 99 ? (
            <OdemeTalepleri isZumay={isZumay} />
          ) : null}
        </main>
      </div>

      <footer className="mt-auto w-full border-t border-slate-200 bg-transparent py-6 pb-24 text-center print:hidden lg:pb-6">
         <p className="text-[10px] font-black text-slate-400 uppercase tracking-[0.5em]">{isZumay ? 'CNETMOBIL PARTNER • BAYİ PORTALI v6.0.0' : 'CNETMOBIL • CMR ENTERPRISE DASHBOARD v6.0.0 (PARTNER SAAS)'}</p>
      </footer>

      {/* CİHAZ TALEP BİLDİRİM MERKEZİ */}
      {requestNotificationOpen && !isZumay && (
        <>
          <button
            type="button"
            aria-label="Bildirim merkezini kapat"
            onClick={() => setRequestNotificationOpen(false)}
            className="fixed inset-0 z-[205] cursor-default bg-transparent print:hidden"
          />

          <div className="fixed left-3 right-3 top-20 z-[210] max-h-[72dvh] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl print:hidden sm:left-auto sm:right-6 sm:w-[390px]">
            <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50 px-4 py-3">
              <div>
                <div className="text-[10px] font-black uppercase tracking-[0.18em] text-blue-600">
                  BİLDİRİMLER
                </div>
                <div className="mt-0.5 text-xs font-bold text-slate-500">
                  Son 20 cihaz talebi
                </div>
              </div>

              <button
                type="button"
                onClick={() => setRequestNotificationOpen(false)}
                className="flex h-9 w-9 items-center justify-center rounded-xl bg-white text-slate-400 shadow-sm transition hover:bg-slate-100 hover:text-slate-700"
              >
                <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            {(isMasterAccess || isAdmin || isSuperAdminUser) && (
              <button
                type="button"
                onClick={() => {
                  setRequestNotificationOpen(false);
                  setAppMode('cihaz_talep');
                  setStep(1);
                  setCihazTalepOpenActiveSignal((value) => value + 1);
                }}
                className="flex w-full items-center justify-between border-b border-slate-100 bg-blue-50 px-4 py-3 text-left"
              >
                <div>
                  <div className="text-[10px] font-black uppercase tracking-wider text-blue-700">
                    AKTİF TALEPLERİ AÇ
                  </div>
                  <div className="mt-0.5 text-[10px] font-semibold text-blue-500">
                    Mevcut talep yönetim ekranına git
                  </div>
                </div>

                {topActiveRequestCount > 0 && (
                  <span className="flex h-6 min-w-[24px] items-center justify-center rounded-full bg-blue-600 px-2 text-[11px] font-black text-white">
                    {topActiveRequestCount > 99 ? '99+' : topActiveRequestCount}
                  </span>
                )}
              </button>
            )}

            <div className="max-h-[58dvh] overflow-y-auto">
              {requestNotifications.length === 0 ? (
                <div className="px-6 py-10 text-center">
                  <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
                    <svg className="h-6 w-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 17h5l-1.4-1.4A2 2 0 0118 14.2V11a6 6 0 10-12 0v3.2a2 2 0 01-.6 1.4L4 17h5m2 0v1a1 1 0 002 0v-1" />
                    </svg>
                  </div>
                  <div className="mt-3 text-sm font-black text-slate-700">
                    Yeni bildirim yok
                  </div>
                  <div className="mt-1 text-[11px] font-semibold text-slate-400">
                    Mağazanıza yeni cihaz talebi geldiğinde burada görünecek.
                  </div>
                </div>
              ) : (
                requestNotifications.map((notification) => (
                  <div
                    key={notification.id}
                    className="border-b border-slate-100 px-4 py-3 last:border-0"
                  >
                    <div className="flex items-start gap-3">
                      <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
                        <svg className="h-4.5 w-4.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
                        </svg>
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <div className="text-[11px] font-black text-slate-900">
                            {notification.requesterBranch} → {notification.ownerBranch}
                          </div>

                          <span className={`shrink-0 rounded-full px-2 py-1 text-[10px] font-black ${
                            requestNotificationStatusText(notification.status) === 'BEKLİYOR'
                              ? 'bg-amber-50 text-amber-700'
                              : requestNotificationStatusText(notification.status) === 'REDDEDİLDİ'
                              ? 'bg-rose-50 text-rose-700'
                              : requestNotificationStatusText(notification.status) === 'TAMAMLANDI'
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-blue-50 text-blue-700'
                          }`}>
                            {requestNotificationStatusText(notification.status)}
                          </span>
                        </div>

                        <div className="mt-1 text-xs font-bold leading-5 text-slate-700">
                          {notification.deviceName}
                        </div>

                        {notification.imei && (
                          <div className="mt-0.5 font-mono text-[10px] font-bold text-slate-400">
                            IMEI: {notification.imei}
                          </div>
                        )}

                        <div className="mt-1.5 text-[11px] font-bold text-slate-400">
                          {requestNotificationTimeText(notification.createdAt)}
                        </div>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </>
      )}

      {/* TOAST BİLDİRİMLERİ */}
      <div className="pointer-events-none fixed left-3 right-3 top-20 z-[200] flex flex-col gap-3 print:hidden sm:left-auto sm:right-6 sm:top-24">
        {toastMessages.map((toast) => (
          <div key={toast.id} className={`animate-in slide-in-from-right-8 fade-in duration-500 rounded-2xl shadow-2xl p-4 border flex items-center gap-3 backdrop-blur-md ${toast.type === 'new' ? 'bg-emerald-500/90 border-emerald-400 text-white' : 'bg-blue-600/90 border-blue-500 text-white'}`}>
            <div className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${toast.type === 'new' ? 'bg-emerald-400' : 'bg-blue-500'}`}>
              {toast.type === 'new' ? (
                <span className="text-lg">📦</span>
              ) : (
                <span className="text-lg">💵</span>
              )}
            </div>
            <div>
              <p className="text-[10px] font-black uppercase tracking-widest opacity-80">{toast.type === 'new' ? 'SİSTEM BİLDİRİMİ' : 'FİYAT GÜNCELLEMESİ'}</p>
              <p className="font-bold text-sm leading-tight mt-0.5 max-w-[250px]">{toast.text}</p>
            </div>
          </div>
        ))}
      </div>

      {/* TAKSİT MODALI */}
      {isInstallmentModalOpen && !isZumay && (
        <div className="fixed inset-0 z-[120] flex items-stretch justify-center bg-white p-0 print:hidden sm:items-center sm:bg-slate-900/80 sm:p-4 sm:backdrop-blur-md">
          <div className="relative flex h-[100dvh] max-h-[100dvh] w-full max-w-4xl flex-col overflow-hidden bg-white p-0 shadow-2xl animate-in fade-in duration-200 sm:h-auto sm:max-h-[90vh] sm:rounded-[40px] sm:border sm:border-slate-100 sm:p-8 sm:zoom-in">
            <div className="flex shrink-0 items-center justify-between border-b border-slate-100 bg-white px-4 py-3 sm:mb-8 sm:bg-transparent sm:px-0 sm:pb-6 sm:pt-0">
              <div className="flex min-w-0 items-center gap-3 sm:gap-4">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 sm:h-12 sm:w-12 sm:rounded-2xl">
                  <svg className="h-5 w-5 sm:h-6 sm:w-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z" /></svg>
                </div>
                <div className="min-w-0">
                  <h2 className="truncate text-lg font-black italic uppercase tracking-tighter text-slate-900 sm:text-2xl">Taksit Hesaplama</h2>
                  <p className="mt-0.5 text-[10px] font-semibold text-slate-400 sm:hidden">Tutarı gir, sonucu anında gör</p>
                </div>
              </div>
              <button onClick={() => { setIsInstallmentModalOpen(false); setInstallmentAmount(''); }} className="btn-click flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-400 transition-all hover:bg-red-50 hover:text-red-500 sm:h-auto sm:w-auto sm:rounded-2xl sm:p-3">
                <svg className="h-5 w-5 sm:h-6 sm:w-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
              </button>
            </div>
            
            <div className="shrink-0 border-b border-slate-100 bg-white px-3 py-3 sm:mb-6 sm:border-0 sm:px-0 sm:py-0">
              <details className="mb-3 rounded-xl border border-slate-200 bg-slate-50 md:hidden">
                <summary className="cursor-pointer list-none px-3 py-2.5 text-[10px] font-black uppercase tracking-wider text-slate-500">
                  Müşteri Bilgileri <span className="ml-1 font-semibold normal-case tracking-normal text-slate-400">(opsiyonel)</span>
                </summary>
                <div className="grid grid-cols-1 gap-2 border-t border-slate-200 p-2.5">
                  <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 focus-within:border-emerald-500">
                    <label className="text-[11px] font-black uppercase tracking-wider text-slate-400">Ad Soyad</label>
                    <input type="text" placeholder="Müşteri adı" value={customer.name} onChange={(e) => setCustomer({...customer, name: e.target.value})} className="mt-1 w-full bg-transparent text-base font-bold uppercase text-slate-800 outline-none placeholder-slate-300" />
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 focus-within:border-emerald-500">
                    <label className="text-[11px] font-black uppercase tracking-wider text-slate-400">Telefon</label>
                    <input type="tel" inputMode="tel" placeholder="Telefon numarası" value={customer.phone} onChange={(e) => setCustomer({...customer, phone: e.target.value})} className="mt-1 w-full bg-transparent text-base font-bold text-slate-800 outline-none placeholder-slate-300" />
                  </div>
                </div>
              </details>

              <div className="hidden grid-cols-1 gap-4 md:grid md:grid-cols-2">
                <div className="rounded-3xl border border-slate-100 bg-slate-50 p-4 transition-all focus-within:border-emerald-500 focus-within:bg-white">
                  <label className="ml-2 text-[10px] font-black uppercase tracking-widest text-slate-400">Müşteri Adı Soyadı</label>
                  <input type="text" placeholder="Ad Soyad" value={customer.name} onChange={(e) => setCustomer({...customer, name: e.target.value})} className="mt-2 w-full bg-transparent text-sm font-black uppercase text-slate-800 outline-none placeholder-slate-300" />
                </div>
                <div className="rounded-3xl border border-slate-100 bg-slate-50 p-4 transition-all focus-within:border-emerald-500 focus-within:bg-white">
                  <label className="ml-2 text-[10px] font-black uppercase tracking-widest text-slate-400">Telefon Numarası</label>
                  <input type="text" placeholder="Telefon" value={customer.phone} onChange={(e) => setCustomer({...customer, phone: e.target.value})} className="mt-2 w-full bg-transparent text-sm font-black text-slate-800 outline-none placeholder-slate-300" />
                </div>
              </div>

              <div className="relative md:mt-4">
                <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-4 sm:pl-6">
                  <span className="text-xl font-black text-slate-400">₺</span>
                </div>
                <input
                  type="number"
                  inputMode="decimal"
                  placeholder="İşlem tutarı"
                  value={installmentAmount}
                  onChange={(e) => setInstallmentAmount(e.target.value)}
                  className="w-full rounded-2xl border-2 border-emerald-200 bg-white py-4 pl-11 pr-4 text-2xl font-black text-slate-900 outline-none transition-all focus:border-emerald-500 focus:ring-4 focus:ring-emerald-50 sm:rounded-3xl sm:border-slate-200 sm:bg-slate-50 sm:py-6 sm:pl-12 sm:pr-6"
                />
              </div>
            </div>

            <div className="custom-scrollbar flex-1 overflow-y-auto px-3 pb-4 pt-3 sm:px-0 sm:pr-2 sm:pt-0">
              {installmentAmount && Number(installmentAmount) > 0 ? (
                <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 md:gap-4">
                  {[
                    { month: 2, rate: 7.83 }, { month: 3, rate: 10.05 }, { month: 4, rate: 12.36 }, { month: 5, rate: 14.76 },
                    { month: 6, rate: 17.55 }, { month: 7, rate: 20.19 }, { month: 8, rate: 22.96 }, { month: 9, rate: 25.85 },
                    { month: 10, rate: 28.88 }, { month: 11, rate: 32.07 }, { month: 12, rate: 35.41 },
                  ].map((inst) => {
                    const multiplier = 1 + (inst.rate / 100);
                    const total = Number(installmentAmount) * multiplier;
                    const monthly = total / inst.month;
                    
                    return (
                      <div key={inst.month} className="group flex min-h-[66px] items-center justify-between rounded-2xl border border-slate-200 bg-white p-2.5 shadow-sm transition-all hover:border-emerald-400 hover:shadow-lg sm:min-h-0 sm:rounded-[28px] sm:p-5">
                        <div className="flex min-w-0 items-center gap-3 sm:gap-4">
                          <div className="flex h-11 w-11 shrink-0 flex-col items-center justify-center rounded-xl bg-slate-900 text-white shadow-md transition-colors group-hover:bg-emerald-600 sm:h-14 sm:w-14 sm:rounded-[20px]">
                            <span className="text-base font-black leading-none sm:text-xl">{inst.month}</span>
                            <span className="mt-0.5 text-[10px] font-bold uppercase tracking-wider opacity-80 sm:text-[11px] sm:tracking-widest">Taksit</span>
                          </div>
                          <div className="min-w-0">
                            <div className="truncate text-base font-black italic tracking-tighter text-slate-900 sm:text-xl">
                              {monthly.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TL
                            </div>
                            <div className="mt-0.5 text-[11px] font-bold text-slate-400 sm:hidden">
                              Toplam {total.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TL
                            </div>
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-4 border-l border-slate-100 pl-2.5 sm:pl-4">
                          <div className="hidden text-right sm:block">
                            <div className="mb-1 text-[10px] font-black uppercase tracking-widest text-slate-400">Toplam</div>
                            <div className="text-base font-black text-slate-700">{total.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TL</div>
                          </div>
                          <button onClick={() => handleSendInstallmentToWhatsApp(inst.month, total)} className="btn-click flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#25D366] text-white shadow-md shadow-green-200 transition-all hover:bg-[#128C7E] sm:h-12 sm:w-12 sm:rounded-[18px]" title="WhatsApp'a Gönder">
                            <svg viewBox="0 0 24 24" className="w-6 h-6" fill="currentColor"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z"/></svg>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="h-full flex flex-col items-center justify-center opacity-40 py-10 text-slate-900">
                  <svg className="w-20 h-20 mb-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1} d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0-2.08-.402-2.599-1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
                  <p className="text-lg font-black uppercase tracking-widest text-center">Hesaplama için<br/>tutar giriniz</p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* KASKO MODALI */}
      {isKaskoModalOpen && !isZumay && (
        <div className="fixed inset-0 z-[120] flex items-stretch justify-center bg-white p-0 print:hidden sm:items-center sm:bg-slate-900/80 sm:p-4 sm:backdrop-blur-md">
          <div className="relative flex h-[100dvh] max-h-[100dvh] w-full max-w-4xl flex-col overflow-hidden bg-white p-0 shadow-2xl animate-in fade-in duration-200 sm:h-auto sm:max-h-[90vh] sm:rounded-[40px] sm:border sm:border-slate-100 sm:p-8 sm:zoom-in">
            <div className="flex shrink-0 items-center justify-between border-b border-slate-100 bg-white px-4 py-3 sm:mb-8 sm:bg-transparent sm:px-0 sm:pb-6 sm:pt-0">
              <div className="flex min-w-0 items-center gap-3 sm:gap-4">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-purple-50 text-purple-600 sm:h-12 sm:w-12 sm:rounded-2xl">
                  <svg className="h-5 w-5 sm:h-6 sm:w-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" /></svg>
                </div>
                <div className="min-w-0">
                  <h2 className="truncate text-lg font-black italic uppercase tracking-tighter text-slate-900 sm:text-2xl">Kasko Hesaplama</h2>
                  <p className="mt-0.5 text-[10px] font-semibold text-slate-400 sm:hidden">Cihaz tutarını gir, aktif paketi gör</p>
                </div>
              </div>
              <button onClick={() => { setIsKaskoModalOpen(false); setKaskoAmount(''); }} className="btn-click flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-400 transition-all hover:bg-red-50 hover:text-red-500 sm:h-auto sm:w-auto sm:rounded-2xl sm:p-3">
                <svg className="h-5 w-5 sm:h-6 sm:w-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
              </button>
            </div>

            <div className="shrink-0 border-b border-slate-100 bg-white px-3 py-3 sm:mb-6 sm:border-0 sm:px-0 sm:py-0">
              <div className="relative">
                <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-4 sm:pl-6">
                  <span className="text-xl font-black text-slate-400">₺</span>
                </div>
                <input
                  type="number"
                  inputMode="decimal"
                  placeholder="Cihaz tutarı"
                  value={kaskoAmount}
                  onChange={(e) => setKaskoAmount(e.target.value)}
                  className="w-full rounded-2xl border-2 border-purple-200 bg-white py-4 pl-11 pr-4 text-2xl font-black text-slate-900 outline-none transition-all focus:border-purple-500 focus:ring-4 focus:ring-purple-50 sm:rounded-3xl sm:border-slate-200 sm:bg-slate-50 sm:py-6 sm:pl-12 sm:pr-6"
                />
              </div>
            </div>

            <div className="custom-scrollbar flex-1 overflow-y-auto px-3 pb-4 pt-3 sm:px-0 sm:pr-2 sm:pt-0">
              {kaskoAmount && Number(kaskoAmount) > 0 ? (
                <div className="flex flex-col gap-6">
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-3 md:gap-6">
                    {(() => {
                      const val = Number(kaskoAmount);
                      
                      const isSilver = val > 0 && val <= 25000;
                      const isGold = val > 25000 && val <= 60000;
                      const isPlatin = val > 60000 && val <= 170000;

                      // KASKO KADEMELİ FİYAT KORUMASI
                      // Paket yükselirken kasko fiyatı bir önceki paketin ulaştığı
                      // maksimum tutarın altına düşemez.
                      const SILVER_MIN = 2750;
                      const GOLD_MIN = 3750;
                      const PLATIN_MIN = 7500;

                      const SILVER_ORAN = 0.175;
                      const GOLD_ORAN = 0.135;
                      const PLATIN_ORAN = 0.11;

                      // Silver 25.000 TL'de 4.375 TL'ye ulaşır.
                      const silverUstSinirFiyati = Math.max(25000 * SILVER_ORAN, SILVER_MIN); // 4.375 TL

                      // Gold 60.000 TL'de 8.100 TL'ye ulaşır.
                      const goldUstSinirFiyati = Math.max(60000 * GOLD_ORAN, GOLD_MIN, silverUstSinirFiyati); // 8.100 TL

                      const silverPrice = Math.max(val * SILVER_ORAN, SILVER_MIN);

                      // 25.001 TL'den sonra Gold hesabı 4.375 TL'nin altına inemez.
                      // Gold oranı 4.375 TL'yi geçtiği anda normal oran hesabı devam eder.
                      const goldPrice = Math.max(
                        val * GOLD_ORAN,
                        GOLD_MIN,
                        silverUstSinirFiyati
                      );

                      // 60.001 TL'den sonra Platin hesabı 8.100 TL'nin altına inemez.
                      // Platin oranı 8.100 TL'yi geçtiği anda normal oran hesabı devam eder.
                      const platinPrice = Math.max(
                        val * PLATIN_ORAN,
                        PLATIN_MIN,
                        goldUstSinirFiyati
                      );

                      return (
                        <>
                          <div className={`${isSilver ? 'block' : 'hidden md:block'} rounded-2xl border-2 p-4 transition-all duration-300 md:rounded-[28px] md:p-6 ${isSilver ? 'bg-white border-slate-300 shadow-xl md:scale-[1.02]' : 'bg-slate-50 border-slate-100 opacity-40 grayscale-[50%]'}`}>
                            <div className="flex justify-between items-center mb-4">
                              <div className="text-sm font-black text-slate-600 uppercase tracking-widest">Silver Paket</div>
                              <div className={`w-8 h-8 rounded-full flex items-center justify-center font-bold ${isSilver ? 'bg-slate-200 text-slate-700' : 'bg-slate-200 text-slate-400'}`}>S</div>
                            </div>
                            {isSilver ? (
                              <div className="animate-in fade-in duration-300">
                                <div className="mb-2 text-2xl font-black italic tracking-tighter text-slate-900 md:mb-3 md:text-3xl">
                                  {silverPrice.toLocaleString('tr-TR', { minimumFractionDigits: 0, maximumFractionDigits: 0 })} TL
                                </div>
                                <div className="text-[10px] font-bold text-slate-500 uppercase tracking-widest bg-slate-100 inline-block px-2.5 py-1.5 rounded-lg border border-slate-200">
                                  MİNİMUM BAREM: 2.750 TL
                                </div>
                              </div>
                            ) : (
                              <div className="text-[11px] font-black text-slate-400 uppercase mt-4 leading-relaxed">
                                Bu paket <br/><span className="text-slate-500 text-sm">0 - 25.000 TL</span><br/>arası içindir.
                              </div>
                            )}
                          </div>

                          <div className={`${isGold ? 'block' : 'hidden md:block'} rounded-2xl border-2 p-4 transition-all duration-300 md:rounded-[28px] md:p-6 ${isGold ? 'bg-amber-50/50 border-amber-300 shadow-xl md:scale-[1.02]' : 'bg-slate-50 border-slate-100 opacity-40 grayscale-[50%]'}`}>
                            <div className="flex justify-between items-center mb-4">
                              <div className="text-sm font-black text-amber-600 uppercase tracking-widest">Gold Paket</div>
                              <div className={`w-8 h-8 rounded-full flex items-center justify-center font-bold ${isGold ? 'bg-amber-200 text-amber-700' : 'bg-slate-200 text-slate-400'}`}>G</div>
                            </div>
                            {isGold ? (
                              <div className="animate-in fade-in duration-300">
                                <div className="mb-2 text-2xl font-black italic tracking-tighter text-slate-900 md:mb-3 md:text-3xl">
                                  {goldPrice.toLocaleString('tr-TR', { minimumFractionDigits: 0, maximumFractionDigits: 0 })} TL
                                </div>
                                <div className="text-[10px] font-bold text-amber-700 uppercase tracking-widest bg-amber-100 inline-block px-2.5 py-1.5 rounded-lg border border-amber-200">
                                  MİNİMUM BAREM: 3.750 TL
                                </div>
                              </div>
                            ) : (
                              <div className="text-[11px] font-black text-slate-400 uppercase mt-4 leading-relaxed">
                                Bu paket <br/><span className="text-slate-500 text-sm">25.001 - 60.000 TL</span><br/>arası içindir.
                              </div>
                            )}
                          </div>

                          <div className={`${isPlatin ? 'block' : 'hidden md:block'} rounded-2xl border-2 p-4 transition-all duration-300 md:rounded-[28px] md:p-6 ${isPlatin ? 'bg-indigo-50/50 border-indigo-300 shadow-xl md:scale-[1.02]' : 'bg-slate-50 border-slate-100 opacity-40 grayscale-[50%]'}`}>
                            <div className="flex justify-between items-center mb-4">
                              <div className="text-sm font-black text-indigo-600 uppercase tracking-widest">Platin Paket</div>
                              <div className={`w-8 h-8 rounded-full flex items-center justify-center font-bold ${isPlatin ? 'bg-indigo-200 text-indigo-700' : 'bg-slate-200 text-slate-400'}`}>P</div>
                            </div>
                            {isPlatin ? (
                              <div className="animate-in fade-in duration-300">
                                <div className="mb-2 text-2xl font-black italic tracking-tighter text-slate-900 md:mb-3 md:text-3xl">
                                  {platinPrice.toLocaleString('tr-TR', { minimumFractionDigits: 0, maximumFractionDigits: 0 })} TL
                                </div>
                                <div className="text-[10px] font-bold text-indigo-700 uppercase tracking-widest bg-indigo-100 inline-block px-2.5 py-1.5 rounded-lg border border-indigo-200">
                                  MİNİMUM BAREM: 7.500 TL
                                </div>
                              </div>
                            ) : (
                              <div className="text-[11px] font-black text-slate-400 uppercase mt-4 leading-relaxed">
                                Bu paket <br/><span className="text-slate-500 text-sm">60.001 - 170.000 TL</span><br/>arası içindir.
                              </div>
                            )}
                          </div>
                        </>
                      );
                    })()}
                  </div>
                  
                  {Number(kaskoAmount) > 170000 && (
                    <div className="bg-red-50 border-2 border-red-200 text-red-600 p-4 rounded-2xl text-center font-black uppercase tracking-widest text-xs animate-in fade-in">
                      Maksimum sistem kasko bedeli (170.000 TL) aşıldı!
                    </div>
                  )}
                </div>
              ) : (
                <div className="h-full flex flex-col items-center justify-center opacity-40 py-10 text-slate-900">
                  <svg className="w-20 h-20 mb-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" /></svg>
                  <p className="text-lg font-black uppercase tracking-widest text-center">Hesaplama için<br/>cihaz tutarı giriniz</p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {ekspertizModalData && (
        <div className="fixed inset-0 z-[130] flex items-end justify-center bg-black/50 p-0 backdrop-blur-sm print:hidden sm:items-center sm:p-4">
          <div className="flex max-h-[94vh] w-full max-w-2xl flex-col rounded-t-[26px] border border-slate-200 bg-white p-4 shadow-2xl animate-in fade-in zoom-in duration-300 sm:rounded-[32px] sm:p-8">
             <div className="flex justify-between items-center mb-6 border-b border-slate-100 pb-6 shrink-0">
                <div className="flex items-center gap-4">
                  <div className="w-12 h-12 rounded-2xl bg-blue-50 border border-blue-100 flex items-center justify-center text-blue-500">
                    <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" /></svg>
                  </div>
                  <div>
                    <h3 className="text-xl font-black italic text-slate-900 uppercase tracking-tighter">Personel Seçimleri</h3>
                    <p className="text-[10px] text-slate-500 font-bold tracking-widest mt-1 uppercase truncate max-w-sm">{ekspertizModalData.customer} - {ekspertizModalData.device}</p>
                  </div>
                </div>
                <button onClick={() => setEkspertizModalData(null)} className="text-slate-400 hover:text-red-500 hover:bg-red-50 bg-slate-50 border border-slate-200 p-3 rounded-xl transition-colors btn-click">
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
                </button>
             </div>
             
             <div className="grid grid-cols-2 md:grid-cols-3 gap-4 overflow-y-auto custom-scrollbar pr-2 max-h-[60vh]">
                {ekspertizModalData.data.split(' | ').map((detail, idx) => {
                    if(!detail.includes(':')) return null;
                    const [key, val] = detail.split(':');
                    
                    let valColor = "text-slate-700";
                    if (['Mükemmel', 'Çok İyi', 'Sağlam', 'Sorunsuz', 'Evet', '95-100', 'Fiziksel SIM (TR)', 'Üretici Garantili'].includes(val)) valColor = "text-emerald-600";
                    else if (['Kötü', 'Kırık', 'Çalışmıyor', 'Bilinmeyen parça', 'Bilinmeyen Parça', 'Hayır', 'Arızalı', 'Garanti Yok'].includes(val)) valColor = "text-rose-600";
                    else if (['İyi', 'Çizikler var', 'Cızırtı var', 'Kamerada leke', 'Bilinmeyen Parça'].includes(val)) valColor = "text-amber-600";

                    return (
                        <div key={idx} className="bg-slate-50 border border-slate-200 p-4 rounded-2xl flex flex-col gap-1.5 hover:border-slate-400 transition-colors">
                            <span className="text-[11px] text-slate-500 font-black uppercase tracking-widest">{key}</span>
                            <span className={`text-sm font-black uppercase tracking-tight ${valColor}`}>{val}</span>
                        </div>
                    )
                })}
             </div>
          </div>
        </div>
      )}

      {appMode === 'alim' && (
        <div id="print-area">
            <div style={{display:'flex', justifyContent:'space-between', alignItems:'flex-start', marginBottom:'20px'}}>
              <div>
                <h1 style={{fontSize:'36px', fontWeight:'900', fontStyle:'italic', margin:0, letterSpacing:'-2px'}}>
                  {isZumay ? <><span style={{color:'#111827'}}>CNETMOBIL</span> <span style={{color:'#2563eb'}}>PARTNER</span></> : <>CNETMOBIL <span style={{color:'#2563eb'}}>CMR</span></>}
                </h1>
                <p style={{fontSize:'10px', fontWeight:'bold', textTransform:'uppercase', margin:0, color:'#666', letterSpacing:'1px'}}>
                  {isZumay ? 'CnetMobil Partner Cihaz Alım Formu' : 'Kurumsal Cihaz Alim Merkezi'}
                </p>
              </div>
              <div style={{textAlign:'right', fontSize:'10px', fontWeight:'bold'}}>
                <p style={{fontSize:'16px', fontWeight:'900', textTransform:'uppercase', margin:0}}>{visibleBranchName}</p>
                <p style={{color:'#666'}}>{new Date().toLocaleDateString('tr-TR', { timeZone: "Europe/Istanbul" })} - {new Date().toLocaleTimeString('tr-TR', { timeZone: "Europe/Istanbul",hour:'2-digit', minute:'2-digit'})}</p>
              </div>
            </div>
            <div style={{borderTop:'4px solid black', marginBottom:'25px'}}></div>
            
            <div style={{display:'grid', gridTemplateColumns:'1fr 1fr', gap:'30px', marginBottom:'20px'}}>
              <div style={{border:'2px solid black', padding:'15px', borderRadius:'15px'}}>
                <h3 style={{fontSize:'12px', fontWeight:'900', textTransform:'uppercase', fontStyle:'italic', marginBottom:'10px', borderBottom:'1px solid #ddd', paddingBottom:'5px'}}>👤 Satıcı Bilgileri</h3>
                <div style={{fontSize:'11px', fontWeight:'bold', lineHeight:'1.8'}}>
                  <p>Ad Soyad: <span style={{textTransform:'uppercase', fontWeight:'900', fontSize:'13px'}}>{customer.name || '________________'}</span></p>
                  <p>Telefon: {customer.phone || '________________'}</p>
                  <p>T.C. Kimlik No: ___________________________</p>
                </div>
              </div>
              <div style={{border:'2px solid black', padding:'15px', borderRadius:'15px'}}>
                <h3 style={{fontSize:'12px', fontWeight:'900', textTransform:'uppercase', fontStyle:'italic', marginBottom:'10px', borderBottom:'1px solid #ddd', paddingBottom:'5px'}}>📱 Cihaz Bilgileri</h3>
                <div style={{fontSize:'11px', fontWeight:'bold', lineHeight:'1.8'}}>
                  <p>Model: <span style={{fontWeight:'900', fontSize:'13px'}}>{selectedModelName} {selectedCapacity?.cap} {selectedModelName === "iPhone 13" ? `(${selectedColor})` : ''}</span></p>
                  <p>IMEI: <span style={{fontWeight:'900', fontSize:'12px'}}>{customer.imei || '________________'}</span></p>
                </div>
              </div>
            </div>

            <div style={{border:'2px solid black', padding:'15px', borderRadius:'15px', marginBottom:'20px'}}>
              <h3 style={{fontSize:'12px', fontWeight:'900', textTransform:'uppercase', fontStyle:'italic', marginBottom:'10px', borderBottom:'1px solid #ddd', paddingBottom:'5px'}}>🛠️ Teknik Ekspertiz Raporu</h3>
              <div style={{display:'grid', gridTemplateColumns:'1fr 1fr', gap:'10px 40px', fontSize:'10px', fontWeight:'bold'}}>
                 <p>Cihaz Açılıyor mu: <span style={{fontWeight:'900'}}>{status.power}</span></p>
                 <p>Ekran Durumu: <span style={{fontWeight:'900'}}>{status.screen}</span></p>
                 <p>Kozmetik Durum: <span style={{fontWeight:'900'}}>{status.cosmetic}</span></p>
                 <p>Face ID / Touch ID: <span style={{fontWeight:'900'}}>{status.faceId}</span></p>
                 <p>Ahize / Buzzer: <span style={{fontWeight:'900'}}>{status.speaker}</span></p>
                 <p>Kamera Durumu: <span style={{fontWeight:'900'}}>{status.camera}</span></p>
                 <p>Batarya Sağlığı: <span style={{fontWeight:'900'}}>{status.battery}</span></p>
                 <p>Kayıt Durumu: <span style={{fontWeight:'900'}}>{status.sim}</span></p>
                 <p>Garanti ve Durum: <span style={{fontWeight:'900'}}>{status.warranty}</span></p>
              </div>
            </div>

            <div style={{display:'grid', gridTemplateColumns: purchaseType ? '1fr' : '1fr 1fr', gap:'20px', marginBottom:'30px', textAlign:'center'}}>
                {purchaseType === 'NAKİT' && (
                  <div style={{border:'3px solid black', padding:'15px', borderRadius:'15px'}}>
                    <p style={{fontSize:'10px', fontWeight:'900', textTransform:'uppercase', marginBottom:'3px', color:'#666'}}>Ödenecek Nakit Tutarı</p>
                    <p style={{fontSize:'28px', fontWeight:'900', fontStyle:'italic', margin:0}}>{finalCashPrice.toLocaleString()} TL</p>
                  </div>
                )}
                {purchaseType === 'TAKAS' && (
                  <div style={{border:'3px solid black', padding:'15px', borderRadius:'15px', backgroundColor:'#f8f8f8'}}>
                    <p style={{fontSize:'10px', fontWeight:'900', textTransform:'uppercase', marginBottom:'3px', color:'#666'}}>Takas Bedeli</p>
                    <p style={{fontSize:'28px', fontWeight:'900', fontStyle:'italic', margin:0}}>{finalTradePrice.toLocaleString()} TL</p>
                  </div>
                )}
            </div>

            <div style={{fontSize:'9px', fontWeight:'900', fontStyle:'italic', lineHeight:'1.5', marginBottom:'60px', backgroundColor:'#fdfdfd', padding:'15px', border:'1px solid #eee', borderRadius:'10px'}}>
              BEYAN VE TAAHHÜT: Cihaz mülkiyeti şahsıma ait olup, yukarıda belirtilen teknik durumun doğruluğunu ve tüm yasal sorumluluğu kabul ederim. Cihazdaki verilerin silinmesinden satıcı sorumlu tutulamaz.
            </div>
            
            <div style={{display:'grid', gridTemplateColumns:'1fr 1fr', gap:'100px', textAlign:'center'}}>
              <div style={{borderTop:'2px solid black', paddingTop:'10px', fontWeight:'900', fontSize:'12px', textTransform:'uppercase', fontStyle:'italic'}}>Müşteri İmza</div>
              <div style={{borderTop:'2px solid black', paddingTop:'10px', fontWeight:'900', fontSize:'12px', textTransform:'uppercase', fontStyle:'italic'}}>{isZumay ? 'CNETMOBIL PARTNER YETKİLİ' : 'CNETMOBIL YETKİLİ'}</div>
            </div>
        </div>
      )}

      {adminSheetEditor && (
        <AdminDynamicSheetEditor
          target={adminSheetEditor}
          onClose={() => setAdminSheetEditor(null)}
          onSaved={async () => {
            await refreshDataCache();
          }}
        />
      )}
    </div>
  );
}
