"use client";

import React, { useEffect, useRef, useState } from "react";
import N11IlanAc from "../N11Yeni/N11IlanAc";
import * as XLSX from "xlsx";
import {
  downloadCihazTalepTemplate,
  parseCihazTalepBulkXlsx,
  type CihazTalepBulkRow,
} from "./cihazTalepExcel";

// Veritabanından gelen ISO zamanı (UTC) Türkiye saatiyle "gg.aa.yyyy ss:dd" yazar.
// Tarih değilse (eski/elle girilmiş metin) olduğu gibi döner.
function trTarihSaat(value: unknown): string {
  const s = String(value ?? '').trim();
  if (!s) return '';
  if (!/^\d{4}-\d{2}-\d{2}T/.test(s)) return s;
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return s;
  return new Intl.DateTimeFormat('tr-TR', {
    timeZone: 'Europe/Istanbul',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(d);
}

type CihazTalepProps = {
  cihazTalepData: any[][];
  setCihazTalepData: React.Dispatch<React.SetStateAction<any[][]>>;
  cihazTalepSearch: string;
  setCihazTalepSearch: React.Dispatch<React.SetStateAction<string>>;
  cihazTalepPage: number;
  setCihazTalepPage: React.Dispatch<React.SetStateAction<number>>;
  openActiveRequestsSignal: number;
  selectedBranch: string;
  stockSourceBranch?: 'CNET' | 'MERKEZ' | 'CMR' | 'CADDE' | 'KAPAKLI' | 'SARAY';
  isAdmin: boolean;
  isMasterAccess: boolean;
  isSuperAdminUser: boolean;
  refreshDataCache: () => Promise<void>;
  sheetFetchedAtRef: { current: Record<string, number> };
  loadSheetsForCurrentScreen: (force?: boolean) => Promise<void>;
};

export default function CihazTalep({
  cihazTalepData,
  setCihazTalepData,
  cihazTalepSearch,
  setCihazTalepSearch,
  cihazTalepPage,
  setCihazTalepPage,
  openActiveRequestsSignal,
  selectedBranch,
  stockSourceBranch,
  isAdmin,
  isMasterAccess,
  isSuperAdminUser,
  refreshDataCache,
  sheetFetchedAtRef,
  loadSheetsForCurrentScreen,
}: CihazTalepProps) {
const [talepSaving, setTalepSaving] = useState(false);
const [gonderildiLoadingIndex, setGonderildiLoadingIndex] = useState<number | null>(null);
const [redLoadingIndex, setRedLoadingIndex] = useState<number | null>(null);
const [deleteTalepLoadingIndex, setDeleteTalepLoadingIndex] = useState<number | null>(null);
const [aktifTaleplerModalOpen, setAktifTaleplerModalOpen] = useState(false);
const [selectedTalepRowIndexes, setSelectedTalepRowIndexes] = useState<Set<number>>(new Set());
const [topluGonderLoading, setTopluGonderLoading] = useState(false);
const [transferBekleyenModalOpen, setTransferBekleyenModalOpen] = useState(false);
const [hareketGecmisiModalOpen, setHareketGecmisiModalOpen] = useState(false);
const [hareketGecmisiLoading, setHareketGecmisiLoading] = useState(false);
const [hareketGecmisiError, setHareketGecmisiError] = useState('');
const [hareketGecmisiRows, setHareketGecmisiRows] = useState<any[]>([]);
const [hareketGecmisiPeriod, setHareketGecmisiPeriod] = useState<'TODAY' | 'YESTERDAY' | 'CUSTOM'>('TODAY');
const [hareketGecmisiDateFrom, setHareketGecmisiDateFrom] = useState('');
const [hareketGecmisiDateTo, setHareketGecmisiDateTo] = useState('');
const [hareketGecmisiImei, setHareketGecmisiImei] = useState('');
const [hareketGecmisiEventType, setHareketGecmisiEventType] = useState('ALL');
const [imeiKarti, setImeiKarti] = useState<any>(null);
const [imeiKartiHata, setImeiKartiHata] = useState('');

// ======================================================
// POSTGRESQL MAĞAZA STOK KÖPRÜSÜ
// Görsel aynı kalır; sadece veri / işlem kaynağı yeni stok API olur.
// ======================================================
const [postgresCihazTalepData, setPostgresCihazTalepData] = useState<any[][]>([]);
const [postgresCanManage, setPostgresCanManage] = useState(false);
const [postgresCapacity, setPostgresCapacity] = useState<any>(null);
const [postgresRequests, setPostgresRequests] = useState<any[]>([]);
const [postgresLoading, setPostgresLoading] = useState(false);
const [postgresError, setPostgresError] = useState('');

// ======================================================
// YÖNETİCİ + CNET EXCEL DETAY TOPLU GÜNCELLEME
// ======================================================
const cnetDetailExcelInputRef = useRef<HTMLInputElement | null>(null);
const [cnetDetailExcelBusy, setCnetDetailExcelBusy] = useState(false);

// ======================================================
// CİHAZ ADI + CNET DETAY KONTROLÜ
// ======================================================
// WingSM model alanında marka zaten varsa ekranda tekrar marka ekleme.
// Örn: brand=APPLE + model=APPLE IPHONE 13 => APPLE IPHONE 13
//      brand=APPLE + model=IPHONE 13       => APPLE IPHONE 13
const combineBrandModelSafely = (brandValue: unknown, modelValue: unknown) => {
  const brand = String(brandValue ?? '').trim();
  const model = String(modelValue ?? '').trim();

  if (!brand) return model;
  if (!model) return brand;

  const normalizedBrand = brand.toLocaleUpperCase('tr-TR');
  const normalizedModel = model.toLocaleUpperCase('tr-TR');

  if (
    normalizedModel === normalizedBrand ||
    normalizedModel.startsWith(`${normalizedBrand} `)
  ) {
    return model;
  }

  return `${brand} ${model}`.trim();
};

// Bu kural SADECE CNET deposundaki cihazlar için geçerlidir.
// CNET cihazı talep edilebilmesi için 6 detayın tamamı dolu olmalıdır.
const getCnetMissingDetailsFromRow = (row: any[]) => {
  if (stockSourceBranch !== 'CNET') return [] as string[];

  const missing: string[] = [];

  const color = String(row?.[2] ?? '').trim();
  const normalizedColor = color.toLocaleUpperCase('tr-TR');
  const unusableColors = [
    '-',
    '—',
    'DİĞER',
    'DIGER',
    'OTHER',
    'UNKNOWN',
    'BİLİNMİYOR',
    'BILINMIYOR',
  ];

  if (!color || unusableColors.includes(normalizedColor)) {
    missing.push('Renk');
  }

  const batteryText = String(row?.[3] ?? '').replace(/[^0-9]/g, '').trim();
  const batteryPercent = Number(batteryText);

  if (
    !batteryText ||
    !Number.isInteger(batteryPercent) ||
    batteryPercent < 0 ||
    batteryPercent > 100
  ) {
    missing.push('Pil');
  }

  if (!String(row?.[4] ?? '').trim()) missing.push('Grade');
  if (!String(row?.[5] ?? '').trim()) missing.push('Garanti');
  if (!String(row?.[6] ?? '').trim()) missing.push('Değişen Parça');
  if (!String(row?.[7] ?? '').trim()) missing.push('Kutu / Fatura');

  return missing;
};

const loadPostgresStock = async () => {
  if (!stockSourceBranch) return;

  setPostgresLoading(true);
  setPostgresError('');

  try {
    const [stockRes, requestRes] = await Promise.all([
      fetch(`/api/stock/devices?branch=${encodeURIComponent(stockSourceBranch)}`, {
        method: 'GET',
        cache: 'no-store',
        credentials: 'same-origin',
      }),
      fetch('/api/stock/requests', {
        method: 'GET',
        cache: 'no-store',
        credentials: 'same-origin',
      }),
    ]);

    const stockJson = await stockRes.json().catch(() => ({}));
    const requestJson = await requestRes.json().catch(() => ({}));

    if (!stockRes.ok || !stockJson?.success) {
      throw new Error(stockJson?.error || 'Mağaza stoğu alınamadı.');
    }

    if (!requestRes.ok || !requestJson?.success) {
      throw new Error(requestJson?.error || 'Talep bilgileri alınamadı.');
    }

    setPostgresCanManage(Boolean(stockJson?.canManage));
    setPostgresCapacity(stockJson?.capacity || null);

    const requests = Array.isArray(requestJson?.requests)
      ? requestJson.requests
      : [];

    setPostgresRequests(requests);

    const activeRequestByDevice = new Map<number, any>();

    for (const request of requests) {
      if (
        request &&
        ['PENDING', 'SENT', 'TRANSFER_WAITING'].includes(
          String(request.request_status || '')
        )
      ) {
        activeRequestByDevice.set(Number(request.device_id), request);
      }
    }

    const header = [
      'MARKA MODEL',
      'HAFIZA',
      'RENK',
      'PİL',
      'GRADE',
      'GARANTİ',
      'DEĞİŞEN PARÇA',
      'KUTU FATURA',
      'STOK',
      'TALEPLER',
      'TALEP TARİHİ',
      'DURUM',
      'KARAR TARİHİ',
      'RED NEDENİ',
      'TALEP ADET',
      'IMEI',
      'DEVICE_ID',
      'REQUEST_ID',
      'VODAFONE FİYAT',
    ];

    const devices = Array.isArray(stockJson?.devices)
      ? stockJson.devices
      : [];

    const rows = devices.map((device: any) => {
      const request = activeRequestByDevice.get(Number(device.id));

      let talepMagaza = '';
      let talepDurum = '';
      let talepTarihi = '';
      let kararTarihi = '';
      let redNedeni = '';
      let requestId = '';

      if (request) {
        talepMagaza = String(request.requester_branch_code || '');
        talepTarihi = trTarihSaat(request.requested_at);
        kararTarihi = trTarihSaat(
          request.sent_at ||
          request.decision_at ||
          request.completed_at ||
          ''
        );
        redNedeni = String(request.reject_reason || '');
        requestId = String(request.request_id || '');

        if (request.request_status === 'TRANSFER_WAITING') {
          talepDurum = 'GÖNDERİLDİ';
        }
      } else if (device.status === 'REQUESTED') {
        // Kullanıcının görme yetkisinde olmayan başka mağaza talebi.
        // Cihaz tekrar talep edilemesin.
        talepMagaza = 'BAŞKA MAĞAZA TALEBİ';
      } else if (device.status === 'TRANSFER_WAITING') {
        talepMagaza = 'TRANSFER';
        talepDurum = 'GÖNDERİLDİ';
      }

      const stockCount =
        device.status === 'AVAILABLE' ||
        device.status === 'REQUESTED' ||
        device.status === 'TRANSFER_WAITING'
          ? 1
          : 0;

      const brand = String(device.brand || '').trim();
      const model = String(device.model || '').trim();
      const markaModel = combineBrandModelSafely(brand, model);

      return [
        markaModel || '-',
        String(device.memory || ''),
        String(device.color || ''),
        device.battery_percent === null ||
        device.battery_percent === undefined
          ? ''
          : `%${device.battery_percent}`,
        String(device.grade || ''),
        String(device.warranty || ''),
        String(device.changed_parts || ''),
        String(device.box_invoice || ''),
        stockCount,
        talepMagaza,
        talepTarihi,
        talepDurum,
        kararTarihi,
        redNedeni,
        request ? 1 : 0,
        String(device.imei || ''),
        Number(device.id),
        requestId ? Number(requestId) : null,
        // Vodafone fiyatı sadece CNET/Merkez yönetimine gelir (sunucu diğerlerine göndermez).
        device.vodafone_price === null || device.vodafone_price === undefined
          ? null
          : Number(device.vodafone_price),
      ];
    });

    setPostgresCihazTalepData([header, ...rows]);
  } catch (error: any) {
    console.error('PostgreSQL cihaz talep yükleme hatası:', error);
    setPostgresCihazTalepData([]);
    setPostgresCanManage(false);
    setPostgresCapacity(null);
    setPostgresRequests([]);
    setPostgresError(error?.message || 'Mağaza stoğu alınamadı.');
  } finally {
    setPostgresLoading(false);
  }
};

useEffect(() => {
  if (!stockSourceBranch) return;
  void loadPostgresStock();
  // eslint-disable-next-line react-hooks/exhaustive-deps
}, [stockSourceBranch]);

const effectiveCihazTalepData =
  stockSourceBranch ? postgresCihazTalepData : cihazTalepData;

useEffect(() => {
  if (openActiveRequestsSignal > 0) {
    setAktifTaleplerModalOpen(true);
  }
}, [openActiveRequestsSignal]);
// --- CİHAZ TALEP V2 GÖRÜNÜM STATE'LERİ ---

const [cihazTalepMarkaFilter, setCihazTalepMarkaFilter] = useState('TÜMÜ');
const [cihazTalepHafizaFilter, setCihazTalepHafizaFilter] = useState('TÜMÜ');
const [cihazTalepRenkFilter, setCihazTalepRenkFilter] = useState('TÜMÜ');
const [cihazTalepGradeFilter, setCihazTalepGradeFilter] = useState('TÜMÜ');
const [cihazTalepDurumFilter, setCihazTalepDurumFilter] = useState('TÜMÜ');

const [cihazTalepPerPage, setCihazTalepPerPage] = useState(10);

type CihazTalepDialog =
  | null
  | { type: 'adet'; rowIndex: number; modelName: string; stokAdedi: number }
  | { type: 'gonder'; rowIndex: number; cihazAdi: string; magaza: string }
  | { type: 'toplu_gonder'; rowIndexes: number[]; count: number }
  | { type: 'red'; rowIndex: number; cihazAdi: string; magaza: string }
  | { type: 'cihaz_ekle' }
  | { type: 'cihaz_toplu_ekle' }
  | { type: 'cihaz_duzenle'; rowIndex: number; deviceId: number; imei: string; markaModel: string; hafiza: string }
  | { type: 'message'; title: string; message: string; tone?: 'success' | 'error' | 'info' };

const [cihazTalepDialog, setCihazTalepDialog] = useState<CihazTalepDialog>(null);
const [talepAdetInput, setTalepAdetInput] = useState('1');
const [redNedeniInput, setRedNedeniInput] = useState('');
const [cihazEkleSaving, setCihazEkleSaving] = useState(false);
const [cihazDuzenleSaving, setCihazDuzenleSaving] = useState(false);
// Yönetici: Düzenle → Kaydet sonrası N11 ilan açma penceresi (IMEI dolu ise pencere açık)
const [cihazDuzenleN11Ac, setCihazDuzenleN11Ac] = useState(false);
const [n11AcImei, setN11AcImei] = useState<string | null>(null);
const [cihazSilSaving, setCihazSilSaving] = useState(false);
const [cihazDuzenleForm, setCihazDuzenleForm] = useState({
  renk: '', pil: '', grade: '', garanti: '', degisenParca: '', kutuFatura: '', vodafoneFiyat: ''
});
const [bulkCihazFileName, setBulkCihazFileName] = useState('');
const [bulkCihazRows, setBulkCihazRows] = useState<CihazTalepBulkRow[]>([]);
const [bulkCihazError, setBulkCihazError] = useState('');
const [bulkCihazParsing, setBulkCihazParsing] = useState(false);
const [bulkCihazSaving, setBulkCihazSaving] = useState(false);
const [cihazEkleForm, setCihazEkleForm] = useState({
  imei: '', markaModel: '', hafiza: '', renk: '', renkDiger: '', pil: '', grade: 'MÜKEMMEL',
  garanti: '', degisenParca: 'Orijinal / Yok', kutuFatura: '', stokAdet: '1'
});

const showTalepMessage = (title: string, message: string, tone: 'success' | 'error' | 'info' = 'info') => {
  setCihazTalepDialog({ type: 'message', title, message, tone });
};

const isCnetStockSource = stockSourceBranch === 'CNET';
const isCnetOrMerkezStockSource = stockSourceBranch === 'CNET' || stockSourceBranch === 'MERKEZ';

// Excel detay işlemi SADECE yönetici mail + CNET depo ekranında görünür.
// Diğer mağazalarda ve normal personelde bu butonlar hiç render edilmez.
const canUseCnetDetailExcel = Boolean(isMasterAccess && isCnetStockSource);

// CİHAZ TALEP YETKİ AYRIMI
// ------------------------------------------------------
// 1) Super Admin: seçili tüm mağaza stoklarını yönetebilir.
// 2) Yönetici mail / master access:
//    - CNET veya MERKEZ seçiliyse kendi depo gibi DÜZENLE görür.
//    - CMR / CADDE / KAPAKLI / SARAY seçiliyse DÜZENLE görmez,
//      cihaz uygun durumdaysa TALEP OL görür.
// 3) Normal mağaza kullanıcısı:
//    - Backend'den postgresCanManage=true gelen kendi mağazasında DÜZENLE,
//    - diğer mağazalarda TALEP OL görür.
// ------------------------------------------------------
const canManageCihazStock = stockSourceBranch
  ? Boolean(
      isSuperAdminUser ||
      (isMasterAccess ? isCnetOrMerkezStockSource : postgresCanManage)
    )
  : Boolean(isAdmin || isMasterAccess || isSuperAdminUser);

// Aktif talepte Gönderildi / Red yetkisi, seçili stoğu gerçekten
// yönetebilen tarafta kalır. Böylece yönetici diğer mağazadan talep açabilir
// ama o mağazanın sahibi gibi Gönderildi / Red işlemi yapamaz.
const canManageActiveRequests = stockSourceBranch
  ? canManageCihazStock
  : Boolean(isAdmin || isMasterAccess || isSuperAdminUser);

// ------------------------------------------------------
// GARANTILI BTK YENİLEME UYGUNLUĞU (YALNIZ YÖNETİCİ)
// Seçili mağazanın stoğundaki IMEI'ler Garantili'nin BTK sorgusuyla kontrol edilir; sonuç DB'de saklanır.
// Mağaza kullanıcıları bu sütunu/butonu görmez ve istek atmaz. Garantili'de kayıt açılmaz, WingSM'e yazılmaz.
// ------------------------------------------------------
const canSeeBtk = Boolean((isAdmin || isMasterAccess || isSuperAdminUser) && stockSourceBranch);
type BtkInfo = { durum: 'UYGUN' | 'UYGUN_DEGIL' | null; mesaj: string | null };
const [btkMap, setBtkMap] = useState<Record<string, BtkInfo>>({});
const [btkOzet, setBtkOzet] = useState<{ toplam: number; uygun: number; uygunDegil: number; sorgulanmamis: number } | null>(null);
const [btkRunning, setBtkRunning] = useState(false);
const [btkProgress, setBtkProgress] = useState('');
const [btkError, setBtkError] = useState('');
const btkStopRef = useRef(false);

const loadBtk = async () => {
  if (!canSeeBtk) return;

  try {
    const response = await fetch(`/api/online/garantili/btk-stok?depo=${encodeURIComponent(String(stockSourceBranch))}`, { cache: 'no-store', credentials: 'same-origin' });
    const payload = await response.json().catch(() => null);

    if (!payload?.success) throw new Error(payload?.error || `HTTP ${response.status}`);

    const next: Record<string, BtkInfo> = {};

    for (const item of payload.rows ?? []) next[String(item.imei)] = { durum: item.durum ?? null, mesaj: item.mesaj ?? null };

    setBtkMap(next);
    setBtkOzet(payload.ozet ?? null);
  } catch (error: any) {
    setBtkError(error?.message || 'BTK durumları okunamadı.');
  }
};

useEffect(() => {
  setBtkMap({});
  setBtkOzet(null);
  setBtkError('');

  if (canSeeBtk) void loadBtk();
}, [canSeeBtk, stockSourceBranch]);

// ------------------------------------------------------
// ONLINE KANAL DURUMU (YALNIZ YÖNETİCİ): mağaza stoğundaki IMEI'ler N11 / İdefix / İKAS / Garantili'de açık mı?
// Salt okunur (veritabanından); stok açma işlemini hızlandırmak için "açılmadı / kapalı / açık" bir bakışta görünür.
// ------------------------------------------------------
type OnlineKanal = { durum: 'ACIK' | 'BEKLIYOR' | 'KAPALI' | 'YOK'; not: string | null };
type OnlineInfo = Record<'N11' | 'IDEFIX' | 'IKAS' | 'GARANTILI', OnlineKanal>;
const [onlineMap, setOnlineMap] = useState<Record<string, OnlineInfo> | null>(null);
const [onlineLoading, setOnlineLoading] = useState(false);

const loadOnline = async () => {
  if (!canSeeBtk) return;

  setOnlineLoading(true);

  try {
    const response = await fetch(`/api/online/channel-status?depo=${encodeURIComponent(String(stockSourceBranch))}`, { cache: 'no-store', credentials: 'same-origin' });
    const payload = await response.json().catch(() => null);

    if (!payload?.success) throw new Error(payload?.error || `HTTP ${response.status}`);

    setOnlineMap(payload.map ?? {});
  } catch {
    setOnlineMap(null);
  } finally {
    setOnlineLoading(false);
  }
};

useEffect(() => {
  setOnlineMap(null);

  if (canSeeBtk) void loadOnline();
}, [canSeeBtk, stockSourceBranch]);

// Yönetici filtreleri: BTK uygunluğu ve online durum (mağaza kullanıcısında hiç uygulanmaz)
const [btkFilter, setBtkFilter] = useState('TÜMÜ');
const [onlineFilter, setOnlineFilter] = useState('TÜMÜ');

const onlineGroupOf = (info: OnlineInfo): 'ACIK' | 'ACILIYOR' | 'KAPALI' | 'ACILMADI' => {
  const all = Object.values(info);

  if (all.some((item) => item.durum === 'ACIK')) return 'ACIK';
  if (all.some((item) => item.durum === 'BEKLIYOR')) return 'ACILIYOR';
  if (all.some((item) => item.durum === 'KAPALI')) return 'KAPALI';

  return 'ACILMADI';
};

const passesAdminFilters = (imei: string) => {
  if (!canSeeBtk) return true;

  if (btkFilter !== 'TÜMÜ') {
    const durum = btkMap[imei]?.durum ?? null;

    if (btkFilter === 'UYGUN' && durum !== 'UYGUN') return false;
    if (btkFilter === 'UYGUN_DEGIL' && durum !== 'UYGUN_DEGIL') return false;
    if (btkFilter === 'SORGULANMADI' && durum !== null) return false;
  }

  if (onlineFilter !== 'TÜMÜ') {
    const info = onlineMap ? onlineMap[imei] : undefined;

    // Online durum henüz yüklenmediyse / IMEI için kayıt yoksa filtre eşleşmez
    if (!info) return false;

    const acik = onlineGroupOf(info) === 'ACIK';

    if (onlineFilter === 'ACIK' && !acik) return false;
    if (onlineFilter === 'ACIKDEGIL' && acik) return false;
  }

  return true;
};

const runBtk = async () => {
  if (!canSeeBtk || btkRunning) return;

  // Haftalık kullanım: ÖNCE hiç sorgulanmamış (yeni) cihazlar, SONRA daha önce "uygun değil" çıkanlar yeniden.
  // "Uygun" çıkanlar bir daha sorgulanmaz.
  const newCount = btkOzet?.sorgulanmamis ?? 0;
  const oldRedCount = btkOzet?.uygunDegil ?? 0;
  const phases = [
    { mod: 'bekleyen' as const, initial: newCount },
    { mod: 'kirmizi' as const, initial: oldRedCount },
  ].filter((phase) => phase.initial > 0);

  if (!phases.length) return;

  btkStopRef.current = false;
  setBtkRunning(true);
  setBtkError('');

  const startedAt = new Date().toISOString();
  const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  let finishedAll = true;

  const runPhase = async (mod: 'bekleyen' | 'kirmizi', initial: number): Promise<boolean> => {
    let done = 0;
    let rateWaits = 0;
    const label = mod === 'bekleyen' ? 'yeni' : 'uygun değil tekrar';

    while (!btkStopRef.current) {
      const cycleStart = Date.now();
      const response = await fetch('/api/online/garantili/btk-stok', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mod, depo: stockSourceBranch, limit: 5, oncesi: mod === 'kirmizi' ? startedAt : undefined }),
      });
      const data = await response.json().catch(() => null);

      if (!data?.success) throw new Error(data?.error || `HTTP ${response.status}`);

      done += data.results?.length ?? 0;
      setBtkProgress(`${label} ${done}/${initial}`);

      if (data.errors?.length) setBtkError(`${data.errors.length} sorguda hata: ${String(data.errors[0]).slice(0, 140)}`);

      // Garantili dakika sınırı: hata değil, 20 sn bekleyip kaldığı yerden devam (en çok 10 kez üst üste)
      if (data.rateLimited) {
        rateWaits += 1;

        if (rateWaits > 10) {
          setBtkError("Garantili istek sınırı uzun süre açılmadı; birkaç dakika sonra tekrar Sorgula'ya basın.");

          return false;
        }

        setBtkProgress(`${label} ${done}/${initial} · Garantili sınırı, 20 sn bekleniyor`);
        await sleep(20000);
        continue;
      }

      rateWaits = 0;

      if (!data.results?.length) break;
      if (mod === 'bekleyen' && data.kalanBekleyen === 0) break;
      if (mod === 'kirmizi' && done >= initial) break;

      // Dakikada ~40 sorguyu aşmamak için her tur en az 8 sn sürsün (5 sorgu / 8 sn)
      const elapsed = Date.now() - cycleStart;

      if (elapsed < 8000) await sleep(8000 - elapsed);
    }

    return !btkStopRef.current;
  };

  try {
    for (const phase of phases) {
      const completed = await runPhase(phase.mod, phase.initial);

      if (!completed) {
        finishedAll = false;
        break;
      }
    }
  } catch (error: any) {
    finishedAll = false;
    setBtkError(error?.message || 'Sorgu yapılamadı.');
  } finally {
    setBtkRunning(false);
    setBtkProgress('');
    await loadBtk();
  }

  return finishedAll;
};



