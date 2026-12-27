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
