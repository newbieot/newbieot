// ==UserScript==
// @name         Parlamentum Helper — Hitung Hasil, Untung, Serangan & Terjemah Chat
// @namespace    https://posnew.com/tools
// @version      1.10.0
// @description  Alat bantu real-time untuk Parlamentum.org (Bahasa Indonesia simpel & jelas): hitung hasil Besi & Senjata T1 + batas aman Minuman Energi (margin ≥20%), penasihat harga & strategi antrian Pasar Global (termasuk pajak impor >0% & WTO), monitor EXP upgrade pabrik, jadwal latihan & tidur WIB (.ics anti-bangun saat tidur + pengingat bunyi), kalkulator serangan, terjemahan 1-klik artikel pers (Alt+T), chat & DM (/messages).
// @author       Ikhsan Radiansyah (PosNew Hub)
// @match        https://parlamentum.org/*
// @downloadURL  https://posnew.com/Parlamentum-Helper.user.js
// @updateURL    https://posnew.com/Parlamentum-Helper.user.js
// @run-at       document-start
// @grant        GM_xmlhttpRequest
// @grant        GM.xmlHttpRequest
// @grant        unsafeWindow
// @connect      translate.googleapis.com
// @connect      api.mymemory.translated.net
// @noframes
// ==/UserScript==
/* eslint-disable no-var */
/**
 * Parlamentum Helper v1.3.0
 * - 100% READ-ONLY untuk mekanik game: tidak pernah mengirim aksi mutasi game.
 * - 100% DINAMIS: membaca stats, pabrik, konvoi, bonus kota/wilayah, pajak negara,
 *   dan harga pasar secara live dari API parlamentum.org.
 * - UI sederhana dengan Bahasa Indonesia sehari-hari tanpa singkatan membingungkan.
 * - Terjemahan chat & DM (/messages): otomatis menerjemahkan pesan asing (non-ID/EN) +
 *   toolbar ketik Indonesia -> Turki / Spanyol / Inggris (Alt+T).
 */
(function (root, factory) {
  const core = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = core;
  }
  if (root) {
    root.ParlamentumHelperCore = core;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const TIER_MFG_MULT = { T1: 1.0, T2: 0.8, T3: 0.65, T4: 0.5, T5: 0.4 };
  const TIER_COMBAT_MULT = { T1: 1.0, T2: 1.5, T3: 2.0, T4: 2.5, T5: 3.0 };
  const TIER_RAW_NEEDED_STD = { T1: 10, T2: 20, T3: 35, T4: 60, T5: 100 };
  const TIER_RAW_NEEDED_TICKET = { T1: 25, T2: 50, T3: 90, T4: 150, T5: 250 };
  const COMBAT_XP_WEAPON = { T1: 20, T2: 22.5, T3: 25, T4: 27.5, T5: 30 };
  const COMBAT_XP_HEAVY = { T1: 22, T2: 24.75, T3: 27.5, T4: 30.25, T5: 33 };
  const TIERS = ['T1', 'T2', 'T3', 'T4', 'T5'];

  const TRANSLATE_LANGS = [
    { code: 'tr', short: 'TR', name: 'Turki (Türkçe)' },
    { code: 'es', short: 'ES', name: 'Spanyol (Español)' },
    { code: 'en', short: 'EN', name: 'Inggris (English)' },
    { code: 'ru', short: 'RU', name: 'Rusia (Русский)' },
    { code: 'de', short: 'DE', name: 'Jerman (Deutsch)' },
    { code: 'fr', short: 'FR', name: 'Prancis (Français)' },
    { code: 'pt', short: 'PT', name: 'Portugis (Português)' },
    { code: 'it', short: 'IT', name: 'Italia (Italiano)' },
    { code: 'zh-CN', short: 'ZH', name: 'Mandarin (中文)' },
    { code: 'th', short: 'TH', name: 'Thailand (ไทย)' },
    { code: 'ko', short: 'KO', name: 'Korea (한국어)' },
    { code: 'id', short: 'ID', name: 'Indonesia' }
  ];

  const ITEM_LABELS = {
    IRON_RAW: 'Besi Mentah',
    WHEAT_RAW: 'Gandum',
    OIL_RAW: 'Minyak Mentah',
    ALUMINUM_RAW: 'Aluminium Mentah',
    URANIUM_RAW: 'Uranium Mentah',
    DIAMOND_RAW: 'Berlian Mentah',
    WEAPON: 'Senjata',
    FOOD: 'Makanan',
    TICKET: 'Tiket',
    SHIP: 'Kapal',
    DRONE: 'Drone',
    ENERGY_DRINK: 'Minuman Energi'
  };

  function toNum(v, fallback = 0) {
    if (v === null || v === undefined || v === '') return fallback;
    const n = Number(v);
    return Number.isFinite(n) ? n : fallback;
  }

  function centiToGold(v, fallback = 0) {
    const n = toNum(v, NaN);
    return Number.isFinite(n) ? n / 100 : fallback;
  }

  function bpsToRate(bps, fallback = 0) {
    const n = toNum(bps, NaN);
    return Number.isFinite(n) ? Math.max(0, n) / 10000 : fallback;
  }

  function ceilCent(gold) {
    if (!Number.isFinite(gold) || gold <= 0) return 0;
    return Math.ceil(gold * 100 - 1e-9) / 100;
  }

  function floorCent(gold) {
    if (!Number.isFinite(gold) || gold <= 0) return 0;
    return Math.floor(gold * 100 + 1e-9) / 100;
  }

  function roundCent(gold) {
    if (!Number.isFinite(gold)) return 0;
    return Math.round(gold * 100) / 100;
  }

  function itemDisplayName(itemType, tier) {
    const base = ITEM_LABELS[itemType] || String(itemType || 'Barang').replace(/_/g, ' ');
    if (!tier || String(itemType || '').endsWith('_RAW')) return base;
    return `${base} ${tier}`;
  }

  function getRawInputForProduct(product, tier) {
    const t = TIERS.includes(tier) ? tier : 'T1';
    if (product === 'WEAPON') return { rawItem: 'IRON_RAW', unitsPerOutput: TIER_RAW_NEEDED_STD[t] };
    if (product === 'FOOD') return { rawItem: 'WHEAT_RAW', unitsPerOutput: TIER_RAW_NEEDED_STD[t] };
    if (product === 'TICKET') return { rawItem: 'OIL_RAW', unitsPerOutput: TIER_RAW_NEEDED_TICKET[t] };
    return { rawItem: 'IRON_RAW', unitsPerOutput: TIER_RAW_NEEDED_STD[t] };
  }

  function normalizeResourceKey(s) {
    return String(s || '').toUpperCase().replace(/_RAW$/, '').trim();
  }

  function isCompanyRaw(company) {
    if (!company) return false;
    const t = String(company.type || company.kind || '').toUpperCase();
    if (t === 'RAW' || t === 'RESOURCE' || t === 'EXTRACTION') return true;
    return String(company.produces || '').toUpperCase().endsWith('_RAW');
  }

  function calcCompanyStorageCap(isRaw, level) {
    const lv = Math.max(1, toNum(level, 1));
    if (isRaw) return { outputCap: 2000 * lv, rawCap: 0 };
    return { outputCap: 3000 * lv, rawCap: 18000 * lv };
  }

  // ===== 0. LANGUAGE HELPERS FOR CHAT TRANSLATION =====
  function shouldConsiderForAutoTranslate(text) {
    const clean = String(text || '')
      .replace(/https?:\/\/\S+/gi, ' ')
      .replace(/@[A-Za-z0-9_[\]-]+/g, ' ')
      .replace(/[\d\s.,!?;:'"()[\]{}\-_/\\+*=#$%^&|~`<>]+/g, ' ')
      .trim();
    const letters = clean.match(/\p{L}/gu);
    return Boolean(letters && letters.length >= 2);
  }

  function normalizeLangCode(code) {
    const c = String(code || '').toLowerCase().trim();
    if (!c) return '';
    if (c === 'zh-cn' || c === 'zh-tw' || c === 'zh') return 'zh-CN';
    if (c.startsWith('id') || c === 'in') return 'id';
    if (c.startsWith('ms')) return 'ms';
    if (c.startsWith('en')) return 'en';
    if (c.startsWith('tr')) return 'tr';
    if (c.startsWith('es')) return 'es';
    return c.split('-')[0];
  }

  const ID_FAMILY_LANGS = new Set([
    'id', 'ms', 'iba', 'jv', 'su', 'min', 'bjn', 'ban', 'ace', 'bug', 'mak', 'mad', 'bbc', 'bts', 'btx'
  ]);

  function isSkippedAutoLang(detectedLang, skipMode) {
    const norm = normalizeLangCode(detectedLang);
    if (!norm) return true;
    if (skipMode === 'none') return norm === 'id';
    if (skipMode === 'id_only') return ID_FAMILY_LANGS.has(norm);
    return ID_FAMILY_LANGS.has(norm) || norm === 'en';
  }

  function isTranslationTooSimilar(original, translated) {
    const a = String(original || '').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').trim().split(/\s+/).filter(Boolean);
    const b = String(translated || '').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').trim().split(/\s+/).filter(Boolean);
    if (a.length === 0 || b.length === 0) return true;
    if (a.join(' ') === b.join(' ')) return true;
    const setB = new Set(b);
    let overlap = 0;
    for (const w of a) if (setB.has(w)) overlap++;
    return overlap / Math.max(a.length, b.length) >= 0.78;
  }

  const LANG_NAMES_ID = {
    id: 'Indonesia',
    en: 'Inggris',
    tr: 'Turki',
    es: 'Spanyol',
    ru: 'Rusia',
    de: 'Jerman',
    fr: 'Prancis',
    pt: 'Portugis',
    it: 'Italia',
    'zh-CN': 'Mandarin',
    th: 'Thailand',
    ko: 'Korea',
    ja: 'Jepang',
    ar: 'Arab',
    pl: 'Polandia',
    uk: 'Ukraina',
    nl: 'Belanda',
    el: 'Yunani',
    vi: 'Vietnam',
    ms: 'Melayu',
    ro: 'Rumania',
    hu: 'Hungaria',
    cs: 'Ceko',
    sv: 'Swedia',
    fi: 'Finlandia',
    bg: 'Bulgaria',
    sr: 'Serbia',
    hr: 'Kroasia',
    fa: 'Persia',
    he: 'Ibrani',
    hi: 'Hindi'
  };

  function langShortLabel(code) {
    const norm = normalizeLangCode(code);
    const found = TRANSLATE_LANGS.find((l) => l.code.toLowerCase() === norm.toLowerCase());
    return found ? found.short : (norm || '?').toUpperCase();
  }

  function langFullNameId(code) {
    const norm = normalizeLangCode(code);
    if (!norm) return 'Tidak diketahui';
    return LANG_NAMES_ID[norm] || LANG_NAMES_ID[norm.toLowerCase()] || norm.toUpperCase();
  }

  function splitTextForTranslation(text, maxLen = 1100) {
    const clean = String(text || '').trim();
    if (!clean) return [];
    if (clean.length <= maxLen) return [clean];

    const chunks = [];
    let rest = clean;
    while (rest.length > maxLen) {
      let cut = -1;
      const slice = rest.slice(0, maxLen);
      // Prefer newline, then sentence boundary, then space
      const nl = slice.lastIndexOf('\n');
      if (nl > maxLen * 0.4) cut = nl + 1;
      if (cut < 0) {
        const sent = Math.max(slice.lastIndexOf('. '), slice.lastIndexOf('! '), slice.lastIndexOf('? '));
        if (sent > maxLen * 0.35) cut = sent + 2;
      }
      if (cut < 0) {
        const sp = slice.lastIndexOf(' ');
        if (sp > maxLen * 0.3) cut = sp + 1;
      }
      if (cut < 0) cut = maxLen;
      chunks.push(rest.slice(0, cut).trim());
      rest = rest.slice(cut).trim();
    }
    if (rest) chunks.push(rest);
    return chunks;
  }

  function splitMarkdownLinePrefix(line) {
    const raw = String(line ?? '');
    const trimmed = raw.trim();
    // Lines that must remain untouched (blank, rules, directives, pure image/link lines)
    if (
      !trimmed ||
      /^-{3,}$/.test(trimmed) ||
      /^\*{3,}$/.test(trimmed) ||
      /^:{2,}/.test(trimmed) ||
      /^!\[[^\]]*\]\([^)]+\)$/.test(trimmed) ||
      /^https?:\/\/\S+$/.test(trimmed) ||
      /^\|[\s:|-]+\|$/.test(trimmed)
    ) {
      return { skip: true, prefix: raw, body: '' };
    }
    const m = raw.match(/^(\s*(?:#{1,6}\s+|>\s+|[-*+]\s+|\d+\.\s+))(.*)$/);
    if (m) return { skip: false, prefix: m[1], body: m[2] };
    return { skip: false, prefix: '', body: raw };
  }

  // ===== 1. FORMULA KELELAHAN / LEMBUR =====
  function getFatigueParams(isPremium) {
    return isPremium
      ? { threshold: 12500, scale: 6250 }
      : { threshold: 10000, scale: 5000 };
  }

  function effectiveEnergyCumulative(totalEnergy, threshold, scale) {
    const e = Math.max(0, toNum(totalEnergy, 0));
    const f = Math.max(1, toNum(threshold, 12500));
    const k = Math.max(1, toNum(scale, 6250));
    if (e <= f) return e;
    return f + k * Math.log(1 + (e - f) / k);
  }

  function effectiveEnergyDelta(startEnergyToday, addEnergy, threshold, scale) {
    const s = Math.max(0, toNum(startEnergyToday, 0));
    const d = Math.max(0, toNum(addEnergy, 0));
    if (d <= 0) return 0;
    return (
      effectiveEnergyCumulative(s + d, threshold, scale) -
      effectiveEnergyCumulative(s, threshold, scale)
    );
  }

  function marginalEfficiencyAt(totalEnergy, threshold, scale) {
    const e = Math.max(0, toNum(totalEnergy, 0));
    const f = Math.max(1, toNum(threshold, 12500));
    const k = Math.max(1, toNum(scale, 6250));
    if (e <= f) return 1;
    return k / (k + (e - f));
  }

  // ===== 2. FORMULA PRODUKSI =====
  function calcSkillMultiplier(economySkill, education, level) {
    const eco = Math.max(0, toNum(economySkill, 0));
    const edu = Math.max(0, toNum(education, 0));
    const lv = Math.max(1, toNum(level, 1));
    const b = 0.02 * eco + 0.015 * edu + 0.005 * (lv - 1);
    return { b, multiplier: 1 + (99 * b) / (99 + b) };
  }

  function calcCompanyMultiplier(isRaw, companyLevel, tier) {
    const lv = Math.max(1, toNum(companyLevel, 1));
    if (isRaw) return 1 + 0.01 * (lv - 1);
    const tierMult = TIER_MFG_MULT[tier] ?? 1.0;
    return tierMult * (1 + 0.02 * (lv - 1));
  }

  function calcCrownMultiplier(cityRank) {
    const r = toNum(cityRank, 0);
    if (r === 1) return 1.3;
    if (r === 2) return 1.2;
    if (r === 3) return 1.1;
    return 1.0;
  }

  function calcProductionRate(params) {
    const isRaw = Boolean(params.isRaw);
    const { b, multiplier: mSkill } = calcSkillMultiplier(
      params.economySkill,
      params.education,
      params.level
    );
    const mCompany = calcCompanyMultiplier(isRaw, params.companyLevel, params.tier || 'T1');
    const bRegion = isRaw ? Math.max(0, toNum(params.resourceBonusPct, 0)) : 0;
    const regionResMult = 1 + bRegion / 100;
    const u0 = 2 * mSkill * mCompany * regionResMult;

    const indIdx = Math.max(0, toNum(params.industryIdx, 0));
    const elecIdx = Math.max(0, toNum(params.electricityIdx, 0));
    const crown = toNum(params.crown, 1);
    const ideologyInd = params.isSocialism ? 0.15 : 0;
    const convoyInd = Math.max(0, Math.min(0.1, toNum(params.convoyWorkshopPct, 0) / 100));
    const mIndustry = 1 + 0.25 * (indIdx / 10) * (elecIdx / 10) * crown + ideologyInd + convoyInd;

    const mCrowd = Math.max(0.5, Math.min(1, toNum(params.mCrowd, 1)));
    const mPioneer = Math.max(1, Math.min(1.1, toNum(params.mPioneer, 1)));
    const mCapital = params.capitalLost ? 0.9 : 1.0;
    const yRaw = isRaw ? 0.9 : 1.0;

    const u = Math.max(1, u0 * mIndustry * mCrowd * mPioneer * yRaw);
    const rawTaxRate = isRaw ? Math.max(0, Math.min(1, toNum(params.productionTaxRate, 0))) : 0;
    const isOwner = params.isOwner !== false;
    const shareRate = isOwner ? 1 : Math.max(0, Math.min(1, toNum(params.productionShareRate, 1)));

    const grossPer10E = u * mCapital;
    const estNetPer1E = (u * mCapital / 10) * (isOwner ? (1 - rawTaxRate) : Math.min(shareRate, 1 - rawTaxRate));

    return {
      b,
      mSkill,
      mCompany,
      bRegion,
      regionResMult,
      u0,
      mIndustry,
      ideologyInd,
      convoyInd,
      mCrowd,
      mPioneer,
      mCapital,
      yRaw,
      u,
      rawTaxRate,
      grossPer10E,
      estNetPer1E
    };
  }

  function simulateWorkSession(opts) {
    const startE = Math.max(0, toNum(opts.startEnergyToday, 0));
    const addE = Math.max(0, toNum(opts.addEnergy, 0));
    const shiftSize = Math.max(10, toNum(opts.shiftSize, 300));
    const threshold = Math.max(1, toNum(opts.threshold, 12500));
    const scale = Math.max(1, toNum(opts.scale, 6250));
    const u = Math.max(1, toNum(opts.u, 1));
    const mCapital = toNum(opts.mCapital, 1);
    const isRaw = Boolean(opts.isRaw);
    const rawTaxRate = isRaw ? Math.max(0, Math.min(1, toNum(opts.productionTaxRate, 0))) : 0;
    const isOwner = opts.isOwner !== false;
    const shareRate = isOwner ? 1 : Math.max(0, Math.min(1, toNum(opts.productionShareRate, 1)));
    const playerLevel = Math.max(1, toNum(opts.level, 50));

    let remaining = addE;
    let curE = startE;
    let shifts = 0;
    let grossUnits = 0;
    let taxUnits = 0;
    let netUnits = 0;
    let noFatigueNetUnits = 0;
    let totalEffectiveE = 0;
    let normalEnergyUsed = 0;
    let overtimeEnergyUsed = 0;

    while (remaining > 1e-6) {
      const eShift = Math.min(remaining, shiftSize);
      const dEeff = effectiveEnergyDelta(curE, eShift, threshold, scale);
      const shiftGross = Math.floor((dEeff * u * mCapital) / 10);
      const shiftTax = isRaw ? Math.floor(shiftGross * rawTaxRate) : 0;
      const afterTax = Math.max(0, shiftGross - shiftTax);
      const shiftNet = isOwner ? afterTax : Math.min(Math.floor(shiftGross * shareRate), afterTax);

      const idealGross = Math.floor((eShift * u * mCapital) / 10);
      const idealTax = isRaw ? Math.floor(idealGross * rawTaxRate) : 0;
      const idealAfterTax = Math.max(0, idealGross - idealTax);
      const idealNet = isOwner ? idealAfterTax : Math.min(Math.floor(idealGross * shareRate), idealAfterTax);

      if (curE + eShift <= threshold) {
        normalEnergyUsed += eShift;
      } else if (curE >= threshold) {
        overtimeEnergyUsed += eShift;
      } else {
        const normPart = threshold - curE;
        normalEnergyUsed += normPart;
        overtimeEnergyUsed += eShift - normPart;
      }

      grossUnits += shiftGross;
      taxUnits += shiftTax;
      netUnits += shiftNet;
      noFatigueNetUnits += idealNet;
      totalEffectiveE += dEeff;
      curE += eShift;
      remaining -= eShift;
      shifts += 1;
    }

    const endE = startE + addE;
    const avgEfficiency = addE > 0 ? totalEffectiveE / addE : 1;
    const endMarginalEfficiency = marginalEfficiencyAt(endE, threshold, scale);
    const startMarginalEfficiency = marginalEfficiencyAt(startE, threshold, scale);
    const lostToOvertime = Math.max(0, noFatigueNetUnits - netUnits);
    const xpPer10 = playerLevel <= 15 ? 4 : 2;
    const workXp = Math.floor(addE / 10) * xpPer10;

    return {
      startEnergyToday: startE,
      addEnergy: addE,
      endEnergyToday: endE,
      shifts,
      normalEnergyUsed,
      overtimeEnergyUsed,
      totalEffectiveE,
      avgEfficiency,
      startMarginalEfficiency,
      endMarginalEfficiency,
      grossUnits,
      taxUnits,
      netUnits,
      noFatigueNetUnits,
      lostToOvertime,
      workXp
    };
  }

  function calcMoneyTaxGold(grossGold, taxRate) {
    const g = Math.max(0, toNum(grossGold, 0));
    const r = Math.max(0, toNum(taxRate, 0));
    if (g <= 0 || r <= 0) return 0;
    const taxCenti = Math.floor(g * 100 * r + 1e-9);
    return Math.max(1, taxCenti) / 100;
  }

  function calcGlobalSellProceeds(units, pricePerUnitGold, exportTaxRate) {
    const qty = Math.max(0, toNum(units, 0));
    const price = Math.max(0, toNum(pricePerUnitGold, 0));
    const grossGold = qty * price;
    const taxGold = calcMoneyTaxGold(grossGold, exportTaxRate);
    const netGold = Math.max(0, grossGold - taxGold);
    return { grossGold, taxGold, netGold, effectiveNetPerUnit: qty > 0 ? netGold / qty : 0 };
  }

  function calcMarginPct(profit, netRevenue) {
    if (!Number.isFinite(profit) || !Number.isFinite(netRevenue) || netRevenue <= 0) return 0;
    return (profit / netRevenue) * 100;
  }

  function calcRoiPct(profit, cost) {
    if (!Number.isFinite(profit) || !Number.isFinite(cost) || cost <= 0) return 0;
    return (profit / cost) * 100;
  }

  function calcOvertimeBreakEvenEnergy(revPer1EAt100, edCostGold, threshold, scale) {
    const rev = toNum(revPer1EAt100, 0);
    const cost = toNum(edCostGold, 0.1);
    if (cost <= 0) return Infinity;
    if (rev <= cost) return 0;
    const f = Math.max(1, toNum(threshold, 12500));
    const k = Math.max(1, toNum(scale, 6250));
    return Math.floor(f + k * (rev / cost - 1));
  }

  /**
   * Computes max daily energy E such that marginal shift profit margin stays >= minMarginPct%.
   * At energy E > F: rev(E) = rev100 * K / (K + E - F) >= cost / (1 - m)
   * => E_stop(m) = F + K * (rev100 * (1 - m) / cost - 1)
   */
  function calcOvertimeMarginEnergy(revPer1EAt100, edCostGold, minMarginPct, threshold, scale) {
    const rev = toNum(revPer1EAt100, 0);
    const cost = toNum(edCostGold, 0.1);
    const m = Math.max(0, Math.min(0.95, toNum(minMarginPct, 20) / 100));
    if (cost <= 0) return Infinity;
    const reqRev = cost / (1 - m);
    if (rev < reqRev) return 0;
    const f = Math.max(1, toNum(threshold, 12500));
    const k = Math.max(1, toNum(scale, 6250));
    return Math.floor(f + k * (rev / reqRev - 1));
  }

  /**
   * Builds RFC 5545 .ics calendar content for training completion & scheduled clicks
   * with 2-minute early & on-time VALARM reminders.
   */
  function buildTrainingIcsCalendar(events) {
    const pad2 = (n) => String(n).padStart(2, '0');
    const fmtUtc = (ms) => {
      const d = new Date(ms);
      return (
        d.getUTCFullYear() +
        pad2(d.getUTCMonth() + 1) +
        pad2(d.getUTCDate()) +
        'T' +
        pad2(d.getUTCHours()) +
        pad2(d.getUTCMinutes()) +
        pad2(d.getUTCSeconds()) +
        'Z'
      );
    };
    const escIcs = (s) =>
      String(s || '')
        .replace(/\\/g, '\\\\')
        .replace(/;/g, '\\;')
        .replace(/,/g, '\\,')
        .replace(/\r?\n/g, '\\n');
    const stamp = fmtUtc(Date.now());
    const lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Parlamentum Helper//Training Schedule//ID',
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH'
    ];
    const list = Array.isArray(events) ? events : [];
    for (let i = 0; i < list.length; i++) {
      const ev = list[i];
      if (!ev || !Number.isFinite(ev.startMs)) continue;
      const endMs = Number.isFinite(ev.endMs) ? ev.endMs : ev.startMs + 10 * 60000;
      lines.push(
        'BEGIN:VEVENT',
        `UID:ph-train-${Math.round(ev.startMs)}-${i}@parlamentum-helper`,
        `DTSTAMP:${stamp}`,
        `DTSTART:${fmtUtc(ev.startMs)}`,
        `DTEND:${fmtUtc(endMs)}`,
        `SUMMARY:${escIcs(ev.title)}`,
        `DESCRIPTION:${escIcs(ev.description || '')}`,
        'BEGIN:VALARM',
        'ACTION:AUDIO',
        'TRIGGER;RELATED=START:PT0S',
        `DESCRIPTION:${escIcs(ev.title)}`,
        'END:VALARM',
        'BEGIN:VALARM',
        'ACTION:DISPLAY',
        'TRIGGER;RELATED=START:PT0S',
        `DESCRIPTION:${escIcs(ev.title)}`,
        'END:VALARM',
        'END:VEVENT'
      );
    }
    lines.push('END:VCALENDAR');
    return lines.join('\r\n') + '\r\n';
  }

  function calcEconomics(opts) {
    const edCostGold = Math.max(0, toNum(opts.edCostGold, 0.1));
    const rawRate = opts.rawRate;
    const mfgRate = opts.mfgRate;
    const rawPerMfg = Math.max(1, toNum(opts.rawPerMfg, 10));
    const effFactor = Math.max(0.01, toNum(opts.efficiencyFactor, 1));
    const exportTaxRate = Math.max(0, Math.min(0.99, toNum(opts.exportTaxRate, 0)));
    const importTaxRate = Math.max(0, Math.min(0.99, toNum(opts.importTaxRate, 0)));
    const incomeTaxRate = Math.max(0, Math.min(0.99, toNum(opts.incomeTaxRate, 0)));
    const rawMarketPrice = Math.max(0, toNum(opts.rawMarketPrice, 0));
    const mfgMarketPrice = Math.max(0, toNum(opts.mfgMarketPrice, 0));
    const rawBuybackPrice = Math.max(0, toNum(opts.rawBuybackPrice, 0));
    const rawLocalPrice = Math.max(0, toNum(opts.rawLocalPrice, 0));
    const mfgLocalPrice = Math.max(0, toNum(opts.mfgLocalPrice, 0));
    const fxLocalPerGold = Math.max(0, toNum(opts.fxLocalPerGold, 0));
    const targetMode = opts.targetMode === 'roi' ? 'roi' : 'margin';
    const targetPct = Math.max(0, toNum(opts.targetPct ?? opts.targetMarginPct, 35));
    const minOvertimeMarginPct = Math.max(0, Math.min(90, toNum(opts.minOvertimeMarginPct, 20)));
    const curMarginalEff = Math.max(0.01, Math.min(1, toNum(opts.curMarginalEff, 1)));
    const threshold = toNum(opts.threshold, 12500);
    const scale = toNum(opts.scale, 6250);

    const rawNetPer1E = rawRate ? rawRate.estNetPer1E * effFactor : 0;
    const mfgNetPer1E = mfgRate ? mfgRate.estNetPer1E * effFactor : 0;

    // 1) Direct RAW
    const rawHppPerUnit = rawNetPer1E > 0 ? edCostGold / rawNetPer1E : 0;
    const rawNetSellPrice = rawMarketPrice * (1 - exportTaxRate);
    const rawProfitPerUnit = rawNetSellPrice - rawHppPerUnit;
    const rawProfitPer1E = rawNetPer1E * rawNetSellPrice - edCostGold;
    const rawMarginPct = calcMarginPct(rawProfitPerUnit, rawNetSellPrice);
    const rawRoiPct = calcRoiPct(rawProfitPer1E, edCostGold);
    const rawRevPer1EAt100 = rawRate ? rawRate.estNetPer1E * rawNetSellPrice : 0;
    const rawOvertimeStopE = calcOvertimeBreakEvenEnergy(rawRevPer1EAt100, edCostGold, threshold, scale);

    const rawBuybackProfitPer1E = rawNetPer1E * rawBuybackPrice - edCostGold;
    const rawBuybackMarginPct = calcMarginPct(rawBuybackPrice - rawHppPerUnit, rawBuybackPrice);
    const rawLocalGoldEq = fxLocalPerGold > 0 ? (rawLocalPrice * (1 - incomeTaxRate)) / fxLocalPerGold : 0;
    const rawLocalProfitPer1E = rawNetPer1E * rawLocalGoldEq - edCostGold;
    const rawLocalMarginPct = calcMarginPct(rawLocalGoldEq - rawHppPerUnit, rawLocalGoldEq);

    // 2) Integrated RAW -> MFG
    const energyForRawPart = rawNetPer1E > 0 ? rawPerMfg / rawNetPer1E : 0;
    const energyForMfgPart = mfgNetPer1E > 0 ? 1 / mfgNetPer1E : 0;
    const totalEnergyPerMfg = energyForRawPart + energyForMfgPart;
    const mfgIntegratedHpp = totalEnergyPerMfg * edCostGold;
    const mfgNetSellPrice = mfgMarketPrice * (1 - exportTaxRate);
    const mfgIntegratedProfitPerUnit = mfgNetSellPrice - mfgIntegratedHpp;
    const mfgIntegratedProfitPer1E = totalEnergyPerMfg > 0 ? mfgIntegratedProfitPerUnit / totalEnergyPerMfg : 0;
    const mfgIntegratedMarginPct = calcMarginPct(mfgIntegratedProfitPerUnit, mfgNetSellPrice);
    const mfgIntegratedRoiPct = calcRoiPct(mfgIntegratedProfitPerUnit, mfgIntegratedHpp);
    const rawEnergyShareRatio = totalEnergyPerMfg > 0 ? energyForRawPart / totalEnergyPerMfg : 0;
    const mfgEnergyShareRatio = totalEnergyPerMfg > 0 ? energyForMfgPart / totalEnergyPerMfg : 0;

    const mfgLocalGoldEq = fxLocalPerGold > 0 ? (mfgLocalPrice * (1 - incomeTaxRate)) / fxLocalPerGold : 0;
    const mfgLocalMarginPct = calcMarginPct(mfgLocalGoldEq - mfgIntegratedHpp, mfgLocalGoldEq);

    const totalEPerMfg100 =
      (rawRate && rawRate.estNetPer1E > 0 ? rawPerMfg / rawRate.estNetPer1E : 0) +
      (mfgRate && mfgRate.estNetPer1E > 0 ? 1 / mfgRate.estNetPer1E : 0);
    const integratedRevPer1EAt100 = totalEPerMfg100 > 0 ? mfgNetSellPrice / totalEPerMfg100 : 0;
    const integratedOvertimeStopE = calcOvertimeBreakEvenEnergy(
      integratedRevPer1EAt100,
      edCostGold,
      threshold,
      scale
    );

    // Conservative overtime guard keeping >= minOvertimeMarginPct (default 20%) across RAW vs Integrated MFG
    const rawMarginStopE = calcOvertimeMarginEnergy(
      rawRevPer1EAt100,
      edCostGold,
      minOvertimeMarginPct,
      threshold,
      scale
    );
    const mfgMarginStopE = calcOvertimeMarginEnergy(
      integratedRevPer1EAt100,
      edCostGold,
      minOvertimeMarginPct,
      threshold,
      scale
    );
    const hasBothChains = Boolean(rawRate && mfgRate && rawMarketPrice > 0 && mfgMarketPrice > 0 && opts.chainCompatible !== false);
    const conservativeMarginStopE = hasBothChains
      ? Math.min(rawMarginStopE, mfgMarginStopE)
      : rawMarginStopE;
    const conservativeBreakEvenE = hasBothChains
      ? Math.min(rawOvertimeStopE, integratedOvertimeStopE)
      : rawOvertimeStopE;
    const conservativeLimiter = hasBothChains && mfgMarginStopE < rawMarginStopE ? 'INTEGRATED' : 'RAW';
    const curRawRev = rawRevPer1EAt100 * curMarginalEff;
    const curMfgRev = integratedRevPer1EAt100 * curMarginalEff;
    const curRawMarginAtShift = curRawRev > 0 ? calcMarginPct(curRawRev - edCostGold, curRawRev) : 0;
    const curMfgMarginAtShift = curMfgRev > 0 ? calcMarginPct(curMfgRev - edCostGold, curMfgRev) : 0;
    const curConservativeMarginPct = hasBothChains
      ? Math.min(curRawMarginAtShift, curMfgMarginAtShift)
      : curRawMarginAtShift;

    // 3) Buy RAW from Global Market -> Craft MFG with ED -> Sell MFG
    const marketRawBuyCost = rawPerMfg * rawMarketPrice * (1 + importTaxRate);
    const mfgCraftEdCost = energyForMfgPart * edCostGold;
    const mfgMarketHpp = marketRawBuyCost + mfgCraftEdCost;
    const mfgMarketProfitPerUnit = mfgNetSellPrice - mfgMarketHpp;
    const mfgMarketProfitPer1E = energyForMfgPart > 0 ? mfgMarketProfitPerUnit / energyForMfgPart : 0;
    const mfgMarketMarginPct = calcMarginPct(mfgMarketProfitPerUnit, mfgNetSellPrice);
    const mfgMarketRoiPct = calcRoiPct(mfgMarketProfitPerUnit, mfgMarketHpp);

    function buildPriceRec(hpp, bestAsk, label) {
      const taxDiv = Math.max(0.01, 1 - exportTaxRate);
      const breakEven = ceilCent(hpp / taxDiv);

      let targetPrice = breakEven;
      if (targetMode === 'margin') {
        const clampedMargin = Math.min(0.95, targetPct / 100);
        targetPrice = ceilCent(hpp / ((1 - clampedMargin) * taxDiv));
      } else {
        targetPrice = ceilCent((hpp * (1 + targetPct / 100)) / taxDiv);
      }

      const undercut = bestAsk > 0.01 ? roundCent(bestAsk - 0.01) : bestAsk;
      const matchPrice = roundCent(bestAsk);

      let recommended = targetPrice;
      let strategyNote = '';
      if (bestAsk > 0) {
        const matchNet = matchPrice * taxDiv;
        const matchMargin = calcMarginPct(matchNet - hpp, matchNet);
        if (bestAsk < breakEven) {
          recommended = breakEven;
          strategyNote = `Harga pasar (${bestAsk.toFixed(2)} Emas) masih di bawah modal (${breakEven.toFixed(2)} Emas). Sebaiknya tahan dulu atau olah jadi senjata.`;
        } else if (undercut >= breakEven && undercut >= targetPrice) {
          recommended = undercut;
          const uNet = undercut * taxDiv;
          strategyNote = `Jual di ${undercut.toFixed(2)} Emas (lebih murah 0,01 dari termurah) agar cepat laku dengan margin ${calcMarginPct(uNet - hpp, uNet).toFixed(1)}%.`;
        } else if (matchPrice >= breakEven) {
          recommended = matchPrice;
          if (targetPrice > matchPrice) {
            strategyNote = `Ikuti harga termurah ${matchPrice.toFixed(2)} Emas (margin ${matchMargin.toFixed(1)}%), atau pasang ${targetPrice.toFixed(2)} Emas untuk target margin ${targetPct}%.`;
          } else {
            strategyNote = `Jual di ${matchPrice.toFixed(2)} Emas (margin ${matchMargin.toFixed(1)}%) — sudah melewati target ${targetPct}%.`;
          }
        }
      } else {
        strategyNote = `Belum ada penjual ${label} di Pasar Global — mulai dari ${targetPrice.toFixed(2)} Emas.`;
      }

      const recNet = recommended * taxDiv;
      const recProfit = recNet - hpp;
      const recMarginPct = calcMarginPct(recProfit, recNet);
      const recRoiPct = calcRoiPct(recProfit, hpp);

      return {
        hpp,
        breakEven,
        targetPrice,
        matchPrice,
        undercut,
        recommended,
        recProfit,
        recMarginPct,
        recRoiPct,
        strategyNote
      };
    }

    const rawRec = buildPriceRec(rawHppPerUnit, rawMarketPrice, 'Besi Mentah');
    const mfgRec = buildPriceRec(mfgIntegratedHpp, mfgMarketPrice, 'Senjata T1');

    // Compare direct RAW vs Integrated RAW->MFG for primary headline recommendation
    const bestPrimary =
      mfgRate && mfgMarketPrice > 0 && mfgIntegratedProfitPer1E > rawProfitPer1E
        ? 'INTEGRATED'
        : 'RAW_DIRECT';

    return {
      effFactor,
      edCostGold,
      exportTaxRate,
      importTaxRate,
      targetMode,
      targetPct,
      bestPrimary,
      overtimeGuard: {
        minMarginPct: minOvertimeMarginPct,
        rawMarginStopE,
        mfgMarginStopE,
        conservativeMarginStopE,
        conservativeBreakEvenE,
        conservativeLimiter,
        hasBothChains,
        curRawMarginAtShift,
        curMfgMarginAtShift,
        curConservativeMarginPct
      },
      raw: {
        netPer1E: rawNetPer1E,
        hppPerUnit: rawHppPerUnit,
        marketPrice: rawMarketPrice,
        netSellPrice: rawNetSellPrice,
        profitPerUnit: rawProfitPerUnit,
        profitPer100: rawProfitPerUnit * 100,
        profitPer1E: rawProfitPer1E,
        marginPct: rawMarginPct,
        roiPct: rawRoiPct,
        overtimeStopE: rawOvertimeStopE,
        buybackPrice: rawBuybackPrice,
        buybackProfitPer1E: rawBuybackProfitPer1E,
        buybackMarginPct: rawBuybackMarginPct,
        localGoldEq: rawLocalGoldEq,
        localProfitPer1E: rawLocalProfitPer1E,
        localMarginPct: rawLocalMarginPct,
        rec: rawRec
      },
      integrated: {
        rawPerMfg,
        energyForRawPart,
        energyForMfgPart,
        totalEnergyPerMfg,
        rawEnergyShareRatio,
        mfgEnergyShareRatio,
        hppPerUnit: mfgIntegratedHpp,
        marketPrice: mfgMarketPrice,
        netSellPrice: mfgNetSellPrice,
        profitPerUnit: mfgIntegratedProfitPerUnit,
        profitPer1E: mfgIntegratedProfitPer1E,
        marginPct: mfgIntegratedMarginPct,
        roiPct: mfgIntegratedRoiPct,
        localGoldEq: mfgLocalGoldEq,
        localMarginPct: mfgLocalMarginPct,
        overtimeStopE: integratedOvertimeStopE,
        deltaVsRawPer1E: mfgIntegratedProfitPer1E - rawProfitPer1E,
        rec: mfgRec
      },
      marketCraft: {
        marketRawBuyCost,
        mfgCraftEdCost,
        hppPerUnit: mfgMarketHpp,
        profitPerUnit: mfgMarketProfitPerUnit,
        profitPer1E: mfgMarketProfitPer1E,
        marginPct: mfgMarketMarginPct,
        roiPct: mfgMarketRoiPct
      }
    };
  }

  function simulateIntegratedChain(opts) {
    const startE = Math.max(0, toNum(opts.startEnergyToday, 0));
    const totalAddE = Math.max(0, toNum(opts.addEnergy, 0));
    const rawRate = opts.rawRate;
    const mfgRate = opts.mfgRate;
    const rawPerMfg = Math.max(1, toNum(opts.rawPerMfg, 10));
    if (!rawRate || !mfgRate || totalAddE <= 0) {
      return { rawEnergy: 0, mfgEnergy: 0, rawProduced: 0, mfgProduced: 0, leftoverRaw: 0 };
    }
    const eRawPerMfg = rawPerMfg / Math.max(1e-9, rawRate.estNetPer1E);
    const eMfgPerMfg = 1 / Math.max(1e-9, mfgRate.estNetPer1E);
    const rawShare = eRawPerMfg / (eRawPerMfg + eMfgPerMfg);

    const rawEnergy = Math.floor((totalAddE * rawShare) / 10) * 10;
    const mfgEnergy = Math.max(0, totalAddE - rawEnergy);

    const rawSim = simulateWorkSession({
      startEnergyToday: startE,
      addEnergy: rawEnergy,
      shiftSize: opts.shiftSize,
      threshold: opts.threshold,
      scale: opts.scale,
      u: rawRate.u,
      mCapital: rawRate.mCapital,
      isRaw: true,
      productionTaxRate: rawRate.rawTaxRate,
      isOwner: opts.rawIsOwner !== false,
      productionShareRate: opts.rawShareRate ?? 1,
      level: opts.level
    });

    const mfgSim = simulateWorkSession({
      startEnergyToday: startE + rawEnergy,
      addEnergy: mfgEnergy,
      shiftSize: opts.shiftSize,
      threshold: opts.threshold,
      scale: opts.scale,
      u: mfgRate.u,
      mCapital: mfgRate.mCapital,
      isRaw: false,
      productionTaxRate: 0,
      isOwner: opts.mfgIsOwner !== false,
      productionShareRate: 1,
      level: opts.level
    });

    const maxByRaw = Math.floor((rawSim.netUnits + toNum(opts.existingRawStock, 0)) / rawPerMfg);
    const mfgProduced = Math.min(mfgSim.netUnits, maxByRaw);
    const rawConsumed = mfgProduced * rawPerMfg;
    const leftoverRaw = Math.max(0, rawSim.netUnits + toNum(opts.existingRawStock, 0) - rawConsumed);

    return {
      rawEnergy,
      mfgEnergy,
      rawShare,
      mfgShare: 1 - rawShare,
      rawSim,
      mfgSim,
      rawProduced: rawSim.netUnits,
      mfgPotential: mfgSim.netUnits,
      mfgProduced,
      rawConsumed,
      leftoverRaw
    };
  }

  function calcUpgradeImpact(opts) {
    const baseRate = opts.rateObj;
    if (!baseRate) return null;
    const dailyEnergy = Math.max(100, toNum(opts.dailyEnergy, 12500));
    const unitNetSellGold = Math.max(0, toNum(opts.unitNetSellGold, 0));
    const upgradeCostGold = Math.max(0, toNum(opts.upgradeCostGold, 0));
    const upgradeBurnRaw = Math.max(0, toNum(opts.upgradeBurnRaw, 0));
    const rawOpportunityPrice = Math.max(0, toNum(opts.rawOpportunityPrice, 0));

    const curDailyUnits = baseRate.estNetPer1E * dailyEnergy;
    const nextCompMult = calcCompanyMultiplier(baseRate.isRaw, baseRate.compLevel + 1, baseRate.tier);
    const factorRatio = baseRate.mCompany > 0 ? nextCompMult / baseRate.mCompany : 1;
    const extraUnitsPerDay = curDailyUnits * (factorRatio - 1);
    const extraGoldPerDay = extraUnitsPerDay * unitNetSellGold;
    const totalUpgradeCostGold = upgradeCostGold + upgradeBurnRaw * rawOpportunityPrice;
    const paybackDays = extraGoldPerDay > 0 ? totalUpgradeCostGold / extraGoldPerDay : Infinity;

    const eco = toNum(opts.economySkill, 0);
    const edu = toNum(opts.education, 0);
    const lv = toNum(opts.level, 1);
    const curMSkill = baseRate.mSkill;
    const plusEcoM = calcSkillMultiplier(eco + 1, edu, lv).multiplier;
    const plusEduM = calcSkillMultiplier(eco, edu + 1, lv).multiplier;
    const plusLvM = calcSkillMultiplier(eco, edu, lv + 1).multiplier;

    return {
      curDailyUnits,
      extraUnitsPerDay,
      extraGoldPerDay,
      totalUpgradeCostGold,
      paybackDays,
      gainPlus1EcoUnits: curDailyUnits * (plusEcoM / curMSkill - 1),
      gainPlus1EduUnits: curDailyUnits * (plusEduM / curMSkill - 1),
      gainPlus1LvUnits: curDailyUnits * (plusLvM / curMSkill - 1)
    };
  }

  function calcGameTimers(nowMs, lastEnergyDrinkAt) {
    const now = Number.isFinite(nowMs) ? nowMs : Date.now();
    const d = new Date(now);
    const nextResetMs = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1, 0, 0, 0);
    const secToReset = Math.max(0, Math.floor((nextResetMs - now) / 1000));

    const ghStartToday = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 17, 0, 0);
    const ghEndToday = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 18, 0, 0);
    let goldenActive = false;
    let secToGolden = 0;
    if (now >= ghStartToday && now < ghEndToday) {
      goldenActive = true;
      secToGolden = Math.max(0, Math.floor((ghEndToday - now) / 1000));
    } else if (now < ghStartToday) {
      secToGolden = Math.max(0, Math.floor((ghStartToday - now) / 1000));
    } else {
      secToGolden = Math.max(0, Math.floor((ghStartToday + 86400 * 1000 - now) / 1000));
    }

    let secToEdReady = 0;
    if (lastEnergyDrinkAt) {
      const ts = Date.parse(lastEnergyDrinkAt);
      if (Number.isFinite(ts)) {
        secToEdReady = Math.max(0, Math.ceil((ts + 10 * 60 * 1000 - now) / 1000));
      }
    }

    const maxDrinkCyclesBeforeReset = Math.floor(secToReset / 600) + (secToEdReady === 0 ? 1 : 0);
    return { secToReset, goldenActive, secToGolden, secToEdReady, maxDrinkCyclesBeforeReset };
  }

  // ===== 3. FORMULA SERANGAN =====
  function calcWeaponsPer10E(level) {
    const lv = Math.max(1, toNum(level, 1));
    return 1 + Math.floor(15 * Math.pow(lv / 120, 0.9));
  }

  function calcNextW10Milestone(level) {
    const lv = Math.max(1, Math.floor(toNum(level, 1)));
    const cur = calcWeaponsPer10E(lv);
    let target = lv + 1;
    while (calcWeaponsPer10E(target) === cur && target < 5000) target++;
    return { currentW10: cur, nextW10: cur + 1, targetLevel: target, levelsNeeded: target - lv };
  }

  function calcDamagePerWeapon(strength) {
    const str = Math.max(0, toNum(strength, 0));
    return 5 + 300 * Math.pow(str / 300, 0.9);
  }

  function calcCombatTable(opts) {
    const level = Math.max(1, toNum(opts.level, 1));
    const strength = Math.max(0, toNum(opts.strength, 0));
    const energy = Math.max(10, toNum(opts.energy, 300));
    const milIdx = Math.max(0, toNum(opts.militaryIdx, 0));
    const elecIdx = Math.max(0, toNum(opts.electricityIdx, 0));
    const crown = toNum(opts.crown, 1);
    const nationalism = Boolean(opts.nationalism);
    const convoyForwardPct = Math.max(0, Math.min(8, toNum(opts.convoyForwardPct, 0)));
    const capitalLost = Boolean(opts.capitalLost);
    const weaponPrices = opts.weaponPrices || {};
    const heavyPrices = opts.heavyPrices || {};

    const w10 = calcWeaponsPer10E(level);
    const milestone = calcNextW10Milestone(level);
    const dw = calcDamagePerWeapon(strength);

    const bMilitary = 0.2 * (milIdx / 10) * (elecIdx / 10) * crown;
    const bNationalism = nationalism ? 0.1 : 0;
    const bKd = convoyForwardPct / 100;
    const mCapital = capitalLost ? 0.9 : 1.0;
    const buffMult = (1 + bMilitary + bNationalism + bKd) * mCapital;

    const blocks10 = Math.ceil(energy / 10);
    const weaponsBurned = blocks10 * w10;
    const blocks40 = Math.floor(energy / 40);
    const heavyBurned = blocks40 * w10;

    const weapons = TIERS.map((tier) => {
      const mTier = TIER_COMBAT_MULT[tier];
      const baseMean = weaponsBurned * dw * mTier;
      const mean = baseMean * buffMult;
      const minNormal = Math.max(1, Math.floor(mean * 0.9));
      const maxNormal = Math.max(1, Math.floor(mean * 1.1));
      const minCrit = Math.max(1, Math.floor(mean * 0.9 * 1.5));
      const maxCrit = Math.max(1, Math.floor(mean * 1.1 * 1.5));
      const expected = mean * 1.025;
      const xp = blocks10 * COMBAT_XP_WEAPON[tier];
      const unitPrice = toNum(weaponPrices[tier], 0);
      const weaponCostGold = unitPrice * weaponsBurned;
      return {
        tier,
        mTier,
        count: weaponsBurned,
        energyUsed: blocks10 * 10,
        baseMean,
        mean,
        minNormal,
        maxNormal,
        minCrit,
        maxCrit,
        expected,
        xp,
        unitPrice,
        weaponCostGold,
        dmgPerGold: weaponCostGold > 0 ? expected / weaponCostGold : 0
      };
    });

    const heavy = TIERS.map((tier) => {
      const mTier = TIER_COMBAT_MULT[tier];
      const weaponEq = heavyBurned * 4.4;
      const baseMean = weaponEq * dw * mTier;
      const mean = baseMean * buffMult;
      const minNormal = blocks40 > 0 ? Math.max(1, Math.floor(mean * 0.9)) : 0;
      const maxNormal = blocks40 > 0 ? Math.max(1, Math.floor(mean * 1.1)) : 0;
      const expected = mean * 1.025;
      const xp = blocks40 * 4 * COMBAT_XP_HEAVY[tier];
      const unitPrice = toNum(heavyPrices[tier], 0);
      const costGold = unitPrice * heavyBurned;
      return {
        tier,
        mTier,
        count: heavyBurned,
        energyUsed: blocks40 * 40,
        mean,
        minNormal,
        maxNormal,
        expected,
        xp,
        unitPrice,
        costGold,
        dmgPerGold: costGold > 0 ? expected / costGold : 0
      };
    });

    return {
      level,
      strength,
      energy,
      w10,
      milestone,
      dw,
      bMilitary,
      bNationalism,
      bKd,
      mCapital,
      buffMult,
      blocks10,
      weaponsBurned,
      blocks40,
      heavyBurned,
      weapons,
      heavy
    };
  }

  // ===== 4. DEFENSIVE API PARSERS =====
  function extractEnergyDrinksFromMe(me) {
    if (!me || typeof me !== 'object') return null;
    const directKeys = ['energyDrinks', 'energyDrink', 'energyDrinkCount', 'energy_drinks', 'drinks'];
    for (const k of directKeys) {
      if (me[k] !== undefined && me[k] !== null && !Number.isNaN(Number(me[k]))) {
        return Math.max(0, Math.floor(Number(me[k])));
      }
    }
    const containers = [me.inventory, me.items, me.stocks, me.resources, me.consumables, me.storage];
    for (const box of containers) {
      if (!box) continue;
      if (Array.isArray(box)) {
        for (const it of box) {
          if (!it || typeof it !== 'object') continue;
          const kind = String(it.itemType || it.type || it.item || it.code || it.key || '').toUpperCase();
          if (kind === 'ENERGY_DRINK' || kind === 'ENERGY_DRINKS' || /ENERGY.?DRINK/.test(kind)) {
            const q = toNum(it.quantity ?? it.count ?? it.amount ?? it.qty, NaN);
            if (Number.isFinite(q)) return Math.max(0, Math.floor(q));
          }
        }
      } else if (typeof box === 'object') {
        for (const [k, v] of Object.entries(box)) {
          if (/ENERGY.?DRINK/i.test(k)) {
            const q = typeof v === 'object' && v !== null
              ? toNum(v.quantity ?? v.count ?? v.amount ?? v.qty, NaN)
              : toNum(v, NaN);
            if (Number.isFinite(q)) return Math.max(0, Math.floor(q));
          }
        }
      }
    }
    return null;
  }

  function extractIdeology(stateObj) {
    if (!stateObj || typeof stateObj !== 'object') return '';
    const raw =
      stateObj.ideology ??
      stateObj.ideologyType ??
      stateObj.politics?.ideology ??
      stateObj.governmentIdeology ??
      '';
    if (typeof raw === 'string') return raw.toUpperCase();
    if (raw && typeof raw === 'object') {
      return String(raw.key || raw.code || raw.type || raw.name || '').toUpperCase();
    }
    return '';
  }

  function extractIsWto(stateObj) {
    if (!stateObj || typeof stateObj !== 'object') return null;
    if (typeof stateObj.wto === 'boolean') return stateObj.wto;
    if (typeof stateObj.isWto === 'boolean') return stateObj.isWto;
    if (typeof stateObj.wtoMember === 'boolean') return stateObj.wtoMember;
    const orgs = stateObj.organizations || stateObj.orgs || stateObj.memberships || stateObj.blocs;
    if (Array.isArray(orgs)) {
      return orgs.some((o) => {
        const s = JSON.stringify(o || '').toUpperCase();
        return s.includes('WTO') || s.includes('TRADE_ORG') || s.includes('COOPERATION');
      });
    }
    return null;
  }

  function extractCapitalLost(stateObj) {
    if (!stateObj || typeof stateObj !== 'object') return false;
    const until =
      stateObj.capitalLostUntil ||
      stateObj.capitalPenaltyUntil ||
      stateObj.lostCapitalUntil ||
      null;
    if (until) {
      const ts = Date.parse(until);
      if (Number.isFinite(ts) && ts > Date.now()) return true;
    }
    return Boolean(stateObj.capitalLost || stateObj.hasCapitalPenalty);
  }

  function parseGlobalMarketBook(payload, pulsePayload) {
    const rows = Array.isArray(payload)
      ? payload
      : Array.isArray(payload?.orders)
      ? payload.orders
      : Array.isArray(payload?.listings)
      ? payload.listings
      : Array.isArray(payload?.items)
      ? payload.items
      : [];

    const byKey = {};
    for (const o of rows) {
      if (!o || o.cancelledAt || o.expiredAt || o.expired) continue;
      const rem = toNum(o.remaining ?? o.quantity, 0);
      if (rem <= 0) continue;
      const itemType = String(o.itemType || o.item || '').toUpperCase();
      const tier = String(o.tier || 'T1').toUpperCase();
      if (!itemType) continue;
      const slotKey = o.slotKey || `${itemType}:${tier}`;
      const priceGold = centiToGold(o.pricePerUnit, 0);
      if (priceGold <= 0) continue;

      if (!byKey[slotKey]) {
        byKey[slotKey] = {
          slotKey,
          itemType,
          tier,
          orders: [],
          totalVolume: 0,
          listingCount: 0,
          bestAsk: 0,
          secondAsk: 0,
          depth: [],
          avg24h: 0,
          units24h: 0,
          trades24h: 0
        };
      }
      const rawImportBps = o.importTaxBps ?? o.effectiveImportTaxBps ?? o.buyerImportTaxBps ?? null;
      const apiLandedGold =
        o.landedPricePerUnit !== undefined
          ? centiToGold(o.landedPricePerUnit, 0)
          : o.landedPrice !== undefined
          ? centiToGold(o.landedPrice, 0)
          : 0;
      const rawReason = String(o.importTaxReason ?? o.taxExemptReason ?? o.waiveReason ?? o.exemption ?? '').toUpperCase();
      const sellerStateId = o.sellerStateId || o.sellerState?.id || null;
      const sellerWto = Boolean(
        o.wto ||
          o.isWto ||
          o.sameWto ||
          o.sameCooperationOrg ||
          o.sellerState?.wto ||
          o.sellerState?.isWto ||
          rawReason.includes('WTO') ||
          rawReason.includes('COOP')
      );
      const hasTreaty = Boolean(
        o.tradeTreaty ||
          o.tradeAgreement ||
          o.hasTradeTreaty ||
          rawReason.includes('TREATY') ||
          rawReason.includes('DAGANG') ||
          rawReason.includes('AGREEMENT')
      );
      const isTaxFreeForViewer = Boolean(
        sellerWto ||
          hasTreaty ||
          o.taxFree === true ||
          o.importTaxWaived === true ||
          (rawImportBps !== null && toNum(rawImportBps, 1) === 0 && rawReason.length > 0)
      );
      const queuedAtMs = Date.parse(o.queuedAt || o.createdAt || '') || 0;

      byKey[slotKey].orders.push({
        id: o.id,
        priceGold,
        remaining: rem,
        sellerId: o.sellerId || o.seller?.id || '',
        sellerStateId,
        queuedAtMs,
        isStateless: !sellerStateId || Boolean(o.stateless || o.isStateless),
        sellerWto,
        hasTreaty,
        isTaxFreeForViewer,
        apiLandedGold
      });
      byKey[slotKey].totalVolume += rem;
      byKey[slotKey].listingCount += 1;
    }

    for (const bucket of Object.values(byKey)) {
      bucket.orders.sort((a, b) => a.priceGold - b.priceGold || a.queuedAtMs - b.queuedAtMs);
      const levels = [];
      for (const ord of bucket.orders) {
        const last = levels[levels.length - 1];
        if (last && Math.abs(last.priceGold - ord.priceGold) < 1e-6) {
          last.volume += ord.remaining;
          last.count += 1;
        } else {
          levels.push({ priceGold: ord.priceGold, volume: ord.remaining, count: 1 });
        }
      }
      bucket.depth = levels.slice(0, 5);
      bucket.bestAsk = levels[0]?.priceGold || 0;
      bucket.secondAsk = levels[1]?.priceGold || 0;
    }

    const pulseItems = Array.isArray(pulsePayload?.items)
      ? pulsePayload.items
      : Array.isArray(pulsePayload)
      ? pulsePayload
      : [];
    for (const p of pulseItems) {
      const itemType = String(p.itemType || '').toUpperCase();
      const tier = String(p.tier || 'T1').toUpperCase();
      if (!itemType) continue;
      const slotKey = `${itemType}:${tier}`;
      if (!byKey[slotKey]) {
        byKey[slotKey] = {
          slotKey,
          itemType,
          tier,
          orders: [],
          totalVolume: 0,
          listingCount: 0,
          bestAsk: 0,
          secondAsk: 0,
          depth: [],
          avg24h: 0,
          units24h: 0,
          trades24h: 0
        };
      }
      const units = toNum(p.units, 0);
      const turnoverGold = centiToGold(p.turnover, 0);
      byKey[slotKey].units24h = units;
      byKey[slotKey].trades24h = toNum(p.trades, 0);
      byKey[slotKey].avg24h = units > 0 ? turnoverGold / units : 0;
    }

    return byKey;
  }

  function parseBankBuyback(bankPayload) {
    const prices = {};
    const list = Array.isArray(bankPayload?.prices) ? bankPayload.prices : [];
    for (const p of list) {
      const key = String(p.itemType || '').toUpperCase();
      if (!key) continue;
      prices[key] = {
        price100Gold: centiToGold(p.price100, 0),
        pricePerUnitGold: centiToGold(p.price100, 0) / 100,
        avg100Gold: centiToGold(p.avg100, 0),
        avgPerUnitGold: centiToGold(p.avg100, 0) / 100,
        volume7d: toNum(p.volume, 0)
      };
    }
    const budgetGold = centiToGold(bankPayload?.budget, 0);
    const spentGold = centiToGold(bankPayload?.spentToday, 0);
    return {
      prices,
      budgetGold,
      spentGold,
      remainingBudgetGold: Math.max(0, budgetGold - spentGold)
    };
  }

  function parseConvoyBonuses(convoyPayload) {
    const out = {
      mobileWorkshopPct: 0,
      forwardCommandPct: 0,
      fieldHospitalPct: 0,
      fieldAcademyPct: 0,
      earliestExpireAt: null,
      premium: typeof convoyPayload?.premium === 'boolean' ? convoyPayload.premium : null,
      activeCount: 0
    };
    const structures = Array.isArray(convoyPayload?.structures) ? convoyPayload.structures : [];
    const now = Date.now();
    for (const s of structures) {
      if (!s || String(s.status || '').toUpperCase() !== 'ACTIVE') continue;
      const expTs = s.expiresAt ? Date.parse(s.expiresAt) : NaN;
      if (Number.isFinite(expTs) && expTs <= now) continue;
      if (Number.isFinite(expTs) && (!out.earliestExpireAt || expTs < Date.parse(out.earliestExpireAt))) {
        out.earliestExpireAt = s.expiresAt;
      }
      const pct = Math.max(0, toNum(s.bonusPct, 0));
      const t = String(s.type || '').toUpperCase();
      if (t === 'MOBILE_WORKSHOP') out.mobileWorkshopPct = Math.max(out.mobileWorkshopPct, pct);
      else if (t === 'FORWARD_COMMAND') out.forwardCommandPct = Math.max(out.forwardCommandPct, pct);
      else if (t === 'FIELD_HOSPITAL') out.fieldHospitalPct = Math.max(out.fieldHospitalPct, pct);
      else if (t === 'FIELD_ACADEMY') out.fieldAcademyPct = Math.max(out.fieldAcademyPct, pct);
      out.activeCount += 1;
    }
    return out;
  }

  function parseLocalMarketAndFx(localPayload, fxPayload) {
    const localBest = {};
    const list = Array.isArray(localPayload)
      ? localPayload
      : Array.isArray(localPayload?.orders)
      ? localPayload.orders
      : [];
    for (const o of list) {
      if (!o || o.cancelledAt || o.expiredAt || o.expired) continue;
      if (o.side && String(o.side).toUpperCase() !== 'SELL') continue;
      const rem = toNum(o.remaining ?? o.quantity, 0);
      if (rem <= 0) continue;
      const slotKey = o.slotKey || `${String(o.itemType || '').toUpperCase()}:${String(o.tier || 'T1').toUpperCase()}`;
      const priceLocal = centiToGold(o.pricePerUnit, 0);
      if (priceLocal <= 0) continue;
      if (!localBest[slotKey] || priceLocal < localBest[slotKey].bestAskLocal) {
        localBest[slotKey] = { bestAskLocal: priceLocal, remaining: rem };
      }
    }

    let bestLocalPerGold = 0;
    const sellSide = Array.isArray(fxPayload?.sellSide) ? fxPayload.sellSide : [];
    for (const ord of sellSide) {
      if (!ord || ord.cancelledAt || ord.expiredAt) continue;
      const rem = toNum(ord.remaining ?? ord.quantity, 0);
      if (rem <= 0) continue;
      const give = toNum(ord.giveAmount, 0);
      const want = toNum(ord.wantAmount, 0);
      if (give > 0 && want > 0) {
        const rate = want / give; // EUC needed to buy 1 Gold
        if (bestLocalPerGold === 0 || rate < bestLocalPerGold) bestLocalPerGold = rate;
      }
    }

    // Best FX rate when selling 1 Gold to get local currency (for paying worker wages in EUC)
    let bestSellGoldToLocal = 0;
    const buySide = Array.isArray(fxPayload?.buySide) ? fxPayload.buySide : [];
    for (const ord of buySide) {
      if (!ord || ord.cancelledAt || ord.expiredAt) continue;
      const rem = toNum(ord.remaining ?? ord.quantity, 0);
      if (rem <= 0) continue;
      const give = toNum(ord.giveAmount, 0);
      const want = toNum(ord.wantAmount, 0);
      if (give > 0 && want > 0) {
        // On buySide: maker gives local currency (EUC) and wants GOLD (100 centi = 1g)
        const rate = give / want;
        if (rate > bestSellGoldToLocal) bestSellGoldToLocal = rate;
      }
    }

    const mintRate = toNum(fxPayload?.mintRate, 10) || 10;
    return { localBest, bestLocalPerGold, bestSellGoldToLocal, mintRate };
  }

  /**
   * Analyzes 7-day company workforce profitability (currency-wage workers vs profit-share workers).
   */
  function calcWorkforceAnalysis(opts) {
    const workforce = opts.workforce;
    const workers = Array.isArray(workforce?.workers) ? workforce.workers : [];
    const ownerId = String(opts.ownerId || '');
    const isRaw = Boolean(opts.isRaw);
    const prodTaxRate = isRaw ? Math.max(0, Math.min(1, toNum(opts.productionTaxRate, 0))) : 0;
    const netSellPriceGold = Math.max(0, toNum(opts.netSellPriceGold, 0));
    const rawPerMfg = isRaw ? 0 : Math.max(1, toNum(opts.rawPerMfg, 10));
    const rawPriceGold = isRaw ? 0 : Math.max(0, toNum(opts.rawPriceGold, 0));
    const localPerGold = Math.max(0.01, toNum(opts.localPerGold, 10));

    const summary = {
      windowDays: toNum(workforce?.windowDays, 7),
      currency: workforce?.totals?.wageCurrency || opts.currencyCode || 'EUC',
      localPerGold,
      wageWorkers: { count: 0, shifts: 0, ownerNetUnits: 0, revenueGold: 0, wageLocal: 0, wageCostGold: 0, rawCostGold: 0, profitGold: 0, marginPct: 0, unprofitableCount: 0 },
      shareWorkers: { count: 0, shifts: 0, grossUnits: 0, workerUnits: 0, taxUnits: 0, ownerNetUnits: 0, revenueGold: 0, rawCostGold: 0, profitGold: 0 },
      allEmployees: { count: 0, shifts: 0, ownerNetUnits: 0, revenueGold: 0, wageLocal: 0, wageCostGold: 0, rawCostGold: 0, profitGold: 0, marginPct: 0 },
      ownerSelf: null,
      rows: []
    };

    for (const w of workers) {
      if (!w) continue;
      const isOwnerSelf = Boolean(ownerId && w.playerId === ownerId);
      const grossUnits = Math.max(0, toNum(w.units, 0));
      const workerUnits = Math.max(0, toNum(w.unitsToWorker, 0));
      const taxUnits = isRaw ? Math.floor(grossUnits * prodTaxRate) : 0;
      const ownerNetUnits = Math.max(0, grossUnits - taxUnits - workerUnits);
      const wageLocal = centiToGold(w.wageCenti, 0);
      const rateLocalPer10E = centiToGold(w.rateCenti, 0);
      const wageCostGold = wageLocal / localPerGold;
      const rawCostGold = isRaw ? 0 : grossUnits * rawPerMfg * rawPriceGold;
      const revenueGold = ownerNetUnits * netSellPriceGold;
      const totalCostGold = wageCostGold + rawCostGold;
      const profitGold = revenueGold - totalCostGold;
      const marginPct = calcMarginPct(profitGold, revenueGold);
      const energy = Math.max(0, toNum(w.energy, 0));
      const blocks10 = energy / 10;
      const unitsPer10E = blocks10 > 0 ? grossUnits / blocks10 : 0;

      // Max safe currency wage (per 10 energy) before this worker becomes unprofitable
      const netValuePerUnit = isRaw
        ? (1 - prodTaxRate) * netSellPriceGold
        : netSellPriceGold - rawPerMfg * rawPriceGold;
      const maxSafeWageLocalPer10E = Math.max(0, unitsPer10E * netValuePerUnit * localPerGold);

      let mode = 'IDLE';
      if (isOwnerSelf) mode = 'OWNER';
      else if (wageLocal > 0 && workerUnits > 0) mode = 'MIXED';
      else if (wageLocal > 0 || rateLocalPer10E > 0) mode = 'WAGE';
      else if (workerUnits > 0) mode = 'SHARE';
      else if (grossUnits > 0) mode = 'WAGE';

      const row = {
        playerId: w.playerId,
        name: w.name || 'Pegawai',
        shifts: toNum(w.shifts, 0),
        energy,
        grossUnits,
        taxUnits,
        workerUnits,
        ownerNetUnits,
        wageLocal,
        rateLocalPer10E,
        wageCostGold,
        rawCostGold,
        revenueGold,
        profitGold,
        marginPct,
        unitsPer10E,
        maxSafeWageLocalPer10E,
        isProfitable: profitGold >= -1e-6,
        isRateSafe: rateLocalPer10E <= 0 || unitsPer10E === 0 || rateLocalPer10E <= maxSafeWageLocalPer10E,
        mode,
        idle: Boolean(w.idle)
      };

      summary.rows.push(row);

      if (isOwnerSelf) {
        summary.ownerSelf = row;
        continue;
      }

      summary.allEmployees.count += 1;
      summary.allEmployees.shifts += row.shifts;
      summary.allEmployees.ownerNetUnits += row.ownerNetUnits;
      summary.allEmployees.revenueGold += row.revenueGold;
      summary.allEmployees.wageLocal += row.wageLocal;
      summary.allEmployees.wageCostGold += row.wageCostGold;
      summary.allEmployees.rawCostGold += row.rawCostGold;
      summary.allEmployees.profitGold += row.profitGold;

      if (mode === 'SHARE') {
        summary.shareWorkers.count += 1;
        summary.shareWorkers.shifts += row.shifts;
        summary.shareWorkers.grossUnits += row.grossUnits;
        summary.shareWorkers.workerUnits += row.workerUnits;
        summary.shareWorkers.taxUnits += row.taxUnits;
        summary.shareWorkers.ownerNetUnits += row.ownerNetUnits;
        summary.shareWorkers.revenueGold += row.revenueGold;
        summary.shareWorkers.rawCostGold += row.rawCostGold;
        summary.shareWorkers.profitGold += row.profitGold;
      } else if (mode === 'WAGE' || mode === 'MIXED') {
        summary.wageWorkers.count += 1;
        summary.wageWorkers.shifts += row.shifts;
        summary.wageWorkers.ownerNetUnits += row.ownerNetUnits;
        summary.wageWorkers.revenueGold += row.revenueGold;
        summary.wageWorkers.wageLocal += row.wageLocal;
        summary.wageWorkers.wageCostGold += row.wageCostGold;
        summary.wageWorkers.rawCostGold += row.rawCostGold;
        summary.wageWorkers.profitGold += row.profitGold;
        if (!row.isProfitable || !row.isRateSafe) summary.wageWorkers.unprofitableCount += 1;
      }
    }

    summary.wageWorkers.marginPct = calcMarginPct(summary.wageWorkers.profitGold, summary.wageWorkers.revenueGold);
    summary.allEmployees.marginPct = calcMarginPct(summary.allEmployees.profitGold, summary.allEmployees.revenueGold);
    // Sort: unprofitable employees first, then highest profit descending (owner at end for employee list)
    summary.rows.sort((a, b) => {
      if (a.mode === 'OWNER' && b.mode !== 'OWNER') return 1;
      if (b.mode === 'OWNER' && a.mode !== 'OWNER') return -1;
      if (a.isProfitable !== b.isProfitable) return a.isProfitable ? 1 : -1;
      return b.profitGold - a.profitGold;
    });

    return summary;
  }

  /**
   * Extracts local currency balance (e.g. EUC) defensively from /api/me payload.
   */
  function extractLocalCurrencyFromMe(me, currencyCode) {
    if (!me || typeof me !== 'object') return null;
    const code = String(currencyCode || 'EUC').toUpperCase();
    const parseAmt = (val) => {
      if (val === null || val === undefined || val === '') return null;
      const n = Number(val);
      if (!Number.isFinite(n)) return null;
      // Parlamentum stores currency balances as centi-unit strings (like gold: "179415" -> 1794.15)
      return typeof val === 'string' && /^\d+$/.test(val.trim()) ? n / 100 : n;
    };

    const maps = [me.currencies, me.wallets, me.wallet, me.balances, me.currencyBalances];
    for (const box of maps) {
      if (!box) continue;
      if (Array.isArray(box)) {
        for (const item of box) {
          if (!item || typeof item !== 'object') continue;
          const k = String(item.currencyCode || item.currency || item.code || '').toUpperCase();
          if (k === code) {
            const p = parseAmt(item.amount ?? item.balance ?? item.value ?? item.centi);
            if (p !== null) return Math.max(0, p);
          }
        }
      } else if (typeof box === 'object') {
        for (const [k, v] of Object.entries(box)) {
          if (k.toUpperCase() === code) {
            const p = typeof v === 'object' && v !== null
              ? parseAmt(v.amount ?? v.balance ?? v.value ?? v.centi)
              : parseAmt(v);
            if (p !== null) return Math.max(0, p);
          }
        }
      }
    }
    if (me[code] !== undefined) {
      const p = parseAmt(me[code]);
      if (p !== null) return Math.max(0, p);
    }
    return null;
  }

  /**
   * Exact official Parlamentum company upgrade EXP, cost, iron burn, and ETA calculator.
   * Verified against book.parlamentum.org & live /company:
   * - expNeed: RAW = round(200 * L^1.5), MFG = round(275 * tierMult * L^1.5)
   * - goldCost: 15 * (L + 1)
   * - burnRawUnits: round(18 * L^1.5)
   * - 1 gross unit produced by any worker/owner = 1 EXP
   */
  function calcCompanyUpgradeStatus(opts) {
    const comp = opts?.company;
    if (!comp || typeof comp !== 'object') return null;
    const level = Math.max(1, Math.floor(toNum(comp.level, 1)));
    const nextLevel = level + 1;
    const isRaw = isCompanyRaw(comp);
    const tier = String(comp.tier || 'T1').toUpperCase();
    const tierMult = TIER_MFG_MULT[tier] ?? 1.0;

    const expCurrent = Math.max(0, toNum(comp.exp, 0));
    const expNeed = isRaw
      ? Math.round(200 * Math.pow(level, 1.5))
      : Math.round(275 * tierMult * Math.pow(level, 1.5));
    const expRemaining = Math.max(0, expNeed - expCurrent);
    const expPct = expNeed > 0 ? Math.min(999, (expCurrent / expNeed) * 100) : 0;
    const isReadyNow = expCurrent >= expNeed;

    const goldCost = 15 * nextLevel;
    const burnRawUnits = Math.round(18 * Math.pow(level, 1.5));
    const warehouseStock = Math.max(0, toNum(comp.producedStock, 0));
    const burnStockShortfall = isRaw ? Math.max(0, burnRawUnits - warehouseStock) : burnRawUnits;

    // 7-day workforce gross production = EXP/day (1 gross unit = 1 EXP)
    const wf = opts.workforce;
    const wfUnits = Math.max(0, toNum(wf?.totals?.units, 0));
    const wfDays = Math.max(1, toNum(wf?.windowDays, 7));
    const fallbackExpPerDay = Math.max(0, toNum(opts.fallbackExpPerDay, 0));
    const expPerDay = wfUnits > 0 ? wfUnits / wfDays : fallbackExpPerDay;
    const expPerHour = expPerDay / 24;
    const hoursToFull = isReadyNow ? 0 : expPerHour > 0 ? expRemaining / expPerHour : Infinity;
    const nowMs = toNum(opts.nowMs, Date.now());
    const etaMs = Number.isFinite(hoursToFull) ? nowMs + hoursToFull * 3600 * 1000 : null;

    let stage = 'EARLY'; // 'READY' | 'IMMINENT' | 'BUILDING' | 'EARLY'
    if (isReadyNow) stage = 'READY';
    else if (expPct >= 75 || hoursToFull <= 24) stage = 'IMMINENT';
    else if (expPct >= 45 || hoursToFull <= 48) stage = 'BUILDING';

    // Gold reserve obligated right now
    let goldReserveNow = 0;
    if (stage === 'READY' || stage === 'IMMINENT') goldReserveNow = goldCost;
    else if (stage === 'BUILDING') goldReserveNow = Math.ceil(goldCost * Math.min(1, expPct / 100));

    return {
      companyId: comp.id || '',
      companyName: comp.name || 'Pabrik',
      isRaw,
      tier,
      level,
      nextLevel,
      expCurrent,
      expNeed,
      expRemaining,
      expPct,
      isReadyNow,
      goldCost,
      burnRawUnits,
      warehouseStock,
      burnStockShortfall,
      expPerDay,
      hoursToFull,
      etaMs,
      stage,
      goldReserveNow
    };
  }

  /**
   * Computes cashflow-aware & zero-idle-training pricing advice.
   * Balances: cash Gold, active Global Market listings (top-of-book vs undercut assets),
   * local currency (EUC->Gold via FX), Energy Drink runway, next training gold deadline,
   * and iron factory upgrade obligation when EXP fills.
   */
  function calcCashflowPricingAdvisor(opts) {
    const goldNow = Math.max(0, toNum(opts.goldNow, 0));
    const localBalance = Math.max(0, toNum(opts.localBalance, 0));
    const fxBuyGoldRate = Math.max(0, toNum(opts.fxBuyGoldRate, 0)); // EUC needed to buy 1 Gold on FX
    const localGoldEq = fxBuyGoldRate > 0 ? localBalance / fxBuyGoldRate : 0;
    const energyDrinks = Math.max(0, toNum(opts.energyDrinks, 0));
    const threshold = Math.max(1000, toNum(opts.threshold, 12500));
    const remainToThreshold = Math.max(0, toNum(opts.remainToThreshold, 0));
    const edCostGold = Math.max(0.01, toNum(opts.edCostGold, 0.1));
    const secToTrainingEnd = toNum(opts.secToTrainingEnd, 0); // 0 if idle right now
    const isTrainingActive = Boolean(opts.isTrainingActive);
    const nextTrainCostGold = Math.max(1, toNum(opts.nextTrainCostGold, 150));
    const secondTrainCostGold = Math.max(1, toNum(opts.secondTrainCostGold, nextTrainCostGold + 1));
    const rawRec = opts.rawRec || { breakEven: 0.04, targetPrice: 0.05, recommended: 0.05 };
    const mfgRec = opts.mfgRec || { breakEven: 0.35, targetPrice: 0.55, recommended: 0.56 };
    const rawBestAsk = Math.max(0, toNum(opts.rawBestAsk, 0));
    const mfgBestAsk = Math.max(0, toNum(opts.mfgBestAsk, 0));
    const rawHppPerUnit = Math.max(0, toNum(opts.rawHppPerUnit, 0));
    const mfgHppPerUnit = Math.max(0, toNum(opts.mfgHppPerUnit, 0));
    const rawBuyback = Math.max(0, toNum(opts.rawBuyback, 0));
    const exportTaxRate = Math.max(0, Math.min(0.99, toNum(opts.exportTaxRate, 0)));
    const activeListingsGoldAtBest = Math.max(0, toNum(opts.activeListingsGoldAtBest, 0));
    const activeListingsUndercutGold = Math.max(0, toNum(opts.activeListingsUndercutGold, 0));
    const activeListingsTotalGold = Math.max(
      activeListingsGoldAtBest + activeListingsUndercutGold,
      toNum(opts.activeListingsTotalGold, 0)
    );
    const activeListingsCount = Math.max(0, Math.floor(toNum(opts.activeListingsCount, 0)));
    const hasUndercutListing = Boolean(opts.hasUndercutListing) || activeListingsUndercutGold > 0.01;
    const mfgUnits24h = Math.max(0, toNum(opts.mfgUnits24h, 0));
    const rawUnits24h = Math.max(0, toNum(opts.rawUnits24h, 0));

    // Iron factory upgrade obligation
    const includeFactoryUpgrade = opts.includeFactoryUpgrade !== undefined ? Boolean(opts.includeFactoryUpgrade) : true;
    const rawUpgradeStatus = opts.rawUpgradeStatus || null;
    const upgradeReserveGold =
      includeFactoryUpgrade && rawUpgradeStatus ? Math.max(0, toNum(rawUpgradeStatus.goldReserveNow, 0)) : 0;
    const upgradeFullGold =
      includeFactoryUpgrade && rawUpgradeStatus ? Math.max(0, toNum(rawUpgradeStatus.goldCost, 0)) : 0;
    const upgradeIsReady = Boolean(includeFactoryUpgrade && rawUpgradeStatus && rawUpgradeStatus.isReadyNow);

    // Total obligations vs Cash vs Liquid Assets (Cash + Best-Ask Global Market Listings)
    const totalRequiredGold = nextTrainCostGold + upgradeReserveGold;
    const trainShortfall = Math.max(0, nextTrainCostGold - goldNow);
    const trainShortfallCeil = trainShortfall > 0 ? Math.ceil(trainShortfall) : 0;
    const goldShortfall = Math.max(0, totalRequiredGold - goldNow);
    const goldShortfallCeil = goldShortfall > 0 ? Math.ceil(goldShortfall) : 0;

    const totalLiquidAssetsGold = goldNow + activeListingsGoldAtBest;
    const totalAllAssetsGold = goldNow + activeListingsTotalGold + localGoldEq;
    const listingsCoverTrain = totalLiquidAssetsGold >= nextTrainCostGold;
    const listingsCoverAllObligations = totalLiquidAssetsGold >= totalRequiredGold;
    const assetGapAfterBestListings = Math.max(0, totalRequiredGold - totalLiquidAssetsGold);
    const assetGapAfterBestListingsCeil = assetGapAfterBestListings > 0 ? Math.ceil(assetGapAfterBestListings) : 0;

    // Safe Energy Drink spending: cash now vs projected after best-ask listings sell
    const safeEdSpendGold = Math.max(0, goldNow - totalRequiredGold);
    const safeEdSpendGoldFloor = Math.floor(safeEdSpendGold);
    const safeEdBuyCount = Math.floor(safeEdSpendGoldFloor / edCostGold);
    const projectedEdSpendGold = Math.max(0, totalLiquidAssetsGold - totalRequiredGold);
    const projectedEdSpendGoldFloor = Math.floor(projectedEdSpendGold);
    const projectedEdBuyCount = Math.floor(projectedEdSpendGoldFloor / edCostGold);

    const drinksRunwayDays = energyDrinks / threshold;
    const hoursLeft = isTrainingActive ? secToTrainingEnd / 3600 : 0;

    // EUC needed on FX to cover training shortfall (instant emergency backup)
    const urgentNeedGold = trainShortfall > 0 ? trainShortfall : goldShortfall;
    const eucNeededForShortfall = fxBuyGoldRate > 0 ? Math.ceil(urgentNeedGold * fxBuyGoldRate) : 0;
    const canCoverWithEuc = localGoldEq >= urgentNeedGold && urgentNeedGold > 0;

    // Determine mode across 5 priorities: URGENT (train) -> PREPARE (train) -> UPGRADE_DUE (factory) -> RESTOCK_ED -> MAX_PROFIT
    let mode = 'MAX_PROFIT';
    if (trainShortfall > 0 && (!isTrainingActive || hoursLeft <= 1.5)) {
      mode = 'URGENT';
    } else if (trainShortfall > 0) {
      mode = 'PREPARE';
    } else if (goldShortfall > 0 && upgradeReserveGold > 0) {
      mode = 'UPGRADE_DUE';
    } else if (energyDrinks < Math.max(2500, remainToThreshold)) {
      mode = 'RESTOCK_ED';
    } else if (goldNow < totalRequiredGold + secondTrainCostGold * 0.5 && drinksRunwayDays < 0.7) {
      mode = 'RESTOCK_ED';
    } else {
      mode = 'MAX_PROFIT';
    }

    // Choose context-aware recommended prices for RAW & MFG
    const taxDiv = Math.max(0.01, 1 - exportTaxRate);
    const fastMfgPrice =
      mfgBestAsk > 0.01
        ? Math.max(mfgRec.breakEven, roundCent(mfgBestAsk - 0.01))
        : mfgRec.recommended;
    const fastRawPrice =
      rawBestAsk > 0.01 && roundCent(rawBestAsk - 0.01) >= rawRec.breakEven * 1.05
        ? roundCent(rawBestAsk - 0.01)
        : rawBestAsk >= rawRec.breakEven
        ? roundCent(rawBestAsk)
        : rawRec.breakEven;

    let advisedMfgPrice = mfgRec.recommended;
    let advisedRawPrice = rawRec.recommended;
    let pricingStyle = 'Seimbang';

    if (mode === 'URGENT') {
      advisedMfgPrice = fastMfgPrice;
      advisedRawPrice = fastRawPrice;
      pricingStyle = 'Cair Cepat (Undercut -0,01)';
    } else if (mode === 'PREPARE') {
      advisedMfgPrice = mfgBestAsk >= mfgRec.breakEven ? roundCent(mfgBestAsk) : mfgRec.breakEven;
      advisedRawPrice = rawBestAsk >= rawRec.breakEven ? roundCent(rawBestAsk) : rawRec.breakEven;
      pricingStyle = listingsCoverAllObligations
        ? 'Pantau Dagangan Aktif (Sudah Cukup!)'
        : 'Ikuti Termurah Pasar (Antre Depan)';
    } else if (mode === 'UPGRADE_DUE') {
      if (upgradeIsReady && !listingsCoverAllObligations) {
        advisedMfgPrice = fastMfgPrice;
        advisedRawPrice = fastRawPrice;
        pricingStyle = 'Cair Cepat (Upgrade Pabrik Siap!)';
      } else {
        advisedMfgPrice = mfgBestAsk >= mfgRec.breakEven ? roundCent(mfgBestAsk) : mfgRec.breakEven;
        advisedRawPrice = rawBestAsk >= rawRec.breakEven ? roundCent(rawBestAsk) : rawRec.breakEven;
        pricingStyle = listingsCoverAllObligations
          ? 'Tunggu Dagangan Cair (Dana Upgrade Aman)'
          : 'Kumpul Dana Upgrade Pabrik';
      }
    } else if (mode === 'RESTOCK_ED') {
      advisedMfgPrice = mfgBestAsk >= mfgRec.breakEven ? roundCent(mfgBestAsk) : mfgRec.recommended;
      advisedRawPrice = rawBestAsk >= rawRec.breakEven ? roundCent(rawBestAsk) : rawRec.recommended;
      pricingStyle = 'Laku Cepat untuk Isi Stok Minuman';
    } else {
      advisedMfgPrice = Math.max(mfgBestAsk, mfgRec.targetPrice);
      advisedRawPrice = Math.max(rawBestAsk, rawRec.targetPrice);
      pricingStyle = 'Santai Kejar Margin Maksimal';
    }

    // Units needed to cover cash shortfall (total & train-only) + extra new listings needed beyond current best-ask listings
    const netPerMfg = advisedMfgPrice * taxDiv;
    const netPerRaw = advisedRawPrice * taxDiv;
    const advisedMfgMarginPct =
      mfgHppPerUnit > 0 && netPerMfg > 0 ? calcMarginPct(netPerMfg - mfgHppPerUnit, netPerMfg) : 0;
    const advisedRawMarginPct =
      rawHppPerUnit > 0 && netPerRaw > 0 ? calcMarginPct(netPerRaw - rawHppPerUnit, netPerRaw) : 0;

    const mfgUnitsNeeded = goldShortfall > 0 && netPerMfg > 0 ? Math.ceil(goldShortfall / netPerMfg) : 0;
    const rawUnitsNeeded = goldShortfall > 0 && netPerRaw > 0 ? Math.ceil(goldShortfall / netPerRaw) : 0;
    const trainMfgUnitsNeeded = trainShortfall > 0 && netPerMfg > 0 ? Math.ceil(trainShortfall / netPerMfg) : 0;
    const trainRawUnitsNeeded = trainShortfall > 0 && netPerRaw > 0 ? Math.ceil(trainShortfall / netPerRaw) : 0;
    const extraMfgToList = assetGapAfterBestListings > 0 && netPerMfg > 0 ? Math.ceil(assetGapAfterBestListings / netPerMfg) : 0;
    const extraRawToList = assetGapAfterBestListings > 0 && netPerRaw > 0 ? Math.ceil(assetGapAfterBestListings / netPerRaw) : 0;
    const rawBuybackUnitsNeeded = goldShortfall > 0 && rawBuyback > 0 ? Math.ceil(goldShortfall / rawBuyback) : 0;

    // Estimate market absorption speed (minutes to sell needed units at 24h market pace)
    const mfgPerHour = mfgUnits24h / 24;
    const rawPerHour = rawUnits24h / 24;
    const estMfgSellMinutes = mfgUnitsNeeded > 0 && mfgPerHour > 0 ? Math.ceil((mfgUnitsNeeded / mfgPerHour) * 60) : 0;
    const estTrainMfgSellMinutes =
      trainMfgUnitsNeeded > 0 && mfgPerHour > 0 ? Math.ceil((trainMfgUnitsNeeded / mfgPerHour) * 60) : 0;
    const estRawSellMinutes = rawUnitsNeeded > 0 && rawPerHour > 0 ? Math.ceil((rawUnitsNeeded / rawPerHour) * 60) : 0;

    return {
      mode,
      pricingStyle,
      goldNow,
      localBalance,
      localGoldEq,
      fxBuyGoldRate,
      energyDrinks,
      drinksRunwayDays,
      isTrainingActive,
      hoursLeft,
      nextTrainCostGold,
      upgradeReserveGold,
      upgradeFullGold,
      upgradeIsReady,
      includeFactoryUpgrade,
      rawUpgradeStatus,
      totalRequiredGold,
      trainShortfall,
      trainShortfallCeil,
      goldShortfall,
      goldShortfallCeil,
      activeListingsGoldAtBest,
      activeListingsUndercutGold,
      activeListingsTotalGold,
      activeListingsCount,
      hasUndercutListing,
      totalLiquidAssetsGold,
      totalAllAssetsGold,
      listingsCoverTrain,
      listingsCoverAllObligations,
      assetGapAfterBestListings,
      assetGapAfterBestListingsCeil,
      safeEdSpendGold,
      safeEdSpendGoldFloor,
      safeEdBuyCount,
      projectedEdSpendGold,
      projectedEdSpendGoldFloor,
      projectedEdBuyCount,
      eucNeededForShortfall,
      canCoverWithEuc,
      advisedMfgPrice,
      advisedRawPrice,
      advisedMfgMarginPct,
      advisedRawMarginPct,
      fastMfgPrice,
      fastRawPrice,
      mfgUnitsNeeded,
      rawUnitsNeeded,
      trainMfgUnitsNeeded,
      trainRawUnitsNeeded,
      extraMfgToList,
      extraRawToList,
      rawBuybackUnitsNeeded,
      estMfgSellMinutes,
      estTrainMfgSellMinutes,
      estRawSellMinutes
    };
  }

  /**
   * Parses "HH:MM" or "HH.MM" into minutes from 00:00 (0..1439).
   */
  function parseClockMinutes(str, fallbackMin) {
    const m = String(str || '').trim().match(/^(\d{1,2})[:.](\d{2})$/);
    if (!m) return fallbackMin;
    const h = Number(m[1]);
    const min = Number(m[2]);
    if (!Number.isFinite(h) || !Number.isFinite(min) || h < 0 || h > 23 || min < 0 || min > 59) return fallbackMin;
    return h * 60 + min;
  }

  /**
   * Exact Parlamentum training duration formula (verified against book.parlamentum.org):
   * baseSec = max(1, round(0.2894 * n^2.5 / (1 + 0.01 * S_edu)))
   * totalDisc = 0.25*(regEdu/10)*(regElec/10)*crown + (liberalism ? 0.15 : 0) + convoyAcademy + (premium ? 0.10 : 0)
   * finalSec = max(1, round(baseSec * max(0.10, 1 - totalDisc)))
   */
  function calcTrainingDurationSec(opts) {
    const n = Math.max(1, toNum(opts.targetLevel, 1));
    const edu = Math.max(0, toNum(opts.education, 0));
    const regEdu = Math.max(0, Math.min(10, toNum(opts.regionEducationIndex, 0)));
    const regElec = Math.max(0, Math.min(10, toNum(opts.regionElectricityIndex, 0)));
    const crown = calcCrownMultiplier(opts.cityRank);
    const libDisc = opts.isLiberalism ? 0.15 : 0;
    const convoyDisc = Math.max(0, Math.min(0.1, toNum(opts.convoyAcademyDiscount, 0)));
    const premDisc = opts.isPremium ? 0.1 : 0;

    const baseSec = Math.max(1, Math.round((0.2894 * Math.pow(n, 2.5)) / (1 + 0.01 * edu)));
    const regionDisc = 0.25 * (regEdu / 10) * (regElec / 10) * crown;
    const totalDisc = regionDisc + libDisc + convoyDisc + premDisc;
    const finalMult = Math.max(0.1, 1 - totalDisc);
    const finalSec = Math.max(1, Math.round(baseSec * finalMult));
    return { baseSec, finalSec, regionDisc, libDisc, convoyDisc, premDisc, totalDisc, finalMult };
  }

  /**
   * Multi-step sleep-aware training scheduler (WIB / UTC+7) balancing zero overnight idle
   * with personal stat goals (Economy target, Merc Strength priority, Night Education slot).
   */
  function calcTrainingSleepPlan(opts) {
    const WIB_OFFSET_MS = 7 * 3600 * 1000;
    const nowMs = toNum(opts.nowMs, Date.now());
    const activeTraining = opts.activeTraining || null;
    const curStats = {
      strength: Math.max(0, Math.floor(toNum(opts.strength, 0))),
      economy: Math.max(0, Math.floor(toNum(opts.economy, 0))),
      education: Math.max(0, Math.floor(toNum(opts.education, 0)))
    };
    const postStats = { ...curStats };
    const hasActive = Boolean(activeTraining && Number.isFinite(activeTraining.endsAtMs) && activeTraining.endsAtMs > nowMs);
    if (hasActive && activeTraining.key && postStats[activeTraining.key] !== undefined) {
      postStats[activeTraining.key] = Math.max(postStats[activeTraining.key], toNum(activeTraining.targetLv, postStats[activeTraining.key] + 1));
    }

    const durEnv = opts.durEnv || {};
    const sleepMin = parseClockMinutes(opts.sleepTime, 22 * 60);
    const wakeMin = parseClockMinutes(opts.wakeTime, 5 * 60 + 10);
    const sleepDurMin = wakeMin <= sleepMin ? 1440 - sleepMin + wakeMin : wakeMin - sleepMin;
    const targetEco = Math.max(1, Math.floor(toNum(opts.targetEco, 190)));
    const targetEdu = Math.max(1, Math.floor(toNum(opts.targetEdu, 190)));
    const targetStr = Math.max(1, Math.floor(toNum(opts.targetStr, 300)));
    const allowNightEdu = opts.allowNightEdu !== undefined ? Boolean(opts.allowNightEdu) : true;
    const dayFocus = opts.dayFocus || 'auto'; // 'auto' | 'strength_first' | 'economy_first' | 'anti_idle'

    const wibDayStartMs = (ms) => {
      const shifted = ms + WIB_OFFSET_MS;
      const mod = ((shifted % 86400000) + 86400000) % 86400000;
      return shifted - mod - WIB_OFFSET_MS;
    };
    const getWindow = (refMs) => {
      const day0 = wibDayStartMs(refMs);
      const prevSleep = day0 - 86400000 + sleepMin * 60000;
      const prevWake = prevSleep + sleepDurMin * 60000;
      if (refMs < prevWake) return { sleepStartMs: prevSleep, wakeMs: prevWake };
      const todaySleep = day0 + sleepMin * 60000;
      return { sleepStartMs: todaySleep, wakeMs: todaySleep + sleepDurMin * 60000 };
    };

    const labels = { strength: 'Kekuatan', economy: 'Ekonomi', education: 'Pendidikan' };
    const keys = ['strength', 'economy', 'education'];

    // Live single-step durations right after active training finishes
    const statDurations = {};
    let discountSummary = null;
    for (const k of keys) {
      const nextLv = postStats[k] + 1;
      const d = calcTrainingDurationSec({ ...durEnv, targetLevel: nextLv, education: postStats.education });
      if (!discountSummary) discountSummary = d;
      statDurations[k] = { key: k, label: labels[k], nextLv, costGold: nextLv, durationSec: d.finalSec };
    }

    const rawNextMs = hasActive ? activeTraining.endsAtMs : nowMs;
    const curWin = getWindow(nowMs);
    let planStartMs = rawNextMs;
    let targetSleepStartMs = curWin.sleepStartMs;
    let targetWakeMs = curWin.wakeMs;
    let activeEndsDuringSleep = false;
    let tonightIdleMin = 0;
    let singleNightMode = false;

    if (nowMs < curWin.sleepStartMs && rawNextMs >= curWin.sleepStartMs) {
      // Active training already spans into tonight's sleep! Plan tomorrow starting at wake time.
      activeEndsDuringSleep = true;
      tonightIdleMin = Math.max(0, Math.round((curWin.wakeMs - rawNextMs) / 60000));
      planStartMs = Math.max(rawNextMs, curWin.wakeMs);
      const nextWin = getWindow(planStartMs);
      targetSleepStartMs = nextWin.sleepStartMs;
      targetWakeMs = nextWin.wakeMs;
    } else if (nowMs >= curWin.sleepStartMs && nowMs < curWin.wakeMs) {
      if (rawNextMs <= nowMs + 20 * 60000) {
        // User is currently awake during sleep hours and can click right away -> pick best overnight slot
        singleNightMode = true;
        planStartMs = rawNextMs;
        targetSleepStartMs = curWin.sleepStartMs;
        targetWakeMs = curWin.wakeMs;
      } else {
        activeEndsDuringSleep = true;
        tonightIdleMin = Math.max(0, Math.round((curWin.wakeMs - rawNextMs) / 60000));
        planStartMs = Math.max(rawNextMs, curWin.wakeMs);
        const nextWin = getWindow(planStartMs);
        targetSleepStartMs = nextWin.sleepStartMs;
        targetWakeMs = nextWin.wakeMs;
      }
    }

    const candidates = [];
    const evalChain = (steps) => {
      const last = steps[steps.length - 1];
      const sleepIdleMin = Math.max(0, Math.round((targetWakeMs - last.endMs) / 60000));
      const spanMin = Math.max(1, (Math.max(targetWakeMs, last.endMs) - planStartMs) / 60000);
      const activeMin = (last.endMs - planStartMs) / 60000;
      const efficiencyPct = Math.min(100, (activeMin / spanMin) * 100);

      let sumGoal = 0;
      for (const st of steps) {
        if (st.key === 'strength') {
          const base =
            dayFocus === 'strength_first'
              ? 34
              : dayFocus === 'economy_first'
              ? 16
              : dayFocus === 'anti_idle'
              ? 20
              : postStats.economy >= targetEco
              ? 32
              : 24;
          sumGoal += st.targetLv <= targetStr ? base : 12;
        } else if (st.key === 'economy') {
          if (st.targetLv <= targetEco) {
            sumGoal +=
              dayFocus === 'economy_first'
                ? 48
                : dayFocus === 'strength_first'
                ? 18
                : dayFocus === 'anti_idle'
                ? 20
                : 28;
          } else {
            sumGoal += -18;
          }
        } else {
          if (st.isOvernight) {
            sumGoal += st.targetLv <= targetEdu ? 28 : allowNightEdu ? 22 : -40;
          } else {
            sumGoal += st.targetLv <= targetEdu ? 12 : dayFocus === 'anti_idle' && allowNightEdu ? 6 : -42;
          }
        }
      }

      const idleWeight = dayFocus === 'anti_idle' ? 15 : dayFocus === 'economy_first' ? 5.5 : 9;
      const goalWeight = dayFocus === 'anti_idle' ? 1.5 : 2.5;
      const overshootMin = Math.max(0, (last.endMs - targetWakeMs) / 60000);
      const score = -sleepIdleMin * idleWeight + sumGoal * goalWeight + steps.length * 4 - overshootMin * 0.12;
      candidates.push({
        steps,
        sleepIdleMin,
        efficiencyPct,
        totalGold: steps.reduce((a, b) => a + b.costGold, 0),
        overnightStep: last,
        firstStep: steps[0],
        score
      });
    };

    const dfs = (tMs, stats, steps) => {
      if (steps.length >= 7) return;
      for (const k of keys) {
        const targetLv = stats[k] + 1;
        const d = calcTrainingDurationSec({ ...durEnv, targetLevel: targetLv, education: stats.education });
        const endMs = tMs + d.finalSec * 1000;
        const isOvernight = singleNightMode || endMs >= targetSleepStartMs;
        const step = {
          key: k,
          label: labels[k],
          targetLv,
          costGold: targetLv,
          startMs: tMs,
          endMs,
          durationSec: d.finalSec,
          isOvernight
        };
        const nextSteps = steps.concat(step);
        if (isOvernight) {
          evalChain(nextSteps);
        } else {
          dfs(endMs, { ...stats, [k]: targetLv }, nextSteps);
        }
      }
    };

    dfs(planStartMs, postStats, []);
    candidates.sort((a, b) => b.score - a.score);
    const bestPlan = candidates[0] || null;

    // Best chain per distinct first step (so user sees what happens if they pick another stat first)
    const bestByFirst = {};
    for (const k of keys) {
      bestByFirst[k] = candidates.find((c) => c.firstStep.key === k) || null;
    }

    // Identify the worst immediate-click trap (highest sleepIdleMin among first-step alternatives)
    let worstTrap = null;
    for (const k of keys) {
      const c = bestByFirst[k];
      if (!c || (bestPlan && c.firstStep.key === bestPlan.firstStep.key)) continue;
      if (!worstTrap || c.sleepIdleMin > worstTrap.sleepIdleMin) worstTrap = c;
    }
    const savedMinVsWorst =
      bestPlan && worstTrap ? Math.max(0, worstTrap.sleepIdleMin - bestPlan.sleepIdleMin) : 0;

    // Find milestone Education level that covers the full sleep duration (within 10 min)
    let fullSleepEduLv = null;
    let fullSleepEduSec = 0;
    for (let lv = postStats.education + 1; lv <= postStats.education + 30; lv++) {
      const d = calcTrainingDurationSec({ ...durEnv, targetLevel: lv, education: lv - 1 });
      if (d.finalSec >= (sleepDurMin - 10) * 60) {
        fullSleepEduLv = lv;
        fullSleepEduSec = d.finalSec;
        break;
      }
    }

    return {
      sleepDurMin,
      planStartMs,
      sleepStartMs: targetSleepStartMs,
      wakeMs: targetWakeMs,
      activeEndsDuringSleep,
      tonightIdleMin,
      singleNightMode,
      postStats,
      statDurations,
      discountSummary,
      bestPlan,
      bestByFirst,
      worstTrap,
      savedMinVsWorst,
      fullSleepEduLv,
      fullSleepEduSec
    };
  }

  /**
   * If a timestamp falls strictly inside the user's sleep window (sleepTime..wakeTime),
   * shifts it to the user's wakeTime so .ics calendar alarms NEVER wake them during sleep!
   */
  function clampToWakeTimeIfSleeping(targetMs, sleepTimeStr, wakeTimeStr, tzOffsetMinutes = 420) {
    if (!Number.isFinite(targetMs)) return { clampedMs: targetMs, wasSleeping: false, origMs: targetMs };
    const tzMs = (Number.isFinite(Number(tzOffsetMinutes)) ? Number(tzOffsetMinutes) : 420) * 60000;
    const sleepMin = parseClockMinutes(sleepTimeStr, 22 * 60);
    const wakeMin = parseClockMinutes(wakeTimeStr, 5 * 60 + 10);
    const sleepDurMin = wakeMin <= sleepMin ? 1440 - sleepMin + wakeMin : wakeMin - sleepMin;
    if (sleepDurMin <= 0 || sleepDurMin >= 1440) {
      return { clampedMs: targetMs, wasSleeping: false, origMs: targetMs };
    }
    const shifted = targetMs + tzMs;
    const mod = ((shifted % 86400000) + 86400000) % 86400000;
    const day0 = shifted - mod - tzMs;
    const windows = [
      { start: day0 - 86400000 + sleepMin * 60000, end: day0 - 86400000 + (sleepMin + sleepDurMin) * 60000 },
      { start: day0 + sleepMin * 60000, end: day0 + (sleepMin + sleepDurMin) * 60000 }
    ];
    for (const w of windows) {
      if (targetMs > w.start && targetMs < w.end) {
        return { clampedMs: w.end, wasSleeping: true, origMs: targetMs };
      }
    }
    return { clampedMs: targetMs, wasSleeping: false, origMs: targetMs };
  }

  /**
   * Analyzes Global Market order-book queue depth, exact FIFO rank (price + queuedAt),
   * estimated wait time to sell, and import-tax (>0%) landed-cost ranking & pricing strategy.
   */
  function calcMarketQueueStrategy(opts) {
    const book = opts?.book || { orders: [], units24h: 0, bestAsk: 0, secondAsk: 0, depth: [] };
    const orders = Array.isArray(book.orders) ? book.orders : [];
    const units24h = Math.max(0, toNum(book.units24h, 0));
    const unitsPerHour = units24h / 24;
    const mySellerId = String(opts.mySellerId || '');
    const myListings = Array.isArray(opts.myListings) ? opts.myListings : [];
    const buyerImportTaxRate = Math.max(0, Math.min(0.8, toNum(opts.buyerImportTaxRate, 0)));
    const myExemptForBuyer = opts.myExemptForBuyer !== undefined ? Boolean(opts.myExemptForBuyer) : true;
    const hppPerUnit = Math.max(0, toNum(opts.hppPerUnit, 0));
    const exportTaxRate = Math.max(0, Math.min(0.99, toNum(opts.exportTaxRate, 0)));
    const taxDiv = Math.max(0.01, 1 - exportTaxRate);
    const breakEven = hppPerUnit > 0 ? ceilCent(hppPerUnit / taxDiv) : 0;
    const offerTaxTags = opts.offerTaxTags || {};
    const wtoStateIds = opts.wtoStateIds || new Set();
    const treatyStateIds = opts.treatyStateIds || new Set();

    const isOrderExempt = (ord) => {
      if (buyerImportTaxRate <= 0) return true;
      if (ord.isStateless) return false;
      if (mySellerId && String(ord.sellerId || '') === mySellerId) return myExemptForBuyer;
      const domTag = offerTaxTags[ord.id];
      if (domTag === 'WTO' || domTag === 'TREATY') return true;
      if (domTag === 'TAXED') return false;
      if (ord.sellerWto || ord.hasTreaty || ord.isTaxFreeForViewer) return true;
      if (ord.sellerStateId && (wtoStateIds.has(ord.sellerStateId) || treatyStateIds.has(ord.sellerStateId))) {
        return true;
      }
      return false;
    };

    const landedOf = (priceGold, exempt, rate) => {
      if (rate <= 0 || exempt) return priceGold;
      return Math.round(priceGold * (1 + rate) * 10000) / 10000;
    };

    const buildRanked = (rate) => {
      const list = orders.map((o) => {
        const exempt = rate <= 0 ? true : isOrderExempt(o);
        const landed = landedOf(o.priceGold, exempt, rate);
        return { ...o, exempt, landed };
      });
      list.sort((a, b) => a.landed - b.landed || a.priceGold - b.priceGold || a.queuedAtMs - b.queuedAtMs);
      return list;
    };

    const ranked = buildRanked(buyerImportTaxRate);
    const ranked0 = buyerImportTaxRate > 0 ? buildRanked(0) : ranked;

    const bestBaseAsk = orders.length ? orders[0].priceGold : toNum(book.bestAsk, 0);
    const bestLanded = ranked.length ? ranked[0].landed : bestBaseAsk;
    const bestOrderExempt = ranked.length ? ranked[0].exempt : true;

    let wallUnitsAtBest = 0;
    let wallOrdersAtBest = 0;
    let taxedUnitsInBook = 0;
    for (const o of ranked) {
      if (!o.exempt) taxedUnitsInBook += o.remaining;
      if (o.landed <= bestLanded + 0.0005) {
        wallUnitsAtBest += o.remaining;
        wallOrdersAtBest += 1;
      }
    }
    const estWaitAtBestHours = unitsPerHour > 0 ? wallUnitsAtBest / unitsPerHour : Infinity;

    const myQueueRows = [];
    for (const mine of myListings) {
      const qty = toNum(mine.remaining ?? mine.quantity, 0);
      if (qty <= 0) continue;
      const priceGold = centiToGold(mine.pricePerUnit, 0);
      const qMs = Date.parse(mine.queuedAt || mine.createdAt || '') || Date.now();
      const myLanded = landedOf(priceGold, myExemptForBuyer, buyerImportTaxRate);

      let cheaperAheadUnits = 0;
      let sameAheadUnits = 0;
      let ordersAhead = 0;
      let aheadTaxedSkipped = 0;
      for (const o of ranked) {
        if (o.id && mine.id && o.id === mine.id) continue;
        if (o.landed < myLanded - 0.0005) {
          cheaperAheadUnits += o.remaining;
          ordersAhead += 1;
        } else if (Math.abs(o.landed - myLanded) <= 0.0005 && o.queuedAtMs > 0 && o.queuedAtMs < qMs) {
          sameAheadUnits += o.remaining;
          ordersAhead += 1;
        }
      }

      let ahead0Units = 0;
      for (const o of ranked0) {
        if (o.id && mine.id && o.id === mine.id) continue;
        if (o.priceGold < priceGold - 0.0005) ahead0Units += o.remaining;
        else if (Math.abs(o.priceGold - priceGold) <= 0.0005 && o.queuedAtMs > 0 && o.queuedAtMs < qMs) {
          ahead0Units += o.remaining;
        }
      }
      const totalAheadUnits = cheaperAheadUnits + sameAheadUnits;
      if (buyerImportTaxRate > 0 && ahead0Units > totalAheadUnits) {
        aheadTaxedSkipped = ahead0Units - totalAheadUnits;
      }

      const estStartHours = unitsPerHour > 0 ? totalAheadUnits / unitsPerHour : Infinity;
      const estFullHours = unitsPerHour > 0 ? (totalAheadUnits + qty) / unitsPerHour : Infinity;
      let status = 'FRONT';
      if (cheaperAheadUnits > 0 && estStartHours > 8) status = 'STUCK';
      else if (estStartHours > 18) status = 'STUCK';
      else if (estStartHours > 6) status = 'SLOW';
      else if (estStartHours > 2) status = 'OK';

      myQueueRows.push({
        id: mine.id || '',
        qty,
        priceGold,
        myLanded,
        rank: ordersAhead + 1,
        totalOrders: Math.max(ranked.length, 1),
        cheaperAheadUnits,
        sameAheadUnits,
        totalAheadUnits,
        ahead0Units,
        aheadTaxedSkipped,
        estStartHours,
        estFullHours,
        status
      });
    }

    const matchPriceRaw =
      buyerImportTaxRate > 0 && !myExemptForBuyer
        ? floorCent(bestLanded / (1 + buyerImportTaxRate))
        : roundCent(bestLanded);
    const matchPrice = Math.max(breakEven, matchPriceRaw);
    const undercutPrice = matchPrice > 0.01 ? Math.max(breakEven, roundCent(matchPrice - 0.01)) : matchPrice;
    const taxBeatPrice =
      buyerImportTaxRate > 0 && bestBaseAsk > 0
        ? Math.max(breakEven, floorCent(bestBaseAsk / (1 + buyerImportTaxRate) - 0.01))
        : undercutPrice;
    const wtoMaxPrice =
      buyerImportTaxRate > 0 && bestBaseAsk > 0
        ? floorCent(bestBaseAsk * (1 + buyerImportTaxRate) - 0.01)
        : bestBaseAsk;

    const marginAt = (p) => {
      const net = p * taxDiv;
      return hppPerUnit > 0 && net > 0 ? calcMarginPct(net - hppPerUnit, net) : 0;
    };
    const marginAtMatchPct = marginAt(matchPrice);
    const marginAtUndercutPct = marginAt(undercutPrice);
    const marginAtTaxBeatPct = marginAt(taxBeatPrice);
    const marginAtWtoMaxPct = marginAt(wtoMaxPrice);
    const marginDropPct = Math.max(0, marginAtMatchPct - marginAtUndercutPct);

    let action = 'MATCH';
    let headline = '';
    let detail = '';
    const canProfitablyUndercut =
      undercutPrice < matchPrice &&
      undercutPrice >= breakEven &&
      (hppPerUnit <= 0 || (marginAtUndercutPct >= 15 && marginDropPct <= 6.5));

    if (buyerImportTaxRate > 0 && !myExemptForBuyer && bestBaseAsk > 0 && taxBeatPrice <= breakEven) {
      action = 'AVOID_TAX_WAR';
      headline = `🚫 Jangan perang harga di pasar pajak impor ${Math.round(buyerImportTaxRate * 100)}%`;
      detail = `Untuk menyalip penjual bebas pajak di ${bestBaseAsk.toFixed(2)} Emas, kamu harus turun ke ${taxBeatPrice.toFixed(2)} Emas (margin tinggal ${marginAtTaxBeatPct.toFixed(1)}%). Lebih untung tetap jual di ${bestBaseAsk.toFixed(2)} Emas menyasar pembeli 0% / sesama WTO & perjanjian dagang!`;
    } else if (buyerImportTaxRate > 0 && myExemptForBuyer && !bestOrderExempt && wtoMaxPrice > bestBaseAsk) {
      action = 'WTO_HOLD';
      headline = `🏆 Manfaatkan Bebas Pajak (WTO/Dagang) — Tidak perlu ikut banting harga!`;
      detail = `Penjual termurah (${bestBaseAsk.toFixed(2)} Emas) kena pajak impor ${Math.round(buyerImportTaxRate * 100)}% (biaya akhir ${(bestBaseAsk * (1 + buyerImportTaxRate)).toFixed(3)} Emas). Karena kamu bebas pajak, sampai ${wtoMaxPrice.toFixed(2)} Emas (margin ${marginAtWtoMaxPct.toFixed(1)}%) tetap LEBIH MURAH bagi pembeli!`;
    } else if (estWaitAtBestHours >= 4 && canProfitablyUndercut) {
      action = 'UNDERCUT';
      headline = `⚡ Potong −0,01 ke ${undercutPrice.toFixed(2)} Emas (Tembok antrian tebal!)`;
      detail = `Antrian di ${matchPrice.toFixed(2)} Emas menumpuk ${Math.round(wallUnitsAtBest).toLocaleString('id-ID')} unit (~${estWaitAtBestHours.toFixed(1)} jam tunggu giliran). Turun −0,01 ke ${undercutPrice.toFixed(2)} Emas cuma pangkas margin ${marginDropPct.toFixed(1)}% (sisa ${marginAtUndercutPct.toFixed(1)}%), langsung jadi Antrian #1!`;
    } else if (estWaitAtBestHours >= 4 && !canProfitablyUndercut) {
      action = 'MATCH';
      headline = `⏳ Antre di ${matchPrice.toFixed(2)} Emas (Jangan potong −0,01!)`;
      detail = `Antrian memang tebal (${Math.round(wallUnitsAtBest).toLocaleString('id-ID')} unit ≈ ${Number.isFinite(estWaitAtBestHours) ? estWaitAtBestHours.toFixed(1) : '—'} jam), tapi turun −0,01 akan memotong margin terlalu dalam (turun ${marginDropPct.toFixed(1)}% ke ${marginAtUndercutPct.toFixed(1)}%). Lebih baik antre sabar atau olah jadi barang jadi!`;
    } else {
      action = 'MATCH';
      headline = `✅ Pasang di ${matchPrice.toFixed(2)} Emas (Antrian depan masih tipis)`;
      detail = `Tembok di ${matchPrice.toFixed(2)} Emas cuma ${Math.round(wallUnitsAtBest).toLocaleString('id-ID')} unit (${Number.isFinite(estWaitAtBestHours) ? `~${estWaitAtBestHours < 1 ? `${Math.max(1, Math.round(estWaitAtBestHours * 60))} mnt` : `${estWaitAtBestHours.toFixed(1)} jam`}` : 'cepat'} laku). Tidak perlu banting harga!`;
    }

    return {
      totalOrders: ranked.length,
      units24h,
      unitsPerHour,
      buyerImportTaxRate,
      myExemptForBuyer,
      bestBaseAsk,
      bestLanded,
      bestOrderExempt,
      wallUnitsAtBest,
      wallOrdersAtBest,
      estWaitAtBestHours,
      taxedUnitsInBook,
      myQueueRows,
      matchPrice,
      undercutPrice,
      taxBeatPrice,
      wtoMaxPrice,
      marginAtMatchPct,
      marginAtUndercutPct,
      marginAtTaxBeatPct,
      marginAtWtoMaxPct,
      marginDropPct,
      action,
      headline,
      detail
    };
  }

  return {
    TIERS,
    TIER_MFG_MULT,
    TIER_COMBAT_MULT,
    ITEM_LABELS,
    TRANSLATE_LANGS,
    toNum,
    centiToGold,
    bpsToRate,
    ceilCent,
    floorCent,
    roundCent,
    itemDisplayName,
    getRawInputForProduct,
    normalizeResourceKey,
    isCompanyRaw,
    calcCompanyStorageCap,
    shouldConsiderForAutoTranslate,
    normalizeLangCode,
    isSkippedAutoLang,
    isTranslationTooSimilar,
    langShortLabel,
    langFullNameId,
    splitTextForTranslation,
    splitMarkdownLinePrefix,
    getFatigueParams,
    effectiveEnergyCumulative,
    effectiveEnergyDelta,
    marginalEfficiencyAt,
    calcSkillMultiplier,
    calcCompanyMultiplier,
    calcCrownMultiplier,
    calcProductionRate,
    simulateWorkSession,
    calcMoneyTaxGold,
    calcGlobalSellProceeds,
    calcMarginPct,
    calcRoiPct,
    calcOvertimeBreakEvenEnergy,
    calcOvertimeMarginEnergy,
    buildTrainingIcsCalendar,
    calcEconomics,
    simulateIntegratedChain,
    calcUpgradeImpact,
    calcGameTimers,
    calcWeaponsPer10E,
    calcNextW10Milestone,
    calcDamagePerWeapon,
    calcCombatTable,
    extractEnergyDrinksFromMe,
    extractIdeology,
    extractIsWto,
    extractCapitalLost,
    parseGlobalMarketBook,
    parseBankBuyback,
    parseConvoyBonuses,
    parseLocalMarketAndFx,
    calcWorkforceAnalysis,
    extractLocalCurrencyFromMe,
    calcCompanyUpgradeStatus,
    calcCashflowPricingAdvisor,
    parseClockMinutes,
    calcTrainingDurationSec,
    calcTrainingSleepPlan,
    clampToWakeTimeIfSleeping,
    calcMarketQueueStrategy
  };
});

// ============================================================================
// BROWSER RUNTIME: API Interceptor + Chat/DM Translator + Simple Shadow DOM HUD
// ============================================================================
(function () {
  'use strict';
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const pageWin = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
  if (pageWin.location.hostname !== 'parlamentum.org') return;
  if (pageWin.__PARLAMENTUM_HELPER_LOADED__) return;
  pageWin.__PARLAMENTUM_HELPER_LOADED__ = true;

  const Core = (typeof globalThis !== 'undefined' && globalThis.ParlamentumHelperCore) || window.ParlamentumHelperCore;
  const VERSION = '1.10.0';
  const STORAGE_KEY = 'parlamentum_helper_prefs_v1';
  const HEADERS_KEY = 'parlamentum_helper_auth_hdrs_v2';
  const TR_CACHE_KEY = 'parlamentum_helper_tr_cache_v1';

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function fmtInt(n) {
    if (!Number.isFinite(n)) return '—';
    return Math.round(n).toLocaleString('id-ID');
  }

  function fmtDec(n, digits = 2) {
    if (!Number.isFinite(n)) return '—';
    return n.toLocaleString('id-ID', {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits
    });
  }

  function fmtEmas(n, digits = 2) {
    if (!Number.isFinite(n)) return '—';
    return `${fmtDec(n, digits)} Emas`;
  }

  function fmtSignedEmas(n, digits = 2) {
    if (!Number.isFinite(n)) return '—';
    const sign = n > 0 ? '+' : '';
    return `${sign}${fmtDec(n, digits)} Emas`;
  }

  function fmtPct(ratio, digits = 1) {
    if (!Number.isFinite(ratio)) return '—';
    return `${fmtDec(ratio * 100, digits)}%`;
  }

  function fmtSignedPctVal(pctVal, digits = 1) {
    if (!Number.isFinite(pctVal)) return '—';
    const sign = pctVal > 0 ? '+' : '';
    return `${sign}${fmtDec(pctVal, digits)}%`;
  }

  function formatWibClock(targetMs, nowMs = Date.now()) {
    if (!Number.isFinite(targetMs)) return '';
    try {
      const tz = 'Asia/Jakarta';
      const timeFmt = new Intl.DateTimeFormat('id-ID', {
        timeZone: tz,
        hour: '2-digit',
        minute: '2-digit',
        hour12: false
      });
      const dayFmt = new Intl.DateTimeFormat('en-CA', {
        timeZone: tz,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
      });
      const clock = timeFmt.format(new Date(targetMs)).replace(':', '.');
      const nowDay = dayFmt.format(new Date(nowMs));
      const targetDay = dayFmt.format(new Date(targetMs));
      if (targetDay === nowDay) return `${clock} WIB`;
      const tomorrowDay = dayFmt.format(new Date(nowMs + 86400 * 1000));
      if (targetDay === tomorrowDay) return `besok ${clock} WIB`;
      const shortDate = new Intl.DateTimeFormat('id-ID', {
        timeZone: tz,
        day: 'numeric',
        month: 'short'
      }).format(new Date(targetMs));
      return `${shortDate} ${clock} WIB`;
    } catch (_) {
      const d = new Date(targetMs + 7 * 3600 * 1000);
      const hh = String(d.getUTCHours()).padStart(2, '0');
      const mm = String(d.getUTCMinutes()).padStart(2, '0');
      return `${hh}.${mm} WIB`;
    }
  }

  function parseDurationTextToSec(text) {
    // Insert space between adjacent letter+digit (e.g. "153 emas3 j 48 mnt" from adjacent React spans)
    const s = String(text || '')
      .replace(/([a-zA-Z])(\d)/g, '$1 $2')
      .replace(/(\d)([a-zA-Z])/g, '$1 $2')
      .toLowerCase();
    let total = 0;
    let matched = false;
    const dM = s.match(/(?:^|\s)(\d+)\s*(?:hari|hr|d)(?=\s|$)/);
    const hM = s.match(/(?:^|\s)(\d+)\s*(?:jam|j|h)(?=\s|$)/);
    const mM = s.match(/(?:^|\s)(\d+)\s*(?:mnt|menit|min|m)(?=\s|$)/);
    const sM = s.match(/(?:^|\s)(\d+)\s*(?:dtk|detik|sec|s)(?=\s|$)/);
    if (dM) { total += Number(dM[1]) * 86400; matched = true; }
    if (hM) { total += Number(hM[1]) * 3600; matched = true; }
    if (mM) { total += Number(mM[1]) * 60; matched = true; }
    if (sM) { total += Number(sM[1]); matched = true; }
    return matched && total > 0 ? total : 0;
  }
  function fmtDur(totalSec) {
    const s = Math.max(0, Math.floor(Core.toNum(totalSec, 0)));
    if (s <= 0) return 'Siap';
    const d = Math.floor(s / 86400);
    const h = Math.floor((s % 86400) / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    if (d > 0) return `${d}h ${h}j`;
    if (h > 0) return `${h}j ${String(m).padStart(2, '0')}m`;
    return `${m}m ${String(sec).padStart(2, '0')}d`;
  }

  function loadPrefs() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch (_) {
      return {};
    }
  }

  function savePrefs(patch) {
    try {
      const cur = loadPrefs();
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...cur, ...patch }));
    } catch (_) {}
  }

  // ---- Universal Captured API Headers ----
  const authHeaders = {};
  let hasVerifiedSpaHeaders = false;
  const FORBIDDEN_HDRS = new Set([
    'host', 'cookie', 'referer', 'origin', 'user-agent', 'content-length',
    'accept-encoding', 'connection', 'keep-alive', 'te', 'upgrade', 'priority',
    'cache-control', 'pragma', 'if-none-match', 'if-modified-since'
  ]);
  const KNOWN_AUTH_HEADER_NAMES = [
    'authorization', 'x-device-id', 'x-fp', 'x-csrf-token', 'x-xsrf-token',
    'x-session-id', 'x-session', 'x-auth-token', 'x-token', 'x-api-key',
    'x-client-id', 'x-requested-with', 'x-signature', 'x-timestamp', 'x-ts'
  ];

  function unwrapObj(obj) {
    try {
      return obj && typeof obj === 'object' && obj.wrappedJSObject ? obj.wrappedJSObject : obj;
    } catch (_) {
      return obj;
    }
  }

  function isCapturableHeader(name) {
    const k = String(name || '').toLowerCase().trim();
    if (!k || FORBIDDEN_HDRS.has(k) || k.startsWith('sec-') || k.startsWith('proxy-')) return false;
    return true;
  }

  function clearStoredHeaders() {
    for (const k of Object.keys(authHeaders)) delete authHeaders[k];
    hasVerifiedSpaHeaders = false;
    try {
      sessionStorage.removeItem(HEADERS_KEY);
    } catch (_) {}
  }

  function persistHeaders() {
    try {
      sessionStorage.setItem(HEADERS_KEY, JSON.stringify({ headers: authHeaders, verified: hasVerifiedSpaHeaders }));
    } catch (_) {}
  }

  function loadStoredHeaders() {
    try {
      const raw = sessionStorage.getItem(HEADERS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        const map = parsed && parsed.headers ? parsed.headers : parsed;
        if (map && typeof map === 'object') {
          for (const [k, v] of Object.entries(map)) {
            if (isCapturableHeader(k) && v) authHeaders[k.toLowerCase()] = String(v);
          }
          if (parsed && parsed.verified) hasVerifiedSpaHeaders = true;
        }
      }
    } catch (_) {}
  }

  function extractHeadersToMap(hdrs, outMap) {
    if (!hdrs) return;
    const targets = [hdrs];
    const unwrapped = unwrapObj(hdrs);
    if (unwrapped && unwrapped !== hdrs) targets.push(unwrapped);

    const put = (k, v) => {
      if (!k || v === undefined || v === null) return;
      const key = String(k).toLowerCase().trim();
      const val = String(v).trim();
      if (val && isCapturableHeader(key)) outMap[key] = val;
    };

    for (const h of targets) {
      try {
        if (typeof h.entries === 'function') {
          for (const pair of h.entries()) {
            if (pair && pair.length >= 2) put(pair[0], pair[1]);
          }
        }
      } catch (_) {}
      try {
        if (typeof h.forEach === 'function') h.forEach((v, k) => put(k, v));
      } catch (_) {}
      try {
        if (typeof h.get === 'function') {
          for (const name of KNOWN_AUTH_HEADER_NAMES) {
            const val = h.get(name);
            if (val) put(name, val);
          }
        }
      } catch (_) {}
      try {
        if (Array.isArray(h)) {
          for (let i = 0; i < h.length; i++) {
            const pair = h[i];
            if (pair && pair.length >= 2) put(pair[0], pair[1]);
          }
        } else if (typeof h === 'object') {
          for (const name of KNOWN_AUTH_HEADER_NAMES) {
            if (h[name]) put(name, h[name]);
            const cap = name.replace(/(^|-)([a-z])/g, (_, a, b) => a + b.toUpperCase());
            if (h[cap]) put(name, h[cap]);
          }
          for (const k of Object.keys(h)) put(k, h[k]);
        }
      } catch (_) {}
    }
  }

  function mergeCapturedHeaders(map, markVerified = false) {
    let changed = false;
    for (const [k, v] of Object.entries(map || {})) {
      if (isCapturableHeader(k) && v && authHeaders[k] !== v) {
        authHeaders[k] = v;
        changed = true;
      }
    }
    if (markVerified && Object.keys(authHeaders).length > 0) {
      if (!hasVerifiedSpaHeaders) changed = true;
      hasVerifiedSpaHeaders = true;
    }
    if (changed) persistHeaders();
    return changed;
  }

  function hasUsableAuth() {
    return (
      hasVerifiedSpaHeaders ||
      Boolean(authHeaders.authorization) ||
      Boolean(authHeaders['x-device-id'] && authHeaders['x-fp'])
    );
  }

  function authHeaderSummary() {
    const keys = Object.keys(authHeaders).filter((k) => k !== 'content-type' && k !== 'accept');
    if (keys.length === 0) return 'belum tertangkap';
    return keys
      .map((k) => {
        const v = authHeaders[k] || '';
        const preview = k === 'authorization' ? `${v.split(' ')[0]} …` : `${v.slice(0, 6)}…`;
        return `${k} (${preview})`;
      })
      .join(', ');
  }

  loadStoredHeaders();

  // ---- Live Store ----
  const prefs = loadPrefs();
  const VALID_TABS = new Set(['prod', 'profit', 'combat', 'chat']);
  const state = {
    open: Boolean(prefs.open),
    activeTab: VALID_TABS.has(prefs.activeTab) ? prefs.activeTab : 'prod',
    syncing: false,
    lastSyncAt: 0,
    lastError: '',
    autoRefreshSec: Core.toNum(prefs.autoRefreshSec, 60),

    me: null,
    companies: [],
    convoy: null,
    regionsList: [],
    regionsById: {},
    regionsBySlug: {},
    regionDetails: {},
    regionDetailsById: {},
    stateDetails: {},
    globalMarketRaw: null,
    globalMarketPulse: null,
    globalMarketMine: [],
    globalBook: {},
    bankRaw: null,
    bankBuyback: { prices: {}, budgetGold: 0, spentGold: 0, remainingBudgetGold: 0 },
    localMarketRaw: null,
    fxRaw: null,
    localAndFx: { localBest: {}, bestLocalPerGold: 0, bestSellGoldToLocal: 0, mintRate: 10 },
    workforceByCompanyId: {},
    activeCompanyPageId: '',
    wageFxMode: prefs.wageFxMode || 'fx_sell', // 'fx_sell' (jual Emas -> EUC) | 'mint' (Bank 10 EUC/g) | 'fx_buy' (beli Emas)
    selectedWorkforceCompanyId: prefs.selectedWorkforceCompanyId || '',
    nextTrainTargetStat: prefs.nextTrainTargetStat || 'auto', // 'auto' | 'economy' | 'education' | 'strength'
    sleepTime: prefs.sleepTime || '22:00',
    wakeTime: prefs.wakeTime || '05:10',
    targetEco: Core.toNum(prefs.targetEco, 190),
    targetEdu: Core.toNum(prefs.targetEdu, 190),
    allowNightEdu: prefs.allowNightEdu !== undefined ? Boolean(prefs.allowNightEdu) : true,
    trainDayFocus: prefs.trainDayFocus || 'auto', // 'auto' | 'strength_first' | 'economy_first' | 'anti_idle'
    includeFactoryUpgrade: prefs.includeFactoryUpgrade !== undefined ? Boolean(prefs.includeFactoryUpgrade) : true,
    minOvertimeMarginPct: Core.toNum(prefs.minOvertimeMarginPct, 20),
    trainNotifyEnabled: Boolean(prefs.trainNotifyEnabled),
    queueItemMode: prefs.queueItemMode || 'mfg', // 'mfg' | 'raw'
    queueSimImportTax: prefs.queueSimImportTax || 'auto', // 'auto' | '0' | '5' | '10' | '15'
    queueMyExempt: prefs.queueMyExempt !== undefined ? Boolean(prefs.queueMyExempt) : true,
    gmOfferTaxTags: {},
    gmWtoStateIds: new Set(),
    gmTreatyStateIds: new Set(),
    domScrapedDrinks: Core.toNum(prefs.lastKnownDrinks, null),
    domScrapedLocalBalance: Core.toNum(prefs.lastKnownLocalBalance, null),
    endpointStatus: {},

    selectedRawCompanyId: prefs.selectedRawCompanyId || '',
    selectedMfgCompanyId: prefs.selectedMfgCompanyId || '',
    customEnergyValue: Core.toNum(prefs.customEnergyValue, 15000),
    edCostGold: Core.toNum(prefs.edCostGold, 0.1),
    targetPct: Core.toNum(prefs.targetPct, 35),
    assumeWtoBuyer: prefs.assumeWtoBuyer !== undefined ? Boolean(prefs.assumeWtoBuyer) : false,
    combatRegionSlug: prefs.combatRegionSlug || '',
    combatEnergyMode: prefs.combatEnergyMode || 'bar',
    combatCustomEnergy: Core.toNum(prefs.combatCustomEnergy, 300),
    combatWhatIfStr: 0,
    combatWhatIfLv: 0,
    upgradeRawGold: prefs.upgradeRawGold !== undefined ? Core.toNum(prefs.upgradeRawGold, null) : null,
    upgradeRawBurn: prefs.upgradeRawBurn !== undefined ? Core.toNum(prefs.upgradeRawBurn, null) : null,
    upgradeMfgGold: Core.toNum(prefs.upgradeMfgGold, 285),
    upgradeMfgBurn: Core.toNum(prefs.upgradeMfgBurn, 1375),

    trAutoEnabled: prefs.trAutoEnabled !== undefined ? Boolean(prefs.trAutoEnabled) : true,
    trUiHidden: Boolean(prefs.trUiHidden),
    trSkipMode: prefs.trSkipMode || 'id_en',
    trReplyLang: prefs.trReplyLang || 'tr',
    trBoxSource: '',
    trBoxTarget: prefs.trBoxTarget || 'tr',
    trBoxResult: '',
    trBoxMulti: null,
    trBoxBusy: false,
    trStatsCount: 0,

    overrides: {
      level: '',
      strength: '',
      education: '',
      economySkill: '',
      energyDrinks: '',
      workEnergyToday: '',
      rawLevel: '',
      mfgLevel: '',
      productionTaxPct: '',
      exportTaxPct: '',
      importTaxPct: '',
      rawPriceGold: '',
      mfgPriceGold: '',
      isPremium: 'auto',
      combatNationalism: 'auto',
      combatForwardPct: ''
    }
  };

  let renderScheduled = false;
  let hostEl = null;
  let shadowRoot = null;
  let announceEl = null;
  let panelPos = prefs.panelPos || null;
  let launcherPos = prefs.launcherPos || null;

  function scheduleRender() {
    if (renderScheduled) return;
    renderScheduled = true;
    requestAnimationFrame(() => {
      renderScheduled = false;
      renderUI();
    });
  }

  function markEndpoint(key, ok) {
    state.endpointStatus[key] = { ok, at: Date.now() };
  }

  function storeRegionDetail(data, fallbackKey) {
    if (!data || typeof data !== 'object') return;
    const slug = data.slug || (fallbackKey && !String(fallbackKey).startsWith('cm') ? fallbackKey : '');
    if (slug) state.regionDetails[slug] = data;
    if (data.id) {
      state.regionDetailsById[data.id] = data;
      state.regionsById[data.id] = { ...(state.regionsById[data.id] || {}), ...data };
    }
    if (slug) {
      state.regionsBySlug[slug] = { ...(state.regionsBySlug[slug] || {}), ...data };
    }
    markEndpoint('regionDetail', true);
  }

  function ingestApiResponse(pathname, data) {
    if (!data || typeof data !== 'object') return;
    if (pathname === '/api/me') {
      state.me = data;
      const ed = Core.extractEnergyDrinksFromMe(data);
      if (ed !== null) {
        state.domScrapedDrinks = ed;
        savePrefs({ lastKnownDrinks: ed });
      }
      if (data.region && typeof data.region === 'object' && data.region.id) {
        state.regionsById[data.region.id] = {
          ...(state.regionsById[data.region.id] || {}),
          ...data.region,
          ...(state.regionDetailsById[data.region.id] || {})
        };
      }
      markEndpoint('me', true);
    } else if (pathname === '/api/companies') {
      state.companies = Array.isArray(data)
        ? data
        : Array.isArray(data.companies)
        ? data.companies
        : [];
      for (const c of state.companies) {
        if (c?.region?.id) {
          state.regionsById[c.region.id] = {
            ...(state.regionsById[c.region.id] || {}),
            ...c.region,
            ...(state.regionDetailsById[c.region.id] || {})
          };
        }
      }
      markEndpoint('companies', true);
    } else if (pathname === '/api/convoy') {
      state.convoy = data;
      markEndpoint('convoy', true);
    } else if (pathname === '/api/regions') {
      const list = Array.isArray(data) ? data : Array.isArray(data.regions) ? data.regions : [];
      state.regionsList = list;
      for (const r of list) {
        if (!r) continue;
        // Preserve already-fetched detailed infrastructure & city rank!
        const existingDet = r.id ? state.regionDetailsById[r.id] : null;
        if (r.id) state.regionsById[r.id] = { ...r, ...(existingDet || {}) };
        const sKey = r.slug || r.code;
        if (sKey) state.regionsBySlug[sKey] = { ...r, ...(state.regionDetails[sKey] || existingDet || {}) };
      }
      markEndpoint('regions', true);
    } else if (pathname.startsWith('/api/regions/')) {
      const key = decodeURIComponent(pathname.slice('/api/regions/'.length));
      if (key && !key.includes('/')) {
        storeRegionDetail(data, key);
      }
    } else if (pathname.startsWith('/api/states/')) {
      const rest = pathname.slice('/api/states/'.length);
      if (rest && !rest.includes('/')) {
        state.stateDetails[rest] = data;
        markEndpoint('stateDetail', true);
      }
    } else if (pathname === '/api/global-market') {
      state.globalMarketRaw = data;
      state.globalBook = Core.parseGlobalMarketBook(state.globalMarketRaw, state.globalMarketPulse);
      markEndpoint('globalMarket', true);
    } else if (pathname === '/api/global-market/pulse') {
      state.globalMarketPulse = data;
      state.globalBook = Core.parseGlobalMarketBook(state.globalMarketRaw, state.globalMarketPulse);
      markEndpoint('globalPulse', true);
    } else if (pathname === '/api/global-market/mine') {
      state.globalMarketMine = Array.isArray(data) ? data : Array.isArray(data.orders) ? data.orders : [];
      markEndpoint('globalMine', true);
    } else if (pathname === '/api/bank') {
      state.bankRaw = data;
      state.bankBuyback = Core.parseBankBuyback(data);
      markEndpoint('bank', true);
    } else if (pathname === '/api/market') {
      state.localMarketRaw = data;
      state.localAndFx = Core.parseLocalMarketAndFx(state.localMarketRaw, state.fxRaw);
      markEndpoint('localMarket', true);
    } else if (pathname.startsWith('/api/fx/') && pathname.split('/').length === 4) {
      const seg = pathname.split('/')[3];
      if (seg && seg !== 'pulse' && seg !== 'mine') {
        state.fxRaw = data;
        state.localAndFx = Core.parseLocalMarketAndFx(state.localMarketRaw, state.fxRaw);
        markEndpoint('fx', true);
      }
    } else if (/^\/api\/company\/([^/]+)\/workforce$/.test(pathname)) {
      const m = pathname.match(/^\/api\/company\/([^/]+)\/workforce$/);
      if (m && m[1]) {
        const cid = decodeURIComponent(m[1]);
        state.workforceByCompanyId[cid] = data;
        state.activeCompanyPageId = cid;
        markEndpoint('workforce', true);
      }
    } else if (pathname.startsWith('/api/messages') || pathname.startsWith('/api/chat')) {
      setTimeout(scanChatDomSoon, 200);
      return;
    } else {
      return;
    }
    state.lastSyncAt = Date.now();
    scheduleRender();
  }

  // ---- Intercept pageWin.fetch & XHR ----
  const origFetch = pageWin.fetch.bind(pageWin);
  let pendingAutoSyncAfterCapture = false;
  let authSyncDebounce = null;

  function triggerAutoSyncSoon() {
    if (authSyncDebounce) return;
    authSyncDebounce = setTimeout(() => {
      authSyncDebounce = null;
      if (!state.syncing && (state.companies.length === 0 || Object.keys(state.globalBook).length === 0)) {
        syncAllLive(false);
      }
    }, 550);
  }

  function patchedFetchImpl(input, init) {
    let urlStr = '';
    const reqCaptured = {};
    let isSameOriginApi = false;

    try {
      const rawInput = unwrapObj(input);
      const rawInit = unwrapObj(init);
      if (typeof rawInput === 'string') urlStr = rawInput;
      else if (rawInput && typeof rawInput.href === 'string') urlStr = rawInput.href;
      else if (rawInput && typeof rawInput.url === 'string') urlStr = rawInput.url;

      const parsedUrl = new URL(urlStr, pageWin.location.origin);
      isSameOriginApi = parsedUrl.origin === pageWin.location.origin && parsedUrl.pathname.startsWith('/api/');

      if (isSameOriginApi) {
        if (input && typeof input === 'object' && input.headers) extractHeadersToMap(input.headers, reqCaptured);
        if (rawInput && typeof rawInput === 'object' && rawInput.headers) extractHeadersToMap(rawInput.headers, reqCaptured);
        if (init && init.headers) extractHeadersToMap(init.headers, reqCaptured);
        if (rawInit && rawInit.headers) extractHeadersToMap(rawInit.headers, reqCaptured);
        if (Object.keys(reqCaptured).length > 0) {
          const changed = mergeCapturedHeaders(reqCaptured, false);
          if (changed && (pendingAutoSyncAfterCapture || state.companies.length === 0)) {
            pendingAutoSyncAfterCapture = false;
            triggerAutoSyncSoon();
          }
        }
      }
    } catch (_) {}

    const promise = origFetch(input, init);
    if (isSameOriginApi) {
      try {
        const parsedUrl = new URL(urlStr, pageWin.location.origin);
        const rawInit = unwrapObj(init);
        const rawInput = unwrapObj(input);
        const method = String((rawInit && rawInit.method) || (rawInput && rawInput.method) || 'GET').toUpperCase();
        promise
          .then((res) => {
            if (!res || !res.ok) return;
            if (Object.keys(reqCaptured).length > 0) {
              const changed = mergeCapturedHeaders(reqCaptured, true);
              if (changed || pendingAutoSyncAfterCapture || state.companies.length === 0) {
                pendingAutoSyncAfterCapture = false;
                triggerAutoSyncSoon();
              }
            }
            if (method !== 'GET') return;
            const ct = res.headers && res.headers.get ? res.headers.get('content-type') || '' : '';
            if (!ct.includes('json')) return;
            return res
              .clone()
              .json()
              .then((json) => ingestApiResponse(parsedUrl.pathname, unwrapObj(json)))
              .catch(() => {});
          })
          .catch(() => {});
      } catch (_) {}
    }
    return promise;
  }

  try {
    if (typeof exportFunction === 'function' && pageWin !== window) {
      exportFunction(patchedFetchImpl, pageWin, { defineAs: 'fetch' });
    } else {
      pageWin.fetch = patchedFetchImpl;
    }
  } catch (_) {}

  try {
    const origSetHdr = pageWin.XMLHttpRequest.prototype.setRequestHeader;
    const wrappedSetHdr = function (name, value) {
      try {
        if (isCapturableHeader(name) && value) {
          mergeCapturedHeaders({ [String(name).toLowerCase().trim()]: String(value).trim() }, false);
        }
      } catch (_) {}
      return origSetHdr.apply(this, arguments);
    };
    if (typeof exportFunction === 'function' && pageWin !== window) {
      exportFunction(wrappedSetHdr, pageWin.XMLHttpRequest.prototype, { defineAs: 'setRequestHeader' });
    } else {
      pageWin.XMLHttpRequest.prototype.setRequestHeader = wrappedSetHdr;
    }
  } catch (_) {}

  async function apiGet(path) {
    const headers = { 'content-type': 'application/json', ...authHeaders };
    const reqOpts = { method: 'GET', credentials: 'include', headers };

    let res;
    try {
      if (typeof cloneInto === 'function' && pageWin !== window) {
        res = await origFetch(path, cloneInto(reqOpts, pageWin));
      } else {
        res = await origFetch(path, reqOpts);
      }
    } catch (_) {
      res = await window.fetch(path, reqOpts);
    }

    if (res && (res.status === 401 || res.status === 403) && pageWin.fetch && pageWin.fetch !== patchedFetchImpl) {
      try {
        const retryPage = await pageWin.fetch(
          path,
          typeof cloneInto === 'function' && pageWin !== window ? cloneInto(reqOpts, pageWin) : reqOpts
        );
        if (retryPage && retryPage.ok) res = retryPage;
      } catch (_) {}
    }

    if (res && (res.status === 401 || res.status === 403) && window.fetch && pageWin !== window) {
      try {
        const retryWin = await window.fetch(path, reqOpts);
        if (retryWin && retryWin.ok) res = retryWin;
      } catch (_) {}
    }

    if (!res.ok) throw new Error(`HTTP ${res.status} (${path})`);
    const json = unwrapObj(await res.json());
    ingestApiResponse(path.split('?')[0], json);
    return json;
  }

  // ---- Cross-Origin Translation Engine ----
  const trCache = new Map();
  const trInflight = new Map();
  const trQueue = [];
  let trActiveWorkers = 0;

  function loadTrCache() {
    try {
      const raw = localStorage.getItem(TR_CACHE_KEY);
      if (!raw) return;
      const entries = JSON.parse(raw);
      if (Array.isArray(entries)) {
        for (const [k, v] of entries.slice(-400)) trCache.set(k, v);
      }
    } catch (_) {}
  }

  let trSaveTimer = null;
  function saveTrCacheSoon() {
    if (trSaveTimer) return;
    trSaveTimer = setTimeout(() => {
      trSaveTimer = null;
      try {
        localStorage.setItem(TR_CACHE_KEY, JSON.stringify([...trCache.entries()].slice(-400)));
      } catch (_) {}
    }, 1500);
  }

  loadTrCache();

  function crossOriginGetJson(url) {
    return new Promise((resolve, reject) => {
      const gmXhr =
        typeof GM_xmlhttpRequest === 'function'
          ? GM_xmlhttpRequest
          : typeof GM !== 'undefined' && typeof GM.xmlHttpRequest === 'function'
          ? GM.xmlHttpRequest
          : null;

      if (gmXhr) {
        gmXhr({
          method: 'GET',
          url,
          timeout: 12000,
          onload(resp) {
            if (resp.status >= 200 && resp.status < 300) {
              try {
                resolve(JSON.parse(resp.responseText));
              } catch (err) {
                reject(err);
              }
            } else {
              reject(new Error(`HTTP ${resp.status}`));
            }
          },
          onerror() { reject(new Error('Network error')); },
          ontimeout() { reject(new Error('Timeout')); }
        });
      } else {
        origFetch(url)
          .then((r) => {
            if (!r.ok) throw new Error(`HTTP ${r.status}`);
            return r.json();
          })
          .then(resolve, reject);
      }
    });
  }

  async function translateRawRequest(text, sl, tl) {
    try {
      const gUrl = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${encodeURIComponent(
        sl
      )}&tl=${encodeURIComponent(tl)}&dt=t&q=${encodeURIComponent(text)}`;
      const data = await crossOriginGetJson(gUrl);
      if (Array.isArray(data) && Array.isArray(data[0])) {
        const translated = data[0].map((seg) => (Array.isArray(seg) ? seg[0] || '' : '')).join('').trim();
        const detectedLang = Core.normalizeLangCode(typeof data[2] === 'string' ? data[2] : sl);
        if (translated) return { translated, detectedLang, provider: 'google' };
      }
    } catch (_) {}

    const mmSl = sl === 'auto' ? 'autodetect' : sl;
    const mmUrl = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=${encodeURIComponent(
      `${mmSl}|${tl}`
    )}`;
    const mm = await crossOriginGetJson(mmUrl);
    const translated = String(mm?.responseData?.translatedText || '').trim();
    const detectedLang = Core.normalizeLangCode(mm?.responseData?.detectedLanguage || sl);
    if (!translated) throw new Error('Terjemahan gagal');
    return { translated, detectedLang, provider: 'mymemory' };
  }

  function pumpTrQueue() {
    while (trActiveWorkers < 3 && trQueue.length > 0) {
      const job = trQueue.shift();
      trActiveWorkers += 1;
      translateRawRequest(job.text, job.sl, job.tl)
        .then((res) => {
          trCache.set(job.cacheKey, res);
          saveTrCacheSoon();
          state.trStatsCount += 1;
          job.resolve(res);
        })
        .catch(job.reject)
        .finally(() => {
          trInflight.delete(job.cacheKey);
          setTimeout(() => {
            trActiveWorkers -= 1;
            pumpTrQueue();
          }, 90);
        });
    }
  }

  function translateText(text, sl = 'auto', tl = 'id', highPriority = false) {
    const clean = String(text || '').trim();
    if (!clean) return Promise.resolve({ translated: '', detectedLang: sl, provider: 'none' });
    const cacheKey = `${sl}|${tl}|${clean}`;
    if (trCache.has(cacheKey)) return Promise.resolve(trCache.get(cacheKey));
    if (trInflight.has(cacheKey)) return trInflight.get(cacheKey);

    const p = new Promise((resolve, reject) => {
      const job = { text: clean, sl, tl, cacheKey, resolve, reject };
      if (highPriority) trQueue.unshift(job);
      else trQueue.push(job);
      pumpTrQueue();
    });
    trInflight.set(cacheKey, p);
    return p;
  }

  // ---- Chat & DM DOM Integration ----
  function setReactInputValue(el, value) {
    if (!el) return;
    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const desc = Object.getOwnPropertyDescriptor(proto, 'value');
    if (desc && typeof desc.set === 'function') desc.set.call(el, value);
    else el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function injectChatPageStyles() {
    if (document.getElementById('ph-chat-styles')) return;
    const style = document.createElement('style');
    style.id = 'ph-chat-styles';
    style.textContent = `
      .ph-msg-tr-btn {
        display: inline-flex; align-items: center; justify-content: center;
        margin-left: 5px; padding: 1px 5px; border-radius: 5px;
        border: 1px solid rgba(148,163,184,0.28); background: rgba(15,23,42,0.72);
        color: #94a3b8; font: 700 10px/1.3 Inter, system-ui, sans-serif;
        cursor: pointer; vertical-align: middle; opacity: 0.72; transition: opacity .15s, color .15s, border-color .15s;
      }
      .ph-msg-tr-btn:hover { opacity: 1; color: #fde68a; border-color: rgba(245,158,11,0.6); }
      .ph-tr-line {
        display: flex; flex-wrap: wrap; align-items: baseline; gap: 5px;
        margin-top: 3px; padding: 4px 8px; border-radius: 8px;
        border-left: 2px solid #f59e0b; background: rgba(15,23,42,0.84);
        color: #e2e8f0; font: 500 12px/1.4 Inter, system-ui, sans-serif;
        max-width: 100%; overflow-wrap: anywhere;
      }
      .ph-tr-tag {
        font-size: 9.5px; font-weight: 800; letter-spacing: 0.03em;
        padding: 1px 5px; border-radius: 4px;
        background: rgba(245,158,11,0.18); color: #fcd34d; white-space: nowrap;
      }
      .ph-tr-reply {
        margin-left: auto; border: 1px solid rgba(56,189,248,0.4);
        background: rgba(56,189,248,0.12); color: #7dd3fc;
        border-radius: 5px; padding: 1px 6px; font: 700 10px/1.3 Inter, system-ui, sans-serif;
        cursor: pointer; white-space: nowrap;
      }
      .ph-tr-reply:hover { background: rgba(56,189,248,0.25); color: #e0f2fe; }
      .ph-composer-bar {
        display: flex; align-items: center; gap: 4px; flex-wrap: wrap;
        padding: 4px 6px; margin-bottom: 4px; border-radius: 8px;
        background: rgba(11,18,32,0.88); border: 1px solid rgba(148,163,184,0.2);
        font: 600 11px/1.2 Inter, system-ui, sans-serif; color: #cbd5e1;
      }
      .ph-c-btn {
        border: 1px solid rgba(148,163,184,0.25); background: rgba(30,41,59,0.75);
        color: #cbd5e1; border-radius: 6px; padding: 3px 6px;
        font: 700 10.5px/1.2 Inter, system-ui, sans-serif; cursor: pointer;
      }
      .ph-c-btn:hover { border-color: rgba(245,158,11,0.6); color: #fde68a; }
      .ph-c-btn.active { background: rgba(245,158,11,0.22); border-color: rgba(245,158,11,0.75); color: #fde68a; }
      .ph-c-btn.go { background: rgba(16,185,129,0.2); border-color: rgba(16,185,129,0.6); color: #6ee7b7; }
      .ph-c-btn.go:hover { background: rgba(16,185,129,0.32); color: #ecfdf5; }
      .ph-c-sel {
        height: 22px; padding: 0 5px; border-radius: 6px;
        border: 1px solid rgba(148,163,184,0.25); background: rgba(15,23,42,0.95);
        color: #e2e8f0; font: 700 10.5px/1.2 Inter, system-ui, sans-serif; cursor: pointer;
      }
      .ph-c-status { font-size: 10px; color: #94a3b8; margin-left: auto; }
      .ph-art-bar {
        display: flex; align-items: center; gap: 8px; flex-wrap: wrap;
        margin-top: 14px; padding: 8px 11px; border-radius: 10px;
        background: linear-gradient(135deg, rgba(15,23,42,0.92), rgba(23,35,58,0.92));
        border: 1px solid rgba(245,158,11,0.38);
        font: 600 12px/1.3 Inter, system-ui, sans-serif; color: #e2e8f0;
      }
      .ph-art-btn {
        display: inline-flex; align-items: center; gap: 6px;
        padding: 6px 12px; border-radius: 8px;
        border: 1px solid rgba(245,158,11,0.65); background: rgba(245,158,11,0.2);
        color: #fde68a; font: 700 12px/1.2 Inter, system-ui, sans-serif;
        cursor: pointer; transition: background .15s, transform .12s;
      }
      .ph-art-btn:hover { background: rgba(245,158,11,0.32); transform: translateY(-1px); }
      .ph-art-btn:disabled { opacity: 0.6; cursor: wait; transform: none; }
      .ph-art-btn.alt {
        border-color: rgba(16,185,129,0.55); background: rgba(16,185,129,0.18); color: #6ee7b7;
      }
      .ph-art-btn.alt:hover { background: rgba(16,185,129,0.3); }
      .ph-art-badge {
        display: inline-flex; align-items: center; gap: 4px;
        padding: 3px 8px; border-radius: 999px; font-size: 11px; font-weight: 700;
        background: rgba(56,189,248,0.14); border: 1px solid rgba(56,189,248,0.35); color: #7dd3fc;
      }
      .ph-art-status { font-size: 11.5px; color: #94a3b8; }
      .ph-art-title-tr {
        margin-top: 8px; padding: 8px 11px; border-radius: 10px;
        border-left: 3px solid #f59e0b; background: rgba(245,158,11,0.09);
        color: #fef3c7; font-size: 1.35rem; font-weight: 700; line-height: 1.3;
      }
      .ph-art-title-tr small {
        display: block; font-size: 11px; font-weight: 700; color: #fbbf24; margin-bottom: 3px;
      }
      .ph-art-body-tr {
        border-left: 2px solid rgba(245,158,11,0.45);
        padding-left: 14px;
      }
      .ph-comments-tr-btn {
        margin-left: 10px; padding: 3px 9px; border-radius: 7px;
        border: 1px solid rgba(245,158,11,0.45); background: rgba(245,158,11,0.14);
        color: #fde68a; font: 700 11px/1.3 Inter, system-ui, sans-serif; cursor: pointer;
      }
      .ph-comments-tr-btn:hover { background: rgba(245,158,11,0.26); }
      .ph-train-eta {
        display: inline-flex; align-items: center; gap: 4px;
        margin-top: 5px; padding: 2px 8px; border-radius: 999px;
        background: rgba(245,158,11,0.15); border: 1px solid rgba(245,158,11,0.45);
        color: #fde68a; font: 700 11px/1.35 Inter, system-ui, sans-serif;
        font-variant-numeric: tabular-nums;
      }
      .ph-train-eta.preview {
        margin-top: 0; margin-left: 6px; padding: 1px 6px;
        background: rgba(56,189,248,0.12); border-color: rgba(56,189,248,0.32);
        color: #7dd3fc; font-size: 10px;
      }
      .ph-c-hide {
        margin-left: 4px; border: 1px solid rgba(148,163,184,0.22); background: rgba(15,23,42,0.75);
        color: #94a3b8; border-radius: 6px; padding: 3px 6px;
        font: 700 10px/1.2 Inter, system-ui, sans-serif; cursor: pointer;
      }
      .ph-c-hide:hover { border-color: rgba(239,68,68,0.55); color: #fca5a5; }
      .ph-editor-tr-bar {
        display: flex; align-items: center; gap: 5px; flex-wrap: wrap;
        margin: 0 0 10px; padding: 7px 10px; border-radius: 10px;
        background: linear-gradient(135deg, rgba(13,21,36,0.94), rgba(20,31,52,0.94));
        border: 1px solid rgba(245,158,11,0.4);
        font: 600 11.5px/1.3 Inter, system-ui, sans-serif; color: #e2e8f0;
      }
      html.ph-tr-hidden .ph-msg-tr-btn,
      html.ph-tr-hidden .ph-tr-line,
      html.ph-tr-hidden .ph-msg-host,
      html.ph-tr-hidden .ph-composer-bar,
      html.ph-tr-hidden .ph-art-bar,
      html.ph-tr-hidden .ph-art-title-tr,
      html.ph-tr-hidden .ph-comments-tr-btn,
      html.ph-tr-hidden .ph-editor-tr-bar {
        display: none !important;
      }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  function extractChatMsgText(el) {
    if (!el) return '';
    if (el.getAttribute('data-testid') === 'pm-bubble') {
      const firstP = el.querySelector('p');
      return firstP ? (firstP.innerText || firstP.textContent || '').trim() : '';
    }
    const parts = [];
    for (const node of el.childNodes) {
      if (node.nodeType === Node.TEXT_NODE) {
        parts.push(node.textContent || '');
      } else if (node.nodeType === Node.ELEMENT_NODE) {
        if (node.classList.contains('ph-msg-tr-btn') || node.classList.contains('ph-tr-line')) continue;
        if (node.tagName === 'A') continue;
        parts.push(node.innerText || node.textContent || '');
      }
    }
    let text = parts.join(' ').replace(/\s+/g, ' ').trim();
    if (!text) {
      const cardLink = el.querySelector('a');
      if (cardLink) text = (cardLink.innerText || cardLink.textContent || '').replace(/\s+/g, ' ').trim();
    }
    return text;
  }

  function applyTranslateUiVisibility() {
    if (document.documentElement) {
      document.documentElement.classList.toggle('ph-tr-hidden', Boolean(state.trUiHidden));
    }
    // If user hides translate while viewing a translated article body, restore the original article body cleanly
    if (state.trUiHidden) {
      document.querySelectorAll('.ph-art-body-tr').forEach((trBody) => {
        trBody.style.display = 'none';
        const orig = trBody.previousElementSibling;
        if (orig) orig.style.display = '';
      });
    }
  }

  function setTranslateUiHidden(hidden) {
    state.trUiHidden = Boolean(hidden);
    savePrefs({ trUiHidden: state.trUiHidden });
    applyTranslateUiVisibility();
    if (!state.trUiHidden) scanChatDomSoon();
    scheduleRender();
  }

  function setReplyLanguageEverywhere(langCode, focusNearestInput = false) {
    const norm = Core.normalizeLangCode(langCode) || 'tr';
    if (norm === 'id') return;
    state.trReplyLang = norm;
    state.trBoxTarget = norm;
    savePrefs({ trReplyLang: norm, trBoxTarget: norm });
    document.querySelectorAll('.ph-composer-bar, .ph-editor-tr-bar').forEach((bar) => syncComposerBarLangUI(bar));
    if (focusNearestInput) {
      const visibleInputs = [
        ...document.querySelectorAll(
          'textarea[data-testid="pm-input"], input[data-testid="chat-input"], input[data-testid="comment-composer"], input[data-testid="article-title"], textarea[data-testid="article-body"]'
        )
      ].filter((inp) => inp.offsetParent !== null);
      const target = visibleInputs[visibleInputs.length - 1];
      if (target) target.focus();
    }
    scheduleRender();
  }

  function renderTranslationUnderMessage(anchorHost, result, isManual) {
    const prev = anchorHost.querySelector(':scope > .ph-tr-line');
    if (prev) prev.remove();

    const line = document.createElement('div');
    line.className = 'ph-tr-line';

    const tag = document.createElement('span');
    tag.className = 'ph-tr-tag';
    const srcLabel = Core.langShortLabel(result.detectedLang || 'auto');
    tag.textContent = `${srcLabel} → ID`;

    const txt = document.createElement('span');
    txt.textContent = result.translated;

    line.append(tag, txt);

    const normSrc = Core.normalizeLangCode(result.detectedLang);
    if (normSrc && normSrc !== 'id' && normSrc !== 'ms') {
      const replyBtn = document.createElement('button');
      replyBtn.type = 'button';
      replyBtn.className = 'ph-tr-reply';
      replyBtn.title = `Set bahasa ketikan balas ke ${srcLabel} lalu fokus ke kotak chat`;
      replyBtn.textContent = `↩ Balas ${srcLabel}`;
      replyBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        setReplyLanguageEverywhere(normSrc, true);
      });
      line.append(replyBtn);
    }

    if (isManual) {
      const hideBtn = document.createElement('button');
      hideBtn.type = 'button';
      hideBtn.className = 'ph-msg-tr-btn';
      hideBtn.textContent = '✕';
      hideBtn.title = 'Sembunyikan terjemahan';
      hideBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        line.remove();
      });
      line.append(hideBtn);
    }

    anchorHost.appendChild(line);
  }

  function processSingleMessageEl(el, forceManual = false) {
    const text = extractChatMsgText(el);
    if (!text) return;

    const isPm = el.getAttribute('data-testid') === 'pm-bubble';
    let trHost = isPm ? el : el.parentElement;
    if (!trHost) return;

    if (!isPm) {
      const rowWrap = el.closest('span.group') || el.parentElement;
      if (rowWrap && rowWrap.parentElement) trHost = rowWrap.parentElement;
      let ownHost = el.nextElementSibling;
      if (!ownHost || !ownHost.classList.contains('ph-msg-host')) {
        if (rowWrap && rowWrap.classList.contains('flex')) {
          ownHost = rowWrap.nextElementSibling;
          if (!ownHost || !ownHost.classList.contains('ph-msg-host')) {
            ownHost = document.createElement('div');
            ownHost.className = 'ph-msg-host';
            rowWrap.insertAdjacentElement('afterend', ownHost);
          }
          trHost = ownHost;
        }
      } else {
        trHost = ownHost;
      }
    }

    const btnParent = isPm ? el.querySelector('p:last-of-type') || el : el.closest('span.group') || el.parentElement;
    if (btnParent && !btnParent.querySelector(':scope > .ph-msg-tr-btn')) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ph-msg-tr-btn';
      btn.textContent = '🌐';
      btn.title = 'Terjemahkan pesan ini ke Bahasa Indonesia';
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const curText = extractChatMsgText(el);
        if (!curText) return;
        btn.textContent = '…';
        translateText(curText, 'auto', 'id', true)
          .then((res) => {
            btn.textContent = '🌐';
            if (res && res.translated) renderTranslationUnderMessage(trHost, res, true);
          })
          .catch(() => {
            btn.textContent = '!';
            setTimeout(() => { btn.textContent = '🌐'; }, 1500);
          });
      });
      btnParent.appendChild(btn);
    }

    if (!forceManual) {
      if (el.dataset.phTrText === text) return;
      el.dataset.phTrText = text;
      const oldLine = trHost.querySelector(':scope > .ph-tr-line');
      if (oldLine) oldLine.remove();

      if (!state.trAutoEnabled) return;
      if (!Core.shouldConsiderForAutoTranslate(text)) return;

      translateText(text, 'auto', 'id', false)
        .then((res) => {
          if (!el.isConnected || el.dataset.phTrText !== text) return;
          if (!res || !res.translated) return;
          if (Core.isSkippedAutoLang(res.detectedLang, state.trSkipMode)) return;
          if (Core.isTranslationTooSimilar(text, res.translated)) return;
          renderTranslationUnderMessage(trHost, res, false);
        })
        .catch(() => {});
    }
  }

  function syncComposerBarLangUI(bar) {
    if (!bar) return;
    const lang = state.trReplyLang || 'tr';
    bar.querySelectorAll('.ph-c-lang').forEach((b) => {
      b.classList.toggle('active', b.dataset.lang === lang);
    });
    const sel = bar.querySelector('.ph-c-sel');
    if (sel) sel.value = lang;
    const goBtn = bar.querySelector('.ph-c-go');
    if (goBtn) {
      const prefix = goBtn.dataset.prefix || '🌐 Terjemahkan ke';
      goBtn.textContent = `${prefix} ${Core.langShortLabel(lang)} (Alt+T)`;
    }
  }

  function attachComposerToolbar(inputEl) {
    if (!inputEl || inputEl.dataset.phComposerBound) return;
    // Supports <form> (chat/DM) AND <div class="flex"> (article comment-composer!)
    const anchor = inputEl.closest('form') || inputEl.closest('div.flex') || inputEl.parentElement;
    if (!anchor || !anchor.parentElement) return;
    inputEl.dataset.phComposerBound = '1';

    let lastOriginalText = '';
    const bar = document.createElement('div');
    bar.className = 'ph-composer-bar';
    bar.style.width = '100%';
    bar.style.boxSizing = 'border-box';

    try {
      const parentStyle = window.getComputedStyle(anchor.parentElement);
      const isFlexRow =
        parentStyle.display.includes('flex') && String(parentStyle.flexDirection || '').startsWith('row');
      if (isFlexRow) {
        anchor.parentElement.style.flexWrap = 'wrap';
        bar.style.flex = '0 0 100%';
      } else {
        bar.style.flex = '0 0 auto';
      }
    } catch (_) {
      bar.style.flex = '0 0 auto';
    }

    const quickLangs = [
      { code: 'tr', label: 'Turki 🇹🇷' },
      { code: 'es', label: 'Spanyol 🇪🇸' },
      { code: 'en', label: 'Inggris 🇬🇧' }
    ];
    for (const q of quickLangs) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ph-c-btn ph-c-lang';
      b.dataset.lang = q.code;
      b.textContent = q.label;
      b.addEventListener('click', () => setReplyLanguageEverywhere(q.code, false));
      bar.appendChild(b);
    }

    const sel = document.createElement('select');
    sel.className = 'ph-c-sel';
    sel.setAttribute('aria-label', 'Pilih bahasa tujuan lainnya');
    for (const l of Core.TRANSLATE_LANGS) {
      if (l.code === 'id') continue;
      const opt = document.createElement('option');
      opt.value = l.code;
      opt.textContent = l.short;
      opt.title = l.name;
      sel.appendChild(opt);
    }
    sel.addEventListener('change', () => setReplyLanguageEverywhere(sel.value, false));
    bar.appendChild(sel);

    const goBtn = document.createElement('button');
    goBtn.type = 'button';
    goBtn.className = 'ph-c-btn go ph-c-go';
    goBtn.title = 'Ubah ketikan Bahasa Indonesia menjadi bahasa pilihan (Shortcut: Alt+T)';
    bar.appendChild(goBtn);

    const undoBtn = document.createElement('button');
    undoBtn.type = 'button';
    undoBtn.className = 'ph-c-btn';
    undoBtn.textContent = '↩ Batal';
    undoBtn.hidden = true;
    undoBtn.title = 'Kembalikan teks Indonesia sebelum diterjemahkan';
    bar.appendChild(undoBtn);

    const status = document.createElement('span');
    status.className = 'ph-c-status';
    bar.appendChild(status);

    const hideBtn = document.createElement('button');
    hideBtn.type = 'button';
    hideBtn.className = 'ph-c-hide';
    hideBtn.textContent = '✕ Sembunyikan';
    hideBtn.title = 'Sembunyikan fitur translate agar tampilan kembali normal (bisa dimunculkan lagi lewat tombol 🌐 di kanan bawah atau Alt+Shift+T)';
    hideBtn.addEventListener('click', () => setTranslateUiHidden(true));
    bar.appendChild(hideBtn);

    async function runTranslateInput() {
      const raw = String(inputEl.value || '').trim();
      if (!raw) {
        status.textContent = 'Ketik pesan dulu…';
        setTimeout(() => { status.textContent = ''; }, 1400);
        inputEl.focus();
        return;
      }
      const tl = state.trReplyLang || 'tr';
      goBtn.disabled = true;
      status.textContent = 'Menerjemahkan…';
      try {
        const res = await translateText(raw, 'id', tl, true);
        if (res && res.translated) {
          lastOriginalText = raw;
          const maxLen = Core.toNum(inputEl.getAttribute('maxlength'), 0);
          let out = res.translated;
          if (maxLen > 0 && out.length > maxLen) {
            out = out.slice(0, maxLen);
            status.textContent = `Dipotong ${maxLen} huruf`;
          } else {
            status.textContent = `✓ Jadi ${Core.langShortLabel(tl)}`;
          }
          setReactInputValue(inputEl, out);
          undoBtn.hidden = false;
          inputEl.focus();
        }
      } catch (_) {
        status.textContent = 'Gagal, coba lagi';
      } finally {
        goBtn.disabled = false;
        setTimeout(() => {
          if (status.textContent.startsWith('✓')) status.textContent = '';
        }, 2500);
      }
    }

    goBtn.addEventListener('click', runTranslateInput);
    undoBtn.addEventListener('click', () => {
      if (lastOriginalText) {
        setReactInputValue(inputEl, lastOriginalText);
        undoBtn.hidden = true;
        status.textContent = 'Dikembalikan';
        setTimeout(() => { status.textContent = ''; }, 1200);
        inputEl.focus();
      }
    });

    inputEl.addEventListener('keydown', (e) => {
      if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && String(e.key || '').toLowerCase() === 't') {
        e.preventDefault();
        runTranslateInput();
      }
    });

    syncComposerBarLangUI(bar);
    anchor.insertAdjacentElement('beforebegin', bar);
  }

  // ---- Press Article Editor Translator (/press/new & article edit: Alt+T for Title + Body) ----
  async function translateLongTextFromId(text, tl) {
    const chunks = Core.splitTextForTranslation(text, 1100);
    if (chunks.length === 0) return '';
    const out = [];
    for (const ch of chunks) {
      const res = await translateText(ch, 'id', tl, true);
      out.push(res.translated || ch);
    }
    return out.join(' ');
  }

  async function translateMarkdownFromId(markdownText, tl, onProgress) {
    const lines = String(markdownText || '').split('\n');
    const outLines = [...lines];
    const workItems = [];
    for (let i = 0; i < lines.length; i++) {
      const parsed = Core.splitMarkdownLinePrefix(lines[i]);
      if (!parsed.skip && Core.shouldConsiderForAutoTranslate(parsed.body)) {
        workItems.push({ index: i, prefix: parsed.prefix, body: parsed.body });
      }
    }
    let done = 0;
    await Promise.all(
      workItems.map(async (item) => {
        const tr = await translateLongTextFromId(item.body, tl);
        done += 1;
        if (onProgress) onProgress(done, workItems.length);
        outLines[item.index] = `${item.prefix}${tr || item.body}`;
      })
    );
    return outLines.join('\n');
  }

  function attachArticleEditorTranslator() {
    const editorConsole = document.querySelector('section[data-testid="editor-console"]');
    const titleInput = document.querySelector('input[data-testid="article-title"]');
    if (!editorConsole && !titleInput) return;
    if (titleInput && titleInput.dataset.phEditorBound) return;
    if (titleInput) titleInput.dataset.phEditorBound = '1';

    const anchor = titleInput || document.querySelector('div[data-testid="editor-toolbar"]');
    if (!anchor || !anchor.parentElement) return;
    if (anchor.parentElement.querySelector(':scope > .ph-editor-tr-bar')) return;

    let savedOrigTitle = '';
    let savedOrigBody = '';

    const bar = document.createElement('div');
    bar.className = 'ph-editor-tr-bar';

    const lbl = document.createElement('span');
    lbl.textContent = '✍️ Tulis Artikel Bahasa Asing:';
    lbl.style.fontWeight = '800';
    lbl.style.color = '#fde68a';
    bar.appendChild(lbl);

    const quickLangs = [
      { code: 'tr', label: 'Turki 🇹🇷' },
      { code: 'es', label: 'Spanyol 🇪🇸' },
      { code: 'en', label: 'Inggris 🇬🇧' }
    ];
    for (const q of quickLangs) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ph-c-btn ph-c-lang';
      b.dataset.lang = q.code;
      b.textContent = q.label;
      b.addEventListener('click', () => setReplyLanguageEverywhere(q.code, false));
      bar.appendChild(b);
    }

    const sel = document.createElement('select');
    sel.className = 'ph-c-sel';
    sel.setAttribute('aria-label', 'Pilih bahasa artikel');
    for (const l of Core.TRANSLATE_LANGS) {
      if (l.code === 'id') continue;
      const opt = document.createElement('option');
      opt.value = l.code;
      opt.textContent = l.short;
      opt.title = l.name;
      sel.appendChild(opt);
    }
    sel.addEventListener('change', () => setReplyLanguageEverywhere(sel.value, false));
    bar.appendChild(sel);

    const goBtn = document.createElement('button');
    goBtn.type = 'button';
    goBtn.className = 'ph-c-btn go ph-c-go';
    goBtn.dataset.prefix = '🌐 Terjemahkan Judul & Isi ke';
    goBtn.title = 'Terjemahkan Judul & Isi Artikel dari Bahasa Indonesia ke bahasa pilihan (Shortcut: Alt+T)';
    bar.appendChild(goBtn);

    const undoBtn = document.createElement('button');
    undoBtn.type = 'button';
    undoBtn.className = 'ph-c-btn';
    undoBtn.textContent = '↩ Kembalikan Asli';
    undoBtn.hidden = true;
    bar.appendChild(undoBtn);

    const status = document.createElement('span');
    status.className = 'ph-c-status';
    bar.appendChild(status);

    const hideBtn = document.createElement('button');
    hideBtn.type = 'button';
    hideBtn.className = 'ph-c-hide';
    hideBtn.textContent = '✕ Sembunyikan';
    hideBtn.title = 'Sembunyikan fitur translate (Alt+Shift+T atau tombol 🌐 di kanan bawah untuk memunculkan lagi)';
    hideBtn.addEventListener('click', () => setTranslateUiHidden(true));
    bar.appendChild(hideBtn);

    function waitMs(ms) {
      return new Promise((r) => setTimeout(r, ms));
    }

    async function ensureMarkdownTextarea() {
      let ta = document.querySelector('textarea[data-testid="article-body"]');
      if (ta) return { ta, switchedFromVisual: false };
      const mdBtn = document.querySelector('button[data-testid="editor-mode-markdown"]');
      if (mdBtn) {
        mdBtn.click();
        for (let i = 0; i < 12; i++) {
          await waitMs(60);
          ta = document.querySelector('textarea[data-testid="article-body"]');
          if (ta) return { ta, switchedFromVisual: true };
        }
      }
      return { ta: null, switchedFromVisual: false };
    }

    async function switchBackToVisual() {
      const visBtn = document.querySelector('button[data-testid="editor-mode-visual"]');
      if (visBtn) {
        await waitMs(70);
        visBtn.click();
      }
    }

    async function runTranslateArticleEditor(scope = 'both') {
      const tl = state.trReplyLang || 'tr';
      const tlName = Core.langFullNameId(tl);
      goBtn.disabled = true;
      status.textContent = `Menerjemahkan ke ${tlName}…`;

      try {
        const curTitleInput = document.querySelector('input[data-testid="article-title"]');
        const rawTitle = curTitleInput ? String(curTitleInput.value || '').trim() : '';

        let switchedFromVisual = false;
        let ta = null;
        if (scope === 'both' || scope === 'body') {
          const ensured = await ensureMarkdownTextarea();
          ta = ensured.ta;
          switchedFromVisual = ensured.switchedFromVisual;
        }
        const rawBody = ta ? String(ta.value || '') : '';

        if ((scope === 'title' && !rawTitle) || (scope === 'body' && !rawBody.trim()) || (scope === 'both' && !rawTitle && !rawBody.trim())) {
          status.textContent = 'Ketik judul atau isi artikel dulu…';
          if (switchedFromVisual) await switchBackToVisual();
          return;
        }

        if ((scope === 'both' || scope === 'title') && curTitleInput && rawTitle) {
          savedOrigTitle = rawTitle;
          const trTitle = await translateLongTextFromId(rawTitle, tl);
          if (trTitle) {
            const maxLen = Core.toNum(curTitleInput.getAttribute('maxlength'), 120);
            setReactInputValue(curTitleInput, trTitle.slice(0, maxLen));
          }
        }

        if ((scope === 'both' || scope === 'body') && ta && rawBody.trim()) {
          savedOrigBody = rawBody;
          const trBody = await translateMarkdownFromId(rawBody, tl, (done, tot) => {
            status.textContent = `Menerjemahkan bagian ${done}/${tot}…`;
          });
          if (trBody) {
            const maxLen = Core.toNum(ta.getAttribute('maxlength'), 20000);
            setReactInputValue(ta, trBody.slice(0, maxLen));
          }
        }

        if (switchedFromVisual) await switchBackToVisual();

        // Also sync article language dropdown if matching option exists
        const localeSel = document.querySelector('select[data-testid="article-locale"]');
        if (localeSel) {
          const matchOpt = [...localeSel.options].find(
            (o) => o.value.toLowerCase() === tl.toLowerCase() || o.value.toLowerCase().startsWith(tl.toLowerCase().split('-')[0])
          );
          if (matchOpt) {
            const desc = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
            if (desc && desc.set) desc.set.call(localeSel, matchOpt.value);
            else localeSel.value = matchOpt.value;
            localeSel.dispatchEvent(new Event('change', { bubbles: true }));
          }
        }

        undoBtn.hidden = false;
        status.textContent = `✓ Selesai diterjemahkan ke ${tlName}`;
      } catch (_) {
        status.textContent = 'Gagal menerjemahkan, coba lagi.';
      } finally {
        goBtn.disabled = false;
      }
    }

    goBtn.addEventListener('click', () => runTranslateArticleEditor('both'));
    undoBtn.addEventListener('click', async () => {
      const curTitleInput = document.querySelector('input[data-testid="article-title"]');
      if (curTitleInput && savedOrigTitle) setReactInputValue(curTitleInput, savedOrigTitle);
      if (savedOrigBody) {
        const { ta, switchedFromVisual } = await ensureMarkdownTextarea();
        if (ta) setReactInputValue(ta, savedOrigBody);
        if (switchedFromVisual) await switchBackToVisual();
      }
      undoBtn.hidden = true;
      status.textContent = 'Dikembalikan ke Bahasa Indonesia';
    });

    // Bind Alt+T shortcut directly on article title, markdown textarea, and visual editor!
    if (titleInput) {
      titleInput.addEventListener('keydown', (e) => {
        if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && String(e.key || '').toLowerCase() === 't') {
          e.preventDefault();
          runTranslateArticleEditor('title');
        }
      });
    }
    if (editorConsole && !editorConsole.dataset.phKeyBound) {
      editorConsole.dataset.phKeyBound = '1';
      editorConsole.addEventListener('keydown', (e) => {
        if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && String(e.key || '').toLowerCase() === 't') {
          const t = e.target;
          if (t && (t.getAttribute?.('data-testid') === 'article-body' || t.closest?.('[data-testid="article-visual"]'))) {
            e.preventDefault();
            runTranslateArticleEditor('body');
          }
        }
      });
    }

    syncComposerBarLangUI(bar);
    anchor.insertAdjacentElement('beforebegin', bar);
  }

  let chatScanTimer = null;
  function scanChatDomSoon() {
    if (chatScanTimer) return;
    chatScanTimer = setTimeout(() => {
      chatScanTimer = null;
      scanChatDomNow();
    }, 180);
  }

  // ---- 1-Click Press Article Translator (/press/article/...) with Auto Language Detection ----
  async function translateLongTextToId(text, sl = 'auto') {
    const chunks = Core.splitTextForTranslation(text, 1100);
    if (chunks.length === 0) return { translated: '', detectedLang: sl };
    const out = [];
    let detected = sl === 'auto' ? '' : sl;
    for (let i = 0; i < chunks.length; i++) {
      const res = await translateText(chunks[i], detected || sl, 'id', true);
      if (!detected && res.detectedLang) detected = res.detectedLang;
      out.push(res.translated || chunks[i]);
    }
    return { translated: out.join(' '), detectedLang: detected || sl };
  }

  function attachArticleTranslator() {
    if (!window.location.pathname.includes('/press/article/')) return;
    const bodyLangWrap = document.querySelector('[data-testid="article-body-lang"]');
    if (!bodyLangWrap) return;
    const articleEl = bodyLangWrap.closest('article') || bodyLangWrap.parentElement;
    if (!articleEl) return;

    const titleEl = articleEl.querySelector('h1');
    const origBodyMd = bodyLangWrap.querySelector('.article-md') || bodyLangWrap.firstElementChild;
    if (!origBodyMd) return;

    // Identify current article by URL + title so SPA route transitions re-bind cleanly
    const sig = `${window.location.pathname}|${(titleEl?.textContent || '').trim()}`;
    if (bodyLangWrap.dataset.phArtSig === sig && articleEl.querySelector('.ph-art-bar')) return;
    bodyLangWrap.dataset.phArtSig = sig;

    // Clean up any stale bars/translations from previous SPA article
    articleEl.querySelectorAll('.ph-art-bar, .ph-art-title-tr, .ph-art-body-tr').forEach((n) => n.remove());
    origBodyMd.style.display = '';

    const declaredLang = Core.normalizeLangCode(
      bodyLangWrap.getAttribute('lang') || titleEl?.getAttribute('lang') || ''
    );

    const bar = document.createElement('div');
    bar.className = 'ph-art-bar';

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ph-art-btn';
    btn.textContent = '🌐 Terjemahkan Artikel ke Indonesia';

    const badge = document.createElement('span');
    badge.className = 'ph-art-badge';
    badge.textContent = declaredLang
      ? `Bahasa: ${Core.langFullNameId(declaredLang)}`
      : 'Deteksi bahasa otomatis';

    const status = document.createElement('span');
    status.className = 'ph-art-status';

    const hideArtBtn = document.createElement('button');
    hideArtBtn.type = 'button';
    hideArtBtn.className = 'ph-c-hide';
    hideArtBtn.style.marginLeft = 'auto';
    hideArtBtn.textContent = '✕ Sembunyikan';
    hideArtBtn.title = 'Sembunyikan tombol translate agar tampilan normal (klik 🌐 di kanan bawah atau Alt+Shift+T untuk memunculkan lagi)';
    hideArtBtn.addEventListener('click', () => setTranslateUiHidden(true));

    bar.append(btn, badge, status, hideArtBtn);
    bodyLangWrap.insertAdjacentElement('beforebegin', bar);

    let showingTranslated = false;
    let translatedTitleEl = null;
    let translatedBodyEl = null;
    let detectedLang = '';

    async function toggleTranslateArticle() {
      // Instant toggle if already translated
      if (translatedBodyEl) {
        showingTranslated = !showingTranslated;
        origBodyMd.style.display = showingTranslated ? 'none' : '';
        translatedBodyEl.style.display = showingTranslated ? '' : 'none';
        if (translatedTitleEl) translatedTitleEl.style.display = showingTranslated ? '' : 'none';
        btn.textContent = showingTranslated
          ? '↩ Tampilkan Bahasa Asli'
          : '🌐 Tampilkan Terjemahan Indonesia';
        btn.classList.toggle('alt', showingTranslated);
        status.textContent = showingTranslated
          ? `Menampilkan terjemahan Indonesia`
          : `Menampilkan bahasa asli (${Core.langFullNameId(detectedLang || declaredLang)})`;
        return;
      }

      btn.disabled = true;
      btn.textContent = '⏳ Mendeteksi bahasa & menerjemahkan…';
      status.textContent = 'Memproses judul & isi artikel…';

      try {
        // 1. Detect language automatically using title + sample of first paragraphs (never blindly trust lang attr)
        const rawTitle = (titleEl?.textContent || '').trim();
        const clonedBody = origBodyMd.cloneNode(true);
        clonedBody.classList.add('ph-art-body-tr');

        // Collect leaf text blocks inside cloned body (keeps images, formatting wrappers & React DOM untouched!)
        const blockCandidates = [...clonedBody.querySelectorAll('h1, h2, h3, h4, h5, p, li, figcaption, td, th')];
        const blocks = [];
        for (const el of blockCandidates) {
          // Skip parent blocks that contain nested blocks
          if (el.querySelector('p, li, h1, h2, h3, h4, h5')) continue;
          const text = (el.textContent || '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
          if (!Core.shouldConsiderForAutoTranslate(text)) continue;
          const hasMedia = Boolean(el.querySelector('img, iframe, video, svg, .md-figure'));
          blocks.push({ el, text, hasMedia });
        }

        // Also support plain text blockquotes/divs with no <p> children
        if (blocks.length === 0) {
          const fallbackText = (clonedBody.textContent || '').replace(/\u00a0/g, ' ').trim();
          if (Core.shouldConsiderForAutoTranslate(fallbackText)) {
            blocks.push({ el: clonedBody, text: fallbackText, hasMedia: Boolean(clonedBody.querySelector('img')) });
          }
        }

        // Translate title first with sl='auto' to auto-detect source language
        let titleTranslated = '';
        if (rawTitle && Core.shouldConsiderForAutoTranslate(rawTitle)) {
          const tRes = await translateLongTextToId(rawTitle, 'auto');
          titleTranslated = tRes.translated;
          detectedLang = tRes.detectedLang || '';
        }

        // If title was short/ambiguous or empty, verify detected language from first substantial paragraph
        if ((!detectedLang || detectedLang === 'auto') && blocks.length > 0) {
          const probe = await translateLongTextToId(blocks[0].text.slice(0, 600), 'auto');
          if (probe.detectedLang) detectedLang = probe.detectedLang;
        } else if (blocks.length > 0) {
          // Also double-check language on first long paragraph (more reliable than short titles/names)
          const longBlock = blocks.find((b) => b.text.length >= 40) || blocks[0];
          const probeRes = await translateLongTextToId(longBlock.text.slice(0, 500), 'auto');
          if (probeRes.detectedLang && probeRes.detectedLang !== 'auto') {
            detectedLang = probeRes.detectedLang;
          }
        }

        const normDetected = Core.normalizeLangCode(detectedLang || declaredLang);
        const langName = Core.langFullNameId(normDetected);
        badge.textContent = `Terdeteksi: ${langName} (${Core.langShortLabel(normDetected)}) → Indonesia`;

        if (normDetected === 'id') {
          status.textContent = 'Artikel ini sudah berbahasa Indonesia.';
          btn.disabled = false;
          btn.textContent = '🌐 Terjemahkan Artikel ke Indonesia';
          return;
        }

        // Translate all blocks in parallel batches (3 at a time via queue) with live progress
        let doneCount = 0;
        const totalCount = blocks.length;
        const srcLangForBlocks = normDetected || 'auto';

        await Promise.all(
          blocks.map(async (b) => {
            const res = await translateLongTextToId(b.text, srcLangForBlocks);
            doneCount += 1;
            status.textContent = `Menerjemahkan paragraf ${doneCount}/${totalCount}…`;
            if (!res.translated) return;
            if (b.hasMedia) {
              const note = document.createElement('div');
              note.className = 'ph-tr-line';
              note.textContent = res.translated;
              b.el.appendChild(note);
            } else {
              b.el.textContent = res.translated;
            }
          })
        );

        // Render translated title box right under original <h1>
        if (titleEl && titleTranslated && !Core.isTranslationTooSimilar(rawTitle, titleTranslated)) {
          translatedTitleEl = document.createElement('div');
          translatedTitleEl.className = 'ph-art-title-tr';
          const lbl = document.createElement('small');
          lbl.textContent = `Terjemahan Judul (${langName} → Indonesia)`;
          const span = document.createElement('span');
          span.textContent = titleTranslated;
          translatedTitleEl.append(lbl, span);
          titleEl.insertAdjacentElement('afterend', translatedTitleEl);
        }

        // Insert cloned translated body as sibling (React-safe: never mutates React's original DOM children!)
        translatedBodyEl = clonedBody;
        origBodyMd.insertAdjacentElement('afterend', translatedBodyEl);
        origBodyMd.style.display = 'none';
        showingTranslated = true;

        btn.disabled = false;
        btn.textContent = '↩ Tampilkan Bahasa Asli';
        btn.classList.add('alt');
        status.textContent = `Selesai diterjemahkan (${totalCount} bagian).`;
      } catch (_) {
        btn.disabled = false;
        btn.textContent = '🌐 Coba Terjemahkan Lagi';
        status.textContent = 'Gagal menghubungi layanan terjemahan, coba klik lagi.';
      }
    }

    btn.addEventListener('click', toggleTranslateArticle);
  }

  function attachArticleCommentsTranslator() {
    const section = document.querySelector('section[data-testid="comments-section"]');
    if (!section) return;

    // Add "Terjemahkan Komentar" button in comments header
    const header = section.querySelector('header');
    if (header && !header.querySelector('.ph-comments-tr-btn')) {
      const btnAll = document.createElement('button');
      btnAll.type = 'button';
      btnAll.className = 'ph-comments-tr-btn';
      btnAll.textContent = '🌐 Terjemahkan Semua Komentar';
      btnAll.addEventListener('click', () => {
        const items = section.querySelectorAll('div[data-testid="comment-item"]');
        items.forEach((item) => {
          const p = item.querySelector('p.whitespace-pre-wrap') || item.querySelector('p');
          if (!p) return;
          const text = (p.innerText || p.textContent || '').trim();
          if (!Core.shouldConsiderForAutoTranslate(text)) return;
          translateText(text, 'auto', 'id', true)
            .then((res) => {
              if (res && res.translated && !Core.isTranslationTooSimilar(text, res.translated)) {
                renderTranslationUnderMessage(item, res, true);
              }
            })
            .catch(() => {});
        });
      });
      header.appendChild(btnAll);
    }

    // Also process each comment item (manual 🌐 button + auto-translate foreign comments)
    section.querySelectorAll('div[data-testid="comment-item"]').forEach((item) => {
      const p = item.querySelector('p.whitespace-pre-wrap') || item.querySelector('p');
      if (!p) return;
      const text = (p.innerText || p.textContent || '').trim();
      if (!text) return;

      const tools = item.querySelector('[data-testid="comment-tools"]') || p;
      if (tools && !item.querySelector('.ph-msg-tr-btn')) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'ph-msg-tr-btn';
        btn.textContent = '🌐';
        btn.title = 'Terjemahkan komentar ini ke Bahasa Indonesia';
        btn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          btn.textContent = '…';
          translateText(text, 'auto', 'id', true)
            .then((res) => {
              btn.textContent = '🌐';
              if (res && res.translated) renderTranslationUnderMessage(item, res, true);
            })
            .catch(() => {
              btn.textContent = '!';
              setTimeout(() => { btn.textContent = '🌐'; }, 1400);
            });
        });
        tools.appendChild(btn);
      }

      if (item.dataset.phTrText === text) return;
      item.dataset.phTrText = text;
      if (!state.trAutoEnabled || !Core.shouldConsiderForAutoTranslate(text)) return;
      translateText(text, 'auto', 'id', false)
        .then((res) => {
          if (!item.isConnected || item.dataset.phTrText !== text) return;
          if (!res || !res.translated) return;
          if (Core.isSkippedAutoLang(res.detectedLang, state.trSkipMode)) return;
          if (Core.isTranslationTooSimilar(text, res.translated)) return;
          renderTranslationUnderMessage(item, res, false);
        })
        .catch(() => {});
    });
  }

  // ---- Training Completion Clock (WIB) directly inside Dashboard LATIHAN card ----
  function annotateTrainingClockOnPage() {
    if (!document.body) return;
    const active = getActiveTraining(state.me);

    // Match ONLY the exact leaf element ("BERLATIH KE LV 177") so parent wrappers never create duplicate badges!
    const leafNodes = document.querySelectorAll('span, p, div');
    const handledRows = new Set();
    for (const el of leafNodes) {
      if (isInsideOurUi(el) || el.children.length > 0) continue;
      const ownTxt = (el.textContent || '').trim();
      if (!/^(?:BERLATIH\s+KE\s+LV|TRAINING\s+TO\s+LV)\s*\d+$/i.test(ownTxt)) continue;

      const row = el.parentElement;
      if (!row || !row.parentElement || handledRows.has(row)) continue;
      handledRows.add(row);

      let etaMs = active ? active.endsAtMs : 0;
      if (!etaMs) {
        const sec = parseDurationTextToSec(row.innerText || row.textContent || '');
        if (sec > 0) etaMs = Date.now() + sec * 1000;
      }
      if (!etaMs) continue;

      const labelText = `🕒 Selesai ${formatWibClock(etaMs)}`;
      // Remove any stray duplicate badges inside the same stat block
      const statCard = row.parentElement;
      const existing = [...statCard.querySelectorAll('.ph-train-eta.active-eta')];
      let badge = existing[0];
      for (let i = 1; i < existing.length; i++) existing[i].remove();

      if (!badge) {
        badge = document.createElement('div');
        badge.className = 'ph-train-eta active-eta';
        row.insertAdjacentElement('afterend', badge);
      }
      if (badge.textContent !== labelText) badge.textContent = labelText;
    }

    // Also add subtle WIB finish-time preview on unstarted training buttons ("LATIH · LV ...")
    document.querySelectorAll('button').forEach((btn) => {
      if (isInsideOurUi(btn)) return;
      const clone = btn.cloneNode(true);
      clone.querySelectorAll('.ph-train-eta').forEach((n) => n.remove());
      const txt = (clone.textContent || '').trim();
      if (!/(?:LATIH|TRAIN)\s*[·•-]\s*LV\s*\d+/i.test(txt)) return;
      const sec = parseDurationTextToSec(txt);
      if (sec <= 0) return;
      const etaText = `→ ${formatWibClock(Date.now() + sec * 1000)}`;
      let tag = btn.querySelector('.ph-train-eta.preview');
      if (!tag) {
        tag = document.createElement('span');
        tag.className = 'ph-train-eta preview';
        const targetHolder = btn.lastElementChild || btn;
        targetHolder.appendChild(tag);
      }
      if (tag.textContent !== etaText) tag.textContent = etaText;
    });
  }

  function getEffectiveWageFxRate() {
    const fx = state.localAndFx;
    if (state.wageFxMode === 'mint') return fx.mintRate || 10;
    if (state.wageFxMode === 'fx_buy') return fx.bestLocalPerGold || fx.bestSellGoldToLocal || fx.mintRate || 10;
    // Default 'fx_sell': best rate selling Gold -> EUC on FX (or Bank mintRate 10 if FX not loaded)
    return fx.bestSellGoldToLocal || fx.bestLocalPerGold || fx.mintRate || 10;
  }

  function buildWorkforceSummaryForCompany(companyId, snap) {
    if (!companyId) return null;
    const wf = state.workforceByCompanyId[companyId];
    if (!wf || !Array.isArray(wf.workers)) return null;
    const comp = state.companies.find((c) => c.id === companyId) || snap.rawCompany;
    if (!comp) return null;

    const isRaw = Core.isCompanyRaw(comp);
    const prodItem = String(comp.produces || (isRaw ? 'IRON_RAW' : 'WEAPON')).toUpperCase();
    const tier = String(comp.tier || 'T1').toUpperCase();
    const slotKey = `${prodItem}:${tier}`;
    const itemName = Core.itemDisplayName(prodItem, tier);
    const marketPrice =
      slotKey === snap.rawSlotKey
        ? snap.rawPriceGold
        : slotKey === snap.mfgSlotKey
        ? snap.mfgPriceGold
        : state.globalBook[slotKey]?.bestAsk || 0;
    const netSellPriceGold = marketPrice * (1 - snap.taxes.effectiveExportTaxRate);
    const req = isRaw ? { rawItem: '', unitsPerOutput: 0 } : Core.getRawInputForProduct(prodItem, tier);
    const rawSlot = req.rawItem ? `${req.rawItem}:T1` : snap.rawSlotKey;
    const rawPriceGold = rawSlot === snap.rawSlotKey ? snap.rawPriceGold : state.globalBook[rawSlot]?.bestAsk || snap.rawPriceGold;

    const analysis = Core.calcWorkforceAnalysis({
      workforce: wf,
      ownerId: state.me?.id || '',
      isRaw,
      productionTaxRate: snap.taxes.prodTaxRate,
      netSellPriceGold,
      rawPerMfg: req.unitsPerOutput,
      rawPriceGold,
      localPerGold: getEffectiveWageFxRate(),
      currencyCode: snap.taxes.currencyCode
    });

    return { comp, isRaw, itemName, marketPrice, netSellPriceGold, analysis };
  }

  // /company inline overlay removed per user preference; workforce data stays cleanly inside HUD Tab Untung.
  function cleanupCompanyWorkforceOverlay() {
    try {
      document.querySelectorAll('.ph-wf-summary, .ph-wf-badge').forEach((n) => n.remove());
    } catch (_) {}
  }

  // Learns live WTO / Trade Treaty / Taxed tags per offer & sellerState from /global-market DOM rows
  function scrapeGlobalMarketTaxTagsFromDom() {
    if (!window.location.pathname.startsWith('/global-market')) return;
    try {
      let changed = false;
      const nodes = document.querySelectorAll('span[data-testid^="gm-buy-breakdown-"]');
      if (!nodes.length) return;
      const stateByOfferId = new Map();
      for (const b of Object.values(state.globalBook)) {
        for (const o of b.orders || []) {
          if (o.id && o.sellerStateId) stateByOfferId.set(o.id, o.sellerStateId);
        }
      }
      for (const el of nodes) {
        const tid = el.getAttribute('data-testid') || '';
        const offerId = tid.replace('gm-buy-breakdown-', '');
        if (!offerId) continue;
        const txt = (el.textContent || '').toLowerCase();
        let tag = '';
        if (txt.includes('wto') || txt.includes('kerja sama') || txt.includes('cooperation')) tag = 'WTO';
        else if (txt.includes('perjanjian dagang') || txt.includes('trade treaty') || txt.includes('trade agreement')) tag = 'TREATY';
        else if (txt.includes('pajak impor') || txt.includes('import tax')) tag = 'TAXED';
        if (tag && state.gmOfferTaxTags[offerId] !== tag) {
          state.gmOfferTaxTags[offerId] = tag;
          changed = true;
        }
        const sid = stateByOfferId.get(offerId);
        if (sid) {
          if (tag === 'WTO') state.gmWtoStateIds.add(sid);
          else if (tag === 'TREATY') state.gmTreatyStateIds.add(sid);
        }
      }
      if (changed && state.open) scheduleRender();
    } catch (_) {}
  }

  function scanChatDomNow() {
    if (!document.body) return;
    injectChatPageStyles();
    applyTranslateUiVisibility();
    cleanupCompanyWorkforceOverlay();
    scrapeGlobalMarketTaxTagsFromDom();
    document.querySelectorAll('p[data-testid="chat-msg"], div[data-testid="pm-bubble"]').forEach((el) => {
      processSingleMessageEl(el, false);
    });
    document
      .querySelectorAll('input[data-testid="chat-input"], textarea[data-testid="pm-input"], input[data-testid="comment-composer"]')
      .forEach((inp) => {
        attachComposerToolbar(inp);
      });
    attachArticleEditorTranslator();
    attachArticleTranslator();
    attachArticleCommentsTranslator();
    annotateTrainingClockOnPage();
  }

  function isInsideOurUi(node) {
    let cur = node && node.nodeType === Node.ELEMENT_NODE ? node : node?.parentElement;
    while (cur) {
      if (
        cur.id === 'parlamentum-helper-host' ||
        cur.classList?.contains('ph-tr-line') ||
        cur.classList?.contains('ph-msg-host') ||
        cur.classList?.contains('ph-composer-bar') ||
        cur.classList?.contains('ph-msg-tr-btn') ||
        cur.classList?.contains('ph-art-bar') ||
        cur.classList?.contains('ph-art-title-tr') ||
        cur.classList?.contains('ph-art-body-tr') ||
        cur.classList?.contains('ph-comments-tr-btn') ||
        cur.classList?.contains('ph-train-eta') ||
        cur.classList?.contains('ph-wf-summary') ||
        cur.classList?.contains('ph-wf-badge') ||
        cur.classList?.contains('ph-editor-tr-bar')
      ) {
        return true;
      }
      cur = cur.parentElement;
    }
    return false;
  }

  function startChatObserver() {
    if (!document.body || typeof MutationObserver === 'undefined') return;
    scanChatDomNow();
    const obs = new MutationObserver((mutations) => {
      for (const m of mutations) {
        if (isInsideOurUi(m.target)) continue;
        if (m.type === 'characterData' || (m.addedNodes && m.addedNodes.length > 0)) {
          scanChatDomSoon();
          return;
        }
      }
    });
    obs.observe(document.body, { childList: true, subtree: true, characterData: true });

    document.addEventListener(
      'click',
      (e) => {
        const t = e.target;
        if (!t || isInsideOurUi(t)) return;
        if (
          t.closest('section[data-testid="messages-console"]') ||
          t.closest('[data-testid="chat-tabs"]') ||
          t.closest('a[href*="/messages"]')
        ) {
          setTimeout(scanChatDomSoon, 250);
          setTimeout(scanChatDomSoon, 800);
        }
      },
      true
    );
  }

  function scrapeEnergyDrinksFromDom() {
    try {
      const bodyText = document.body ? document.body.innerText || '' : '';
      const patterns = [
        /(?:Minuman\s+Energi|Energy\s+Drink)[^\d\n]{0,24}([\d.,]+)/i,
        /([\d.,]+)\s*(?:×|x)?\s*(?:Minuman\s+Energi|Energy\s+Drink)/i
      ];
      for (const rx of patterns) {
        const m = bodyText.match(rx);
        if (m && m[1]) {
          const parsed = Number(m[1].replace(/\./g, '').replace(/,/g, ''));
          if (Number.isFinite(parsed) && parsed >= 0 && parsed < 10000000) {
            state.domScrapedDrinks = Math.floor(parsed);
            savePrefs({ lastKnownDrinks: state.domScrapedDrinks });
            return state.domScrapedDrinks;
          }
        }
      }
    } catch (_) {}
    return null;
  }

  function scrapeLocalCurrencyFromDom(currencyCode) {
    try {
      const code = String(currencyCode || 'EUC').toUpperCase();
      const rxAfter = new RegExp(`([\\d.,]+)\\s*${code}\\b`, 'i');
      const rxBefore = new RegExp(`\\b${code}\\s*[\\r\\n]+\\s*([\\d.,]+)`, 'i');
      const sources = [];
      const header = document.querySelector('header');
      if (header && header.innerText) sources.push(header.innerText);
      const nav = document.querySelector('nav');
      if (nav && nav.innerText) sources.push(nav.innerText);
      if (document.body && document.body.innerText) {
        // Top-right wallet always sits within the first ~600 chars (avoids /company worker wage rows)
        sources.push(document.body.innerText.slice(0, 600));
      }
      for (const txt of sources) {
        const m = txt.match(rxAfter) || txt.match(rxBefore);
        if (m && m[1]) {
          // Header shows e.g. "3,212 EUC" or "3.212 EUC" (thousands separator)
          const clean = m[1].replace(/[.,](?=\d{3}(?:\D|$))/g, '').replace(',', '.');
          const n = Number(clean);
          if (Number.isFinite(n) && n >= 0) {
            state.domScrapedLocalBalance = n;
            savePrefs({ lastKnownLocalBalance: n });
            return n;
          }
        }
      }
    } catch (_) {}
    return null;
  }

  function scrapeActiveRegionSlugFromDom() {
    try {
      const links = document.querySelectorAll('a[href*="/map?region="], a[href*="/region/"]');
      for (const a of links) {
        const href = a.getAttribute('href') || '';
        const m1 = href.match(/[?&]region=([^&]+)/i);
        if (m1 && m1[1]) return decodeURIComponent(m1[1]);
        const m2 = href.match(/\/region\/([^/?#]+)/i);
        if (m2 && m2[1]) return decodeURIComponent(m2[1]);
      }
    } catch (_) {}
    return '';
  }

  async function syncAllLive(userTriggered = false) {
    if (state.syncing) return;
    if (!hasUsableAuth()) loadStoredHeaders();
    if (!hasUsableAuth()) {
      pendingAutoSyncAfterCapture = true;
      state.lastError =
        'Klik salah satu menu di Parlamentum (misalnya Beranda atau Pabrik) agar data otomatis terhubung.';
      scheduleRender();
      return;
    }

    state.syncing = true;
    state.lastError = '';
    scheduleRender();

    try {
      const tasks = [
        apiGet('/api/me'),
        apiGet('/api/companies'),
        apiGet('/api/convoy'),
        state.regionsList.length === 0 || userTriggered ? apiGet('/api/regions') : Promise.resolve(state.regionsList),
        apiGet('/api/global-market'),
        apiGet('/api/global-market/pulse'),
        apiGet('/api/global-market/mine'),
        apiGet('/api/bank'),
        apiGet('/api/market')
      ];
      const results = await Promise.allSettled(tasks);
      const failedAuth = results.filter(
        (r) => r.status === 'rejected' && /HTTP 401|HTTP 403/.test(String(r.reason))
      );
      if (failedAuth.length > 0) {
        const hdrNames = Object.keys(authHeaders).filter((k) => k !== 'content-type' && k !== 'accept');
        if (failedAuth.length >= 3) {
          clearStoredHeaders();
          pendingAutoSyncAfterCapture = true;
        }
        const sampleErr = String(failedAuth[0].reason?.message || failedAuth[0].reason || '');
        state.lastError = `Gagal membaca data akun (${sampleErr}; header: ${hdrNames.join(', ') || 'kosong'}) — muat ulang halaman lalu klik Perbarui.`;
      }

      // Stage 2: Fetch full region details (city rank/mahkota, industry, electricity, military, state taxes)
      const regionTargets = new Set();
      const statesToFetch = new Set();
      const me = state.me;

      function queueRegion(regionId, regionObj) {
        const r = (regionId && state.regionsById[regionId]) || regionObj || null;
        const slug = r?.slug || r?.code || r?.key || '';
        if (slug) regionTargets.add(slug);
        else if (regionId) regionTargets.add(regionId);
      }

      if (me) {
        queueRegion(me.regionId, me.region);
        if (me.citizenStateId) statesToFetch.add(me.citizenStateId);
      }
      const { rawCompany, mfgCompany } = resolveSelectedCompanies();
      if (rawCompany) queueRegion(rawCompany.regionId, rawCompany.region);
      if (mfgCompany) queueRegion(mfgCompany.regionId, mfgCompany.region);
      if (state.combatRegionSlug) regionTargets.add(state.combatRegionSlug);

      // Fallback from top navbar region link (e.g. /map?region=id-maluku) in case /api/regions omits slug
      const domSlug = scrapeActiveRegionSlugFromDom();
      if (domSlug) regionTargets.add(domSlug);

      const regionRes = await Promise.allSettled(
        [...regionTargets].map((key) => apiGet(`/api/regions/${encodeURIComponent(key)}`))
      );
      let currencyCode = '';
      for (const r of regionRes) {
        if (r.status === 'fulfilled' && r.value?.state?.id) {
          statesToFetch.add(r.value.state.id);
          if (!currencyCode && r.value.state.currencyCode) currencyCode = r.value.state.currencyCode;
        }
      }

      const stage3 = [...statesToFetch].map((sid) => apiGet(`/api/states/${encodeURIComponent(sid)}`));
      if (currencyCode) stage3.push(apiGet(`/api/fx/${encodeURIComponent(currencyCode)}`));
      // Also fetch 7-day workforce data for user's selected factories so employee profit analysis is always ready!
      if (rawCompany?.id) stage3.push(apiGet(`/api/company/${encodeURIComponent(rawCompany.id)}/workforce`));
      if (mfgCompany?.id && mfgCompany.id !== rawCompany?.id) {
        stage3.push(apiGet(`/api/company/${encodeURIComponent(mfgCompany.id)}/workforce`));
      }
      await Promise.allSettled(stage3);

      scrapeEnergyDrinksFromDom();
      scrapeLocalCurrencyFromDom(currencyCode || 'EUC');
      scrapeGlobalMarketTaxTagsFromDom();
      state.lastSyncAt = Date.now();
    } catch (err) {
      state.lastError = String(err && err.message ? err.message : err);
    } finally {
      state.syncing = false;
      scheduleRender();
    }
  }

  function resolveSelectedCompanies() {
    const meId = state.me?.id || '';
    const owned = state.companies.filter((c) => !meId || c.ownerId === meId);
    const pool = owned.length > 0 ? owned : state.companies;

    const rawList = pool.filter((c) => Core.isCompanyRaw(c));
    const mfgList = pool.filter((c) => !Core.isCompanyRaw(c));

    rawList.sort((a, b) => {
      const aIron = String(a.produces || '').toUpperCase() === 'IRON_RAW' ? 1 : 0;
      const bIron = String(b.produces || '').toUpperCase() === 'IRON_RAW' ? 1 : 0;
      if (aIron !== bIron) return bIron - aIron;
      return Core.toNum(b.level, 0) - Core.toNum(a.level, 0);
    });
    mfgList.sort((a, b) => {
      const aW1 = String(a.produces || '').toUpperCase() === 'WEAPON' && String(a.tier || '') === 'T1' ? 1 : 0;
      const bW1 = String(b.produces || '').toUpperCase() === 'WEAPON' && String(b.tier || '') === 'T1' ? 1 : 0;
      if (aW1 !== bW1) return bW1 - aW1;
      return Core.toNum(b.level, 0) - Core.toNum(a.level, 0);
    });

    const rawCompany = rawList.find((c) => c.id === state.selectedRawCompanyId) || rawList[0] || null;
    const mfgCompany = mfgList.find((c) => c.id === state.selectedMfgCompanyId) || mfgList[0] || null;
    return { rawList, mfgList, rawCompany, mfgCompany };
  }

  function getRegionDetailForId(regionId) {
    if (!regionId) return null;
    if (state.regionDetailsById[regionId]) return state.regionDetailsById[regionId];
    const summary = state.regionsById[regionId];
    const slug = summary?.slug || summary?.code;
    if (slug && state.regionDetails[slug]) return state.regionDetails[slug];
    // Also check all loaded regionDetails by matching id
    for (const det of Object.values(state.regionDetails)) {
      if (det && det.id === regionId) return det;
    }
    return summary || null;
  }

  function getActiveTraining(me) {
    if (!me) return null;
    const now = Date.now();
    const candidates = [
      { key: 'strength', label: 'Kekuatan', targetLv: Core.toNum(me.strength, 0) + 1, at: me.strengthTrainingEndsAt },
      { key: 'education', label: 'Pendidikan', targetLv: Core.toNum(me.education, 0) + 1, at: me.educationTrainingEndsAt },
      { key: 'economy', label: 'Ekonomi', targetLv: Core.toNum(me.economySkill, 0) + 1, at: me.economyTrainingEndsAt }
    ];
    for (const c of candidates) {
      if (c.at) {
        const ts = Date.parse(c.at);
        if (Number.isFinite(ts) && ts > now) return { key: c.key, label: c.label, targetLv: c.targetLv, endsAtMs: ts };
      }
    }
    return null;
  }

  function buildSnapshot() {
    const me = state.me || {};
    const ov = state.overrides;
    const convoy = Core.parseConvoyBonuses(state.convoy);
    const { rawList, mfgList, rawCompany, mfgCompany } = resolveSelectedCompanies();

    const liveLevel = Core.toNum(me.level, 1);
    const liveStr = Core.toNum(me.strength, 0);
    const liveEdu = Core.toNum(me.education, 0);
    const liveEco = Core.toNum(me.economySkill, 0);
    const liveEnergy = Core.toNum(me.energy, 0);
    const liveEnergyMax = Core.toNum(me.energyMax, Math.min(300, 100 + 5 * (liveLevel - 1)));
    const liveWorkToday = Core.toNum(me.workEnergyToday, 0);
    const liveGold = Core.centiToGold(me.gold, 0);

    const apiDrinks = Core.extractEnergyDrinksFromMe(me);
    const liveDrinks = apiDrinks !== null ? apiDrinks : Core.toNum(state.domScrapedDrinks, 0);

    const livePremium =
      (me.premiumUntil && Date.parse(me.premiumUntil) > Date.now()) || convoy.premium === true;

    const level = ov.level !== '' ? Math.max(1, Core.toNum(ov.level, liveLevel)) : liveLevel;
    const strength = ov.strength !== '' ? Math.max(0, Core.toNum(ov.strength, liveStr)) : liveStr;
    const education = ov.education !== '' ? Math.max(0, Core.toNum(ov.education, liveEdu)) : liveEdu;
    const economySkill = ov.economySkill !== '' ? Math.max(0, Core.toNum(ov.economySkill, liveEco)) : liveEco;
    const workEnergyToday =
      ov.workEnergyToday !== '' ? Math.max(0, Core.toNum(ov.workEnergyToday, liveWorkToday)) : liveWorkToday;
    const energyDrinks =
      ov.energyDrinks !== '' ? Math.max(0, Core.toNum(ov.energyDrinks, liveDrinks)) : liveDrinks;
    const energyMax = Math.min(300, Math.max(100, liveEnergyMax || 100 + 5 * (level - 1)));
    const isPremium = ov.isPremium === 'yes' ? true : ov.isPremium === 'no' ? false : livePremium;
    const { threshold, scale } = Core.getFatigueParams(isPremium);

    const userRegion = getRegionDetailForId(me.regionId);
    const rawRegion = getRegionDetailForId(rawCompany?.regionId || me.regionId) || userRegion;
    const mfgRegion = getRegionDetailForId(mfgCompany?.regionId || me.regionId) || userRegion;

    const rawStateId = rawRegion?.state?.id || me.citizenStateId || '';
    const mfgStateId = mfgRegion?.state?.id || me.citizenStateId || '';
    const userStateId = userRegion?.state?.id || me.citizenStateId || '';

    const rawStateDetail = state.stateDetails[rawStateId] || {};
    const mfgStateDetail = state.stateDetails[mfgStateId] || {};
    const userStateDetail = state.stateDetails[userStateId] || {};

    const liveProdTaxRate = Core.bpsToRate(
      rawRegion?.state?.productionTaxBps ?? rawStateDetail.productionTaxBps,
      0
    );
    const liveExportTaxRate = Core.bpsToRate(
      userRegion?.state?.exportTaxBps ?? rawRegion?.state?.exportTaxBps ?? userStateDetail.exportTaxBps,
      0
    );
    const liveImportTaxRate = Core.bpsToRate(
      userRegion?.state?.importTaxBps ?? rawRegion?.state?.importTaxBps ?? userStateDetail.importTaxBps,
      0
    );
    const liveIncomeTaxRate = Core.bpsToRate(
      userRegion?.state?.incomeTaxBps ?? rawRegion?.state?.incomeTaxBps ?? userStateDetail.incomeTaxBps,
      0
    );

    const sellerIsWto = Core.extractIsWto(userStateDetail) ?? Core.extractIsWto(rawStateDetail);
    const prodTaxRate =
      ov.productionTaxPct !== '' ? Math.max(0, Core.toNum(ov.productionTaxPct, 0) / 100) : liveProdTaxRate;
    const rawExportTaxRate =
      ov.exportTaxPct !== '' ? Math.max(0, Core.toNum(ov.exportTaxPct, 0) / 100) : liveExportTaxRate;
    const rawImportTaxRate =
      ov.importTaxPct !== '' ? Math.max(0, Core.toNum(ov.importTaxPct, 0) / 100) : liveImportTaxRate;
    const effectiveExportTaxRate = state.assumeWtoBuyer && ov.exportTaxPct === '' ? 0 : rawExportTaxRate;
    const effectiveImportTaxRate = state.assumeWtoBuyer && ov.importTaxPct === '' ? 0 : rawImportTaxRate;

    function rateForCompany(company, regionObj, stateObj, levelOverride) {
      if (!company) return null;
      const isRaw = Core.isCompanyRaw(company);
      const compLevel =
        levelOverride !== '' ? Math.max(1, Core.toNum(levelOverride, company.level)) : Core.toNum(company.level, 1);
      const tier = String(company.tier || 'T1').toUpperCase();
      const prodKey = Core.normalizeResourceKey(company.produces);
      const regResKey = Core.normalizeResourceKey(regionObj?.resourceType);
      const matchedResBonus =
        isRaw && prodKey && regResKey && prodKey === regResKey
          ? Core.toNum(regionObj?.resourceBonusPct, 0)
          : 0;

      const idx = regionObj?.infrastructure?.indexes || {};
      const crown = Core.calcCrownMultiplier(regionObj?.city?.rank);
      const cap = regionObj?.capacity || {};
      const mCrowd = Math.max(0.5, 1 - Core.toNum(cap.penaltyPct, 0) / 100);
      const mPioneer = 1 + Core.toNum(cap.pioneerBonusPct, 0) / 100;
      const ideology = Core.extractIdeology(stateObj);
      const isSocialism = ideology.includes('SOCIAL');
      const capitalLost = Core.extractCapitalLost(stateObj);
      const isOwner = !me.id || company.ownerId === me.id;
      const storageCaps = Core.calcCompanyStorageCap(isRaw, compLevel);

      return {
        company,
        compLevel,
        tier,
        isRaw,
        isOwner,
        storageCaps,
        regionName: regionObj?.name || 'Wilayah',
        stateName: regionObj?.state?.name || stateObj?.name || 'Negara',
        cityRank: regionObj?.city?.rank || 0,
        crown,
        hasFullRegionIdx: Boolean(regionObj?.infrastructure?.indexes),
        ...Core.calcProductionRate({
          isRaw,
          economySkill,
          education,
          level,
          companyLevel: compLevel,
          tier,
          resourceBonusPct: matchedResBonus,
          industryIdx: Core.toNum(idx.industry, 0),
          electricityIdx: Core.toNum(idx.electricity, 0),
          crown,
          isSocialism,
          convoyWorkshopPct: convoy.mobileWorkshopPct,
          mCrowd,
          mPioneer,
          capitalLost,
          productionTaxRate: prodTaxRate,
          isOwner,
          productionShareRate: Core.bpsToRate(company.productionShareBps, 1)
        })
      };
    }

    const rawRate = rateForCompany(rawCompany, rawRegion, rawStateDetail, ov.rawLevel);
    const mfgRate = rateForCompany(mfgCompany, mfgRegion, mfgStateDetail, ov.mfgLevel);

    const rawItemType = String(rawCompany?.produces || 'IRON_RAW').toUpperCase();
    const rawSlotKey = `${rawItemType}:${String(rawCompany?.tier || 'T1').toUpperCase()}`;
    const mfgItemType = String(mfgCompany?.produces || 'WEAPON').toUpperCase();
    const mfgTier = String(mfgCompany?.tier || 'T1').toUpperCase();
    const mfgSlotKey = `${mfgItemType}:${mfgTier}`;
    const rawReq = Core.getRawInputForProduct(mfgItemType, mfgTier);

    const rawBook = state.globalBook[rawSlotKey] || {
      bestAsk: 0, secondAsk: 0, depth: [], avg24h: 0, units24h: 0, totalVolume: 0
    };
    const mfgBook = state.globalBook[mfgSlotKey] || {
      bestAsk: 0, secondAsk: 0, depth: [], avg24h: 0, units24h: 0, totalVolume: 0
    };
    const rawBuyback = state.bankBuyback.prices[rawItemType] || {
      pricePerUnitGold: 0, price100Gold: 0, avg100Gold: 0
    };

    const rawPriceGold = ov.rawPriceGold !== '' ? Math.max(0, Core.toNum(ov.rawPriceGold, 0)) : rawBook.bestAsk;
    const mfgPriceGold = ov.mfgPriceGold !== '' ? Math.max(0, Core.toNum(ov.mfgPriceGold, 0)) : mfgBook.bestAsk;

    const remainToThreshold = Math.max(0, threshold - workEnergyToday);
    const totalAvailableEnergy = energyDrinks + liveEnergy;
    const customAddEnergy = Math.max(0, state.customEnergyValue - workEnergyToday);

    function runSim(rateObj, startE, addE) {
      if (!rateObj || addE <= 0) {
        return Core.simulateWorkSession({
          startEnergyToday: startE, addEnergy: 0, shiftSize: energyMax, threshold, scale, u: 1
        });
      }
      return Core.simulateWorkSession({
        startEnergyToday: startE,
        addEnergy: addE,
        shiftSize: energyMax,
        threshold,
        scale,
        u: rateObj.u,
        mCapital: rateObj.mCapital,
        isRaw: rateObj.isRaw,
        productionTaxRate: rateObj.rawTaxRate,
        isOwner: rateObj.isOwner,
        productionShareRate: Core.bpsToRate(rateObj.company?.productionShareBps, 1),
        level
      });
    }

    const simRemainToCap = runSim(rawRate, workEnergyToday, remainToThreshold);
    const simFullFreshCap = runSim(rawRate, 0, threshold);
    const simAllEd = runSim(rawRate, workEnergyToday, energyDrinks);
    const simCustom = runSim(rawRate, workEnergyToday, customAddEnergy);
    const simOneShift = runSim(rawRate, workEnergyToday, energyMax);
    const simMfgOneShift = runSim(mfgRate, workEnergyToday, energyMax);

    const chainFullCap = Core.simulateIntegratedChain({
      startEnergyToday: 0, addEnergy: threshold, shiftSize: energyMax, threshold, scale,
      rawRate, mfgRate, rawPerMfg: rawReq.unitsPerOutput, level
    });
    const chainAllEd = Core.simulateIntegratedChain({
      startEnergyToday: workEnergyToday, addEnergy: energyDrinks, shiftSize: energyMax, threshold, scale,
      rawRate, mfgRate, rawPerMfg: rawReq.unitsPerOutput, level
    });

    const curMarginalEff = Core.marginalEfficiencyAt(workEnergyToday, threshold, scale);
    const localRawBest = state.localAndFx.localBest[rawSlotKey]?.bestAskLocal || 0;
    const localMfgBest = state.localAndFx.localBest[mfgSlotKey]?.bestAskLocal || 0;

    const econ = Core.calcEconomics({
      edCostGold: state.edCostGold,
      rawRate,
      mfgRate,
      rawPerMfg: rawReq.unitsPerOutput,
      efficiencyFactor: 1.0,
      exportTaxRate: effectiveExportTaxRate,
      importTaxRate: effectiveImportTaxRate,
      incomeTaxRate: liveIncomeTaxRate,
      rawMarketPrice: rawPriceGold,
      mfgMarketPrice: mfgPriceGold,
      rawBuybackPrice: rawBuyback.pricePerUnitGold,
      rawLocalPrice: localRawBest,
      mfgLocalPrice: localMfgBest,
      fxLocalPerGold: state.localAndFx.bestLocalPerGold,
      targetMode: 'margin',
      targetPct: state.targetPct,
      minOvertimeMarginPct: state.minOvertimeMarginPct,
      curMarginalEff,
      threshold,
      scale
    });

    const conservativeStopE = econ.overtimeGuard?.conservativeMarginStopE || 0;
    const simSafeMargin = runSim(rawRate, workEnergyToday, Math.max(0, conservativeStopE - workEnergyToday));

    const rawProducedStock = Core.toNum(rawCompany?.producedStock, 0);
    const rawOutputCap = rawRate?.storageCaps?.outputCap || 1;
    const rawSpaceLeft = Math.max(0, rawOutputCap - rawProducedStock);
    const rawShiftsUntilFull =
      simOneShift.netUnits > 0 ? Math.floor(rawSpaceLeft / simOneShift.netUnits) : Infinity;

    const mfgRawStock = Core.toNum(mfgCompany?.rawStock, 0);
    const mfgRawCap = mfgRate?.storageCaps?.rawCap || 1;
    const mfgCraftableNow = Math.floor(mfgRawStock / rawReq.unitsPerOutput);
    const mfgRawNeededPerShift = simMfgOneShift.netUnits * rawReq.unitsPerOutput;

    // Live Iron Factory EXP, exact official upgrade cost & burn, and ETA to 100% EXP
    const rawWorkforce = rawCompany?.id ? state.workforceByCompanyId[rawCompany.id] : null;
    const rawUpgradeStatus = Core.calcCompanyUpgradeStatus({
      company: rawCompany,
      workforce: rawWorkforce,
      fallbackExpPerDay: simFullFreshCap.grossUnits || 0,
      nowMs: Date.now()
    });
    const effUpgradeRawGold =
      state.upgradeRawGold !== null && state.upgradeRawGold > 0
        ? state.upgradeRawGold
        : rawUpgradeStatus?.goldCost || 1155;
    const effUpgradeRawBurn =
      state.upgradeRawBurn !== null && state.upgradeRawBurn > 0
        ? state.upgradeRawBurn
        : rawUpgradeStatus?.burnRawUnits || 11926;

    const rawUpgrade = Core.calcUpgradeImpact({
      rateObj: rawRate,
      dailyEnergy: threshold,
      unitNetSellGold: econ.raw.netSellPrice,
      upgradeCostGold: effUpgradeRawGold,
      upgradeBurnRaw: effUpgradeRawBurn,
      rawOpportunityPrice: rawPriceGold,
      economySkill,
      education,
      level
    });

    const combatRegion =
      (state.combatRegionSlug && (state.regionDetails[state.combatRegionSlug] || state.regionsBySlug[state.combatRegionSlug])) ||
      userRegion ||
      rawRegion;
    const combatStateId = combatRegion?.state?.id || userStateId;
    const combatStateDetail = state.stateDetails[combatStateId] || userStateDetail;
    const combatIdeology = Core.extractIdeology(combatStateDetail);
    const liveCombatNat = combatIdeology.includes('NATIONAL');
    const combatNationalism =
      ov.combatNationalism === 'yes' ? true : ov.combatNationalism === 'no' ? false : liveCombatNat;
    const combatForwardPct =
      ov.combatForwardPct !== ''
        ? Math.max(0, Math.min(8, Core.toNum(ov.combatForwardPct, 0)))
        : convoy.forwardCommandPct;

    let combatEnergy = energyMax;
    if (state.combatEnergyMode === '10') combatEnergy = 10;
    else if (state.combatEnergyMode === '100') combatEnergy = 100;
    else if (state.combatEnergyMode === 'all_ed') combatEnergy = Math.max(10, totalAvailableEnergy);
    else if (state.combatEnergyMode === 'custom') combatEnergy = Math.max(10, state.combatCustomEnergy);

    const weaponPrices = {};
    for (const t of Core.TIERS) weaponPrices[t] = state.globalBook[`WEAPON:${t}`]?.bestAsk || 0;

    const combat = Core.calcCombatTable({
      level: level + Core.toNum(state.combatWhatIfLv, 0),
      strength: strength + Core.toNum(state.combatWhatIfStr, 0),
      energy: combatEnergy,
      militaryIdx: Core.toNum(combatRegion?.infrastructure?.indexes?.military, 0),
      electricityIdx: Core.toNum(combatRegion?.infrastructure?.indexes?.electricity, 0),
      crown: Core.calcCrownMultiplier(combatRegion?.city?.rank),
      nationalism: combatNationalism,
      convoyForwardPct: combatForwardPct,
      capitalLost: Core.extractCapitalLost(userStateDetail),
      weaponPrices
    });

    const timers = Core.calcGameTimers(Date.now(), me.lastEnergyDrinkAt);
    const activeTraining = getActiveTraining(me);

    // Smart sleep-aware training schedule planner (exact official duration formula)
    const userIdeology = Core.extractIdeology(userStateDetail);
    const trainingPlan = Core.calcTrainingSleepPlan({
      nowMs: Date.now(),
      activeTraining,
      strength,
      economy: economySkill,
      education,
      durEnv: {
        regionEducationIndex: Core.toNum(userRegion?.infrastructure?.indexes?.education, 0),
        regionElectricityIndex: Core.toNum(userRegion?.infrastructure?.indexes?.electricity, 0),
        cityRank: Core.toNum(userRegion?.city?.rank, 0),
        isLiberalism: userIdeology.includes('LIBERAL'),
        convoyAcademyDiscount: Math.max(0, Math.min(0.1, Core.toNum(convoy.fieldAcademyPct, 0) / 100)),
        isPremium
      },
      sleepTime: state.sleepTime,
      wakeTime: state.wakeTime,
      targetEco: state.targetEco,
      targetEdu: state.targetEdu,
      targetStr: 300,
      allowNightEdu: state.allowNightEdu,
      dayFocus: state.trainDayFocus
    });

    // Next training gold cost options (in Parlamentum, training to level N costs N Gold)
    const trainOptions = {
      strength: {
        key: 'strength',
        label: 'Kekuatan',
        nextLv: strength + (activeTraining?.key === 'strength' ? 2 : 1),
        costGold: strength + (activeTraining?.key === 'strength' ? 2 : 1),
        durationSec: trainingPlan.statDurations.strength.durationSec
      },
      economy: {
        key: 'economy',
        label: 'Ekonomi',
        nextLv: economySkill + (activeTraining?.key === 'economy' ? 2 : 1),
        costGold: economySkill + (activeTraining?.key === 'economy' ? 2 : 1),
        durationSec: trainingPlan.statDurations.economy.durationSec
      },
      education: {
        key: 'education',
        label: 'Pendidikan',
        nextLv: education + (activeTraining?.key === 'education' ? 2 : 1),
        costGold: education + (activeTraining?.key === 'education' ? 2 : 1),
        durationSec: trainingPlan.statDurations.education.durationSec
      }
    };
    const plannedFirstKey = trainingPlan.bestPlan?.firstStep?.key || activeTraining?.key || 'economy';
    const chosenTrainKey =
      state.nextTrainTargetStat !== 'auto' && trainOptions[state.nextTrainTargetStat]
        ? state.nextTrainTargetStat
        : plannedFirstKey;
    const nextTrainChoice = trainOptions[chosenTrainKey] || trainOptions.economy;

    // Local currency balance (e.g. EUC)
    const curCode = userRegion?.state?.currencyCode || rawRegion?.state?.currencyCode || 'EUC';
    const apiLocalBal = Core.extractLocalCurrencyFromMe(me, curCode);
    const localBalance = apiLocalBal !== null ? apiLocalBal : Core.toNum(state.domScrapedLocalBalance, 0);

    // Active global market listings evaluation (top-of-book liquid assets vs stuck undercut assets)
    const myActiveListings = state.globalMarketMine.filter(
      (o) => !o.cancelledAt && !o.expiredAt && !o.expired && Core.toNum(o.remaining ?? o.quantity, 0) > 0
    );
    let activeListingsGoldAtBest = 0;
    let activeListingsUndercutGold = 0;
    let activeListingsTotalGold = 0;
    let hasUndercutListing = false;
    for (const o of myActiveListings) {
      const qty = Core.toNum(o.remaining ?? o.quantity, 0);
      const price = Core.centiToGold(o.pricePerUnit, 0);
      const key = o.slotKey || `${String(o.itemType || '').toUpperCase()}:${String(o.tier || 'T1').toUpperCase()}`;
      const best = state.globalBook[key]?.bestAsk || 0;
      const netVal = Core.calcGlobalSellProceeds(qty, price, effectiveExportTaxRate).netGold;
      activeListingsTotalGold += netVal;
      if (best <= 0 || price <= best + 0.0001) {
        activeListingsGoldAtBest += netVal;
      } else {
        activeListingsUndercutGold += netVal;
        hasUndercutListing = true;
      }
    }

    const secToTrainingEnd = activeTraining ? Math.max(0, Math.floor((activeTraining.endsAtMs - Date.now()) / 1000)) : 0;
    const advisor = Core.calcCashflowPricingAdvisor({
      goldNow: liveGold,
      localBalance,
      fxBuyGoldRate: state.localAndFx.bestLocalPerGold || state.localAndFx.bestSellGoldToLocal || 10,
      energyDrinks,
      threshold,
      remainToThreshold,
      edCostGold: state.edCostGold,
      secToTrainingEnd,
      isTrainingActive: Boolean(activeTraining),
      nextTrainCostGold: nextTrainChoice.costGold,
      secondTrainCostGold: nextTrainChoice.costGold + 1,
      rawRec: econ.raw.rec,
      mfgRec: econ.integrated.rec,
      rawBestAsk: rawPriceGold,
      mfgBestAsk: mfgPriceGold,
      rawHppPerUnit: econ.raw.hppPerUnit,
      mfgHppPerUnit: econ.integrated.hppPerUnit,
      rawBuyback: rawBuyback.pricePerUnitGold,
      exportTaxRate: effectiveExportTaxRate,
      activeListingsGoldAtBest,
      activeListingsUndercutGold,
      activeListingsTotalGold,
      activeListingsCount: myActiveListings.length,
      hasUndercutListing,
      includeFactoryUpgrade: state.includeFactoryUpgrade,
      rawUpgradeStatus,
      mfgUnits24h: mfgBook.units24h,
      rawUnits24h: rawBook.units24h
    });

    const simBuyerImportTaxRate =
      state.queueSimImportTax === 'auto'
        ? rawImportTaxRate
        : Math.max(0, Math.min(0.8, Core.toNum(state.queueSimImportTax, 0) / 100));
    const qSlotKey = state.queueItemMode === 'raw' ? rawSlotKey : mfgSlotKey;
    const qBook = state.queueItemMode === 'raw' ? rawBook : mfgBook;
    const qHpp = state.queueItemMode === 'raw' ? econ.raw.hppPerUnit : econ.integrated.hppPerUnit;
    const qMyListings = myActiveListings.filter((o) => {
      const k = o.slotKey || `${String(o.itemType || '').toUpperCase()}:${String(o.tier || 'T1').toUpperCase()}`;
      return k === qSlotKey;
    });
    const queueStrategy = Core.calcMarketQueueStrategy({
      book: qBook,
      myListings: qMyListings,
      mySellerId: me.id,
      mySellerStateId: userStateId,
      sellerIsWto: Boolean(sellerIsWto),
      buyerImportTaxRate: simBuyerImportTaxRate,
      myExemptForBuyer: state.queueMyExempt,
      hppPerUnit: qHpp,
      exportTaxRate: effectiveExportTaxRate,
      offerTaxTags: state.gmOfferTaxTags,
      wtoStateIds: state.gmWtoStateIds,
      treatyStateIds: state.gmTreatyStateIds
    });

    const hasOverride = Object.entries(ov).some(([k, v]) =>
      k === 'isPremium' || k === 'combatNationalism' ? v !== 'auto' : v !== ''
    );

    return {
      me,
      hasData: Boolean(state.me),
      hasOverride,
      level,
      strength,
      education,
      economySkill,
      liveEnergy,
      energyMax,
      workEnergyToday,
      energyDrinks,
      liveGold,
      localBalance,
      isPremium,
      threshold,
      scale,
      curMarginalEff,
      remainToThreshold,
      convoy,
      timers,
      activeTraining,
      trainingPlan,
      trainOptions,
      nextTrainChoice,
      advisor,
      queueStrategy,
      rawList,
      mfgList,
      rawCompany,
      mfgCompany,
      rawRate,
      mfgRate,
      rawItemType,
      rawSlotKey,
      mfgItemType,
      mfgTier,
      mfgSlotKey,
      rawReq,
      rawBook,
      mfgBook,
      rawBuyback,
      rawPriceGold,
      mfgPriceGold,
      storage: {
        rawProducedStock,
        rawOutputCap,
        rawSpaceLeft,
        rawShiftsUntilFull,
        mfgRawStock,
        mfgRawCap,
        mfgCraftableNow,
        mfgRawNeededPerShift
      },
      rawUpgrade,
      rawUpgradeStatus,
      effUpgradeRawGold,
      effUpgradeRawBurn,
      taxes: {
        stateName: userRegion?.state?.name || rawRegion?.state?.name || 'Negara',
        currencyCode: userRegion?.state?.currencyCode || 'EUC',
        prodTaxRate,
        rawExportTaxRate,
        rawImportTaxRate,
        effectiveExportTaxRate,
        effectiveImportTaxRate,
        incomeTaxRate: liveIncomeTaxRate,
        sellerIsWto
      },
      sims: {
        oneShift: simOneShift,
        mfgOneShift: simMfgOneShift,
        remainToCap: simRemainToCap,
        fullFreshCap: simFullFreshCap,
        allEd: simAllEd,
        custom: simCustom,
        safeMargin: simSafeMargin,
        chainFullCap,
        chainAllEd
      },
      econ,
      combat,
      combatRegion,
      combatNationalism
    };
  }

  // ---- Clean, Friendly Shadow DOM CSS ----
  const STYLES = `
    :host {
      all: initial;
      position: fixed;
      inset: 0;
      pointer-events: none;
      z-index: 2147483645;
      font-family: Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
      color: #e5edf7;
      font-size: 13px;
      line-height: 1.48;
    }
    *, *::before, *::after { box-sizing: border-box; }
    .visually-hidden {
      position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px;
      overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0;
    }
    .num { font-variant-numeric: tabular-nums; }

    #launcher-wrap {
      pointer-events: none;
      position: fixed;
      right: 164px;
      bottom: 14px;
      display: inline-flex;
      align-items: center;
      gap: 5px;
    }
    #launcher, #btn-recall-tr {
      pointer-events: auto;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 5px;
      height: 28px;
      padding: 0 9px;
      border-radius: 999px;
      border: 1px solid rgba(245, 158, 11, 0.42);
      background: rgba(11, 18, 32, 0.9);
      backdrop-filter: blur(6px);
      color: #e2e8f0;
      font: 700 11px/1 Inter, system-ui, sans-serif;
      cursor: pointer;
      touch-action: none;
      -webkit-user-select: none;
      user-select: none;
      opacity: 0.82;
      box-shadow: 0 4px 14px rgba(0, 0, 0, 0.42);
      transition: opacity .15s ease, transform .15s ease, border-color .15s ease;
    }
    #btn-recall-tr {
      width: 28px;
      padding: 0;
      border-color: rgba(56, 189, 248, 0.48);
      color: #7dd3fc;
      font-size: 12.5px;
    }
    #launcher:hover, #btn-recall-tr:hover {
      opacity: 1;
      transform: translateY(-1px);
      border-color: rgba(245, 158, 11, 0.9);
      color: #ffffff;
    }
    #btn-recall-tr:hover { border-color: rgba(56, 189, 248, 0.95); color: #e0f2fe; }
    #launcher .dot {
      width: 6px; height: 6px; border-radius: 50%;
      background: #10b981; box-shadow: 0 0 6px rgba(16, 185, 129, 0.8); flex: 0 0 auto;
    }
    #launcher .dot.warn { background: #f59e0b; box-shadow: 0 0 6px rgba(245, 158, 11, 0.8); }
    #launcher[hidden], #btn-recall-tr[hidden], #panel[hidden] { display: none !important; }

    #panel {
      pointer-events: auto;
      position: fixed;
      right: 16px;
      bottom: 76px;
      width: min(480px, calc(100vw - 20px));
      max-height: min(84vh, 780px);
      display: flex;
      flex-direction: column;
      border-radius: 16px;
      border: 1px solid rgba(148, 163, 184, 0.24);
      background: rgba(10, 15, 26, 0.97);
      backdrop-filter: blur(12px);
      box-shadow: 0 22px 58px rgba(0, 0, 0, 0.68);
      overflow: hidden;
    }

    .hdr {
      display: flex; align-items: center; justify-content: space-between; gap: 8px;
      padding: 11px 13px;
      background: linear-gradient(180deg, rgba(245, 158, 11, 0.14), rgba(15, 23, 42, 0.55));
      border-bottom: 1px solid rgba(148, 163, 184, 0.16);
      flex: 0 0 auto;
    }
    .hdr-left { display: flex; align-items: center; gap: 8px; min-width: 0; }
    .drag-handle {
      display: inline-flex; align-items: center; justify-content: center;
      width: 26px; height: 26px; border-radius: 7px;
      border: 1px solid rgba(148, 163, 184, 0.24);
      background: rgba(30, 41, 59, 0.72); color: #94a3b8;
      cursor: grab; touch-action: none; -webkit-user-select: none; user-select: none;
      font-size: 13px; padding: 0; flex: 0 0 auto;
    }
    .drag-handle:hover { color: #f8fafc; border-color: rgba(245, 158, 11, 0.55); }
    .drag-handle.dragging { cursor: grabbing; background: rgba(245, 158, 11, 0.2); color: #fbbf24; }
    .brand-title { font-weight: 800; font-size: 13.5px; color: #f8fafc; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .brand-sub { font-size: 11px; color: #94a3b8; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .hdr-actions { display: flex; align-items: center; gap: 6px; flex: 0 0 auto; }

    .icon-btn {
      display: inline-flex; align-items: center; justify-content: center; gap: 4px;
      height: 28px; padding: 0 9px; border-radius: 8px;
      border: 1px solid rgba(148, 163, 184, 0.24);
      background: rgba(30, 41, 59, 0.78); color: #cbd5e1;
      font: 700 11.5px/1 Inter, system-ui, sans-serif; cursor: pointer;
    }
    .icon-btn:hover { background: rgba(51, 65, 85, 0.9); color: #ffffff; border-color: rgba(245, 158, 11, 0.55); }
    .icon-btn.primary { background: rgba(245, 158, 11, 0.18); border-color: rgba(245, 158, 11, 0.52); color: #fcd34d; }
    .icon-btn:disabled { opacity: 0.55; cursor: wait; }

    .timer-strip {
      display: flex; align-items: center; gap: 6px; flex-wrap: wrap;
      padding: 6px 12px;
      background: rgba(8, 13, 23, 0.85);
      border-bottom: 1px solid rgba(148, 163, 184, 0.12);
      font-size: 11px; color: #94a3b8; flex: 0 0 auto;
    }
    .timer-pill {
      display: inline-flex; align-items: center; gap: 4px;
      padding: 2px 7px; border-radius: 6px;
      background: rgba(30, 41, 59, 0.62); border: 1px solid rgba(148, 163, 184, 0.15);
      color: #cbd5e1; white-space: nowrap;
    }
    .timer-pill.hot { background: rgba(245, 158, 11, 0.18); border-color: rgba(245, 158, 11, 0.45); color: #fde68a; }
    .timer-pill.ok { background: rgba(16, 185, 129, 0.15); border-color: rgba(16, 185, 129, 0.4); color: #6ee7b7; }

    .tabs {
      display: grid; grid-template-columns: repeat(4, 1fr); gap: 5px;
      padding: 7px 10px; background: rgba(15, 23, 42, 0.88);
      border-bottom: 1px solid rgba(148, 163, 184, 0.15); flex: 0 0 auto;
    }
    .tab-btn {
      border: 1px solid transparent; background: transparent; color: #94a3b8;
      font: 700 12px/1.2 Inter, system-ui, sans-serif;
      padding: 8px 4px; border-radius: 9px; cursor: pointer;
      transition: background .15s, color .15s, border-color .15s;
    }
    .tab-btn:hover { color: #e2e8f0; background: rgba(30, 41, 59, 0.65); }
    .tab-btn[aria-selected="true"] {
      background: rgba(245, 158, 11, 0.18); border-color: rgba(245, 158, 11, 0.55); color: #fde68a;
    }

    .body {
      overflow-y: auto; padding: 12px 13px 15px;
      display: flex; flex-direction: column; gap: 11px; flex: 1 1 auto;
    }
    .body::-webkit-scrollbar { width: 6px; }
    .body::-webkit-scrollbar-thumb { background: rgba(148, 163, 184, 0.28); border-radius: 99px; }

    .card {
      background: rgba(18, 27, 45, 0.82);
      border: 1px solid rgba(148, 163, 184, 0.16);
      border-radius: 12px; padding: 11px 12px;
    }
    .card-hd { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 9px; }
    .card-title { font-size: 12px; font-weight: 800; color: #f1f5f9; }
    .badge {
      display: inline-flex; align-items: center; gap: 4px;
      padding: 3px 8px; border-radius: 999px; font-size: 11px; font-weight: 700;
      border: 1px solid rgba(148, 163, 184, 0.25); background: rgba(30, 41, 59, 0.82); color: #cbd5e1;
      white-space: nowrap;
    }
    .badge.ok { background: rgba(16, 185, 129, 0.16); border-color: rgba(16, 185, 129, 0.45); color: #6ee7b7; }
    .badge.warn { background: rgba(245, 158, 11, 0.16); border-color: rgba(245, 158, 11, 0.45); color: #fcd34d; }
    .badge.bad { background: rgba(239, 68, 68, 0.16); border-color: rgba(239, 68, 68, 0.45); color: #fca5a5; }
    .badge.info { background: rgba(56, 189, 248, 0.16); border-color: rgba(56, 189, 248, 0.45); color: #7dd3fc; }

    .kpi-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
    .kpi-grid.cols-2 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .kpi {
      background: rgba(10, 16, 28, 0.76);
      border: 1px solid rgba(148, 163, 184, 0.14);
      border-radius: 10px; padding: 8px 9px; min-width: 0;
    }
    .kpi-label { font-size: 10.5px; color: #94a3b8; font-weight: 600; }
    .kpi-val { font-size: 15px; font-weight: 800; color: #f8fafc; margin-top: 2px; }
    .kpi-sub { font-size: 10.5px; color: #94a3b8; margin-top: 2px; }

    .pos { color: #34d399 !important; }
    .neg { color: #f87171 !important; }
    .gold { color: #fbbf24 !important; }
    .sky { color: #38bdf8 !important; }
    .warn-txt { color: #fcd34d !important; }

    .bar-wrap { margin-top: 8px; }
    .bar-track {
      height: 8px; border-radius: 99px; background: rgba(30, 41, 59, 0.9);
      overflow: hidden; border: 1px solid rgba(148, 163, 184, 0.15);
    }
    .bar-fill { height: 100%; background: linear-gradient(90deg, #10b981, #f59e0b); border-radius: 99px; transition: width .2s ease; }
    .bar-fill.over { background: linear-gradient(90deg, #f59e0b, #ef4444); }
    .bar-meta { display: flex; justify-content: space-between; font-size: 11px; color: #94a3b8; margin-top: 4px; }

    .row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    .field { display: flex; flex-direction: column; gap: 4px; flex: 1 1 110px; min-width: 0; }
    .field label { font-size: 11px; font-weight: 700; color: #cbd5e1; }
    input[type="number"], input[type="text"], input[type="time"], select, textarea {
      width: 100%; padding: 6px 9px; border-radius: 8px;
      border: 1px solid rgba(148, 163, 184, 0.26);
      background: rgba(9, 14, 24, 0.92); color: #f8fafc;
      color-scheme: dark;
      font: 600 12.5px/1.3 Inter, system-ui, sans-serif; outline: none;
    }
    input[type="number"], input[type="text"], input[type="time"], select { height: 32px; }
    textarea { min-height: 68px; resize: vertical; font-weight: 500; }
    input:focus, select:focus, textarea:focus { border-color: #f59e0b; box-shadow: 0 0 0 2px rgba(245, 158, 11, 0.2); }

    .chip-row { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 7px; }
    .chip {
      border: 1px solid rgba(148, 163, 184, 0.26); background: rgba(30, 41, 59, 0.68); color: #cbd5e1;
      border-radius: 8px; padding: 5px 9px; font: 700 11.5px/1.2 Inter, system-ui, sans-serif; cursor: pointer;
    }
    .chip:hover { border-color: rgba(245, 158, 11, 0.6); color: #fde68a; }
    .chip.active { background: rgba(245, 158, 11, 0.22); border-color: rgba(245, 158, 11, 0.75); color: #fde68a; }

    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    th {
      text-align: left; font-size: 10.5px; font-weight: 700; color: #94a3b8;
      padding: 6px 5px; border-bottom: 1px solid rgba(148, 163, 184, 0.2);
    }
    td { padding: 8px 5px; border-bottom: 1px solid rgba(148, 163, 184, 0.1); vertical-align: middle; }
    tr:last-child td { border-bottom: 0; }
    th.r, td.r { text-align: right; }

    .callout {
      padding: 9px 11px; border-radius: 10px;
      border: 1px solid rgba(245, 158, 11, 0.38); background: rgba(245, 158, 11, 0.11);
      color: #fde68a; font-size: 12px; line-height: 1.5;
    }
    .callout.ok { border-color: rgba(16, 185, 129, 0.4); background: rgba(16, 185, 129, 0.11); color: #a7f3d0; }
    .callout.bad { border-color: rgba(239, 68, 68, 0.45); background: rgba(239, 68, 68, 0.13); color: #fecaca; }
    .callout.info { border-color: rgba(56, 189, 248, 0.38); background: rgba(56, 189, 248, 0.11); color: #bae6fd; }

    .toggle-line {
      display: flex; align-items: center; justify-content: space-between; gap: 8px;
      padding: 7px 9px; border-radius: 9px;
      background: rgba(10, 16, 28, 0.68); border: 1px solid rgba(148, 163, 184, 0.14);
      font-size: 12px;
    }
    .toggle-line input[type="checkbox"] { width: 16px; height: 16px; accent-color: #f59e0b; cursor: pointer; }

    .strat-box {
      padding: 10px 11px; border-radius: 10px;
      border: 1px solid rgba(148, 163, 184, 0.18); background: rgba(10, 16, 28, 0.72);
    }
    .strat-box.best { border-color: rgba(16, 185, 129, 0.55); background: rgba(16, 185, 129, 0.08); }

    details.fold {
      background: rgba(15, 23, 42, 0.72);
      border: 1px solid rgba(148, 163, 184, 0.16);
      border-radius: 10px;
      padding: 8px 11px;
    }
    details.fold > summary {
      cursor: pointer;
      font-weight: 700;
      font-size: 12px;
      color: #cbd5e1;
      list-style: none;
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    details.fold > summary::after { content: '▾'; color: #f59e0b; font-size: 13px; }
    details.fold[open] > summary::after { content: '▴'; }
    details.fold[open] > summary { margin-bottom: 9px; color: #fde68a; }

    .foot {
      display: flex; align-items: center; justify-content: space-between; gap: 8px;
      padding: 8px 13px; border-top: 1px solid rgba(148, 163, 184, 0.14);
      background: rgba(11, 18, 31, 0.92); font-size: 11px; color: #94a3b8; flex: 0 0 auto;
    }
    .foot a { color: #fbbf24; text-decoration: none; font-weight: 700; }
    .foot a:hover { text-decoration: underline; }
    .tiny { font-size: 11px; color: #94a3b8; line-height: 1.45; }
    .sep { height: 1px; background: rgba(148, 163, 184, 0.14); margin: 8px 0; }
  `;

  // ---- TAB 1: PRODUKSI (Hitung Hasil Besi & Senjata T1) ----
  function renderProdTab(s) {
    const rawComp = s.rawCompany;
    const mfgComp = s.mfgCompany;
    const rawRate = s.rawRate;
    const mfgRate = s.mfgRate;
    const pctCap = Math.min(100, (s.workEnergyToday / s.threshold) * 100);
    const overCap = s.workEnergyToday > s.threshold;

    const rawItemName = Core.itemDisplayName(s.rawItemType, 'T1');
    const mfgItemName = Core.itemDisplayName(s.mfgItemType, s.mfgTier);
    const shiftsNeededToCap = Math.ceil(s.remainToThreshold / Math.max(1, s.energyMax));

    const rawOptions = s.rawList.length
      ? s.rawList
          .map(
            (c) =>
              `<option value="${esc(c.id)}" ${rawComp && c.id === rawComp.id ? 'selected' : ''}>${esc(
                c.name
              )} (Level ${Core.toNum(c.level, 1)})</option>`
          )
          .join('')
      : `<option value="">Menunggu data pabrik…</option>`;

    const mfgOptions = s.mfgList.length
      ? s.mfgList
          .map(
            (c) =>
              `<option value="${esc(c.id)}" ${mfgComp && c.id === mfgComp.id ? 'selected' : ''}>${esc(
                c.name
              )} (Level ${Core.toNum(c.level, 1)})</option>`
          )
          .join('')
      : `<option value="">Menunggu data pabrik…</option>`;

    const scenarios = [
      {
        title: `1× Kerja Penuh (${fmtInt(s.energyMax)} energi)`,
        sub: `Dipotong pajak negara ${fmtInt(s.sims.oneShift.taxUnits)} ${rawItemName}`,
        sim: s.sims.oneShift
      },
      {
        title: `Sisa sampai ${fmtInt(s.threshold)} energi`,
        sub:
          s.remainToThreshold > 0
            ? `Butuh ${fmtInt(s.remainToThreshold)} energi (hasil penuh 100%)`
            : `Hari ini sudah lewat batas ${fmtInt(s.threshold)}`,
        sim: s.sims.remainToCap
      },
      {
        title: `Penuh 0 → ${fmtInt(s.threshold)} energi`,
        sub: `Target 1 hari paling optimal (tanpa lembur)`,
        sim: s.sims.fullFreshCap
      },
      {
        title: `Habiskan semua ${fmtInt(s.energyDrinks)} Minuman Energi`,
        sub:
          s.sims.allEd.overtimeEnergyUsed > 0
            ? `Total ${fmtInt(s.sims.allEd.endEnergyToday)} energi (${fmtInt(s.sims.allEd.overtimeEnergyUsed)} kena lembur, berkurang ${fmtInt(s.sims.allEd.lostToOvertime)} unit)`
            : `Semua masih di batas normal 100%`,
        sim: s.sims.allEd
      },
      {
        title: `Batas aman margin ≥${fmtInt(state.minOvertimeMarginPct)}% (${fmtInt(s.econ.overtimeGuard.conservativeMarginStopE)} E)`,
        sub:
          s.econ.overtimeGuard.conservativeMarginStopE > s.workEnergyToday
            ? `Sisa kuota aman +${fmtInt(s.econ.overtimeGuard.conservativeMarginStopE - s.workEnergyToday)} minuman (konservatif)`
            : `Hari ini sudah mencapai / melewati batas margin ${fmtInt(state.minOvertimeMarginPct)}%`,
        sim: s.sims.safeMargin
      },
      {
        title: `Sampai target ${fmtInt(state.customEnergyValue)} energi`,
        sub:
          s.sims.custom.overtimeEnergyUsed > 0
            ? `Tambah ${fmtInt(s.sims.custom.addEnergy)} energi (efisiensi akhir ${fmtPct(s.sims.custom.endMarginalEfficiency, 0)})`
            : `Tambah ${fmtInt(s.sims.custom.addEnergy)} energi (masih normal 100%)`,
        sim: s.sims.custom
      }
    ];

    const tableRows = scenarios
      .map((sc) => {
        const netSell = Core.calcGlobalSellProceeds(
          sc.sim.netUnits,
          s.rawPriceGold,
          s.taxes.effectiveExportTaxRate
        ).netGold;
        const modal = sc.sim.addEnergy * state.edCostGold;
        const untung = netSell - modal;
        const margin = Core.calcMarginPct(untung, netSell);
        return `
          <tr>
            <td>
              <strong>${esc(sc.title)}</strong>
              <div class="tiny">${esc(sc.sub)}</div>
            </td>
            <td class="r num"><strong class="gold">${fmtInt(sc.sim.netUnits)}</strong></td>
            <td class="r num">
              <strong class="${untung >= 0 ? 'pos' : 'neg'}">${s.rawPriceGold > 0 ? fmtSignedEmas(untung, 1) : '—'}</strong>
              <div class="tiny">${s.rawPriceGold > 0 ? `Margin ${fmtDec(margin, 1)}%` : ''}</div>
            </td>
          </tr>`;
      })
      .join('');

    const og = s.econ.overtimeGuard;
    const consStop = og.conservativeMarginStopE;
    const consBe = og.conservativeBreakEvenE;
    const remainSafeEd = Math.max(0, consStop - s.workEnergyToday);
    const remainSafeShifts = Math.ceil(remainSafeEd / Math.max(1, s.energyMax));
    const ogCls =
      consBe <= 0 || s.workEnergyToday > consBe
        ? 'bad'
        : consStop <= 0 || s.workEnergyToday > consStop
        ? ''
        : 'ok';
    const limiterText =
      og.hasBothChains
        ? og.conservativeLimiter === 'INTEGRATED'
          ? `patokan paling ketat: olah ${esc(mfgItemName)}`
          : `patokan paling ketat: jual ${esc(rawItemName)}`
        : `patokan: jual ${esc(rawItemName)}`;

    const stopAdvice =
      s.rawPriceGold > 0
        ? `<div class="card">
            <div class="card-hd">
              <span class="card-title">🛡️ Batas Aman Minuman Energi (Anti-Minus)</span>
              <span class="badge ${ogCls === 'ok' ? 'ok' : ogCls === 'bad' ? 'bad' : 'warn'} num">${
                s.workEnergyToday > consBe && consBe > 0
                  ? '🚨 STOP! Sudah Minus'
                  : s.workEnergyToday > consStop && consStop > 0
                  ? `⚠️ Lewat Margin ${fmtInt(og.minMarginPct)}%`
                  : consStop > 0
                  ? `✓ Aman (+${fmtInt(remainSafeEd)} kaleng)`
                  : '⚠️ Harga di bawah target'
              }</span>
            </div>
            <div class="row" style="margin-bottom:8px;">
              <div class="field" style="flex:0 0 155px;">
                <label for="inp-min-ot-margin">Jaga Margin Min (%)</label>
                <input id="inp-min-ot-margin" type="number" min="0" max="80" step="5" value="${esc(state.minOvertimeMarginPct)}">
              </div>
              <div class="kpi" style="flex:1 1 180px;">
                <div class="kpi-label">Stop Aman Konservatif (${esc(limiterText)})</div>
                <div class="kpi-val num ${ogCls === 'ok' ? 'pos' : ogCls === 'bad' ? 'neg' : 'warn-txt'}">${consStop > 0 ? `${fmtInt(consStop)} energi/hari` : 'Tahan dulu (< target)'}</div>
                <div class="kpi-sub">${
                  consStop > s.workEnergyToday
                    ? `Sisa kuota aman hari ini: +${fmtInt(remainSafeEd)} kaleng (~${fmtInt(remainSafeShifts)}× kerja)`
                    : consStop > 0
                    ? `Margin shift sekarang: ${fmtDec(og.curConservativeMarginPct, 1)}% · Impas 0%: ${fmtInt(consBe)} E`
                    : `Margin 100% sekarang: ${fmtDec(og.curConservativeMarginPct, 1)}%`
                }</div>
              </div>
            </div>
            <div class="callout ${ogCls}">
              ${
                consStop > 0
                  ? `<strong>Jaga margin tiap shift ≥ ${fmtInt(og.minMarginPct)}% (Modal ${fmtEmas(state.edCostGold)} / minuman):</strong><br>
                     • Jual ${esc(rawItemName)} (${fmtEmas(s.rawPriceGold)}): aman s/d <strong class="num">${fmtInt(og.rawMarginStopE)} E</strong> (impas ${fmtInt(s.econ.raw.overtimeStopE)} E).<br>
                     ${
                       og.hasBothChains
                         ? `• Olah jadi ${esc(mfgItemName)} (${fmtEmas(s.mfgPriceGold)}): aman s/d <strong class="num">${fmtInt(og.mfgMarginStopE)} E</strong> (impas ${fmtInt(s.econ.integrated.overtimeStopE)} E).<br>`
                         : ''
                     }
                     • <strong>Saran paling aman:</strong> berhenti minum di <strong class="num">${fmtInt(consStop)} energi/hari</strong> — di titik ini shift terakhirmu tetap untung minimal <strong>${fmtInt(og.minMarginPct)}%</strong> baik jual ${esc(rawItemName)} maupun ${esc(mfgItemName)}!`
                  : `<strong>Perhatian:</strong> Harga saat ini menghasilkan margin <strong>${fmtDec(og.curConservativeMarginPct, 1)}%</strong> (di bawah target aman ${fmtInt(og.minMarginPct)}%). Batas impas 0% di <strong class="num">${fmtInt(consBe)} energi/hari</strong>.`
              }
            </div>
          </div>`
        : '';

    const st = s.storage;
    const rawFillPct = Math.min(100, (st.rawProducedStock / Math.max(1, st.rawOutputCap)) * 100);
    const prodAdv = s.advisor;
    const prodTrClock = s.activeTraining ? formatWibClock(s.activeTraining.endsAtMs) : 'SEKARANG';
    const nextStep = s.trainingPlan?.bestPlan?.firstStep;
    const prodCashBanner =
      prodAdv && (prodAdv.goldShortfall > 0 || prodAdv.upgradeIsReady)
        ? `<div class="callout ${prodAdv.mode === 'URGENT' || prodAdv.upgradeIsReady ? 'bad' : ''}" style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:7px 10px;">
            <span style="font-size:11.5px;line-height:1.35;">${
              prodAdv.mode === 'URGENT'
                ? `🚨 <strong>${nextStep ? `${esc(nextStep.label)} Lv ${nextStep.targetLv}` : 'Latihan'} butuh +${fmtInt(prodAdv.trainShortfallCeil)} Emas</strong> (${esc(prodTrClock)}) — tahan beli Minuman!`
                : prodAdv.upgradeIsReady
                ? `🏭 <strong>EXP Pabrik Besi 100% SIAP UPGRADE</strong> (${fmtInt(prodAdv.upgradeFullGold)} Emas + ${fmtInt(prodAdv.rawUpgradeStatus?.burnRawUnits || 0)} Besi)!`
                : prodAdv.listingsCoverAllObligations
                ? `✅ <strong>Dagangan aktif (${fmtInt(prodAdv.activeListingsGoldAtBest)} Emas)</strong> sudah cukup tutup ${prodAdv.upgradeReserveGold > 0 ? 'Latihan + Upgrade Pabrik' : 'Latihan'} (${fmtInt(prodAdv.totalRequiredGold)} Emas) — tahan beli Minuman tunai dulu.`
                : `⚡ <strong>Siapkan ${fmtInt(prodAdv.totalRequiredGold)} Emas</strong> (${prodAdv.upgradeReserveGold > 0 ? `Latihan + Upgrade Pabrik` : `${esc(prodTrClock)}`}) — batas beli minuman tunai 0.`
            }</span>
            <button type="button" class="chip" data-jump-tab="profit" style="flex:0 0 auto;">Saran &amp; Jadwal</button>
          </div>`
        : '';

    return `
      ${prodCashBanner}
      <div class="card">
        <div class="card-hd">
          <span class="card-title">Energi Kerja Hari Ini</span>
          <span class="badge ${overCap ? 'warn' : 'ok'}">${overCap ? `Sedang Lembur (${fmtPct(s.curMarginalEff, 0)})` : 'Hasil Normal 100%'}</span>
        </div>
        <div class="kpi-grid">
          <div class="kpi">
            <div class="kpi-label">Sudah Dipakai</div>
            <div class="kpi-val num">${fmtInt(s.workEnergyToday)}</div>
            <div class="kpi-sub">Batas ${fmtInt(s.threshold)}</div>
          </div>
          <div class="kpi">
            <div class="kpi-label">Sisa ke ${fmtInt(s.threshold)}</div>
            <div class="kpi-val num ${s.remainToThreshold > 0 ? 'pos' : 'warn-txt'}">${fmtInt(s.remainToThreshold)}</div>
            <div class="kpi-sub">~${fmtInt(shiftsNeededToCap)}× kerja</div>
          </div>
          <div class="kpi">
            <div class="kpi-label">Minuman Energi</div>
            <div class="kpi-val num sky">${fmtInt(s.energyDrinks)}</div>
            <div class="kpi-sub">Energi ${fmtInt(s.liveEnergy)}/${fmtInt(s.energyMax)}</div>
          </div>
        </div>
        <div class="bar-wrap">
          <div class="bar-track"><div class="bar-fill ${overCap ? 'over' : ''}" style="width:${pctCap.toFixed(1)}%"></div></div>
          <div class="bar-meta num">
            <span>Di bawah ${fmtInt(s.threshold)} hasil penuh 100%</span>
            <span>${fmtPct(s.workEnergyToday / s.threshold, 0)}</span>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-hd">
          <span class="card-title">Pabrik Kamu</span>
          <span class="badge ok">${esc(rawRate?.regionName || 'Lokasi')}${rawRate?.cityRank && rawRate.cityRank <= 3 ? ` · Juara #${rawRate.cityRank}` : ''}</span>
        </div>
        <div class="row">
          <div class="field"><label for="sel-raw">Pabrik Bahan Mentah (Besi)</label><select id="sel-raw">${rawOptions}</select></div>
          <div class="field"><label for="sel-mfg">Pabrik Senjata / Olahan</label><select id="sel-mfg">${mfgOptions}</select></div>
        </div>
        ${
          rawRate
            ? `<div class="tiny" style="margin-top:8px;">
                1 Minuman Energi menghasilkan <strong class="pos num">${fmtDec(rawRate.estNetPer1E, 2)} ${esc(rawItemName)} bersih</strong>
                (sudah dipotong pajak produksi ${fmtPct(rawRate.rawTaxRate, 1)}).
              </div>`
            : `<div class="tiny" style="margin-top:8px;">Sedang memuat daftar pabrik kamu…</div>`
        }
      </div>

      <div class="card">
        <div class="card-hd">
          <span class="card-title">Berapa ${esc(rawItemName)} yang Dihasilkan?</span>
        </div>
        <div class="row" style="margin-bottom:4px;">
          <div class="field">
            <label for="inp-ed-val">Coba target total energi hari ini</label>
            <input id="inp-ed-val" type="number" min="0" step="500" value="${esc(state.customEnergyValue)}">
          </div>
          <div class="field" style="flex:0 0 135px;">
            <label for="inp-ed-stock">Ubah stok Minuman Energi</label>
            <input id="inp-ed-stock" type="number" min="0" step="100" placeholder="${fmtInt(s.energyDrinks)}" value="${esc(state.overrides.energyDrinks)}">
          </div>
        </div>
        <div class="chip-row" style="margin-bottom:9px;">
          ${consStop > 0 ? `<button type="button" class="chip ${state.customEnergyValue === consStop ? 'active' : ''}" data-preset-energy="${consStop}">🛡️ Aman ${fmtInt(og.minMarginPct)}% (${fmtInt(consStop)})</button>` : ''}
          ${[12500, 15000, 17500, 20000, 25000]
            .map(
              (v) =>
                `<button type="button" class="chip ${state.customEnergyValue === v ? 'active' : ''}" data-preset-energy="${v}">${fmtInt(v)}</button>`
            )
            .join('')}
        </div>
        <table>
          <thead>
            <tr><th>Skenario Kerja</th><th class="r">${esc(rawItemName)}</th><th class="r">Perkiraan Untung</th></tr>
          </thead>
          <tbody>${tableRows}</tbody>
        </table>
      </div>

      ${stopAdvice}

      ${
        rawRate && mfgRate
          ? `<div class="card">
              <div class="card-hd">
                <span class="card-title">Kalau Besinya Diolah Sendiri Jadi ${esc(mfgItemName)}</span>
                <span class="badge info">1 ${esc(mfgItemName)} = ${fmtInt(s.rawReq.unitsPerOutput)} ${esc(rawItemName)}</span>
              </div>
              <div class="kpi-grid cols-2">
                <div class="kpi">
                  <div class="kpi-label">Dari 12.500 energi penuh</div>
                  <div class="kpi-val num gold">${fmtInt(s.sims.chainFullCap.mfgProduced)} ${esc(mfgItemName)}</div>
                  <div class="kpi-sub">Bagi energi: ${fmtPct(s.econ.integrated.rawEnergyShareRatio, 0)} Besi · ${fmtPct(s.econ.integrated.mfgEnergyShareRatio, 0)} Rakit</div>
                </div>
                <div class="kpi">
                  <div class="kpi-label">Habis semua ${fmtInt(s.energyDrinks)} minuman</div>
                  <div class="kpi-val num gold">${fmtInt(s.sims.chainAllEd.mfgProduced)} ${esc(mfgItemName)}</div>
                  <div class="kpi-sub">1× shift rakit = ${fmtInt(s.sims.mfgOneShift.netUnits)} unit</div>
                </div>
              </div>
            </div>`
          : ''
      }

      <details class="fold">
        <summary>Cek Stok Gudang Pabrik &amp; Detail Bonus</summary>
        ${
          rawComp
            ? `<div class="tiny" style="margin-bottom:7px;">
                <strong>Gudang ${esc(rawComp.name)}:</strong> terisi <span class="num">${fmtInt(st.rawProducedStock)} / ${fmtInt(st.rawOutputCap)}</span> (${fmtDec(rawFillPct, 1)}%) — masih muat ~<strong class="num">${fmtInt(st.rawShiftsUntilFull)}× kerja penuh</strong>.
              </div>`
            : ''
        }
        ${
          mfgComp
            ? `<div class="tiny" style="margin-bottom:7px;">
                <strong>Bahan di ${esc(mfgComp.name)}:</strong> <span class="num">${fmtInt(st.mfgRawStock)}</span> ${esc(rawItemName)} (cukup untuk rakit <strong class="gold num">${fmtInt(st.mfgCraftableNow)} ${esc(mfgItemName)}</strong> · 1 shift butuh ${fmtInt(st.mfgRawNeededPerShift)} bahan).
              </div>`
            : ''
        }
        <div class="tiny">
          Bonus aktif: Mahkota Kota <strong>×${fmtDec(rawRate?.crown || 1, 2)}</strong> · Konvoi Bengkel <strong>+${fmtDec(s.convoy.mobileWorkshopPct, 0)}%</strong> · Konvoi Rumah Sakit <strong>+${fmtDec(s.convoy.fieldHospitalPct, 0)}%</strong>.
        </div>
      </details>
    `;
  }

  function fmtHmDuration(sec) {
    const totalMin = Math.max(0, Math.round(Core.toNum(sec, 0) / 60));
    const h = Math.floor(totalMin / 60);
    const m = totalMin % 60;
    if (h > 0 && m > 0) return `${h}j ${m}m`;
    if (h > 0) return `${h} jam`;
    return `${m} mnt`;
  }

  function fmtWibHm(ms) {
    if (!Number.isFinite(ms)) return '—';
    const d = new Date(ms + 7 * 3600 * 1000);
    const hh = String(d.getUTCHours()).padStart(2, '0');
    const mm = String(d.getUTCMinutes()).padStart(2, '0');
    return `${hh}.${mm}`;
  }

  function renderTrainingSleepCard(s) {
    const tp = s.trainingPlan;
    if (!tp || !tp.bestPlan) return '';
    const bp = tp.bestPlan;
    const disc = tp.discountSummary || { totalDisc: 0, regionDisc: 0, convoyDisc: 0, premDisc: 0, libDisc: 0 };
    const idleMin = bp.sleepIdleMin;
    const effCls = idleMin <= 60 ? 'ok' : idleMin <= 135 ? 'warn' : 'bad';
    const first = bp.firstStep;
    const night = bp.overnightStep;

    const timelineRows = bp.steps
      .map((st, idx) => {
        const tag = st.isOvernight
          ? '<span class="badge info" style="padding:1px 6px;font-size:10px;">🌙 Tidur</span>'
          : idx === 0
          ? '<span class="badge ok" style="padding:1px 6px;font-size:10px;">Klik #1</span>'
          : '<span class="tiny">Siang</span>';
        return `
          <tr>
            <td class="num" style="white-space:nowrap;"><strong>${fmtWibHm(st.startMs)} → ${fmtWibHm(st.endMs)}</strong></td>
            <td><strong>${esc(st.label)} Lv ${st.targetLv}</strong><div class="tiny">${fmtHmDuration(st.durationSec)} · ${fmtInt(st.costGold)} Emas</div></td>
            <td class="r">${tag}</td>
          </tr>`;
      })
      .join('');

    const trapHtml =
      tp.worstTrap && tp.savedMinVsWorst >= 30
        ? `<div class="callout" style="margin-top:8px;">
            <strong>⚠️ Hindari salah klik:</strong> Jangan pilih <strong>${esc(tp.worstTrap.firstStep.label)} Lv ${tp.worstTrap.firstStep.targetLv}</strong> jam ${fmtWibHm(tp.worstTrap.firstStep.startMs)} WIB (selesai ${fmtWibHm(tp.worstTrap.overnightStep.endMs)} WIB saat tidur → <strong>idle ${fmtHmDuration(tp.worstTrap.sleepIdleMin * 60)}</strong>!).
            Dengan jadwal di atas kamu hemat <strong>${fmtHmDuration(tp.savedMinVsWorst * 60)}</strong>!
          </div>`
        : '';

    const activeSleepBanner = tp.activeEndsDuringSleep
      ? `<div class="callout info" style="margin-bottom:8px;">
          <strong>🌙 Latihan sekarang sudah mengisi slot tidur malam ini</strong> (selesai ${formatWibClock(s.activeTraining.endsAtMs)}${tp.tonightIdleMin > 0 ? `, sisa idle ~${fmtHmDuration(tp.tonightIdleMin * 60)} sampai bangun` : ', 0 mnt idle!'}). Di bawah ini rencana mulai bangun <strong>${fmtWibHm(tp.planStartMs)} WIB</strong>:
        </div>`
      : '';

    const eduTipHtml = tp.fullSleepEduLv
      ? `<div class="tiny" style="margin-top:6px;">💡 <strong>Tips Slot Tidur:</strong> Pakai <strong>Kekuatan/Ekonomi</strong> di siang hari agar pas sebelum <strong>${esc(state.sleepTime)} WIB</strong> kamu klik <strong>Pendidikan</strong> (atau Ekonomi tinggi). Mulai <strong>Pendidikan Lv ${tp.fullSleepEduLv}</strong>, durasinya sudah <strong>${fmtHmDuration(tp.fullSleepEduSec)}</strong> — menutup hampir 100% tidur ${esc(state.sleepTime)}–${esc(state.wakeTime)} WIB!</div>`
      : '';

    const durListHtml = ['strength', 'economy', 'education']
      .map((k) => {
        const d = tp.statDurations[k];
        return `<span><strong>${esc(d.label)} Lv ${d.nextLv}:</strong> ${fmtHmDuration(d.durationSec)} (${fmtInt(d.costGold)} Emas)</span>`;
      })
      .join(' · ');

    return `
      <div class="card">
        <div class="card-hd">
          <span class="card-title">🗓️ Rencana Latihan &amp; Jadwal Tidur (WIB)</span>
          <span class="badge ${effCls} num">Efisiensi ${fmtDec(bp.efficiencyPct, 0)}%</span>
        </div>
        ${activeSleepBanner}
        <div class="kpi-grid" style="margin-bottom:8px;">
          <div class="kpi">
            <div class="kpi-label">Klik Berikutnya</div>
            <div class="kpi-val" style="font-size:13px;">${esc(first.label)} ${first.targetLv}</div>
            <div class="kpi-sub num">${fmtWibHm(first.startMs)} WIB · ${fmtHmDuration(first.durationSec)}</div>
          </div>
          <div class="kpi">
            <div class="kpi-label">Slot Tidur (${esc(state.sleepTime)})</div>
            <div class="kpi-val sky" style="font-size:13px;">${esc(night.label)} ${night.targetLv}</div>
            <div class="kpi-sub num">${fmtWibHm(night.startMs)} → ${fmtWibHm(night.endMs)}</div>
          </div>
          <div class="kpi">
            <div class="kpi-label">Idle Tidur</div>
            <div class="kpi-val num ${effCls === 'ok' ? 'pos' : effCls === 'warn' ? 'warn-txt' : 'neg'}">${idleMin === 0 ? '0 mnt!' : fmtHmDuration(idleMin * 60)}</div>
            <div class="kpi-sub">Total ${fmtInt(bp.totalGold)} Emas</div>
          </div>
        </div>
        <table>
          <thead>
            <tr><th>Jam WIB</th><th>Urutan Latihan Terbaik</th><th class="r">Sesi</th></tr>
          </thead>
          <tbody>${timelineRows}</tbody>
        </table>
        <div class="chip-row" style="margin-top:8px;">
          <button type="button" class="chip" id="btn-export-ics" title="Unduh jadwal ke aplikasi Kalender HP / Google Calendar (alarm tepat waktu selesai)">📅 Simpan ke Kalender (.ics)</button>
          <button type="button" class="chip ${state.trainNotifyEnabled ? 'active' : ''}" id="btn-toggle-train-notif" title="Bunyi & notifikasi browser saat tab terbuka tepat ketika latihan selesai">🔔 Pengingat Tab: ${state.trainNotifyEnabled ? 'Aktif' : 'Mati'}</button>
          <button type="button" class="chip" id="btn-test-chime" title="Tes suara pengingat (menggunakan volume Media)">🔊 Tes Bunyi</button>
        </div>
        ${trapHtml}
        ${eduTipHtml}
        <details class="fold" style="margin-top:8px;">
          <summary>Atur Jam Tidur (${esc(state.sleepTime)}–${esc(state.wakeTime)}) &amp; Target Stat</summary>
          <div class="row" style="margin-bottom:7px;">
            <div class="field">
              <label for="inp-sleep-time">Jam Tidur (WIB)</label>
              <input id="inp-sleep-time" type="time" value="${esc(state.sleepTime)}">
            </div>
            <div class="field">
              <label for="inp-wake-time">Jam Bangun (WIB)</label>
              <input id="inp-wake-time" type="time" value="${esc(state.wakeTime)}">
            </div>
          </div>
          <div class="row" style="margin-bottom:7px;">
            <div class="field">
              <label for="inp-target-eco">Target Ekonomi</label>
              <input id="inp-target-eco" type="number" min="1" max="999" value="${esc(state.targetEco)}">
            </div>
            <div class="field">
              <label for="inp-target-edu">Target Pendidikan</label>
              <input id="inp-target-edu" type="number" min="1" max="999" value="${esc(state.targetEdu)}">
            </div>
          </div>
          <div class="row" style="margin-bottom:7px;">
            <div class="field">
              <label for="sel-day-focus">Prioritas Latihan Siang</label>
              <select id="sel-day-focus">
                <option value="auto" ${state.trainDayFocus === 'auto' ? 'selected' : ''}>Seimbang (Ekonomi ke target + Kekuatan Merc)</option>
                <option value="strength_first" ${state.trainDayFocus === 'strength_first' ? 'selected' : ''}>Kebut Kekuatan (Merc Utama)</option>
                <option value="economy_first" ${state.trainDayFocus === 'economy_first' ? 'selected' : ''}>Kebut Ekonomi Dulu</option>
                <option value="anti_idle" ${state.trainDayFocus === 'anti_idle' ? 'selected' : ''}>Anti-Idle Maksimal (Penuh 24 Jam)</option>
              </select>
            </div>
          </div>
          <label class="toggle-line" style="cursor:pointer;margin-bottom:7px;">
            <span>Boleh naikkan <strong>Pendidikan</strong> khusus slot tidur (makin cepat + hasil pabrik naik)</span>
            <input id="chk-night-edu" type="checkbox" ${state.allowNightEdu ? 'checked' : ''}>
          </label>
          <div class="tiny" style="line-height:1.55;">
            Durasi sekarang (diskon total <strong>−${fmtDec(disc.totalDisc * 100, 1)}%</strong>): ${durListHtml}.
          </div>
        </details>
      </div>
    `;
  }

  function fmtWaitHrs(h) {
    if (!Number.isFinite(h)) return '—';
    if (h <= 0.05) return 'Langsung (Antrian #1)';
    if (h < 1) return `~${Math.max(1, Math.round(h * 60))} mnt`;
    if (h < 24) return `~${fmtDec(h, 1)} jam`;
    return `~${fmtDec(h / 24, 1)} hari`;
  }

  function renderMarketQueueCard(s) {
    const q = s.queueStrategy;
    if (!q) return '';
    const rawItemName = Core.itemDisplayName(s.rawItemType, 'T1');
    const mfgItemName = Core.itemDisplayName(s.mfgItemType, s.mfgTier);
    const activeItemName = state.queueItemMode === 'raw' ? rawItemName : mfgItemName;
    const liveImpPct = Math.round((s.taxes.rawImportTaxRate || 0) * 100);
    const simImpPct = Math.round(q.buyerImportTaxRate * 100);

    const badgeCls =
      q.action === 'UNDERCUT' ? 'warn' : q.action === 'AVOID_TAX_WAR' ? 'bad' : 'ok';
    const badgeLbl =
      q.action === 'UNDERCUT'
        ? 'Potong −0,01'
        : q.action === 'WTO_HOLD'
        ? 'Keunggulan WTO'
        : q.action === 'AVOID_TAX_WAR'
        ? 'Hindari Perang Pajak'
        : 'Antre Termurah';

    const myRowsHtml = q.myQueueRows.length
      ? `<table style="margin-bottom:8px;">
          <thead>
            <tr><th>Daganganmu</th><th class="r">Urutan &amp; Di Depan</th><th class="r">Est. Mulai Laku</th></tr>
          </thead>
          <tbody>
            ${q.myQueueRows
              .map((r) => {
                const stCls = r.status === 'FRONT' ? 'pos' : r.status === 'OK' ? 'gold' : r.status === 'SLOW' ? 'warn-txt' : 'neg';
                return `
                  <tr>
                    <td class="num"><strong>×${fmtInt(r.qty)} @ ${fmtEmas(r.priceGold)}</strong>${simImpPct > 0 ? `<div class="tiny">Biaya akhir: ${fmtDec(r.myLanded, 3)}g</div>` : ''}</td>
                    <td class="r num">
                      <strong class="${stCls}">#${r.rank} / ${r.totalOrders}</strong>
                      <div class="tiny">${fmtInt(r.totalAheadUnits)} unit di depan${r.aheadTaxedSkipped > 0 ? ` (<span class="pos">salip ${fmtInt(r.aheadTaxedSkipped)}</span>)` : ''}</div>
                    </td>
                    <td class="r num">
                      <strong class="${stCls}">${esc(fmtWaitHrs(r.estStartHours))}</strong>
                      <div class="tiny">Habis ${esc(fmtWaitHrs(r.estFullHours))}</div>
                    </td>
                  </tr>`;
              })
              .join('')}
          </tbody>
        </table>`
      : '';

    const taxGuideHtml =
      simImpPct > 0
        ? `<div class="kpi-grid cols-2" style="margin-bottom:8px;">
            <div class="kpi">
              <div class="kpi-label">Jika Bebas Pajak (WTO/Dagang)</div>
              <div class="kpi-val num pos">s/d ${fmtEmas(q.wtoMaxPrice)}</div>
              <div class="kpi-sub">Tetap kalahkan penjual kena ${simImpPct}% di ${fmtEmas(q.bestBaseAsk)}</div>
            </div>
            <div class="kpi">
              <div class="kpi-label">Jika Kena Pajak Impor ${simImpPct}%</div>
              <div class="kpi-val num ${q.marginAtTaxBeatPct >= 15 ? 'gold' : 'neg'}">${fmtEmas(q.taxBeatPrice)}</div>
              <div class="kpi-sub">Harga salip WTO (Margin ${fmtDec(q.marginAtTaxBeatPct, 1)}%)</div>
            </div>
          </div>`
        : '';

    return `
      <div class="card">
        <div class="card-hd">
          <span class="card-title">📊 Antrian Pasar Global &amp; Strategi Jual</span>
          <span class="badge ${badgeCls}">${esc(badgeLbl)}</span>
        </div>
        <div class="chip-row" style="margin-top:0;margin-bottom:8px;">
          <button type="button" class="chip ${state.queueItemMode === 'mfg' ? 'active' : ''}" data-queue-item="mfg">${esc(mfgItemName)}</button>
          <button type="button" class="chip ${state.queueItemMode === 'raw' ? 'active' : ''}" data-queue-item="raw">${esc(rawItemName)}</button>
        </div>
        <div class="row" style="margin-bottom:7px;">
          <div class="field">
            <label for="sel-q-imptax">Simulasi Pajak Impor Pembeli</label>
            <select id="sel-q-imptax">
              <option value="auto" ${state.queueSimImportTax === 'auto' ? 'selected' : ''}>Pajak Negaramu (${liveImpPct}%)</option>
              <option value="0" ${state.queueSimImportTax === '0' ? 'selected' : ''}>0% (Pembeli Bebas Pajak)</option>
              <option value="5" ${state.queueSimImportTax === '5' ? 'selected' : ''}>5% (Pembeli Berpajak Ringan)</option>
              <option value="10" ${state.queueSimImportTax === '10' ? 'selected' : ''}>10% (Pembeli Berpajak Sedang)</option>
              <option value="15" ${state.queueSimImportTax === '15' ? 'selected' : ''}>15% (Pembeli Berpajak Tinggi)</option>
            </select>
          </div>
        </div>
        ${
          simImpPct > 0
            ? `<label class="toggle-line" style="cursor:pointer;margin-bottom:8px;font-size:11.5px;">
                <span>Pembeli sesama <strong>WTO / Perjanjian Dagang</strong> (daganganmu 0% pajak impor)</span>
                <input id="chk-q-exempt" type="checkbox" ${state.queueMyExempt ? 'checked' : ''}>
              </label>`
            : ''
        }
        <div class="kpi-grid" style="margin-bottom:8px;">
          <div class="kpi">
            <div class="kpi-label">Tembok Termurah</div>
            <div class="kpi-val num gold">${fmtInt(q.wallUnitsAtBest)}</div>
            <div class="kpi-sub">${q.wallOrdersAtBest} jualan · ${esc(fmtWaitHrs(q.estWaitAtBestHours))}</div>
          </div>
          <div class="kpi">
            <div class="kpi-label">Laku 24 Jam</div>
            <div class="kpi-val num sky">${fmtInt(q.units24h)}</div>
            <div class="kpi-sub">~${fmtInt(q.unitsPerHour)} unit / jam</div>
          </div>
          <div class="kpi">
            <div class="kpi-label">Pasang vs −0,01</div>
            <div class="kpi-val num">${fmtDec(q.matchPrice, 2)} / ${fmtDec(q.undercutPrice, 2)}</div>
            <div class="kpi-sub">Margin ${fmtDec(q.marginAtMatchPct, 1)}% / ${fmtDec(q.marginAtUndercutPct, 1)}%</div>
          </div>
        </div>
        ${myRowsHtml}
        ${taxGuideHtml}
        <div class="callout ${badgeCls === 'warn' ? '' : badgeCls}">
          <strong>${esc(q.headline)}</strong><br>
          ${esc(q.detail)}
        </div>
        <div class="tiny" style="margin-top:6px;">
          💡 Info antrian <strong>${esc(activeItemName)}</strong>: di harga sama berlaku antrian masuk duluan (FIFO). Mengurangi stok tetap jaga posisimu; mengubah harga/menambah stok memindahkanmu ke belakang antrian harga baru.${
            simImpPct > 0 ? ' Buka halaman <strong>Pasar Global</strong> sekali agar status WTO/Perjanjian Dagang tiap penjual terbaca otomatis.' : ''
          }
        </div>
      </div>
    `;
  }

  // ---- TAB 2: UNTUNG & HARGA JUAL ----
  function renderProfitTab(s) {
    const rawItemName = Core.itemDisplayName(s.rawItemType, 'T1');
    const mfgItemName = Core.itemDisplayName(s.mfgItemType, s.mfgTier);
    const ec = s.econ;
    const tx = s.taxes;

    const diff12500 = ec.integrated.deltaVsRawPer1E * s.threshold;
    const headline =
      ec.bestPrimary === 'INTEGRATED'
        ? `<strong>🏆 Paling Untung: Olah ${esc(rawItemName)} jadi ${esc(mfgItemName)} sendiri!</strong><br>
           Lebih untung <strong class="num">${fmtSignedEmas(diff12500, 1)}</strong> per ${fmtInt(s.threshold)} energi dibanding jual ${esc(rawItemName)} langsung.`
        : `<strong>🏆 Paling Untung: Jual ${esc(rawItemName)} langsung di Pasar Global!</strong><br>
           Saat ini jual langsung lebih tinggi hasilnya daripada diolah jadi ${esc(mfgItemName)}.`;

    const myListings = state.globalMarketMine.filter(
      (o) => !o.cancelledAt && !o.expiredAt && !o.expired && Core.toNum(o.remaining ?? o.quantity, 0) > 0
    );

    const uRaw = s.rawUpgrade;
    const upSt = s.rawUpgradeStatus;
    const adv = s.advisor;
    const nextTr = s.nextTrainChoice;
    const trEndClock = s.activeTraining ? formatWibClock(s.activeTraining.endsAtMs) : 'SEKARANG (belum latihan!)';

    const fmtEtaHours = (h) => {
      if (!Number.isFinite(h)) return '—';
      if (h <= 0) return 'SIAP SEKARANG';
      if (h < 24) return `~${Math.max(1, Math.round(h))} jam lagi`;
      return `~${fmtDec(h / 24, 1)} hari lagi`;
    };

    const ironLockNote =
      upSt && state.includeFactoryUpgrade && (upSt.stage === 'READY' || upSt.stage === 'IMMINENT' || upSt.stage === 'BUILDING')
        ? upSt.burnStockShortfall > 0
          ? `<br>• <strong>Bahan bakar upgrade Lv ${upSt.nextLevel}:</strong> sisakan <strong>${fmtInt(upSt.burnRawUnits)} ${esc(rawItemName)}</strong> di gudang pabrik (sekarang ada ${fmtInt(upSt.warehouseStock)}, kurang <strong class="neg">${fmtInt(upSt.burnStockShortfall)}</strong> — jangan jual/rakit habis!).`
          : `<br>• <strong>Bahan bakar upgrade Lv ${upSt.nextLevel}:</strong> gudang punya <strong>${fmtInt(upSt.warehouseStock)} ${esc(rawItemName)}</strong> (✓ cukup untuk bakar ${fmtInt(upSt.burnRawUnits)}, jangan dijual/dirakit sampai di bawah ${fmtInt(upSt.burnRawUnits)}!).`
        : '';

    const undercutWarn =
      adv.activeListingsUndercutGold > 0.5
        ? `<br>• <strong>⚠️ Dagangan nyangkut:</strong> ada <strong>${fmtInt(adv.activeListingsUndercutGold)} Emas</strong> jualanmu di Pasar Global yang <em>kalah harga</em> — turunkan ke <strong>${fmtEmas(adv.advisedMfgPrice)}</strong> / <strong>${fmtEmas(adv.advisedRawPrice)}</strong> biar cair.`
        : '';

    const obligationBreakdown =
      adv.upgradeReserveGold > 0
        ? `Latihan ${fmtInt(adv.nextTrainCostGold)} + Upgrade Pabrik ${fmtInt(adv.upgradeReserveGold)}`
        : `Latihan ${esc(nextTr.label)} ${nextTr.nextLv}`;

    let advCls = 'ok';
    let advTitle = '💎 Kas & Aset Sangat Sehat — Bebas Kejar Margin Maksimal';
    let advBody = '';
    if (adv.mode === 'URGENT') {
      advCls = 'bad';
      advTitle = adv.isTrainingActive
        ? `🚨 DARURAT: Latihan selesai ${trEndClock}, Emas tunai kurang ${fmtInt(adv.trainShortfallCeil)} Emas!`
        : `🚨 DARURAT: Kamu sedang TIDAK latihan! Emas tunai kurang ${fmtInt(adv.trainShortfallCeil)} Emas!`;
      advBody = `<strong>Prioritas #1: cairkan ${fmtInt(adv.trainShortfallCeil)} Emas SEKARANG agar latihan tidak putus!</strong><br>
        ${
          adv.activeListingsGoldAtBest >= adv.trainShortfall
            ? `• Dagangan termurahmu (${fmtInt(adv.activeListingsGoldAtBest)} Emas) sudah cukup, tapi waktunya mepet — potong −0,01 ke <strong>${fmtEmas(adv.advisedMfgPrice)}</strong> (${fmtInt(adv.trainMfgUnitsNeeded)} ${esc(mfgItemName)}, margin ${fmtDec(adv.advisedMfgMarginPct, 1)}%) biar cair instan.<br>`
            : `• Jual cepat <strong>${fmtInt(adv.trainMfgUnitsNeeded)} ${esc(mfgItemName)}</strong> di <strong>${fmtEmas(adv.advisedMfgPrice)}</strong> (margin ${fmtDec(adv.advisedMfgMarginPct, 1)}%) atau <strong>${fmtInt(adv.trainRawUnitsNeeded)} ${esc(rawItemName)}</strong> @ <strong>${fmtEmas(adv.advisedRawPrice)}</strong>.<br>`
        }
        ${
          adv.canCoverWithEuc
            ? `• <strong>Opsi tercepat (instan):</strong> tukar <strong>${fmtInt(adv.eucNeededForShortfall)} ${esc(tx.currencyCode)}</strong> di Valas (saldomu ${fmtInt(adv.localBalance)} ${esc(tx.currencyCode)} ≈ ${fmtInt(adv.localGoldEq)} Emas).<br>`
            : ''
        }
        • Belanja Minuman Energi: <strong>0 Emas</strong> dulu.${undercutWarn}${ironLockNote}`;
    } else if (adv.mode === 'PREPARE') {
      advCls = adv.listingsCoverAllObligations ? 'info' : 'warn';
      advTitle = adv.listingsCoverAllObligations
        ? `✅ Dagangan Aktif (${fmtInt(adv.activeListingsGoldAtBest)} Emas) Cukup Tutup ${adv.upgradeReserveGold > 0 ? 'Latihan + Upgrade Pabrik!' : 'Latihan!'}`
        : `⚡ Siapkan ${fmtInt(adv.goldShortfallCeil)} Emas (${adv.upgradeReserveGold > 0 ? 'Latihan + Upgrade Pabrik' : `sebelum ${trEndClock}`})`;
      const listingNote = adv.listingsCoverAllObligations
        ? `<strong>Tidak perlu banting harga &amp; tidak perlu pasang jualan baru!</strong> Total aset likuidmu (<strong>${fmtInt(adv.totalLiquidAssetsGold)} Emas</strong> = tunai ${fmtInt(adv.goldNow)} + dagangan termurah ${fmtInt(adv.activeListingsGoldAtBest)}) sudah menutup seluruh kewajiban (<strong>${fmtInt(adv.totalRequiredGold)} Emas</strong>: ${obligationBreakdown}). Cukup pantau dagangan jangan sampai kalah harga — butuh laku <strong>${fmtInt(adv.trainMfgUnitsNeeded)} ${esc(mfgItemName)}</strong>${adv.estTrainMfgSellMinutes > 0 ? ` (~${adv.estTrainMfgSellMinutes} mnt)` : ''} untuk latihan jam ${trEndClock}${adv.upgradeReserveGold > 0 ? `, dan total <strong>${fmtInt(adv.mfgUnitsNeeded)} ${esc(mfgItemName)}</strong> agar dana upgrade pabrik Lv ${upSt?.nextLevel || ''} juga langsung lunas` : ''}!`
        : adv.listingsCoverTrain
        ? `✅ Dagangan termurahmu (${fmtInt(adv.activeListingsGoldAtBest)} Emas) sudah aman menutup latihan jam ${trEndClock} (${fmtInt(adv.nextTrainCostGold)} Emas), tapi untuk sekalian menutup <strong>Upgrade Pabrik (${fmtInt(adv.upgradeReserveGold)} Emas)</strong> masih perlu tambah jualan senilai <strong>${fmtInt(adv.assetGapAfterBestListingsCeil)} Emas</strong> (~<strong>${fmtInt(adv.extraMfgToList)} ${esc(mfgItemName)}</strong> @ <strong>${fmtEmas(adv.advisedMfgPrice)}</strong>).`
        : `Pasang jualan di harga termurah pasar: <strong>${fmtEmas(adv.advisedMfgPrice)}</strong> (tambahan <strong>${fmtInt(adv.extraMfgToList)} ${esc(mfgItemName)}</strong>) atau <strong>${fmtEmas(adv.advisedRawPrice)}</strong> (${fmtInt(adv.extraRawToList)} ${esc(rawItemName)}) untuk menutup total kewajiban ${fmtInt(adv.totalRequiredGold)} Emas.`;
      advBody = `${listingNote}<br>
        • <strong>Belanja Minuman Energi tunai sekarang:</strong> <strong>0 Emas</strong> (stok ${fmtInt(adv.energyDrinks)} kaleng = ${fmtDec(adv.drinksRunwayDays, 1)} hari).${
          adv.projectedEdSpendGoldFloor > 0
            ? ` <em>Setelah dagangan aktif laku &amp; kewajiban terbayar, sisa aman untuk Minuman Energi ≈ <strong class="pos">${fmtInt(adv.projectedEdSpendGoldFloor)} Emas</strong> (${fmtInt(adv.projectedEdBuyCount)} kaleng).</em>`
            : ''
        }${
          adv.canCoverWithEuc
            ? `<br>• <strong>Ban serep Valas:</strong> ${fmtInt(adv.localBalance)} ${esc(tx.currencyCode)} (≈ ${fmtInt(adv.localGoldEq)} Emas) kalau mepet jam ${trEndClock}.`
            : ''
        }${undercutWarn}${ironLockNote}`;
    } else if (adv.mode === 'UPGRADE_DUE') {
      advCls = adv.upgradeIsReady ? 'bad' : adv.listingsCoverAllObligations ? 'info' : 'warn';
      advTitle = adv.upgradeIsReady
        ? `🏭 EXP Pabrik Besi 100% SIAP UPGRADE — Kurang ${fmtInt(adv.goldShortfallCeil)} Emas Tunai!`
        : `🏭 Tabung Dana Upgrade Pabrik Lv ${upSt?.nextLevel || ''} — Kurang ${fmtInt(adv.goldShortfallCeil)} Emas Tunai`;
      const upListingNote = adv.listingsCoverAllObligations
        ? `Dana latihan (${fmtInt(adv.nextTrainCostGold)} Emas) sudah aman tunai, dan <strong>dagangan termurahmu (${fmtInt(adv.activeListingsGoldAtBest)} Emas) sudah cukup</strong> menutup kewajiban upgrade pabrik (${fmtInt(adv.upgradeReserveGold)} Emas)! Tidak perlu jual baru — tunggu cair ${fmtInt(adv.mfgUnitsNeeded)} ${esc(mfgItemName)} lagi${adv.estMfgSellMinutes > 0 ? ` (~${adv.estMfgSellMinutes} mnt di laju pasar)` : ''}.`
        : `Dana latihan (${fmtInt(adv.nextTrainCostGold)} Emas) sudah aman tunai. Masih perlu pasang jualan tambahan <strong>${fmtInt(adv.extraMfgToList)} ${esc(mfgItemName)}</strong> @ <strong>${fmtEmas(adv.advisedMfgPrice)}</strong> (atau <strong>${fmtInt(adv.extraRawToList)} ${esc(rawItemName)}</strong> @ <strong>${fmtEmas(adv.advisedRawPrice)}</strong>) untuk menutup kekurangan <strong>${fmtInt(adv.assetGapAfterBestListingsCeil)} Emas</strong>.`;
      advBody = `${upListingNote}<br>
        • <strong>Belanja Minuman Energi tunai sekarang:</strong> <strong>0 Emas</strong> (kunci dana untuk upgrade pabrik Lv ${upSt?.nextLevel || ''}!${
          adv.projectedEdSpendGoldFloor > 0
            ? ` Sisa proyeksi setelah dagangan laku: <strong class="pos">+${fmtInt(adv.projectedEdSpendGoldFloor)} Emas</strong> / ${fmtInt(adv.projectedEdBuyCount)} kaleng.`
            : ''
        })${undercutWarn}${ironLockNote}`;
    } else if (adv.mode === 'RESTOCK_ED') {
      advCls = 'info';
      advTitle = `🛡️ Dana ${adv.upgradeReserveGold > 0 ? 'Latihan & Upgrade Pabrik' : 'Latihan'} Aman — Isi Stok Minuman Energi`;
      advBody = `Semua kewajiban tunai (<strong>${fmtInt(adv.totalRequiredGold)} Emas</strong>: ${obligationBreakdown}) sudah aman di dompet, tapi stok Minuman Energi tinggal <strong>${fmtInt(adv.energyDrinks)} kaleng</strong>.<br>
        • Jual di harga termurah pasar (<strong>${fmtEmas(adv.advisedMfgPrice)}</strong> / <strong>${fmtEmas(adv.advisedRawPrice)}</strong>) supaya cepat cair.<br>
        • <strong>Batas aman belanja Minuman Energi tunai:</strong> maks <strong>${fmtInt(adv.safeEdSpendGoldFloor)} Emas</strong> (${fmtInt(adv.safeEdBuyCount)} kaleng)${
          adv.activeListingsGoldAtBest > 10
            ? ` · proyeksi +dagangan aktif: <strong>${fmtInt(adv.projectedEdSpendGoldFloor)} Emas</strong>`
            : ''
        }.${undercutWarn}${ironLockNote}`;
    } else {
      advCls = 'ok';
      advTitle = `💎 Arus Kas Sangat Sehat — Santai Kejar Margin Maksimal`;
      advBody = `Emas tunai (<strong>${fmtInt(adv.goldNow)} Emas</strong>) sudah menutup seluruh kewajiban (<strong>${fmtInt(adv.totalRequiredGold)} Emas</strong>: ${obligationBreakdown}) dan stok Minuman Energi melimpah (<strong>${fmtInt(adv.energyDrinks)} kaleng</strong> = ${fmtDec(adv.drinksRunwayDays, 1)} hari).<br>
        • Tidak perlu banting harga! Boleh antre di <strong>${fmtEmas(adv.advisedMfgPrice)}</strong> (${esc(mfgItemName)}) / <strong>${fmtEmas(adv.advisedRawPrice)}</strong> (${esc(rawItemName)}) untuk margin penuh.<br>
        • <strong>Batas aman belanja Minuman Energi tunai:</strong> maks <strong>${fmtInt(adv.safeEdSpendGoldFloor)} Emas</strong> (${fmtInt(adv.safeEdBuyCount)} kaleng)${
          adv.activeListingsGoldAtBest > 10
            ? ` · setelah dagangan cair (${fmtInt(adv.activeListingsGoldAtBest)} Emas): <strong>${fmtInt(adv.projectedEdSpendGoldFloor)} Emas</strong>`
            : ''
        }.${undercutWarn}${ironLockNote}`;
    }

    const factoryExpStripHtml = upSt
      ? `<div style="padding:8px 9px;border-radius:10px;background:rgba(10,16,28,0.72);border:1px solid ${
          upSt.stage === 'READY'
            ? 'rgba(239,68,68,0.48)'
            : upSt.stage === 'IMMINENT'
            ? 'rgba(245,158,11,0.45)'
            : 'rgba(148,163,184,0.16)'
        };margin-bottom:8px;">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:5px;">
            <span style="font-size:11.5px;font-weight:700;color:#f1f5f9;">🏭 ${esc(upSt.companyName)} (Lv ${upSt.level} → ${upSt.nextLevel})</span>
            <span class="badge ${upSt.stage === 'READY' ? 'bad' : upSt.stage === 'IMMINENT' ? 'warn' : upSt.stage === 'BUILDING' ? 'info' : ''}" style="font-size:10.5px;padding:2px 7px;">EXP ${fmtDec(Math.min(100, upSt.expPct), 1)}% · ${esc(fmtEtaHours(upSt.hoursToFull))}</span>
          </div>
          <div class="bar-track" style="height:6px;margin-bottom:5px;">
            <div class="bar-fill ${upSt.expPct >= 85 ? 'over' : ''}" style="width:${Math.min(100, upSt.expPct).toFixed(1)}%"></div>
          </div>
          <div class="tiny num" style="margin-bottom:6px;line-height:1.45;">
            EXP <strong>${fmtInt(upSt.expCurrent)} / ${fmtInt(upSt.expNeed)}</strong>${upSt.expRemaining > 0 ? ` (kurang ${fmtInt(upSt.expRemaining)})` : ' (PENUH!)'} · Wajib: <strong class="gold">${fmtInt(upSt.goldCost)} Emas</strong> + bakar <strong>${fmtInt(upSt.burnRawUnits)} ${esc(rawItemName)}</strong>
            (${upSt.burnStockShortfall === 0 ? `<span class="pos">gudang ${fmtInt(upSt.warehouseStock)} ✓</span>` : `<span class="neg">gudang ${fmtInt(upSt.warehouseStock)}, kurang ${fmtInt(upSt.burnStockShortfall)}</span>`})
          </div>
          <label class="toggle-line" style="cursor:pointer;padding:5px 8px;font-size:11.5px;">
            <span>Cadangkan dana upgrade pabrik besi di saran keuangan</span>
            <input id="chk-inc-upgrade" type="checkbox" ${state.includeFactoryUpgrade ? 'checked' : ''}>
          </label>
        </div>`
      : '';

    return `
      <div class="card">
        <div class="card-hd">
          <span class="card-title">🧭 Penasihat Harga, Aset &amp; Kewajiban</span>
          <span class="badge ${advCls}">${esc(adv.pricingStyle)}</span>
        </div>
        <div class="row" style="margin-bottom:8px;">
          <div class="field">
            <label for="sel-next-train">Target Latihan Berikutnya (Wajib Lanjut)</label>
            <select id="sel-next-train">
              <option value="auto" ${state.nextTrainTargetStat === 'auto' ? 'selected' : ''}>Otomatis · Jadwal Tidur (${esc(nextTr.label)} Lv ${nextTr.nextLv} · ${fmtInt(nextTr.costGold)} Emas)</option>
              <option value="economy" ${state.nextTrainTargetStat === 'economy' ? 'selected' : ''}>Ekonomi Lv ${s.trainOptions.economy.nextLv} (${fmtInt(s.trainOptions.economy.costGold)} Emas)</option>
              <option value="education" ${state.nextTrainTargetStat === 'education' ? 'selected' : ''}>Pendidikan Lv ${s.trainOptions.education.nextLv} (${fmtInt(s.trainOptions.education.costGold)} Emas)</option>
              <option value="strength" ${state.nextTrainTargetStat === 'strength' ? 'selected' : ''}>Kekuatan Lv ${s.trainOptions.strength.nextLv} (${fmtInt(s.trainOptions.strength.costGold)} Emas)</option>
            </select>
          </div>
        </div>
        <div class="kpi-grid cols-2" style="margin-bottom:8px;">
          <div class="kpi">
            <div class="kpi-label">Emas Tunai / Kewajiban</div>
            <div class="kpi-val num ${adv.goldShortfall > 0 ? 'warn-txt' : 'pos'}">${fmtInt(adv.goldNow)} / ${fmtInt(adv.totalRequiredGold)}</div>
            <div class="kpi-sub">${esc(obligationBreakdown)}</div>
          </div>
          <div class="kpi">
            <div class="kpi-label">Dagangan Pasar Global (${adv.activeListingsCount})</div>
            <div class="kpi-val num ${adv.activeListingsTotalGold > 0 ? 'gold' : ''}">${fmtInt(adv.activeListingsTotalGold)} Emas</div>
            <div class="kpi-sub">${
              adv.activeListingsUndercutGold > 0.5
                ? `⚠️ ${fmtInt(adv.activeListingsUndercutGold)} kalah harga`
                : adv.activeListingsGoldAtBest > 0
                ? '✓ Semua di harga termurah'
                : 'Belum ada jualan aktif'
            }</div>
          </div>
          <div class="kpi">
            <div class="kpi-label">Cadangan ${esc(tx.currencyCode)} (Valas)</div>
            <div class="kpi-val num sky">${fmtInt(adv.localBalance)}</div>
            <div class="kpi-sub">${adv.localGoldEq > 0 ? `≈ ${fmtInt(adv.localGoldEq)} Emas ban serep` : 'Cadangan lokal'}</div>
          </div>
          <div class="kpi">
            <div class="kpi-label">Stok Minuman Energi</div>
            <div class="kpi-val num ${adv.drinksRunwayDays >= 0.8 ? 'pos' : 'warn-txt'}">${fmtInt(adv.energyDrinks)}</div>
            <div class="kpi-sub">Cukup ~${fmtDec(adv.drinksRunwayDays, 1)} hari kerja</div>
          </div>
        </div>
        ${factoryExpStripHtml}
        <div class="kpi-grid cols-2" style="margin-bottom:8px;">
          <div class="kpi">
            <div class="kpi-label">Saran Jual ${esc(mfgItemName)} Sekarang</div>
            <div class="kpi-val num gold">${fmtEmas(adv.advisedMfgPrice)}</div>
            <div class="kpi-sub">Margin ${fmtDec(adv.advisedMfgMarginPct, 1)}%${adv.extraMfgToList > 0 ? ` · Tambah ${fmtInt(adv.extraMfgToList)} unit` : adv.listingsCoverAllObligations && adv.goldShortfall > 0 ? ' · Dagangan cukup ✓' : ''}</div>
          </div>
          <div class="kpi">
            <div class="kpi-label">Saran Jual ${esc(rawItemName)} Sekarang</div>
            <div class="kpi-val num gold">${fmtEmas(adv.advisedRawPrice)}</div>
            <div class="kpi-sub">Margin ${fmtDec(adv.advisedRawMarginPct, 1)}%${adv.extraRawToList > 0 ? ` · Tambah ${fmtInt(adv.extraRawToList)} unit` : ''}</div>
          </div>
        </div>
        <div class="callout ${advCls === 'warn' ? '' : advCls}">
          <strong>${advTitle}</strong><br>
          ${advBody}
        </div>
      </div>

      ${renderTrainingSleepCard(s)}

      <div class="callout ok">${headline}</div>

      <div class="card">
        <div class="card-hd">
          <span class="card-title">Harga Pasar Global &amp; Pajak Negara Sekarang</span>
          <span class="badge ${tx.sellerIsWto ? 'ok' : ''}">${esc(tx.stateName)}${tx.sellerIsWto ? ' · WTO' : ''}</span>
        </div>
        <div class="kpi-grid cols-2" style="margin-bottom:8px;">
          <div class="kpi">
            <div class="kpi-label">Termurah ${esc(rawItemName)}</div>
            <div class="kpi-val num gold">${fmtEmas(s.rawPriceGold)}</div>
            <div class="kpi-sub">Rata-rata 24 jam: ${fmtEmas(s.rawBook.avg24h, 3)}</div>
          </div>
          <div class="kpi">
            <div class="kpi-label">Termurah ${esc(mfgItemName)}</div>
            <div class="kpi-val num gold">${fmtEmas(s.mfgPriceGold)}</div>
            <div class="kpi-sub">Rata-rata 24 jam: ${fmtEmas(s.mfgBook.avg24h, 2)}</div>
          </div>
        </div>
        <div class="tiny" style="margin-bottom:8px;">
          Pajak negara saat ini: Produksi <strong>${fmtPct(tx.prodTaxRate, 1)}</strong> · Ekspor Pasar Global <strong>${fmtPct(tx.effectiveExportTaxRate, 1)}</strong> · Impor <strong>${fmtPct(tx.effectiveImportTaxRate, 1)}</strong>
        </div>
        <div class="row" style="margin-bottom:7px;">
          <div class="field">
            <label for="inp-ed-cost">Modal 1 Minuman Energi (Emas)</label>
            <input id="inp-ed-cost" type="number" min="0" step="0.01" value="${esc(state.edCostGold)}">
          </div>
          <div class="field">
            <label for="inp-margin">Target Margin Untung (%)</label>
            <input id="inp-margin" type="number" min="0" max="90" step="5" value="${esc(state.targetPct)}">
          </div>
        </div>
        <label class="toggle-line" style="cursor:pointer;">
          <span>Pembeli sesama anggota <strong>WTO</strong> (bebas pajak ekspor 0%)</span>
          <input id="chk-wto-buyer" type="checkbox" ${state.assumeWtoBuyer ? 'checked' : ''}>
        </label>
      </div>

      ${renderMarketQueueCard(s)}

      <div class="card">
        <div class="card-hd">
          <span class="card-title">Pilihan 1: Jual ${esc(rawItemName)} Langsung</span>
          <span class="badge ${ec.raw.profitPer1E >= 0 ? 'ok' : 'bad'} num">Margin ${fmtDec(ec.raw.marginPct, 1)}%</span>
        </div>
        <div class="kpi-grid">
          <div class="kpi">
            <div class="kpi-label">Modal / Unit</div>
            <div class="kpi-val num">${fmtDec(ec.raw.hppPerUnit, 3)}</div>
            <div class="kpi-sub">Emas (Minuman Energi)</div>
          </div>
          <div class="kpi">
            <div class="kpi-label">Untung / ${fmtInt(s.threshold)} E</div>
            <div class="kpi-val num ${ec.raw.profitPer1E >= 0 ? 'pos' : 'neg'}">${fmtSignedEmas(ec.raw.profitPer1E * s.threshold, 0)}</div>
            <div class="kpi-sub">Balik modal ${fmtSignedPctVal(ec.raw.roiPct, 0)}</div>
          </div>
          <div class="kpi">
            <div class="kpi-label">Saran Harga Jual</div>
            <div class="kpi-val num gold">${fmtEmas(ec.raw.rec.recommended)}</div>
            <div class="kpi-sub">Minimal impas ${fmtEmas(ec.raw.rec.breakEven)}</div>
          </div>
        </div>
        <div class="tiny" style="margin-top:7px;">${esc(ec.raw.rec.strategyNote)}</div>
      </div>

      <div class="card">
        <div class="card-hd">
          <span class="card-title">Pilihan 2: Olah Besi → Jual ${esc(mfgItemName)}</span>
          <span class="badge ${ec.integrated.profitPer1E >= 0 ? 'ok' : 'bad'} num">Margin ${fmtDec(ec.integrated.marginPct, 1)}%</span>
        </div>
        <div class="kpi-grid">
          <div class="kpi">
            <div class="kpi-label">Modal / ${esc(mfgItemName)}</div>
            <div class="kpi-val num">${fmtDec(ec.integrated.hppPerUnit, 2)}</div>
            <div class="kpi-sub">Pakai ${fmtDec(ec.integrated.totalEnergyPerMfg, 2)} minuman</div>
          </div>
          <div class="kpi">
            <div class="kpi-label">Untung / ${fmtInt(s.threshold)} E</div>
            <div class="kpi-val num ${ec.integrated.profitPer1E >= 0 ? 'pos' : 'neg'}">${fmtSignedEmas(ec.integrated.profitPer1E * s.threshold, 0)}</div>
            <div class="kpi-sub">${fmtSignedEmas(ec.integrated.profitPerUnit, 2)} / unit</div>
          </div>
          <div class="kpi">
            <div class="kpi-label">Saran Harga Jual</div>
            <div class="kpi-val num gold">${fmtEmas(ec.integrated.rec.recommended)}</div>
            <div class="kpi-sub">Minimal impas ${fmtEmas(ec.integrated.rec.breakEven)}</div>
          </div>
        </div>
        <div class="tiny" style="margin-top:7px;">${esc(ec.integrated.rec.strategyNote)}</div>
      </div>

      <details class="fold">
        <summary>Lihat Opsi Lain (Beli Besi di Pasar, Jualan Aktifmu &amp; Bank Dunia)</summary>
        <div class="strat-box" style="margin-bottom:8px;">
          <strong>Beli ${esc(rawItemName)} di Pasar (${fmtEmas(s.rawPriceGold)}) → Rakit jadi ${esc(mfgItemName)}</strong>
          <div class="tiny num" style="margin-top:3px;">
            Total modal bahan + minuman: <strong>${fmtEmas(ec.marketCraft.hppPerUnit, 3)}</strong> / unit ·
            Untung bersih: <strong class="${ec.marketCraft.profitPerUnit >= 0 ? 'pos' : 'neg'}">${fmtSignedEmas(ec.marketCraft.profitPerUnit, 3)} / unit</strong> (Margin ${fmtDec(ec.marketCraft.marginPct, 1)}%, atau <strong class="pos">${fmtSignedEmas(ec.marketCraft.profitPer1E * s.energyMax, 1)}</strong> per 1× kerja penuh).
          </div>
        </div>

        <div class="tiny" style="margin-bottom:8px;">
          <strong>Harga Beli Bank Dunia (${esc(rawItemName)}):</strong> ${fmtEmas(ec.raw.buybackPrice, 4)}/unit (sisa anggaran Bank Dunia hari ini: ${fmtEmas(state.bankBuyback.remainingBudgetGold, 0)}).
          ${
            ec.raw.localGoldEq > 0
              ? `<br><strong>Pasar Lokal (${esc(tx.currencyCode)} → Valas):</strong> setara ${fmtEmas(ec.raw.localGoldEq, 4)} bersih/unit.`
              : ''
          }
        </div>

        ${
          myListings.length
            ? `<div class="tiny" style="margin-bottom:4px;"><strong>Barang yang Sedang Kamu Jual di Pasar Global:</strong></div>
               <div style="display:flex;flex-direction:column;gap:5px;margin-bottom:8px;">
                 ${myListings
                   .map((o) => {
                     const qty = Core.toNum(o.remaining ?? o.quantity, 0);
                     const price = Core.centiToGold(o.pricePerUnit, 0);
                     const key = o.slotKey || `${String(o.itemType || '').toUpperCase()}:${String(o.tier || 'T1').toUpperCase()}`;
                     const best = state.globalBook[key]?.bestAsk || 0;
                     const diff = best > 0 ? price - best : 0;
                     const hppRef = key === s.rawSlotKey ? ec.raw.hppPerUnit : key === s.mfgSlotKey ? ec.integrated.hppPerUnit : 0;
                     const net = Core.calcGlobalSellProceeds(qty, price, tx.effectiveExportTaxRate).netGold;
                     const prof = hppRef > 0 ? net - hppRef * qty : 0;
                     const mgn = hppRef > 0 ? Core.calcMarginPct(prof, net) : 0;
                     return `<div class="toggle-line">
                       <div class="num">
                         <strong>${esc(Core.itemDisplayName(o.itemType, o.tier))} ×${fmtInt(qty)}</strong> @ <span class="gold">${fmtEmas(price)}</span>
                         ${hppRef > 0 ? `<div class="tiny">Jika laku: untung <strong class="pos">${fmtSignedEmas(prof, 1)}</strong> (Margin ${fmtDec(mgn, 1)}%)</div>` : ''}
                       </div>
                       ${diff <= 0.0001 ? '<span class="badge ok">Termurah ✓</span>' : `<span class="badge warn">Lebih mahal +${fmtDec(diff, 2)}</span>`}
                     </div>`;
                   })
                   .join('')}
               </div>`
            : ''
        }

        ${
          uRaw
            ? `<div class="sep"></div>
               <div class="tiny" style="margin-bottom:5px;"><strong>Hitung Balik Modal Upgrade ${esc(s.rawCompany?.name || 'Pabrik Besi')} (+1 Level):</strong></div>
               <div class="row" style="margin-bottom:6px;">
                 <div class="field"><label for="inp-up-raw-g">Biaya Emas (otomatis)</label><input id="inp-up-raw-g" type="number" min="0" placeholder="${fmtInt(s.effUpgradeRawGold)}" value="${state.upgradeRawGold !== null ? esc(state.upgradeRawGold) : ''}"></div>
                 <div class="field"><label for="inp-up-raw-b">Bakar Besi (otomatis)</label><input id="inp-up-raw-b" type="number" min="0" placeholder="${fmtInt(s.effUpgradeRawBurn)}" value="${state.upgradeRawBurn !== null ? esc(state.upgradeRawBurn) : ''}"></div>
               </div>
               <div class="tiny num">
                 Tambahan hasil: <strong class="pos">+${fmtInt(uRaw.extraUnitsPerDay)} ${esc(rawItemName)}/hari</strong> → balik modal dalam <strong>${Number.isFinite(uRaw.paybackDays) ? `${fmtDec(uRaw.paybackDays, 1)} hari` : '—'}</strong>.
                 <br>Dampak latihan stat (per ${fmtInt(s.threshold)} energi): +1 Ekonomi = <strong>+${fmtDec(uRaw.gainPlus1EcoUnits, 0)}</strong> · +1 Pendidikan = <strong>+${fmtDec(uRaw.gainPlus1EduUnits, 0)}</strong> besi/hari.
               </div>`
            : ''
        }
      </details>

      ${renderWorkforceFoldHtml(s)}
    `;
  }

  function renderWorkforceFoldHtml(s) {
    const owned = state.companies.filter((c) => !state.me?.id || c.ownerId === state.me.id);
    const chosenId =
      state.selectedWorkforceCompanyId ||
      (s.rawCompany && state.workforceByCompanyId[s.rawCompany.id] ? s.rawCompany.id : '') ||
      state.activeCompanyPageId ||
      s.rawCompany?.id ||
      '';
    const info = buildWorkforceSummaryForCompany(chosenId, s);
    const compOpts = owned
      .map(
        (c) =>
          `<option value="${esc(c.id)}" ${c.id === chosenId ? 'selected' : ''}>${esc(c.name)} (${esc(
            Core.itemDisplayName(c.produces, c.tier)
          )})</option>`
      )
      .join('');

    if (!info) {
      return `
        <details class="fold">
          <summary>👷 Analisis Untung/Rugi Pegawai Pabrik (7 Hari)</summary>
          <div class="tiny">Klik <strong>↻ Perbarui</strong> atau buka halaman <code>/company</code> untuk memuat daftar pegawai pabrikmu.</div>
        </details>`;
    }

    const { analysis, itemName, marketPrice } = info;
    const cur = analysis.currency;
    const wEmp = analysis.wageWorkers;
    const sEmp = analysis.shareWorkers;
    const empRows = analysis.rows
      .filter((r) => r.mode !== 'OWNER')
      .slice(0, 15)
      .map((r) => {
        const typeLbl =
          r.mode === 'SHARE'
            ? `Bagi hasil (${fmtInt(r.ownerNetUnits)} unit)`
            : `Upah ${fmtDec(r.rateLocalPer10E, 2)} ${cur} · maks aman ${fmtDec(r.maxSafeWageLocalPer10E, 1)}`;
        return `<tr>
          <td>
            <strong>${esc(r.name)}</strong>
            <div class="tiny">${esc(typeLbl)}</div>
          </td>
          <td class="r num">
            <strong class="${r.profitGold >= 0 ? 'pos' : 'neg'}">${fmtSignedEmas(r.profitGold, 1)}</strong>
            <div class="tiny">${r.mode === 'SHARE' ? 'Biaya 0' : `Margin ${fmtDec(r.marginPct, 0)}%`}</div>
          </td>
        </tr>`;
      })
      .join('');

    return `
      <details class="fold">
        <summary>👷 Analisis Untung/Rugi Pegawai (${analysis.windowDays} Hari · ${fmtSignedEmas(analysis.allEmployees.profitGold, 0)})</summary>
        <div class="row" style="margin-bottom:8px;">
          <div class="field">
            <label for="sel-wf-comp">Pabrik</label>
            <select id="sel-wf-comp">${compOpts}</select>
          </div>
          <div class="field">
            <label for="sel-wf-fx">Kurs Upah (${esc(cur)} / Emas)</label>
            <select id="sel-wf-fx">
              <option value="fx_sell" ${state.wageFxMode === 'fx_sell' ? 'selected' : ''}>Valas (${fmtDec(state.localAndFx.bestSellGoldToLocal || state.localAndFx.bestLocalPerGold || 10, 2)})</option>
              <option value="mint" ${state.wageFxMode === 'mint' ? 'selected' : ''}>Bank Dunia (${fmtDec(state.localAndFx.mintRate || 10, 0)})</option>
              ${state.localAndFx.bestLocalPerGold > 0 ? `<option value="fx_buy" ${state.wageFxMode === 'fx_buy' ? 'selected' : ''}>Valas Beli (${fmtDec(state.localAndFx.bestLocalPerGold, 2)})</option>` : ''}
            </select>
          </div>
        </div>
        <div class="kpi-grid cols-2" style="margin-bottom:8px;">
          <div class="kpi">
            <div class="kpi-label">Pegawai Upah ${esc(cur)} (${wEmp.count})</div>
            <div class="kpi-val num ${wEmp.profitGold >= 0 ? 'pos' : 'neg'}">${fmtSignedEmas(wEmp.profitGold, 0)}</div>
            <div class="kpi-sub">Margin ${fmtDec(wEmp.marginPct, 1)}% · Gaji ${fmtInt(wEmp.wageLocal)} ${esc(cur)}</div>
          </div>
          <div class="kpi">
            <div class="kpi-label">Pegawai Bagi Hasil (${sEmp.count})</div>
            <div class="kpi-val num sky">${fmtSignedEmas(sEmp.profitGold, 0)}</div>
            <div class="kpi-sub">Bagian kamu: ${fmtInt(sEmp.ownerNetUnits)} ${esc(itemName)}</div>
          </div>
        </div>
        <div class="tiny" style="margin-bottom:6px;">
          Basis harga ${esc(itemName)}: <strong>${fmtEmas(marketPrice)}</strong> · Di halaman <code>/company</code> analisis ini juga muncul langsung di setiap baris pegawai.
        </div>
        ${
          empRows
            ? `<table><thead><tr><th>Pegawai</th><th class="r">Untung Kamu (7h)</th></tr></thead><tbody>${empRows}</tbody></table>`
            : `<div class="tiny">Belum ada aktivitas pegawai dalam 7 hari terakhir.</div>`
        }
      </details>`;
  }

  // ---- TAB 3: SERANGAN ----
  function renderCombatTab(s) {
    const c = s.combat;
    const regionName = s.combatRegion?.name || 'Lokasi Sekarang';
    const totalBonusPct = (c.buffMult - 1) * 100;
    const regionOptions = state.regionsList.length
      ? state.regionsList
          .slice()
          .sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')))
          .map(
            (r) =>
              `<option value="${esc(r.slug || r.code || r.id)}" ${
                s.combatRegion && (r.slug === s.combatRegion.slug || r.id === s.combatRegion.id) ? 'selected' : ''
              }>${esc(r.name)}</option>`
          )
          .join('')
      : `<option value="">${esc(regionName)}</option>`;

    const weaponRows = c.weapons
      .map(
        (w) => `
        <tr>
          <td>
            <strong>Senjata ${w.tier}</strong>
            <div class="tiny">Pakai ${fmtInt(w.count)} unit</div>
          </td>
          <td class="r num">
            <strong class="gold">${fmtInt(w.mean)}</strong>
            <div class="tiny">${fmtInt(w.minNormal)} – ${fmtInt(w.maxNormal)}</div>
          </td>
          <td class="r num">
            <strong class="pos">${fmtInt(w.minCrit)} – ${fmtInt(w.maxCrit)}</strong>
            <div class="tiny">${w.unitPrice > 0 ? `Biaya ~${fmtEmas(w.weaponCostGold, 0)}` : `XP +${fmtInt(w.xp)}`}</div>
          </td>
        </tr>`
      )
      .join('');

    const heavyRows = c.heavy
      .map(
        (h) => `
        <tr>
          <td><strong>Kapal / Drone ${h.tier}</strong><div class="tiny">${fmtInt(h.count)} unit (${fmtInt(h.energyUsed)} energi)</div></td>
          <td class="r num"><strong class="sky">${fmtInt(h.mean)}</strong><div class="tiny">${fmtInt(h.minNormal)} – ${fmtInt(h.maxNormal)}</div></td>
          <td class="r num">XP +${fmtInt(h.xp)}</td>
        </tr>`
      )
      .join('');

    return `
      <div class="card">
        <div class="card-hd">
          <span class="card-title">Kekuatan Serangan Kamu Sekarang</span>
          <span class="badge ok">Bonus ${fmtSignedPctVal(totalBonusPct, 0)}</span>
        </div>
        <div class="kpi-grid">
          <div class="kpi">
            <div class="kpi-label">Serangan T1 (${fmtInt(c.energy)} E)</div>
            <div class="kpi-val num pos">${fmtInt(c.weapons[0].mean)}</div>
            <div class="kpi-sub">Rata-rata 1× serang</div>
          </div>
          <div class="kpi">
            <div class="kpi-label">Senjata / 10 Energi</div>
            <div class="kpi-val num gold">${fmtInt(c.w10)} unit</div>
            <div class="kpi-sub">+${fmtInt(c.milestone.levelsNeeded)} level jadi ${c.milestone.nextW10}</div>
          </div>
          <div class="kpi">
            <div class="kpi-label">Level &amp; Kekuatan</div>
            <div class="kpi-val num">${fmtInt(c.level)} / ${fmtInt(c.strength)}</div>
            <div class="kpi-sub">Lokasi: ${esc(regionName)}</div>
          </div>
        </div>
        <div class="tiny" style="margin-top:8px;">
          Rincian bonus di <strong>${esc(regionName)}</strong>: Militer Kota <strong>+${fmtPct(c.bMilitary, 0)}</strong> · Ideologi Nasionalisme <strong>${c.bNationalism > 0 ? '+10%' : '0%'}</strong> · Konvoi Komando Depan <strong>+${fmtPct(c.bKd, 0)}</strong>.
        </div>
      </div>

      <div class="card">
        <div class="row" style="margin-bottom:9px;">
          <div class="field"><label for="sel-combat-region">Wilayah Perang</label><select id="sel-combat-region">${regionOptions}</select></div>
          <div class="field">
            <label for="sel-combat-energy">Energi untuk Menyerang</label>
            <select id="sel-combat-energy">
              <option value="10" ${state.combatEnergyMode === '10' ? 'selected' : ''}>1× Klik (10 energi)</option>
              <option value="100" ${state.combatEnergyMode === '100' ? 'selected' : ''}>100 energi</option>
              <option value="bar" ${state.combatEnergyMode === 'bar' ? 'selected' : ''}>1 Bar Penuh (${fmtInt(s.energyMax)} energi)</option>
              <option value="all_ed" ${state.combatEnergyMode === 'all_ed' ? 'selected' : ''}>Habis Semua Minuman (${fmtInt(s.energyDrinks + s.liveEnergy)})</option>
              <option value="custom" ${state.combatEnergyMode === 'custom' ? 'selected' : ''}>Angka Bebas</option>
            </select>
          </div>
          ${
            state.combatEnergyMode === 'custom'
              ? `<div class="field" style="flex:0 0 90px;"><label for="inp-combat-e">Energi</label><input id="inp-combat-e" type="number" min="10" step="10" value="${esc(state.combatCustomEnergy)}"></div>`
              : ''
          }
        </div>
        <table>
          <thead>
            <tr><th>Senjata</th><th class="r">Rata-rata / Normal</th><th class="r">Jika Kritis (1,5×)</th></tr>
          </thead>
          <tbody>${weaponRows}</tbody>
        </table>
      </div>

      <details class="fold">
        <summary>Serangan Kapal / Drone &amp; Simulasi Tambah Kekuatan</summary>
        <div class="row" style="margin-bottom:9px;">
          <div class="field"><label for="inp-whatif-str">Coba Tambah Kekuatan (+)</label><input id="inp-whatif-str" type="number" step="5" value="${esc(state.combatWhatIfStr)}"></div>
          <div class="field"><label for="inp-whatif-lv">Coba Tambah Level (+)</label><input id="inp-whatif-lv" type="number" step="1" value="${esc(state.combatWhatIfLv)}"></div>
          <div class="field"><label for="inp-kd-pct">Komando Depan (%)</label><input id="inp-kd-pct" type="number" min="0" max="8" step="1" placeholder="${fmtDec(s.convoy.forwardCommandPct, 0)}" value="${esc(state.overrides.combatForwardPct)}"></div>
        </div>
        <table>
          <thead><tr><th>Kapal / Drone (40 energi/blok)</th><th class="r">Rata-rata / Normal</th><th class="r">XP</th></tr></thead>
          <tbody>${heavyRows}</tbody>
        </table>
      </details>
    `;
  }

  // ---- TAB 4: TERJEMAH CHAT & DM + PENGATURAN LANJUTAN ----
  function renderChatTab(s) {
    const ov = state.overrides;
    const langOptions = Core.TRANSLATE_LANGS.filter((l) => l.code !== 'id')
      .map((l) => `<option value="${esc(l.code)}" ${state.trBoxTarget === l.code ? 'selected' : ''}>${esc(l.name)}</option>`)
      .join('');

    const multiHtml = state.trBoxMulti
      ? `<div style="display:flex;flex-direction:column;gap:6px;margin-top:8px;">
          ${[
            ['tr', '🇹🇷 Turki', state.trBoxMulti.tr],
            ['es', '🇪🇸 Spanyol', state.trBoxMulti.es],
            ['en', '🇬🇧 Inggris', state.trBoxMulti.en]
          ]
            .map(
              ([code, lbl, val]) => `<div class="strat-box">
                <div class="card-hd" style="margin-bottom:4px;">
                  <strong>${lbl}</strong>
                  <div class="row">
                    <button type="button" class="chip" data-copy-tr="${code}">Salin</button>
                    <button type="button" class="chip active" data-insert-tr="${code}">Masukkan ke Chat</button>
                  </div>
                </div>
                <div style="font-size:12.5px;color:#f8fafc;word-break:break-word;">${esc(val || '—')}</div>
              </div>`
            )
            .join('')}
        </div>`
      : '';

    return `
      <div class="card">
        <div class="card-hd">
          <span class="card-title">Terjemahan Chat, DM &amp; Artikel</span>
          <span class="badge ${state.trUiHidden ? 'warn' : state.trAutoEnabled ? 'ok' : ''}">${state.trUiHidden ? 'Sedang Disembunyikan' : state.trAutoEnabled ? 'Aktif' : 'Manual'}</span>
        </div>
        <div class="toggle-line" style="margin-bottom:8px;">
          <span>${state.trUiHidden ? 'Tampilan translate sedang <strong>disembunyikan</strong> (layar normal)' : 'Tampilan tombol &amp; bar translate sedang <strong>ditampilkan</strong>'}</span>
          <button type="button" class="icon-btn primary" id="btn-toggle-tr-ui">${state.trUiHidden ? '🌐 Tampilkan Lagi' : '👁️ Sembunyikan'}</button>
        </div>
        <label class="toggle-line" style="cursor:pointer;margin-bottom:8px;">
          <span>Terjemahkan otomatis pesan bahasa asing ke <strong>Indonesia</strong></span>
          <input id="chk-tr-auto" type="checkbox" ${state.trAutoEnabled ? 'checked' : ''}>
        </label>
        <div class="row">
          <div class="field">
            <label for="sel-tr-skip">Bahasa yang Tidak Perlu Diterjemahkan Otomatis</label>
            <select id="sel-tr-skip">
              <option value="id_en" ${state.trSkipMode === 'id_en' ? 'selected' : ''}>Indonesia &amp; Inggris (hanya terjemah Turki, Spanyol, Rusia, dll)</option>
              <option value="id_only" ${state.trSkipMode === 'id_only' ? 'selected' : ''}>Hanya Indonesia (terjemahkan Inggris juga)</option>
              <option value="none" ${state.trSkipMode === 'none' ? 'selected' : ''}>Terjemahkan semua bahasa selain Indonesia</option>
            </select>
          </div>
          <div class="field" style="flex:0 0 auto;justify-content:flex-end;">
            <label>&nbsp;</label>
            <button type="button" class="icon-btn primary" id="btn-rescan-chat" style="height:32px;">↻ Scan Ulang</button>
          </div>
        </div>
        <div class="tiny" style="margin-top:8px;">
          <strong>Shortcut cepat:</strong> <strong>Alt + T</strong> untuk menerjemahkan ketikan di Chat, DM, Komentar, atau Tulis Artikel (<code>/press/new</code>) · <strong>Alt + Shift + T</strong> untuk sembunyikan / munculkan lagi semua tampilan translate.
        </div>
      </div>

      <div class="card">
        <div class="card-hd">
          <span class="card-title">Terjemahkan Ketikan Indonesia</span>
        </div>
        <div class="field" style="margin-bottom:8px;">
          <label for="txt-tr-source">Tulis pesan dalam Bahasa Indonesia</label>
          <textarea id="txt-tr-source" placeholder="Contoh: Halo kawan, apakah kamu mau beli senjata T1?">${esc(state.trBoxSource)}</textarea>
        </div>
        <div class="row" style="margin-bottom:8px;">
          <div class="field"><label for="sel-tr-target">Bahasa Tujuan</label><select id="sel-tr-target">${langOptions}</select></div>
          <div class="field" style="flex:0 0 auto;justify-content:flex-end;">
            <label>&nbsp;</label>
            <div class="row">
              <button type="button" class="icon-btn primary" id="btn-tr-single" style="height:32px;" ${state.trBoxBusy ? 'disabled' : ''}>Terjemahkan</button>
              <button type="button" class="icon-btn" id="btn-tr-multi" style="height:32px;" ${state.trBoxBusy ? 'disabled' : ''}>Turki + Spanyol + Inggris</button>
            </div>
          </div>
        </div>
        ${
          state.trBoxResult
            ? `<div class="strat-box best">
                <div class="card-hd" style="margin-bottom:4px;">
                  <strong>Hasil (${Core.langShortLabel(state.trBoxTarget)})</strong>
                  <div class="row">
                    <button type="button" class="chip" id="btn-copy-tr-single">Salin</button>
                    <button type="button" class="chip active" id="btn-insert-tr-single">Masukkan ke Chat</button>
                  </div>
                </div>
                <div style="font-size:12.5px;color:#f8fafc;word-break:break-word;">${esc(state.trBoxResult)}</div>
              </div>`
            : ''
        }
        ${multiHtml}
      </div>

      <details class="fold">
        <summary>Pengaturan Panel &amp; Coba Ubah Angka Manual (Simulasi)</summary>
        <div class="row" style="margin-bottom:8px;">
          <div class="field">
            <label for="sel-refresh">Perbarui Data Otomatis</label>
            <select id="sel-refresh">
              <option value="0" ${state.autoRefreshSec === 0 ? 'selected' : ''}>Manual saja (klik Perbarui)</option>
              <option value="30" ${state.autoRefreshSec === 30 ? 'selected' : ''}>Setiap 30 detik</option>
              <option value="60" ${state.autoRefreshSec === 60 ? 'selected' : ''}>Setiap 1 menit</option>
              <option value="120" ${state.autoRefreshSec === 120 ? 'selected' : ''}>Setiap 2 menit</option>
            </select>
          </div>
          <div class="field" style="flex:0 0 auto;justify-content:flex-end;">
            <label>Posisi Panel</label>
            <div class="row">
              <button type="button" class="chip" id="btn-dock-left">Kiri</button>
              <button type="button" class="chip" id="btn-dock-right">Kanan</button>
              <button type="button" class="chip" id="btn-copy-summary">Salin Laporan</button>
            </div>
          </div>
        </div>
        <div class="sep"></div>
        <div class="card-hd" style="margin-bottom:6px;">
          <span class="tiny">Kosongkan kotak di bawah untuk memakai data asli dari game.</span>
          ${s.hasOverride ? `<button type="button" class="icon-btn primary" id="btn-reset-ov">Reset ke Asli</button>` : ''}
        </div>
        <div class="row" style="margin-bottom:6px;">
          <div class="field"><label>Pajak Prod (%)</label><input data-ov="productionTaxPct" type="number" step="0.1" placeholder="${fmtDec(s.taxes.prodTaxRate * 100, 1)}" value="${esc(ov.productionTaxPct)}"></div>
          <div class="field"><label>Pajak Ekspor (%)</label><input data-ov="exportTaxPct" type="number" step="0.1" placeholder="${fmtDec(s.taxes.rawExportTaxRate * 100, 1)}" value="${esc(ov.exportTaxPct)}"></div>
          <div class="field"><label>Harga Besi</label><input data-ov="rawPriceGold" type="number" step="0.01" placeholder="${fmtDec(s.rawBook.bestAsk, 2)}" value="${esc(ov.rawPriceGold)}"></div>
          <div class="field"><label>Harga T1</label><input data-ov="mfgPriceGold" type="number" step="0.01" placeholder="${fmtDec(s.mfgBook.bestAsk, 2)}" value="${esc(ov.mfgPriceGold)}"></div>
        </div>
        <div class="row" style="margin-bottom:6px;">
          <div class="field"><label>Level</label><input data-ov="level" type="number" placeholder="${fmtInt(Core.toNum(s.me.level, 1))}" value="${esc(ov.level)}"></div>
          <div class="field"><label>Kekuatan</label><input data-ov="strength" type="number" placeholder="${fmtInt(Core.toNum(s.me.strength, 0))}" value="${esc(ov.strength)}"></div>
          <div class="field"><label>Ekonomi</label><input data-ov="economySkill" type="number" placeholder="${fmtInt(Core.toNum(s.me.economySkill, 0))}" value="${esc(ov.economySkill)}"></div>
          <div class="field"><label>Pendidikan</label><input data-ov="education" type="number" placeholder="${fmtInt(Core.toNum(s.me.education, 0))}" value="${esc(ov.education)}"></div>
        </div>
        <div class="tiny" style="margin-top:6px;">Status koneksi sesi: <strong>${esc(authHeaderSummary())}</strong></div>
      </details>
    `;
  }

  function clampPanelPosition(left, top) {
    if (!shadowRoot) return;
    const panel = shadowRoot.getElementById('panel');
    if (!panel) return;
    const w = panel.offsetWidth || 460;
    const h = panel.offsetHeight || 540;
    const maxL = Math.max(8, window.innerWidth - w - 8);
    const maxT = Math.max(8, window.innerHeight - h - 8);
    const clampedL = Math.max(8, Math.min(left, maxL));
    const clampedT = Math.max(8, Math.min(top, maxT));
    panel.style.left = `${clampedL}px`;
    panel.style.top = `${clampedT}px`;
    panel.style.right = 'auto';
    panel.style.bottom = 'auto';
    panelPos = { left: clampedL, top: clampedT };
  }

  function applySavedPanelPos() {
    if (!shadowRoot || !panelPos) return;
    clampPanelPosition(panelPos.left, panelPos.top);
  }

  function clampLauncherPosition(left, top) {
    if (!shadowRoot) return;
    const wrap = shadowRoot.getElementById('launcher-wrap');
    if (!wrap) return;
    const w = wrap.offsetWidth || 104;
    const h = wrap.offsetHeight || 28;
    const maxL = Math.max(8, window.innerWidth - w - 8);
    const maxT = Math.max(8, window.innerHeight - h - 8);
    const clampedL = Math.max(8, Math.min(left, maxL));
    const clampedT = Math.max(8, Math.min(top, maxT));
    wrap.style.left = `${clampedL}px`;
    wrap.style.top = `${clampedT}px`;
    wrap.style.right = 'auto';
    wrap.style.bottom = 'auto';
    launcherPos = { left: clampedL, top: clampedT };
  }

  function applySavedLauncherPos() {
    if (!shadowRoot || !launcherPos) return;
    clampLauncherPosition(launcherPos.left, launcherPos.top);
  }

  function announce(msg) {
    if (!announceEl) return;
    announceEl.textContent = msg;
    setTimeout(() => {
      if (announceEl && announceEl.textContent === msg) announceEl.textContent = '';
    }, 1200);
  }

  function insertTextIntoActiveChatInput(text) {
    if (!text) return false;
    const visibleInputs = [
      ...document.querySelectorAll('textarea[data-testid="pm-input"], input[data-testid="chat-input"], input[data-testid="comment-composer"]')
    ].filter((inp) => inp.offsetParent !== null);
    const target = visibleInputs[visibleInputs.length - 1];
    if (!target) return false;
    const maxLen = Core.toNum(target.getAttribute('maxlength'), 0);
    const clipped = maxLen > 0 && text.length > maxLen ? text.slice(0, maxLen) : text;
    setReactInputValue(target, clipped);
    target.focus();
    return true;
  }

  function buildCopySummary(s) {
    const rawName = Core.itemDisplayName(s.rawItemType, 'T1');
    const mfgName = Core.itemDisplayName(s.mfgItemType, s.mfgTier);
    return [
      `Parlamentum Helper — ${s.me?.name || 'Akun'} (Level ${s.level} · Kekuatan ${s.strength} · Ekonomi ${s.economySkill} · Pendidikan ${s.education})`,
      `Energi hari ini: ${fmtInt(s.workEnergyToday)} / ${fmtInt(s.threshold)} | Stok Minuman Energi: ${fmtInt(s.energyDrinks)}`,
      `Hasil 1× kerja penuh (300 energi): ${fmtInt(s.sims.oneShift.netUnits)} ${rawName} bersih`,
      `• Sisa ke ${fmtInt(s.threshold)}: ${fmtInt(s.sims.remainToCap.netUnits)} ${rawName}`,
      `• Penuh 0→${fmtInt(s.threshold)}: ${fmtInt(s.sims.fullFreshCap.netUnits)} ${rawName}`,
      `• Habis semua Minuman Energi: ${fmtInt(s.sims.allEd.netUnits)} ${rawName}`,
      `Untung & Harga Jual (${s.taxes.stateName}, Pajak Produksi ${fmtPct(s.taxes.prodTaxRate, 1)}, Pajak Ekspor ${fmtPct(s.taxes.effectiveExportTaxRate, 1)}):`,
      `• ${rawName}: Pasar ${fmtEmas(s.rawPriceGold)} | Saran Jual ${fmtEmas(s.econ.raw.rec.recommended)} | Untung ${fmtSignedEmas(s.econ.raw.profitPer1E * s.threshold, 0)} / ${fmtInt(s.threshold)} energi (Margin ${fmtDec(s.econ.raw.marginPct, 1)}%)`,
      `• ${mfgName} (olah sendiri): Pasar ${fmtEmas(s.mfgPriceGold)} | Saran Jual ${fmtEmas(s.econ.integrated.rec.recommended)} | Untung ${fmtSignedEmas(s.econ.integrated.profitPer1E * s.threshold, 0)} / ${fmtInt(s.threshold)} energi (Margin ${fmtDec(s.econ.integrated.marginPct, 1)}%)`,
      `Serangan (${fmtInt(s.combat.energy)} energi): T1 ${fmtInt(s.combat.weapons[0].mean)} | T3 ${fmtInt(s.combat.weapons[2].mean)} | T5 ${fmtInt(s.combat.weapons[4].mean)}`
    ].join('\n');
  }

  let lastNotifKey = '';
  function playReminderChime() {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ctx = new AC();
      const notes = [880, 1174.66, 1318.51];
      notes.forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = freq;
        const start = ctx.currentTime + i * 0.16;
        gain.gain.setValueAtTime(0.001, start);
        gain.gain.exponentialRampToValueAtTime(0.28, start + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, start + 0.24);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + 0.26);
      });
      setTimeout(() => { try { ctx.close(); } catch (_) {} }, 1000);
    } catch (_) {}
  }

  function sendTrainingNotification(title, body) {
    playReminderChime();
    try {
      if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        new Notification(title, { body, tag: 'parlamentum-training' });
      }
    } catch (_) {}
  }

  function checkTrainingReminderTick() {
    if (!state.trainNotifyEnabled) return;
    const training = getActiveTraining(state.me);
    if (!training) return;
    const remSec = Math.floor((training.endsAtMs - Date.now()) / 1000);
    const snap = buildSnapshot();
    const nextStep = snap.trainingPlan?.bestPlan?.firstStep;
    const nextHint = nextStep ? ` Lanjut klik: ${nextStep.label} Lv ${nextStep.targetLv} (${nextStep.costGold} Emas).` : '';
    if (remSec <= 2 && remSec >= -15) {
      const k0 = `done-${training.endsAtMs}`;
      if (lastNotifKey !== k0) {
        lastNotifKey = k0;
        sendTrainingNotification(
          `✅ Latihan ${training.label} Lv ${training.targetLv} SELESAI!`,
          `Klik latihan berikutnya sekarang agar tidak idle.${nextHint}`
        );
      }
    }
  }

  function exportTrainingScheduleIcs() {
    const s = buildSnapshot();
    const events = [];
    const seenMinKeys = new Set();
    const tp = s.trainingPlan;
    const steps = tp?.bestPlan?.steps || [];
    const tzOff = 420; // WIB (UTC+7)

    const pushSleepSafeEvent = (rawMs, titleAwake, titleAfterSleep, descAwake) => {
      if (!Number.isFinite(rawMs)) return;
      const cl = Core.clampToWakeTimeIfSleeping(rawMs, state.sleepTime, state.wakeTime, tzOff);
      const minKey = Math.round(cl.clampedMs / 60000);
      if (seenMinKeys.has(minKey)) return;
      seenMinKeys.add(minKey);
      const title = cl.wasSleeping ? titleAfterSleep : titleAwake;
      const description = cl.wasSleeping
        ? `Latihan selesai saat tidur (${fmtWibHm(cl.origMs)} WIB). Alarm otomatis digeser ke jam bangun ${state.wakeTime} WIB agar tidurmu tidak terganggu! ${descAwake}`
        : descAwake;
      events.push({
        startMs: cl.clampedMs,
        endMs: cl.clampedMs + 10 * 60000,
        title,
        description
      });
    };

    if (s.activeTraining) {
      const first = steps[0];
      pushSleepSafeEvent(
        s.activeTraining.endsAtMs,
        first
          ? `⏰ Parlamentum: Klik ${first.label} Lv ${first.targetLv} (${first.costGold} Emas)`
          : `⏰ Parlamentum: Latihan ${s.activeTraining.label} Lv ${s.activeTraining.targetLv} Selesai`,
        first
          ? `⏰ Parlamentum (Bangun ${state.wakeTime}): Klik ${first.label} Lv ${first.targetLv} (${first.costGold} Emas)`
          : `⏰ Parlamentum (Bangun ${state.wakeTime}): Cek Latihan Selesai`,
        `Latihan ${s.activeTraining.label} Lv ${s.activeTraining.targetLv} selesai. ${
          first ? `Klik lanjut: ${first.label} Lv ${first.targetLv} (durasi ${fmtHmDuration(first.durationSec)}, biaya ${first.costGold} Emas).` : ''
        }`
      );
    }
    for (let i = 0; i < steps.length; i++) {
      const st = steps[i];
      const next = steps[i + 1];
      if (!s.activeTraining && i === 0) {
        pushSleepSafeEvent(
          st.startMs,
          `⏰ Parlamentum: Mulai ${st.label} Lv ${st.targetLv} (${st.costGold} Emas)`,
          `⏰ Parlamentum (Bangun ${state.wakeTime}): Mulai ${st.label} Lv ${st.targetLv} (${st.costGold} Emas)`,
          `Mulai latihan ${st.label} Lv ${st.targetLv} (${fmtHmDuration(st.durationSec)}).`
        );
      }
      if (next) {
        pushSleepSafeEvent(
          st.endMs,
          `⏰ Parlamentum: Klik ${next.label} Lv ${next.targetLv} (${next.isOvernight ? 'Slot Tidur' : `${next.costGold} Emas`})`,
          `⏰ Parlamentum (Bangun ${state.wakeTime}): Klik ${next.label} Lv ${next.targetLv} (${next.costGold} Emas)`,
          `${st.label} Lv ${st.targetLv} selesai. Lanjut klik ${next.label} Lv ${next.targetLv} (${fmtHmDuration(next.durationSec)}, ${next.costGold} Emas).`
        );
      }
    }
    if (!events.length) {
      announce('Belum ada jadwal latihan untuk disimpan');
      return;
    }
    const ics = Core.buildTrainingIcsCalendar(events);
    const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'parlamentum-jadwal-latihan.ics';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      try { a.remove(); } catch (_) {}
      URL.revokeObjectURL(url);
    }, 1000);
    announce(`Jadwal (${events.length} pengingat sesuai jam bangun) disimpan ke .ics`);
  }

  function updateLiveTimerStrip() {
    if (!shadowRoot || !state.open) return;
    const strip = shadowRoot.getElementById('timer-strip');
    if (!strip) return;
    const timers = Core.calcGameTimers(Date.now(), state.me?.lastEnergyDrinkAt);
    const training = getActiveTraining(state.me);
    const trainSec = training ? Math.max(0, Math.floor((training.endsAtMs - Date.now()) / 1000)) : 0;
    const trainWib = training ? formatWibClock(training.endsAtMs) : '';

    strip.innerHTML = `
      <span class="timer-pill num" title="Reset batas 12.500 energi tiap jam 07.00 WIB (00:00 UTC)">🕛 Reset Harian: <strong>${fmtDur(timers.secToReset)}</strong></span>
      <span class="timer-pill num ${timers.goldenActive ? 'hot' : ''}" title="Jam Emas 00.00–01.00 WIB (×2 XP & ×2 isi energi)">✨ ${timers.goldenActive ? 'Jam Emas AKTIF' : 'Jam Emas'}: <strong>${fmtDur(timers.secToGolden)}</strong></span>
      <span class="timer-pill num ${timers.secToEdReady === 0 ? 'ok' : ''}" title="Jeda minum Minuman Energi berikutnya">🥤 Minum lagi: <strong>${fmtDur(timers.secToEdReady)}</strong></span>
      ${training ? `<span class="timer-pill num hot" title="Perkiraan jam selesai latihan dalam Waktu Indonesia Barat (WIB)">📚 ${esc(training.label)} Lv ${fmtInt(training.targetLv)}: <strong>${fmtDur(trainSec)}</strong> (${esc(trainWib)})</span>` : ''}
    `;
  }

  // ---- Mount & Render Shadow DOM ----
  function mountUI() {
    if (hostEl && hostEl.isConnected) return;
    if (!document.body) return;

    hostEl = document.createElement('div');
    hostEl.id = 'parlamentum-helper-host';
    shadowRoot = hostEl.attachShadow({ mode: 'open', delegatesFocus: true });

    const tpl = document.createElement('template');
    tpl.innerHTML = `
      <style>${STYLES}</style>
      <div class="visually-hidden" id="sr-live" aria-live="polite"></div>
      <div id="launcher-wrap">
        <button type="button" id="btn-recall-tr" aria-label="Tampilkan lagi fitur translate" title="Tampilkan lagi fitur translate di Chat, DM & Artikel (Alt+Shift+T)" hidden>🌐</button>
        <button type="button" id="launcher" aria-label="Buka Parlamentum Helper" title="Buka Parlamentum Helper">
          <span class="dot" id="launcher-dot"></span>
          <span>Helper</span>
        </button>
      </div>
      <section id="panel" role="region" aria-label="Parlamentum Helper" hidden>
        <header class="hdr">
          <div class="hdr-left">
            <button type="button" class="drag-handle" id="drag-handle" title="Geser panel (atau gunakan tombol panah saat fokus)" aria-label="Geser panel Parlamentum Helper">⠿</button>
            <div style="min-width:0;">
              <div class="brand-title" id="hdr-title">Parlamentum Helper</div>
              <div class="brand-sub num" id="hdr-sub">Menghubungkan data live…</div>
            </div>
          </div>
          <div class="hdr-actions">
            <button type="button" class="icon-btn primary" id="btn-sync" title="Ambil data terbaru dari Parlamentum">↻ Perbarui</button>
            <button type="button" class="icon-btn" id="btn-close" aria-label="Tutup panel">✕</button>
          </div>
        </header>
        <div class="timer-strip" id="timer-strip"></div>
        <div class="tabs" role="tablist" aria-label="Menu utama">
          <button type="button" class="tab-btn" role="tab" data-tab="prod" aria-selected="true">⚡ Produksi</button>
          <button type="button" class="tab-btn" role="tab" data-tab="profit" aria-selected="false">💰 Untung</button>
          <button type="button" class="tab-btn" role="tab" data-tab="combat" aria-selected="false">⚔️ Serangan</button>
          <button type="button" class="tab-btn" role="tab" data-tab="chat" aria-selected="false">🌐 Terjemah</button>
        </div>
        <div class="body" id="panel-body"></div>
        <footer class="foot">
          <span id="foot-status">Data otomatis · Aman</span>
          <a href="https://posnew.com/tools#parlamentum-helper" target="_blank" rel="noopener noreferrer">PosNew Tools v${VERSION}</a>
        </footer>
      </section>
    `;
    shadowRoot.append(tpl.content.cloneNode(true));
    document.body.append(hostEl);
    announceEl = shadowRoot.getElementById('sr-live');

    bindShellEvents();
    renderUI();
  }

  function bindShellEvents() {
    const launcherWrap = shadowRoot.getElementById('launcher-wrap');
    const launcher = shadowRoot.getElementById('launcher');
    const recallTrBtn = shadowRoot.getElementById('btn-recall-tr');
    const panel = shadowRoot.getElementById('panel');
    const btnClose = shadowRoot.getElementById('btn-close');
    const btnSync = shadowRoot.getElementById('btn-sync');
    const handle = shadowRoot.getElementById('drag-handle');

    // Make the compact floating launcher draggable too (drag > 5px moves it; short click opens panel)
    let lDragStartX = 0;
    let lDragStartY = 0;
    let lOffX = 0;
    let lOffY = 0;
    let lMoved = false;

    launcher.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      const rect = launcherWrap.getBoundingClientRect();
      lDragStartX = e.clientX;
      lDragStartY = e.clientY;
      lOffX = e.clientX - rect.left;
      lOffY = e.clientY - rect.top;
      lMoved = false;
      launcher.setPointerCapture(e.pointerId);
    });
    launcher.addEventListener('pointermove', (e) => {
      if (!launcher.hasPointerCapture(e.pointerId)) return;
      if (!lMoved && Math.hypot(e.clientX - lDragStartX, e.clientY - lDragStartY) < 5) return;
      lMoved = true;
      clampLauncherPosition(e.clientX - lOffX, e.clientY - lOffY);
    });
    launcher.addEventListener('lostpointercapture', () => {
      if (lMoved && launcherPos) savePrefs({ launcherPos });
    });

    recallTrBtn.addEventListener('click', () => setTranslateUiHidden(false));

    // Global shortcut Alt+Shift+T to hide/recall translate UI anywhere on Parlamentum
    if (!document.__phGlobalKeyBound) {
      document.__phGlobalKeyBound = true;
      document.addEventListener('keydown', (e) => {
        if (e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey && String(e.key || '').toLowerCase() === 't') {
          e.preventDefault();
          setTranslateUiHidden(!state.trUiHidden);
        }
      });
    }

    launcher.addEventListener('click', () => {
      if (lMoved) {
        lMoved = false;
        return;
      }
      state.open = true;
      savePrefs({ open: true });
      renderUI();
      applySavedPanelPos();
      if (!state.lastSyncAt || Date.now() - state.lastSyncAt > 20000) syncAllLive(false);
    });

    btnClose.addEventListener('click', () => {
      state.open = false;
      savePrefs({ open: false });
      renderUI();
    });

    btnSync.addEventListener('click', () => syncAllLive(true));

    shadowRoot.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.activeTab = btn.dataset.tab;
        savePrefs({ activeTab: state.activeTab });
        renderUI();
      });
    });

    let offX = 0;
    let offY = 0;
    let moved = false;

    handle.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      const rect = panel.getBoundingClientRect();
      offX = e.clientX - rect.left;
      offY = e.clientY - rect.top;
      moved = false;
      handle.setPointerCapture(e.pointerId);
    });

    handle.addEventListener('pointermove', (e) => {
      if (!handle.hasPointerCapture(e.pointerId)) return;
      moved = true;
      handle.classList.add('dragging');
      clampPanelPosition(e.clientX - offX, e.clientY - offY);
    });

    handle.addEventListener('lostpointercapture', () => {
      handle.classList.remove('dragging');
      if (moved && panelPos) {
        savePrefs({ panelPos });
        announce('Panel dipindahkan');
      }
    });

    handle.addEventListener('keydown', (e) => {
      const step = e.shiftKey ? 45 : 15;
      const rect = panel.getBoundingClientRect();
      let l = rect.left;
      let t = rect.top;
      if (e.key === 'ArrowLeft') l -= step;
      else if (e.key === 'ArrowRight') l += step;
      else if (e.key === 'ArrowUp') t -= step;
      else if (e.key === 'ArrowDown') t += step;
      else return;
      e.preventDefault();
      clampPanelPosition(l, t);
      savePrefs({ panelPos });
    });

    window.addEventListener('resize', () => {
      if (state.open && panelPos) clampPanelPosition(panelPos.left, panelPos.top);
      if (launcherPos) clampLauncherPosition(launcherPos.left, launcherPos.top);
    });

    const body = shadowRoot.getElementById('panel-body');
    body.addEventListener('change', (e) => {
      const el = e.target;
      if (!el) return;
      if (el.id === 'sel-raw') {
        state.selectedRawCompanyId = el.value;
        savePrefs({ selectedRawCompanyId: el.value });
        syncAllLive(false);
        renderUI();
      } else if (el.id === 'sel-mfg') {
        state.selectedMfgCompanyId = el.value;
        savePrefs({ selectedMfgCompanyId: el.value });
        syncAllLive(false);
        renderUI();
      } else if (el.id === 'chk-wto-buyer') {
        state.assumeWtoBuyer = Boolean(el.checked);
        savePrefs({ assumeWtoBuyer: state.assumeWtoBuyer });
        renderUI();
      } else if (el.id === 'sel-wf-comp') {
        state.selectedWorkforceCompanyId = el.value;
        savePrefs({ selectedWorkforceCompanyId: el.value });
        if (el.value && !state.workforceByCompanyId[el.value]) {
          apiGet(`/api/company/${encodeURIComponent(el.value)}/workforce`).catch(() => {});
        }
        renderUI();
      } else if (el.id === 'sel-wf-fx') {
        state.wageFxMode = el.value;
        savePrefs({ wageFxMode: el.value });
        renderUI();
      } else if (el.id === 'sel-q-imptax') {
        state.queueSimImportTax = el.value;
        savePrefs({ queueSimImportTax: el.value });
        renderUI();
      } else if (el.id === 'chk-q-exempt') {
        state.queueMyExempt = Boolean(el.checked);
        savePrefs({ queueMyExempt: state.queueMyExempt });
        renderUI();
      } else if (el.id === 'sel-next-train') {
        state.nextTrainTargetStat = el.value;
        savePrefs({ nextTrainTargetStat: el.value });
        renderUI();
      } else if (el.id === 'inp-sleep-time') {
        state.sleepTime = el.value || '22:00';
        savePrefs({ sleepTime: state.sleepTime });
        renderUI();
      } else if (el.id === 'inp-wake-time') {
        state.wakeTime = el.value || '05:10';
        savePrefs({ wakeTime: state.wakeTime });
        renderUI();
      } else if (el.id === 'sel-day-focus') {
        state.trainDayFocus = el.value;
        savePrefs({ trainDayFocus: el.value });
        renderUI();
      } else if (el.id === 'chk-night-edu') {
        state.allowNightEdu = Boolean(el.checked);
        savePrefs({ allowNightEdu: state.allowNightEdu });
        renderUI();
      } else if (el.id === 'chk-inc-upgrade') {
        state.includeFactoryUpgrade = Boolean(el.checked);
        savePrefs({ includeFactoryUpgrade: state.includeFactoryUpgrade });
        renderUI();
      } else if (el.id === 'chk-tr-auto') {
        state.trAutoEnabled = Boolean(el.checked);
        savePrefs({ trAutoEnabled: state.trAutoEnabled });
        if (state.trAutoEnabled) {
          document.querySelectorAll('p[data-testid="chat-msg"], div[data-testid="pm-bubble"]').forEach((m) => {
            delete m.dataset.phTrText;
          });
          scanChatDomNow();
        }
        renderUI();
      } else if (el.id === 'sel-tr-skip') {
        state.trSkipMode = el.value;
        savePrefs({ trSkipMode: el.value });
        document.querySelectorAll('p[data-testid="chat-msg"], div[data-testid="pm-bubble"]').forEach((m) => {
          delete m.dataset.phTrText;
        });
        scanChatDomNow();
        renderUI();
      } else if (el.id === 'sel-tr-target') {
        state.trBoxTarget = el.value;
        setReplyLanguageEverywhere(el.value, false);
      } else if (el.id === 'sel-combat-region') {
        state.combatRegionSlug = el.value;
        savePrefs({ combatRegionSlug: el.value });
        if (el.value && !state.regionDetails[el.value]) {
          apiGet(`/api/regions/${encodeURIComponent(el.value)}`)
            .then((reg) => {
              if (reg?.state?.id && !state.stateDetails[reg.state.id]) {
                return apiGet(`/api/states/${encodeURIComponent(reg.state.id)}`);
              }
            })
            .catch(() => {});
        }
        renderUI();
      } else if (el.id === 'sel-combat-energy') {
        state.combatEnergyMode = el.value;
        savePrefs({ combatEnergyMode: el.value });
        renderUI();
      } else if (el.id === 'sel-refresh') {
        state.autoRefreshSec = Core.toNum(el.value, 60);
        savePrefs({ autoRefreshSec: state.autoRefreshSec });
        setupAutoRefresh();
        renderUI();
      } else if (el.dataset && el.dataset.ov) {
        state.overrides[el.dataset.ov] = el.value;
        renderUI();
      }
    });

    body.addEventListener('input', (e) => {
      const el = e.target;
      if (!el) return;
      if (el.id === 'inp-ed-val') {
        state.customEnergyValue = Math.max(0, Core.toNum(el.value, 0));
        savePrefs({ customEnergyValue: state.customEnergyValue });
        renderUI();
      } else if (el.id === 'inp-ed-stock') {
        state.overrides.energyDrinks = el.value.trim();
        renderUI();
      } else if (el.id === 'inp-ed-cost') {
        state.edCostGold = Math.max(0, Core.toNum(el.value, 0.1));
        savePrefs({ edCostGold: state.edCostGold });
        renderUI();
      } else if (el.id === 'inp-margin') {
        state.targetPct = Math.max(0, Math.min(90, Core.toNum(el.value, 35)));
        savePrefs({ targetPct: state.targetPct });
        renderUI();
      } else if (el.id === 'inp-min-ot-margin') {
        state.minOvertimeMarginPct = Math.max(0, Math.min(80, Core.toNum(el.value, 20)));
        savePrefs({ minOvertimeMarginPct: state.minOvertimeMarginPct });
        renderUI();
      } else if (el.id === 'inp-combat-e') {
        state.combatCustomEnergy = Math.max(10, Core.toNum(el.value, 300));
        savePrefs({ combatCustomEnergy: state.combatCustomEnergy });
        renderUI();
      } else if (el.id === 'inp-whatif-str') {
        state.combatWhatIfStr = Core.toNum(el.value, 0);
        renderUI();
      } else if (el.id === 'inp-whatif-lv') {
        state.combatWhatIfLv = Core.toNum(el.value, 0);
        renderUI();
      } else if (el.id === 'inp-kd-pct') {
        state.overrides.combatForwardPct = el.value.trim();
        renderUI();
      } else if (el.id === 'inp-up-raw-g') {
        state.upgradeRawGold = el.value.trim() === '' ? null : Math.max(0, Core.toNum(el.value, 0));
        savePrefs({ upgradeRawGold: state.upgradeRawGold });
        renderUI();
      } else if (el.id === 'inp-up-raw-b') {
        state.upgradeRawBurn = el.value.trim() === '' ? null : Math.max(0, Core.toNum(el.value, 0));
        savePrefs({ upgradeRawBurn: state.upgradeRawBurn });
        renderUI();
      } else if (el.id === 'inp-target-eco') {
        state.targetEco = Math.max(1, Math.min(999, Math.floor(Core.toNum(el.value, 190))));
        savePrefs({ targetEco: state.targetEco });
        renderUI();
      } else if (el.id === 'inp-target-edu') {
        state.targetEdu = Math.max(1, Math.min(999, Math.floor(Core.toNum(el.value, 190))));
        savePrefs({ targetEdu: state.targetEdu });
        renderUI();
      } else if (el.id === 'txt-tr-source') {
        state.trBoxSource = el.value;
      } else if (el.dataset && el.dataset.ov && el.tagName === 'INPUT') {
        state.overrides[el.dataset.ov] = el.value.trim();
        renderUI();
      }
    });

    body.addEventListener('click', (e) => {
      const btn = e.target.closest('button');
      if (!btn) return;
      if (btn.dataset.presetEnergy) {
        state.customEnergyValue = Core.toNum(btn.dataset.presetEnergy, 12500);
        savePrefs({ customEnergyValue: state.customEnergyValue });
        renderUI();
      } else if (btn.dataset.queueItem) {
        state.queueItemMode = btn.dataset.queueItem;
        savePrefs({ queueItemMode: btn.dataset.queueItem });
        renderUI();
      } else if (btn.dataset.jumpTab) {
        state.activeTab = btn.dataset.jumpTab;
        savePrefs({ activeTab: state.activeTab });
        renderUI();
      } else if (btn.id === 'btn-export-ics') {
        exportTrainingScheduleIcs();
      } else if (btn.id === 'btn-test-chime') {
        playReminderChime();
      } else if (btn.id === 'btn-toggle-train-notif') {
        state.trainNotifyEnabled = !state.trainNotifyEnabled;
        savePrefs({ trainNotifyEnabled: state.trainNotifyEnabled });
        if (state.trainNotifyEnabled) {
          playReminderChime();
          if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
            Notification.requestPermission().catch(() => {});
          }
        }
        renderUI();
      } else if (btn.id === 'btn-toggle-tr-ui') {
        setTranslateUiHidden(!state.trUiHidden);
      } else if (btn.id === 'btn-rescan-chat') {
        document.querySelectorAll('p[data-testid="chat-msg"], div[data-testid="pm-bubble"]').forEach((m) => {
          delete m.dataset.phTrText;
        });
        scanChatDomNow();
      } else if (btn.id === 'btn-tr-single') {
        const src = state.trBoxSource.trim();
        if (!src) return;
        state.trBoxBusy = true;
        renderUI();
        translateText(src, 'id', state.trBoxTarget, true)
          .then((res) => { state.trBoxResult = res.translated || ''; })
          .catch(() => { state.trBoxResult = '(Gagal menerjemahkan, coba lagi)'; })
          .finally(() => {
            state.trBoxBusy = false;
            renderUI();
          });
      } else if (btn.id === 'btn-tr-multi') {
        const src = state.trBoxSource.trim();
        if (!src) return;
        state.trBoxBusy = true;
        renderUI();
        Promise.allSettled([
          translateText(src, 'id', 'tr', true),
          translateText(src, 'id', 'es', true),
          translateText(src, 'id', 'en', true)
        ])
          .then(([rTr, rEs, rEn]) => {
            state.trBoxMulti = {
              tr: rTr.status === 'fulfilled' ? rTr.value.translated : '(Gagal)',
              es: rEs.status === 'fulfilled' ? rEs.value.translated : '(Gagal)',
              en: rEn.status === 'fulfilled' ? rEn.value.translated : '(Gagal)'
            };
          })
          .finally(() => {
            state.trBoxBusy = false;
            renderUI();
          });
      } else if (btn.id === 'btn-copy-tr-single') {
        if (state.trBoxResult) {
          navigator.clipboard?.writeText(state.trBoxResult).then(() => {
            btn.textContent = '✓ Tersalin';
            setTimeout(() => { btn.textContent = 'Salin'; }, 1400);
          }, () => {});
        }
      } else if (btn.id === 'btn-insert-tr-single') {
        if (state.trBoxResult) {
          const ok = insertTextIntoActiveChatInput(state.trBoxResult);
          btn.textContent = ok ? '✓ Masuk Chat' : 'Buka Chat dulu';
          setTimeout(() => { btn.textContent = 'Masukkan ke Chat'; }, 1600);
        }
      } else if (btn.dataset.copyTr && state.trBoxMulti) {
        const txt = state.trBoxMulti[btn.dataset.copyTr];
        if (txt) {
          navigator.clipboard?.writeText(txt).then(() => {
            btn.textContent = '✓';
            setTimeout(() => { btn.textContent = 'Salin'; }, 1200);
          }, () => {});
        }
      } else if (btn.dataset.insertTr && state.trBoxMulti) {
        const txt = state.trBoxMulti[btn.dataset.insertTr];
        if (txt) {
          const ok = insertTextIntoActiveChatInput(txt);
          btn.textContent = ok ? '✓ Masuk Chat' : 'Buka Chat dulu';
          setTimeout(() => { btn.textContent = 'Masukkan ke Chat'; }, 1600);
        }
      } else if (btn.id === 'btn-reset-ov') {
        for (const k of Object.keys(state.overrides)) {
          state.overrides[k] = k === 'isPremium' || k === 'combatNationalism' ? 'auto' : '';
        }
        state.combatWhatIfStr = 0;
        state.combatWhatIfLv = 0;
        renderUI();
      } else if (btn.id === 'btn-dock-left') {
        clampPanelPosition(16, 72);
        savePrefs({ panelPos });
      } else if (btn.id === 'btn-dock-right') {
        panelPos = null;
        launcherPos = null;
        savePrefs({ panelPos: null, launcherPos: null });
        panel.style.left = 'auto';
        panel.style.top = 'auto';
        panel.style.right = '16px';
        panel.style.bottom = '76px';
        const lWrap = shadowRoot.getElementById('launcher-wrap');
        if (lWrap) {
          lWrap.style.left = 'auto';
          lWrap.style.top = 'auto';
          lWrap.style.right = '164px';
          lWrap.style.bottom = '14px';
        }
      } else if (btn.id === 'btn-copy-summary') {
        const snap = buildSnapshot();
        navigator.clipboard?.writeText(buildCopySummary(snap)).then(
          () => {
            btn.textContent = '✓ Tersalin';
            setTimeout(() => { btn.textContent = 'Salin Laporan'; }, 1600);
          },
          () => {}
        );
      }
    });
  }

  function renderUI() {
    if (!shadowRoot) return;
    const s = buildSnapshot();
    const launcher = shadowRoot.getElementById('launcher');
    const recallTrBtn = shadowRoot.getElementById('btn-recall-tr');
    const launcherDot = shadowRoot.getElementById('launcher-dot');
    const panel = shadowRoot.getElementById('panel');
    const hdrTitle = shadowRoot.getElementById('hdr-title');
    const hdrSub = shadowRoot.getElementById('hdr-sub');
    const btnSync = shadowRoot.getElementById('btn-sync');
    const body = shadowRoot.getElementById('panel-body');
    const footStatus = shadowRoot.getElementById('foot-status');

    launcher.hidden = state.open;
    recallTrBtn.hidden = !state.trUiHidden || state.open;
    panel.hidden = !state.open;

    launcherDot.classList.toggle('warn', !s.hasData || s.workEnergyToday > s.threshold);
    if (s.hasData) {
      const bestMgn = s.econ.bestPrimary === 'INTEGRATED' ? s.econ.integrated.marginPct : s.econ.raw.marginPct;
      launcher.title = `Parlamentum Helper (tahan & geser untuk pindah posisi) · Sisa ${fmtInt(s.remainToThreshold)} energi · Margin ${fmtDec(bestMgn, 0)}%`;
    } else {
      launcher.title = 'Parlamentum Helper (tahan & geser untuk pindah posisi)';
    }

    if (!state.open) return;

    // Remember which <details class="fold"> elements are open so typing inside them doesn't collapse them
    const openFolds = [];
    body.querySelectorAll('details.fold').forEach((d, idx) => {
      if (d.open) openFolds.push(idx);
    });

    const prevScroll = body.scrollTop;
    const activeEl = shadowRoot.activeElement;
    const activeId = activeEl?.id || '';
    const activeOv = activeEl?.dataset?.ov || '';
    const selStart = typeof activeEl?.selectionStart === 'number' ? activeEl.selectionStart : null;

    hdrTitle.textContent = s.hasData ? `Parlamentum Helper · ${s.me.name || 'Akun'}` : 'Parlamentum Helper';
    hdrSub.textContent = s.hasData
      ? `Level ${s.level} · Kekuatan ${s.strength} · Ekonomi ${s.economySkill} · ${fmtEmas(s.liveGold, 0)}`
      : 'Menghubungkan data live…';
    btnSync.disabled = state.syncing;
    btnSync.textContent = state.syncing ? 'Memuat…' : '↻ Perbarui';

    shadowRoot.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.setAttribute('aria-selected', btn.dataset.tab === state.activeTab ? 'true' : 'false');
    });

    const errBanner = state.lastError ? `<div class="callout bad">${esc(state.lastError)}</div>` : '';
    const ovBanner = s.hasOverride
      ? `<div class="callout"><strong>Mode Simulasi Aktif:</strong> sebagian angka diubah manual (buka tab Terjemah → Pengaturan untuk reset ke asli).</div>`
      : '';

    let contentHtml = '';
    if (state.activeTab === 'prod') contentHtml = renderProdTab(s);
    else if (state.activeTab === 'profit') contentHtml = renderProfitTab(s);
    else if (state.activeTab === 'combat') contentHtml = renderCombatTab(s);
    else contentHtml = renderChatTab(s);

    body.innerHTML = errBanner + ovBanner + contentHtml;

    body.querySelectorAll('details.fold').forEach((d, idx) => {
      if (openFolds.includes(idx)) d.open = true;
    });
    body.scrollTop = prevScroll;
    updateLiveTimerStrip();

    if (state.lastSyncAt) {
      const t = new Date(state.lastSyncAt);
      footStatus.textContent = `Diperbarui ${t.toTimeString().slice(0, 8)} · Aman (hanya baca)`;
    } else {
      footStatus.textContent = 'Klik ↻ Perbarui untuk memuat data';
    }

    if (activeId || activeOv) {
      const target = activeId
        ? shadowRoot.getElementById(activeId)
        : shadowRoot.querySelector(`[data-ov="${CSS.escape(activeOv)}"]`);
      if (target && typeof target.focus === 'function') {
        target.focus({ preventScroll: true });
        if (selStart !== null && typeof target.setSelectionRange === 'function') {
          try {
            target.setSelectionRange(selStart, selStart);
          } catch (_) {}
        }
      }
    }
  }

  let refreshTimer = null;
  function setupAutoRefresh() {
    if (refreshTimer) {
      clearInterval(refreshTimer);
      refreshTimer = null;
    }
    if (state.autoRefreshSec > 0) {
      refreshTimer = setInterval(() => {
        if (document.visibilityState === 'visible' && state.open) syncAllLive(false);
      }, state.autoRefreshSec * 1000);
    }
  }

  function boot() {
    mountUI();
    applySavedPanelPos();
    applySavedLauncherPos();
    setupAutoRefresh();
    startChatObserver();
    setTimeout(() => {
      scrapeEnergyDrinksFromDom();
      syncAllLive(false);
    }, 1800);
    setInterval(() => {
      if (!hostEl || !hostEl.isConnected) mountUI();
    }, 2000);
    setInterval(() => {
      if (document.visibilityState === 'visible' && state.open) updateLiveTimerStrip();
      checkTrainingReminderTick();
    }, 1000);
    setInterval(() => {
      if (document.visibilityState === 'visible') annotateTrainingClockOnPage();
    }, 15000);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
})();