const normalizeCnetExcelHeader = (value: unknown) =>
  String(value ?? '')
    .trim()
    .toLocaleUpperCase('tr-TR')
    .replace(/İ/g, 'I')
    .replace(/Ş/g, 'S')
    .replace(/Ğ/g, 'G')
    .replace(/Ü/g, 'U')
    .replace(/Ö/g, 'O')
    .replace(/Ç/g, 'C')
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');

// Mağaza içine girildiğinde (stockSourceBranch seçiliyken) o mağazanın stok
// tablosunu Excel'e aktarır. Sadece yönetici/admin/super admin için aktif.
const canDownloadStoreStockExcel = Boolean(
  (isAdmin || isMasterAccess || isSuperAdminUser) && stockSourceBranch
);

// Excel'de BTK durumu (yalnız yönetici ekranından indirilen Excel'ler; sonuçlar DB'deki son sorgudan gelir)
const btkExcelDurum = (durum: string | null | undefined) =>
  durum === 'UYGUN' ? 'UYGUN' : durum === 'UYGUN_DEGIL' ? 'UYGUN DEĞİL' : 'SORGULANMADI';

const downloadMagazaStokExcel = () => {
  if (!canDownloadStoreStockExcel) return;

  const rows = effectiveCihazTalepData
    .slice(1)
    .filter((row) =>
      !Array.from({ length: 9 }, (_, c) => String(row?.[c] ?? '').trim()).every(
        (value) => value === ''
      )
    )
    .map((row) => ({
      MAGAZA: String(stockSourceBranch ?? '').trim(),
      IMEI: String(row?.[15] ?? '').trim(),
      MARKA_MODEL: String(row?.[0] ?? '').trim(),
      HAFIZA: String(row?.[1] ?? '').trim(),
      RENK: String(row?.[2] ?? '').trim(),
      PIL: String(row?.[3] ?? '').trim(),
      GRADE: String(row?.[4] ?? '').trim(),
      GARANTI: String(row?.[5] ?? '').trim(),
      DEGISEN_PARCA: String(row?.[6] ?? '').trim(),
      KUTU_FATURA: String(row?.[7] ?? '').trim(),
      STOK: Math.max(0, Number(row?.[8]) || 0),
      BTK_DURUM: btkExcelDurum(btkMap[String(row?.[15] ?? '').trim()]?.durum),
      BTK_NOT: btkMap[String(row?.[15] ?? '').trim()]?.durum === 'UYGUN_DEGIL' ? btkMap[String(row?.[15] ?? '').trim()]?.mesaj ?? '' : '',
    }));

  if (!rows.length) {
    showTalepMessage(
      'EXCEL OLUŞTURULAMADI',
      'Bu mağazada Excel’e aktarılacak stok bulunamadı.',
      'error'
    );
    return;
  }

  const worksheet = XLSX.utils.json_to_sheet(rows, {
    header: [
      'MAGAZA',
      'IMEI',
      'MARKA_MODEL',
      'HAFIZA',
      'RENK',
      'PIL',
      'GRADE',
      'GARANTI',
      'DEGISEN_PARCA',
      'KUTU_FATURA',
      'STOK',
      'BTK_DURUM',
      'BTK_NOT',
    ],
  });

  worksheet['!cols'] = [
    { wch: 16 },
    { wch: 19 },
    { wch: 34 },
    { wch: 12 },
    { wch: 18 },
    { wch: 9 },
    { wch: 15 },
    { wch: 18 },
    { wch: 28 },
    { wch: 22 },
    { wch: 10 },
    { wch: 16 },
    { wch: 48 },
  ];

  worksheet['!autofilter'] = {
    ref: `A1:M${rows.length + 1}`,
  };

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Stok');

  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Istanbul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());

  XLSX.writeFile(workbook, `${stockSourceBranch}_STOK_${today}.xlsx`);
};

// Tek Excel: MERKEZ (WingSM 001) HARİÇ bütün mağaza/depo stokları, MAGAZA sütunuyla.
// Her mağazanın stoğu ayrı ayrı çekilir; biri alınamazsa Excel eksik hazırlanmaz, hata gösterilir.
const GENEL_EXCEL_BRANCHES = ['CNET', 'CMR', 'CADDE', 'KAPAKLI', 'SARAY'];
const [genelExcelBusy, setGenelExcelBusy] = useState(false);

const downloadGenelStokExcel = async () => {
  if (!canDownloadStoreStockExcel || genelExcelBusy) return;

  setGenelExcelBusy(true);

  try {
    const responses = await Promise.all(
      GENEL_EXCEL_BRANCHES.map(async (branch) => {
        const res = await fetch(`/api/stock/devices?branch=${encodeURIComponent(branch)}`, {
          method: 'GET',
          cache: 'no-store',
          credentials: 'same-origin',
        });
        const payload = await res.json().catch(() => ({}));

        if (!res.ok || !payload?.success) {
          throw new Error(`${branch}: ${payload?.error || 'stok alınamadı'}`);
        }

        return { branch, devices: Array.isArray(payload?.devices) ? payload.devices : [] };
      })
    );

    // BTK durumları (tek istek, tüm stok). Alınamazsa Excel yine hazırlanır, sütun 'ALINAMADI' yazar.
    let btkAll: Record<string, { durum: string | null; mesaj: string | null }> | null = {};

    try {
      const btkRes = await fetch('/api/online/garantili/btk-stok', { method: 'GET', cache: 'no-store', credentials: 'same-origin' });
      const btkPayload = await btkRes.json().catch(() => null);

      if (!btkPayload?.success) throw new Error('btk');

      for (const item of btkPayload.rows ?? []) btkAll[String(item.imei)] = { durum: item.durum ?? null, mesaj: item.mesaj ?? null };
    } catch {
      btkAll = null;
    }

    const rows = responses.flatMap(({ branch, devices }) =>
      devices.map((device: any) => ({
        MAGAZA: branch,
        IMEI: String(device?.imei ?? '').trim(),
        MARKA_MODEL: combineBrandModelSafely(
          String(device?.brand ?? '').trim(),
          String(device?.model ?? '').trim()
        ),
        HAFIZA: String(device?.memory ?? '').trim(),
        RENK: String(device?.color ?? '').trim(),
        PIL:
          device?.battery_percent === null || device?.battery_percent === undefined
            ? ''
            : `%${device.battery_percent}`,
        GRADE: String(device?.grade ?? '').trim(),
        GARANTI: String(device?.warranty ?? '').trim(),
        DEGISEN_PARCA: String(device?.changed_parts ?? '').trim(),
        KUTU_FATURA: String(device?.box_invoice ?? '').trim(),
        STOK: ['AVAILABLE', 'REQUESTED', 'TRANSFER_WAITING'].includes(String(device?.status ?? '')) ? 1 : 0,
        BTK_DURUM: btkAll === null ? 'ALINAMADI' : btkExcelDurum(btkAll[String(device?.imei ?? '').trim()]?.durum),
        BTK_NOT:
          btkAll !== null && btkAll[String(device?.imei ?? '').trim()]?.durum === 'UYGUN_DEGIL'
            ? btkAll[String(device?.imei ?? '').trim()]?.mesaj ?? ''
            : '',
      }))
    );

    if (!rows.length) {
      showTalepMessage('EXCEL OLUŞTURULAMADI', 'Excel’e aktarılacak stok bulunamadı.', 'error');
      return;
    }

    const header = [
      'MAGAZA',
      'IMEI',
      'MARKA_MODEL',
      'HAFIZA',
      'RENK',
      'PIL',
      'GRADE',
      'GARANTI',
      'DEGISEN_PARCA',
      'KUTU_FATURA',
      'STOK',
      'BTK_DURUM',
      'BTK_NOT',
    ];
    const worksheet = XLSX.utils.json_to_sheet(rows, { header });

    worksheet['!cols'] = [16, 19, 34, 12, 18, 9, 15, 18, 28, 22, 10, 16, 48].map((wch) => ({ wch }));
    worksheet['!autofilter'] = { ref: `A1:M${rows.length + 1}` };

    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Genel Stok');

    const today = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Istanbul',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());

    XLSX.writeFile(workbook, `GENEL_STOK_MERKEZ_HARIC_${today}.xlsx`);
  } catch (error: any) {
    showTalepMessage(
      'EXCEL OLUŞTURULAMADI',
      error?.message || 'Genel stok Excel’i hazırlanamadı.',
      'error'
    );
  } finally {
    setGenelExcelBusy(false);
  }
};

const downloadCnetDetailExcel = () => {
  if (!canUseCnetDetailExcel || cnetDetailExcelBusy) return;

  const rows = effectiveCihazTalepData
    .slice(1)
    .filter((row) => String(row?.[15] ?? '').trim())
    .map((row) => ({
      IMEI: String(row?.[15] ?? '').trim(),
      MARKA_MODEL: String(row?.[0] ?? '').trim(),
      HAFIZA: String(row?.[1] ?? '').trim(),
      RENK: String(row?.[2] ?? '').trim(),
      PIL: String(row?.[3] ?? '').replace(/[^0-9]/g, '').trim(),
      GRADE: String(row?.[4] ?? '').trim(),
      GARANTI: String(row?.[5] ?? '').trim(),
      DEGISEN_PARCA: String(row?.[6] ?? '').trim(),
      KUTU_FATURA: String(row?.[7] ?? '').trim(),
    }));

  if (!rows.length) {
    showTalepMessage(
      'EXCEL OLUŞTURULAMADI',
      'CNET deposunda Excel’e aktarılacak cihaz bulunamadı.',
      'error'
    );
    return;
  }

  const worksheet = XLSX.utils.json_to_sheet(rows, {
    header: [
      'IMEI',
      'MARKA_MODEL',
      'HAFIZA',
      'RENK',
      'PIL',
      'GRADE',
      'GARANTI',
      'DEGISEN_PARCA',
      'KUTU_FATURA',
    ],
  });

  worksheet['!cols'] = [
    { wch: 19 },
    { wch: 34 },
    { wch: 12 },
    { wch: 18 },
    { wch: 9 },
    { wch: 15 },
    { wch: 18 },
    { wch: 28 },
    { wch: 22 },
  ];

  worksheet['!autofilter'] = {
    ref: `A1:I${rows.length + 1}`,
  };

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'CNET Detay');

  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Istanbul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());

  XLSX.writeFile(workbook, `CNET_CIHAZ_DETAY_${today}.xlsx`);
};

const handleCnetDetailExcelUpload = async (file: File | null) => {
  if (!file || !canUseCnetDetailExcel || cnetDetailExcelBusy) return;

  const lowerName = file.name.toLocaleLowerCase('tr-TR');

  if (!lowerName.endsWith('.xlsx')) {
    showTalepMessage(
      'GEÇERSİZ DOSYA',
      'Lütfen EXCEL DETAY İNDİR ile oluşturulan .xlsx dosyasını seçin.',
      'error'
    );
    return;
  }

  setCnetDetailExcelBusy(true);

  try {
    const workbook = XLSX.read(await file.arrayBuffer(), {
      type: 'array',
      cellDates: false,
    });

    const firstSheetName = workbook.SheetNames[0];
    const worksheet = firstSheetName
      ? workbook.Sheets[firstSheetName]
      : null;

    if (!worksheet) {
      throw new Error('Excel içinde okunabilir sayfa bulunamadı.');
    }

    const matrix = XLSX.utils.sheet_to_json<any[]>(worksheet, {
      header: 1,
      defval: '',
      raw: false,
      blankrows: false,
    });

    if (!matrix.length) {
      throw new Error('Excel dosyası boş.');
    }

    const headerRow = Array.isArray(matrix[0]) ? matrix[0] : [];
    const headerMap = new Map<string, number>();

    headerRow.forEach((header, index) => {
      const normalized = normalizeCnetExcelHeader(header);
      if (normalized) headerMap.set(normalized, index);
    });

    const requiredHeaders = [
      'IMEI',
      'RENK',
      'PIL',
      'GRADE',
      'GARANTI',
      'DEGISEN_PARCA',
      'KUTU_FATURA',
    ];

    const missingHeaders = requiredHeaders.filter(
      (header) => !headerMap.has(header)
    );

    if (missingHeaders.length > 0) {
      throw new Error(
        `Excel başlıkları değiştirilmiş veya eksik. Eksik: ${missingHeaders.join(', ')}`
      );
    }

    const getCell = (row: any[], key: string) => {
      const index = headerMap.get(key);
      return typeof index === 'number' ? row?.[index] : '';
    };

    const updates: Array<{
      imei: string;
      color: string;
      batteryPercent: number;
      grade: string;
      warranty: string;
      changedParts: string;
      boxInvoice: string;
    }> = [];

    const localErrors: string[] = [];
    const seenImeis = new Set<string>();

    matrix.slice(1).forEach((rawRow, index) => {
      const row = Array.isArray(rawRow) ? rawRow : [];
      const excelRow = index + 2;

      const imei = String(getCell(row, 'IMEI') ?? '')
        .replace(/\s+/g, '')
        .trim();

      const color = String(getCell(row, 'RENK') ?? '').trim();
      const batteryText = String(getCell(row, 'PIL') ?? '')
        .replace('%', '')
        .trim();
      const grade = String(getCell(row, 'GRADE') ?? '').trim();
      const warranty = String(getCell(row, 'GARANTI') ?? '').trim();
      const changedParts = String(
        getCell(row, 'DEGISEN_PARCA') ?? ''
      ).trim();
      const boxInvoice = String(getCell(row, 'KUTU_FATURA') ?? '').trim();

      const rowHasAnyValue = row.some(
        (value) => String(value ?? '').trim() !== ''
      );

      if (!rowHasAnyValue) return;

      if (!/^[0-9]{14,16}$/.test(imei)) {
        localErrors.push(`${excelRow}. satır: IMEI geçersiz.`);
        return;
      }

      if (seenImeis.has(imei)) {
        localErrors.push(`${excelRow}. satır: Aynı IMEI birden fazla kez var.`);
        return;
      }

      seenImeis.add(imei);

      const batteryPercent = Number(batteryText);

      if (
        !color ||
        !batteryText ||
        !Number.isInteger(batteryPercent) ||
        batteryPercent < 0 ||
        batteryPercent > 100 ||
        !grade ||
        !warranty ||
        !changedParts ||
        !boxInvoice
      ) {
        localErrors.push(
          `${excelRow}. satır (${imei}): Renk, Pil, Grade, Garanti, Değişen Parça ve Kutu/Fatura eksiksiz olmalı.`
        );
        return;
      }

      updates.push({
        imei,
        color,
        batteryPercent,
        grade,
        warranty,
        changedParts,
        boxInvoice,
      });
    });

    if (localErrors.length > 0) {
      throw new Error(
        `${localErrors.slice(0, 5).join('\n')}${
          localErrors.length > 5
            ? `\n+${localErrors.length - 5} hata daha`
            : ''
        }`
      );
    }

    if (!updates.length) {
      throw new Error('Güncellenecek cihaz satırı bulunamadı.');
    }

    const confirmed = window.confirm(
      `${updates.length} CNET cihazının detayları IMEI üzerinden toplu güncellenecek.\n\n` +
        `Renk, Pil, Grade, Garanti, Değişen Parça ve Kutu/Fatura alanları Excel'deki değerlerle değiştirilecek.\n\n` +
        `Devam edilsin mi?`
    );

    if (!confirmed) return;

    const response = await fetch('/api/stock/devices/details-bulk', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      credentials: 'same-origin',
      body: JSON.stringify({ updates }),
    });

    const result = await response.json().catch(() => ({}));

    if (!response.ok || !result?.success) {
      const backendErrors = Array.isArray(result?.errors)
        ? result.errors
            .slice(0, 5)
            .map((item: any) =>
              `${item?.row ? `${item.row}. satır` : 'Satır'}${
                item?.imei ? ` (${item.imei})` : ''
              }: ${item?.error || 'Hata'}`
            )
            .join('\n')
        : '';

      throw new Error(
        backendErrors ||
          result?.error ||
          'Excel detayları toplu güncellenemedi.'
      );
    }

    await loadPostgresStock();

    showTalepMessage(
      'EXCEL GÜNCELLEME TAMAMLANDI',
      `${Number(result?.updatedCount || updates.length)} CNET cihazının detayları IMEI üzerinden güncellendi.`,
      'success'
    );
  } catch (error: any) {
    showTalepMessage(
      'EXCEL YÜKLENEMEDİ',
      error?.message || 'Excel detay güncelleme sırasında hata oluştu.',
      'error'
    );
  } finally {
    setCnetDetailExcelBusy(false);
    if (cnetDetailExcelInputRef.current) {
      cnetDetailExcelInputRef.current.value = '';
    }
  }
};

const openCihazDuzenleModal = (rowIndex: number) => {
  if (!stockSourceBranch || !canManageCihazStock) {
    showTalepMessage('YETKİ GEREKLİ', 'Yalnızca kendi mağazanızdaki cihazı düzenleyebilirsiniz.', 'error');
    return;
  }

  const row = effectiveCihazTalepData[rowIndex - 1];
  if (!row) {
    showTalepMessage('CİHAZ BULUNAMADI', 'Düzenlenecek cihaz kaydı bulunamadı.', 'error');
    return;
  }

  const deviceId = Number(row?.[16]);
  const imei = String(row?.[15] || '').trim();
  if (!Number.isInteger(deviceId) || deviceId < 1 || !imei) {
    showTalepMessage('CİHAZ BULUNAMADI', 'PostgreSQL cihaz kimliği bulunamadı.', 'error');
    return;
  }

  setCihazDuzenleN11Ac(false);
  setCihazDuzenleForm({
    renk: String(row?.[2] || ''),
    pil: String(row?.[3] || '').replace(/[^0-9]/g, ''),
    grade: String(row?.[4] || ''),
    garanti: String(row?.[5] || ''),
    degisenParca: String(row?.[6] || ''),
    kutuFatura: String(row?.[7] || ''),
    vodafoneFiyat:
      row?.[18] === null || row?.[18] === undefined || row?.[18] === ''
        ? ''
        : String(Math.round(Number(row[18]))),
  });

  setCihazTalepDialog({
    type: 'cihaz_duzenle',
    rowIndex,
    deviceId,
    imei,
    markaModel: String(row?.[0] || ''),
    hafiza: String(row?.[1] || ''),
  });
};

const submitCihazDuzenle = async () => {
  if (!cihazTalepDialog || cihazTalepDialog.type !== 'cihaz_duzenle') return;
  if (!stockSourceBranch || !canManageCihazStock || cihazDuzenleSaving) return;

  const pilText = String(cihazDuzenleForm.pil || '').replace(/[^0-9]/g, '');
  const batteryPercent = pilText === '' ? null : Number(pilText);

  if (batteryPercent !== null && (!Number.isInteger(batteryPercent) || batteryPercent < 0 || batteryPercent > 100)) {
    showTalepMessage('GEÇERSİZ PİL', 'Pil yüzdesi 0 ile 100 arasında olmalıdır.', 'error');
    return;
  }

  setCihazDuzenleSaving(true);

  try {
    const response = await fetch('/api/stock/devices', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({
        deviceId: cihazTalepDialog.deviceId,
        color: cihazDuzenleForm.renk.trim(),
        batteryPercent,
        grade: cihazDuzenleForm.grade.trim(),
        warranty: cihazDuzenleForm.garanti.trim(),
        changedParts: cihazDuzenleForm.degisenParca.trim(),
        boxInvoice: cihazDuzenleForm.kutuFatura.trim(),
        ...(stockSourceBranch === 'CNET'
          ? { vodafonePrice: cihazDuzenleForm.vodafoneFiyat.trim() }
          : {}),
      }),
    });

    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result?.success) {
      showTalepMessage('GÜNCELLENEMEDİ', result?.error || 'Cihaz detayları güncellenemedi.', 'error');
      return;
    }

    const n11Imei = canSeeBtk && cihazDuzenleN11Ac ? cihazTalepDialog.imei : null;

    setCihazTalepDialog(null);
    await loadPostgresStock();

    if (n11Imei) {
      setN11AcImei(n11Imei);
    } else {
      showTalepMessage('CİHAZ GÜNCELLENDİ', `${cihazTalepDialog.imei} IMEI cihazın detayları güncellendi.`, 'success');
    }
  } catch {
    showTalepMessage('GÜNCELLENEMEDİ', 'Cihaz detayları güncellenirken bağlantı hatası oluştu.', 'error');
  } finally {
    setCihazDuzenleSaving(false);
  }
};


const deleteTestCihaz = async () => {
  if (!cihazTalepDialog || cihazTalepDialog.type !== 'cihaz_duzenle') return;
  if (!stockSourceBranch || !isSuperAdminUser || cihazSilSaving) return;

  const imei = String(cihazTalepDialog.imei || '').trim();

  const firstConfirm = window.confirm(
    `${imei} IMEI numaralı TEST cihazı tamamen silinecek.\n\n` +
    `Bu işlem cihazı, bağlı talep/transfer kayıtlarını ve test hareket geçmişini kaldırır.\n` +
    `GERİ ALINAMAZ.\n\nDevam etmek istiyor musunuz?`
  );

  if (!firstConfirm) return;

  const typedImei = window.prompt(
    `Güvenlik için silmek istediğiniz IMEI'yi aynen yazın:\n${imei}`
  );

  if (typedImei === null) return;

  if (String(typedImei).trim() !== imei) {
    showTalepMessage(
      'IMEI EŞLEŞMEDİ',
      'Yazdığınız IMEI cihazın IMEI bilgisiyle eşleşmedi. Silme işlemi yapılmadı.',
      'error'
    );
    return;
  }

  setCihazSilSaving(true);

  try {
    const response = await fetch('/api/stock/devices', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({
        deviceId: cihazTalepDialog.deviceId,
        imei,
        confirmImei: imei,
      }),
    });

    const result = await response.json().catch(() => ({}));

    if (!response.ok || !result?.success) {
      showTalepMessage(
        'CİHAZ SİLİNEMEDİ',
        result?.error || 'Test cihazı silinemedi.',
        'error'
      );
      return;
    }

    setCihazTalepDialog(null);
    await loadPostgresStock();

    showTalepMessage(
      'TEST CİHAZI SİLİNDİ',
      `${imei} IMEI numaralı test cihazı ve bağlı test kayıtları tamamen silindi.`,
      'success'
    );
  } catch {
    showTalepMessage(
      'CİHAZ SİLİNEMEDİ',
      'Test cihazı silinirken bağlantı hatası oluştu.',
      'error'
    );
  } finally {
    setCihazSilSaving(false);
  }
};

const inferStockBrand = (value: string) => {
  const raw = String(value || '').trim();
  const upper = raw.toLocaleUpperCase('tr-TR');

  if (upper.startsWith('IPH') || upper.startsWith('IPHONE') || upper.startsWith('APPLE')) return 'Apple';
  if (upper.startsWith('SAM') || upper.startsWith('SAMSUNG')) return 'Samsung';
  if (upper.startsWith('XIAOMI') || upper.startsWith('REDMI') || upper.startsWith('POCO')) return 'Xiaomi';
  if (upper.startsWith('HONOR')) return 'Honor';
  if (upper.startsWith('HUAWEI')) return 'Huawei';
  if (upper.startsWith('REALME')) return 'Realme';
  if (upper.startsWith('OPPO')) return 'Oppo';
  if (upper.startsWith('VIVO')) return 'Vivo';
  if (upper.startsWith('NUBIA')) return 'Nubia';

  return raw.split(/\s+/)[0] || 'Diğer';
};


const openCihazEkleModal = () => {
  if (!canManageCihazStock) {
    showTalepMessage(
      'YETKİ GEREKLİ',
      stockSourceBranch
        ? 'Yalnızca seçili mağazanın kendi kullanıcıları veya Super Admin stok ekleyebilir.'
        : 'Cihaz ekleme işlemi yalnızca yönetici girişi ile yapılabilir.',
      'error'
    );
    return;
  }
  setCihazEkleForm({
    imei: '', markaModel: '', hafiza: '', renk: '', renkDiger: '', pil: '', grade: 'MÜKEMMEL',
    garanti: '', degisenParca: 'Orijinal / Yok', kutuFatura: '', stokAdet: '1'
  });
  setCihazTalepDialog({ type: 'cihaz_ekle' });
};


const openTopluCihazEkleModal = () => {
  if (!canManageCihazStock) {
    showTalepMessage(
      'YETKİ GEREKLİ',
      stockSourceBranch
        ? 'Yalnızca seçili mağazanın kendi kullanıcıları veya Super Admin toplu stok ekleyebilir.'
        : 'Toplu cihaz ekleme işlemi yalnızca yetkili yönetici tarafından yapılabilir.',
      'error'
    );
    return;
  }

  setBulkCihazFileName('');
  setBulkCihazRows([]);
  setBulkCihazError('');
  setBulkCihazParsing(false);
  setBulkCihazSaving(false);
  setCihazTalepDialog({
    type: 'cihaz_toplu_ekle',
  });
};

const handleTopluCihazExcelSec = async (
  file: File | null
) => {
  setBulkCihazRows([]);
  setBulkCihazError('');
  setBulkCihazFileName(
    file?.name || ''
  );

  if (!file) return;

  setBulkCihazParsing(true);

  try {
    const rows =
      await parseCihazTalepBulkXlsx(file);

    setBulkCihazRows(rows);
  } catch (error: any) {
    setBulkCihazError(
      error?.message ||
      'Excel dosyası okunamadı.'
    );
  } finally {
    setBulkCihazParsing(false);
  }
};

