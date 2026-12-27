// ==UserScript==
// @name         PGC Gagal Bayar Auto-Runner (KCU Batam 29400)
// @namespace    https://posnew.com/tools
// @version      2.0.0
// @description  Otomasi multi-tab anti-duplikat Transaksi Gagal Bayar BSU 2026 di POS Giro Cash dengan pemilihan otomatis PDF Berita Acara & alasan per perusahaan (Pelayaran L / Umum A).
// @match        https://pgcreport.posindonesia.co.id:8011/change_status*
// @match        https://pgc.posindonesia.co.id:8011/change_status*
// @downloadURL  https://posnew.com/PGC-Gagal-Bayar-Auto.user.js
// @updateURL    https://posnew.com/PGC-Gagal-Bayar-Auto.user.js
// @run-at       document-idle
// @grant        none
// @noframes
// ==/UserScript==
/* eslint-disable no-var */
/**
 * Pure core logic for PGC Gagal Bayar Auto-Runner v2.0.0 (KCU Batam 29400).
 * Supports both:
 *  - Mode Per-Perusahaan (Folder BA: manifest_gagal_bayar.csv + 1 PDF per company + per-company remark L/A)
 *  - Mode Global (1 CSV Cekpos Aktif + 1 PDF Global)
 * Shared by Chrome Extension (MV3), Userscript, and Node unit tests.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.PgcGagalBayarCore = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const REMARK_OPTIONS = [
    { value: 'A', label: 'BSU-PM Tidak Ditemukan' },
    { value: 'L', label: 'BSU-Pekerja Sedang Berlayar' },
    { value: '5', label: 'BSU-PM Terima Double dengan Himbara' },
    { value: '8', label: 'BSU-NIK Beda dengan Danom' },
    { value: '9', label: 'BSU-Sudah Resign/Pindah Bagian' },
    { value: 'B', label: 'BSU-Warga Negara Asing' },
    { value: 'C', label: 'BSU-Sudah dapat Bantuan PKH/BPNT/BLT DD' },
    { value: 'D', label: 'BSU-Penerima Menolak' },
    { value: 'E', label: 'BSU-PM Sedang Diluar Negeri' },
    { value: 'G', label: 'BSU-PM Tidak Merespon WA Call/Call By Number' },
    { value: 'I', label: 'BSU-PM PNS, TNI, POLRI, DPR, Tenaga Honorer PEMDA' },
    { value: 'J', label: 'BSU-Di Luar Jangkauan' },
    { value: 'O', label: 'BSU-Meninggal Dunia' },
    { value: 'P', label: 'BSU-Nomor Handphone Tidak Valid' }
  ];

  const REMARK_MAP = Object.fromEntries(REMARK_OPTIONS.map((o) => [o.value, o.label]));
  const VOUCHER_REGEX = /\bBGU\d{15,20}\b/gi;

  function sanitizeFilename(name) {
    const base = String(name || 'BA_Gagal_Bayar_BSU_2026.pdf')
      .replace(/^.*[\\/]/, '')
      .replace(/[^\w.-]+/g, '_')
      .replace(/_+/g, '_')
      .replace(/^_+|_+$/g, '');
    return base.toLowerCase().endsWith('.pdf') ? base : `${base || 'BA_Gagal_Bayar'}.pdf`;
  }

  function cleanCell(raw) {
    return String(raw ?? '')
      .replace(/^"|"$/g, '')
      .replace(/""/g, '"')
      .trim();
  }

  /**
   * Parses per-company manifest_gagal_bayar.csv (pipe-delimited):
   * nomor_voucher|perusahaan|wilayah|batch|remark|alasan|pdf_file
   */
  function parseManifestCsv(rawText) {
    const text = String(rawText || '').replace(/^\uFEFF/, '');
    const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
    if (lines.length < 2) {
      return {
        ok: false,
        error: 'EMPTY_MANIFEST',
        message: 'File manifest_gagal_bayar.csv kosong atau tidak memiliki baris data.',
        items: []
      };
    }

    const headerLine = lines[0];
    const delim = headerLine.includes('|') ? '|' : ',';
    const headers = headerLine.split(delim).map((c) => cleanCell(c).toLowerCase());

    const idxVoucher = headers.findIndex((h) => h === 'nomor_voucher' || h === 'no_voucher' || h.includes('cekpos'));
    const idxCompany = headers.findIndex((h) => h === 'perusahaan' || h === 'nmperusahaan');
    const idxWilayah = headers.findIndex((h) => h === 'wilayah' || h === 'nmkab');
    const idxBatch = headers.findIndex((h) => h === 'batch' || h === 'kode_batch');
    const idxRemark = headers.findIndex((h) => h === 'remark' || h === 'kode_alasan');
    const idxAlasan = headers.findIndex((h) => h === 'alasan' || h === 'alasan_gagal_bayar');
    const idxPdf = headers.findIndex((h) => h === 'pdf_file' || h === 'nama_file_pdf' || h === 'pdf');

    if (idxVoucher < 0 || idxPdf < 0 || idxRemark < 0) {
      return {
        ok: false,
        error: 'INVALID_MANIFEST',
        message: 'Format manifest_gagal_bayar.csv tidak valid (kolom nomor_voucher, remark, dan pdf_file wajib ada).',
        items: []
      };
    }

    const seen = new Set();
    const items = [];
    const companies = new Set();
    const pdfs = new Set();
    const remarkCounts = {};
    let skippedBadRows = 0;

    for (let i = 1; i < lines.length; i++) {
      const cols = lines[i].split(delim).map(cleanCell);
      const voucher = (cols[idxVoucher] || '').toUpperCase();
      if (!/^BGU\d{15,20}$/.test(voucher)) {
        skippedBadRows++;
        continue;
      }
      if (seen.has(voucher)) continue;
      seen.add(voucher);

      const rawRemark = (cols[idxRemark] || 'A').toUpperCase();
      const remark = Object.prototype.hasOwnProperty.call(REMARK_MAP, rawRemark) ? rawRemark : 'A';
      const company = idxCompany >= 0 ? cols[idxCompany] || '' : '';
      const wilayah = idxWilayah >= 0 ? cols[idxWilayah] || '' : '';
      const batch = idxBatch >= 0 ? cols[idxBatch] || '' : '';
      const alasan = (idxAlasan >= 0 && cols[idxAlasan]) ? cols[idxAlasan] : REMARK_MAP[remark];
      const pdfFile = String(cols[idxPdf] || '').replace(/^.*[\\/]/, '').trim();
      if (!pdfFile) {
        skippedBadRows++;
        continue;
      }

      if (company) companies.add(company);
      pdfs.add(pdfFile);
      remarkCounts[remark] = (remarkCounts[remark] || 0) + 1;

      items.push({ voucher, company, wilayah, batch, remark, alasan, pdfFile });
    }

    if (!items.length) {
      return {
        ok: false,
        error: 'NO_VALID_ROWS',
        message: 'Tidak ada baris cekpos valid di dalam manifest_gagal_bayar.csv.',
        items: []
      };
    }

    const maritimeCount = remarkCounts.L || 0;
    return {
      ok: true,
      format: 'per_company_manifest',
      items,
      stats: {
        total: items.length,
        uniqueCompanies: companies.size,
        uniquePdfs: pdfs.size,
        maritimeCount,
        otherCount: items.length - maritimeCount,
        remarkCounts,
        skippedBadRows
      }
    };
  }

  /**
   * Validates that EVERY pdf_file referenced by manifestItems exists in the selected folder.
   * Returns exact missing PDF list so the tool NEVER uploads a wrong company's PDF.
   */
  function validateFolderPackage(manifestItems, availablePdfNames) {
    const availLower = new Map();
    for (const rawName of availablePdfNames || []) {
      const base = String(rawName || '').replace(/^.*[\\/]/, '').trim();
      if (base.toLowerCase().endsWith('.pdf')) {
        availLower.set(base.toLowerCase(), base);
      }
    }

    const requiredSet = new Set();
    for (const it of manifestItems || []) {
      if (it && it.pdfFile) requiredSet.add(it.pdfFile);
    }

    const missingPdfs = [];
    const resolvedPdfMap = {};
    for (const reqName of requiredSet) {
      const found = availLower.get(reqName.toLowerCase());
      if (found) {
        resolvedPdfMap[reqName] = found;
      } else {
        missingPdfs.push(reqName);
      }
    }

    return {
      ok: missingPdfs.length === 0 && requiredSet.size > 0,
      requiredCount: requiredSet.size,
      matchedCount: requiredSet.size - missingPdfs.length,
      missingPdfs,
      resolvedPdfMap
    };
  }

  /**
   * Parses PGC reconcile pipe-delimited CSV, comma CSV, or plain voucher text (Single-PDF fallback mode).
   * Rejects Status C (paid), Status G (already failed), and manifest_gagal_bayar.csv (redirecting to Folder Mode).
   */
  function parseVoucherInput(rawText) {
    const text = String(rawText || '').replace(/^\uFEFF/, '');
    const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
    if (!lines.length) {
      return { ok: false, error: 'EMPTY_FILE', message: 'File atau teks kosong.', vouchers: [] };
    }

    const header = lines[0];
    // Detect manifest_gagal_bayar.csv mistakenly dropped into Single-CSV mode
    if (/nomor_voucher/i.test(header) && /pdf_file/i.test(header)) {
      return {
        ok: false,
        error: 'MANIFEST_USE_FOLDER_MODE',
        message: 'Ini file manifest_gagal_bayar.csv (Mode Per Perusahaan). Gunakan tombol "📁 Pilih Folder BA Per Perusahaan" di atas agar semua PDF per perusahaan ikut dimuat otomatis!',
        vouchers: []
      };
    }

    // Detect PGC pipe-delimited reconcile CSV: No|"Nomor Cekpos"|...|Status|...
    const isPgcPipe = header.includes('|') && /nomor\s*cekpos/i.test(header);
    if (isPgcPipe) {
      const headerCols = header.split('|').map((c) => cleanCell(c).toLowerCase());
      const idxVoucher = headerCols.findIndex((c) => c.includes('nomor cekpos') || c.includes('voucher'));
      const idxStatus = headerCols.findIndex((c) => c === 'status');

      if (idxVoucher >= 0) {
        const seen = new Set();
        const activeVouchers = [];
        const statusCounts = {};
        for (let i = 1; i < lines.length; i++) {
          const cols = lines[i].split('|').map(cleanCell);
          const rawV = (cols[idxVoucher] || '').toUpperCase();
          if (!/^BGU\d{15,20}$/.test(rawV)) continue;
          const st = idxStatus >= 0 ? (cols[idxStatus] || '').toUpperCase() : 'A';
          statusCounts[st || 'EMPTY'] = (statusCounts[st || 'EMPTY'] || 0) + 1;
          if (idxStatus >= 0 && st && st !== 'A') continue;
          if (!seen.has(rawV)) {
            seen.add(rawV);
            activeVouchers.push(rawV);
          }
        }
        if (activeVouchers.length === 0 && (statusCounts.C || 0) > 0) {
          return {
            ok: false,
            error: 'PAID_CSV_REJECTED',
            message: `File ini berisi ${statusCounts.C.toLocaleString('id-ID')} data TERBAYAR (Status C), bukan Cekpos Aktif (Status A). Pilih file data_reconsile cekpos aktif!`,
            vouchers: [],
            statusCounts
          };
        }
        if (activeVouchers.length === 0 && (statusCounts.G || 0) > 0) {
          return {
            ok: false,
            error: 'FAILED_CSV_REJECTED',
            message: 'File ini berisi data yang SUDAH GAGAL BAYAR (Status G). Pilih file cekpos aktif (Status A)!',
            vouchers: [],
            statusCounts
          };
        }
        return {
          ok: activeVouchers.length > 0,
          format: 'pgc_pipe_csv',
          vouchers: activeVouchers,
          statusCounts,
          skippedNonActive: Object.entries(statusCounts)
            .filter(([k]) => k !== 'A' && k !== 'EMPTY')
            .reduce((acc, [, n]) => acc + n, 0)
        };
      }
    }

    // Generic fallback: extract unique BGU vouchers from any CSV / plain text
    const matches = text.match(VOUCHER_REGEX) || [];
    const seen = new Set();
    const vouchers = [];
    for (const m of matches) {
      const up = m.toUpperCase();
      if (!seen.has(up)) {
        seen.add(up);
        vouchers.push(up);
      }
    }
    if (!vouchers.length) {
      return {
        ok: false,
        error: 'NO_VOUCHERS',
        message: 'Tidak ditemukan nomor cekpos (awalan BGU...) pada file/teks tersebut.',
        vouchers: []
      };
    }
    return { ok: true, format: 'generic_text', vouchers, statusCounts: {}, skippedNonActive: 0 };
  }

  function extractCsrfFromHtml(html) {
    const str = String(html || '');
    const modalIdx = str.indexOf('modal-create-change_status');
    const slice = modalIdx >= 0 ? str.slice(modalIdx, modalIdx + 4000) : str;
    const m =
      slice.match(/name=["']_token["'][^>]*value=["']([^"']+)["']/i) ||
      slice.match(/value=["']([^"']+)["'][^>]*name=["']_token["']/i) ||
      str.match(/name=["']_token["'][^>]*value=["']([^"']+)["']/i) ||
      str.match(/name=["']csrf-token["'][^>]*content=["']([^"']+)["']/i);
    return m ? m[1] : '';
  }

  function looksLikeLoginPage(url, html) {
    if (url && /\/login(\b|\?|#|$)/i.test(String(url))) return true;
    const s = String(html || '');
    return /<form[^>]+action=["'][^"']*\/login["']/i.test(s) && /type=["']password["']/i.test(s);
  }

  function classifyPrecheckVoucher(rawText, httpStatus, finalUrl) {
    if (httpStatus === 401 || httpStatus === 403 || looksLikeLoginPage(finalUrl, rawText)) {
      return { outcome: 'SESSION_EXPIRED', message: 'Sesi login PGC habis. Silakan login ulang.' };
    }
    if (httpStatus === 429 || httpStatus >= 500) {
      return { outcome: 'RETRY', message: `Lookup HTTP ${httpStatus}` };
    }
    const trimmed = String(rawText || '').trim();
    if (!trimmed || trimmed === 'null' || trimmed === '{}' || trimmed === '[]') {
      return { outcome: 'NOT_FOUND', message: 'Cekpos tidak ditemukan di PGC.' };
    }
    let data;
    try {
      data = JSON.parse(trimmed);
    } catch {
      return { outcome: 'RETRY', message: 'Respons lookup bukan JSON valid (mungkin gangguan jaringan).' };
    }
    if (!data || typeof data !== 'object' || !data.nomor_voucher) {
      return { outcome: 'NOT_FOUND', message: 'Data cekpos kosong dari PGC.' };
    }
    const st = String(data.status_voucher || '').trim().toUpperCase();
    if (st === 'C') {
      return {
        outcome: 'SKIP_PAID',
        serverStatus: st,
        data,
        message: `Dilewati otomatis: Cekpos SUDAH TERBAYAR (Status C${data.tanggal_bayar ? ' · ' + data.tanggal_bayar : ''}).`
      };
    }
    if (st === 'G') {
      return {
        outcome: 'ALREADY_GAGAL',
        serverStatus: st,
        data,
        message: 'Sudah berstatus Gagal Bayar (Status G) di PGC.'
      };
    }
    if (st !== 'A') {
      return {
        outcome: 'UNEXPECTED_STATUS',
        serverStatus: st,
        data,
        message: `Status cekpos tidak terduga: "${st || '(kosong)'}" (bukan A).`
      };
    }
    return { outcome: 'READY', serverStatus: 'A', data };
  }

  function buildStorePayloadFields({ token, voucher, voucherData, remark = 'A', keteranganTambahan = '' }) {
    const d = voucherData || {};
    return {
      _token: String(token || ''),
      nomor_voucher: String(d.nomor_voucher || voucher || '').trim().toUpperCase(),
      nama_penerima: String(d.nama_penerima ?? ''),
      kd_desa: String(d.kd_desa ?? ''),
      alamat_domisili: String(d.alamat_domisili ?? ''),
      remark: String(remark || 'A'),
      keterangan_tambahan: String(keteranganTambahan || ''),
      dbregion: String(d.dbregion ?? ''),
      kode_kprk: String(d.kode_kprk ?? '29400'),
      nmdesa_dtks: String(d.nmdesa_dtks ?? '')
    };
  }

  function extractHtmlAlertText(html) {
    const s = String(html || '');
    const danger =
      s.match(/<div[^>]*class=["'][^"']*alert-danger[^"']*["'][^>]*>([\s\S]*?)<\/div>/i) ||
      s.match(/<span[^>]*class=["'][^"']*invalid-feedback[^"']*["'][^>]*>([\s\S]*?)<\/span>/i) ||
      s.match(/<li[^>]*>\s*(The\s+[\w\s]+(?:may not be greater|must be|is required|field is required)[^<]*)<\/li>/i);
    if (!danger) return '';
    return danger[1]
      .replace(/<[^>]+>/g, ' ')
      .replace(/&times;|×/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 240);
  }

  function analyzeStoreResponse({ httpStatus, finalUrl, contentType, bodyText }) {
    if (httpStatus === 419) {
      return { action: 'REFRESH_CSRF', message: 'Token CSRF kedaluwarsa (HTTP 419), menyegarkan token…' };
    }
    if (httpStatus === 413) {
      return {
        action: 'FATAL_PAUSE',
        code: 'PAYLOAD_TOO_LARGE',
        message: 'Ukuran file PDF terlalu besar ditolak server (HTTP 413).'
      };
    }
    if (httpStatus === 401 || httpStatus === 403 || looksLikeLoginPage(finalUrl, bodyText)) {
      return {
        action: 'FATAL_PAUSE',
        code: 'SESSION_EXPIRED',
        message: 'Sesi login PGC habis saat menyimpan. Login ulang lalu lanjutkan.'
      };
    }
    if (httpStatus === 422) {
      let msg = 'Validasi server ditolak (HTTP 422)';
      try {
        const j = JSON.parse(bodyText);
        if (j?.errors && typeof j.errors === 'object') {
          msg = Object.values(j.errors).flat().join('; ');
        } else if (j?.message) {
          msg = String(j.message);
        }
      } catch {
        const alert = extractHtmlAlertText(bodyText);
        if (alert) msg = alert;
      }
      return { action: 'VALIDATION_ERROR', message: msg };
    }
    if (httpStatus === 429 || httpStatus >= 500) {
      return { action: 'RETRY_BACKOFF', message: `Server sibuk / error HTTP ${httpStatus}` };
    }
    if (httpStatus >= 400) {
      const alert = extractHtmlAlertText(bodyText);
      return { action: 'VALIDATION_ERROR', message: alert || `Permintaan ditolak HTTP ${httpStatus}` };
    }

    const ct = String(contentType || '').toLowerCase();
    if (ct.includes('application/json') || /^\s*\{/.test(String(bodyText || ''))) {
      try {
        const j = JSON.parse(bodyText);
        if (j && (j.ok === false || j.success === false || j.status === 'error' || j.errors)) {
          const msg = j.errors
            ? Object.values(j.errors).flat().join('; ')
            : String(j.message || j.error || 'Gagal menyimpan (respons JSON error)');
          return { action: 'VALIDATION_ERROR', message: msg };
        }
      } catch {
        // Not valid JSON — continue to verification
      }
    } else {
      const alert = extractHtmlAlertText(bodyText);
      if (alert) {
        return { action: 'VALIDATION_ERROR', message: alert };
      }
    }

    return { action: 'VERIFY', message: `POST HTTP ${httpStatus} diterima, memverifikasi ke server…` };
  }

  function htmlContainsVoucherInTable(html, voucher) {
    const up = String(voucher || '').trim().toUpperCase();
    if (!up) return false;
    const s = String(html || '').toUpperCase();
    const tdRegex = new RegExp(`<td[^>]*>[\\s\\S]{0,120}${up}[\\s\\S]{0,120}<\\/td>`, 'i');
    return tdRegex.test(s) || s.includes(`${up}_UNPAID`);
  }

  function pickNextClaimable(items, nowMs) {
    let staleFallback = null;
    for (const item of items) {
      if (item.status === 'pending') return item;
      if (item.status === 'claimed' && (item.leaseUntil || 0) <= nowMs && !staleFallback) {
        staleFallback = item;
      }
    }
    return staleFallback;
  }

  function computeBackoffMs(attempt) {
    const n = Math.max(1, Number(attempt) || 1);
    return Math.min(15000, 1500 * Math.pow(2, n - 1));
  }

  function summarizeQueue(items) {
    const counts = {
      total: items.length,
      pending: 0,
      claimed: 0,
      done: 0,
      already_gagal: 0,
      skip_paid: 0,
      not_found: 0,
      error: 0,
      perCompanyCount: 0,
      maritimeTotal: 0,
      otherTotal: 0
    };
    for (const it of items) {
      if (Object.prototype.hasOwnProperty.call(counts, it.status)) {
        counts[it.status]++;
      }
      if (it.pdfFile) counts.perCompanyCount++;
      if (it.remark === 'L') counts.maritimeTotal++;
      else counts.otherTotal++;
    }
    counts.completed = counts.done + counts.already_gagal + counts.skip_paid + counts.not_found;
    counts.remaining = counts.pending + counts.claimed;
    counts.pct = counts.total > 0 ? Math.round((counts.completed / counts.total) * 1000) / 10 : 0;
    return counts;
  }

  function buildAuditCsv(items) {
    const escape = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const header = [
      'No',
      'Nomor Cekpos',
      'Perusahaan',
      'Kode Alasan',
      'Alasan Gagal Bayar',
      'File PDF',
      'Status Proses',
      'Status Server',
      'HTTP',
      'Percobaan',
      'Tab',
      'Waktu Update',
      'Keterangan'
    ];
    const lines = [header.map(escape).join(',')];
    items.forEach((it, idx) => {
      lines.push(
        [
          idx + 1,
          it.voucher,
          it.company || '',
          it.remark || '',
          it.alasan || (it.remark ? REMARK_MAP[it.remark] || '' : ''),
          it.pdfFile || '',
          it.status,
          it.serverStatus || '',
          it.httpStatus || '',
          it.attempts || 0,
          it.tabId || '',
          it.updatedAt ? new Date(it.updatedAt).toISOString() : '',
          it.message || ''
        ]
          .map(escape)
          .join(',')
      );
    });
    return '\uFEFF' + lines.join('\r\n');
  }

  return {
    REMARK_OPTIONS,
    REMARK_MAP,
    sanitizeFilename,
    parseManifestCsv,
    validateFolderPackage,
    parseVoucherInput,
    extractCsrfFromHtml,
    looksLikeLoginPage,
    classifyPrecheckVoucher,
    buildStorePayloadFields,
    extractHtmlAlertText,
    analyzeStoreResponse,
    htmlContainsVoucherInTable,
    pickNextClaimable,
    computeBackoffMs,
    summarizeQueue,
    buildAuditCsv
  };
});

/* global PgcGagalBayarCore */
/**
 * PGC Gagal Bayar Auto-Runner v2.0.0 — Multi-Tab Engine & Shadow-DOM Panel
 * Works identically inside the Chrome Extension (Manifest V3) and Tampermonkey/Violentmonkey Userscript.
 *
 * v2.0.0 Highlights:
 * - Mode Folder BA Per Perusahaan (1-Klik): otomatis baca manifest_gagal_bayar.csv + seluruh PDF perusahaan
 *   ke IndexedDB bersama, lalu pilih PDF & alasan PGC (Kode L Pelayaran / Kode A Umum) secara otomatis per cekpos!
 * - Zero wrong-PDF guard: menolak submit jika PDF perusahaan tidak ditemukan (tidak pernah salah unggah PDF).
 * - Zero duplicate processing across N tabs via Web Locks API (navigator.locks) + IndexedDB.
 * - 3-phase server verification (Pre-check -> Store POST -> Post-verify status/table).
 * - Backwards-compatible fallback: Mode 1 CSV + 1 PDF Global.
 */
(function () {
  'use strict';

  if (window.__PGC_GB_AUTO_MOUNTED__) return;
  window.__PGC_GB_AUTO_MOUNTED__ = true;

  const Core = window.PgcGagalBayarCore;
  if (!Core) {
    console.error('[PGC-GB] Core module missing.');
    return;
  }

  const APP_VERSION = '2.0.0';
  const DB_NAME = 'pgc_gagal_bayar_runner_v1';
  const DB_VERSION = 2;
  const LOCK_NAME = 'pgc_gb_queue_mutex_v1';
  const BC_NAME = 'pgc_gb_broadcast_v1';
  const LEASE_MS = 90_000;
  const MAX_RETRIES = 3;
  const MAX_CONSECUTIVE_ERRORS = 5;
  const PDF_BATCH_SIZE = 40;
  const PDF_LRU_LIMIT = 20;

  const TAB_ID = `T-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
  const ORIGIN = window.location.origin;
  const URL_PARAMS = new URLSearchParams(window.location.search);
  const IS_AUTO_WORKER = URL_PARAMS.get('gb_worker') === '1';
  const WANT_AUTO_RUN = URL_PARAMS.get('gb_autorun') === '1';

  // Local runtime state for THIS tab only (persistent queue & PDFs live in IndexedDB)
  const local = {
    running: false,
    importing: false,
    testingOne: false,
    stopRequested: false,
    csrfToken: '',
    currentVoucher: '',
    consecutiveErrors: 0,
    logs: [],
    activePeers: new Map(),
    rateSamples: [],
    collapsed: false,
    mode: 'folder', // 'folder' | 'single'
    folderMeta: null,
    storedPdfCount: 0,
    pdfLru: new Map(), // pdfName -> { name, blob, size }
    cachedPdfMeta: null,
    cachedPdfBlob: null,
    summary: Core.summarizeQueue([])
  };

  // =========================================================================
  // 1. IndexedDB Layer v2 (Shared across all tabs on pgcreport/pgc origin)
  // =========================================================================
  let dbPromise = null;
  function openDb() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('config')) {
          db.createObjectStore('config', { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains('queue')) {
          const store = db.createObjectStore('queue', { keyPath: 'voucher' });
          store.createIndex('status', 'status', { unique: false });
        }
        if (!db.objectStoreNames.contains('pdfs')) {
          db.createObjectStore('pdfs', { keyPath: 'name' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return dbPromise;
  }

  async function idbGetConfig(key) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('config', 'readonly');
      const req = tx.objectStore('config').get(key);
      req.onsuccess = () => resolve(req.result ? req.result.value : null);
      req.onerror = () => reject(req.error);
    });
  }

  async function idbSetConfig(key, value) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('config', 'readwrite');
      tx.objectStore('config').put({ key, value, updatedAt: Date.now() });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async function idbPutPdfBatch(entries) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('pdfs', 'readwrite');
      const store = tx.objectStore('pdfs');
      const now = Date.now();
      for (const entry of entries) {
        store.put({
          name: entry.name,
          blob: entry.blob,
          size: entry.size,
          updatedAt: now
        });
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async function idbGetPdf(name) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('pdfs', 'readonly');
      const req = tx.objectStore('pdfs').get(name);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  }

  async function idbCountPdfs() {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('pdfs', 'readonly');
      const req = tx.objectStore('pdfs').count();
      req.onsuccess = () => resolve(Number(req.result) || 0);
      req.onerror = () => reject(req.error);
    });
  }

  async function idbClearPdfs() {
    local.pdfLru.clear();
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('pdfs', 'readwrite');
      tx.objectStore('pdfs').clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async function getCompanyPdfCached(pdfName) {
    if (local.pdfLru.has(pdfName)) {
      const hit = local.pdfLru.get(pdfName);
      local.pdfLru.delete(pdfName);
      local.pdfLru.set(pdfName, hit);
      return hit;
    }
    const rec = await idbGetPdf(pdfName);
    if (!rec || !rec.blob) return null;
    const entry = { name: rec.name, blob: rec.blob, size: rec.size };
    local.pdfLru.set(pdfName, entry);
    if (local.pdfLru.size > PDF_LRU_LIMIT) {
      const oldestKey = local.pdfLru.keys().next().value;
      local.pdfLru.delete(oldestKey);
    }
    return entry;
  }

  async function idbGetAllQueue() {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('queue', 'readonly');
      const req = tx.objectStore('queue').getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  }

  async function withQueueLock(fn) {
    if (navigator.locks && typeof navigator.locks.request === 'function') {
      return navigator.locks.request(LOCK_NAME, { mode: 'exclusive' }, fn);
    }
    return fn();
  }

  /**
   * Imports per-company manifest items:
   * - Preserves already completed statuses (done/already_gagal/skip_paid/not_found)
   * - Updates company/remark/pdfFile metadata for pending/error items
   * - Prunes stale pending/error items from older CSV uploads that are no longer active
   */
  async function importManifestItemsMerge(manifestItems, resolvedPdfMap) {
    return withQueueLock(async () => {
      const db = await openDb();
      const existing = await idbGetAllQueue();
      const existingMap = new Map(existing.map((it) => [it.voucher, it]));
      const incomingSet = new Set(manifestItems.map((it) => it.voucher));

      let added = 0;
      let updated = 0;
      let keptDone = 0;
      let prunedStale = 0;
      const now = Date.now();

      await new Promise((resolve, reject) => {
        const tx = db.transaction('queue', 'readwrite');
        const store = tx.objectStore('queue');

        // Prune stale pending/error entries not in the new active manifest
        for (const oldItem of existing) {
          if (!incomingSet.has(oldItem.voucher) && (oldItem.status === 'pending' || oldItem.status === 'error')) {
            store.delete(oldItem.voucher);
            prunedStale++;
          }
        }

        for (const m of manifestItems) {
          const canonicalPdf = (resolvedPdfMap && resolvedPdfMap[m.pdfFile]) || m.pdfFile;
          const prev = existingMap.get(m.voucher);
          if (prev) {
            const isTerminal =
              prev.status === 'done' ||
              prev.status === 'already_gagal' ||
              prev.status === 'skip_paid' ||
              prev.status === 'not_found';
            prev.company = m.company;
            prev.wilayah = m.wilayah;
            prev.batch = m.batch;
            prev.remark = m.remark;
            prev.alasan = m.alasan;
            prev.pdfFile = canonicalPdf;
            if (!isTerminal) {
              prev.updatedAt = now;
              updated++;
            } else {
              keptDone++;
            }
            store.put(prev);
          } else {
            store.put({
              voucher: m.voucher,
              company: m.company,
              wilayah: m.wilayah,
              batch: m.batch,
              remark: m.remark,
              alasan: m.alasan,
              pdfFile: canonicalPdf,
              status: 'pending',
              tabId: '',
              leaseUntil: 0,
              attempts: 0,
              httpStatus: 0,
              serverStatus: '',
              message: '',
              updatedAt: now
            });
            added++;
          }
        }

        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });

      return { added, updated, keptDone, prunedStale, total: manifestItems.length };
    });
  }

  async function importVouchersMerge(vouchers) {
    return withQueueLock(async () => {
      const db = await openDb();
      const existing = await idbGetAllQueue();
      const existingMap = new Map(existing.map((it) => [it.voucher, it]));

      let added = 0;
      let kept = 0;
      const now = Date.now();
      await new Promise((resolve, reject) => {
        const tx = db.transaction('queue', 'readwrite');
        const store = tx.objectStore('queue');
        for (const v of vouchers) {
          if (existingMap.has(v)) {
            kept++;
          } else {
            store.put({
              voucher: v,
              company: '',
              wilayah: '',
              batch: '',
              remark: '',
              alasan: '',
              pdfFile: '',
              status: 'pending',
              tabId: '',
              leaseUntil: 0,
              attempts: 0,
              httpStatus: 0,
              serverStatus: '',
              message: '',
              updatedAt: now
            });
            added++;
          }
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      return { added, kept, total: existing.length + added };
    });
  }

  async function clearAllQueue() {
    return withQueueLock(async () => {
      const db = await openDb();
      await new Promise((resolve, reject) => {
        const tx = db.transaction('queue', 'readwrite');
        tx.objectStore('queue').clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    });
  }

  async function requeueErrorItems() {
    return withQueueLock(async () => {
      const db = await openDb();
      const items = await idbGetAllQueue();
      let count = 0;
      await new Promise((resolve, reject) => {
        const tx = db.transaction('queue', 'readwrite');
        const store = tx.objectStore('queue');
        for (const it of items) {
          if (it.status === 'error' || (it.status === 'claimed' && (it.leaseUntil || 0) <= Date.now())) {
            it.status = 'pending';
            it.attempts = 0;
            it.tabId = '';
            it.leaseUntil = 0;
            it.message = 'Dimasukkan ulang ke antrean';
            it.updatedAt = Date.now();
            store.put(it);
            count++;
          }
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      return count;
    });
  }

  async function claimNextVoucher() {
    return withQueueLock(async () => {
      const pauseState = await idbGetConfig('globalPause');
      if (pauseState && pauseState.paused) {
        return { paused: true, reason: pauseState.reason || 'Dijeda oleh pengguna.' };
      }
      const db = await openDb();
      const items = await idbGetAllQueue();
      const now = Date.now();
      const next = Core.pickNextClaimable(items, now);
      if (!next) return { doneAll: true };

      next.status = 'claimed';
      next.tabId = TAB_ID;
      next.leaseUntil = now + LEASE_MS;
      next.attempts = (next.attempts || 0) + 1;
      next.updatedAt = now;

      await new Promise((resolve, reject) => {
        const tx = db.transaction('queue', 'readwrite');
        tx.objectStore('queue').put(next);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      return { item: next };
    });
  }

  async function updateVoucherStatus(voucher, patch) {
    return withQueueLock(async () => {
      const db = await openDb();
      await new Promise((resolve, reject) => {
        const tx = db.transaction('queue', 'readwrite');
        const store = tx.objectStore('queue');
        const getReq = store.get(voucher);
        getReq.onsuccess = () => {
          const cur = getReq.result;
          if (!cur) return;
          Object.assign(cur, patch, { updatedAt: Date.now() });
          if (cur.status !== 'claimed') cur.leaseUntil = 0;
          store.put(cur);
        };
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    });
  }

  async function releaseOwnClaimed() {
    return withQueueLock(async () => {
      const db = await openDb();
      const items = await idbGetAllQueue();
      await new Promise((resolve, reject) => {
        const tx = db.transaction('queue', 'readwrite');
        const store = tx.objectStore('queue');
        for (const it of items) {
          if (it.status === 'claimed' && it.tabId === TAB_ID) {
            it.status = 'pending';
            it.tabId = '';
            it.leaseUntil = 0;
            it.attempts = Math.max(0, (it.attempts || 1) - 1);
            it.updatedAt = Date.now();
            store.put(it);
          }
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    });
  }

  // =========================================================================
  // 2. BroadcastChannel Multi-Tab Sync
  // =========================================================================
  const bc = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(BC_NAME) : null;

  function broadcast(type, payload = {}) {
    if (!bc) return;
    try {
      bc.postMessage({ type, tabId: TAB_ID, ts: Date.now(), ...payload });
    } catch {
      // Ignore closed channel
    }
  }

  if (bc) {
    bc.addEventListener('message', async (ev) => {
      const msg = ev.data;
      if (!msg || msg.tabId === TAB_ID) return;
      if (msg.type === 'HEARTBEAT') {
        local.activePeers.set(msg.tabId, {
          ts: Date.now(),
          running: Boolean(msg.running),
          current: msg.current || ''
        });
        renderPeerInfo();
      } else if (msg.type === 'BYE') {
        local.activePeers.delete(msg.tabId);
        renderPeerInfo();
      } else if (msg.type === 'ITEM_FINISHED') {
        local.rateSamples.push(Date.now());
        pruneRateSamples();
        await refreshSummaryUI();
      } else if (msg.type === 'QUEUE_UPDATED' || msg.type === 'CONFIG_UPDATED') {
        local.pdfLru.clear();
        await syncConfigFromDb();
        await refreshSummaryUI();
      } else if (msg.type === 'GLOBAL_PAUSE') {
        local.stopRequested = true;
        local.running = false;
        showAlert('error', msg.reason || 'Semua tab dijeda.');
        updateButtonsUI();
      } else if (msg.type === 'GLOBAL_RESUME') {
        hideAlert();
        if (IS_AUTO_WORKER && !local.running) {
          startWorkerLoop({ singleTest: false, fromBroadcast: true });
        }
      }
    });
  }

  window.addEventListener('beforeunload', () => {
    broadcast('BYE');
  });

  setInterval(() => {
    const now = Date.now();
    for (const [id, info] of local.activePeers.entries()) {
      if (now - info.ts > 9000) local.activePeers.delete(id);
    }
    broadcast('HEARTBEAT', { running: local.running, current: local.currentVoucher });
    renderPeerInfo();
  }, 2500);

  function pruneRateSamples() {
    const cutoff = Date.now() - 60_000;
    while (local.rateSamples.length && local.rateSamples[0] < cutoff) {
      local.rateSamples.shift();
    }
  }

  // =========================================================================
  // 3. Network & CSRF Helpers (Same-Origin Authenticated Session)
  // =========================================================================
  function readDomCsrf() {
    const el =
      document.querySelector('#modal-create-change_status input[name="_token"]') ||
      document.querySelector('input[name="_token"]') ||
      document.querySelector('meta[name="csrf-token"]');
    return el ? (el.value || el.getAttribute('content') || '').trim() : '';
  }

  async function fetchWithTimeout(url, options = {}, timeoutMs = 30_000) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      return await fetch(url, {
        credentials: 'same-origin',
        cache: 'no-store',
        ...options,
        signal: ctrl.signal
      });
    } finally {
      clearTimeout(timer);
    }
  }

  async function ensureCsrfToken(forceRefresh = false) {
    if (!forceRefresh && local.csrfToken) return local.csrfToken;
    if (!forceRefresh) {
      const fromDom = readDomCsrf();
      if (fromDom) {
        local.csrfToken = fromDom;
        return fromDom;
      }
    }
    const res = await fetchWithTimeout(`${ORIGIN}/change_status`, { method: 'GET' }, 25_000);
    const html = await res.text();
    if (Core.looksLikeLoginPage(res.url, html)) {
      throw Object.assign(new Error('Sesi login PGC habis. Silakan login ulang.'), { fatal: true, code: 'SESSION_EXPIRED' });
    }
    const token = Core.extractCsrfFromHtml(html);
    if (!token) {
      throw Object.assign(new Error('Token CSRF (_token) tidak ditemukan di halaman /change_status.'), { fatal: true });
    }
    local.csrfToken = token;
    return token;
  }

  async function lookupVoucher(voucher) {
    const res = await fetchWithTimeout(`${ORIGIN}/get/voucher/${encodeURIComponent(voucher)}`, { method: 'GET' }, 25_000);
    const bodyText = await res.text();
    return {
      httpStatus: res.status,
      finalUrl: res.url,
      parsed: Core.classifyPrecheckVoucher(bodyText, res.status, res.url)
    };
  }

  async function verifyInChangeStatusTable(voucher) {
    const url = `${ORIGIN}/change_status?search=${encodeURIComponent(voucher)}`;
    const res = await fetchWithTimeout(url, { method: 'GET' }, 25_000);
    const html = await res.text();
    if (Core.looksLikeLoginPage(res.url, html)) {
      return { verified: false, sessionExpired: true };
    }
    return { verified: Core.htmlContainsVoucherInTable(html, voucher), sessionExpired: false };
  }

  async function submitStore({ voucher, voucherData, pdfBlob, pdfName, remark, keteranganTambahan }) {
    for (let csrfTry = 0; csrfTry < 2; csrfTry++) {
      const token = await ensureCsrfToken(csrfTry > 0);
      const fields = Core.buildStorePayloadFields({
        token,
        voucher,
        voucherData,
        remark,
        keteranganTambahan
      });
      const fd = new FormData();
      for (const [k, v] of Object.entries(fields)) {
        fd.append(k, v);
      }
      const safeName = Core.sanitizeFilename(pdfName);
      fd.append('file_name', new File([pdfBlob], safeName, { type: 'application/pdf' }));

      const res = await fetchWithTimeout(
        `${ORIGIN}/change_status/store`,
        { method: 'POST', body: fd },
        45_000
      );
      const bodyText = await res.text();
      if (res.status >= 200 && res.status < 300) {
        const freshTok = Core.extractCsrfFromHtml(bodyText);
        if (freshTok) local.csrfToken = freshTok;
      }
      const analysis = Core.analyzeStoreResponse({
        httpStatus: res.status,
        finalUrl: res.url,
        contentType: res.headers.get('content-type') || '',
        bodyText
      });

      if (analysis.action === 'REFRESH_CSRF' && csrfTry === 0) {
        addLog('warn', `${voucher}: HTTP 419 — menyegarkan token CSRF…`);
        continue;
      }
      return { httpStatus: res.status, finalUrl: res.url, analysis };
    }
    return {
      httpStatus: 419,
      finalUrl: '',
      analysis: { action: 'FATAL_PAUSE', code: 'CSRF_FAILED', message: 'Gagal menyegarkan token CSRF setelah 2 percobaan.' }
    };
  }

  async function triggerGlobalPause(reason) {
    await idbSetConfig('globalPause', { paused: true, reason, by: TAB_ID, at: Date.now() });
    local.stopRequested = true;
    local.running = false;
    broadcast('GLOBAL_PAUSE', { reason });
    showAlert('error', reason);
    updateButtonsUI();
  }

  // =========================================================================
  // 4. Core Single-Voucher 3-Phase Processor (Auto Per-Company PDF & Reason!)
  // =========================================================================
  async function resolvePdfForItem(item) {
    if (item.pdfFile) {
      const companyPdf = await getCompanyPdfCached(item.pdfFile);
      if (!companyPdf || !companyPdf.blob) {
        return {
          ok: false,
          message: `PDF perusahaan "${item.pdfFile}" tidak ditemukan di penyimpanan browser. Pilih ulang Folder BA Per Perusahaan!`
        };
      }
      return { ok: true, pdf: companyPdf };
    }
    const globalPdf = local.cachedPdfBlob
      ? { blob: local.cachedPdfBlob, name: local.cachedPdfMeta?.name || 'BA_Gagal_Bayar.pdf' }
      : await idbGetConfig('pdfFile');
    if (!globalPdf || !globalPdf.blob) {
      return {
        ok: false,
        message: 'File PDF Berita Acara belum dimuat. Pilih Folder BA Per Perusahaan atau unggah 1 PDF Global.'
      };
    }
    return { ok: true, pdf: globalPdf };
  }

  async function processSingleItem(item, { isTestMode = false } = {}) {
    const voucher = item.voucher;
    const settings = (await idbGetConfig('settings')) || { remark: 'A', keterangan: '', delayMs: 250 };
    const effectiveRemark = item.remark || settings.remark || 'A';
    const companyShort = item.company ? item.company.slice(0, 26) : '';

    local.currentVoucher = voucher;
    renderCurrentStatus(`[${effectiveRemark}] ${voucher}${companyShort ? ' · ' + companyShort : ''}`);

    const pdfLookup = await resolvePdfForItem(item);
    if (!pdfLookup.ok) {
      await updateVoucherStatus(voucher, {
        status: 'pending',
        tabId: '',
        attempts: Math.max(0, (item.attempts || 1) - 1)
      });
      await triggerGlobalPause(pdfLookup.message);
      return { stop: true };
    }
    const pdfRec = pdfLookup.pdf;

    try {
      // PHASE 1: Pre-check live status at PGC
      const pre = await lookupVoucher(voucher);
      const pOut = pre.parsed.outcome;

      if (pOut === 'SESSION_EXPIRED') {
        await updateVoucherStatus(voucher, { status: 'pending', tabId: '', attempts: Math.max(0, (item.attempts || 1) - 1) });
        await triggerGlobalPause(pre.parsed.message);
        return { stop: true };
      }
      if (pOut === 'NOT_FOUND') {
        await updateVoucherStatus(voucher, { status: 'not_found', httpStatus: pre.httpStatus, message: pre.parsed.message });
        addLog('warn', `${voucher} → Tidak ditemukan di PGC`);
        local.consecutiveErrors = 0;
        return { ok: true };
      }
      if (pOut === 'SKIP_PAID') {
        await updateVoucherStatus(voucher, {
          status: 'skip_paid',
          httpStatus: pre.httpStatus,
          serverStatus: 'C',
          message: pre.parsed.message
        });
        addLog('warn', `${voucher} → DILEWATI (Sudah Terbayar / Status C)`);
        local.consecutiveErrors = 0;
        return { ok: true };
      }
      if (pOut === 'ALREADY_GAGAL') {
        await updateVoucherStatus(voucher, {
          status: 'already_gagal',
          httpStatus: pre.httpStatus,
          serverStatus: 'G',
          message: pre.parsed.message
        });
        addLog('info', `${voucher} → Sudah Gagal Bayar (Status G) — dilewati`);
        local.consecutiveErrors = 0;
        return { ok: true };
      }
      if (pOut === 'UNEXPECTED_STATUS') {
        await updateVoucherStatus(voucher, {
          status: 'error',
          httpStatus: pre.httpStatus,
          serverStatus: pre.parsed.serverStatus || '',
          message: pre.parsed.message
        });
        addLog('err', `${voucher} → ${pre.parsed.message}`);
        return { ok: false };
      }
      if (pOut === 'RETRY') {
        return handleRetryableFailure(item, pre.httpStatus, pre.parsed.message, isTestMode);
      }

      // PHASE 2: Submit POST /change_status/store with exact company PDF & exact remark (L or A)
      renderCurrentStatus(`Kirim [${effectiveRemark}] ${voucher}…`);
      const storeRes = await submitStore({
        voucher,
        voucherData: pre.parsed.data,
        pdfBlob: pdfRec.blob,
        pdfName: pdfRec.name,
        remark: effectiveRemark,
        keteranganTambahan: settings.keterangan || ''
      });

      const act = storeRes.analysis.action;
      if (act === 'FATAL_PAUSE') {
        await updateVoucherStatus(voucher, {
          status: 'pending',
          tabId: '',
          attempts: Math.max(0, (item.attempts || 1) - 1),
          httpStatus: storeRes.httpStatus,
          message: storeRes.analysis.message
        });
        await triggerGlobalPause(storeRes.analysis.message);
        return { stop: true };
      }
      if (act === 'VALIDATION_ERROR') {
        await updateVoucherStatus(voucher, {
          status: 'error',
          httpStatus: storeRes.httpStatus,
          message: storeRes.analysis.message
        });
        addLog('err', `${voucher} [${effectiveRemark}] → Ditolak: ${storeRes.analysis.message}`);
        if (isTestMode) {
          showAlert('error', `Tes 1 Data ditolak server: ${storeRes.analysis.message}`);
          return { stop: true };
        }
        local.consecutiveErrors++;
        if (local.consecutiveErrors >= MAX_CONSECUTIVE_ERRORS) {
          await triggerGlobalPause(`Dijeda otomatis: ${MAX_CONSECUTIVE_ERRORS} error beruntun (${storeRes.analysis.message}).`);
          return { stop: true };
        }
        return { ok: false };
      }
      if (act === 'RETRY_BACKOFF') {
        return handleRetryableFailure(item, storeRes.httpStatus, storeRes.analysis.message, isTestMode);
      }

      // PHASE 3: Post-verify server state (ZERO blind assumptions!)
      renderCurrentStatus(`Verifikasi ${voucher}…`);
      const post = await lookupVoucher(voucher);
      const postStatus = post.parsed?.serverStatus || '';

      if (post.parsed.outcome === 'ALREADY_GAGAL' || (postStatus && postStatus !== 'A')) {
        await updateVoucherStatus(voucher, {
          status: 'done',
          httpStatus: storeRes.httpStatus,
          serverStatus: postStatus || 'G',
          remark: effectiveRemark,
          pdfFile: item.pdfFile || pdfRec.name,
          message: `Sukses [${effectiveRemark}] · PDF: ${pdfRec.name} (status=${postStatus || 'G'})`
        });
        local.consecutiveErrors = 0;
        local.rateSamples.push(Date.now());
        pruneRateSamples();
        broadcast('ITEM_FINISHED', { voucher, status: 'done' });
        addLog('ok', `✓ ${voucher} [${effectiveRemark}] ${companyShort ? companyShort + ' · ' : ''}${pdfRec.name}`);
        return { ok: true, remark: effectiveRemark, pdfName: pdfRec.name };
      }

      const tblCheck = await verifyInChangeStatusTable(voucher);
      if (tblCheck.sessionExpired) {
        await updateVoucherStatus(voucher, { status: 'pending', tabId: '' });
        await triggerGlobalPause('Sesi login PGC habis saat verifikasi.');
        return { stop: true };
      }
      if (tblCheck.verified) {
        await updateVoucherStatus(voucher, {
          status: 'done',
          httpStatus: storeRes.httpStatus,
          serverStatus: postStatus || 'PENGAJUAN',
          remark: effectiveRemark,
          pdfFile: item.pdfFile || pdfRec.name,
          message: `Sukses [${effectiveRemark}] tercatat di /change_status · PDF: ${pdfRec.name}`
        });
        local.consecutiveErrors = 0;
        local.rateSamples.push(Date.now());
        pruneRateSamples();
        broadcast('ITEM_FINISHED', { voucher, status: 'done' });
        addLog('ok', `✓ ${voucher} [${effectiveRemark}] ${companyShort ? companyShort + ' · ' : ''}${pdfRec.name}`);
        return { ok: true, remark: effectiveRemark, pdfName: pdfRec.name };
      }

      const failMsg = `POST HTTP ${storeRes.httpStatus} selesai namun cekpos belum berubah (status masih ${postStatus || 'A'}) & belum muncul di tabel.`;
      await updateVoucherStatus(voucher, {
        status: 'error',
        httpStatus: storeRes.httpStatus,
        serverStatus: postStatus,
        message: failMsg
      });
      addLog('err', `✕ ${voucher} → ${failMsg}`);
      if (isTestMode) {
        showAlert('error', failMsg);
        return { stop: true };
      }
      local.consecutiveErrors++;
      if (local.consecutiveErrors >= MAX_CONSECUTIVE_ERRORS) {
        await triggerGlobalPause(`Dijeda otomatis: ${MAX_CONSECUTIVE_ERRORS} data berturut-turut gagal terverifikasi.`);
        return { stop: true };
      }
      return { ok: false };
    } catch (err) {
      if (err && err.fatal) {
        await updateVoucherStatus(voucher, { status: 'pending', tabId: '', attempts: Math.max(0, (item.attempts || 1) - 1) });
        await triggerGlobalPause(err.message);
        return { stop: true };
      }
      const errMsg = err?.name === 'AbortError' ? 'Timeout jaringan (melebihi batas waktu)' : String(err?.message || err);
      return handleRetryableFailure(item, 0, errMsg, isTestMode);
    } finally {
      local.currentVoucher = '';
    }
  }

  async function handleRetryableFailure(item, httpStatus, msg, isTestMode) {
    if (!isTestMode && (item.attempts || 1) < MAX_RETRIES) {
      const waitMs = Core.computeBackoffMs(item.attempts);
      await updateVoucherStatus(item.voucher, {
        status: 'pending',
        tabId: '',
        httpStatus,
        message: `Retry #${item.attempts}: ${msg}`
      });
      addLog('warn', `↻ ${item.voucher} → ${msg} (coba lagi setelah ${(waitMs / 1000).toFixed(1)} dtk)`);
      await sleep(waitMs);
      return { ok: false };
    }
    await updateVoucherStatus(item.voucher, {
      status: 'error',
      httpStatus,
      message: msg
    });
    addLog('err', `✕ ${item.voucher} → Gagal: ${msg}`);
    local.consecutiveErrors++;
    if (isTestMode) {
      showAlert('error', `Tes 1 Data gagal: ${msg}`);
      return { stop: true };
    }
    if (local.consecutiveErrors >= MAX_CONSECUTIVE_ERRORS) {
      await triggerGlobalPause(`Dijeda otomatis: ${MAX_CONSECUTIVE_ERRORS} error beruntun (${msg}).`);
      return { stop: true };
    }
    return { ok: false };
  }

  function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
  }

  function nextFrame() {
    return new Promise((r) => requestAnimationFrame(r));
  }

  function isReadyToRun() {
    const hasQueue = local.summary.total > 0;
    if (!hasQueue) return false;
    if (local.summary.perCompanyCount > 0) {
      return local.storedPdfCount > 0;
    }
    return Boolean(local.cachedPdfBlob);
  }

  async function startWorkerLoop({ singleTest = false, fromBroadcast = false } = {}) {
    if (local.running || local.importing) return;
    await syncConfigFromDb();
    await refreshSummaryUI();
    if (!isReadyToRun()) {
      showAlert('error', 'Pilih Folder BA Per Perusahaan (berisi manifest_gagal_bayar.csv + seluruh PDF) terlebih dahulu.');
      return;
    }

    if (!fromBroadcast) {
      await idbSetConfig('globalPause', { paused: false, reason: '', at: Date.now() });
    }
    hideAlert();
    if (!singleTest && !fromBroadcast) {
      broadcast('GLOBAL_RESUME');
    }

    local.running = true;
    local.testingOne = singleTest;
    local.stopRequested = false;
    local.consecutiveErrors = 0;
    updateButtonsUI();

    try {
      while (!local.stopRequested) {
        const claim = await claimNextVoucher();
        if (claim.paused) {
          showAlert('error', claim.reason);
          break;
        }
        if (claim.doneAll) {
          addLog('ok', '🎉 Seluruh antrean selesai diproses!');
          renderCurrentStatus('Selesai (0 tersisa)');
          break;
        }

        const res = await processSingleItem(claim.item, { isTestMode: singleTest });
        await refreshSummaryUI();
        if (singleTest || res.stop) {
          if (singleTest && res.ok) {
            const extra = res.pdfName ? ` · Alasan [${res.remark}] · PDF: ${res.pdfName}` : '';
            showAlert(
              'ok',
              `✓ Tes 1 Data (${claim.item.voucher}${extra}) BERHASIL & terverifikasi di server! Sekarang aman klik "Mulai Tab Ini" dan "Buka +3 Tab Worker".`
            );
          }
          break;
        }

        const settings = (await idbGetConfig('settings')) || { delayMs: 250 };
        const delay = Math.max(50, Math.min(5000, Number(settings.delayMs) || 250));
        await sleep(delay);
      }
    } finally {
      local.running = false;
      local.testingOne = false;
      local.currentVoucher = '';
      await releaseOwnClaimed();
      await refreshSummaryUI();
      updateButtonsUI();
    }
  }

  // =========================================================================
  // 5. Shadow-DOM UI Panel (Pos Indonesia Navy & Orange, Zero CSS Clashes)
  // =========================================================================
  const host = document.createElement('div');
  host.id = 'pgc-gb-auto-host';
  host.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:2147483640;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;';
  const shadow = host.attachShadow({ mode: 'open' });

  const styleEl = document.createElement('style');
  styleEl.textContent = `
    :host { all: initial; font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; }
    * { box-sizing: border-box; }
    .panel {
      width: 412px; max-width: calc(100vw - 24px); max-height: calc(100vh - 32px);
      background: #0f172a; color: #f8fafc; border-radius: 14px;
      border: 1px solid #334155; box-shadow: 0 20px 50px rgba(0,0,0,0.48);
      display: flex; flex-direction: column; overflow: hidden; font-size: 12.5px;
    }
    .panel.hidden { display: none; }
    .pill {
      display: none; align-items: center; gap: 8px; padding: 10px 14px;
      background: #1B365D; color: #fff; border: 2px solid #F26522; border-radius: 999px;
      cursor: pointer; font-weight: 700; font-size: 12.5px; box-shadow: 0 10px 28px rgba(0,0,0,0.35);
    }
    .pill.show { display: inline-flex; }
    .hdr {
      background: linear-gradient(135deg, #1B365D 0%, #102442 100%);
      border-bottom: 3px solid #F26522; padding: 10px 12px;
      display: flex; align-items: center; justify-content: space-between; gap: 8px;
    }
    .hdr-title { font-weight: 700; font-size: 13px; color: #fff; display: flex; align-items: center; gap: 6px; }
    .badge {
      background: rgba(242,101,34,0.22); color: #fdba74; border: 1px solid rgba(242,101,34,0.45);
      padding: 2px 7px; border-radius: 999px; font-size: 10.5px; font-weight: 700;
    }
    .hdr-btn {
      background: rgba(255,255,255,0.12); color: #fff; border: none; border-radius: 6px;
      padding: 4px 8px; cursor: pointer; font-size: 11px; font-weight: 600;
    }
    .hdr-btn:hover { background: rgba(255,255,255,0.22); }
    .body { padding: 10px 12px; overflow-y: auto; display: flex; flex-direction: column; gap: 8px; }
    .card { background: #1e293b; border: 1px solid #334155; border-radius: 9px; padding: 9px 10px; }
    .card-highlight { border-color: #F26522; background: linear-gradient(180deg, rgba(242,101,34,0.10), #1e293b 48%); }
    .lbl { font-size: 11px; color: #cbd5e1; font-weight: 700; margin-bottom: 4px; display: block; }
    .lbl-sub { font-size: 10.5px; color: #94a3b8; margin-bottom: 5px; display: block; line-height: 1.35; }
    .stat-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; }
    .stat { background: #0f172a; border: 1px solid #334155; border-radius: 7px; padding: 6px 5px; text-align: center; }
    .stat-v { font-size: 15px; font-weight: 800; color: #fff; line-height: 1.1; }
    .stat-v.ok { color: #4ade80; }
    .stat-v.warn { color: #fbbf24; }
    .stat-v.err { color: #f87171; }
    .stat-k { font-size: 9.5px; color: #94a3b8; margin-top: 2px; }
    .prog-wrap { height: 8px; background: #0f172a; border-radius: 999px; overflow: hidden; margin-top: 7px; }
    .prog-bar { height: 100%; width: 0%; background: linear-gradient(90deg, #F26522, #22c55e); transition: width 0.2s; }
    .meta-line { font-size: 10.8px; color: #cbd5e1; margin-top: 5px; display: flex; justify-content: space-between; gap: 6px; flex-wrap: wrap; }
    .chips { display: flex; gap: 5px; flex-wrap: wrap; margin-top: 5px; }
    .chip { font-size: 10px; font-weight: 700; padding: 2px 7px; border-radius: 999px; border: 1px solid #334155; background: #0f172a; color: #e2e8f0; }
    .chip-sea { border-color: #38bdf8; color: #7dd3fc; background: rgba(14,165,233,0.14); }
    .chip-std { border-color: #fb923c; color: #fdba74; background: rgba(242,101,34,0.14); }
    input[type="file"], select, input[type="text"], input[type="number"] {
      width: 100%; background: #0f172a; color: #f8fafc; border: 1px solid #475569;
      border-radius: 6px; padding: 6px 8px; font-size: 11.5px; outline: none;
    }
    select:focus, input:focus { border-color: #F26522; }
    .file-info { font-size: 11px; color: #93c5fd; margin-top: 5px; word-break: break-word; line-height: 1.35; }
    .file-warn { font-size: 10.5px; color: #fbbf24; margin-top: 3px; }
    .btn-row { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
    .btn-row-3 { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 6px; }
    .btn {
      border: none; border-radius: 7px; padding: 8px 10px; font-weight: 700; font-size: 11.5px;
      cursor: pointer; display: inline-flex; align-items: center; justify-content: center; gap: 5px;
      transition: opacity 0.15s;
    }
    .btn:disabled { opacity: 0.45; cursor: not-allowed; }
    .btn-primary { background: #F26522; color: #fff; }
    .btn-primary:hover:not(:disabled) { background: #ea580c; }
    .btn-test { background: #2563eb; color: #fff; }
    .btn-test:hover:not(:disabled) { background: #1d4ed8; }
    .btn-danger { background: #dc2626; color: #fff; }
    .btn-danger:hover:not(:disabled) { background: #b91c1c; }
    .btn-sec { background: #334155; color: #f1f5f9; }
    .btn-sec:hover:not(:disabled) { background: #475569; }
    .alert {
      display: none; padding: 8px 10px; border-radius: 7px; font-size: 11.5px; font-weight: 600; line-height: 1.35;
    }
    .alert.show { display: block; }
    .alert.error { background: rgba(220,38,38,0.2); border: 1px solid #ef4444; color: #fecaca; }
    .alert.ok { background: rgba(34,197,94,0.18); border: 1px solid #22c55e; color: #bbf7d0; }
    .log-box {
      background: #020617; border: 1px solid #1e293b; border-radius: 7px;
      padding: 6px 8px; height: 105px; overflow-y: auto; font-family: ui-monospace, Consolas, monospace;
      font-size: 10.3px; line-height: 1.42;
    }
    .log-ok { color: #4ade80; }
    .log-warn { color: #fbbf24; }
    .log-err { color: #f87171; }
    .log-info { color: #93c5fd; }
    .small-inline { display: grid; grid-template-columns: 1fr 82px; gap: 6px; align-items: end; }
    details.alt-box { background: #1e293b; border: 1px solid #334155; border-radius: 9px; padding: 7px 10px; }
    details.alt-box > summary { cursor: pointer; font-size: 11px; font-weight: 700; color: #94a3b8; list-style: none; }
    details.alt-box[open] > summary { color: #e2e8f0; margin-bottom: 7px; }
    .alt-inner { display: flex; flex-direction: column; gap: 7px; }
  `;
  shadow.appendChild(styleEl);

  const pill = document.createElement('button');
  pill.className = 'pill';
  pill.type = 'button';
  pill.textContent = `⚡ PGC Gagal Bayar v${APP_VERSION} (${TAB_ID})`;
  shadow.appendChild(pill);

  const panel = document.createElement('div');
  panel.className = 'panel';
  panel.innerHTML = `
    <div class="hdr">
      <div class="hdr-title">
        <span>⚡ PGC Gagal Bayar v${APP_VERSION}</span>
        <span class="badge" id="tab-badge"></span>
      </div>
      <button class="hdr-btn" id="btn-min" type="button">Perkecil</button>
    </div>
    <div class="body">
      <div class="alert" id="alert-box"></div>

      <div class="card">
        <div class="stat-grid">
          <div class="stat"><div class="stat-v" id="st-total">0</div><div class="stat-k">Total</div></div>
          <div class="stat"><div class="stat-v ok" id="st-done">0</div><div class="stat-k">Selesai</div></div>
          <div class="stat"><div class="stat-v warn" id="st-rem">0</div><div class="stat-k">Tersisa</div></div>
          <div class="stat"><div class="stat-v err" id="st-err">0</div><div class="stat-k">Error</div></div>
        </div>
        <div class="prog-wrap"><div class="prog-bar" id="prog-bar"></div></div>
        <div class="meta-line">
          <span id="meta-pct">0% · 1 Tab Aktif</span>
          <span id="meta-speed">Siap</span>
        </div>
        <div class="meta-line" style="color:#94a3b8;margin-top:2px;">
          <span id="meta-detail">Baru: 0 · Sudah G: 0 · Skip C: 0</span>
          <span id="meta-cur">Standby</span>
        </div>
        <div class="chips" id="reason-chips" style="display:none;"></div>
      </div>

      <div class="card card-highlight">
        <label class="lbl">📁 1. Pilih Folder BA Per Perusahaan (Otomatis PDF + Alasan)</label>
        <span class="lbl-sub">Pilih folder <b>BA-Gagal-Bayar-Per-Perusahaan-20261227</b> (cukup sekali di Tab 1). Otomatis memetakan 1 PDF per perusahaan &amp; alasan <b>L (Berlayar)</b> / <b>A (Tidak Ditemukan)</b>.</span>
        <input type="file" id="inp-folder" webkitdirectory directory multiple>
        <div class="file-info" id="folder-info">Belum ada folder dimuat.</div>
      </div>

      <div class="card">
        <div class="small-inline">
          <div>
            <label class="lbl">Keterangan Tambahan (Opsional)</label>
            <input type="text" id="inp-ket" placeholder="Kosongkan atau isi catatan BA">
          </div>
          <div>
            <label class="lbl">Jeda (ms)</label>
            <input type="number" id="inp-delay" min="50" max="5000" step="50" value="250">
          </div>
        </div>
      </div>

      <details class="alt-box" id="alt-single-mode">
        <summary>▸ Mode Alternatif: 1 CSV + 1 PDF Global (opsional)</summary>
        <div class="alt-inner">
          <div>
            <label class="lbl">File CSV Cekpos Aktif (Status A)</label>
            <input type="file" id="inp-csv" accept=".csv,.txt">
            <div class="file-info" id="csv-info">Hanya dipakai jika tidak menggunakan Mode Folder Per Perusahaan.</div>
          </div>
          <div>
            <label class="lbl">1 File PDF Global</label>
            <input type="file" id="inp-pdf" accept="application/pdf,.pdf">
            <div class="file-info" id="pdf-info">Belum ada PDF global.</div>
            <div class="file-warn" id="pdf-warn" style="display:none;"></div>
          </div>
          <div>
            <label class="lbl">Alasan Default (Mode Global saja — Mode Folder otomatis L/A)</label>
            <select id="sel-remark"></select>
          </div>
        </div>
      </details>

      <div class="btn-row">
        <button class="btn btn-test" id="btn-test1" type="button">🧪 Tes 1 Data Dulu</button>
        <button class="btn btn-primary" id="btn-start" type="button">▶ Mulai Tab Ini</button>
      </div>
      <div class="btn-row">
        <button class="btn btn-danger" id="btn-pause" type="button">⏸ Jeda Semua Tab</button>
        <button class="btn btn-sec" id="btn-spawn" type="button">➕ Buka +3 Tab Worker</button>
      </div>
      <div class="btn-row-3">
        <button class="btn btn-sec" id="btn-retry" type="button">↻ Ulangi Error</button>
        <button class="btn btn-sec" id="btn-export" type="button">📥 Log CSV</button>
        <button class="btn btn-sec" id="btn-reset" type="button">🗑 Reset</button>
      </div>

      <div class="log-box" id="log-box"></div>
    </div>
  `;
  shadow.appendChild(panel);
  document.documentElement.appendChild(host);

  const $ = (id) => shadow.getElementById(id);
  $('tab-badge').textContent = IS_AUTO_WORKER ? `Worker ${TAB_ID}` : `Utama ${TAB_ID}`;

  const selRemark = $('sel-remark');
  for (const opt of Core.REMARK_OPTIONS) {
    const o = document.createElement('option');
    o.value = opt.value;
    o.textContent = `${opt.value} — ${opt.label}`;
    selRemark.appendChild(o);
  }
  selRemark.value = 'A';

  function showAlert(kind, msg) {
    const box = $('alert-box');
    box.className = `alert show ${kind}`;
    box.textContent = msg;
  }

  function hideAlert() {
    const box = $('alert-box');
    box.className = 'alert';
    box.textContent = '';
  }

  function addLog(kind, msg) {
    const ts = new Date().toLocaleTimeString('id-ID', { hour12: false });
    local.logs.unshift({ kind, text: `[${ts}] ${msg}` });
    if (local.logs.length > 80) local.logs.length = 80;
    const box = $('log-box');
    box.textContent = '';
    for (const entry of local.logs) {
      const div = document.createElement('div');
      div.className = `log-${entry.kind}`;
      div.textContent = entry.text;
      box.appendChild(div);
    }
  }

  function renderCurrentStatus(text) {
    $('meta-cur').textContent = text;
  }

  function renderPeerInfo() {
    const totalTabs = 1 + local.activePeers.size;
    const runningTabs = (local.running ? 1 : 0) + Array.from(local.activePeers.values()).filter((p) => p.running).length;
    const s = local.summary;
    $('meta-pct').textContent = `${s.pct}% · ${runningTabs}/${totalTabs} Tab Jalan`;

    pruneRateSamples();
    const perMin = local.rateSamples.length;
    if (perMin > 0 && s.remaining > 0) {
      const etaMin = Math.ceil(s.remaining / perMin);
      $('meta-speed').textContent = `${perMin}/mnt · ETA ~${etaMin} mnt`;
    } else if (s.total > 0 && s.remaining === 0) {
      $('meta-speed').textContent = 'Selesai ✓';
    } else {
      $('meta-speed').textContent = local.running ? 'Berjalan…' : local.importing ? 'Memuat PDF…' : 'Siap';
    }

    pill.textContent = `⚡ PGC Gagal Bayar · ${s.completed.toLocaleString('id-ID')}/${s.total.toLocaleString('id-ID')} (${s.pct}%) · ${totalTabs} Tab`;
  }

  async function refreshSummaryUI() {
    const items = await idbGetAllQueue();
    const s = Core.summarizeQueue(items);
    local.summary = s;
    $('st-total').textContent = s.total.toLocaleString('id-ID');
    $('st-done').textContent = s.completed.toLocaleString('id-ID');
    $('st-rem').textContent = s.remaining.toLocaleString('id-ID');
    $('st-err').textContent = s.error.toLocaleString('id-ID');
    $('prog-bar').style.width = `${s.pct}%`;
    $('meta-detail').textContent = `Baru: ${s.done} · Sudah G: ${s.already_gagal} · Skip C: ${s.skip_paid} · Null: ${s.not_found}`;

    const chips = $('reason-chips');
    chips.textContent = '';
    if (s.total > 0 && s.perCompanyCount > 0) {
      chips.style.display = 'flex';
      const c1 = document.createElement('span');
      c1.className = 'chip chip-sea';
      c1.textContent = `⚓ Kode L Berlayar: ${s.maritimeTotal.toLocaleString('id-ID')}`;
      const c2 = document.createElement('span');
      c2.className = 'chip chip-std';
      c2.textContent = `📋 Kode A Tidak Ditemukan: ${s.otherTotal.toLocaleString('id-ID')}`;
      chips.appendChild(c1);
      chips.appendChild(c2);
    } else {
      chips.style.display = 'none';
    }

    renderPeerInfo();
    updateButtonsUI();
  }

  function updateButtonsUI() {
    const ready = isReadyToRun();
    $('btn-test1').disabled = local.running || local.importing || !ready;
    $('btn-start').disabled = local.running || local.importing || !ready;
    $('btn-start').textContent = local.running ? '⏳ Berjalan…' : '▶ Mulai Tab Ini';
    $('btn-retry').disabled = local.running || local.importing || local.summary.error === 0;
    $('btn-reset').disabled = local.running || local.importing;
    $('btn-spawn').disabled = local.importing || !ready;
  }

  async function syncConfigFromDb() {
    const [settings, pdfRec, pauseState, folderMeta, pdfCount] = await Promise.all([
      idbGetConfig('settings'),
      idbGetConfig('pdfFile'),
      idbGetConfig('globalPause'),
      idbGetConfig('folderMeta'),
      idbCountPdfs()
    ]);

    local.storedPdfCount = pdfCount;
    local.folderMeta = folderMeta;

    if (settings) {
      if (settings.remark) selRemark.value = settings.remark;
      if (typeof settings.keterangan === 'string') $('inp-ket').value = settings.keterangan;
      if (settings.delayMs) $('inp-delay').value = String(settings.delayMs);
    }

    if (folderMeta && pdfCount > 0) {
      local.mode = 'folder';
      $('folder-info').textContent =
        `✓ Mode Per Perusahaan siap di semua tab: ${pdfCount.toLocaleString('id-ID')} PDF · ` +
        `${(folderMeta.total || 0).toLocaleString('id-ID')} cekpos ` +
        `(${(folderMeta.maritimeCount || 0).toLocaleString('id-ID')} Berlayar [L], ${(folderMeta.otherCount || 0).toLocaleString('id-ID')} Umum [A]).`;
    } else {
      $('folder-info').textContent = 'Belum ada folder dimuat. Klik "Choose Files / Pilih Folder" lalu pilih folder BA-Gagal-Bayar-Per-Perusahaan-20261227.';
    }

    if (pdfRec && pdfRec.blob) {
      local.cachedPdfBlob = pdfRec.blob;
      local.cachedPdfMeta = { name: pdfRec.name, size: pdfRec.size };
      const kb = (pdfRec.size / 1024).toFixed(1);
      $('pdf-info').textContent = `✓ PDF global tersimpan: ${pdfRec.name} (${kb} KB)`;
      const warnEl = $('pdf-warn');
      if (pdfRec.size > 2 * 1024 * 1024) {
        warnEl.style.display = 'block';
        warnEl.textContent = `⚠ Ukuran PDF ${(pdfRec.size / 1024 / 1024).toFixed(2)} MB (> 2 MB).`;
      } else {
        warnEl.style.display = 'none';
      }
    } else {
      local.cachedPdfBlob = null;
      local.cachedPdfMeta = null;
      $('pdf-info').textContent = 'Belum ada PDF global.';
    }

    if (pauseState && pauseState.paused && pauseState.reason) {
      showAlert('error', pauseState.reason);
    }
  }

  async function persistSettings() {
    const delayMs = Math.max(50, Math.min(5000, parseInt($('inp-delay').value, 10) || 250));
    await idbSetConfig('settings', {
      remark: selRemark.value || 'A',
      keterangan: $('inp-ket').value.trim(),
      delayMs
    });
    broadcast('CONFIG_UPDATED');
  }

  // =========================================================================
  // 6. UI Event Listeners (Zero inline event handlers — CSP-clean)
  // =========================================================================
  function toggleCollapse(force) {
    local.collapsed = typeof force === 'boolean' ? force : !local.collapsed;
    panel.classList.toggle('hidden', local.collapsed);
    pill.classList.toggle('show', local.collapsed);
  }

  $('btn-min').addEventListener('click', () => toggleCollapse(true));
  pill.addEventListener('click', () => toggleCollapse(false));

  if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener((msg) => {
      if (msg && msg.type === 'TOGGLE_PANEL') toggleCollapse();
    });
  }

  // PRIMARY v2.0.0: 1-Click Folder BA Per Perusahaan Loader
  $('inp-folder').addEventListener('change', async (ev) => {
    const files = Array.from(ev.target.files || []);
    if (!files.length) return;
    hideAlert();

    const manifestFile = files.find((f) => f.name.toLowerCase() === 'manifest_gagal_bayar.csv');
    if (!manifestFile) {
      showAlert('error', 'File "manifest_gagal_bayar.csv" tidak ditemukan di folder yang dipilih. Pilih folder BA-Gagal-Bayar-Per-Perusahaan-20261227!');
      ev.target.value = '';
      return;
    }

    const pdfFiles = files.filter((f) => f.name.toLowerCase().endsWith('.pdf'));
    if (!pdfFiles.length) {
      showAlert('error', 'Tidak ditemukan file .pdf di dalam folder tersebut.');
      ev.target.value = '';
      return;
    }

    local.importing = true;
    updateButtonsUI();
    try {
      $('folder-info').textContent = 'Membaca manifest_gagal_bayar.csv…';
      const manifestText = await manifestFile.text();
      const parsed = Core.parseManifestCsv(manifestText);
      if (!parsed.ok) {
        showAlert('error', parsed.message);
        ev.target.value = '';
        return;
      }

      const check = Core.validateFolderPackage(
        parsed.items,
        pdfFiles.map((f) => f.name)
      );
      if (!check.ok) {
        const sample = check.missingPdfs.slice(0, 5).join(', ');
        showAlert(
          'error',
          `Paket folder belum lengkap: ${check.missingPdfs.length} PDF tidak ditemukan (contoh: ${sample}). Pastikan seluruh file folder terpilih.`
        );
        ev.target.value = '';
        return;
      }

      // Build map of ONLY needed PDFs referenced by manifest
      const neededNames = new Set(Object.values(check.resolvedPdfMap));
      const toStore = pdfFiles.filter((f) => neededNames.has(f.name));

      $('folder-info').textContent = `Menyiapkan penyimpanan ${toStore.length.toLocaleString('id-ID')} PDF ke browser…`;
      await idbClearPdfs();

      let stored = 0;
      let totalBytes = 0;
      for (let i = 0; i < toStore.length; i += PDF_BATCH_SIZE) {
        const slice = toStore.slice(i, i + PDF_BATCH_SIZE);
        const batchRecords = [];
        for (const f of slice) {
          const buf = await f.arrayBuffer();
          const blob = new Blob([buf], { type: 'application/pdf' });
          totalBytes += blob.size;
          batchRecords.push({ name: f.name, blob, size: blob.size });
        }
        await idbPutPdfBatch(batchRecords);
        stored += batchRecords.length;
        $('folder-info').textContent = `Menyimpan PDF ke browser: ${stored.toLocaleString('id-ID')} / ${toStore.length.toLocaleString('id-ID')} (${(totalBytes / 1024 / 1024).toFixed(1)} MB)…`;
        await nextFrame();
      }

      $('folder-info').textContent = 'Menyimpan antrean cekpos ke IndexedDB…';
      const mergeRes = await importManifestItemsMerge(parsed.items, check.resolvedPdfMap);

      const meta = {
        total: parsed.stats.total,
        uniqueCompanies: parsed.stats.uniqueCompanies,
        uniquePdfs: stored,
        maritimeCount: parsed.stats.maritimeCount,
        otherCount: parsed.stats.otherCount,
        totalBytes,
        loadedAt: Date.now()
      };
      await idbSetConfig('folderMeta', meta);
      await idbSetConfig('globalPause', { paused: false, reason: '', at: Date.now() });

      local.pdfLru.clear();
      broadcast('QUEUE_UPDATED');
      await syncConfigFromDb();
      await refreshSummaryUI();

      const prunedNote = mergeRes.prunedStale ? ` · ${mergeRes.prunedStale} antrean lama dibersihkan` : '';
      addLog(
        'ok',
        `Folder BA dimuat: ${stored.toLocaleString('id-ID')} PDF (${(totalBytes / 1024 / 1024).toFixed(1)} MB) · ${parsed.stats.total.toLocaleString('id-ID')} cekpos (${parsed.stats.maritimeCount} Kode L, ${parsed.stats.otherCount} Kode A)${prunedNote}`
      );
      showAlert(
        'ok',
        `✓ Siap! ${stored.toLocaleString('id-ID')} PDF perusahaan & ${parsed.stats.total.toLocaleString('id-ID')} cekpos otomatis tersimpan di semua tab (${parsed.stats.maritimeCount} Pelayaran [L] · ${parsed.stats.otherCount} Umum [A]).`
      );
    } catch (err) {
      showAlert('error', `Gagal memuat folder BA: ${err?.message || err}`);
      addLog('err', `Gagal memuat folder BA: ${err?.message || err}`);
    } finally {
      local.importing = false;
      updateButtonsUI();
    }
  });

  // ALTERNATIVE: Single CSV + Single PDF Mode
  $('inp-csv').addEventListener('change', async (ev) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    hideAlert();
    try {
      const text = await file.text();
      const parsed = Core.parseVoucherInput(text);
      if (!parsed.ok) {
        showAlert('error', parsed.message);
        ev.target.value = '';
        return;
      }
      const res = await importVouchersMerge(parsed.vouchers);
      broadcast('QUEUE_UPDATED');
      await refreshSummaryUI();
      const extra = parsed.skippedNonActive ? ` (${parsed.skippedNonActive} baris non-aktif dilewati)` : '';
      addLog('ok', `CSV Global dimuat: +${res.added.toLocaleString('id-ID')} baru, ${res.kept.toLocaleString('id-ID')} sudah ada${extra}`);
      showAlert('ok', `✓ ${res.total.toLocaleString('id-ID')} cekpos siap diproses (Mode 1 PDF Global).`);
    } catch (err) {
      showAlert('error', `Gagal membaca file CSV: ${err.message}`);
    }
  });

  $('inp-pdf').addEventListener('change', async (ev) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    hideAlert();
    if (!file.name.toLowerCase().endsWith('.pdf') && file.type !== 'application/pdf') {
      showAlert('error', 'Lampiran harus berupa file PDF (.pdf).');
      ev.target.value = '';
      return;
    }
    try {
      const buf = await file.arrayBuffer();
      const blob = new Blob([buf], { type: 'application/pdf' });
      const safeName = Core.sanitizeFilename(file.name);
      await idbSetConfig('pdfFile', { blob, name: safeName, size: blob.size });
      local.cachedPdfBlob = blob;
      local.cachedPdfMeta = { name: safeName, size: blob.size };
      broadcast('CONFIG_UPDATED');
      await syncConfigFromDb();
      updateButtonsUI();
      addLog('ok', `PDF Global disimpan (${(blob.size / 1024).toFixed(1)} KB).`);
    } catch (err) {
      showAlert('error', `Gagal menyimpan PDF: ${err.message}`);
    }
  });

  selRemark.addEventListener('change', persistSettings);
  $('inp-ket').addEventListener('change', persistSettings);
  $('inp-delay').addEventListener('change', persistSettings);

  $('btn-test1').addEventListener('click', () => startWorkerLoop({ singleTest: true }));
  $('btn-start').addEventListener('click', () => startWorkerLoop({ singleTest: false }));

  $('btn-pause').addEventListener('click', async () => {
    await triggerGlobalPause(`Dijeda manual dari ${TAB_ID}. Klik "Mulai Tab Ini" untuk melanjutkan.`);
    addLog('warn', 'Semua tab dijeda oleh pengguna.');
  });

  $('btn-spawn').addEventListener('click', async () => {
    const countStr = window.prompt('Buka berapa tab worker tambahan? (1–6 tab disarankan agar server PGC stabil)', '3');
    const count = Math.max(1, Math.min(8, parseInt(countStr || '0', 10) || 0));
    if (!count) return;

    if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.sendMessage) {
      chrome.runtime.sendMessage(
        { type: 'OPEN_WORKER_TABS', count, origin: ORIGIN, autoRun: local.running },
        (resp) => {
          if (resp && resp.ok) {
            addLog('info', `Membuka ${resp.count} tab worker baru (otomatis berbagi antrean & PDF per perusahaan).`);
          } else {
            showAlert('error', `Gagal membuka tab: ${resp?.error || 'unknown'}`);
          }
        }
      );
    } else {
      const url = `${ORIGIN}/change_status?gb_worker=1&gb_autorun=${local.running ? '1' : '0'}`;
      let opened = 0;
      for (let i = 0; i < count; i++) {
        const w = window.open(url, '_blank');
        if (w) opened++;
      }
      if (opened === 0) {
        showAlert('error', 'Popup diblokir browser. Izinkan popup untuk situs ini atau buka tab /change_status secara manual lalu klik "Mulai Tab Ini".');
      } else {
        addLog('info', `Membuka ${opened} tab worker baru.`);
      }
    }
  });

  $('btn-retry').addEventListener('click', async () => {
    const n = await requeueErrorItems();
    broadcast('QUEUE_UPDATED');
    await refreshSummaryUI();
    addLog('info', `${n} item error dimasukkan ulang ke antrean.`);
  });

  $('btn-export').addEventListener('click', async () => {
    const items = await idbGetAllQueue();
    if (!items.length) {
      showAlert('error', 'Belum ada data antrean untuk diekspor.');
      return;
    }
    const csv = Core.buildAuditCsv(items);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Log-Gagal-Bayar-PGC-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    addLog('info', `Log hasil (${items.length.toLocaleString('id-ID')} baris) berhasil diunduh.`);
  });

  $('btn-reset').addEventListener('click', async () => {
    if (!window.confirm('Reset seluruh antrean & cache PDF lokal di browser ini? (Data yang sudah masuk di server PGC tidak terhapus.)')) {
      return;
    }
    await clearAllQueue();
    await idbClearPdfs();
    await idbSetConfig('folderMeta', null);
    await idbSetConfig('pdfFile', null);
    await idbSetConfig('globalPause', { paused: false, reason: '', at: Date.now() });
    local.cachedPdfBlob = null;
    local.cachedPdfMeta = null;
    hideAlert();
    broadcast('QUEUE_UPDATED');
    await syncConfigFromDb();
    await refreshSummaryUI();
    addLog('warn', 'Antrean & cache PDF lokal di-reset.');
  });

  // =========================================================================
  // 7. Bootstrap
  // =========================================================================
  (async function init() {
    local.csrfToken = readDomCsrf();
    await syncConfigFromDb();
    await refreshSummaryUI();
    broadcast('HEARTBEAT', { running: false, current: '' });
    addLog('info', `Panel v${APP_VERSION} siap (${TAB_ID}). CSRF: ${local.csrfToken ? 'terdeteksi ✓' : 'auto-fetch'}`);

    if (IS_AUTO_WORKER && WANT_AUTO_RUN && local.summary.remaining > 0 && isReadyToRun()) {
      addLog('info', 'Mode worker otomatis aktif — mulai memproses antrean…');
      await sleep(800 + Math.floor(Math.random() * 600));
      startWorkerLoop({ singleTest: false });
    }
  })();
})();
