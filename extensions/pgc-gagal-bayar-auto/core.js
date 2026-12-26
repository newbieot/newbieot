/* eslint-disable no-var */
/**
 * Pure core logic for PGC Gagal Bayar Auto-Runner (KCU Batam 29400).
 * Shared by Chrome Extension, Userscript, and Node unit tests.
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
    { value: 'L', label: 'BSU-Pekerja Sedang Berlayar' },
    { value: 'O', label: 'BSU-Meninggal Dunia' },
    { value: 'P', label: 'BSU-Nomor Handphone Tidak Valid' }
  ];

  const VOUCHER_REGEX = /\bBGU\d{15,20}\b/gi;

  function sanitizeFilename(name) {
    const base = String(name || 'BA_Gagal_Bayar_BSU_2026.pdf')
      .replace(/[^\w.-]+/g, '_')
      .replace(/_+/g, '_')
      .replace(/^_+|_+$/g, '');
    return base.toLowerCase().endsWith('.pdf') ? base : `${base || 'BA_Gagal_Bayar'}.pdf`;
  }

  /**
   * Parses PGC reconcile pipe-delimited CSV, comma CSV, or plain voucher text.
   * Rejects files that contain exclusively Status 'C' (already paid) rows so users
   * cannot accidentally load the paid reconcile CSV instead of the active (Status 'A') CSV.
   */
  function parseVoucherInput(rawText) {
    const text = String(rawText || '').replace(/^\uFEFF/, '');
    const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
    if (!lines.length) {
      return { ok: false, error: 'EMPTY_FILE', message: 'File atau teks kosong.', vouchers: [] };
    }

    // Detect PGC pipe-delimited reconcile CSV: No|"Nomor Cekpos"|...|Status|...
    const header = lines[0];
    const isPgcPipe = header.includes('|') && /nomor\s*cekpos/i.test(header);
    if (isPgcPipe) {
      const headerCols = header.split('|').map((c) => c.replace(/^"|"$/g, '').trim().toLowerCase());
      const idxVoucher = headerCols.findIndex((c) => c.includes('nomor cekpos') || c.includes('voucher'));
      const idxStatus = headerCols.findIndex((c) => c === 'status');

      if (idxVoucher >= 0) {
        const seen = new Set();
        const activeVouchers = [];
        const statusCounts = {};
        for (let i = 1; i < lines.length; i++) {
          const cols = lines[i].split('|').map((c) => c.replace(/^"|"$/g, '').trim());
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
            message: `File ini berisi data yang SUDAH GAGAL BAYAR (Status G). Pilih file cekpos aktif (Status A)!`,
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
    // Prefer token inside #modal-create-change_status if present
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
        message: 'Ukuran file PDF terlalu besar ditolak server (HTTP 413). Gunakan PDF ringan 1 halaman (< 1 MB)!'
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
      let msg = `Validasi server ditolak (HTTP 422)`;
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

    // 2xx/3xx response — inspect JSON or HTML for embedded Laravel error messages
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
    // Match inside table cell or link to avoid false positives from search input value="..."
    const tdRegex = new RegExp(`<td[^>]*>[\\s\\S]{0,120}${up}[\\s\\S]{0,120}<\\/td>`, 'i');
    return tdRegex.test(s) || s.includes(`${up}_UNPAID`);
  }

  /**
   * Pure queue claim selector (testable in Node; executed inside navigator.locks in browser).
   * Picks the first 'pending' item, or reclaims a 'claimed' item whose lease expired.
   */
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
      error: 0
    };
    for (const it of items) {
      if (Object.prototype.hasOwnProperty.call(counts, it.status)) {
        counts[it.status]++;
      }
    }
    counts.completed = counts.done + counts.already_gagal + counts.skip_paid + counts.not_found;
    counts.remaining = counts.pending + counts.claimed;
    counts.pct = counts.total > 0 ? Math.round((counts.completed / counts.total) * 1000) / 10 : 0;
    return counts;
  }

  function buildAuditCsv(items) {
    const escape = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const header = ['No', 'Nomor Cekpos', 'Status Proses', 'Status Server', 'HTTP', 'Percobaan', 'Tab', 'Waktu Update', 'Keterangan'];
    const lines = [header.map(escape).join(',')];
    items.forEach((it, idx) => {
      lines.push(
        [
          idx + 1,
          it.voucher,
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
    sanitizeFilename,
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