const submitTopluCihazEkle = async () => {
  if (!canManageCihazStock) return;

  if (!bulkCihazRows.length) {
    setBulkCihazError(
      'Önce doldurulmuş Excel şablonunu seçin.'
    );
    return;
  }

  if (stockSourceBranch) {
    if (
      !confirm(
        `${bulkCihazRows.length} IMEI ${stockSourceBranch} stoğuna eklenecek. Onaylıyor musunuz?`
      )
    ) {
      return;
    }

    setBulkCihazSaving(true);
    setBulkCihazError('');

    try {
      const devices = bulkCihazRows.map((item) => {
        const pilText = String(item.pil || '').replace(/[^0-9]/g, '');
        const batteryPercent = pilText === '' ? null : Number(pilText);

        return {
          imei: item.imei,
          brand: inferStockBrand(item.markaModel),
          model: item.markaModel,
          memory: item.hafiza,
          color: item.renk,
          batteryPercent: Number.isFinite(batteryPercent as number)
            ? batteryPercent
            : null,
          grade: item.grade,
          warranty: item.garanti,
          changedParts: item.degisenParca,
          boxInvoice: item.kutuFatura,
        };
      });

      const response = await fetch('/api/stock/devices/bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          branchCode: stockSourceBranch,
          devices,
        }),
      });

      const result = await response.json().catch(() => ({}));

      if (!response.ok || !result?.success) {
        throw new Error(
          result?.error || 'Toplu cihaz yükleme başarısız.'
        );
      }

      setCihazTalepDialog(null);
      setBulkCihazFileName('');
      setBulkCihazRows([]);
      setBulkCihazError('');

      await loadPostgresStock();

      showTalepMessage(
        'TOPLU YÜKLEME TAMAMLANDI',
        `${Number(result?.insertedCount || 0) || devices.length} IMEI ${stockSourceBranch} stoğuna başarıyla eklendi.`,
        'success'
      );
      return;
    } catch (error: any) {
      setBulkCihazError(
        error?.message ||
        'Toplu cihaz yükleme sırasında hata oluştu.'
      );
      return;
    } finally {
      setBulkCihazSaving(false);
    }
  }

  if (
    !isAdmin &&
    !isMasterAccess &&
    !isSuperAdminUser
  ) {
    return;
  }

  if (
    !confirm(
      `${bulkCihazRows.length} cihaz Cihaz Talep listesine toplu eklenecek. Onaylıyor musunuz?`
    )
  ) {
    return;
  }

  setBulkCihazSaving(true);
  setBulkCihazError('');

  try {
    const response = await fetch(
      '/api/panel-action',
      {
        method: 'POST',
        headers: {
          'Content-Type':
            'application/json',
        },
        body: JSON.stringify({
          type: 'ADD_CIHAZ_TALEP_BULK',
          devices: bulkCihazRows,
        }),
      }
    );

    const result =
      await response.json().catch(
        () => ({})
      );

    if (
      !response.ok ||
      result?.result !== 'success'
    ) {
      throw new Error(
        result?.message ||
        'Toplu cihaz yükleme başarısız.'
      );
    }

    setCihazTalepDialog(null);
    setBulkCihazFileName('');
    setBulkCihazRows([]);
    setBulkCihazError('');

    await refreshDataCache();

    showTalepMessage(
      'TOPLU YÜKLEME TAMAMLANDI',
      `${Number(result?.addedCount || 0) || bulkCihazRows.length} cihaz başarıyla eklendi.`,
      'success'
    );
  } catch (error: any) {
    setBulkCihazError(
      error?.message ||
      'Toplu cihaz yükleme sırasında hata oluştu.'
    );
  } finally {
    setBulkCihazSaving(false);
  }
};

const submitCihazEkle = async () => {
  if (!canManageCihazStock) return;

  const imei = String(cihazEkleForm.imei || '').replace(/\D/g, '').trim();
  const markaModel = cihazEkleForm.markaModel.trim();
  const hafiza = cihazEkleForm.hafiza.trim();
  const renk = (cihazEkleForm.renk === 'DİĞER' ? cihazEkleForm.renkDiger : cihazEkleForm.renk).trim();
  const stokAdet = Number(cihazEkleForm.stokAdet);

  if (!markaModel || !hafiza || !renk) {
    return showTalepMessage('EKSİK BİLGİ', 'Marka / Model, Hafıza ve Renk alanları zorunludur.', 'error');
  }

  if (stockSourceBranch && !/^[0-9]{15}$/.test(imei)) {
    return showTalepMessage('GEÇERSİZ IMEI', 'IMEI 14-16 haneli ve yalnızca rakamlardan oluşmalıdır.', 'error');
  }

  if (!stockSourceBranch && (!Number.isInteger(stokAdet) || stokAdet < 1)) {
    return showTalepMessage('GEÇERSİZ STOK', 'Stok adedi 1 veya daha büyük tam sayı olmalıdır.', 'error');
  }

  setCihazEkleSaving(true);

  try {
    if (stockSourceBranch) {
      const pilText = String(cihazEkleForm.pil || '').replace(/[^0-9]/g, '');
      const pilValue = pilText === '' ? null : Number(pilText);

      if (pilValue !== null && (!Number.isInteger(pilValue) || pilValue < 0 || pilValue > 100)) {
        showTalepMessage('GEÇERSİZ PİL', 'Pil yüzdesi 0 ile 100 arasında olmalıdır.', 'error');
        return;
      }

      const response = await fetch('/api/stock/devices', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          branchCode: stockSourceBranch,
          imei,
          brand: inferStockBrand(markaModel),
          model: markaModel,
          memory: hafiza,
          color: renk,
          batteryPercent: pilValue,
          grade: cihazEkleForm.grade.trim(),
          warranty: cihazEkleForm.garanti.trim(),
          changedParts: cihazEkleForm.degisenParca.trim(),
          boxInvoice: cihazEkleForm.kutuFatura.trim(),
        }),
      });

      const result = await response.json().catch(() => ({}));

      if (!response.ok || !result?.success) {
        showTalepMessage(
          'CİHAZ EKLENEMEDİ',
          result?.error || 'Cihaz PostgreSQL stoğuna eklenemedi.',
          'error'
        );
        return;
      }

      setCihazTalepDialog(null);
      await loadPostgresStock();
      showTalepMessage(
        'CİHAZ EKLENDİ',
        `${markaModel} - ${imei} ${stockSourceBranch} stoğuna eklendi.`,
        'success'
      );
      return;
    }

    const response = await fetch('/api/panel-action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'ADD_CIHAZ_TALEP_DEVICE',
        markaModel,
        hafiza,
        renk,
        pil: cihazEkleForm.pil.trim(),
        grade: cihazEkleForm.grade.trim(),
        garanti: cihazEkleForm.garanti.trim(),
        degisenParca: cihazEkleForm.degisenParca.trim(),
        kutuFatura: cihazEkleForm.kutuFatura.trim(),
        stokAdet
      })
    });

    const result = await response.json();
    if (result.result !== 'success') {
      showTalepMessage('CİHAZ EKLENEMEDİ', result.message || 'Cihaz eklenemedi.', 'error');
      return;
    }

    setCihazTalepDialog(null);
    showTalepMessage('CİHAZ EKLENDİ', `${markaModel} (${hafiza} - ${renk}) ${stokAdet} adet stok ile eklendi.`, 'success');
  } catch (e) {
    console.error('Cihaz ekleme hatası:', e);
    showTalepMessage('BAĞLANTI HATASI', 'Cihaz eklenirken bağlantı hatası oluştu.', 'error');
  } finally {
    setCihazEkleSaving(false);
  }
};

const aktifTalepleriExcelIndir = () => {
  const rows = effectiveCihazTalepData.slice(1).filter((row) => {
    const magaza = String(row[9] || '').trim();
    const durum = String(row[11] || '').trim().toUpperCase();
    return magaza && !['RED EDİLDİ', 'REDDEDİLDİ', 'GÖNDERİLDİ', 'GONDERILDI'].includes(durum);
  });

  const esc = (v: any) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [
    ['Tarih','Mağaza','IMEI','Marka Model','Hafıza','Renk','Pil','Grade','Stok','Talep Adet','Durum'].map(esc).join(';'),
    ...rows.map((row) => [
      row[10],
      row[9],
      row[15],
      row[0],
      row[1],
      row[2],
      row[3],
      row[4],
      row[8],
      row[14] || 1,
      row[11] || 'BEKLİYOR'
    ].map(esc).join(';'))
  ];
  const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `aktif_talepler_${new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Istanbul' })}.csv`;
  a.click();
  URL.revokeObjectURL(url);
};

const handleTalepGonder = (rowIndex: number, modelName: string, stokAdedi: number) => {
  const row = effectiveCihazTalepData[rowIndex - 1];
  const cnetMissingDetails = getCnetMissingDetailsFromRow(row);

  // UI butonu zaten pasif olur. Bu kontrol, fonksiyon başka bir yoldan
  // çağrılsa bile CNET detayları eksikken talep penceresini açtırmaz.
  if (cnetMissingDetails.length > 0) {
    showTalepMessage(
      'DETAYLAR EKSİK',
      `CNET depo cihazı talebe açılmadan önce şu alanlar tamamlanmalıdır: ${cnetMissingDetails.join(', ')}.`,
      'error'
    );
    return;
  }

  const guvenliStok = Math.max(0, Number(stokAdedi) || 0);

  if (guvenliStok <= 0) {
    showTalepMessage('STOK YOK', 'Bu cihazın mevcut stoğu 0. Talep oluşturulamaz.', 'error');
    return;
  }

  setTalepAdetInput('1');
  setCihazTalepDialog({ type: 'adet', rowIndex, modelName, stokAdedi: guvenliStok });
};

const submitTalep = async () => {
  if (!cihazTalepDialog || cihazTalepDialog.type !== 'adet') return;

  const { rowIndex, modelName, stokAdedi } = cihazTalepDialog;
  const talepAdedi = Number(talepAdetInput);

  if (!Number.isInteger(talepAdedi) || talepAdedi < 1) {
    showTalepMessage('GEÇERSİZ ADET', 'Talep adedi 1 veya daha büyük tam sayı olmalıdır.', 'error');
    return;
  }

  if (talepAdedi > stokAdedi) {
    showTalepMessage('STOK YETERSİZ', `En fazla ${stokAdedi} adet talep edebilirsiniz.`, 'error');
    return;
  }

  setTalepSaving(true);

  try {
    if (stockSourceBranch) {
      const row = effectiveCihazTalepData[rowIndex - 1];
      const deviceId = Number(row?.[16]);

      if (!deviceId) {
        throw new Error('Cihaz kimliği bulunamadı.');
      }

      const response = await fetch('/api/stock/requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ deviceId }),
      });

      const result = await response.json().catch(() => ({}));

      if (!response.ok || !result?.success) {
        throw new Error(result?.error || 'Talep oluşturulamadı.');
      }

      setCihazTalepDialog(null);
      await loadPostgresStock();

      showTalepMessage(
        'TALEP OLUŞTURULDU',
        `${modelName} için talebiniz mağazaya iletildi.`,
        'success'
      );
      return;
    }

    const response = await fetch('/api/panel-action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'SAVE_TALEP',
        rowIndex,
        branch: selectedBranch,
        adet: talepAdedi
      })
    });

    const result = await response.json();

    if (result.result !== 'success') {
      showTalepMessage('TALEP OLUŞTURULAMADI', result.message || 'Talep oluşturulamadı.', 'error');
      return;
    }

    await refreshDataCache();
    showTalepMessage('TALEP OLUŞTURULDU', `${modelName} için ${talepAdedi} adet talebiniz merkeze iletildi.`, 'success');
  } catch (e) {
    console.error('Talep gönderme hatası:', e);

    // Sunucu "stok kapasitesi dolu", "cihaz talebe açık değil", "zaten aktif talep var"
    // gibi NEDENİ olan bir hata döndüyse onu göster; "Bağlantı hatası" sadece gerçekten
    // ağ/yanıt sorunu (fetch TypeError'ı, JSON olmayan cevap) olduğunda yazılır.
    const gercekBaglantiSorunu = e instanceof TypeError || e instanceof SyntaxError;

    if (!gercekBaglantiSorunu && e instanceof Error && e.message) {
      const kapasiteDolu = /kapasite/i.test(e.message);
      showTalepMessage(kapasiteDolu ? 'KAPASİTE DOLU' : 'TALEP OLUŞTURULAMADI', e.message, 'error');
    } else {
      showTalepMessage('BAĞLANTI HATASI', 'Talep gönderilirken hata oluştu.', 'error');
    }
  } finally {
    setTalepSaving(false);
  }
};

const handleGonderildi = (rowIndex: number, cihazAdi: string, magaza: string) => {
  if (!canManageActiveRequests) {
    showTalepMessage(
      'YETKİ GEREKLİ',
      stockSourceBranch
        ? 'Yalnızca kendi mağazanıza gelen taleplerde bu işlemi yapabilirsiniz.'
        : 'Bu işlemi yalnızca yöneticiler gerçekleştirebilir.',
      'error'
    );
    return;
  }

  setCihazTalepDialog({ type: 'gonder', rowIndex, cihazAdi, magaza });
};

const submitGonderildi = async () => {
  if (!cihazTalepDialog || cihazTalepDialog.type !== 'gonder') return;

  const { rowIndex, magaza } = cihazTalepDialog;
  setGonderildiLoadingIndex(rowIndex);

  try {
    if (stockSourceBranch) {
      const row = effectiveCihazTalepData[rowIndex - 1];
      const requestId = Number(row?.[17]);

      if (!requestId) {
        throw new Error('Aktif talep kaydı bulunamadı.');
      }

      const response = await fetch('/api/stock/requests', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          requestId,
          action: 'SEND',
        }),
      });

      const result = await response.json().catch(() => ({}));

      if (!response.ok || !result?.success) {
        throw new Error(result?.error || 'Gönderildi işlemi yapılamadı.');
      }

      setCihazTalepDialog(null);
      await loadPostgresStock();

      showTalepMessage(
        'GÖNDERİLDİ',
        `${magaza} mağazasının talebi gönderildi olarak işaretlendi. WingSM transferi bekleniyor.`,
        'success'
      );
      return;
    }

    const response = await fetch('/api/panel-action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'GONDER_TALEP', rowIndex })
    });

    const result = await response.json();

    if (result.result !== 'success') {
      showTalepMessage('İŞLEM BAŞARISIZ', result.message || 'İşlem gerçekleştirilemedi.', 'error');
      return;
    }

    await refreshDataCache();
    showTalepMessage('GÖNDERİLDİ', `${magaza} mağazasının talebi gönderildi olarak işaretlendi. Mağaza durumu anlık görecek.`, 'success');
  } catch (e) {
    console.error(e);
    showTalepMessage('İŞLEM HATASI', 'Gönderildi işlemi sırasında bir hata oluştu.', 'error');
  } finally {
    setGonderildiLoadingIndex(null);
  }
};

// Aktif Talepler modalındaki, o an ekranda görünen (bekleyen) taleplerin
// satır numaralarını döner. Hem tablo render'ında hem toplu seçim/gönderim
// akışında aynı filtre mantığının tek kaynağı olsun diye buraya alındı.
const getAktifTalepRowIndexes = () => {
  const indexes: number[] = [];
  effectiveCihazTalepData.forEach((row, originalIndex) => {
    if (originalIndex === 0) return; // Header atla
    const magazaAdi = (row[9] || '').toString().trim();
    const talepDurumu = (row[11] || '').toString().trim().toUpperCase();
    const isRejected = talepDurumu === 'RED EDİLDİ' || talepDurumu === 'REDDEDİLDİ';
    const isSent = talepDurumu === 'GÖNDERİLDİ' || talepDurumu === 'GONDERILDI';
    if (!magazaAdi || isRejected || isSent) return;
    indexes.push(originalIndex + 1);
  });
  return indexes;
};

const toggleTalepRowSelection = (rowIndex: number) => {
  setSelectedTalepRowIndexes((prev) => {
    const next = new Set(prev);
    if (next.has(rowIndex)) {
      next.delete(rowIndex);
    } else {
      next.add(rowIndex);
    }
    return next;
  });
};

const toggleSelectAllTalepRows = () => {
  const visibleRowIndexes = getAktifTalepRowIndexes();
  setSelectedTalepRowIndexes((prev) => {
    const allSelected = visibleRowIndexes.length > 0 && visibleRowIndexes.every((idx) => prev.has(idx));
    return allSelected ? new Set() : new Set(visibleRowIndexes);
  });
};

const handleTopluGonder = () => {
  if (!canManageActiveRequests) {
    showTalepMessage(
      'YETKİ GEREKLİ',
      stockSourceBranch
        ? 'Yalnızca kendi mağazanıza gelen taleplerde bu işlemi yapabilirsiniz.'
        : 'Bu işlemi yalnızca yöneticiler gerçekleştirebilir.',
      'error'
    );
    return;
  }

  const rowIndexes = Array.from(selectedTalepRowIndexes);
  if (rowIndexes.length === 0) return;

  setCihazTalepDialog({ type: 'toplu_gonder', rowIndexes, count: rowIndexes.length });
};

const submitTopluGonder = async () => {
  if (!cihazTalepDialog || cihazTalepDialog.type !== 'toplu_gonder') return;

  const { rowIndexes } = cihazTalepDialog;
  setTopluGonderLoading(true);

  let successCount = 0;
  let failCount = 0;

  try {
    // Sıralı (sequential) gönderim tercih edildi: aynı anda birden fazla
    // PATCH isteği depo stok/talep durumunu güncellerken yarış durumuna
    // (race condition) yol açabilir; tek tek göndermek biraz daha yavaş
    // ama güvenli.
    for (const rowIndex of rowIndexes) {
      try {
        const row = effectiveCihazTalepData[rowIndex - 1];
        const requestId = Number(row?.[17]);

        if (!requestId) {
          failCount += 1;
          continue;
        }

        const response = await fetch('/api/stock/requests', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({
            requestId,
            action: 'SEND',
          }),
        });

        const result = await response.json().catch(() => ({}));

        if (!response.ok || !result?.success) {
          failCount += 1;
        } else {
          successCount += 1;
        }
      } catch (err) {
        console.error(err);
        failCount += 1;
      }
    }

    await loadPostgresStock();
    setSelectedTalepRowIndexes(new Set());
    setCihazTalepDialog(null);

    if (failCount === 0) {
      showTalepMessage('GÖNDERİLDİ', `${successCount} talep gönderildi.`, 'success');
    } else if (successCount === 0) {
      showTalepMessage('İŞLEM BAŞARISIZ', `${failCount} talep gönderilemedi.`, 'error');
    } else {
      showTalepMessage('KISMEN TAMAMLANDI', `${successCount} talep gönderildi, ${failCount} talep başarısız oldu.`, 'info');
    }
  } finally {
    setTopluGonderLoading(false);
  }
};

const handleTalepReddet = (rowIndex: number, cihazAdi: string, magaza: string) => {
  if (!canManageActiveRequests) {
    showTalepMessage(
      'YETKİ GEREKLİ',
      stockSourceBranch
        ? 'Yalnızca kendi mağazanıza gelen taleplerde bu işlemi yapabilirsiniz.'
        : 'Bu işlemi yalnızca yöneticiler gerçekleştirebilir.',
      'error'
    );
    return;
  }

  setRedNedeniInput('');
  setCihazTalepDialog({ type: 'red', rowIndex, cihazAdi, magaza });
};

const submitTalepRed = async () => {
  if (!cihazTalepDialog || cihazTalepDialog.type !== 'red') return;

  const { rowIndex, magaza } = cihazTalepDialog;
  const temizNeden = redNedeniInput.trim();

  if (!temizNeden) {
    showTalepMessage('RED NEDENİ GEREKLİ', 'Lütfen mağazanın göreceği red nedenini yazın.', 'error');
    return;
  }

  setRedLoadingIndex(rowIndex);

  try {
    if (stockSourceBranch) {
      const row = effectiveCihazTalepData[rowIndex - 1];
      const requestId = Number(row?.[17]);

      if (!requestId) {
        throw new Error('Aktif talep kaydı bulunamadı.');
      }

      const response = await fetch('/api/stock/requests', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          requestId,
          action: 'REJECT',
          reason: temizNeden,
        }),
      });

      const result = await response.json().catch(() => ({}));

      if (!response.ok || !result?.success) {
        throw new Error(result?.error || 'Talep reddedilemedi.');
      }

      setCihazTalepDialog(null);
      await loadPostgresStock();

      showTalepMessage(
        'TALEP REDDEDİLDİ',
        `${magaza} mağazasına red nedeni ile birlikte iletildi.`,
        'success'
      );
      return;
    }

    const response = await fetch('/api/panel-action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'RED_TALEP',
        rowIndex,
        reason: temizNeden
      })
    });

    const result = await response.json();

    if (result.result !== 'success') {
      showTalepMessage('TALEP REDDEDİLEMEDİ', result.message || 'Talep reddedilemedi.', 'error');
      return;
    }

    await refreshDataCache();
    showTalepMessage('TALEP REDDEDİLDİ', `${magaza} mağazasına red nedeni ile birlikte iletildi.`, 'success');
  } catch (e) {
    console.error('Talep reddetme hatası:', e);
    showTalepMessage('İŞLEM HATASI', 'Talep reddedilirken hata oluştu.', 'error');
  } finally {
    setRedLoadingIndex(null);
  }
};

const handleTalepKaydiSil = async (rowIndex: number, cihazAdi: string, magaza: string) => {
  if (stockSourceBranch) {
    showTalepMessage(
      'KAYIT KORUNUYOR',
      'Yeni PostgreSQL stok sisteminde cihaz / transfer geçmişi silinmez. Kayıt geçmişte tutulur.',
      'info'
    );
    return;
  }

  if (!isAdmin && !isMasterAccess) {
    alert("Bu kaydı yalnızca yönetici silebilir!");
    return;
  }

  if (!confirm(`${magaza} - ${cihazAdi} cihaz satırı TAMAMEN SİLİNECEK.\n\nGoogle Sheets'te bu satır silinecek ve alttaki satırlar otomatik yukarı kayacak. Yeni sunucu veritabanı ve tüm paneller de güncellenecek. Bu işlem geri alınamaz. Onaylıyor musunuz?`)) return;

  setDeleteTalepLoadingIndex(rowIndex);

  try {
    const response = await fetch('/api/panel-action', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        type: "DELETE_CIHAZ_ROW_FULL_V5",
        rowIndex: rowIndex
      })
    });

    const result = await response.json();

    if (result.result !== "success") {
      alert(result.message || "Talep kaydı silinemedi.");
      return;
    }

    // Satırı ekrandan da anında kaldır.
    setCihazTalepData(prev => prev.filter((_, i) => i !== rowIndex - 1));

    // V6: bütün panel cache'ini silme. Sadece CihazTalep sheet'ini zorla yenile.
    // Böylece diğer ekranlar gereksiz yere PostgreSQL'den tekrar çekilmez.
    sheetFetchedAtRef.current['CihazTalep'] = 0;
    await loadSheetsForCurrentScreen(true);

    alert("Cihaz satırı tamamen silindi. Alt satırlar güvenli şekilde yukarı kaydırıldı.");
  } catch (e) {
    console.error("Talep kaydı silme hatası:", e);
    alert("Talep kaydı silinirken hata oluştu.");
  } finally {
    setDeleteTalepLoadingIndex(null);
  }
};

  const transferBekleyenTalepler = stockSourceBranch
    ? postgresRequests.filter((request: any) =>
        String(request?.request_status || '').toUpperCase() === 'TRANSFER_WAITING'
      )
    : [];


  const getIstanbulDate = (dayOffset = 0) => {
    const now = new Date(Date.now() + dayOffset * 24 * 60 * 60 * 1000);
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Istanbul',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(now);
  };

  const getHistoryDates = (period = hareketGecmisiPeriod) => {
    if (period === 'YESTERDAY') {
      const yesterday = getIstanbulDate(-1);
      return { dateFrom: yesterday, dateTo: yesterday };
    }
    if (period === 'CUSTOM') {
      return {
        dateFrom: hareketGecmisiDateFrom || getIstanbulDate(0),
        dateTo: hareketGecmisiDateTo || hareketGecmisiDateFrom || getIstanbulDate(0),
      };
    }
    const today = getIstanbulDate(0);
    return { dateFrom: today, dateTo: today };
  };

  const loadHareketGecmisi = async (period = hareketGecmisiPeriod, imeiOverride?: string) => {
    if (!stockSourceBranch) return;

    setHareketGecmisiLoading(true);
    setHareketGecmisiError('');

    try {
      // Tam IMEI (15 hane) girildiyse tarih seçimi yok sayılır: o cihazın tüm geçmişi aranır
      const imei = (imeiOverride ?? hareketGecmisiImei).replace(/\D/g, '').trim();
      const tamImei = imei.length === 15;
      const { dateFrom, dateTo } = tamImei ? { dateFrom: '2020-01-01', dateTo: getIstanbulDate(0) } : getHistoryDates(period);
      const params = new URLSearchParams({
        branch: stockSourceBranch,
        dateFrom,
        dateTo,
      });

      if (imei) params.set('imei', imei);
      if (hareketGecmisiEventType !== 'ALL') {
        params.set('eventType', hareketGecmisiEventType);
      }

      const response = await fetch(`/api/stock/history?${params.toString()}`, {
        method: 'GET',
        cache: 'no-store',
        credentials: 'same-origin',
      });

      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result?.success) {
        throw new Error(result?.error || 'Hareket geçmişi alınamadı.');
      }

      setHareketGecmisiRows(Array.isArray(result?.events) ? result.events : []);

      // Yönetici + 15 haneli IMEI: mağaza/tarih sınırı olmadan tüm hareketler + satış özeti (müşteri, tutar, grade)
      if (canSeeBtk && imei.length === 15) {
        try {
          const kartResponse = await fetch(`/api/stock/imei-karti?imei=${imei}`, { method: 'GET', cache: 'no-store', credentials: 'same-origin' });
          const kart = await kartResponse.json().catch(() => null);

          setImeiKarti(kart?.success ? kart : null);
          setImeiKartiHata(kart?.success || kartResponse.status === 401 || kartResponse.status === 403 ? '' : String(kart?.error || 'IMEI kartı alınamadı.'));
        } catch {
          setImeiKarti(null);
          setImeiKartiHata('IMEI kartı alınamadı.');
        }
      } else {
        setImeiKarti(null);
        setImeiKartiHata('');
      }
    } catch (error: any) {
      setHareketGecmisiRows([]);
      setHareketGecmisiError(error?.message || 'Hareket geçmişi alınamadı.');
    } finally {
      setHareketGecmisiLoading(false);
    }
  };

  const openHareketGecmisi = async () => {
    const today = getIstanbulDate(0);
    setHareketGecmisiPeriod('TODAY');
    setHareketGecmisiDateFrom(today);
    setHareketGecmisiDateTo(today);
    setHareketGecmisiImei('');
    setImeiKarti(null);
    setImeiKartiHata('');
    setHareketGecmisiEventType('ALL');
    setHareketGecmisiModalOpen(true);
    setHareketGecmisiLoading(true);
    setHareketGecmisiError('');

    try {
      const params = new URLSearchParams({ branch: stockSourceBranch || '', dateFrom: today, dateTo: today });
      const response = await fetch(`/api/stock/history?${params.toString()}`, {
        method: 'GET', cache: 'no-store', credentials: 'same-origin'
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result?.success) throw new Error(result?.error || 'Hareket geçmişi alınamadı.');
      setHareketGecmisiRows(Array.isArray(result?.events) ? result.events : []);
    } catch (error: any) {
      setHareketGecmisiRows([]);
      setHareketGecmisiError(error?.message || 'Hareket geçmişi alınamadı.');
    } finally {
      setHareketGecmisiLoading(false);
    }
  };

  const getHistoryEventLabel = (eventType: any) => {
    const type = String(eventType || '').toUpperCase();
    const labels: Record<string, string> = {
      DEVICE_ADDED: 'CİHAZ EKLENDİ',
      DEVICE_BULK_ADDED: 'TOPLU EKLENDİ',
      REQUEST_CREATED: 'TALEP OLUŞTURULDU',
      REQUEST_REJECTED: 'TALEP REDDEDİLDİ',
      DEVICE_SENT: 'GÖNDERİLDİ',
      DEVICE_DETAILS_UPDATED: 'DETAY GÜNCELLENDİ',
      WING_TRANSFER_COMPLETED: 'TRANSFER TAMAMLANDI',
      TRANSFER_COMPLETED: 'TRANSFER TAMAMLANDI',
      DEVICE_SOLD: 'SATILDI',
      WINGSM_SALE_DETECTED: 'SATILDI (WINGSM)',
      WINGSM_SALE_REVERSED: 'SATIŞ İADE (WINGSM)',
      WINGSM_STOCK_REVIVED: 'STOĞA ALINDI (WINGSM STOKTA GÖRÜNÜYOR)',
      TRANSFER_COMPLETED_WINGSM_DIRECT: 'TRANSFER (WINGSM DİREKT)',
      SOLD: 'SATILDI',
    };
    return labels[type] || type.replace(/_/g, ' ') || '-';
  };

  const getHistoryEventStyle = (eventType: any) => {
    const type = String(eventType || '').toUpperCase();
    if (type.includes('REJECT')) return 'border-rose-200 bg-rose-50 text-rose-700';
    if (type.includes('SENT') || type.includes('TRANSFER')) return 'border-violet-200 bg-violet-50 text-violet-700';
    if (type.includes('SOLD')) return 'border-slate-300 bg-slate-100 text-slate-700';
    if (type.includes('REQUEST')) return 'border-blue-200 bg-blue-50 text-blue-700';
    if (type.includes('UPDATED')) return 'border-amber-200 bg-amber-50 text-amber-700';
    return 'border-emerald-200 bg-emerald-50 text-emerald-700';
  };

  const formatTransferDate = (value: any) => {
    if (!value) return '-';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return String(value);
    return trTarihSaat(date.toISOString());
  };

  return (
    <>
      {(() => {
            const cihazTalepRows = effectiveCihazTalepData
              .slice(1)
              .map((row, i) => ({
                row,
                rowIndex: i + 2,
              }))
              .filter(({ row }) =>
                !Array.from(
                  { length: 15 },
                  (_, c) => String(row?.[c] ?? '').trim()
                ).every((value) => value === '')
              );

            const getCihazTalepBrand = (value: string) => {
              const raw = String(value || '').trim();
              const upper = raw.toLocaleUpperCase('tr-TR');

              if (
                upper.startsWith('IPH') ||
                upper.startsWith('IPHONE') ||
                upper.startsWith('APPLE')
              ) return 'Apple';

              if (
                upper.startsWith('SAM') ||
                upper.startsWith('SAMSUNG')
              ) return 'Samsung';

              if (
                upper.startsWith('XIAOMI') ||
                upper.startsWith('REDMI') ||
                upper.startsWith('POCO')
              ) return 'Xiaomi';

              if (upper.startsWith('HONOR')) return 'Honor';
              if (upper.startsWith('HUAWEI')) return 'Huawei';
              if (upper.startsWith('REALME')) return 'Realme';
              if (upper.startsWith('OPPO')) return 'Oppo';
              if (upper.startsWith('VIVO')) return 'Vivo';
              if (upper.startsWith('NUBIA')) return 'Nubia';

              return raw.split(/\s+/)[0] || 'Diğer';
            };

            const getCihazTalepStatus = (row: any[]) => {
              const talepler = String(row?.[9] || '').trim();
              const durum = String(row?.[11] || '')
                .trim()
                .toLocaleUpperCase('tr-TR');
              const stok = Math.max(0, Number(row?.[8]) || 0);

              if (
                durum === 'RED EDİLDİ' ||
                durum === 'REDDEDİLDİ'
              ) return 'REDDEDİLDİ';

              if (
                durum === 'GÖNDERİLDİ' ||
                durum === 'GONDERILDI'
              ) return 'GÖNDERİLDİ';

              if (talepler) return 'AKTİF TALEP';
              if (stok <= 0) return 'STOK YOK';

              return 'TALEP EDİLEBİLİR';
            };

            const brands: string[] = Array.from(
              new Set<string>(
                cihazTalepRows.map(({ row }) =>
                  getCihazTalepBrand(row?.[0])
                )
              )
            ).sort((a, b) =>
              a.localeCompare(b, 'tr')
            );

            const hafizalar: string[] = Array.from(
              new Set<string>(
                cihazTalepRows
                  .map(({ row }) => String(row?.[1] || '').trim())
                  .filter(Boolean)
              )
            ).sort((a, b) => a.localeCompare(b, 'tr'));

            const renkler: string[] = Array.from(
              new Set<string>(
                cihazTalepRows
                  .map(({ row }) => String(row?.[2] || '').trim())
                  .filter(Boolean)
              )
            ).sort((a, b) => a.localeCompare(b, 'tr'));

            // Grade'ler en iyiden başlayarak: MÜKEMMEL, ÇOK İYİ, İYİ, OUTLET, sonra diğerleri.
            const GRADE_SIRASI = ['MÜKEMMEL', 'ÇOK İYİ', 'İYİ', 'OUTLET'];
            const gradeler: string[] = Array.from(
              new Set<string>(
                cihazTalepRows
                  .map(({ row }) => String(row?.[4] || '').trim().toLocaleUpperCase('tr-TR'))
                  .filter(Boolean)
              )
            ).sort((a, b) => {
              const ia = GRADE_SIRASI.indexOf(a);
              const ib = GRADE_SIRASI.indexOf(b);

              if (ia !== -1 || ib !== -1) {
                return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
              }

              return a.localeCompare(b, 'tr');
            });

            const normalizedSearch =
              cihazTalepSearch
                .trim()
                .toLocaleLowerCase('tr-TR');

            const filteredRows =
              cihazTalepRows.filter(({ row }) => {
                const markaModel = String(row?.[0] || '');
                const hafiza = String(row?.[1] || '');
                const renk = String(row?.[2] || '');
                const pil = String(row?.[3] || '');
                const grade = String(row?.[4] || '');
                const garanti = String(row?.[5] || '');
                const degisen = String(row?.[6] || '');
                const kutu = String(row?.[7] || '');
                const imei = String(row?.[15] || '');
                const brand = getCihazTalepBrand(markaModel);
                const status = getCihazTalepStatus(row);

                const normalizedImeiSearch = normalizedSearch.replace(/\D/g, '');

                const searchOk =
                  !normalizedSearch ||
                  (normalizedImeiSearch.length >= 4 && imei.includes(normalizedImeiSearch)) ||
                  [
                    markaModel,
                    hafiza,
                    renk,
                    pil,
                    grade,
                    garanti,
                    degisen,
                    kutu,
                    brand,
                  ].some((value) =>
                    String(value)
                      .toLocaleLowerCase('tr-TR')
                      .includes(normalizedSearch)
                  );

                const brandOk =
                  cihazTalepMarkaFilter === 'TÜMÜ' ||
                  brand === cihazTalepMarkaFilter;

                const hafizaOk =
                  cihazTalepHafizaFilter === 'TÜMÜ' ||
                  hafiza === cihazTalepHafizaFilter;

                const renkOk =
                  cihazTalepRenkFilter === 'TÜMÜ' ||
                  renk === cihazTalepRenkFilter;

                const gradeOk =
                  cihazTalepGradeFilter === 'TÜMÜ' ||
                  grade.trim().toLocaleUpperCase('tr-TR') === cihazTalepGradeFilter;

                const durumOk =
                  cihazTalepDurumFilter === 'TÜMÜ' ||
                  status === cihazTalepDurumFilter;

                const adminFiltersOk = passesAdminFilters(imei.trim());

                return (
                  searchOk &&
                  brandOk &&
                  hafizaOk &&
                  renkOk &&
                  gradeOk &&
                  durumOk &&
                  adminFiltersOk
                );
              });

            const toplamStokAdedi = cihazTalepRows.reduce(
              (sum, { row }) => sum + Math.max(0, Number(row?.[8]) || 0),
              0
            );

            const activeRequests = cihazTalepRows.filter(
              ({ row }) =>
                getCihazTalepStatus(row) === 'AKTİF TALEP'
            ).length;

            const sentRequests = cihazTalepRows.filter(
              ({ row }) =>
                getCihazTalepStatus(row) === 'GÖNDERİLDİ'
            ).length;

            const requestingBranches = new Set(
              cihazTalepRows
                .map(({ row }) => String(row?.[9] || '').trim())
                .filter(Boolean)
            ).size;

            const totalPages = Math.max(
              1,
              Math.ceil(
                filteredRows.length /
                Math.max(1, cihazTalepPerPage)
              )
            );

            const safePage = Math.min(
              Math.max(1, cihazTalepPage),
              totalPages
            );

            const pageStart =
              (safePage - 1) * cihazTalepPerPage;

            const pageRows =
              filteredRows.slice(
                pageStart,
                pageStart + cihazTalepPerPage
              );

            const todayText =
              new Date().toLocaleDateString('tr-TR', { timeZone: "Europe/Istanbul",
                day: '2-digit',
                month: 'long',
                year: 'numeric',
              });

            const timeText =
              new Date().toLocaleTimeString('tr-TR', { timeZone: "Europe/Istanbul",
                hour: '2-digit',
                minute: '2-digit',
              });

            const clearFilters = () => {
              setCihazTalepSearch('');
              setCihazTalepMarkaFilter('TÜMÜ');
              setCihazTalepHafizaFilter('TÜMÜ');
              setCihazTalepRenkFilter('TÜMÜ');
              setCihazTalepGradeFilter('TÜMÜ');
              setCihazTalepDurumFilter('TÜMÜ');
              setBtkFilter('TÜMÜ');
              setOnlineFilter('TÜMÜ');
              setCihazTalepPage(1);
            };

            const recentRequestItems = cihazTalepRows
              .filter(({ row }) => String(row?.[9] || '').trim() !== '')
              .slice(-5)
              .reverse();

            return (
              <div className="w-full max-w-[1880px] mx-auto animate-in fade-in duration-500 space-y-4 sm:space-y-5">

                {/* HERO */}
                <section className="overflow-hidden rounded-[28px] border border-blue-100 bg-gradient-to-r from-white via-white to-blue-50/70 shadow-sm">
                  <div className="flex flex-col gap-5 px-5 py-5 sm:px-7 sm:py-6 xl:flex-row xl:items-center xl:justify-between">
                    <div className="flex items-center gap-4">
                      <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-[20px] bg-blue-50 text-blue-600 ring-1 ring-blue-100">
                        <svg className="h-8 w-8" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4" />
                        </svg>
                      </div>

                      <div>
                        <div className="text-[10px] font-black uppercase tracking-[0.2em] text-blue-600">
                          CNETMOBİL V2
                        </div>

                        <h2 className="mt-1 text-2xl font-black tracking-tight text-slate-950 sm:text-3xl">
                          CİHAZ TALEP LİSTESİ
                        </h2>

                        <p className="mt-1 text-xs font-semibold text-slate-500 sm:text-sm">
                          Mağazaların talep edebileceği mevcut cihazları görüntüleyin.
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-col gap-3 sm:flex-row sm:items-stretch">
                      <div className="hidden min-w-[240px] items-center justify-center px-6 text-center xl:flex">
                        <div className="-rotate-2 text-xl font-black italic tracking-tight text-blue-600">
                          Doğru Stok
                          <br />
                          <span className="text-2xl">Güçlü Mağazalar</span>
                        </div>
                      </div>

                      <div className="flex min-w-[190px] items-center gap-3 rounded-2xl border border-slate-100 bg-white/90 px-4 py-3 shadow-sm">
                        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100 text-slate-600">
                          <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3M5 11h14M5 7h14a2 2 0 012 2v10a2 2 0 01-2 2H5a2 2 0 01-2-2V9a2 2 0 012-2z" />
                          </svg>
                        </div>
                        <div>
                          <div className="text-[11px] font-black text-slate-800">{todayText}</div>
                          <div className="mt-0.5 text-[10px] font-bold text-slate-400">{timeText}</div>
                        </div>
                      </div>

                      <div className="flex min-w-[190px] items-center gap-3 rounded-2xl border border-slate-100 bg-white/90 px-4 py-3 shadow-sm">
                        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
                          <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 21h18M5 21V7l7-4 7 4v14M9 21v-6h6v6" />
                          </svg>
                        </div>
                        <div>
                          <div className="text-[11px] font-black text-slate-800">
                            {stockSourceBranch
                              ? `${stockSourceBranch} STOĞU`
                              : selectedBranch}
                          </div>
                          <div className="mt-0.5 text-[10px] font-bold text-blue-500">
                            {isSuperAdminUser ? 'Super Admin' : isMasterAccess || isAdmin ? 'Yönetici' : 'Personel'}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </section>

                {/* İSTATİSTİKLER */}
                <section className="grid grid-cols-2 gap-3 xl:grid-cols-4">
                  <div className="rounded-[22px] border border-slate-100 bg-white p-4 shadow-sm sm:p-5">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-blue-50 text-blue-600">
                        <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4" />
                        </svg>
                      </div>
                      <span className="rounded-full bg-emerald-50 px-2 py-1 text-[11px] font-black text-emerald-600">
                        CANLI
                      </span>
                    </div>
                    <div className="mt-4 text-[11px] font-bold text-slate-500">Toplam Stok Adedi</div>
                    <div className="mt-1 text-3xl font-black tracking-tight text-slate-950">
                      {toplamStokAdedi}
                    </div>
                    <div className="mt-1 text-[10px] font-semibold text-slate-400">
                      {cihazTalepRows.length} farklı üründe elde bulunan cihaz
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      if (canManageActiveRequests) {
                        setAktifTaleplerModalOpen(true);
                      }
                    }}
                    className={`rounded-[22px] border border-slate-100 bg-white p-4 text-left shadow-sm transition sm:p-5 ${
                      canManageActiveRequests
                        ? 'hover:-translate-y-0.5 hover:border-blue-200 hover:shadow-md cursor-pointer'
                        : ''
                    }`}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600">
                        <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 4H7a2 2 0 01-2-2V6a2 2 0 012-2h6l4 4v10a2 2 0 01-2 2z" />
                        </svg>
                      </div>
                      <span className="rounded-full bg-blue-50 px-2 py-1 text-[11px] font-black text-blue-600">
                        AKTİF
                      </span>
                    </div>
                    <div className="mt-4 text-[11px] font-bold text-slate-500">Aktif Talepler</div>
                    <div className="mt-1 text-3xl font-black tracking-tight text-slate-950">
                      {activeRequests}
                    </div>
                    <div className="mt-1 text-[10px] font-semibold text-slate-400">
                      İşlem bekleyen talep
                    </div>
                  </button>

                  <div className="rounded-[22px] border border-slate-100 bg-white p-4 shadow-sm sm:p-5">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-violet-50 text-violet-600">
                        <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 21h18M5 21V9l7-5 7 5v12M9 13h6m-6 4h6" />
                        </svg>
                      </div>
                      <span className="rounded-full bg-violet-50 px-2 py-1 text-[11px] font-black text-violet-600">
                        MAĞAZA
                      </span>
                    </div>
                    <div className="mt-4 text-[11px] font-bold text-slate-500">Talep Yapan Mağaza</div>
                    <div className="mt-1 text-3xl font-black tracking-tight text-slate-950">
                      {requestingBranches}
                    </div>
                    <div className="mt-1 text-[10px] font-semibold text-slate-400">
                      Talep kaydı bulunan mağaza
                    </div>
                  </div>

                  <div className="rounded-[22px] border border-slate-100 bg-white p-4 shadow-sm sm:p-5">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600">
                        <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M9 12l2 2 4-4m5-1a9 9 0 11-6.219-8.56" />
                        </svg>
                      </div>
                      <span className="rounded-full bg-emerald-50 px-2 py-1 text-[11px] font-black text-emerald-600">
                        TAMAMLANDI
                      </span>
                    </div>
                    <div className="mt-4 text-[11px] font-bold text-slate-500">Karşılanan Talepler</div>
                    <div className="mt-1 text-3xl font-black tracking-tight text-slate-950">
                      {sentRequests}
                    </div>
                    <div className="mt-1 text-[10px] font-semibold text-slate-400">
                      Gönderildi durumundaki kayıt
                    </div>
                  </div>
                </section>

                {stockSourceBranch && postgresCapacity && (
                  <section className="overflow-hidden rounded-[24px] border border-slate-100 bg-white shadow-sm">
                    {(() => {
                      const maxStock =
                        postgresCapacity?.max_stock === null ||
                        typeof postgresCapacity?.max_stock === 'undefined'
                          ? null
                          : Number(postgresCapacity.max_stock);
                      const currentStock = Number(postgresCapacity?.current_stock || 0);
                      const incomingWaiting = Number(postgresCapacity?.incoming_waiting || 0);
                      const usedCapacity = Number(
                        postgresCapacity?.used_capacity ?? currentStock + incomingWaiting
                      );
                      const remainingCapacity =
                        maxStock === null
                          ? null
                          : Number(
                              postgresCapacity?.remaining_capacity ??
                                Math.max(maxStock - usedCapacity, 0)
                            );
                      const percent =
                        maxStock && maxStock > 0
                          ? Math.min(100, Math.max(0, Math.round((usedCapacity / maxStock) * 100)))
                          : 0;

                      return (
                        <div className="p-4 sm:p-5">
                          <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <div className="text-[10px] font-black uppercase tracking-[0.18em] text-slate-400">
                                  MAĞAZA KAPASİTESİ
                                </div>
                                <span
                                  className={`rounded-full px-2.5 py-1 text-[11px] font-black ${
                                    postgresCapacity?.can_request === false
                                      ? 'bg-red-50 text-red-600'
                                      : 'bg-emerald-50 text-emerald-600'
                                  }`}
                                >
                                  {postgresCapacity?.can_request === false ? 'KAPASİTE DOLU' : 'TALEBE AÇIK'}
                                </span>
                              </div>

                              <div className="mt-2 flex flex-wrap items-end gap-x-3 gap-y-1">
                                <div className="text-3xl font-black tracking-tight text-slate-950">
                                  {maxStock === null ? `${currentStock} / ∞` : `${usedCapacity} / ${maxStock}`}
                                </div>
                                <div className="pb-1 text-[10px] font-bold text-slate-400">
                                  {maxStock === null
                                    ? 'CNET sınırsız kapasite'
                                    : `${remainingCapacity ?? 0} boş kapasite`}
                                </div>
                              </div>
                            </div>

                            <div className="grid grid-cols-3 gap-2 sm:min-w-[390px]">
                              <div className="rounded-2xl bg-slate-50 px-3 py-3 text-center">
                                <div className="text-[11px] font-black uppercase tracking-wider text-slate-400">Mevcut Stok</div>
                                <div className="mt-1 text-xl font-black text-slate-900">{currentStock}</div>
                                {canSeeBtk && (
                                  <div className="mt-2">
                                    <button
                                      type="button"
                                      disabled={btkRunning || ((btkOzet?.sorgulanmamis ?? 0) === 0 && (btkOzet?.uygunDegil ?? 0) === 0)}
                                      onClick={() => void runBtk()}
                                      title="Bu mağazanın stoğundaki IMEI'leri Garantili BTK yenileme uygunluğuyla sorgular (yalnız yönetici)"
                                      className="w-full rounded-lg bg-violet-600 px-2 py-1 text-[11px] font-black uppercase tracking-wide text-white transition hover:bg-violet-700 disabled:opacity-50"
                                    >
                                      {btkRunning ? `Sorgulanıyor ${btkProgress}` : 'Sorgula'}
                                    </button>
                                    {btkRunning && (
                                      <button type="button" onClick={() => { btkStopRef.current = true; }} className="mt-1 text-[10px] font-black text-slate-500 underline">
                                        Durdur
                                      </button>
                                    )}
                                    {btkOzet && (
                                      <div className="mt-1 text-[10px] font-bold leading-tight text-slate-500">
                                        <span className="text-emerald-600">Uygun {btkOzet.uygun}</span> · <span className="text-red-600">Değil {btkOzet.uygunDegil}</span> · Bekleyen {btkOzet.sorgulanmamis}
                                      </div>
                                    )}
                                    {btkError && <div className="mt-1 text-[10px] font-bold leading-tight text-red-600">{btkError}</div>}
                                    <button type="button" onClick={() => void loadOnline()} disabled={onlineLoading} className="mt-1 text-[10px] font-black text-slate-500 underline disabled:opacity-50">
                                      {onlineLoading ? 'Online durum yenileniyor...' : 'Online durumu yenile ↻'}
                                    </button>
                                  </div>
                                )}
                              </div>
                              <div className="rounded-2xl bg-blue-50 px-3 py-3 text-center">
                                <div className="text-[11px] font-black uppercase tracking-wider text-blue-400">Rezerve</div>
                                <div className="mt-1 text-xl font-black text-blue-700">{incomingWaiting}</div>
                              </div>
                              <div className="rounded-2xl bg-emerald-50 px-3 py-3 text-center">
                                <div className="text-[11px] font-black uppercase tracking-wider text-emerald-500">Boş</div>
                                <div className="mt-1 text-xl font-black text-emerald-700">
                                  {remainingCapacity === null ? '∞' : remainingCapacity}
                                </div>
                              </div>
                            </div>
                          </div>

                          {maxStock !== null && (
                            <div className="mt-4">
                              <div className="mb-1.5 flex items-center justify-between text-[11px] font-black text-slate-400">
                                <span>KULLANILAN KAPASİTE</span>
                                <span>%{percent}</span>
                              </div>
                              <div className="h-2.5 overflow-hidden rounded-full bg-slate-100">
                                <div
                                  className="h-full rounded-full bg-blue-600 transition-all duration-500"
                                  style={{ width: `${percent}%` }}
                                />
                              </div>
                            </div>
                          )}

                          <div className="mt-3 text-[11px] font-semibold leading-4 text-slate-400">
                            Rezerve kapasite; bu mağazanın yaptığı PENDING / SENT / TRANSFER_WAITING taleplerini içerir.
                            WingSM bağlandığında mevcut stok verisi WingSM senkronundan beslenecek; mağaza limitleri panelde bizim belirlediğimiz değerler olarak kalacak.
                          </div>
                        </div>
                      );
                    })()}
                  </section>
                )}

                {stockSourceBranch && (postgresLoading || postgresError) && (
                  <div
                    className={`rounded-2xl border px-4 py-3 text-[10px] font-black ${
                      postgresError
                        ? 'border-red-200 bg-red-50 text-red-700'
                        : 'border-blue-100 bg-blue-50 text-blue-700'
                    }`}
                  >
                    {postgresError
                      ? postgresError
                      : `${stockSourceBranch} mağaza stoğu güncelleniyor...`}
                  </div>
                )}

                {/* FİLTRELER */}
                <section className="rounded-[24px] border border-slate-100 bg-white p-3 shadow-sm sm:p-4">
                  <div className="flex flex-col gap-3 xl:flex-row xl:flex-wrap xl:items-center">
                    <div className="relative min-w-0 flex-1 xl:basis-full">
                      <svg className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                      </svg>

                      <input
                        value={cihazTalepSearch}
                        onChange={(e: any) => {
                          setCihazTalepSearch(e.target.value);
                          setCihazTalepPage(1);
                        }}
                        placeholder="Model, marka, özellik veya IMEI ara..."
                        className="h-12 w-full rounded-2xl border border-slate-200 bg-slate-50 pl-12 pr-4 text-sm font-semibold text-slate-800 outline-none transition focus:border-blue-400 focus:bg-white focus:ring-4 focus:ring-blue-50"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-5 xl:flex xl:shrink-0 xl:flex-wrap">
                      <select
                        value={cihazTalepMarkaFilter}
                        onChange={(e: any) => {
                          setCihazTalepMarkaFilter(e.target.value);
                          setCihazTalepPage(1);
                        }}
                        className="h-12 rounded-2xl border border-slate-200 bg-white px-3 text-[11px] font-black text-slate-700 outline-none focus:border-blue-400"
                      >
                        <option value="TÜMÜ">Tüm Markalar</option>
                        {brands.map((brand) => (
                          <option key={brand} value={brand}>{brand}</option>
                        ))}
                      </select>

                      <select
                        value={cihazTalepHafizaFilter}
                        onChange={(e: any) => {
                          setCihazTalepHafizaFilter(e.target.value);
                          setCihazTalepPage(1);
                        }}
                        className="h-12 rounded-2xl border border-slate-200 bg-white px-3 text-[11px] font-black text-slate-700 outline-none focus:border-blue-400"
                      >
                        <option value="TÜMÜ">Tüm Hafızalar</option>
                        {hafizalar.map((value) => (
                          <option key={value} value={value}>{value}</option>
                        ))}
                      </select>

                      <select
                        value={cihazTalepRenkFilter}
                        onChange={(e: any) => {
                          setCihazTalepRenkFilter(e.target.value);
                          setCihazTalepPage(1);
                        }}
                        className="h-12 rounded-2xl border border-slate-200 bg-white px-3 text-[11px] font-black text-slate-700 outline-none focus:border-blue-400"
                      >
                        <option value="TÜMÜ">Tüm Renkler</option>
                        {renkler.map((value) => (
                          <option key={value} value={value}>{value}</option>
                        ))}
                      </select>

                      <select
                        value={cihazTalepGradeFilter}
                        onChange={(e: React.ChangeEvent<HTMLSelectElement>) => {
                          setCihazTalepGradeFilter(e.target.value);
                          setCihazTalepPage(1);
                        }}
                        className="h-12 rounded-2xl border border-slate-200 bg-white px-3 text-[11px] font-black text-slate-700 outline-none focus:border-blue-400"
                      >
                        <option value="TÜMÜ">Tüm Gradeler</option>
                        {gradeler.map((value) => (
                          <option key={value} value={value}>{value}</option>
                        ))}
                      </select>

                      <select
                        value={cihazTalepDurumFilter}
                        onChange={(e: any) => {
                          setCihazTalepDurumFilter(e.target.value);
                          setCihazTalepPage(1);
                        }}
                        className="h-12 rounded-2xl border border-slate-200 bg-white px-3 text-[11px] font-black text-slate-700 outline-none focus:border-blue-400"
                      >
                        <option value="TÜMÜ">Tüm Durumlar</option>
                        <option value="TALEP EDİLEBİLİR">Talep Edilebilir</option>
                        <option value="AKTİF TALEP">Aktif Talep</option>
                        <option value="GÖNDERİLDİ">Gönderildi</option>
                        <option value="REDDEDİLDİ">Reddedildi</option>
                        <option value="STOK YOK">Stok Yok</option>
                      </select>

                      {canSeeBtk && (
                        <>
                          <select
                            value={btkFilter}
                            onChange={(e: React.ChangeEvent<HTMLSelectElement>) => {
                              setBtkFilter(e.target.value);
                              setCihazTalepPage(1);
                            }}
                            className="h-12 rounded-2xl border border-violet-200 bg-violet-50/60 px-3 text-[11px] font-black text-violet-800 outline-none focus:border-violet-400"
                            title="BTK yenileme uygunluğu (Garantili sorgusu)"
                          >
                            <option value="TÜMÜ">BTK: Tümü</option>
                            <option value="UYGUN">BTK: Uygun</option>
                            <option value="UYGUN_DEGIL">BTK: Uygun değil</option>
                            <option value="SORGULANMADI">BTK: Sorgulanmadı</option>
                          </select>

                          <select
                            value={onlineFilter}
                            onChange={(e: React.ChangeEvent<HTMLSelectElement>) => {
                              setOnlineFilter(e.target.value);
                              setCihazTalepPage(1);
                            }}
                            className="h-12 rounded-2xl border border-violet-200 bg-violet-50/60 px-3 text-[11px] font-black text-violet-800 outline-none focus:border-violet-400"
                            title="Online satış durumu (N11 / İdefix / İKAS / Garantili)"
                          >
                            <option value="TÜMÜ">Online: Tümü</option>
                            <option value="ACIK">Online: Açık</option>
                            <option value="ACIKDEGIL">Online: Açık değil</option>
                          </select>
                        </>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={clearFilters}
                      className="h-12 rounded-2xl border border-slate-200 bg-slate-50 px-5 text-[10px] font-black uppercase tracking-wider text-slate-600 transition hover:bg-slate-100"
                    >
                      Temizle
                    </button>

                    {canUseCnetDetailExcel && (
                      <>
                        <button
                          type="button"
                          onClick={downloadCnetDetailExcel}
                          disabled={cnetDetailExcelBusy}
                          className="flex h-12 items-center justify-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-5 text-[10px] font-black uppercase tracking-wider text-emerald-700 transition hover:border-emerald-300 hover:bg-emerald-100 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50"
                          title="CNET cihaz detaylarını Excel olarak indir"
                        >
                          <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M12 3v12m0 0l-4-4m4 4l4-4M5 21h14" />
                          </svg>
                          Excel Detay İndir
                        </button>

                        <button
                          type="button"
                          onClick={() => cnetDetailExcelInputRef.current?.click()}
                          disabled={cnetDetailExcelBusy}
                          className="flex h-12 items-center justify-center gap-2 rounded-2xl border border-blue-200 bg-blue-50 px-5 text-[10px] font-black uppercase tracking-wider text-blue-700 transition hover:border-blue-300 hover:bg-blue-100 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50"
                          title="Doldurulmuş CNET detay Excel dosyasını yükle"
                        >
                          <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M12 16V4m0 0L8 8m4-4l4 4M5 20h14" />
                          </svg>
                          {cnetDetailExcelBusy
                            ? 'Excel İşleniyor...'
                            : 'Excel Detay Yükle'}
                        </button>

                        <input
                          ref={cnetDetailExcelInputRef}
                          type="file"
                          accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                          className="hidden"
                          onChange={(event) => {
                            const file = event.currentTarget.files?.[0] || null;
                            void handleCnetDetailExcelUpload(file);
                          }}
                        />
                      </>
                    )}

                    {stockSourceBranch && (
                      <button
                        type="button"
                        onClick={() => void openHareketGecmisi()}
                        className="flex h-12 items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white px-5 text-[10px] font-black uppercase tracking-wider text-slate-700 transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 active:scale-[0.99]"
                      >
                        <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M12 8v4l3 2m6-2a9 9 0 11-18 0 9 9 0 0118 0z" />
                        </svg>
                        Hareket Geçmişi
                      </button>
                    )}

                    {canDownloadStoreStockExcel && (
                      <button
                        type="button"
                        onClick={downloadMagazaStokExcel}
                        title={`${stockSourceBranch} mağazasının stoğunu Excel olarak indir`}
                        className="flex h-12 items-center justify-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-5 text-[10px] font-black uppercase tracking-wider text-emerald-700 transition hover:border-emerald-300 hover:bg-emerald-100 active:scale-[0.99]"
                      >
                        <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M12 3v12m0 0l-4-4m4 4l4-4M5 21h14" />
                        </svg>
                        Excel İndir
                      </button>
                    )}

                    {canDownloadStoreStockExcel && (
                      <button
                        type="button"
                        onClick={() => void downloadGenelStokExcel()}
                        disabled={genelExcelBusy}
                        title="MERKEZ hariç bütün mağaza stoklarını tek Excel olarak indir"
                        className="flex h-12 items-center justify-center gap-2 rounded-2xl border border-emerald-200 bg-white px-5 text-[10px] font-black uppercase tracking-wider text-emerald-700 transition hover:border-emerald-300 hover:bg-emerald-50 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M12 3v12m0 0l-4-4m4 4l4-4M5 21h14" />
                        </svg>
                        {genelExcelBusy ? 'Hazırlanıyor...' : 'Genel Excel'}
                      </button>
                    )}

                    {stockSourceBranch && (
                      <button
                        type="button"
                        onClick={() => setTransferBekleyenModalOpen(true)}
                        className="relative flex h-12 items-center justify-center gap-2 rounded-2xl border border-violet-200 bg-violet-50 px-5 text-[10px] font-black uppercase tracking-wider text-violet-700 transition hover:border-violet-300 hover:bg-violet-100 active:scale-[0.99]"
                      >
                        <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M7 17L17 7M7 7h10v10" />
                        </svg>
                        Transfer Bekleyen
                        {transferBekleyenTalepler.length > 0 && (
                          <span className="ml-1 inline-flex min-w-[22px] items-center justify-center rounded-full bg-violet-600 px-1.5 py-0.5 text-[11px] text-white">
                            {transferBekleyenTalepler.length}
                          </span>
                        )}
                      </button>
                    )}

                  </div>
                </section>


                {/* MASAÜSTÜ ANA İÇERİK */}
                <div className="grid grid-cols-1 items-start gap-4 2xl:grid-cols-[190px_minmax(0,1fr)_245px]">
                  {/* SOL MİNİ PANEL */}
                  <aside className="hidden overflow-hidden rounded-[24px] border border-blue-100 bg-gradient-to-b from-white to-blue-50/60 shadow-sm 2xl:block">
                    <div className="border-b border-blue-100 px-4 py-5 text-center">
                      <div className="text-lg font-black tracking-tight text-slate-900">
                        CNET<span className="text-blue-600">MOBİL</span>
                      </div>
                      <div className="mt-1 text-[10px] font-black uppercase tracking-[0.2em] text-blue-500">
                        V2 Panel
                      </div>
                    </div>

                    <div className="space-y-1.5 p-3">
                      {[
                        ['Hızlı & Kolay', 'Cihaz Talepleri'],
                        ['Güncel Stok', 'Tüm Mağazalar'],
                        ['Daha Güçlü', 'Mağaza Ağı'],
                        ['Verimli Operasyon', 'Daha Fazla Satış'],
                      ].map(([title, subtitle], index) => (
                        <div
                          key={title}
                          className="flex items-center gap-2.5 rounded-2xl border border-transparent px-2.5 py-3 transition hover:border-blue-100 hover:bg-white"
                        >
                          <div
                            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                              index === 0
                                ? 'bg-blue-50 text-blue-600'
                                : index === 1
                                ? 'bg-cyan-50 text-cyan-600'
                                : index === 2
                                ? 'bg-violet-50 text-violet-600'
                                : 'bg-emerald-50 text-emerald-600'
                            }`}
                          >
                            <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 12h14M12 5l7 7-7 7" />
                            </svg>
                          </div>

                          <div>
                            <div className="text-[11px] font-black text-slate-700">
                              {title}
                            </div>
                            <div className="mt-0.5 text-[10px] font-bold text-slate-400">
                              {subtitle}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="mx-3 mb-3 overflow-hidden rounded-[20px] bg-gradient-to-br from-blue-600 via-blue-500 to-cyan-400 p-4 text-white shadow-lg shadow-blue-500/20">
                      <div className="text-[10px] font-black uppercase tracking-[0.18em] text-blue-100">
                        CNETMOBİL
                      </div>
                      <div className="mt-2 text-base font-black leading-tight">
                        Teknoloji
                        <br />
                        Her Yerde
                      </div>

                      <div className="mt-4 flex gap-1">
                        <div className="h-12 w-7 rotate-[-8deg] rounded-lg border border-white/30 bg-white/15" />
                        <div className="h-14 w-8 rounded-lg border border-white/40 bg-white/20" />
                        <div className="h-12 w-7 rotate-[8deg] rounded-lg border border-white/30 bg-white/15" />
                      </div>
                    </div>
                  </aside>

                  {/* ORTA TABLO */}
                  <div className="min-w-0">
                {/* TABLO */}
                <section className="overflow-hidden rounded-[26px] border border-slate-200 bg-white shadow-sm">
                  <div className="overflow-x-auto custom-scrollbar">
                    <table className="w-full min-w-[1080px] border-collapse text-left">
                      <thead>
                        <tr className="border-b border-slate-200 bg-gradient-to-r from-slate-50 to-blue-50/30">
                          <th className="w-[56px] px-4 py-4 text-center text-[11px] font-black uppercase tracking-wider text-slate-500">#</th>
                          <th className="px-4 py-4 text-[11px] font-black uppercase tracking-wider text-slate-500">Marka / Model</th>
                          <th className="px-4 py-4 text-[11px] font-black uppercase tracking-wider text-slate-500">Hafıza</th>
                          <th className="px-4 py-4 text-[11px] font-black uppercase tracking-wider text-slate-500">Renk</th>
                          <th className="px-4 py-4 text-center text-[11px] font-black uppercase tracking-wider text-slate-500">Pil</th>
                          <th className="px-4 py-4 text-center text-[11px] font-black uppercase tracking-wider text-slate-500">Grade</th>
                          <th className="px-4 py-4 text-center text-[11px] font-black uppercase tracking-wider text-slate-500">Garanti</th>
                          <th className="px-4 py-4 text-[11px] font-black uppercase tracking-wider text-slate-500">Değişen Parça</th>
                          <th className="px-4 py-4 text-center text-[11px] font-black uppercase tracking-wider text-slate-500">Kutu Fatura</th>
                          <th className="px-4 py-4 text-center text-[11px] font-black uppercase tracking-wider text-slate-500">Stok</th>
                          {canSeeBtk && <th className="px-4 py-4 text-center text-[11px] font-black uppercase tracking-wider text-slate-500">Durum</th>}
                          {canSeeBtk && <th className="px-4 py-4 text-center text-[11px] font-black uppercase tracking-wider text-slate-500">Online</th>}
                          <th className="px-4 py-4 text-right text-[11px] font-black uppercase tracking-wider text-slate-500">İşlem</th>
                        </tr>
                      </thead>

                      <tbody>
                        {pageRows.map(({ row, rowIndex }, pageIndex) => {
                          const markaModel = row[0] || '';
                          const hafiza = row[1] || '';
                          const renk = row[2] || '';
                          const pil = row[3] || '';
                          const grade = String(row[4] || '').toLocaleUpperCase('tr-TR');
                          const garanti = row[5] || '';
                          const degisenParca = row[6] || '';
                          const kutuFatura = row[7] || '';

                          const mevcutTalepler = String(row[9] || '').trim();
                          const talepDurumu = String(row[11] || '')
                            .trim()
                            .toLocaleUpperCase('tr-TR');
                          const kararTarihi = String(row[12] || '').trim();
                          const redNedeni = String(row[13] || '').trim();
                          const stokAdedi = Math.max(0, Number(row[8]) || 0);
                          const talepAdedi = Math.max(0, Number(row[14]) || 0);

                          const cnetMissingDetails =
                            getCnetMissingDetailsFromRow(row);
                          const cnetDetailsMissing =
                            cnetMissingDetails.length > 0;

                          const isRejected =
                            talepDurumu === 'RED EDİLDİ' ||
                            talepDurumu === 'REDDEDİLDİ';

                          const isSent =
                            talepDurumu === 'GÖNDERİLDİ' ||
                            talepDurumu === 'GONDERILDI';

                          const isRequested = mevcutTalepler !== '';

                          let gradeStyle =
                            'bg-slate-100 text-slate-600 border-slate-200';

                          if (grade === 'MÜKEMMEL') {
                            gradeStyle =
                              'bg-emerald-50 text-emerald-700 border-emerald-100';
                          }

                          if (grade === 'ÇOK İYİ') {
                            gradeStyle =
                              'bg-blue-50 text-blue-700 border-blue-100';
                          }

                          if (grade === 'İYİ') {
                            gradeStyle =
                              'bg-amber-50 text-amber-700 border-amber-100';
                          }

                          if (grade === 'OUTLET') {
                            gradeStyle =
                              'bg-rose-50 text-rose-700 border-rose-100';
                          }

                          const renkLower =
                            String(renk).toLocaleLowerCase('tr-TR');

                          const colorCode =
                            renkLower.includes('siyah') ||
                            renkLower.includes('black')
                              ? '#111827'
                              : renkLower.includes('beyaz') ||
                                renkLower.includes('white')
                              ? '#f8fafc'
                              : renkLower.includes('lacivert') ||
                                renkLower.includes('navy')
                              ? '#1e3a8a'
                              : renkLower.includes('mavi') ||
                                renkLower.includes('blue')
                              ? '#2563eb'
                              : renkLower.includes('kırmızı') ||
                                renkLower.includes('kirmizi') ||
                                renkLower.includes('red')
                              ? '#ef4444'
                              : renkLower.includes('mor') ||
                                renkLower.includes('purple')
                              ? '#9333ea'
                              : renkLower.includes('yeşil') ||
                                renkLower.includes('yesil') ||
                                renkLower.includes('green')
                              ? '#16a34a'
                              : renkLower.includes('gri') ||
                                renkLower.includes('gray') ||
                                renkLower.includes('grey')
                              ? '#64748b'
                              : renkLower.includes('pembe') ||
                                renkLower.includes('pink')
                              ? '#ec4899'
                              : renkLower.includes('sarı') ||
                                renkLower.includes('sari') ||
                                renkLower.includes('yellow')
                              ? '#eab308'
                              : renkLower.includes('turuncu') ||
                                renkLower.includes('orange')
                              ? '#f97316'
                              : renkLower.includes('altın') ||
                                renkLower.includes('altin') ||
                                renkLower.includes('gold')
                              ? '#d4a017'
                              : renkLower.includes('gümüş') ||
                                renkLower.includes('gumus') ||
                                renkLower.includes('silver')
                              ? '#cbd5e1'
                              : renkLower.includes('titanyum') ||
                                renkLower.includes('titanium')
                              ? '#78716c'
                              : '#94a3b8';

                          const displayIndex =
                            pageStart + pageIndex + 1;

                          return (
                            <tr
                              key={rowIndex}
                              className="border-b border-slate-100 transition hover:bg-blue-50/30"
                            >
                              <td className="px-4 py-3.5 text-center text-[11px] font-black text-slate-400">
                                {displayIndex}
                              </td>

                              <td className="px-3 py-3">
                                <div className="font-black text-slate-900">
                                  {markaModel}
                                </div>
                                <div className="mt-0.5 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                                  {getCihazTalepBrand(markaModel)}
                                </div>
                                {row?.[15] && (
                                  <div className="mt-1 font-mono text-[10px] font-bold tracking-wide text-blue-500/70">
                                    IMEI {String(row[15])}
                                  </div>
                                )}
                              </td>

                              <td className="px-4 py-3.5 text-xs font-bold text-slate-700">
                                {hafiza || '-'}
                              </td>

                              <td className="px-3 py-3">
                                <div className="flex items-center gap-2">
                                  <span
                                    className="h-2.5 w-2.5 shrink-0 rounded-full border border-black/5 shadow-inner"
                                    style={{ backgroundColor: colorCode }}
                                  />
                                  <span className="text-[11px] font-semibold text-slate-600">
                                    {renk || '-'}
                                  </span>
                                </div>
                              </td>

                              <td className="px-4 py-3.5 text-center">
                                <span className="inline-flex min-w-[38px] justify-center rounded-lg bg-slate-100 px-2 py-1 text-[10px] font-black text-slate-700">
                                  {pil || '-'}
                                </span>
                              </td>

                              <td className="px-4 py-3.5 text-center">
                                <span
                                  className={`inline-flex rounded-lg border px-2.5 py-1 text-[11px] font-black tracking-wide ${gradeStyle}`}
                                >
                                  {grade || '-'}
                                </span>
                                {canManageCihazStock && stockSourceBranch === 'CNET' ? (() => {
                                  // Vodafone vitrininde görünmesi için gereken şartlar (sunucudaki kuralın aynısı).
                                  const eksikler: string[] = [];
                                  const renkDeger = String(renk || '').trim().toLocaleUpperCase('tr-TR');

                                  if (!renkDeger || ['-', '—', 'DİĞER', 'DIGER', 'OTHER', 'UNKNOWN', 'BİLİNMİYOR', 'BILINMIYOR'].includes(renkDeger)) eksikler.push('renk');
                                  if (!String(pil || '').trim()) eksikler.push('pil');
                                  if (!String(garanti || '').trim()) eksikler.push('garanti');
                                  if (!String(degisenParca || '').trim()) eksikler.push('değişen parça');
                                  if (!String(kutuFatura || '').trim()) eksikler.push('kutu/fatura');

                                  const nedenler: string[] = [];

                                  if (grade !== 'MÜKEMMEL') nedenler.push('grade MÜKEMMEL değil');
                                  if (eksikler.length > 0) nedenler.push(`eksik: ${eksikler.join(', ')}`);
                                  if (!row?.[18]) nedenler.push('Vodafone fiyatı yok');
                                  if (String(row?.[9] || '').trim() !== '') nedenler.push('talepte / transferde');

                                  if (nedenler.length === 0) {
                                    return (
                                      <div className="mt-1 text-[10px] font-black text-emerald-600">
                                        VDF {Number(row[18]).toLocaleString('tr-TR')} TL · Vodafone'da görünür
                                      </div>
                                    );
                                  }

                                  return (
                                    <div className="mt-1 max-w-[170px] text-[10px] font-black leading-tight text-red-500">
                                      {row?.[18] ? `VDF ${Number(row[18]).toLocaleString('tr-TR')} TL · ` : ''}
                                      Vodafone'da görünmez: {nedenler.join('; ')}
                                    </div>
                                  );
                                })() : null}
                              </td>

                              <td className="px-4 py-3.5 text-center text-[11px] font-bold text-slate-600">
                                {garanti || '-'}
                              </td>

                              <td
                                className="max-w-[180px] px-4 py-3.5 text-[11px] font-semibold text-slate-600"
                                title={degisenParca}
                              >
                                <div className="truncate">
                                  {degisenParca || 'Yok'}
                                </div>
                              </td>

                              <td className="px-4 py-3.5 text-center text-[11px] font-bold text-slate-600">
                                {kutuFatura || '-'}
                              </td>

                              <td className="px-4 py-3.5 text-center">
                                <span
                                  className={`inline-flex min-w-[66px] justify-center rounded-xl border px-2.5 py-1.5 text-[11px] font-black ${
                                    stokAdedi >= 3
                                      ? 'border-emerald-100 bg-emerald-50 text-emerald-700'
                                      : stokAdedi > 0
                                      ? 'border-amber-100 bg-amber-50 text-amber-700'
                                      : 'border-rose-100 bg-rose-50 text-rose-700'
                                  }`}
                                >
                                  {stokAdedi} ADET
                                </span>
                              </td>

                              {canSeeBtk && (
                                <td className="px-3 py-3.5 text-center">
                                  {(() => {
                                    const btkImei = String(row?.[15] ?? '').trim();
                                    const btkInfo = btkImei ? btkMap[btkImei] : undefined;

                                    if (!btkInfo || !btkInfo.durum) {
                                      return <span className="text-[11px] font-bold text-slate-300">{btkImei ? '—' : ''}</span>;
                                    }

                                    return btkInfo.durum === 'UYGUN' ? (
                                      <span title="BTK yenileme uygunluğu: uygun" className="inline-block whitespace-nowrap rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[10px] font-black text-emerald-700">
                                        UYGUN
                                      </span>
                                    ) : (
                                      <span title={btkInfo.mesaj || 'BTK yenileme uygunluğu: uygun değil'} className="inline-block whitespace-nowrap rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-[10px] font-black text-red-600">
                                        UYGUN DEĞİL
                                      </span>
                                    );
                                  })()}
                                </td>
                              )}

                              {canSeeBtk && (
                                <td className="px-3 py-3.5 text-center">
                                  {(() => {
                                    const onlineImei = String(row?.[15] ?? '').trim();

                                    if (!onlineImei) return null;
                                    if (onlineMap === null) return <span className="text-[11px] font-bold text-slate-300">…</span>;

                                    const info = onlineMap[onlineImei];

                                    if (!info) return <span className="text-[11px] font-bold text-slate-300">—</span>;

                                    const names: Record<string, string> = { N11: 'N11', IDEFIX: 'İdefix', IKAS: 'İKAS', GARANTILI: 'Garantili' };
                                    const keys = ['N11', 'IDEFIX', 'IKAS', 'GARANTILI'] as const;
                                    const labels: Record<string, string> = { ACIK: 'Açık', BEKLIYOR: 'Açılıyor', KAPALI: 'Kapalı', YOK: 'Açılmadı' };
                                    const tooltip = keys.map((key) => `${names[key]}: ${labels[info[key].durum]}${info[key].not ? ` (${info[key].not})` : ''}`).join('\n');
                                    const acik = keys.filter((key) => info[key].durum === 'ACIK');
                                    const bekliyor = keys.filter((key) => info[key].durum === 'BEKLIYOR');
                                    const kapali = keys.filter((key) => info[key].durum === 'KAPALI');

                                    if (acik.length) {
                                      return (
                                        <span title={tooltip} className="inline-block whitespace-nowrap rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[10px] font-black text-emerald-700">
                                          {acik.map((key) => names[key]).join(' + ')}
                                        </span>
                                      );
                                    }

                                    if (bekliyor.length) {
                                      return (
                                        <span title={tooltip} className="inline-block whitespace-nowrap rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-[10px] font-black text-amber-700">
                                          AÇILIYOR
                                        </span>
                                      );
                                    }

                                    if (kapali.length) {
                                      return (
                                        <span title={tooltip} className="inline-block whitespace-nowrap rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[10px] font-black text-rose-600">
                                          KAPALI
                                        </span>
                                      );
                                    }

                                    return (
                                      <span title={tooltip} className="inline-block whitespace-nowrap rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[10px] font-black text-slate-500">
                                        AÇILMADI
                                      </span>
                                    );
                                  })()}
                                </td>
                              )}

                              <td className="px-4 py-3.5 text-right">
                                {isRequested ? (
                                  <div className="flex flex-col items-end gap-1.5">
                                    <div className="flex items-center justify-end gap-1.5">
                                      <div
                                        className={`rounded-xl border px-3 py-1.5 text-[11px] font-black whitespace-nowrap ${
                                          isRejected
                                            ? 'border-red-200 bg-red-50 text-red-600'
                                            : isSent
                                            ? 'border-blue-200 bg-blue-50 text-blue-700'
                                            : 'border-emerald-200 bg-emerald-50 text-emerald-700'
                                        }`}
                                      >
                                        {isRejected
                                          ? `✕ ${talepAdedi || 1} ADET RED`
                                          : isSent
                                          ? `✓ ${talepAdedi || 1} ADET GÖNDERİLDİ`
                                          : `✓ ${talepAdedi || 1} ADET TALEP`}
                                      </div>

                                      {isSent &&
                                        (isMasterAccess || isAdmin || isSuperAdminUser) && (
                                          <button
                                            disabled={deleteTalepLoadingIndex === rowIndex}
                                            onClick={() =>
                                              handleTalepKaydiSil(
                                                rowIndex,
                                                `${markaModel} (${hafiza})`,
                                                mevcutTalepler
                                              )
                                            }
                                            title="Cihaz satırını tamamen sil"
                                            className="flex h-7 w-7 items-center justify-center rounded-lg border border-red-200 bg-red-50 text-red-500 transition hover:bg-red-600 hover:text-white disabled:opacity-50"
                                          >
                                            {deleteTalepLoadingIndex === rowIndex ? '…' : '×'}
                                          </button>
                                        )}
                                    </div>

                                    <div className="max-w-[190px] truncate text-[10px] font-black uppercase tracking-wide text-slate-400">
                                      {mevcutTalepler}
                                    </div>

                                    {isRejected && redNedeni && (
                                      <div
                                        className="max-w-[200px] rounded-lg border border-red-100 bg-red-50 px-2 py-1 text-right text-[10px] font-bold leading-tight text-red-600"
                                        title={redNedeni}
                                      >
                                        {redNedeni}
                                      </div>
                                    )}

                                    {(isRejected || isSent) && kararTarihi && (
                                      <div className="text-[10px] font-semibold text-slate-400">
                                        {kararTarihi}
                                      </div>
                                    )}
                                  </div>
                                ) : stockSourceBranch && canManageCihazStock ? (
                                  <div className="flex items-center justify-end gap-1.5">
                                    <span className="inline-flex min-w-[112px] justify-center rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] font-black tracking-wider text-slate-400">
                                      KENDİ STOĞUNUZ
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => openCihazDuzenleModal(rowIndex)}
                                      className="rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-[11px] font-black tracking-wider text-blue-700 transition hover:bg-blue-600 hover:text-white"
                                      title="Cihaz detaylarını düzenle"
                                    >
                                      DÜZENLE
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    disabled={
                                      stokAdedi <= 0 ||
                                      talepSaving ||
                                      cnetDetailsMissing
                                    }
                                    onClick={() =>
                                      handleTalepGonder(
                                        rowIndex,
                                        `${markaModel} (${hafiza} - ${renk})`,
                                        stokAdedi
                                      )
                                    }
                                    title={
                                      cnetDetailsMissing
                                        ? `CNET cihazı için eksik: ${cnetMissingDetails.join(', ')}`
                                        : undefined
                                    }
                                    className="min-w-[124px] rounded-xl border-2 border-blue-600 px-3 py-2 text-[11px] font-black tracking-wider text-blue-600 transition hover:bg-blue-600 hover:text-white disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-50 disabled:text-slate-400"
                                  >
                                    {cnetDetailsMissing
                                      ? 'DETAYLAR EKSİK'
                                      : stokAdedi > 0
                                      ? 'TALEP OL'
                                      : 'STOK YOK'}
                                  </button>
                                )}
                              </td>
                            </tr>
                          );
                        })}

                        {pageRows.length === 0 && (
                          <tr>
                            <td
                              colSpan={canSeeBtk ? 13 : 11}
                              className="px-6 py-16 text-center"
                            >
                              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
                                <svg className="h-6 w-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.172 16.172a4 4 0 015.656 0M9 10h.01M15 10h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                                </svg>
                              </div>
                              <div className="mt-3 text-sm font-black text-slate-700">
                                Kayıt bulunamadı
                              </div>
                              <div className="mt-1 text-xs font-semibold text-slate-400">
                                Arama veya filtreleri temizleyip tekrar deneyin.
                              </div>
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>

                  {/* SAYFALAMA */}
                  <div className="flex flex-col gap-3 border-t border-slate-100 bg-slate-50/60 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
                    <div className="text-[10px] font-bold text-slate-500">
                      Toplam <span className="font-black text-slate-800">{filteredRows.length}</span> kayıttan{' '}
                      <span className="font-black text-slate-800">
                        {filteredRows.length === 0 ? 0 : pageStart + 1}
                      </span>
                      {' - '}
                      <span className="font-black text-slate-800">
                        {Math.min(pageStart + cihazTalepPerPage, filteredRows.length)}
                      </span>
                      {' arası gösteriliyor.'}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setCihazTalepPage((current) =>
                            Math.max(1, current - 1)
                          )
                        }
                        disabled={safePage <= 1}
                        className="h-9 rounded-xl border border-slate-200 bg-white px-3 text-[10px] font-black text-slate-600 disabled:opacity-30"
                      >
                        ‹
                      </button>

                      {Array.from(
                        { length: Math.min(totalPages, 5) },
                        (_, index) => {
                          let pageNumber = index + 1;

                          if (totalPages > 5 && safePage > 3) {
                            pageNumber = Math.min(
                              totalPages - 4 + index,
                              safePage - 2 + index
                            );
                          }

                          pageNumber = Math.max(
                            1,
                            Math.min(totalPages, pageNumber)
                          );

                          return pageNumber;
                        }
                      )
                        .filter(
                          (value, index, array) =>
                            array.indexOf(value) === index
                        )
                        .map((pageNumber) => (
                          <button
                            key={pageNumber}
                            type="button"
                            onClick={() =>
                              setCihazTalepPage(pageNumber)
                            }
                            className={`h-9 min-w-[36px] rounded-xl border px-2 text-[10px] font-black transition ${
                              safePage === pageNumber
                                ? 'border-blue-600 bg-blue-600 text-white shadow-md shadow-blue-500/20'
                                : 'border-slate-200 bg-white text-slate-600 hover:border-blue-200 hover:text-blue-600'
                            }`}
                          >
                            {pageNumber}
                          </button>
                        ))}

                      <button
                        type="button"
                        onClick={() =>
                          setCihazTalepPage((current) =>
                            Math.min(totalPages, current + 1)
                          )
                        }
                        disabled={safePage >= totalPages}
                        className="h-9 rounded-xl border border-slate-200 bg-white px-3 text-[10px] font-black text-slate-600 disabled:opacity-30"
                      >
                        ›
                      </button>

                      <select
                        value={cihazTalepPerPage}
                        onChange={(e: any) => {
                          setCihazTalepPerPage(Number(e.target.value));
                          setCihazTalepPage(1);
                        }}
                        className="ml-1 h-9 rounded-xl border border-slate-200 bg-white px-3 text-[10px] font-black text-slate-600 outline-none"
                      >
                        <option value={10}>10 / sayfa</option>
                        <option value={25}>25 / sayfa</option>
                        <option value={50}>50 / sayfa</option>
                      </select>
                    </div>
                  </div>
                </section>


                  </div>

                  {/* SAĞ PANEL */}
                  <aside className="hidden space-y-4 2xl:block">
                    <section className="overflow-hidden rounded-[24px] border border-slate-200 bg-white shadow-sm">
                      <div className="flex items-center justify-between border-b border-slate-100 px-4 py-4">
                        <div className="text-xs font-black text-slate-900">
                          Son İşlemler
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            if (canManageActiveRequests) {
                              setAktifTaleplerModalOpen(true);
                            }
                          }}
                          className="text-[10px] font-black uppercase tracking-wide text-blue-600"
                        >
                          Tümünü Gör
                        </button>
                      </div>

                      <div className="p-2">
                        {recentRequestItems.length > 0 ? (
                          recentRequestItems.map(({ row, rowIndex }) => {
                            const device = String(row?.[0] || '-');
                            const branch = String(row?.[9] || '-');
                            const status = getCihazTalepStatus(row);
                            const dateText = String(row?.[12] || row?.[10] || '').trim();

                            return (
                              <div
                                key={`recent-${rowIndex}`}
                                className="flex items-start gap-2.5 rounded-2xl px-2.5 py-3 transition hover:bg-slate-50"
                              >
                                <div
                                  className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
                                    status === 'GÖNDERİLDİ'
                                      ? 'bg-emerald-50 text-emerald-600'
                                      : status === 'REDDEDİLDİ'
                                      ? 'bg-rose-50 text-rose-600'
                                      : 'bg-blue-50 text-blue-600'
                                  }`}
                                >
                                  <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4" />
                                  </svg>
                                </div>

                                <div className="min-w-0 flex-1">
                                  <div className="truncate text-[11px] font-black text-slate-800">
                                    {device}
                                  </div>
                                  <div className="mt-0.5 truncate text-[10px] font-bold text-slate-400">
                                    {branch}
                                  </div>
                                  <div
                                    className={`mt-1 text-[10px] font-black ${
                                      status === 'GÖNDERİLDİ'
                                        ? 'text-emerald-600'
                                        : status === 'REDDEDİLDİ'
                                        ? 'text-rose-600'
                                        : 'text-blue-600'
                                    }`}
                                  >
                                    {status}
                                  </div>
                                  {dateText && (
                                    <div className="mt-0.5 truncate text-[10px] font-semibold text-slate-300">
                                      {dateText}
                                    </div>
                                  )}
                                </div>
                              </div>
                            );
                          })
                        ) : (
                          <div className="px-3 py-8 text-center text-[11px] font-bold text-slate-400">
                            Henüz işlem bulunmuyor.
                          </div>
                        )}
                      </div>
                    </section>

                    <section className="overflow-hidden rounded-[24px] border border-slate-200 bg-white shadow-sm">
                      <div className="border-b border-slate-100 px-4 py-4">
                        <div className="text-xs font-black text-slate-900">
                          Duyurular
                        </div>
                      </div>

                      <div className="space-y-1.5 p-2">
                        {[
                          ['Stok güncellemeleri', 'Liste verileri senkronize ediliyor.', 'blue'],
                          ['Talep sistemi', 'Mağaza talepleri anlık takip edilir.', 'violet'],
                          ['CNETMOBİL V2', 'Yeni panel geliştirmeleri aktif.', 'emerald'],
                        ].map(([title, detail, tone]) => (
                          <div
                            key={title}
                            className="flex items-start gap-2.5 rounded-2xl px-2.5 py-3 hover:bg-slate-50"
                          >
                            <div
                              className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
                                tone === 'blue'
                                  ? 'bg-blue-50 text-blue-600'
                                  : tone === 'violet'
                                  ? 'bg-violet-50 text-violet-600'
                                  : 'bg-emerald-50 text-emerald-600'
                              }`}
                            >
                              <span className="text-[10px] font-black">i</span>
                            </div>

                            <div>
                              <div className="text-[11px] font-black text-slate-800">
                                {title}
                              </div>
                              <div className="mt-0.5 text-[10px] font-semibold leading-4 text-slate-400">
                                {detail}
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </section>
                  </aside>
                </div>

                {/* BİLGİLENDİRME */}
                <section className="flex flex-col gap-4 rounded-[22px] border border-blue-100 bg-gradient-to-r from-blue-50 to-white px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-start gap-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white">
                      <span className="font-black">i</span>
                    </div>
                    <div>
                      <div className="text-xs font-black text-slate-800">
                        Bilgilendirme
                      </div>
                      <div className="mt-0.5 text-[10px] font-semibold text-slate-500 sm:text-[11px]">
                        Talep ettiğiniz cihazlar mağaza stok durumuna göre değerlendirilir. Sonuçlar panel üzerinden görüntülenir.
                      </div>
                    </div>
                  </div>

                  <div className="text-right">
                    <div className="text-xs font-black tracking-[0.14em] text-blue-700">
                      CNETMOBİL V2
                    </div>
                    <div className="mt-0.5 text-[11px] font-bold uppercase tracking-[0.18em] text-slate-400">
                      Teknoloji Her Yerde
                    </div>
                  </div>
                </section>
              </div>
            );
          })()}

{/* YÖNETİCİ: DÜZENLE SONRASI N11 İLAN AÇ */}
{n11AcImei && canSeeBtk && (
  <div className="fixed inset-0 z-[270] flex items-start justify-center overflow-y-auto bg-slate-950/65 p-4 backdrop-blur-md print:hidden">
    <div className="my-6 w-full max-w-5xl rounded-[28px] bg-slate-50 p-5 shadow-2xl">
      <div className="mb-3 flex items-center justify-between">
        <div className="text-sm font-black text-slate-800">N11'de aç · IMEI {n11AcImei}</div>
        <button type="button" onClick={() => { setN11AcImei(null); void loadPostgresStock(); }} className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-black text-slate-600 hover:bg-slate-100">Kapat</button>
      </div>
      <N11IlanAc key={n11AcImei} baslangicImei={n11AcImei} />
    </div>
  </div>
)}

{/* CİHAZ TALEP PROFESYONEL İŞLEM MODALI */}
{cihazTalepDialog && (
  <div className="fixed inset-0 z-[260] flex items-center justify-center bg-slate-950/65 backdrop-blur-md p-4 print:hidden">
    <div className={`w-full overflow-hidden rounded-[32px] border border-white/20 bg-white shadow-2xl animate-in fade-in zoom-in-95 duration-200 ${
      cihazTalepDialog.type === 'cihaz_toplu_ekle'
        ? 'max-w-5xl'
        : 'max-w-md'
    }`}>
      {cihazTalepDialog.type === 'adet' && (
        <>
          <div className="bg-gradient-to-r from-blue-600 to-indigo-600 px-7 py-6 text-white">
            <div className="flex items-center gap-4">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/15 ring-1 ring-white/20">
                <svg className="h-6 w-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4" /></svg>
              </div>
              <div>
                <h3 className="text-xl font-black tracking-tight">CİHAZ TALEBİ</h3>
                <p className="mt-1 text-xs font-bold text-blue-100">Talep etmek istediğiniz adedi seçin</p>
              </div>
            </div>
          </div>
          <div className="p-7">
            <div className="mb-5 rounded-2xl border border-slate-200 bg-slate-50 p-4">
              <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">CİHAZ</p>
              <p className="mt-1 font-black text-slate-900">{cihazTalepDialog.modelName}</p>
              <div className="mt-3 flex items-center justify-between rounded-xl bg-white px-4 py-3 border border-slate-200">
                <span className="text-xs font-bold text-slate-500">Mevcut stok</span>
                <span className="text-lg font-black text-emerald-600">{cihazTalepDialog.stokAdedi} ADET</span>
              </div>
            </div>
            <label className="mb-2 block text-[10px] font-black uppercase tracking-widest text-slate-500">TALEP ADEDİ</label>
            <div className="flex items-center gap-3">
              <button type="button" onClick={() => setTalepAdetInput(String(Math.max(1, (Number(talepAdetInput) || 1) - 1)))} className="h-14 w-14 rounded-2xl border border-slate-200 bg-slate-50 text-2xl font-black text-slate-700 hover:bg-slate-100">−</button>
              <input autoFocus type="number" min={1} max={cihazTalepDialog.stokAdedi} value={talepAdetInput} onChange={(e: any) => setTalepAdetInput(e.target.value)} className="h-14 flex-1 rounded-2xl border-2 border-slate-200 bg-white text-center text-2xl font-black text-slate-900 outline-none focus:border-blue-500 focus:ring-4 focus:ring-blue-50" />
              <button type="button" onClick={() => setTalepAdetInput(String(Math.min(cihazTalepDialog.stokAdedi, (Number(talepAdetInput) || 0) + 1)))} className="h-14 w-14 rounded-2xl border border-slate-200 bg-slate-50 text-2xl font-black text-slate-700 hover:bg-slate-100">+</button>
            </div>
            <div className="mt-6 flex gap-3">
              <button onClick={() => setCihazTalepDialog(null)} disabled={talepSaving} className="flex-1 rounded-2xl border border-slate-200 bg-white py-3.5 text-xs font-black uppercase tracking-widest text-slate-500 hover:bg-slate-50 disabled:opacity-50">İPTAL</button>
              <button onClick={submitTalep} disabled={talepSaving} className="flex-[1.4] rounded-2xl bg-blue-600 py-3.5 text-xs font-black uppercase tracking-widest text-white shadow-lg shadow-blue-200 hover:bg-blue-700 disabled:opacity-50">{talepSaving ? 'GÖNDERİLİYOR...' : 'TALEBİ OLUŞTUR'}</button>
            </div>
          </div>
        </>
      )}

      {cihazTalepDialog.type === 'gonder' && (
        <>
          <div className="bg-gradient-to-r from-emerald-600 to-teal-600 px-7 py-6 text-white">
            <div className="flex items-center gap-4">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/15 ring-1 ring-white/20">
                <svg className="h-6 w-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" /></svg>
              </div>
              <div><h3 className="text-xl font-black">GÖNDERİLDİ ONAYI</h3><p className="mt-1 text-xs font-bold text-emerald-100">İşlemi onaylamadan önce kontrol edin</p></div>
            </div>
          </div>
          <div className="p-7">
            <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50 p-5">
              <div className="flex justify-between gap-4"><span className="text-xs font-bold text-slate-400">MAĞAZA</span><span className="text-right text-sm font-black text-slate-900">{cihazTalepDialog.magaza}</span></div>
              <div className="flex justify-between gap-4"><span className="text-xs font-bold text-slate-400">CİHAZ</span><span className="text-right text-sm font-black text-slate-900">{cihazTalepDialog.cihazAdi}</span></div>
            </div>
            <p className="mt-4 text-sm font-semibold leading-relaxed text-slate-600">Talep <b>GÖNDERİLDİ</b> olarak işaretlenecek ve mağaza bu durumu anlık görecek.</p>
            <div className="mt-6 flex gap-3">
              <button onClick={() => setCihazTalepDialog(null)} disabled={gonderildiLoadingIndex !== null} className="flex-1 rounded-2xl border border-slate-200 py-3.5 text-xs font-black uppercase tracking-widest text-slate-500 hover:bg-slate-50 disabled:opacity-50">VAZGEÇ</button>
              <button onClick={submitGonderildi} disabled={gonderildiLoadingIndex !== null} className="flex-[1.4] rounded-2xl bg-emerald-600 py-3.5 text-xs font-black uppercase tracking-widest text-white shadow-lg shadow-emerald-200 hover:bg-emerald-700 disabled:opacity-50">{gonderildiLoadingIndex !== null ? 'İŞLENİYOR...' : 'GÖNDERİLDİ YAP'}</button>
            </div>
          </div>
        </>
      )}

      {cihazTalepDialog.type === 'toplu_gonder' && (
        <>
          <div className="bg-gradient-to-r from-emerald-600 to-teal-600 px-7 py-6 text-white">
            <div className="flex items-center gap-4">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/15 ring-1 ring-white/20">
                <svg className="h-6 w-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" /></svg>
              </div>
              <div><h3 className="text-xl font-black">TOPLU GÖNDERİM ONAYI</h3><p className="mt-1 text-xs font-bold text-emerald-100">İşlemi onaylamadan önce kontrol edin</p></div>
            </div>
          </div>
          <div className="p-7">
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-5">
              <div className="flex justify-between gap-4"><span className="text-xs font-bold text-slate-400">SEÇİLEN TALEP</span><span className="text-right text-sm font-black text-slate-900">{cihazTalepDialog.count} adet</span></div>
            </div>
            <p className="mt-4 text-sm font-semibold leading-relaxed text-slate-600">Seçili <b>{cihazTalepDialog.count}</b> talebi göndermek istediğinize emin misiniz? Talepler <b>GÖNDERİLDİ</b> olarak işaretlenecek ve mağazalar bu durumu anlık görecek.</p>
            <div className="mt-6 flex gap-3">
              <button onClick={() => setCihazTalepDialog(null)} disabled={topluGonderLoading} className="flex-1 rounded-2xl border border-slate-200 py-3.5 text-xs font-black uppercase tracking-widest text-slate-500 hover:bg-slate-50 disabled:opacity-50">VAZGEÇ</button>
              <button onClick={submitTopluGonder} disabled={topluGonderLoading} className="flex-[1.4] rounded-2xl bg-emerald-600 py-3.5 text-xs font-black uppercase tracking-widest text-white shadow-lg shadow-emerald-200 hover:bg-emerald-700 disabled:opacity-50">{topluGonderLoading ? 'İŞLENİYOR...' : 'SEÇİLENLERİ GÖNDER'}</button>
            </div>
          </div>
        </>
      )}

      {cihazTalepDialog.type === 'red' && (
        <>
          <div className="bg-gradient-to-r from-red-600 to-rose-600 px-7 py-6 text-white">
            <div className="flex items-center gap-4">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/15 ring-1 ring-white/20">
                <svg className="h-6 w-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
              </div>
              <div><h3 className="text-xl font-black">TALEBİ REDDET</h3><p className="mt-1 text-xs font-bold text-red-100">Red nedeni mağaza ekranında görünecek</p></div>
            </div>
          </div>
          <div className="p-7">
            <div className="mb-4 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-sm">
              <p><span className="font-bold text-slate-400">Mağaza:</span> <span className="font-black text-slate-900">{cihazTalepDialog.magaza}</span></p>
              <p className="mt-1"><span className="font-bold text-slate-400">Cihaz:</span> <span className="font-black text-slate-900">{cihazTalepDialog.cihazAdi}</span></p>
            </div>
            <label className="mb-2 block text-[10px] font-black uppercase tracking-widest text-slate-500">RED NEDENİ</label>
            <textarea autoFocus value={redNedeniInput} onChange={(e: any) => setRedNedeniInput(e.target.value)} rows={4} maxLength={250} placeholder="Örn: Stok fazlası mevcut, cihaz başka işlem için ayrıldı..." className="w-full resize-none rounded-2xl border-2 border-slate-200 bg-white p-4 text-sm font-bold text-slate-800 outline-none placeholder:text-slate-300 focus:border-red-500 focus:ring-4 focus:ring-red-50" />
            <div className="mt-2 text-right text-[10px] font-bold text-slate-400">{redNedeniInput.length}/250</div>
            <div className="mt-5 flex gap-3">
              <button onClick={() => setCihazTalepDialog(null)} disabled={redLoadingIndex !== null} className="flex-1 rounded-2xl border border-slate-200 py-3.5 text-xs font-black uppercase tracking-widest text-slate-500 hover:bg-slate-50 disabled:opacity-50">VAZGEÇ</button>
              <button onClick={submitTalepRed} disabled={redLoadingIndex !== null || !redNedeniInput.trim()} className="flex-[1.4] rounded-2xl bg-red-600 py-3.5 text-xs font-black uppercase tracking-widest text-white shadow-lg shadow-red-200 hover:bg-red-700 disabled:opacity-40">{redLoadingIndex !== null ? 'REDDEDİLİYOR...' : 'REDDET'}</button>
            </div>
          </div>
        </>
      )}

      {cihazTalepDialog.type === 'cihaz_ekle' && (
        <>
          <div className="bg-gradient-to-r from-blue-600 to-indigo-600 px-7 py-6 text-white">
            <div className="flex items-center gap-4">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/15 ring-1 ring-white/20">
                <svg className="h-6 w-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M12 4v16m8-8H4" /></svg>
              </div>
              <div><h3 className="text-xl font-black">YENİ CİHAZ EKLE</h3><p className="mt-1 text-xs font-bold text-blue-100">Cihaz Talep listesine tekli stok kaydı oluştur</p></div>
            </div>
          </div>
          <div className="p-6 max-h-[72vh] overflow-y-auto custom-scrollbar">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2"><label className="mb-1.5 block text-[11px] font-black uppercase tracking-widest text-slate-400">MARKA / MODEL *</label><input autoFocus value={cihazEkleForm.markaModel} onChange={(e: any) =>setCihazEkleForm(p=>({...p,markaModel:e.target.value}))} placeholder="Örn: iPhone 15 Pro" className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-black outline-none focus:border-blue-500 focus:bg-white" /></div>
              <div>
                <label className="mb-1.5 block text-[11px] font-black uppercase tracking-widest text-slate-400">HAFIZA *</label>
                <select value={cihazEkleForm.hafiza} onChange={(e: any) =>setCihazEkleForm(p=>({...p,hafiza:e.target.value}))} className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-black outline-none focus:border-blue-500 focus:bg-white">
                  <option value="">Hafıza seçin</option>
                  <option value="16GB">16GB</option><option value="32GB">32GB</option><option value="64GB">64GB</option><option value="128GB">128GB</option>
                  <option value="256GB">256GB</option><option value="512GB">512GB</option><option value="1TB">1TB</option><option value="2TB">2TB</option>
                </select>
              </div>
              <div>
                <label className="mb-1.5 block text-[11px] font-black uppercase tracking-widest text-slate-400">RENK *</label>
                <div className="relative">
                  {cihazEkleForm.renk && cihazEkleForm.renk !== 'DİĞER' && (
                    <span className="pointer-events-none absolute left-4 top-1/2 z-10 h-3.5 w-3.5 -translate-y-1/2 rounded-full border border-slate-300 shadow-sm" style={{ backgroundColor: ({
                      'SİYAH':'#111827','BEYAZ':'#ffffff','MAVİ':'#3b82f6','LACİVERT':'#1e3a8a','GRİ':'#6b7280','GÜMÜŞ':'#cbd5e1','ALTIN':'#d4af37','YEŞİL':'#22c55e','KIRMIZI':'#ef4444','MOR':'#8b5cf6','PEMBE':'#ec4899','SARI':'#eab308','TURUNCU':'#f97316','KAHVERENGİ':'#92400e','BEJ':'#d6c6a5','TİTANYUM':'#8c8c89','NATURAL TİTANYUM':'#a59f91','SİYAH TİTANYUM':'#4a4a47','BEYAZ TİTANYUM':'#e7e5df','MAVİ TİTANYUM':'#536878'
                    } as Record<string,string>)[cihazEkleForm.renk] || '#cbd5e1' }} />
                  )}
                  <select value={cihazEkleForm.renk} onChange={(e: any) =>setCihazEkleForm(p=>({...p,renk:e.target.value,renkDiger:e.target.value==='DİĞER'?p.renkDiger:''}))} className={`w-full rounded-xl border border-slate-200 bg-slate-50 py-3 pr-4 text-sm font-black outline-none focus:border-blue-500 focus:bg-white ${cihazEkleForm.renk && cihazEkleForm.renk !== 'DİĞER' ? 'pl-10' : 'px-4'}`}>
                    <option value="">Renk seçin</option>
                    <option value="SİYAH">SİYAH</option><option value="BEYAZ">BEYAZ</option><option value="MAVİ">MAVİ</option><option value="LACİVERT">LACİVERT</option>
                    <option value="GRİ">GRİ</option><option value="GÜMÜŞ">GÜMÜŞ</option><option value="ALTIN">ALTIN</option><option value="YEŞİL">YEŞİL</option>
                    <option value="KIRMIZI">KIRMIZI</option><option value="MOR">MOR</option><option value="PEMBE">PEMBE</option><option value="SARI">SARI</option>
                    <option value="TURUNCU">TURUNCU</option><option value="KAHVERENGİ">KAHVERENGİ</option><option value="BEJ">BEJ</option><option value="TİTANYUM">TİTANYUM</option>
                    <option value="NATURAL TİTANYUM">NATURAL TİTANYUM</option><option value="SİYAH TİTANYUM">SİYAH TİTANYUM</option><option value="BEYAZ TİTANYUM">BEYAZ TİTANYUM</option><option value="MAVİ TİTANYUM">MAVİ TİTANYUM</option>
                    <option value="DİĞER">DİĞER / ÖZEL RENK</option>
                  </select>
                </div>
                {cihazEkleForm.renk === 'DİĞER' && (
                  <input autoFocus value={cihazEkleForm.renkDiger} onChange={(e: any) =>setCihazEkleForm(p=>({...p,renkDiger:e.target.value.toUpperCase()}))} placeholder="Özel rengi yazın" className="mt-2 w-full rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm font-black uppercase outline-none focus:border-blue-500 focus:bg-white" />
                )}
              </div>
              <div><label className="mb-1.5 block text-[11px] font-black uppercase tracking-widest text-slate-400">PİL</label><input value={cihazEkleForm.pil} onChange={(e: any) =>setCihazEkleForm(p=>({...p,pil:e.target.value}))} placeholder="%100" className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-bold outline-none focus:border-blue-500 focus:bg-white" /></div>
              <div><label className="mb-1.5 block text-[11px] font-black uppercase tracking-widest text-slate-400">GRADE</label><select value={cihazEkleForm.grade} onChange={(e: any) =>setCihazEkleForm(p=>({...p,grade:e.target.value}))} className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-black outline-none focus:border-blue-500"><option>OUTLET</option><option>İYİ</option><option>ÇOK İYİ</option><option>MÜKEMMEL</option></select></div>
              <div><label className="mb-1.5 block text-[11px] font-black uppercase tracking-widest text-slate-400">GARANTİ</label><input value={cihazEkleForm.garanti} onChange={(e: any) =>setCihazEkleForm(p=>({...p,garanti:e.target.value}))} placeholder="1 YIL" className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-bold outline-none focus:border-blue-500 focus:bg-white" /></div>
              {stockSourceBranch ? (
                <div>
                  <label className="mb-1.5 block text-[11px] font-black uppercase tracking-widest text-slate-400">IMEI *</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={15}
                    value={cihazEkleForm.imei}
                    onChange={(e: any) =>
                      setCihazEkleForm(p => ({
                        ...p,
                        imei: String(e.target.value || '').replace(/\D/g, '').slice(0, 15)
                      }))
                    }
                    placeholder="35XXXXXXXXXXXXX"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-black outline-none focus:border-blue-500 focus:bg-white"
                  />
                </div>
              ) : (
                <div><label className="mb-1.5 block text-[11px] font-black uppercase tracking-widest text-slate-400">STOK ADET *</label><input type="number" min={1} value={cihazEkleForm.stokAdet} onChange={(e: any) =>setCihazEkleForm(p=>({...p,stokAdet:e.target.value}))} className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-black outline-none focus:border-blue-500 focus:bg-white" /></div>
              )}
              <div className="sm:col-span-2"><label className="mb-1.5 block text-[11px] font-black uppercase tracking-widest text-slate-400">DEĞİŞEN PARÇA</label><input value={cihazEkleForm.degisenParca} onChange={(e: any) =>setCihazEkleForm(p=>({...p,degisenParca:e.target.value}))} placeholder="Orijinal / Yok" className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-bold outline-none focus:border-blue-500 focus:bg-white" /></div>
              <div className="sm:col-span-2"><label className="mb-1.5 block text-[11px] font-black uppercase tracking-widest text-slate-400">KUTU / FATURA</label><input value={cihazEkleForm.kutuFatura} onChange={(e: any) =>setCihazEkleForm(p=>({...p,kutuFatura:e.target.value}))} placeholder="Kutu Var / Fatura Yok" className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-bold outline-none focus:border-blue-500 focus:bg-white" /></div>
            </div>
            <div className="mt-6 flex gap-3">
              <button onClick={()=>setCihazTalepDialog(null)} disabled={cihazEkleSaving} className="flex-1 rounded-2xl border border-slate-200 py-3.5 text-xs font-black uppercase tracking-widest text-slate-500 hover:bg-slate-50 disabled:opacity-50">VAZGEÇ</button>
              <button onClick={submitCihazEkle} disabled={cihazEkleSaving} className="flex-[1.4] rounded-2xl bg-blue-600 py-3.5 text-xs font-black uppercase tracking-widest text-white shadow-lg shadow-blue-200 hover:bg-blue-700 disabled:opacity-50">{cihazEkleSaving ? 'EKLENİYOR...' : 'CİHAZI EKLE'}</button>
            </div>
          </div>
        </>
      )}


      {cihazTalepDialog.type === 'cihaz_duzenle' && (
        <>
          <div className="bg-gradient-to-r from-slate-800 via-blue-800 to-indigo-800 px-7 py-6 text-white">
            <div className="flex items-center gap-4">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/15 ring-1 ring-white/20">
                <svg className="h-6 w-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M12 20h9M16.5 3.5a2.121 2.121 0 013 3L8 18l-4 1 1-4L16.5 3.5z" /></svg>
              </div>
              <div>
                <h3 className="text-xl font-black">CİHAZ DETAY DÜZENLE</h3>
                <p className="mt-1 text-xs font-bold text-blue-100">IMEI ve cihaz kimliği sabittir</p>
              </div>
            </div>
          </div>
          <div className="max-h-[72vh] overflow-y-auto p-6 custom-scrollbar">
            <div className="mb-4 rounded-2xl border border-slate-200 bg-slate-50 p-4">
              <div className="text-sm font-black text-slate-900">{cihazTalepDialog.markaModel} · {cihazTalepDialog.hafiza}</div>
              <div className="mt-1 font-mono text-xs font-bold text-slate-500">IMEI {cihazTalepDialog.imei}</div>
              <div className="mt-2 text-[11px] font-black uppercase tracking-wider text-slate-400">Marka / model / hafıza / IMEI / mağaza bu ekrandan değişmez.</div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-[11px] font-black uppercase tracking-widest text-slate-400">RENK</label>
                <input value={cihazDuzenleForm.renk} onChange={(e:any)=>setCihazDuzenleForm(p=>({...p,renk:e.target.value.toUpperCase()}))} className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-black uppercase outline-none focus:border-blue-500 focus:bg-white" />
              </div>
              <div>
                <label className="mb-1.5 block text-[11px] font-black uppercase tracking-widest text-slate-400">PİL %</label>
                <input inputMode="numeric" maxLength={3} value={cihazDuzenleForm.pil} onChange={(e:any)=>setCihazDuzenleForm(p=>({...p,pil:String(e.target.value||'').replace(/\D/g,'').slice(0,3)}))} placeholder="100" className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-black outline-none focus:border-blue-500 focus:bg-white" />
              </div>
              <div>
                <label className="mb-1.5 block text-[11px] font-black uppercase tracking-widest text-slate-400">GRADE</label>
                <select value={cihazDuzenleForm.grade} onChange={(e:any)=>setCihazDuzenleForm(p=>({...p,grade:e.target.value}))} className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-black outline-none focus:border-blue-500">
                  <option value="">Seçin</option><option>OUTLET</option><option>İYİ</option><option>ÇOK İYİ</option><option>MÜKEMMEL</option>
                </select>
              </div>
              <div>
                <label className="mb-1.5 block text-[11px] font-black uppercase tracking-widest text-slate-400">GARANTİ</label>
                <input value={cihazDuzenleForm.garanti} onChange={(e:any)=>setCihazDuzenleForm(p=>({...p,garanti:e.target.value}))} placeholder="1 YIL" className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-bold outline-none focus:border-blue-500 focus:bg-white" />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1.5 block text-[11px] font-black uppercase tracking-widest text-slate-400">DEĞİŞEN PARÇA</label>
                <input value={cihazDuzenleForm.degisenParca} onChange={(e:any)=>setCihazDuzenleForm(p=>({...p,degisenParca:e.target.value}))} placeholder="Orijinal / Yok" className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-bold outline-none focus:border-blue-500 focus:bg-white" />
              </div>
              {stockSourceBranch === 'CNET' && (
                <div className="sm:col-span-2 rounded-2xl border border-red-100 bg-red-50/60 p-3">
                  <label className="mb-1.5 block text-[11px] font-black uppercase tracking-widest text-red-500">
                    VODAFONE FİYATI (TL) <span className="font-semibold normal-case tracking-normal text-slate-400">· sadece Vodafone kanalı görür, boş bırakırsanız Vodafone vitrininde görünmez</span>
                  </label>
                  <input
                    inputMode="numeric"
                    value={cihazDuzenleForm.vodafoneFiyat}
                    onChange={(e: any) =>
                      setCihazDuzenleForm((p) => ({ ...p, vodafoneFiyat: String(e.target.value || '').replace(/[^0-9]/g, '').slice(0, 9) }))
                    }
                    placeholder="Örn. 24500"
                    className="w-full rounded-xl border border-red-100 bg-white px-4 py-3 text-sm font-black outline-none focus:border-red-400"
                  />
                </div>
              )}
              <div className="sm:col-span-2">
                <label className="mb-1.5 block text-[11px] font-black uppercase tracking-widest text-slate-400">KUTU / FATURA</label>
                <input value={cihazDuzenleForm.kutuFatura} onChange={(e:any)=>setCihazDuzenleForm(p=>({...p,kutuFatura:e.target.value}))} placeholder="Kutu Var / Fatura Yok" className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-bold outline-none focus:border-blue-500 focus:bg-white" />
              </div>
            </div>

            {canSeeBtk && (
              <label className="mt-4 flex cursor-pointer items-start gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-3">
                <input type="checkbox" checked={cihazDuzenleN11Ac} onChange={(e: any) => setCihazDuzenleN11Ac(e.target.checked)} className="mt-0.5 h-4 w-4" />
                <span className="text-[12px] font-bold leading-5 text-emerald-800">Kaydettikten sonra N11'de aç <span className="block text-[11px] font-semibold text-emerald-700">Kayıttan sonra bu IMEI için N11 ilan açma penceresi açılır (katalog ve fiyatı sen onaylarsın). Mağaza göremez.</span></span>
              </label>
            )}

            {isSuperAdminUser && (
              <div className="mt-6 rounded-2xl border border-red-200 bg-red-50 p-4">
                <div className="text-[11px] font-black uppercase tracking-widest text-red-500">SUPER ADMIN · TEST TEMİZLİĞİ</div>
                <div className="mt-1 text-[11px] font-semibold leading-5 text-red-700">
                  Yalnızca manuel eklenmiş test cihazlarını tamamen temizlemek için kullanın.
                  Gerçek WingSM cihazları bu işlemle silinemez.
                </div>
                <button
                  type="button"
                  onClick={deleteTestCihaz}
                  disabled={cihazDuzenleSaving || cihazSilSaving}
                  className="mt-3 w-full rounded-xl border border-red-300 bg-white px-4 py-3 text-[10px] font-black uppercase tracking-widest text-red-600 transition hover:bg-red-600 hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {cihazSilSaving ? 'TEST CİHAZI SİLİNİYOR...' : 'TEST CİHAZINI TAMAMEN SİL'}
                </button>
              </div>
            )}

            <div className="mt-4 flex gap-3">
              <button onClick={()=>setCihazTalepDialog(null)} disabled={cihazDuzenleSaving || cihazSilSaving} className="flex-1 rounded-2xl border border-slate-200 py-3.5 text-xs font-black uppercase tracking-widest text-slate-500 hover:bg-slate-50 disabled:opacity-50">VAZGEÇ</button>
              <button onClick={submitCihazDuzenle} disabled={cihazDuzenleSaving || cihazSilSaving} className="flex-[1.4] rounded-2xl bg-blue-600 py-3.5 text-xs font-black uppercase tracking-widest text-white shadow-lg shadow-blue-200 hover:bg-blue-700 disabled:opacity-50">{cihazDuzenleSaving ? 'KAYDEDİLİYOR...' : 'DEĞİŞİKLİKLERİ KAYDET'}</button>
            </div>
          </div>
        </>
      )}


      {cihazTalepDialog.type === 'cihaz_toplu_ekle' && (
        <>
          <div className="bg-gradient-to-r from-[#15345d] via-blue-700 to-indigo-700 px-6 py-5 text-white sm:px-8 sm:py-6">
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white/15 ring-1 ring-white/20">
                  <svg className="h-6 w-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.3} d="M4 5h16v14H4zM8 9h8M8 13h8M8 17h5" />
                  </svg>
                </div>

                <div>
                  <h3 className="text-xl font-black sm:text-2xl">
                    TOPLU CİHAZ EKLE
                  </h3>
                  <p className="mt-1 text-xs font-bold text-blue-100">
                    Excel şablonunu indir, doldur ve tek seferde yükle
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  if (!bulkCihazSaving) {
                    setCihazTalepDialog(null);
                  }
                }}
                disabled={bulkCihazSaving}
                className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/10 text-lg font-black text-white transition hover:bg-white/20 disabled:opacity-50"
              >
                ×
              </button>
            </div>
          </div>

          <div className="max-h-[76vh] overflow-y-auto p-5 custom-scrollbar sm:p-7">
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <section className="rounded-[24px] border border-blue-100 bg-gradient-to-br from-blue-50 to-white p-5">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-600 text-white">
                  <span className="text-sm font-black">1</span>
                </div>

                <h4 className="mt-4 text-base font-black text-slate-900">
                  Excel Şablonunu İndir
                </h4>

                <p className="mt-2 text-xs font-semibold leading-5 text-slate-500">
                  Başlıkları değiştirmeden cihazları satır satır doldurun.
                  IMEI, Marka / Model, Hafıza ve Renk zorunludur. 1 satır = 1 cihaz.
                </p>

                <button
                  type="button"
                  onClick={downloadCihazTalepTemplate}
                  className="mt-5 flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-blue-600 px-5 text-xs font-black uppercase tracking-wider text-white shadow-lg shadow-blue-500/20 transition hover:bg-blue-700"
                >
                  <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M12 3v12m0 0l-4-4m4 4l4-4M5 21h14" />
                  </svg>
                  Şablonu İndir
                </button>
              </section>

              <section className="rounded-[24px] border border-violet-100 bg-gradient-to-br from-violet-50 to-white p-5">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-violet-600 text-white">
                  <span className="text-sm font-black">2</span>
                </div>

                <h4 className="mt-4 text-base font-black text-slate-900">
                  Doldurulmuş Excel'i Yükle
                </h4>

                <p className="mt-2 text-xs font-semibold leading-5 text-slate-500">
                  Dosyanızı .xlsx olarak kaydedin. Sistem satırları kontrol eder,
                  hata varsa yüklemeden önce size gösterir.
                </p>

                <label className="mt-5 flex min-h-[48px] cursor-pointer items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-violet-200 bg-white px-5 text-xs font-black text-violet-700 transition hover:border-violet-400 hover:bg-violet-50">
                  <input
                    type="file"
                    accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                    className="hidden"
                    disabled={bulkCihazSaving || bulkCihazParsing}
                    onChange={(e: any) => {
                      const file = e.target.files?.[0] || null;
                      handleTopluCihazExcelSec(file);
                      e.currentTarget.value = '';
                    }}
                  />

                  <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M12 16V4m0 0L8 8m4-4l4 4M5 20h14" />
                  </svg>

                  {bulkCihazParsing
                    ? 'EXCEL OKUNUYOR...'
                    : 'EXCEL DOSYASI SEÇ'}
                </label>

                {bulkCihazFileName && (
                  <div className="mt-3 truncate rounded-xl bg-white px-3 py-2 text-[10px] font-bold text-slate-500 ring-1 ring-slate-100">
                    {bulkCihazFileName}
                  </div>
                )}
              </section>
            </div>

            {bulkCihazError && (
              <div className="mt-4 whitespace-pre-line rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-bold leading-5 text-red-700">
                {bulkCihazError}
              </div>
            )}

            {bulkCihazRows.length > 0 && !bulkCihazError && (
              <section className="mt-5 overflow-hidden rounded-[24px] border border-emerald-100 bg-white">
                <div className="flex flex-col gap-3 border-b border-slate-100 bg-emerald-50/60 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <div className="text-sm font-black text-emerald-800">
                      Excel Hazır
                    </div>
                    <div className="mt-0.5 text-[10px] font-bold text-emerald-600">
                      {bulkCihazRows.length} cihaz doğrulandı ve yüklemeye hazır.
                    </div>
                  </div>

                  <span className="w-fit rounded-full bg-emerald-600 px-3 py-1.5 text-[11px] font-black uppercase tracking-wider text-white">
                    {bulkCihazRows.length} KAYIT
                  </span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full min-w-[900px] text-left text-[10px]">
                    <thead>
                      <tr className="border-b border-slate-100 bg-slate-50">
                        <th className="px-4 py-3 font-black text-slate-500">#</th>
                        <th className="px-4 py-3 font-black text-slate-500">MARKA / MODEL</th>
                        <th className="px-4 py-3 font-black text-slate-500">HAFIZA</th>
                        <th className="px-4 py-3 font-black text-slate-500">RENK</th>
                        <th className="px-4 py-3 font-black text-slate-500">PİL</th>
                        <th className="px-4 py-3 font-black text-slate-500">GRADE</th>
                        <th className="px-4 py-3 font-black text-slate-500">GARANTİ</th>
                        <th className="px-4 py-3 font-black text-slate-500">IMEI</th>
                      </tr>
                    </thead>

                    <tbody>
                      {bulkCihazRows.slice(0, 8).map((item, index) => (
                        <tr
                          key={`${item.imei}-${index}`}
                          className="border-b border-slate-50"
                        >
                          <td className="px-4 py-3 font-black text-slate-400">
                            {index + 1}
                          </td>
                          <td className="px-4 py-3 font-black text-slate-900">
                            {item.markaModel}
                          </td>
                          <td className="px-4 py-3 font-bold text-slate-600">
                            {item.hafiza}
                          </td>
                          <td className="px-4 py-3 font-bold text-slate-600">
                            {item.renk}
                          </td>
                          <td className="px-4 py-3 font-bold text-slate-600">
                            {item.pil || '-'}
                          </td>
                          <td className="px-4 py-3 font-bold text-slate-600">
                            {item.grade || '-'}
                          </td>
                          <td className="px-4 py-3 font-bold text-slate-600">
                            {item.garanti || '-'}
                          </td>
                          <td className="px-4 py-3">
                            <span className="rounded-lg bg-blue-50 px-2 py-1 font-black text-blue-700">
                              {item.imei}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {bulkCihazRows.length > 8 && (
                  <div className="border-t border-slate-100 bg-slate-50 px-5 py-3 text-center text-[11px] font-bold text-slate-400">
                    Önizlemede ilk 8 kayıt gösteriliyor. Toplam {bulkCihazRows.length} cihaz yüklenecek.
                  </div>
                )}
              </section>
            )}

            <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={() => setCihazTalepDialog(null)}
                disabled={bulkCihazSaving}
                className="h-12 rounded-2xl border border-slate-200 px-6 text-xs font-black uppercase tracking-wider text-slate-500 transition hover:bg-slate-50 disabled:opacity-50"
              >
                Vazgeç
              </button>

              <button
                type="button"
                onClick={submitTopluCihazEkle}
                disabled={
                  bulkCihazSaving ||
                  bulkCihazParsing ||
                  !bulkCihazRows.length ||
                  !!bulkCihazError
                }
                className="h-12 rounded-2xl bg-emerald-600 px-7 text-xs font-black uppercase tracking-wider text-white shadow-lg shadow-emerald-500/20 transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {bulkCihazSaving
                  ? `${bulkCihazRows.length} CİHAZ YÜKLENİYOR...`
                  : `${bulkCihazRows.length || 0} CİHAZI TOPLU YÜKLE`}
              </button>
            </div>
          </div>
        </>
      )}

      {cihazTalepDialog.type === 'message' && (() => {
        const isError = cihazTalepDialog.tone === 'error';
        const isSuccess = cihazTalepDialog.tone === 'success';
        return (
          <div className="p-8 text-center">
            <div className={`mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-3xl ${isError ? 'bg-red-50 text-red-600' : isSuccess ? 'bg-emerald-50 text-emerald-600' : 'bg-blue-50 text-blue-600'}`}>
              {isError ? <span className="text-3xl font-black">!</span> : isSuccess ? <svg className="h-8 w-8" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" /></svg> : <span className="text-2xl font-black">i</span>}
            </div>
            <h3 className="text-xl font-black text-slate-900">{cihazTalepDialog.title}</h3>
            <p className="mx-auto mt-3 max-w-sm text-sm font-semibold leading-relaxed text-slate-500">{cihazTalepDialog.message}</p>
            <button onClick={() => setCihazTalepDialog(null)} className={`mt-7 w-full rounded-2xl py-3.5 text-xs font-black uppercase tracking-widest text-white ${isError ? 'bg-red-600 hover:bg-red-700' : isSuccess ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-blue-600 hover:bg-blue-700'}`}>TAMAM</button>
          </div>
        );
      })()}
    </div>
  </div>
)}

{/* AKTİF TALEPLER DETAY MODALI (YÖNETİCİYE ÖZEL - GÖNDERİLDİ İŞLEMLİ) */}
{aktifTaleplerModalOpen && (() => {
  const isBulkSendEnabled = isCnetOrMerkezStockSource && canManageActiveRequests;
  const visibleTalepRowIndexes = getAktifTalepRowIndexes();
  const selectedVisibleCount = visibleTalepRowIndexes.filter((idx) => selectedTalepRowIndexes.has(idx)).length;
  const allVisibleSelected = visibleTalepRowIndexes.length > 0 && selectedVisibleCount === visibleTalepRowIndexes.length;
  const talepGridCols = isBulkSendEnabled
    ? 'grid-cols-[32px_150px_110px_155px_190px_90px_110px_80px_100px_80px_190px]'
    : 'grid-cols-[150px_110px_155px_190px_90px_110px_80px_100px_80px_190px]';

  return (
  <div className="fixed inset-0 z-[140] flex items-center justify-center bg-slate-900/80 backdrop-blur-md p-4 print:hidden">
    <div className="bg-white rounded-[40px] shadow-2xl p-8 w-full max-w-7xl relative animate-in fade-in zoom-in duration-300 border border-slate-100 flex flex-col max-h-[85vh]">
      <div className="flex justify-between items-center mb-6 border-b border-slate-100 pb-5 shrink-0">
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 rounded-2xl bg-emerald-50 border border-emerald-100 text-emerald-600 flex items-center justify-center">
            <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" /></svg>
          </div>
          <div>
            <h3 className="text-2xl font-black italic text-slate-900 uppercase tracking-tighter">AKTİF TALEPLER LİSTESİ</h3>
            <p className="text-[10px] text-slate-500 font-bold tracking-widest mt-1 uppercase">Şubeler tarafından oluşturulan aktif cihaz talepleri</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={aktifTalepleriExcelIndir} className="bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200 px-4 py-3 rounded-xl text-[10px] font-black uppercase tracking-widest transition-colors">EXCEL İNDİR</button>
          <button onClick={() => { setAktifTaleplerModalOpen(false); setSelectedTalepRowIndexes(new Set()); }} className="text-slate-400 hover:text-red-500 hover:bg-red-50 bg-slate-50 border border-slate-200 p-3 rounded-2xl transition-all btn-click">
            <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
          </button>
        </div>
      </div>

      {isBulkSendEnabled && selectedVisibleCount > 0 && (
        <div className="mb-4 flex shrink-0 items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-5 py-3.5">
          <span className="text-xs font-black uppercase tracking-widest text-emerald-700">{selectedVisibleCount} talep seçildi</span>
          <button
            type="button"
            onClick={handleTopluGonder}
            className="rounded-xl bg-emerald-600 px-4 py-2.5 text-[10px] font-black uppercase tracking-widest text-white shadow-sm shadow-emerald-200 transition-all btn-click hover:bg-emerald-700"
          >
            SEÇİLENLERİ GÖNDER
          </button>
        </div>
      )}

      <div className="overflow-x-auto custom-scrollbar flex-1 pb-2">
        <div className="min-w-[1320px]">
          <div className={`grid ${talepGridCols} items-center rounded-2xl bg-emerald-600 px-5 py-3 text-[10px] font-black uppercase tracking-widest text-white shadow-md`}>
            {isBulkSendEnabled && (
              <div className="flex items-center justify-center">
                <input
                  type="checkbox"
                  checked={allVisibleSelected}
                  onChange={toggleSelectAllTalepRows}
                  aria-label="Hepsini seç"
                  className="h-4 w-4 cursor-pointer rounded border-white/40 accent-emerald-900"
                />
              </div>
            )}
            <div>TARİH / SAAT</div>
            <div>MAĞAZA</div>
            <div>IMEI</div>
            <div>MARKA / MODEL</div>
            <div>HAFIZA</div>
            <div>RENK</div>
            <div>PİL</div>
            <div>GRADE</div>
            <div className="text-center">ADET</div>
            <div className="text-right pr-2">İŞLEM</div>
          </div>

          <div className="flex flex-col mt-2">
            {effectiveCihazTalepData.map((row, originalIndex) => {
              if (originalIndex === 0) return null; // Header atla
              const magazaAdi = (row[9] || '').toString().trim();
              const talepDurumu = (row[11] || '').toString().trim().toUpperCase();
              const isRejected = talepDurumu === 'RED EDİLDİ' || talepDurumu === 'REDDEDİLDİ';
              const isSent = talepDurumu === 'GÖNDERİLDİ' || talepDurumu === 'GONDERILDI';
              if (!magazaAdi || isRejected || isSent) return null; // Sadece bekleyen aktif talepler

              const rowIndex = originalIndex + 1; // Sheets satır numarası
              const markaModel = row[0] || '-';
              const hafiza = row[1] || '-';
              const renk = row[2] || '-';
              const pil = row[3] || '-';
              const grade = row[4] || '-';
              const imei = row[15] || '-';
              const tarihSaat = row[10] || new Date().toLocaleString('tr-TR', { timeZone: "Europe/Istanbul" });
              const talepAdedi = Math.max(1, Number(row[14]) || 1);
              const isProcessing = gonderildiLoadingIndex === rowIndex || redLoadingIndex === rowIndex;

              return (
                <div key={originalIndex} className={`grid ${talepGridCols} items-center border-b border-slate-100 px-5 py-3.5 text-xs font-bold text-slate-700 hover:bg-slate-50`}>
                  {isBulkSendEnabled && (
                    <div className="flex items-center justify-center">
                      <input
                        type="checkbox"
                        checked={selectedTalepRowIndexes.has(rowIndex)}
                        onChange={() => toggleTalepRowSelection(rowIndex)}
                        aria-label={`${magazaAdi} talebini seç`}
                        className="h-4 w-4 cursor-pointer rounded border-slate-300 accent-emerald-600"
                      />
                    </div>
                  )}
                  <div className="pr-3 text-[11px] font-medium text-slate-500">{tarihSaat}</div>
                  <div className="pr-3 font-black text-slate-900">{magazaAdi}</div>
                  <div className="pr-3">
                    <span className="inline-flex rounded-lg border border-blue-100 bg-blue-50 px-2 py-1 font-mono text-[10px] font-black tracking-tight text-blue-700">
                      {imei}
                    </span>
                  </div>
                  <div className="pr-3 font-black text-slate-800">{markaModel}</div>
                  <div>{hafiza}</div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] text-slate-600">{renk}</span>
                  </div>
                  <div>
                    <span className="inline-flex rounded-lg border border-emerald-100 bg-emerald-50 px-2 py-1 text-[10px] font-black text-emerald-700">
                      {pil}
                    </span>
                  </div>
                  <div>
                    <span className="inline-flex rounded-lg border border-violet-100 bg-violet-50 px-2 py-1 text-[11px] font-black uppercase text-violet-700">
                      {grade}
                    </span>
                  </div>
                  <div className="text-center">
                    <span className="inline-flex rounded-lg border border-emerald-200 bg-white/80 px-2.5 py-1 font-black text-emerald-700">{talepAdedi} ADET</span>
                  </div>
                  <div className="flex items-center justify-end gap-2 pr-2">
                    <button
                      disabled={isProcessing}
                      onClick={() => handleGonderildi(rowIndex, `${markaModel} (${hafiza})`, magazaAdi)}
                      className="bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-2 rounded-xl text-[11px] font-black tracking-widest uppercase transition-all btn-click shadow-sm disabled:opacity-50 whitespace-nowrap"
                    >
                      {gonderildiLoadingIndex === rowIndex ? 'GÖNDERİLİYOR...' : 'GÖNDERİLDİ'}
                    </button>
                    <button
                      disabled={isProcessing}
                      onClick={() => handleTalepReddet(rowIndex, `${markaModel} (${hafiza})`, magazaAdi)}
                      className="bg-red-600 hover:bg-red-700 text-white px-3 py-2 rounded-xl text-[11px] font-black tracking-widest uppercase transition-all btn-click shadow-sm disabled:opacity-50 whitespace-nowrap"
                    >
                      {redLoadingIndex === rowIndex ? 'REDDEDİLİYOR...' : 'RED'}
                    </button>
                  </div>
                </div>
              );
            })}

            {effectiveCihazTalepData.slice(1).filter(r => { const b=(r[9] || '').toString().trim(); const d=(r[11] || '').toString().trim().toUpperCase(); return b !== '' && d !== 'RED EDİLDİ' && d !== 'REDDEDİLDİ' && d !== 'GÖNDERİLDİ' && d !== 'GONDERILDI'; }).length === 0 && (
              <div className="text-center py-16 text-slate-400 font-bold uppercase tracking-widest text-xs">
                Aktif talep bulunmuyor.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  </div>
  );
})()}

{/* TRANSFER BEKLEYEN MODALI - WINGSM SONRADAN TAMAMLAYACAK */}
{transferBekleyenModalOpen && (
  <div className="fixed inset-0 z-[145] flex items-center justify-center bg-slate-900/80 backdrop-blur-md p-4 print:hidden">
    <div className="relative flex max-h-[86vh] w-full max-w-6xl flex-col overflow-hidden rounded-[36px] border border-violet-100 bg-white shadow-2xl">
      <div className="flex shrink-0 items-center justify-between gap-4 border-b border-violet-100 bg-gradient-to-r from-violet-600 to-indigo-600 px-6 py-5 text-white sm:px-8">
        <div className="flex items-center gap-4">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/15 ring-1 ring-white/20">
            <svg className="h-6 w-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M7 17L17 7M7 7h10v10" />
            </svg>
          </div>
          <div>
            <h3 className="text-xl font-black sm:text-2xl">TRANSFER BEKLEYENLER</h3>
            <p className="mt-1 text-xs font-bold text-violet-100">
              Gönderildi verilen ve WingSM mağaza transferi henüz doğrulanmayan cihazlar
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setTransferBekleyenModalOpen(false)}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/10 text-xl font-black text-white transition hover:bg-white/20"
        >
          ×
        </button>
      </div>

      <div className="overflow-y-auto p-5 custom-scrollbar sm:p-7">
        <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-2xl border border-violet-100 bg-violet-50 p-4">
            <div className="text-[11px] font-black uppercase tracking-widest text-violet-500">Bekleyen Transfer</div>
            <div className="mt-1 text-2xl font-black text-violet-800">{transferBekleyenTalepler.length}</div>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 sm:col-span-2">
            <div className="text-[11px] font-black uppercase tracking-widest text-slate-400">Kural</div>
            <div className="mt-1 text-xs font-bold leading-5 text-slate-600">
              Bu aşamada cihazın mağazası değişmez. WingSM aynı IMEI'nin hedef mağazaya transferini doğruladığında transfer tamamlanacak.
            </div>
          </div>
        </div>

        {transferBekleyenTalepler.length === 0 ? (
          <div className="rounded-[28px] border border-dashed border-slate-200 bg-slate-50 px-6 py-16 text-center">
            <div className="text-sm font-black uppercase tracking-widest text-slate-400">Transfer bekleyen cihaz yok</div>
            <div className="mt-2 text-xs font-semibold text-slate-400">Gönderildi verilen cihazlar burada otomatik görünür.</div>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-[28px] border border-slate-200">
            <table className="w-full min-w-[980px] text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-black uppercase tracking-widest text-slate-500">
                  <th className="px-5 py-4">IMEI</th>
                  <th className="px-5 py-4">Cihaz</th>
                  <th className="px-5 py-4">Hafıza</th>
                  <th className="px-5 py-4">Transfer</th>
                  <th className="px-5 py-4">Gönderildi</th>
                  <th className="px-5 py-4 text-right">Durum</th>
                </tr>
              </thead>
              <tbody>
                {transferBekleyenTalepler.map((request: any) => {
                  const markaModel =
                    combineBrandModelSafely(
                      request?.brand,
                      request?.model
                    ) || '-';
                  const source = String(request?.owner_branch_code || request?.current_branch_code || '-');
                  const target = String(request?.requester_branch_code || '-');

                  return (
                    <tr key={String(request?.request_id || request?.device_id || request?.imei)} className="border-b border-slate-100 last:border-0 hover:bg-violet-50/30">
                      <td className="px-5 py-4 font-mono text-[11px] font-black text-slate-800">{request?.imei || '-'}</td>
                      <td className="px-5 py-4">
                        <div className="font-black text-slate-900">{markaModel}</div>
                        <div className="mt-1 text-[11px] font-bold uppercase tracking-wide text-slate-400">İstek #{request?.request_id || '-'}</div>
                      </td>
                      <td className="px-5 py-4 font-bold text-slate-600">{request?.memory || '-'}</td>
                      <td className="px-5 py-4">
                        <div className="flex items-center gap-2 font-black text-slate-800">
                          <span className="rounded-lg bg-slate-100 px-2.5 py-1">{source}</span>
                          <span className="text-violet-500">→</span>
                          <span className="rounded-lg bg-violet-100 px-2.5 py-1 text-violet-700">{target}</span>
                        </div>
                      </td>
                      <td className="px-5 py-4 font-bold text-slate-500">{formatTransferDate(request?.sent_at || request?.decision_at)}</td>
                      <td className="px-5 py-4 text-right">
                        <span className="inline-flex rounded-full border border-violet-200 bg-violet-50 px-3 py-1.5 text-[11px] font-black uppercase tracking-wider text-violet-700">
                          WINGSM TRANSFERİ BEKLENİYOR
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  </div>
)}


{/* HAREKET GEÇMİŞİ MODALI - STOCK_EVENTS */}
{hareketGecmisiModalOpen && (
  <div className="fixed inset-0 z-[150] flex items-center justify-center bg-slate-900/80 p-4 backdrop-blur-md print:hidden">
    <div className="relative flex max-h-[90vh] w-full max-w-7xl flex-col overflow-hidden rounded-[36px] border border-slate-200 bg-white shadow-2xl">
      <div className="flex shrink-0 items-center justify-between gap-4 border-b border-slate-200 bg-gradient-to-r from-slate-900 to-blue-900 px-6 py-5 text-white sm:px-8">
        <div className="flex items-center gap-4">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/10 ring-1 ring-white/15">
            <svg className="h-6 w-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.2} d="M12 8v4l3 2m6-2a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
          </div>
          <div>
            <h3 className="text-xl font-black sm:text-2xl">HAREKET GEÇMİŞİ</h3>
            <p className="mt-1 text-xs font-bold text-blue-100">
              {stockSourceBranch} · IMEI bazlı stok ve talep hareketleri
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setHareketGecmisiModalOpen(false)}
          className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/10 text-xl font-black text-white transition hover:bg-white/20"
        >×</button>
      </div>

      <div className="shrink-0 border-b border-slate-100 bg-slate-50/80 p-4 sm:p-5">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-end">
          <div className="flex gap-2">
            {[
              ['TODAY', 'Bugün'],
              ['YESTERDAY', 'Dün'],
              ['CUSTOM', 'Özel Tarih'],
            ].map(([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => {
                  const next = value as 'TODAY' | 'YESTERDAY' | 'CUSTOM';
                  setHareketGecmisiPeriod(next);
                  if (next !== 'CUSTOM') void loadHareketGecmisi(next);
                }}
                className={`h-11 rounded-2xl px-4 text-[10px] font-black uppercase tracking-wider transition ${
                  hareketGecmisiPeriod === value
                    ? 'bg-blue-600 text-white shadow-lg shadow-blue-600/20'
                    : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                }`}
              >{label}</button>
            ))}
          </div>

          {hareketGecmisiPeriod === 'CUSTOM' && (
            <div className="flex flex-wrap gap-2">
              <input type="date" value={hareketGecmisiDateFrom} onChange={(e) => setHareketGecmisiDateFrom(e.target.value)} className="h-11 rounded-2xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 outline-none focus:border-blue-400" />
              <input type="date" value={hareketGecmisiDateTo} onChange={(e) => setHareketGecmisiDateTo(e.target.value)} className="h-11 rounded-2xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 outline-none focus:border-blue-400" />
            </div>
          )}

          <input
            value={hareketGecmisiImei}
            onChange={(e) => {
              const next = e.target.value.replace(/\D/g, '').slice(0, 15);

              setHareketGecmisiImei(next);
              if (next.length === 15) void loadHareketGecmisi(hareketGecmisiPeriod, next);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void loadHareketGecmisi();
            }}
            placeholder="IMEI ara..."
            className="h-11 min-w-[210px] rounded-2xl border border-slate-200 bg-white px-4 font-mono text-xs font-bold text-slate-700 outline-none focus:border-blue-400"
          />

          <select
            value={hareketGecmisiEventType}
            onChange={(e) => setHareketGecmisiEventType(e.target.value)}
            className="h-11 rounded-2xl border border-slate-200 bg-white px-4 text-[10px] font-black uppercase text-slate-700 outline-none focus:border-blue-400"
          >
            <option value="ALL">Tüm İşlemler</option>
            <option value="DEVICE_ADDED">Cihaz Eklendi</option>
            <option value="DEVICE_BULK_ADDED">Toplu Eklendi</option>
            <option value="REQUEST_CREATED">Talep Oluşturuldu</option>
            <option value="REQUEST_REJECTED">Talep Reddedildi</option>
            <option value="DEVICE_SENT">Gönderildi</option>
            <option value="DEVICE_DETAILS_UPDATED">Detay Güncellendi</option>
            <option value="WING_TRANSFER_COMPLETED">Transfer Tamamlandı</option>
            <option value="DEVICE_SOLD">Satıldı</option>
          </select>

          <button
            type="button"
            onClick={() => void loadHareketGecmisi()}
            disabled={hareketGecmisiLoading}
            className="h-11 rounded-2xl bg-slate-900 px-5 text-[10px] font-black uppercase tracking-wider text-white transition hover:bg-slate-800 disabled:opacity-50"
          >
            {hareketGecmisiLoading ? 'Yükleniyor...' : 'Filtrele'}
          </button>
        </div>
      </div>

      <div className="overflow-y-auto p-5 custom-scrollbar sm:p-7">
        {imeiKartiHata && <div className="mb-4 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm font-bold text-rose-700">{imeiKartiHata}</div>}

        {imeiKarti && (
          <div className="mb-6 rounded-[28px] border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="text-[11px] font-black uppercase tracking-[0.18em] text-slate-400">IMEI KARTI · YALNIZ YÖNETİCİ</div>
                <div className="mt-1 font-mono text-lg font-black text-slate-900">{imeiKarti.imei}</div>
                <div className="mt-1 text-sm font-black text-slate-700">
                  {imeiKarti.cihaz ? [imeiKarti.cihaz.marka, imeiKarti.cihaz.model, imeiKarti.cihaz.hafiza, imeiKarti.cihaz.renk].filter(Boolean).join(' ') || '-' : 'Cihaz kaydı bulunamadı'}
                </div>
              </div>
              {imeiKarti.cihaz && (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full border border-violet-200 bg-violet-50 px-3 py-1.5 text-[11px] font-black uppercase tracking-wider text-violet-700">GRADE: {imeiKarti.cihaz.grade || '-'}</span>
                  <span className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px] font-black uppercase tracking-wider text-slate-600">{imeiKarti.cihaz.durum || '-'} · {imeiKarti.cihaz.depo || '-'}</span>
                </div>
              )}
            </div>

            {imeiKarti.satisDurumu === 'SATILDI' && imeiKarti.satis && (
              <div className="mt-4 rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4">
                <div className="text-[11px] font-black uppercase tracking-[0.18em] text-emerald-700">SATIŞ BİLGİSİ</div>
                <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  {[
                    ['Müşteri', imeiKarti.satis.musteri],
                    ['Telefon', imeiKarti.satis.telefon],
                    ['Satış tutarı', imeiKarti.satis.tutar !== null && imeiKarti.satis.tutar !== undefined ? `${Number(imeiKarti.satis.tutar).toLocaleString('tr-TR')} ₺` : null],
                    ['Tarih / saat', [imeiKarti.satis.tarih, imeiKarti.satis.saat].filter(Boolean).join(' ')],
                    ['Satan mağaza', imeiKarti.satis.magaza],
                    ['Satan personel', imeiKarti.satis.personel],
                    ['Fatura no', imeiKarti.satis.faturaNo],
                    ['Ürün (WingSM)', imeiKarti.satis.urun],
                  ].map(([label, value]) => (
                    <div key={String(label)}>
                      <div className="text-[10px] font-black uppercase tracking-wider text-slate-400">{label}</div>
                      <div className="mt-0.5 text-sm font-black text-slate-900">{value || '-'}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {imeiKarti.satisDurumu === 'IADE' && (
              <div className="mt-4 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm font-bold text-amber-800">
                Bu cihazın satışı sonradan iade edilmiş (WingSM iade satırı). Son satış: {imeiKarti.satis ? [imeiKarti.satis.musteri, imeiKarti.satis.tutar ? `${Number(imeiKarti.satis.tutar).toLocaleString('tr-TR')} ₺` : null, imeiKarti.satis.tarih].filter(Boolean).join(' · ') : '-'}
              </div>
            )}

            {imeiKarti.satisDurumu === 'YOK' && imeiKarti.cihaz?.durum === 'SOLD' && (
              <div className="mt-4 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-sm font-bold text-slate-600">Cihaz satıldı görünüyor ama satış detayı kayıtlı değil (satış kaydı tutulmadan önceki ya da başka yoldan kapanmış bir cihaz olabilir).</div>
            )}

            {!imeiKarti.bulundu && <div className="mt-4 text-sm font-bold text-slate-500">Bu IMEI için kayıt bulunamadı.</div>}

            {Array.isArray(imeiKarti.olaylar) && imeiKarti.olaylar.length > 0 && (
              <div className="mt-4">
                <div className="mb-2 text-[11px] font-black uppercase tracking-[0.18em] text-slate-400">TÜM HAREKETLER ({imeiKarti.olaylar.length}) · tarih/mağaza sınırı yok</div>
                <div className="max-h-[260px] overflow-y-auto rounded-2xl border border-slate-200">
                  <table className="w-full text-left text-xs">
                    <tbody>
                      {imeiKarti.olaylar.map((olay: any) => (
                        <tr key={String(olay.id)} className="border-b border-slate-100 last:border-0">
                          <td className="whitespace-nowrap px-4 py-2.5 font-bold text-slate-500">{formatTransferDate(olay.created_at)}</td>
                          <td className="px-4 py-2.5">
                            <span className={`inline-flex rounded-full border px-2.5 py-1 text-[10px] font-black uppercase tracking-wider ${getHistoryEventStyle(olay.event_type)}`}>{getHistoryEventLabel(olay.event_type)}</span>
                          </td>
                          <td className="px-4 py-2.5 font-black text-slate-700">{olay.from_branch_code || olay.to_branch_code ? `${olay.from_branch_code || '-'} → ${olay.to_branch_code || '-'}` : '-'}</td>
                          <td className="px-4 py-2.5 font-bold text-slate-500">{olay.old_status || '-'} → {olay.new_status || '-'}</td>
                          <td className="px-4 py-2.5 text-right font-black text-slate-700">{olay.performed_by || 'SİSTEM'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}

        {hareketGecmisiImei.length === 15 && <div className="mb-3 rounded-xl bg-blue-50 px-4 py-2 text-[11px] font-bold text-blue-800">Tam IMEI girildi: tarih seçimi yok sayıldı, bu cihazın tüm geçmişi aranıyor.</div>}

        <div className="mb-4 flex items-center justify-between gap-3">
          <div>
            <div className="text-[11px] font-black uppercase tracking-[0.18em] text-slate-400">KAYIT SAYISI</div>
            <div className="mt-1 text-2xl font-black text-slate-900">{hareketGecmisiRows.length}</div>
          </div>
          <div className="max-w-xl text-right text-[10px] font-semibold leading-5 text-slate-400">
            WingSM bağlandığında transfer tamamlandı ve satış hareketleri de aynı geçmişe otomatik eklenecek.
          </div>
        </div>

        {hareketGecmisiError ? (
          <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm font-bold text-rose-700">{hareketGecmisiError}</div>
        ) : hareketGecmisiLoading ? (
          <div className="rounded-[28px] border border-dashed border-slate-200 bg-slate-50 px-6 py-16 text-center text-sm font-black uppercase tracking-widest text-slate-400">Hareketler yükleniyor...</div>
        ) : hareketGecmisiRows.length === 0 ? (
          <div className="rounded-[28px] border border-dashed border-slate-200 bg-slate-50 px-6 py-16 text-center">
            <div className="text-sm font-black uppercase tracking-widest text-slate-400">Bu filtrede hareket bulunamadı</div>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-[28px] border border-slate-200">
            <table className="w-full min-w-[1150px] text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-black uppercase tracking-widest text-slate-500">
                  <th className="px-5 py-4">Tarih</th>
                  <th className="px-5 py-4">IMEI</th>
                  <th className="px-5 py-4">Cihaz</th>
                  <th className="px-5 py-4">İşlem</th>
                  <th className="px-5 py-4">Mağaza Hareketi</th>
                  <th className="px-5 py-4">Durum</th>
                  <th className="px-5 py-4 text-right">İşlemi Yapan</th>
                </tr>
              </thead>
              <tbody>
                {hareketGecmisiRows.map((event: any) => {
                  const deviceName = [event?.brand, event?.model]
                    .map((v: any) => String(v || '').trim())
                    .filter(Boolean)
                    .join(' ') || '-';
                  const from = String(event?.from_branch_code || '').trim();
                  const to = String(event?.to_branch_code || '').trim();
                  const metadata = event?.metadata && typeof event.metadata === 'object' ? event.metadata : {};
                  const reason = String(metadata?.reason || '').trim();

                  return (
                    <tr key={String(event?.id)} className="border-b border-slate-100 last:border-0 hover:bg-blue-50/20">
                      <td className="whitespace-nowrap px-5 py-4 font-bold text-slate-500">{formatTransferDate(event?.created_at)}</td>
                      <td className="px-5 py-4 font-mono text-[11px] font-black text-slate-800">{event?.imei || '-'}</td>
                      <td className="px-5 py-4">
                        <div className="font-black text-slate-900">{deviceName}</div>
                        <div className="mt-1 text-[11px] font-bold uppercase tracking-wide text-slate-400">{event?.memory || '-'}</div>
                      </td>
                      <td className="px-5 py-4">
                        <span className={`inline-flex rounded-full border px-3 py-1.5 text-[11px] font-black uppercase tracking-wider ${getHistoryEventStyle(event?.event_type)}`}>
                          {getHistoryEventLabel(event?.event_type)}
                        </span>
                        {reason && <div className="mt-1 max-w-[220px] text-[11px] font-semibold text-rose-500">{reason}</div>}
                      </td>
                      <td className="px-5 py-4">
                        {from || to ? (
                          <div className="flex items-center gap-2 font-black text-slate-700">
                            <span className="rounded-lg bg-slate-100 px-2 py-1">{from || '-'}</span>
                            <span className="text-blue-500">→</span>
                            <span className="rounded-lg bg-blue-50 px-2 py-1 text-blue-700">{to || '-'}</span>
                          </div>
                        ) : '-'}
                      </td>
                      <td className="px-5 py-4 font-bold text-slate-500">
                        {event?.old_status || '-'} → {event?.new_status || '-'}
                      </td>
                      <td className="px-5 py-4 text-right font-black text-slate-700">{event?.performed_by || 'SİSTEM'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  </div>
)}

    </>
  );
}
