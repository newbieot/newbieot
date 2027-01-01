// ==UserScript==
// @name         Parlamentum Helper — Kalkulator Produksi, Untung, Serangan, Jadwal Latihan & Terjemah
// @namespace    https://greasyfork.org/users/parlamentum-helper
// @version      2.9.0
// @description  Kalkulator kerja gaji atau bagi hasil, produksi dan laba, upah pekerja 7 hari, konvoi, pasar, latihan, serangan dan terjemahan Parlamentum.
// @author       Loki_NEL
// @license      MIT
// @match        https://parlamentum.org/*
// @run-at       document-start
// @grant        GM_xmlhttpRequest
// @grant        GM.xmlHttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM.getValue
// @grant        GM.setValue
// @grant        unsafeWindow
// @connect      translate.googleapis.com
// @connect      api.mymemory.translated.net
// @connect      api.imgbb.com
// @noframes
// @downloadURL https://update.greasyfork.org/scripts/613595/Parlamentum%20Helper%20%E2%80%94%20Kalkulator%20Produksi%2C%20Untung%2C%20Serangan%2C%20Jadwal%20Latihan%20%20Terjemah.user.js
// @updateURL https://update.greasyfork.org/scripts/613595/Parlamentum%20Helper%20%E2%80%94%20Kalkulator%20Produksi%2C%20Untung%2C%20Serangan%2C%20Jadwal%20Latihan%20%20Terjemah.meta.js
// ==/UserScript==
/* eslint-disable no-var */
// Edisi umum NEL. Semua permintaan ke API game bersifat baca-saja.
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
    COAL_RAW: 'Batu Bara',
    WOOD_RAW: 'Kayu',
    COTTON_RAW: 'Kapas Mentah',
    COPPER_RAW: 'Tembaga Mentah',
    ALUMINUM_RAW: 'Aluminium Mentah',
    URANIUM_RAW: 'Uranium Mentah',
    DIAMOND_RAW: 'Berlian Mentah',
    WEAPON: 'Senjata',
    FOOD: 'Makanan',
    TICKET: 'Tiket',
    SHIP: 'Kapal',
    DRONE: 'Drone',
    BUILDING_MATERIALS: 'Bahan Bangunan',
    FUEL: 'Bahan Bakar',
    ELECTRONICS: 'Elektronik',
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

  // Keep recipe and market keys aligned with the names returned by the game API.
  function normalizeItemType(value) {
    const item = String(value || '').trim().toUpperCase();
    if (item === 'GRAIN_RAW') return 'WHEAT_RAW';
    if (item === 'TIMBER_RAW') return 'WOOD_RAW';
    return item;
  }

  function marketSlotKey(order) {
    const [slotItem, slotTier] = String(order.slotKey || '').split(':');
    const item = normalizeItemType(slotItem || order.itemType || order.item);
    const tier = String(slotTier || order.tier || 'T1').toUpperCase();
    return item ? `${item}:${tier}` : '';
  }

  function itemDisplayName(itemType, tier) {
    itemType = normalizeItemType(itemType);
    const base = ITEM_LABELS[itemType] || String(itemType || 'Barang').replace(/_/g, ' ');
    if (!tier || String(itemType || '').endsWith('_RAW')) return base;
    return `${base} ${tier}`;
  }

  function getRawInputForProduct(product, tier) {
    const t = TIERS.includes(tier) ? tier : 'T1';
    if (product === 'WEAPON') return { rawItem: 'IRON_RAW', unitsPerOutput: TIER_RAW_NEEDED_STD[t], standardRawChain: true };
    if (product === 'FOOD') return { rawItem: 'WHEAT_RAW', unitsPerOutput: TIER_RAW_NEEDED_STD[t], standardRawChain: true };
    if (product === 'TICKET') return { rawItem: 'OIL_RAW', unitsPerOutput: TIER_RAW_NEEDED_TICKET[t], standardRawChain: true };
    return { rawItem: 'IRON_RAW', unitsPerOutput: TIER_RAW_NEEDED_STD[t], standardRawChain: false };
  }

  // Recipes from the in-game Book, companies-production. Missing quotes stay unknown.
  function factoryInputCost(item, tier, book, country, sellerId) {
    const standard = getRawInputForProduct(item, tier);
    const materials = {
      BUILDING_MATERIALS: [['IRON_RAW', 5], ['WOOD_RAW', 5]],
      FUEL: [['COAL_RAW', 5], ['OIL_RAW', 5]],
      ELECTRONICS: [['COPPER_RAW', 5], ['COTTON_RAW', 5]]
    };
    let recipe = standard.standardRawChain ? [[standard.rawItem, standard.unitsPerOutput]] : materials[item];
    if (item === 'SHIP' || item === 'DRONE') {
      const [major, minor] = [[2,1],[4,2],[6,4],[12,6],[20,10]][TIERS.indexOf(tier)] || [];
      recipe = [['BUILDING_MATERIALS', item === 'SHIP' ? major : minor],
        ['FUEL', minor], ['ELECTRONICS', item === 'DRONE' ? major : minor]];
    }
    if (!Array.isArray(recipe)) return NaN;
    return recipe.reduce((sum, [key, qty]) => {
      const input = book[`${key}:T1`] || book[key];
      return sum + qty * calcMarketQueueStrategy(input || {}, country, [], sellerId).buyPrice;
    }, 0);
  }

  function normalizeResourceKey(s) {
    const key = String(s || '').trim().toUpperCase().replace(/_RAW$/, '');
    return key ? normalizeItemType(key + '_RAW').slice(0, -4) : '';
  }

  function isCompanyRaw(company) {
    if (!company) return false;
    const t = String(company.type || company.kind || '').toUpperCase();
    if (t === 'RAW' || t === 'RESOURCE' || t === 'EXTRACTION') return true;
    return String(company.produces || '').toUpperCase().endsWith('_RAW');
  }

  function calcCompanyStorageCap(isRaw, level, tier = 'T1', product) {
    const lv = Math.max(1, toNum(level, 1));
    if (isRaw) return { outputCap: 2000 * lv, rawCap: 0 };
    const multiInput = ['BUILDING_MATERIALS', 'FUEL', 'ELECTRONICS', 'SHIP', 'DRONE'].includes(product);
    const rawPerLevel = multiInput ? 6000 : 18000 + 4500 * Math.max(0, TIERS.indexOf(tier));
    return { outputCap: 3000 * lv, rawCap: rawPerLevel * lv };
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

  function getImgBbDirectUrl(value) {
    const match = String(value || '').match(/https:\/\/i\.ibb\.co\/[^\s<>"'\[\]()]+/i);
    if (!match) return '';
    try {
      const url = new URL(match[0].replace(/&amp;/g, '&'));
      if (url.protocol !== 'https:' || url.hostname !== 'i.ibb.co' || url.pathname === '/') return '';
      url.hash = '';
      return url.href.replace(/[()]/g, c => c === '(' ? '%28' : '%29');
    } catch (_) {
      return '';
    }
  }

  function insertPressImageMarkdown(body, cursor, url, alt) {
    const direct = getImgBbDirectUrl(url);
    if (!direct) return null;
    const index = Math.max(0, Math.min(body.length, cursor));
    const before = body.slice(0, index);
    const after = body.slice(index);
    const gap = '\n\n';
    const left = before ? gap.slice(Math.min(2, before.match(/\n*$/)[0].length)) : '';
    const right = after ? gap.slice(Math.min(2, after.match(/^\n*/)[0].length)) : gap;
    const label = String(alt || 'Ilustrasi artikel').replace(/[\r\n]+/g, ' ').replace(/[[\]\\]/g, '\\$&');
    const insert = left + '![' + label + '](' + direct + ')' + right;
    return { body: before + insert + after, caret: before.length + insert.length };
  }

  /**
   * Builds RFC 5545 .ics calendar content for training completion & scheduled clicks
   * with on-time VALARM reminders.
   */
  function buildTrainingIcsCalendar(events, { name = 'Training Schedule', uidPrefix = 'ph-train' } = {}) {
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
      'PRODID:-//Parlamentum Helper//' + name + '//ID',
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
        `UID:${uidPrefix}-${Math.round(ev.startMs)}-${i}@parlamentum-helper`,
        `DTSTAMP:${stamp}`,
        `DTSTART:${fmtUtc(ev.startMs)}`,
        `DTEND:${fmtUtc(endMs)}`,
        `SUMMARY:${escIcs(ev.title)}`,
        `DESCRIPTION:${escIcs(ev.description || '')}`,
        ...(ev.url ? ['URL:' + ev.url] : []),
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
    const encoder = new TextEncoder();
    return lines.map(line => {
      let folded = '', used = 0;
      for (const char of line) {
        const size = encoder.encode(char).length;
        if (used + size > 75) { folded += '\r\n '; used = 1; }
        folded += char;
        used += size;
      }
      return folded;
    }).join('\r\n') + '\r\n';
  }

  function calcEconomics(opts) {
    const edCostGold = Math.max(0, toNum(opts.edCostGold, 0.1));
    const rawRate = opts.rawRate;
    const mfgRate = opts.mfgRate;
    const rawPerMfg = Math.max(1, toNum(opts.rawPerMfg, 10));
    const effFactor = Math.max(0.01, toNum(opts.efficiencyFactor, 1));
    const exportTaxRate = Math.max(0, Math.min(0.99, toNum(opts.exportTaxRate, 0)));
    const importTaxRate = toNum(opts.importTaxRate, NaN);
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
    const marketRawBuyCost = rawPerMfg * (Object.hasOwn(opts, 'landedRawPrice')
      ? opts.landedRawPrice : rawMarketPrice * (1 + importTaxRate));
    const mfgCraftEdCost = energyForMfgPart * edCostGold;
    const mfgMarketHpp = marketRawBuyCost + mfgCraftEdCost;
    const mfgMarketProfitPerUnit = mfgNetSellPrice - mfgMarketHpp;
    const mfgMarketProfitPer1E = energyForMfgPart > 0 ? mfgMarketProfitPerUnit / energyForMfgPart : 0;
    const mfgMarketMarginPct = calcMarginPct(mfgMarketProfitPerUnit, mfgNetSellPrice);
    const mfgMarketRoiPct = calcRoiPct(mfgMarketProfitPerUnit, mfgMarketHpp);

    function buildPriceRec(hpp) {
      const taxDiv = Math.max(0.01, 1 - exportTaxRate);
      const breakEven = ceilCent(hpp / taxDiv);

      let targetPrice = breakEven;
      if (targetMode === 'margin') {
        const clampedMargin = Math.min(0.95, targetPct / 100);
        targetPrice = ceilCent(hpp / ((1 - clampedMargin) * taxDiv));
      } else {
        targetPrice = ceilCent((hpp * (1 + targetPct / 100)) / taxDiv);
      }

      return { hpp, breakEven, targetPrice };
    }

    const rawRec = buildPriceRec(rawHppPerUnit);
    const mfgRec = buildPriceRec(mfgIntegratedHpp);
    // Use one basis for both routes. A shorter queue does not change unit economics.
    const canSellRaw = rawNetPer1E > 0 && rawMarketPrice > 0 && opts.taxesKnown !== false;
    const canSellMfg = hasBothChains && canSellRaw && mfgNetPer1E > 0;
    const bestPrimary = !canSellRaw || (opts.chainCompatible && !canSellMfg) ? 'UNKNOWN'
      : Math.max(rawProfitPer1E, canSellMfg ? mfgIntegratedProfitPer1E : -Infinity) <= 1e-9 ? 'HOLD'
      : canSellMfg && mfgIntegratedProfitPer1E > rawProfitPer1E + 0.000005 ? 'INTEGRATED' : 'RAW_DIRECT';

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
    const secToReset = Math.max(0, Math.ceil((nextResetMs - now) / 1000));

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

    const maxDrinkCyclesBeforeReset = Math.max(0, Math.ceil((secToReset - secToEdReady) / 600));
    return { now, nextResetMs, secToReset, goldenActive, secToGolden, secToEdReady, maxDrinkCyclesBeforeReset };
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

    const xpMultiplier = opts.goldenActive ? 2 : 1;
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
      const xp = blocks10 * COMBAT_XP_WEAPON[tier] * xpMultiplier;
      const unitPrice = toNum(weaponPrices[tier], 0);
      const weaponCostGold = unitPrice * weaponsBurned;
      return {
        tier,
        mTier,
        count: weaponsBurned,
        energyUsed: energy,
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
      const xp = blocks40 * 4 * COMBAT_XP_HEAVY[tier] * xpMultiplier;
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
      const slotKey = marketSlotKey(o);
      if (!slotKey) continue;
      const [itemType, tier] = slotKey.split(':');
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
      const rawImportBps = o.effectiveImportTaxBps ?? o.buyerImportTaxBps ?? o.importTaxBps;
      const apiLandedGold =
        o.landedPricePerUnit !== undefined
          ? centiToGold(o.landedPricePerUnit, 0)
          : o.landedPrice !== undefined
          ? centiToGold(o.landedPrice, 0)
          : 0;
      const rawReason = String(o.importTaxReason ?? o.taxExemptReason ?? o.waiveReason ?? o.exemption ?? '').toUpperCase();
      const sellerStateId = o.sellerStateId || o.sellerState?.id || null;
      const isTaxFreeForViewer = Boolean(o.sameWto || o.sameCooperationOrg ||
        o.tradeTreaty || o.tradeAgreement || o.hasTradeTreaty || o.taxFree || o.importTaxWaived ||
        /WTO|COOP|TREATY|DAGANG|AGREEMENT/.test(rawReason));
      const queuedAtMs = Date.parse(o.queuedAt || o.createdAt || '') || 0;

      byKey[slotKey].orders.push({
        id: o.id,
        priceGold,
        remaining: rem,
        sellerId: o.sellerId || o.seller?.id || '',
        sellerStateId,
        queuedAtMs,
        importRate: bpsToRate(rawImportBps, NaN),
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
      const slotKey = marketSlotKey(p);
      if (!slotKey) continue;
      const [itemType, tier] = slotKey.split(':');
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
      const key = normalizeItemType(p.itemType);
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
      const slotKey = marketSlotKey(o);
      if (!slotKey) continue;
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

  function workerStorageRoom(me, item, tier) {
    const caps = me?.meta?.capacities;
    const slot = Object.keys(caps || {}).find(key => normalizeItemType(key) === item);
    const rawCap = caps?.[slot];
    const capacity = toNum(typeof rawCap === 'object' ? rawCap?.[tier] : rawCap, NaN);
    if (!Number.isSafeInteger(capacity) || capacity < 0 || !Array.isArray(me.inventory)) return null;
    const holding = me.inventory.find(row => normalizeItemType(row?.itemType) === item && row?.tier === tier);
    const stock = holding ? toNum(holding.quantity, NaN) : 0;
    return Number.isSafeInteger(stock) && stock >= 0 ? Math.max(0, capacity - stock) : null;
  }

  // The pips in the wage contract are hundredths of the local currency per
  // 10 effective energy. The game rounds effective energy to hundredths first.
  function calcEmploymentShift({
    mode, energy, worked, threshold, scale, unitsPer10, rawCapacity, storageRoom,
    shareBps, productionTaxBps, wageCenti, wageSkillMultX100, economySkill,
    incomeTaxBps, employerBalance, fxLocalPerGold, salePriceGold, exportTaxBps,
    materialCostGold = 0, energyCostGold
  }) {
    const limit = Math.max(0, Math.floor(toNum(energy)));
    const share = toNum(shareBps, NaN);
    const prodTax = toNum(productionTaxBps, NaN);
    const wage = toNum(wageCenti, NaN);
    const multiplier = toNum(wageSkillMultX100, NaN);
    const economy = toNum(economySkill, NaN);
    const incomeTax = toNum(incomeTaxBps, NaN);
    const cash = mode === 'WAGE';
    const inKind = mode === 'SHARE';
    const wageKnown = cash && [wage, multiplier, economy].every(n => Number.isSafeInteger(n) && n >= 0);
    const bonusCenti = wageKnown ? Math.floor(economy * multiplier / 100) : null;
    const rateCenti = wageKnown ? wage + bonusCenti : null;
    const totals = { mode, limit, rateCenti, bonusCenti };
    const validTax = bps => Number.isInteger(bps) && bps >= 0 && bps <= 5000;
    const afterProductionTax = units => units - Math.floor(units * prodTax / 10000);
    const workerUnits = units => Math.min(Math.floor(units * share / 10000), afterProductionTax(units));
    if (!limit) return { ...totals, blocked: 'ENERGY' };
    if (rawCapacity === 0) return { ...totals, blocked: 'MATERIAL' };
    if (inKind && storageRoom === 0) return { ...totals, blocked: 'STORAGE' };
    if (!(unitsPer10 > 0) || !Number.isFinite(worked) ||
        (!cash && !validTax(prodTax)) || (inKind && !(share >= 1000 && share <= 10000))) {
      return { ...totals, blocked: 'DATA' };
    }

    const effective = effectiveEnergyDelta(worked, limit, threshold, scale);
    const possibleUnits = Math.floor(effective * unitsPer10 / 10);
    let grossUnits = rawCapacity == null ? possibleUnits : Math.min(possibleUnits, rawCapacity);
    if (inKind && storageRoom != null && workerUnits(grossUnits) > storageRoom) {
      let low = 0;
      let high = grossUnits;
      while (low < high) {
        const mid = Math.ceil((low + high) / 2);
        if (workerUnits(mid) <= storageRoom) low = mid;
        else high = mid - 1;
      }
      grossUnits = low;
    }
    if (grossUnits <= 0) return { ...totals, blocked: inKind && possibleUnits > 0 ? 'STORAGE' : 'ENERGY' };

    // Invert the same overtime curve to find the actual energy charged for
    // those whole units. A factory short on inputs can consume less than a bar.
    const needed = grossUnits * 10 / unitsPer10;
    const beforeOvertime = Math.max(0, threshold - worked);
    const actualEnergy = Math.min(limit, Math.ceil(needed <= beforeOvertime ? needed :
      beforeOvertime + (scale + Math.max(0, worked - threshold)) * Math.expm1((needed - beforeOvertime) / scale)));
    const effectiveCenti = Math.round(effectiveEnergyDelta(worked, actualEnergy, threshold, scale) * 100);
    const grossCenti = rateCenti != null ? Math.floor(rateCenti * effectiveCenti / 1000) : null;
    const taxCenti = grossCenti === 0 ? 0 : grossCenti != null && validTax(incomeTax)
      ? incomeTax ? Math.max(1, Math.floor(grossCenti * incomeTax / 10000)) : 0 : null;
    const netCenti = taxCenti == null ? null : Math.max(0, grossCenti - taxCenti);
    const netUnits = cash ? 0 : inKind ? workerUnits(grossUnits) : afterProductionTax(grossUnits);
    const exportBps = toNum(exportTaxBps, NaN);
    const saleCenti = salePriceGold > 0 && validTax(exportBps) ? Math.round(salePriceGold * 100) * netUnits : null;
    const goodsGold = saleCenti == null ? null : (saleCenti - (saleCenti > 0 && exportBps > 0
      ? Math.max(1, Math.floor(saleCenti * exportBps / 10000)) : 0)) / 100;
    const valueGold = cash
      ? netCenti === 0 ? 0 : netCenti != null && fxLocalPerGold > 0 ? netCenti / 100 / fxLocalPerGold : null
      : goodsGold;
    const balance = toNum(employerBalance, NaN);
    const blocked = cash && grossCenti != null && balance >= 0 && balance < grossCenti ? 'BALANCE' : null;
    const profitGold = !blocked && valueGold != null && Number.isFinite(energyCostGold) && Number.isFinite(materialCostGold)
      ? valueGold - grossUnits * materialCostGold - actualEnergy * energyCostGold
      : null;
    return { ...totals, blocked, grossUnits, netUnits, actualEnergy, effectiveCenti, grossCenti, taxCenti, netCenti,
      valueGold, profitGold };
  }

  // Value the previous seven days at current prices. The wage ceiling is for
  // switching to cash instead of shares, never a bonus on top of existing shares.
  function calcWorkforceAnalysis(opts) {
    const { workforce, isRaw, netSellPriceGold, localPerGold } = opts;
    const currency = workforce?.totals?.wageCurrency || opts.currencyCode || '';
    const rows = [];
    const material = isRaw ? 0 : opts.materialCostGold ?? opts.rawPerMfg * opts.rawPriceGold;
    const validPrices = netSellPriceGold > 0 && (isRaw || material > 0);
    const validFx = localPerGold > 0 && Boolean(currency);
    for (const w of workforce?.workers || []) {
      if (!w) continue;
      const owner = Boolean(opts.ownerId && w.playerId === opts.ownerId);
      const gross = Math.max(0, toNum(w.units, NaN));
      const shared = Math.max(0, toNum(w.unitsToWorker));
      const tax = isRaw ? toNum(w.unitsToState ?? w.taxUnits, Math.floor(gross * opts.productionTaxRate)) : 0;
      const retained = Math.max(0, toNum(w.unitsToCompany, gross - tax - shared));
      const wage = centiToGold(w.wageCenti, shared > 0 ? 0 : NaN);
      const blocks = toNum(w.effectiveEnergy ?? w.energy) / 10;
      const mode = owner ? 'OWNER' : shared && wage ? 'MIXED' : shared ? 'SHARE' : 'WAGE';
      const active = gross > 0 || wage > 0 || blocks > 0;
      const revenue = retained * netSellPriceGold;
      const rawCost = gross * material;
      const profitGold = active && validPrices && (wage === 0 || validFx)
        ? revenue - rawCost - (wage === 0 ? 0 : wage / localPerGold) : NaN;
      const budget = (gross - tax) * netSellPriceGold - rawCost;
      const maxWage = !owner && validFx && validPrices && blocks > 0 && Number.isFinite(budget)
        ? floorCent(budget * localPerGold / blocks) : null;
      // Base pay excludes the Economy bonus. Where the API only exposes payroll,
      // estimate the bonus from average total pay minus the current base.
      const rate = centiToGold(w.rateCenti, NaN);
      const observedBonus = mode === 'WAGE' && wage > 0 && blocks > 0 && Number.isFinite(rate)
        ? Math.max(0, wage / blocks - rate) : NaN;
      const bonus = centiToGold(w.bonusCentiPer10E, observedBonus);
      const maxBase = maxWage != null && Number.isFinite(bonus)
        ? floorCent(budget * localPerGold / blocks - bonus) : null;
      // A raw worker can request 100%, but the company keeps nothing once
      // the share reaches output after tax. Show the last whole % with profit.
      const maxShare = !owner && validPrices && gross > 0 && Number.isFinite(budget)
        ? Math.max(0, Math.ceil(budget * 100 / (gross * netSellPriceGold) - 1e-9) - 1) : null;
      rows.push({
        playerId: w.playerId, name: w.name || w.playerName || 'Pekerja', mode, active,
        profitGold, retained, revenue, rawCost, wage, shared, maxWage, maxShare,
        maxBase, noCashMargin: budget < 0
      });
    }
    const measured = rows.filter(r => r.mode !== 'OWNER' && Number.isFinite(r.profitGold));
    return {
      currency, localPerGold, rows,
      count: measured.length, losses: measured.filter(r => r.profitGold < -1e-8).length,
      profitGold: measured.reduce((sum, r) => sum + r.profitGold, 0)
    };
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
    const producesType = String(comp.produces || 'IRON_RAW').toUpperCase();
    // Official rule: Iron Mine & all MFG factories burn IRON_RAW; other RAW factories burn their own output
    const burnItemType = isRaw ? producesType : 'IRON_RAW';
    const burnItemName = itemDisplayName(burnItemType, 'T1');
    const warehouseStock = isRaw ? Math.max(0, toNum(comp.producedStock, 0)) : 0;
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

    // EXP affects readiness only. The next level always costs the full amount.
    const goldReserveNow = goldCost;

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
      burnItemType,
      burnItemName,
      warehouseStock,
      burnStockShortfall,
      expPerDay,
      hoursToFull,
      etaMs,
      stage,
      goldReserveNow
    };
  }

  // Parlamentum Book /docs/id/convoys, new sites since Update 29.
  const convoyRecipes = {
    FIELD_HOSPITAL: ['Rumah Sakit Lapangan', 4,14,4,2,2,2,2],
    FIELD_ACADEMY: ['Akademi Lapangan', 4,4,14,2,2,2,2],
    MOBILE_WORKSHOP: ['Bengkel Bergerak', 2,1,4,4,14,3,2],
    FORWARD_COMMAND: ['Komando Depan', 2,2,2,4,2,14,3]
  };

  const convoyItems = ['WHEAT_RAW','COTTON_RAW','WOOD_RAW','IRON_RAW','COAL_RAW','COPPER_RAW','OIL_RAW'];
  function readStores(me, convoy) {
    const stock = {};
    for (const box of [me?.inventory, me?.items, me?.stocks, me?.resources, me?.storage,
      convoy?.inventory, convoy?.warehouse, convoy?.stocks, convoy?.rawStocks, convoy?.stock]) {
      if (!box || typeof box !== 'object') continue;
      for (const [key, entry] of Object.entries(box)) {
        const [kind, tier] = String(entry?.itemType || entry?.type || entry?.slotKey || key).split(':');
        const item = normalizeItemType(kind);
        const n = entry?.quantity ?? entry?.qty ?? entry?.amount ?? entry?.count ?? entry?.stock ?? entry;
        if (n == null || typeof n === 'boolean' || !Number.isSafeInteger(+n) || +n < 0) continue;
        if (convoyItems.includes(item) || (item === 'WEAPON' && (entry?.tier || tier) === 'T1')) stock[item] = +n;
      }
    }
    return stock;
  }

  function warPlan(level, energyLeft, inventory, factory) {
    const per10 = calcWeaponsPer10E(level);
    const goal = Math.ceil(Math.max(0, energyLeft) / 10) * per10;
    const keep = Math.min(factory, Math.max(0, goal - inventory));
    const produce = Math.max(0, goal - inventory - keep);
    return { goal, per10, inventory, factory, keep, produce, sell: inventory + factory + produce - goal,
      iron: produce * getRawInputForProduct('WEAPON','T1').unitsPerOutput };
  }

  function convoyBudget(levels, books, country, owner, ownOrders = [], stock = {}, factory = {}) {

    const sites = [];
    for (const [type, [name, ...recipe]] of Object.entries(convoyRecipes)) {
      const level = Number(levels[type]);
      if (!Number.isInteger(level) || level < 1 || level > 10) continue;
      sites.push({ type, name, level, fee: 3 * level ** 2, qty: recipe.map(n => n * level ** 2) });
    }
    const mine = new Set(ownOrders.map(o => o.id).filter(Boolean));
    const transfers = [];
    const rows = convoyItems.map((item, i) => {
      const required = sites.reduce((n, site) => n + site.qty[i], 0);
      const short = Math.max(0, required - (stock[item] || 0));
      const transfer = Math.min(short, factory[item] || 0);
      if (transfer) transfers.push({item, qty:transfer});
      const qty = short - transfer;
      const book = books[item + ':T1'] || books[item];
      const offers = (book?.orders || []).filter(o => (!owner || o.sellerId !== owner) && !mine.has(o.id))
        .map(o => ({ price: landedPrice(o, country), units: o.remaining, order: o }))
        .filter(o => o.price > 0 && Number.isFinite(o.price) && o.units > 0)
        .sort((a,b) => a.price - b.price);
      const target = Math.floor((book?.avg24h || 0) * 0.95 * 10000 + 1e-8) / 10000;
      let missing = qty, cost = 0, deal = 0, dealCost = 0, firstPrice = 0;
      for (const o of offers) {
        if (!missing) break;
        const take = Math.min(o.units, missing);
        const before = cost;
        const order = o.order;
        if (order.apiLandedGold > 0 || order.isTaxFreeForViewer) {
          cost += ceilCent(take * o.price);
        } else {
          const base = roundCent(take * order.priceGold);
          const rate = Number.isFinite(order.importRate) ? order.importRate : country.importRate;
          cost += base + calcMoneyTaxGold(base, rate);
        }
        const paid = roundCent(cost - before);
        if (!firstPrice) firstPrice = paid / take;
        if (target && paid <= take * target + 1e-8) {
          deal += take;
          dealCost = roundCent(dealCost + paid);
        }
        missing -= take;
      }
      return { item, qty, missing, deal, dealCost, firstPrice, target, hasPrice: offers.length > 0, cost: missing ? null : ceilCent(cost) };
    }).filter(r => r.qty);
    const fee = sites.reduce((n, site) => n + site.fee, 0);
    const goods = rows.some(r => r.missing) ? null : ceilCent(rows.reduce((n,r) => n + r.cost, 0));
    return { sites, transfers, rows, fee, goods, total: goods == null ? null : ceilCent(fee + goods) };
  }

  function recoveryPerMinute(region, government, hospitalPct) {
    const indexes = region?.infrastructure?.indexes;
    const index = key => Math.min(10, Math.max(0, toNum(indexes?.[key], 0))) / 10;
    const health = 0.5 * index('health') * index('electricity') * calcCrownMultiplier(region?.city?.rank);
    const ideology = extractIdeology(government) || extractIdeology(region?.state);
    return 1 + health + (ideology.includes('CONSERV') ? 0.25 : 0) + toNum(hospitalPct, 0) / 100;
  }

  // Ruthless spends passive recovery and refills from the existing drink stock only.
  function calcRuthlessStop({ timers, capacity, energy, spare, stock, reserve = 0, bread = 0,
    regen, eventSleepMs, sessionEndMs }) {
    if (!timers || ![timers.now, timers.secToReset, timers.secToEdReady, capacity, energy, spare, stock, regen]
      .every(Number.isFinite) || capacity <= 0 || regen < 0) return null;
    const { now, secToReset, secToEdReady, secToGolden, goldenActive } = timers;
    const bufferedResult = (seconds, reason) => {
      const limitMs = now + Math.max(0, seconds) * 1000;
      const stopMs = Math.max(now, Math.floor((limitMs - 5 * 60000) / 60000) * 60000);
      return { reason, limitMs, stopMs };
    };
    let end = secToReset;
    let endReason = 'reset';
    for (const [ms, reason] of [[eventSleepMs, 'sleep'], [sessionEndMs, 'session']]) {
      if (Number.isFinite(ms) && (ms - now) / 1000 < end) {
        end = (ms - now) / 1000;
        endReason = reason;
      }
    }
    if (end <= 0) return bufferedResult(0, endReason);
    const room = Math.floor(spare - bread);
    if (room <= 0 || energy > room) return bufferedResult(0, 'margin');
    let used = energy;
    let drinksLeft = Math.floor(stock);
    const goldenStart = goldenActive ? secToGolden - 3600 : secToGolden;
    const recovered = sec => {
      const bonus = Number.isFinite(goldenStart)
        ? Math.max(0, Math.min(sec, goldenStart + 3600) - Math.max(0, goldenStart)) : 0;
      return Math.ceil((sec + bonus) * regen / 60);
    };
    function passiveLimit(checkAt) {
      if (used + recovered(checkAt) <= room) return null;
      let lo = 0, hi = Math.ceil(checkAt);
      while (lo < hi) {
        const mid = Math.floor((lo + hi) / 2);
        if (used + recovered(mid) > room) hi = mid;
        else lo = mid + 1;
      }
      return Math.min(checkAt, lo);
    }
    for (let refill = Math.max(0, secToEdReady); refill < end; refill += 600) {
      const crossing = passiveLimit(refill);
      if (crossing != null) return bufferedResult(crossing, 'margin');
      if (drinksLeft <= 0) return bufferedResult(refill, 'stock');
      const dose = Math.min(capacity, drinksLeft);
      if (drinksLeft - dose < reserve) return bufferedResult(refill, 'reserve');
      if (used + recovered(refill) + dose > room) return bufferedResult(refill, 'margin');
      used += dose;
      drinksLeft -= dose;
    }
    const crossing = passiveLimit(end);
    return crossing != null && crossing < end ? bufferedResult(crossing, 'margin') : bufferedResult(end, endReason);
  }

  function buildRuthlessStopIcs(plan, details = '') {
    if (!plan || !Number.isFinite(plan.stopMs)) return '';
    const title = 'Matikan Mode Tanpa Ampun';
    return buildTrainingIcsCalendar([{
      startMs: plan.stopMs,
      endMs: plan.stopMs + 5 * 60000,
      title,
      description: 'Buka Beranda Parlamentum dan pilih Hentikan pada Shiftmu.\n' + details,
      url: 'https://parlamentum.org/dashboard'
    }], { name: 'Stop Mode Tanpa Ampun', uidPrefix: 'ph-ruthless' });
  }

  function breadRations(stock, remaining) {
    const rations = [];
    for (let tier = 5; tier >= 1 && rations.length < remaining; tier--) {
      const count = Math.min(stock[tier - 1] || 0, remaining - rations.length);
      for (let i = 0; i < count; i++) rations.push(tier * 10);
    }
    return rations;
  }

  function midnightForEvent(now, offsetMin, sleepMinutes = 30) {
    const day = 86400000;
    const offset = offsetMin * 60000;
    const today = Math.floor((now + offset) / day) * day - offset;
    return now < today + sleepMinutes * 60000 ? today : today + day;
  }

  function sleepWindow(dayStart, sleepMin, wakeMin, eventNight) {
    const crossesMidnight = wakeMin <= sleepMin;
    const midnight = dayStart + (crossesMidnight ? 86400000 : 0);
    const wakeMs = midnight + wakeMin * 60000;
    const sleepStartMs = eventNight?.midnight === midnight && eventNight.sleep < wakeMs
      ? eventNight.sleep : dayStart + sleepMin * 60000;
    return { sleepStartMs, wakeMs };
  }

  // Plan refills in order so that bread reduces drinks only when it can be eaten.
  function drinkPlan({ stock, capacity, energy, spare, timers, affordable, regen = 1, limited = false,
    reserveBars = 0, bread = [], breadReady = 0, until = timers.secToReset, eventMeals = breadReady > 0 }) {
    const end = Math.min(timers.secToReset, until);
    const rations = [...bread];
    const reservedBreadEnergy = breadReady < end ? rations.reduce((sum, value) => sum + value, 0) : 0;
    const goldenStart = timers.goldenActive ? timers.secToGolden - 3600 : timers.secToGolden;
    const slots = [];
    let room = Math.floor(spare - energy);
    let consumed = 0, breadEnergy = 0, firstBreadAt = null, pauseAt = null;
    let lastWork = 0, fraction = 0;
    let ready = timers.secToEdReady;
    // A meal can be taken during the drink cooldown, including just before reset.
    let wait = rations.length ? Math.min(ready, Math.max(0, breadReady)) : ready;
    let tailMeal = false;
    let eventMealPending = eventMeals && reservedBreadEnergy > 0;
    while (wait < end && room > 0) {
      const bonus = Number.isFinite(goldenStart)
        ? Math.max(0, Math.min(wait, goldenStart + 3600) - Math.max(lastWork, goldenStart)) : 0;
      const recovered = fraction + (wait - lastWork + bonus) * regen / 60;
      const free = Math.min(capacity, Math.floor(recovered + 1e-8));
      const eventMeal = eventMealPending && wait >= breadReady;
      // At the event, spend passive energy in a shift before eating so the bar has room.
      const barSpace = eventMeal ? capacity : capacity - free;
      const productionRoom = room - free;
      const beforeEvent = eventMealPending && wait < breadReady;
      const passiveUntilEvent = beforeEvent ? Math.min(capacity, Math.floor((breadReady - wait) * regen / 60)) : 0;
      if (beforeEvent && productionRoom - barSpace < reservedBreadEnergy + passiveUntilEvent) {
        // A full refill here would take the margin room reserved for tonight's bread.
        pauseAt = wait;
        wait = breadReady;
        continue;
      }
      if (productionRoom <= 0) break;
      if (eventMeal) eventMealPending = false;
      let food = 0;
      if (wait >= breadReady && rations.length) {
        const mealSpace = Math.min(barSpace, productionRoom);
        for (let i = 0; i < rations.length;) {
          if (food + rations[i] > mealSpace) { i++; continue; }
          food += rations[i];
          rations.splice(i, 1);
          consumed++;
        }
        if (food) {
          breadEnergy += food;
          firstBreadAt ??= wait;
        }
      }
      // Bread has no cooldown. During an event, work between batches and finish the
      // ration before using drinks, so a refill doesn't take room earmarked for bread.
      if (eventMeals && food && rations.some(value => value <= productionRoom - food) && wait + 1 < end) {
        room -= free + food;
        lastWork = wait;
        fraction = Math.max(0, recovered - free);
        wait++;
        continue;
      }
      const missing = barSpace - food;
      const qty = wait >= ready ? Math.min(missing, productionRoom - food) : 0;
      if (qty > 0) slots.push({ wait, qty, partial: qty < missing });
      if (wait >= ready) ready = wait + 600;
      if (free || qty || food) {
        lastWork = wait;
        fraction = Math.max(0, recovered - free);
        room -= free + food + qty;
      }
      wait = eventMealPending ? Math.min(ready, breadReady) : ready;
      // If drinks are blocked until after the cutoff, use any remaining bread within it.
      if (!tailMeal && wait >= end && lastWork < end - 1 && rations.length && room > 0 && breadReady < end) {
        wait = end - 1;
        tailMeal = true;
      }
    }
    const need = slots.reduce((n, slot) => n + slot.qty, 0);
    const reserve = capacity * reserveBars;
    const target = need + reserve;
    const dailyDeficit = Math.max(0, target - stock);
    const buy = Math.min(Math.max(0, Math.floor(affordable || 0)), dailyDeficit);
    let left = stock + buy;
    let next = null, stopAt = null;
    for (const slot of slots) {
      if (slot.partial && left > slot.qty) { stopAt = slot.wait; break; }
      if (left < slot.qty) { next = slot.wait; break; }
      left -= slot.qty;
    }

    return { buy, need, reserve, next, stopAt, dailyDeficit, first: slots[0]?.qty || 0, firstAt: slots[0]?.wait ?? null,
      use: Math.min(stock + buy, slots[0]?.qty || 0), breadEnergy, consumed, firstBreadAt, pauseAt,
      limited, short: stock + buy < target };
  }

  // Protect reserves before allocating liquid gold.
  function calcCashflowPricingAdvisor(opts) {
    const reserve = opts.includeFactoryUpgrade
      ? opts.rawUpgradeStatus?.goldCost ?? opts.rawUpgradeStatus?.goldReserveNow ?? 0 : 0;
    const convoy = opts.convoy === undefined ? 0 : opts.convoy;
    const balance = convoy == null ? null : Math.round((opts.goldNow - opts.nextTrainCostGold - reserve - convoy) * 100) / 100;
    return {
      reserve, balance,
      safeEdBuyCount: balance != null && opts.edCostGold > 0 ? Math.floor(Math.max(0, balance) / opts.edCostGold + 1e-8) : null,
      listed: opts.activeListingsTotalGold,
      atBest: opts.activeListingsGoldAtBest,
      count: opts.activeListingsCount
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
   * Multi-step sleep-aware training scheduler (local timezone aware) balancing zero overnight idle
   * with flexible stat goals for any player level.
   */
  function calcTrainingSleepPlan(opts) {
    const tzOffsetMin = Number.isFinite(Number(opts.tzOffsetMinutes)) ? Number(opts.tzOffsetMinutes) : 420;
    const TZ_OFFSET_MS = tzOffsetMin * 60 * 1000;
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
    const sleepMin = parseClockMinutes(opts.sleepTime, 22 * 60 + 30);
    const wakeMin = parseClockMinutes(opts.wakeTime, 6 * 60);
    const autoTarget = (cur) => Math.max(10, Math.ceil((cur + 15) / 10) * 10);
    const targetEco =
      opts.targetEco !== null && opts.targetEco !== undefined && opts.targetEco !== ''
        ? Math.max(1, Math.floor(toNum(opts.targetEco, autoTarget(postStats.economy))))
        : autoTarget(postStats.economy);
    const targetEdu =
      opts.targetEdu !== null && opts.targetEdu !== undefined && opts.targetEdu !== ''
        ? Math.max(1, Math.floor(toNum(opts.targetEdu, autoTarget(postStats.education))))
        : autoTarget(postStats.education);
    const targetStr = Math.max(postStats.strength + 50, Math.floor(toNum(opts.targetStr, 300)));
    const allowNightEdu = opts.allowNightEdu !== undefined ? Boolean(opts.allowNightEdu) : true;
    const dayFocus = opts.dayFocus || 'auto'; // 'auto' | 'strength_first' | 'economy_first' | 'education_first' | 'anti_idle'

    const localDayStartMs = (ms) => {
      const shifted = ms + TZ_OFFSET_MS;
      const mod = ((shifted % 86400000) + 86400000) % 86400000;
      return shifted - mod - TZ_OFFSET_MS;
    };
    const getWindow = refMs => {
      const day0 = localDayStartMs(refMs);
      const prev = sleepWindow(day0 - 86400000, sleepMin, wakeMin, opts.eventNight);
      if (refMs < prev.wakeMs) return prev;
      const today = sleepWindow(day0, sleepMin, wakeMin, opts.eventNight);
      return refMs < today.wakeMs ? today : sleepWindow(day0 + 86400000, sleepMin, wakeMin, opts.eventNight);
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
      const reachedSleep = Boolean(last.isOvernight);
      const sleepIdleMin = reachedSleep ? Math.max(0, Math.round((targetWakeMs - last.endMs) / 60000)) : 0;
      const spanMin = reachedSleep
        ? Math.max(1, (Math.max(targetWakeMs, last.endMs) - planStartMs) / 60000)
        : Math.max(1, (last.endMs - planStartMs) / 60000);
      const activeMin = (last.endMs - planStartMs) / 60000;
      const efficiencyPct = Math.min(100, (activeMin / spanMin) * 100);

      let sumGoal = 0;
      for (const st of steps) {
        if (st.key === 'strength') {
          const base =
            dayFocus === 'strength_first'
              ? 36
              : dayFocus === 'economy_first' || dayFocus === 'education_first'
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
                : dayFocus === 'strength_first' || dayFocus === 'education_first'
                ? 18
                : dayFocus === 'anti_idle'
                ? 20
                : 28;
          } else {
            sumGoal += -18;
          }
        } else {
          if (dayFocus === 'education_first') {
            sumGoal += st.targetLv <= targetEdu ? 46 : 22;
          } else if (st.isOvernight) {
            sumGoal += st.targetLv <= targetEdu ? 28 : allowNightEdu ? 22 : -40;
          } else {
            sumGoal += st.targetLv <= targetEdu ? 12 : dayFocus === 'anti_idle' && allowNightEdu ? 6 : -42;
          }
        }
      }

      const idleWeight =
        dayFocus === 'anti_idle' ? 15 : dayFocus === 'economy_first' || dayFocus === 'education_first' ? 5.5 : 9;
      const goalWeight = dayFocus === 'anti_idle' ? 1.5 : 2.5;
      const overshootMin = reachedSleep ? Math.max(0, (last.endMs - targetWakeMs) / 60000) : 0;
      const score =
        (reachedSleep ? 100000 : 0) -
        sleepIdleMin * idleWeight +
        sumGoal * goalWeight +
        steps.length * 4 -
        overshootMin * 0.12;
      candidates.push({
        steps,
        reachedSleep,
        sleepIdleMin,
        efficiencyPct,
        totalGold: steps.reduce((a, b) => a + b.costGold, 0),
        overnightStep: last,
        firstStep: steps[0],
        score
      });
    };

    const maxDepth = 6;
    const dfs = (tMs, stats, steps) => {
      if (steps.length >= maxDepth) return;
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
        if (isOvernight || nextSteps.length >= maxDepth) {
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

    const plannedSleepMinutes = (targetWakeMs - targetSleepStartMs) / 60000;
    // Find milestone Education level that covers the full sleep duration (within 10 min)
    let fullSleepEduLv = null;
    let fullSleepEduSec = 0;
    for (let lv = postStats.education + 1; lv <= postStats.education + 30; lv++) {
      const d = calcTrainingDurationSec({ ...durEnv, targetLevel: lv, education: lv - 1 });
      if (d.finalSec >= (plannedSleepMinutes - 10) * 60) {
        fullSleepEduLv = lv;
        fullSleepEduSec = d.finalSec;
        break;
      }
    }

    return {
      sleepDurMin: plannedSleepMinutes,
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
      fullSleepEduSec,
      resolvedTargetEco: targetEco,
      resolvedTargetEdu: targetEdu,
      tzOffsetMin
    };
  }

  /**
   * If a timestamp falls strictly inside the user's sleep window (sleepTime..wakeTime),
   * shifts it to the user's wakeTime so .ics calendar alarms NEVER wake them during sleep!
   */
  function clampToWakeTimeIfSleeping(targetMs, sleepTimeStr, wakeTimeStr, tzOffsetMinutes = 420, eventNight) {
    if (!Number.isFinite(targetMs)) return { clampedMs: targetMs, wasSleeping: false, origMs: targetMs };
    const tzMs = (Number.isFinite(Number(tzOffsetMinutes)) ? Number(tzOffsetMinutes) : 420) * 60000;
    const sleepMin = parseClockMinutes(sleepTimeStr, 22 * 60 + 30);
    const wakeMin = parseClockMinutes(wakeTimeStr, 6 * 60);
    const sleepDurMin = wakeMin <= sleepMin ? 1440 - sleepMin + wakeMin : wakeMin - sleepMin;
    if (sleepDurMin <= 0 || sleepDurMin >= 1440) {
      return { clampedMs: targetMs, wasSleeping: false, origMs: targetMs };
    }
    const shifted = targetMs + tzMs;
    const mod = ((shifted % 86400000) + 86400000) % 86400000;
    const day0 = shifted - mod - tzMs;
    for (const dayStart of [day0 - 86400000, day0]) {
      const window = sleepWindow(dayStart, sleepMin, wakeMin, eventNight);
      if (targetMs > window.sleepStartMs && targetMs < window.wakeMs) {
        return { clampedMs: window.wakeMs, wasSleeping: true, origMs: targetMs };
      }
    }
    return { clampedMs: targetMs, wasSleeping: false, origMs: targetMs };
  }

  // Global trade follows citizenship, including when travelling (Parlamentum Book, markets-tax-fx).
  function playerCountry(me, region, details = {}) {
    const resident = region?.state || me?.region?.state;
    const id = me?.citizenStateId || me?.citizenState?.id || resident?.id || region?.stateId;
    const local = resident?.id === id ? resident : null;
    const detail = details[id]?.state || details[id];
    const country = { ...local, ...me?.citizenState, ...detail };
    const bps = toNum(detail?.importTaxBps ?? me?.citizenState?.importTaxBps ?? local?.importTaxBps, NaN);
    return { ...country, id, importRate: bps >= 0 && bps <= 10000 ? bps / 10000 : null };
  }

  function landedPrice(order, country) {
    if (order.apiLandedGold > 0) return order.apiLandedGold;
    if (order.isTaxFreeForViewer) return order.priceGold;
    const rate = Number.isFinite(order.importRate) ? order.importRate : country.importRate;
    return rate == null ? NaN : order.priceGold * (1 + rate);
  }

  function chooseSale(econ, rawQueue, mfgQueue) {
    const preferred = econ.bestPrimary;
    if (!['RAW_DIRECT', 'INTEGRATED'].includes(preferred) || !econ.overtimeGuard.hasBothChains) return preferred;
    const rawFirst = preferred === 'RAW_DIRECT';
    const slow = rawFirst ? rawQueue.hours : mfgQueue.hours;
    const fast = rawFirst ? mfgQueue.hours : rawQueue.hours;
    const alternative = rawFirst ? econ.integrated : econ.raw;
    const best = rawFirst ? econ.raw : econ.integrated;
    if (Number.isFinite(slow) && Number.isFinite(fast) && slow >= 6 && fast <= slow / 2 &&
        alternative.marginPct >= 20 && alternative.profitPer1E >= best.profitPer1E * 0.8) {
      return rawFirst ? 'INTEGRATED' : 'RAW_DIRECT';
    }
    return preferred;
  }

  // One buyer ticket, sender pays both notary fees. No market tax on the contract.
  function contractBudget({qty, perOutput, salePrice, exportRate, craftCost, fee, ticket, offer, targetPct = 10}) {
    if (!Number.isInteger(targetPct) || targetPct < 0 || targetPct > 50) return null;
    if (!Number.isSafeInteger(qty) || qty < perOutput || !(salePrice > 0) || !(ticket > 0) ||
        ![perOutput, salePrice, exportRate, craftCost, fee, ticket].every(n => Number.isFinite(n) && n >= 0)
        || perOutput < 1 || exportRate > 1) return null;
    const units = Math.floor(qty / perOutput);
    const net = calcGlobalSellProceeds(units, salePrice, exportRate).netGold;
    const energy = units * craftCost;
    const overhead = fee + ticket + energy;
    const maximum = floorCent(net * (100 - targetPct) / 100 - overhead);
    const payment = Number.isFinite(offer) && offer > 0 ? ceilCent(offer * qty) : maximum;
    const profit = net - payment - overhead;
    return { units, leftover: qty - units * perOutput, net, energy, maximum, payment,
      unitLimit: Math.floor(maximum * 10000 / qty + 1e-9) / 10000,
      profit, margin: net > 0 ? profit / net : -Infinity };
  }

  function parseContractQuote(ticketText, totalText) {
    const tier = ticketText.match(/\bT[1-5]\b/i)?.[0].toUpperCase();
    const distance = ticketText.match(/[\d., ]+\s*km/i)?.[0].trim();
    const fee = Number(totalText.match(/\d+/)?.[0]);
    return tier && distance && Number.isFinite(fee) ? { tier, distance, fee } : null;
  }

  function calcMarketQueueStrategy(book, country, listings = [], sellerId) {
    const orders = (book.orders || []).map(o => ({ ...o, cost: landedPrice(o, country) }));
    const known = orders.length > 0 && orders.every(o => Number.isFinite(o.cost));
    orders.sort((a, b) => a.cost - b.cost || a.queuedAtMs - b.queuedAtMs);
    const best = known ? orders[0].cost : NaN;
    const units24h = book.units24h || 0;
    const volume = list => list.reduce((sum, o) => sum + o.remaining, 0);
    const front = known ? volume(orders.filter(o => o.cost <= best + 1e-8)) : NaN;
    const wait = units => units24h > 0 ? units * 24 / units24h : NaN;
    const mine = listings.map(item => {
      const row = orders.find(o => o.id && o.id === item.id);
      const price = centiToGold(item.pricePerUnit);
      const cost = row?.cost ?? landedPrice({ priceGold: price }, country);
      const at = row?.queuedAtMs || Date.parse(item.queuedAt || item.createdAt);
      const ahead = known && at && Number.isFinite(cost) ? volume(orders.filter(o => o !== row &&
        (o.cost < cost - 1e-8 || (Math.abs(o.cost - cost) < 1e-8 && o.queuedAtMs < at)))) : NaN;
      return { price, ahead, hours: wait(ahead) };
    });
    const purchase = orders.find(o => !sellerId || o.sellerId !== sellerId);
    return { units24h, front, hours: wait(front), mine, best,
      buyPrice: known && purchase ? purchase.cost : NaN };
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
    normalizeItemType,
    marketSlotKey,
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
    calcEmploymentShift,
    workerStorageRoom,
    extractLocalCurrencyFromMe,
    calcCompanyUpgradeStatus,
    calcCashflowPricingAdvisor,
    parseClockMinutes,
    calcTrainingDurationSec,
    calcTrainingSleepPlan,
    clampToWakeTimeIfSleeping,
    getImgBbDirectUrl, insertPressImageMarkdown,
    convoyItems, readStores, warPlan, convoyRecipes, convoyBudget, drinkPlan, calcRuthlessStop, buildRuthlessStopIcs, breadRations, midnightForEvent, recoveryPerMinute,
    chooseSale, contractBudget, parseContractQuote,
    factoryInputCost,
    playerCountry,
    landedPrice,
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
  const VERSION = '2.8.0';
  const STORAGE_KEY = 'parlamentum_helper_prefs_v2';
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

  function getLocalTzInfo() {
    try {
      const offsetMin = -new Date().getTimezoneOffset();
      let tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
      let label = '';
      if (offsetMin === 420) label = 'WIB';
      else if (offsetMin === 480) label = 'WITA';
      else if (offsetMin === 540) label = 'WIT';
      else {
        const sign = offsetMin >= 0 ? '+' : '-';
        const absH = Math.floor(Math.abs(offsetMin) / 60);
        const absM = Math.abs(offsetMin) % 60;
        label = absM > 0 ? `UTC${sign}${absH}:${String(absM).padStart(2, '0')}` : `UTC${sign}${absH}`;
      }
      return { tz: tz || undefined, offsetMin, label };
    } catch (_) {
      return { tz: 'Asia/Jakarta', offsetMin: 420, label: 'WIB' };
    }
  }

  function formatWibClock(targetMs, nowMs = Date.now()) {
    if (!Number.isFinite(targetMs)) return '';
    const info = getLocalTzInfo();
    try {
      const fmtOpts = { hour: '2-digit', minute: '2-digit', hour12: false };
      const dayOpts = { year: 'numeric', month: '2-digit', day: '2-digit' };
      if (info.tz) {
        fmtOpts.timeZone = info.tz;
        dayOpts.timeZone = info.tz;
      }
      const timeFmt = new Intl.DateTimeFormat('id-ID', fmtOpts);
      const dayFmt = new Intl.DateTimeFormat('en-CA', dayOpts);
      const clock = timeFmt.format(new Date(targetMs)).replace(':', '.');
      const nowDay = dayFmt.format(new Date(nowMs));
      const targetDay = dayFmt.format(new Date(targetMs));
      if (targetDay === nowDay) return `${clock} ${info.label}`;
      const tomorrowDay = dayFmt.format(new Date(nowMs + 86400 * 1000));
      if (targetDay === tomorrowDay) return `besok ${clock} ${info.label}`;
      const shortOpts = { day: 'numeric', month: 'short' };
      if (info.tz) shortOpts.timeZone = info.tz;
      const shortDate = new Intl.DateTimeFormat('id-ID', shortOpts).format(new Date(targetMs));
      return `${shortDate} ${clock} ${info.label}`;
    } catch (_) {
      const d = new Date(targetMs + info.offsetMin * 60000);
      const hh = String(d.getUTCHours()).padStart(2, '0');
      const mm = String(d.getUTCMinutes()).padStart(2, '0');
      return `${hh}.${mm} ${info.label}`;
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
    return hasUsableAuth() ? 'terhubung' : 'menunggu data game';
  }

  loadStoredHeaders();

  // ---- Live Store ----
  const prefs = loadPrefs();
  const VALID_TABS = new Set(['prod', 'profit', 'workers', 'train', 'combat', 'chat', 'settings']);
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
    convoyLevels: { ...prefs.convoyLevels },
    drinkReadAt: 0,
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
    fxByCurrency: {},
    wageFxMode: prefs.wageFxMode || 'fx_sell', // 'fx_sell' (jual Emas -> EUC) | 'mint' (Bank 10 EUC/g) | 'fx_buy' (beli Emas)
    selectedWorkforceCompanyId: prefs.selectedWorkforceCompanyId || '',
    nextTrainTargetStat: prefs.nextTrainTargetStat || 'auto', // 'auto' | 'economy' | 'education' | 'strength'
    eventMidnight: Core.toNum(prefs.eventMidnight, 0),
    eventSleepMinutes: [15, 30, 45, 60, 90, 120].includes(prefs.eventSleepMinutes) ? prefs.eventSleepMinutes : 30,
    sleepTime: prefs.sleepTime || '22:30',
    wakeTime: prefs.wakeTime || '06:00',
    targetEco: prefs.targetEco !== undefined && prefs.targetEco !== null && prefs.targetEco !== '' ? Core.toNum(prefs.targetEco, null) : null,
    targetEdu: prefs.targetEdu !== undefined && prefs.targetEdu !== null && prefs.targetEdu !== '' ? Core.toNum(prefs.targetEdu, null) : null,
    allowNightEdu: prefs.allowNightEdu !== undefined ? Boolean(prefs.allowNightEdu) : true,
    trainDayFocus: prefs.trainDayFocus || 'auto', // 'auto' | 'strength_first' | 'economy_first' | 'education_first' | 'anti_idle'
    includeFactoryUpgrade: prefs.includeFactoryUpgrade !== undefined ? Boolean(prefs.includeFactoryUpgrade) : true,
    minOvertimeMarginPct: Core.toNum(prefs.minOvertimeMarginPct, 20),
    trainNotifyEnabled: Boolean(prefs.trainNotifyEnabled),
    domScrapedDrinks: Core.toNum(prefs.lastKnownDrinks, null),
    domScrapedLocalBalance: Core.toNum(prefs.lastKnownLocalBalance, null),
    endpointStatus: {},

    selectedRawCompanyId: prefs.selectedRawCompanyId || '',
    selectedMfgCompanyId: prefs.selectedMfgCompanyId || '',
    customEnergyValue: prefs.customEnergyValue !== undefined && prefs.customEnergyValue !== null ? Core.toNum(prefs.customEnergyValue, null) : null,
    edCostGold: Core.toNum(prefs.edCostGold, 0.1),
    targetPct: Core.toNum(prefs.targetPct, 35),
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
      const companies = Array.isArray(data) ? data : Array.isArray(data.companies) ? data.companies : [];
      state.companies = companies.filter(Boolean).map(c => ({ ...c, produces: Core.normalizeItemType(c.produces) }));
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
        const code = decodeURIComponent(seg);
        state.fxByCurrency[code] = Core.parseLocalMarketAndFx(null, data);
        markEndpoint('fx:' + code, true);
        const region = getRegionDetailForId(state.me?.regionId);
        if (code === Core.playerCountry(state.me, region, state.stateDetails).currencyCode) {
          state.fxRaw = data;
          state.localAndFx = Core.parseLocalMarketAndFx(state.localMarketRaw, data);
        }
        markEndpoint('fx', true);
      }
    } else if (/^\/api\/company\/([^/]+)\/workforce$/.test(pathname)) {
      const m = pathname.match(/^\/api\/company\/([^/]+)\/workforce$/);
      if (m && m[1]) {
        const cid = decodeURIComponent(m[1]);
        state.workforceByCompanyId[cid] = data;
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
      .ph-wf-badge, .ph-wf-summary {
        grid-column: 1 / -1; display: flex; flex-wrap: wrap; align-items: baseline;
        gap: 3px 14px; color: #a8b8cd; font: 12px/1.45 "Segoe UI", system-ui, sans-serif;
        font-variant-numeric: tabular-nums; text-transform: none; letter-spacing: normal;
      }
      .ph-wf-summary { padding: 9px 8px; border-bottom: 1px solid #233044; }
      .ph-wf-summary strong { font-size: 13px; color: #e4eaf2; }
      .ph-wf-badge { margin: 1px 0 1px 32px; }
      .ph-wf-badge .pos { color: #68d8b1; }
      .ph-wf-badge .neg { color: #ff9299; }
      @media (max-width: 639px) { .ph-wf-badge { margin-left: 0; } }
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
        background: #101927;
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
        background: #101927;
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
      btn.textContent = 'Terjemah';
      btn.title = 'Terjemahkan pesan ini ke Bahasa Indonesia';
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const curText = extractChatMsgText(el);
        if (!curText) return;
        btn.textContent = '…';
        translateText(curText, 'auto', 'id', true)
          .then((res) => {
            btn.textContent = 'Terjemah';
            if (res && res.translated) renderTranslationUnderMessage(trHost, res, true);
          })
          .catch(() => {
            btn.textContent = '!';
            setTimeout(() => { btn.textContent = 'Terjemah'; }, 1500);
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
      const prefix = goBtn.dataset.prefix || 'Terjemahkan ke';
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
    hideBtn.title = 'Sembunyikan fitur translate agar tampilan kembali normal (bisa dimunculkan lagi lewat tombol di kanan bawah atau Alt+Shift+T)';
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

  const PRESS_IMGBB_KEY = 'pressImgBbKey';
  let sessionImgBbKey = '';
  let pressImagePanel = null;

  async function readImgBbKey() {
    if (typeof GM_getValue === 'function') return await GM_getValue(PRESS_IMGBB_KEY, '');
    if (typeof GM !== 'undefined' && typeof GM.getValue === 'function') return await GM.getValue(PRESS_IMGBB_KEY, '');
    return sessionImgBbKey;
  }

  async function storeImgBbKey(value) {
    if (typeof GM_setValue === 'function') {
      await GM_setValue(PRESS_IMGBB_KEY, value);
      return true;
    }
    if (typeof GM !== 'undefined' && typeof GM.setValue === 'function') {
      await GM.setValue(PRESS_IMGBB_KEY, value);
      return true;
    }
    sessionImgBbKey = value;
    return false;
  }

  function uploadPressImage(file, key) {
    return new Promise((resolve, reject) => {
      const send = typeof GM_xmlhttpRequest === 'function' ? GM_xmlhttpRequest
        : typeof GM !== 'undefined' && GM.xmlHttpRequest ? GM.xmlHttpRequest.bind(GM) : null;
      if (!send) {
        reject(new Error('Pengelola userscript tidak mendukung unggahan. Pakai tautan langsung ImgBB.'));
        return;
      }
      const body = new FormData();
      body.append('image', file, file.name || 'ilustrasi-artikel.png');
      const endpoint = new URL('https://api.imgbb.com/1/upload');
      endpoint.searchParams.set('key', key);
      const networkError = () => reject(new Error('Tidak bisa menghubungi ImgBB. Periksa koneksi dan izin userscript.'));
      try {
        const request = send({
          method: 'POST', url: endpoint.href, data: body, anonymous: true, timeout: 45000,
          onload(response) {
            let result;
            try { result = JSON.parse(response.responseText); } catch (_) {}
            const url = Core.getImgBbDirectUrl(result?.data?.image?.url || result?.data?.url);
            if (response.status >= 200 && response.status < 300 && result?.success && url) {
              resolve(url);
            } else if ([401, 403].includes(response.status) || /\bkey\b/i.test(result?.error?.message || '')) {
              reject(new Error('API key ditolak ImgBB. Periksa kuncinya dan coba lagi.'));
            } else {
              reject(new Error('ImgBB gagal menerima gambar' + (response.status ? ' (HTTP ' + response.status + ')' : '') + '.'));
            }
          },
          onerror: networkError, ontimeout: networkError, onabort: networkError
        });
        request?.catch?.(networkError);
      } catch (_) {
        networkError();
      }
    });
  }

  function attachPressImagePanel() {
    const editor = document.querySelector('[data-testid="editor-console"]');
    const toolbar = editor?.querySelector('[data-testid="editor-toolbar"]');
    if (pressImagePanel && (!pressImagePanel.host.isConnected || pressImagePanel.host.parentElement !== toolbar?.parentElement)) {
      pressImagePanel.dispose();
      pressImagePanel = null;
    }
    if (!toolbar || pressImagePanel || !location.pathname.startsWith('/press/')) return;
    const draftPath = location.pathname;
    const bodySelector = 'textarea[data-testid="article-body"], [data-testid="article-visual"][contenteditable="true"]';
    const host = document.createElement('div');
    host.id = 'ph-press-imgbb';
    const panel = host.attachShadow({ mode: 'open' });
    panel.innerHTML = `<style>
      :host{display:block;color:#e7edf5;font:14px/1.4 system-ui,sans-serif}
      details{padding:8px 12px;border-bottom:1px solid #344052;background:#131d29}
      summary{padding:4px 0;cursor:pointer;font-weight:700}
      p{margin:6px 0;color:#b7c3d4}
      .row{display:flex;align-items:center;flex-wrap:wrap;gap:8px;margin:8px 0}
      button,.file{box-sizing:border-box;min-height:36px;border:1px solid #546881;border-radius:6px;
        background:#1a2a3c;color:inherit;font:inherit;padding:7px 10px;cursor:pointer}
      button:disabled{opacity:.55;cursor:default}
      button.primary{border-color:#b1853d;color:#ffe0a0}
      .file{position:relative;display:inline-flex;align-items:center}
      .file input{position:absolute;inset:0;opacity:0;width:100%;cursor:pointer}
      .file:focus-within,button:focus-visible{outline:2px solid #ffe0a0}
      input[type=text],input[type=password]{box-sizing:border-box;min-width:0;width:100%;padding:8px;
        border:1px solid #546881;border-radius:6px;background:#0d1520;color:inherit;font:inherit}
      .field{display:grid;gap:4px;flex:1 1 200px;min-width:0}
      img{display:block;max-width:100%;max-height:160px;object-fit:contain}
      a{color:#f2ca80}
      .config{padding:0;background:transparent;border:0;font-size:13px}
      .config summary{font-weight:500}
      [hidden]{display:none}
    </style>
    <details id="image-panel">
      <summary>Gambar ImgBB</summary>
      <p>Salin gambar lalu tempel di isi artikel, atau pilih file.</p>
      <div class="row">
        <label class="file">Pilih gambar<input id="image-file" type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/bmp,image/tiff,image/avif"></label>
        <label class="field">Tautan langsung atau embed ImgBB<input id="image-link" type="text" autocomplete="off" placeholder="https://i.ibb.co/…"></label>
      </div>
      <div id="preview" hidden>
        <img id="preview-image" alt="Pratinjau gambar">
        <p id="image-info"></p>
        <label class="field">Deskripsi gambar (opsional)<input id="image-alt" type="text" maxlength="200"></label>
        <div class="row">
          <button type="button" class="primary" id="insert-body">Sisipkan ke artikel</button>
          <button type="button" id="insert-cover">Jadikan sampul</button>
          <button type="button" id="discard-image">Batal</button>
        </div>
      </div>
      <p id="image-status" role="status" aria-live="polite"></p>
      <details id="imgbb-setup" class="config">
        <summary>Atur API key ImgBB</summary>
        <div class="row">
          <label class="field">API key<input id="imgbb-key" type="password" autocomplete="off" spellcheck="false"></label>
          <button type="button" id="save-key">Simpan kunci</button>
          <button type="button" id="forget-key" hidden>Hapus kunci</button>
          <a href="https://api.imgbb.com/" target="_blank" rel="noopener noreferrer">Ambil kunci ImgBB</a>
        </div>
        <p id="key-status"></p>
      </details>
    </details>`;
    const field = id => panel.getElementById(id);
    const disclosure = field('image-panel');
    const link = field('image-link');
    const chooser = field('image-file');
    const preview = field('preview-image');
    const status = field('image-status');
    const insertBody = field('insert-body');
    const insertCover = field('insert-cover');
    const discard = field('discard-image');
    const keyInput = field('imgbb-key');
    const keyStatus = field('key-status');
    const forgetKey = field('forget-key');
    const coverInput = () => editor.querySelector('input[data-testid="article-cover"]');
    const controller = new AbortController();
    let source = null;
    let objectUrl = '';
    let caret = null;
    let busy = false;

    function revokePreview() {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      objectUrl = '';
    }

    function rememberCaret(surface) {
      if (!surface?.matches(bodySelector)) return;
      if (surface.tagName === 'TEXTAREA') {
        caret = { surface, position: surface.selectionEnd, value: surface.value };
        return;
      }
      const selection = window.getSelection();
      if (!selection?.rangeCount) return;
      const range = selection.getRangeAt(0);
      if (!surface.contains(range.commonAncestorContainer)) return;
      const bookmark = range.cloneRange();
      bookmark.collapse(false);
      caret = { surface, range: bookmark };
    }

    function renderSource() {
      field('preview').hidden = !source;
      if (source) preview.src = source.url || objectUrl;
      else preview.removeAttribute('src');
      field('image-info').textContent = source?.file ? source.file.name + ' · ' + fmtInt(Math.ceil(source.file.size / 1024)) + ' KB' : '';
      insertBody.textContent = source?.file ? 'Unggah & sisipkan' : 'Sisipkan ke artikel';
      insertCover.textContent = source?.file ? 'Unggah sebagai sampul' : 'Jadikan sampul';
      insertBody.disabled = !source || busy;
      insertCover.disabled = !source || busy || !coverInput();
      discard.disabled = link.disabled = chooser.disabled = busy;
    }

    function stage(file) {
      if (busy) return;
      disclosure.open = true;
      if (!/^image\/(?:png|jpeg|webp|gif|bmp|tiff|avif)$/i.test(file.type) || file.size === 0) {
        status.textContent = 'Gunakan gambar PNG, JPEG, WebP, GIF, BMP, TIFF, atau AVIF.';
        return;
      }
      if (file.size > 32 * 1024 * 1024) {
        status.textContent = 'Ukuran gambar melebihi batas ImgBB 32 MB.';
        return;
      }
      revokePreview();
      source = { file };
      objectUrl = URL.createObjectURL(file);
      link.value = '';
      field('image-alt').value = '';
      status.textContent = 'Periksa gambar sebelum mengunggahnya ke ImgBB.';
      renderSource();
    }

    function clearSource() {
      revokePreview();
      source = null;
      chooser.value = '';
      link.value = '';
      field('image-alt').value = '';
      renderSource();
    }

    function insertImage(url) {
      const surface = editor.querySelector(bodySelector);
      const alt = field('image-alt').value.trim() || 'Ilustrasi artikel';
      if (!surface) return false;
      if (surface.tagName === 'TEXTAREA') {
        const position = caret?.surface === surface && caret.value === surface.value ? caret.position : surface.selectionEnd;
        const next = Core.insertPressImageMarkdown(surface.value, position, url, alt);
        if (!next || next.body.length > (surface.maxLength > 0 ? surface.maxLength : 20000)) return false;
        setReactInputValue(surface, next.body);
        surface.focus();
        surface.setSelectionRange(next.caret, next.caret);
        return true;
      }

      surface.focus();
      const selection = window.getSelection();
      if (!selection) return false;
      let range = caret?.surface === surface && caret.range && surface.contains(caret.range.startContainer) ? caret.range : null;
      if (!range) {
        range = document.createRange();
        range.selectNodeContents(surface);
        range.collapse(false);
      }
      selection.removeAllRanges();
      selection.addRange(range);
      const imageCount = () => Array.from(surface.querySelectorAll('img')).filter(img => img.src === url).length;
      const before = imageCount();
      const tag = document.createElement('img');
      tag.src = url;
      tag.alt = alt;
      try {
        const data = new DataTransfer();
        data.setData('text/html', '<p>' + tag.outerHTML + '</p>');
        surface.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
      } catch (_) {
        return false;
      }
      return imageCount() > before;
    }

    async function apply(where) {
      if (!source || busy || (where === 'cover' && !coverInput())) return;
      busy = true;
      renderSource();
      try {
        let url = source.url;
        if (source.file) {
          const key = keyInput.value.trim() || await readImgBbKey();
          if (!key) {
            field('imgbb-setup').open = true;
            keyInput.focus();
            status.textContent = 'Masukkan API key ImgBB untuk mengunggah gambar ini.';
            return;
          }
          status.textContent = 'Mengunggah ke ImgBB…';
          url = await uploadPressImage(source.file, key);
          if (!host.isConnected || draftPath !== location.pathname) return;
          revokePreview();
          source = { url };
          link.value = url;
        }

        if (where === 'cover') {
          const cover = coverInput();
          if (!cover) return;
          setReactInputValue(cover, url);
          status.textContent = 'Gambar dipasang sebagai sampul.';
        } else if (insertImage(url)) {
          status.textContent = 'Gambar disisipkan ke artikel.';
        } else {
          status.textContent = 'Editor belum menerima gambar. Tautannya sudah siap. Pilih Markdown lalu coba Sisipkan lagi dan cek batas 20.000 karakter.';
          return;
        }
        clearSource();
      } catch (error) {
        status.textContent = error instanceof Error ? error.message : 'Ada masalah saat menyiapkan gambar.';
      } finally {
        busy = false;
        if (host.isConnected) renderSource();
      }
    }

    async function updateKeyStatus() {
      try {
        const key = await readImgBbKey();
        forgetKey.hidden = !key;
        keyStatus.textContent = key ? 'Kunci tersedia di pengelola userscript.' : 'Kunci diperlukan untuk mengunggah file baru.';
      } catch (_) {
        keyStatus.textContent = 'Kunci tersimpan belum bisa dibaca. Masukkan untuk unggahan ini.';
      }
    }

    field('save-key').addEventListener('click', async () => {
      const value = keyInput.value.trim();
      if (!value) { keyStatus.textContent = 'Masukkan API key terlebih dahulu.'; return; }
      try {
        const persisted = await storeImgBbKey(value);
        keyInput.value = '';
        await updateKeyStatus();
        if (!persisted) keyStatus.textContent = 'Kunci tersedia sampai halaman dimuat ulang.';
      } catch (_) { keyStatus.textContent = 'Kunci belum tersimpan. Kunci masih bisa dipakai untuk unggahan ini.'; }
    });
    forgetKey.addEventListener('click', async () => {
      try {
        await storeImgBbKey('');
        keyInput.value = '';
        await updateKeyStatus();
      } catch (_) { keyStatus.textContent = 'Kunci belum berhasil dihapus.'; }
    });

    for (const eventName of ['keyup', 'pointerup', 'focusout', 'input']) {
      editor.addEventListener(eventName, event => rememberCaret(event.target.closest?.(bodySelector)), { signal: controller.signal });
    }
    editor.addEventListener('paste', event => {
      const surface = event.target.closest?.(bodySelector);
      if (!surface || !event.clipboardData) return;
      const image = Array.from(event.clipboardData.files).find(file => file.type.startsWith('image/')) ||
        Array.from(event.clipboardData.items).find(item => item.kind === 'file' && item.type.startsWith('image/'))?.getAsFile();
      if (!image) return;
      event.preventDefault();
      event.stopPropagation();
      if (busy) return;
      rememberCaret(surface);
      stage(image);
      disclosure.scrollIntoView({ block: 'nearest' });
    }, { capture: true, signal: controller.signal });
    chooser.addEventListener('change', () => {
      if (chooser.files[0]) stage(chooser.files[0]);
      chooser.value = '';
    });
    link.addEventListener('input', () => {
      revokePreview();
      const url = Core.getImgBbDirectUrl(link.value);
      source = url ? { url } : null;
      status.textContent = link.value && !url ? 'Pakai Direct link (i.ibb.co) atau kode embed dari ImgBB.' : '';
      renderSource();
    });
    insertBody.addEventListener('click', () => apply('body'));
    insertCover.addEventListener('click', () => apply('cover'));
    discard.addEventListener('click', () => { clearSource(); status.textContent = ''; });
    field('imgbb-setup').addEventListener('toggle', () => {
      if (field('imgbb-setup').open) updateKeyStatus();
    });
    toolbar.after(host);
    pressImagePanel = { host, dispose() { controller.abort(); revokePreview(); host.remove(); } };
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
    lbl.textContent = 'Tulis Artikel Bahasa Asing:';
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
    goBtn.dataset.prefix = 'Terjemahkan Judul & Isi ke';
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
    hideBtn.title = 'Sembunyikan fitur translate (Alt+Shift+T atau tombol di kanan bawah untuk memunculkan lagi)';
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
    btn.textContent = 'Terjemahkan Artikel ke Indonesia';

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
    hideArtBtn.title = 'Sembunyikan tombol translate agar tampilan normal (klik di kanan bawah atau Alt+Shift+T untuk memunculkan lagi)';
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
          : 'Tampilkan Terjemahan Indonesia';
        btn.classList.toggle('alt', showingTranslated);
        status.textContent = showingTranslated
          ? `Menampilkan terjemahan Indonesia`
          : `Menampilkan bahasa asli (${Core.langFullNameId(detectedLang || declaredLang)})`;
        return;
      }

      btn.disabled = true;
      btn.textContent = 'Mendeteksi bahasa & menerjemahkan…';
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
          btn.textContent = 'Terjemahkan Artikel ke Indonesia';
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
        btn.textContent = 'Coba Terjemahkan Lagi';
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
      btnAll.textContent = 'Terjemahkan Semua Komentar';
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

    // Also process each comment item (manual button + auto-translate foreign comments)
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
        btn.textContent = 'Terjemah';
        btn.title = 'Terjemahkan komentar ini ke Bahasa Indonesia';
        btn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          btn.textContent = '…';
          translateText(text, 'auto', 'id', true)
            .then((res) => {
              btn.textContent = 'Terjemah';
              if (res && res.translated) renderTranslationUnderMessage(item, res, true);
            })
            .catch(() => {
              btn.textContent = '!';
              setTimeout(() => { btn.textContent = 'Terjemah'; }, 1400);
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

      const labelText = `Selesai ${formatWibClock(etaMs)}`;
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

  function buildWorkforceSummaryForCompany(companyId, snap) {
    const wf = state.workforceByCompanyId[companyId];
    const comp = state.companies.find(c => c.id === companyId);
    if (!comp || !Array.isArray(wf?.workers)) return null;
    const isRaw = Core.isCompanyRaw(comp);
    const item = String(comp.produces || '').toUpperCase();
    const tier = String(comp.tier || 'T1').toUpperCase();
    const marketPrice = (state.globalBook[`${item}:${tier}`] || state.globalBook[item])?.bestAsk;
    const country = snap.taxes.country;
    const materialCost = isRaw ? 0 : Core.factoryInputCost(item, tier, state.globalBook, country, state.me?.id);
    const region = getRegionDetailForId(comp.regionId) || comp.region;
    const factoryState = region?.state;
    const detail = state.stateDetails[factoryState?.id || region?.stateId];
    const prodBps = region?.productionTaxBps ?? factoryState?.productionTaxBps ?? detail?.productionTaxBps ?? detail?.state?.productionTaxBps;
    const currency = wf.totals?.wageCurrency || factoryState?.currencyCode || country.currencyCode;
    const fx = state.fxByCurrency[currency];
    const quote = state.wageFxMode === 'fx_buy' ? fx?.bestLocalPerGold : fx?.bestSellGoldToLocal;
    const useBank = state.wageFxMode === 'mint' || !quote;
    const localPerGold = useBank ? fx?.mintRate || 10 : quote;
    const fxSource = useBank ? 'bank' : state.wageFxMode === 'fx_buy' ? 'beli emas' : 'jual emas';
    const analysis = Core.calcWorkforceAnalysis({
      workforce: wf, ownerId: comp.ownerId || state.me?.id, isRaw,
      productionTaxRate: Core.bpsToRate(prodBps, NaN),
      netSellPriceGold: marketPrice * (1 - Core.bpsToRate(country.exportTaxBps, NaN)),
      materialCostGold: materialCost, localPerGold, currencyCode: currency
    });
    return { itemName: Core.itemDisplayName(item, tier), marketPrice, analysis, fxSource };
  }

  function pageCompanyId() {
    if (!location.pathname.startsWith('/company')) return '';
    return document.querySelector('[role="tab"][aria-selected="true"][data-testid^="company-card-"]')
      ?.getAttribute('data-testid').slice('company-card-'.length) || '';
  }

  function workerLabels(r, currency) {
    if (r.mode === 'OWNER') return { status: 'Pemilik', limit: 'Di luar total pekerja', tone: '' };
    if (!r.active) return { status: 'Belum bekerja', limit: '', tone: '' };
    const p = r.profitGold;
    const tone = p > 1e-8 ? 'pos' : p < -1e-8 ? 'neg' : '';
    const status = !Number.isFinite(p) ? 'Laba belum tersedia' : tone === '' ? 'Impas'
      : `${tone === 'pos' ? 'Untung' : 'Rugi'} ${fmtEmas(Math.abs(p), Math.abs(p) < 0.01 ? 4 : 2)}`;
    const cash = r.maxWage == null ? '—' : `${fmtDec(r.maxWage)} ${currency} / 10 energi`;
    const share = r.mode === 'SHARE' || r.mode === 'MIXED';
    const shareLimit = r.maxShare == null ? '—' : r.maxShare < 10 ? 'di bawah minimum' : r.maxShare + '%';
    const base = r.maxBase == null ? '' : ` · Dasar ≈ ${fmtDec(r.maxBase)} ${currency}`;
    const limit = r.noCashMargin ? 'Biaya bahan melebihi hasil' : share ? `Bagi hasil agar untung ${r.maxShare >= 10 ? "≤ " : ""}${shareLimit} · Gaji maks. ${cash}` : `Gaji maks. ${cash}${base}`;
    return { status, limit, tone };
  }

  function workerSummary(a) {
    if (!a.count) return 'Belum ada laba yang bisa dihitung';
    return `Estimasi 7 hari · ${fmtSignedEmas(a.profitGold)} · ${a.losses} dari ${a.count} pekerja rugi`;
  }

  function updateWorkforcePage(s) {
    const id = pageCompanyId();
    const info = id && buildWorkforceSummaryForCompany(id, s);
    const a = info?.analysis;
    const keep = new Set();
    function put(parent, cls, html, before = null) {
      let node = parent.querySelector(':scope > .' + cls);
      if (!node) {
        node = document.createElement('div');
        node.className = cls;
        parent.insertBefore(node, before);
      }
      keep.add(node);
      if (node.dataset.content !== html) {
        node.innerHTML = html;
        node.dataset.content = html;
      }
    }
    if (a) {
      const byId = new Map(a.rows.map(r => [String(r.playerId), r]));
      const byName = new Map(a.rows.map(r => [r.name, r]));
      for (const list of document.querySelectorAll('ol')) {
        const grid = list.parentElement;
        const section = grid?.parentElement;
        if (!section?.querySelector('input[type="search"]') || !/7/.test(section.firstElementChild?.textContent)) continue;
        let matched = false;
        for (const li of list.children) {
          const link = li.querySelector('a[href*="/profile/"]');
          if (!link) continue;
          const key = link.pathname.split('/').filter(Boolean).pop();
          const row = byId.get(key) || byName.get(li.firstElementChild?.querySelector('span a')?.textContent.trim());
          if (!row) continue;
          const { status, limit, tone } = workerLabels(row, a.currency);
          put(li, 'ph-wf-badge', `<strong class="${tone}">${esc(status)}</strong><span>${esc(limit)}</span>`);
          matched = true;
        }
        if (matched) put(section, 'ph-wf-summary',
          `<strong>${esc(workerSummary(a))}</strong><span>${esc(workforceBasis(info))}</span>`, grid);
      }
    }
    document.querySelectorAll('.ph-wf-summary,.ph-wf-badge').forEach(n => { if (!keep.has(n)) n.remove(); });
  }

  function workforceBasis(info) {
    const a = info.analysis;
    const price = info.marketPrice ? fmtEmas(info.marketPrice) : 'harga belum tersedia';
    const fx = a.localPerGold ? `${fmtDec(a.localPerGold)} ${a.currency} / emas (${info.fxSource})` : 'kurs belum tersedia';
    return `${info.itemName} ${price} · ${fx} · Gaji maks. termasuk bonus (impas)`;
  }


  // Use the game's own player search and binding quote. Never submit or edit the offer.
  function updateContractDraft(s) {
    const form = document.querySelector('[data-testid="contract-composer"]');
    const sides = form?.querySelector('[data-testid="composer-sides"]');
    if (!sides || !s) return;
    let host = form.querySelector('#ph-contract');
    if (!host) {
      host = document.createElement('div');
      host.id = 'ph-contract';
      const root = host.attachShadow({ mode: 'open' });
      root.innerHTML = `<style>${STYLES}
        .box{border-block:1px solid var(--line);padding:12px 0;margin:8px 0}
        .field{flex:1 1 110px} .row{margin:8px 0} input,select{font-size:16px}
        .target{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
        #target{flex:1 1 120px;height:44px;min-width:90px;margin:0;padding:0;accent-color:var(--accent);cursor:pointer}
        #pct{color:var(--accent);min-width:4ch;text-align:right;font-weight:700}
      </style><div class="box">
        <strong>Beli bahan</strong>
        <div class="row">
          <div class="field"><label for="route">Tujuan</label><select id="route"></select></div>
          ${numberField('qty','Jumlah bahan',10000)}
          ${numberField('offer','Harga / unit (opsional)','',0.0001)}
        </div>
        <div class="target">
          <label for="target">Margin minimal</label>
          <input id="target" type="range" min="0" max="50" step="1" value="10">
          <output id="pct" for="target"></output>
        </div>
        <div id="result" aria-live="polite"></div></div>`;
      const slider = root.getElementById('target');
      const saved = loadPrefs()?.contractMarginPct;
      if (Number.isInteger(saved)) slider.valueAsNumber = saved;
      slider.addEventListener('change', () => savePrefs({contractMarginPct: slider.valueAsNumber}));
      root.addEventListener('input', () => updateContractDraft(lastSnapshot));
      root.addEventListener('keydown', e => { if (e.key === 'Enter') e.preventDefault(); });
      sides.before(host);
    }
    const root = host.shadowRoot;
    const route = root.getElementById('route');
    const targetPct = root.getElementById('target').valueAsNumber;
    const pct = root.getElementById('pct');
    if (pct.value !== targetPct + '%') pct.value = targetPct + '%';
    const options = ['IRON','WHEAT','OIL','WOOD','COTTON','COAL','COPPER'].map(k =>
      [k + '_RAW', 'Jual ' + Core.itemDisplayName(k + '_RAW')]);
    if (s.mfgRate && s.rawReq.standardRawChain) options.unshift(['craft',
      Core.itemDisplayName(s.rawReq.rawItem) + ' → ' + Core.itemDisplayName(s.mfgItemType, s.mfgTier)]);
    const html = options.map(([k,v]) => `<option value="${k}">${esc(v)}</option>`).join('');
    if (route.dataset.options !== html) {
      route.innerHTML = html;
      route.dataset.options = html;
    }
    const result = root.getElementById('result');
    const text = id => form.querySelector(`[data-testid="${id}"]`)?.innerText || '';
    const player = form.querySelector('[data-testid="composer-to"] > span')?.innerText.trim();
    const quote = Core.parseContractQuote(text('quote-ticket'), text('quote-total'));
    if (!player || !quote) {
      result.textContent = 'Cari dan pilih penjual di atas untuk melihat ongkos dan batas harga.';
      return;
    }
    const {tier, distance, fee} = quote;
    const ticketBook = state.globalBook['TICKET:' + tier];
    const ticket = Core.calcMarketQueueStrategy(ticketBook || {}, s.taxes.country, [], s.me.id).buyPrice;
    const qty = root.getElementById('qty').valueAsNumber;
    const offer = root.getElementById('offer').valueAsNumber;
    const craft = route.value === 'craft';
    const perOutput = craft ? s.rawReq.unitsPerOutput : 1;
    const book = craft ? s.mfgBook : state.globalBook[route.value + ':T1'] || state.globalBook[route.value];
    const salePrice = book?.bestAsk;
    const craftCost = craft ? s.econ.marketCraft.mfgCraftEdCost : 0;
    const budget = Core.contractBudget({qty, perOutput, salePrice, exportRate:s.taxes.displayExport,
      craftCost, fee, ticket, offer, targetPct});
    const header = pair(player + ' · ' + distance, 'Notaris ' + fmtEmas(fee)) +
      pair('1 tiket ' + tier + ' untukmu', fmtEmas(ticket, 4));
    let note = '';
    if (s.hasOverride) note = 'Matikan simulasi di Helper untuk memakai harga dan kemampuan asli.';
    else if (!Number.isSafeInteger(qty) || qty < perOutput) note = 'Masukkan jumlah bulat minimal ' + perOutput + ' unit.';
    else if (offer <= 0) note = 'Isi harga positif atau kosongkan untuk menghitung batas.';
    else if (!budget || (craft && !s.mfgRate.estNetPer1E)) note = 'Harga jual, tiket atau pajak belum tersedia. Tekan Perbarui di Helper.';
    else if (!budget.maximum) note = 'Biaya terlalu besar untuk margin ' + targetPct + '%. Coba tambah jumlah bahan.';
    if (note) {
      result.innerHTML = header + `<div class="tiny">${esc(note)}</div>`;
      return;
    }
    const b = budget;
    const ok = b.payment <= b.maximum;
    result.innerHTML = header +
      pair('Batas bayar ke penjual', fmtEmas(b.maximum), 'gold') +
      pair('Maks. per bahan', fmtEmas(b.unitLimit, 4), 'gold') +
      pair('Emas keluar termasuk notaris', fmtEmas(b.payment + fee)) +
      pair('Jual ' + fmtInt(b.units) + ' × ' + fmtDec(salePrice), fmtEmas(b.net) + ' bersih') +
      (craft ? pair('Biaya energi olahan', fmtEmas(b.energy)) : '') +
      pair(ok ? 'Laba estimasi' : 'Di bawah target', fmtSignedEmas(b.profit) + ' · ' + fmtPct(b.margin, 2), ok ? 'pos' : 'neg') +
      `<div class="tiny">${offer > 0 ? 'Memakai harga tawaran.' : 'Dihitung pada batas total.'} Kamu pengirim. Tiket dihitung senilai harga beli. ${craft ? 'Efisiensi penuh. ' : ''}${b.leftover ? fmtInt(b.leftover) + ' sisa bahan belum dinilai.' : ''}</div>`;
  }

  function scanChatDomNow() {
    if (location.pathname.startsWith('/contracts')) updateContractDraft(lastSnapshot);
    if (!document.body) return;
    if (location.pathname === '/dashboard' && JSON.stringify(dashboardBread()) !== lastBreadBadge) scheduleRender();
    const marketHeader = globalMarketAnchor();
    if (marketHeader) {
      const holding = marketHolding();
      const key = holding ? holding.item + ':' + holding.qty : '';
      if (marketHeader.nextElementSibling?.id !== 'ph-global-convoy' || key !== lastMarketHolding) scheduleRender();
    }
    injectChatPageStyles();
    applyTranslateUiVisibility();
    if (lastSnapshot && location.pathname.startsWith('/company')) updateWorkforcePage(lastSnapshot);
    document.querySelectorAll('p[data-testid="chat-msg"], div[data-testid="pm-bubble"]').forEach((el) => {
      processSingleMessageEl(el, false);
    });
    document
      .querySelectorAll('input[data-testid="chat-input"], textarea[data-testid="pm-input"], input[data-testid="comment-composer"]')
      .forEach((inp) => {
        attachComposerToolbar(inp);
      });
    attachPressImagePanel();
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
        cur.id === 'ph-global-convoy' ||
        cur.id === 'ph-press-imgbb' ||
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
        if (m.type === 'attributes' || m.type === 'characterData' || m.addedNodes?.length || m.removedNodes?.length) {
          scanChatDomSoon();
          return;
        }
      }
    });
    obs.observe(document.body, { childList: true, subtree: true, characterData: true, attributeFilter: ['aria-selected'] });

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
    const count = document.querySelector('[data-testid="use-drink"]')?.innerText.match(/[×x]\s*([\d.,]+)/i);
    if (count) {
      state.drinkReadAt = Date.now();
      state.domScrapedDrinks = Number(count[1].replace(/\D/g, ''));
      return state.domScrapedDrinks;
    }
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
      for (const [index, key] of [[0,'me'],[1,'companies'],[2,'convoy'],[4,'globalMarket'],[5,'globalPulse'],[6,'globalMine']]) {
        if (results[index]?.status === 'rejected') markEndpoint(key, false);
      }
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
        const sid = r?.state?.id || r?.stateId;
        if (sid) statesToFetch.add(sid);
      }

      if (me) {
        queueRegion(me.regionId, me.region);
        const citizenId = me.citizenStateId || me.citizenState?.id;
        if (citizenId) statesToFetch.add(citizenId);
      }
      const { rawCompany, mfgCompany } = resolveSelectedCompanies();
      if (rawCompany) queueRegion(rawCompany.regionId, rawCompany.region);
      if (mfgCompany) queueRegion(mfgCompany.regionId, mfgCompany.region);
      const jobCompany = activeWorkerCompany();
      if (jobCompany) queueRegion(jobCompany.regionId, jobCompany.region);
      const extraCompanies = state.companies.filter(c => c.id === pageCompanyId() || c.id === state.selectedWorkforceCompanyId);
      for (const c of extraCompanies) queueRegion(c.regionId, c.region);
      if (state.combatRegionSlug) regionTargets.add(state.combatRegionSlug);

      // Fallback from top navbar region link (e.g. /map?region=id-maluku) in case /api/regions omits slug
      const domSlug = scrapeActiveRegionSlugFromDom();
      if (domSlug) regionTargets.add(domSlug);

      const regionRes = await Promise.allSettled(
        [...regionTargets].map((key) => apiGet(`/api/regions/${encodeURIComponent(key)}`))
      );
      for (const result of regionRes) {
        const sid = result.value?.state?.id || result.value?.stateId;
        if (sid) statesToFetch.add(sid);
      }
      const currentRegion = getRegionDetailForId(me?.regionId) || me?.region;
      const currentId = currentRegion?.state?.id || currentRegion?.stateId;
      if (currentId) statesToFetch.add(currentId);
      const factories = new Set([rawCompany, mfgCompany, ...extraCompanies].filter(Boolean));
      await Promise.allSettled([
        ...[...statesToFetch].map(sid => apiGet(`/api/states/${encodeURIComponent(sid)}`)),
        ...[...factories].map(c => apiGet(`/api/company/${encodeURIComponent(c.id)}/workforce`))
      ]);
      const currencyCode = Core.playerCountry(me, currentRegion, state.stateDetails).currencyCode;
      const jobCurrency = jobCompany ? employmentSite(me.employment, jobCompany).currency : null;
      const currencies = new Set([currencyCode, jobCurrency, ...[...factories].map(c => state.workforceByCompanyId[c.id]?.totals?.wageCurrency)]);
      await Promise.allSettled([...currencies].filter(Boolean).map(async code => {
        try {
          await apiGet(`/api/fx/${encodeURIComponent(code)}`);
        } catch {
          markEndpoint('fx:' + code, false);
        }
      }));

      scrapeEnergyDrinksFromDom();
      scrapeLocalCurrencyFromDom(currencyCode || 'EUC');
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

    const rawList = owned.filter((c) => Core.isCompanyRaw(c));
    const mfgList = owned.filter((c) => !Core.isCompanyRaw(c));

    rawList.sort((a, b) => Core.toNum(b.level, 0) - Core.toNum(a.level, 0));
    mfgList.sort((a, b) => Core.toNum(b.level, 0) - Core.toNum(a.level, 0));

    let rawCompany = rawList.find((c) => c.id === state.selectedRawCompanyId) || rawList[0] || null;
    let mfgCompany = mfgList.find((c) => c.id === state.selectedMfgCompanyId) || mfgList[0] || null;
    // If user hasn't manually picked MFG, prefer the highest-level MFG that uses rawCompany's resource
    if (rawCompany && !state.selectedMfgCompanyId && mfgList.length > 1) {
      const rawProd = String(rawCompany.produces || '').toUpperCase();
      const matchedMfg = mfgList.find(
        (m) => Core.getRawInputForProduct(String(m.produces || '').toUpperCase(), m.tier).rawItem === rawProd
      );
      if (matchedMfg) mfgCompany = matchedMfg;
    }
    return { rawList, mfgList, rawCompany, mfgCompany };
  }

  function activeWorkerCompany() {
    const job = state.me?.employment;
    const company = job?.company;
    if (!company?.id || !state.me?.id) return null;
    const copy = state.companies.find(c => c.id === company.id);
    const owner = company.owner?.id || company.ownerId || copy?.ownerId;
    if (!owner || owner === state.me.id) return null;
    const region = company.region || copy?.region;
    return { ...copy, ...company, region, regionId: company.regionId || region?.id || copy?.regionId,
      produces: Core.normalizeItemType(company.produces || copy?.produces) };
  }

  function employmentSite(job, company) {
    const me = state.me;
    const sameRegion = company.regionId && company.regionId === me?.regionId;
    const region = getRegionDetailForId(company.regionId) || company.region || (sameRegion ? me.region : null);
    const resident = region?.state;
    const stateId = resident?.id || region?.stateId;
    const stateInfo = state.stateDetails[stateId]?.state || state.stateDetails[stateId];
    const details = { ...resident, ...stateInfo };
    const independent = !stateId && (region?.stateId === null || region?.state === null);
    const continentCurrency = { NORTH_AMERICA: 'NAM', SOUTH_AMERICA: 'SAM', EUROPE: 'EUC',
      AFRICA: 'AFR', ASIA: 'ASI', OCEANIA: 'OCE' };
    const localCurrency = region?.currencyCode || continentCurrency[region?.continent] || region?.continent;
    const currency = [details.currencyCode, job.wageCurrency, job.currencyCode, job.currency, company.currencyCode,
      independent ? localCurrency : null].find(code => ['NAM','SAM','EUC','AFR','ASI','OCE'].includes(code)) || '';
    const incomeTax = job.incomeTaxBps ?? region?.incomeTaxBps ?? (independent ? 0 : details.incomeTaxBps);
    const productionTax = region?.productionTaxBps ?? (independent ? 0 : details.productionTaxBps);
    return { region, details, currency, incomeTax, productionTax };
  }

  function buildWorkerForecast(ctx) {
    const { me, rateForCompany, country, energyNow, energyMax, worked, premium, now, ownCompanies } = ctx;
    const company = activeWorkerCompany();
    if (!company) return null;
    const job = me.employment;
    const site = employmentSite(job, company);
    const isRaw = Core.isCompanyRaw(company);
    const tier = isRaw ? 'T1' : company.tier || 'T1';
    const mode = job.productionShareBps == null ? 'WAGE' : 'SHARE';
    const { threshold, scale } = Core.getFatigueParams(premium);
    const energyCostGold = state.edCostGold;
    const quoteFresh = key => state.endpointStatus[key]?.ok && now - state.endpointStatus[key].at < 180000;
    const fx = quoteFresh('fx:' + site.currency) ? state.fxByCurrency[site.currency]?.bestLocalPerGold : null;
    const exportTaxBps = me.citizenStateId === null ? 1000 : country.exportTaxBps;
    const workerShelf = mode === 'SHARE' ? Core.workerStorageRoom(me, company.produces, tier) : null;

    function productionInput(factory, location, factoryTier) {
      const raw = Core.isCompanyRaw(factory);
      const rate = location.region && rateForCompany(factory, location.region, location.details, '', {
        economySkill: me.economySkill,
        education: me.education,
        level: me.level,
        productionTaxRate: Core.bpsToRate(location.productionTax, 0)
      });
      const market = state.globalBook[`${factory.produces}:${factoryTier}`];
      return {
        worked, threshold, scale, energyCostGold, exportTaxBps,
        unitsPer10: rate?.grossPer10E,
        productionTaxBps: raw ? location.productionTax : 0,
        salePriceGold: quoteFresh('globalMarket') ? market?.bestAsk : null
      };
    }

    const args = {
      ...productionInput(company, site, tier),
      mode, storageRoom: workerShelf,
      rawCapacity: Core.toNum(job.rawUnitsCapacity, null),
      shareBps: job.productionShareBps,
      wageCenti: job.wage,
      wageSkillMultX100: job.wageSkillMultX100,
      economySkill: me.economySkill,
      employerBalance: job.employerBalance,
      incomeTaxBps: site.incomeTax,
      fxLocalPerGold: fx
    };
    const present = Boolean(me.regionId && company.regionId && me.regionId === company.regionId && !me.activeFlight);
    const locationIssue = me.activeFlight ? 'Tunggu sampai mendarat'
      : !me.regionId || !company.regionId ? 'Wilayah kerja belum terbaca' : 'Perlu berada di wilayah pabrik';
    const current = Core.calcEmploymentShift({ ...args, energy: energyNow });
    const full = Core.calcEmploymentShift({ ...args, energy: energyMax });
    const alternatives = ownCompanies.filter(factory => factory.regionId === me.regionId && !me.activeFlight)
      .map(factory => {
        const raw = Core.isCompanyRaw(factory);
        const ownTier = raw ? 'T1' : factory.tier || 'T1';
        const recipe = Core.getRawInputForProduct(factory.produces, ownTier);
        if (!raw && !recipe.standardRawChain) return null;
        const stock = Core.toNum(factory.rawStock, null);
        const outStock = Core.toNum(factory.producedStock, null);
        if ((!raw && stock == null) || outStock == null) return null;
        const location = employmentSite({}, factory);
        const outputs = Core.calcCompanyStorageCap(raw, factory.level, ownTier, factory.produces).outputCap;
        const room = Math.max(0, outputs - outStock);
        const rawCapacity = raw ? room : Math.min(room, Math.floor(stock / recipe.unitsPerOutput));
        const materialCostGold = raw ? 0 : Core.factoryInputCost(factory.produces, ownTier, state.globalBook, country, me.id);
        const result = Core.calcEmploymentShift({ ...productionInput(factory, location, ownTier),
          mode: 'OWNER', energy: energyMax, rawCapacity, materialCostGold });
        return { name: factory.name, result };
      }).filter(Boolean);
    return {
      name: company.name, item: Core.itemDisplayName(company.produces, tier), mode,
      shareBps: job.productionShareBps, currency: site.currency, incomeTaxBps: site.incomeTax,
      fx, current, full, present, locationIssue, alternatives, energyCostGold, energyMax,
      contextKnown: Boolean(site.region?.infrastructure?.indexes) &&
        (isRaw || args.rawCapacity != null) && (mode !== 'SHARE' || workerShelf != null)
    };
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


  const marketCode = item => ({ WHEAT_RAW:'GRAIN_RAW', WOOD_RAW:'TIMBER_RAW' }[item] || item);
  const isGlobalMarket = () => location.pathname.replace(/\/$/, '') === '/global-market';
  const globalMarketHref = item => '/global-market#' + marketCode(item);
  const globalMarketAnchor = () => isGlobalMarket()
    ? document.querySelector('[data-testid="gm-console"] > header')
    : null;

  function marketHolding() {
    if (!isGlobalMarket()) return null;
    const tab = document.querySelector('[data-testid^="gm-item-btn-"][aria-selected="true"]');
    const item = Core.normalizeItemType(tab?.dataset.testid.slice('gm-item-btn-'.length));
    if (!Core.convoyItems.includes(item)) return null;
    const strip = document.querySelector('[data-testid="gm-strip"]');
    const holding = Array.from(strip?.children || []).find(cell =>
      /^(milikmu|yours|you own|owned)$/i.test(cell.firstElementChild?.textContent.trim() || '')
    );
    const count = holding?.children[1]?.textContent.trim();
    if (!count || !/^\d[\d.,\s]*$/.test(count)) return null;
    return { item, qty: Number(count.replace(/\D/g, '')) };
  }

  const recentMarketHoldings = new Map();
  let lastMarketHolding = '';
  function collectMarketStock(me, stock, now) {
    const holding = marketHolding();
    lastMarketHolding = holding ? holding.item + ':' + holding.qty : '';
    if (!me.id) return;
    if (holding) recentMarketHoldings.set(holding.item, { ...holding, player: me.id, at: now });
    for (const record of recentMarketHoldings.values()) {
      if (record.player !== me.id || now - record.at >= 180000) continue;
      if (record.item === holding?.item || stock[record.item] == null) stock[record.item] = record.qty;
    }
  }

  const planKey = id => 'supply:' + id;
  function readRuthlessDashboard() {
    const dashboard = document.querySelector('[data-testid="dash-sheet"]');
    if (!dashboard) return null;
    const auto = document.querySelector('[data-testid="auto-active-WORK"]');
    const active = /tanpa ampun|ruthless/i.test(auto?.textContent || '');
    const toSeconds = clock => clock.split(':').reduce((seconds, part) => seconds * 60 + Number(part), 0);
    const ends = active ? auto.innerText.match(/\b\d{1,2}:\d{2}:\d{2}\b/)?.[0] : null;
    const refill = dashboard.querySelector('[data-testid="use-drink"]');
    const remaining = refill?.innerText.match(/\b\d{1,2}:\d{2}\b/)?.[0];
    const stock = refill?.innerText.match(/[×x]\s*([\d.,]+)/i)?.[1];
    const fatigue = dashboard.querySelector('[data-testid="fatigue-meter"]');
    const worked = fatigue?.querySelector('[role="meter"]')?.getAttribute('aria-valuenow')
      ?? fatigue?.innerText.match(/(?:hari ini|today)\s+([\d.,]+)/i)?.[1];
    const bar = dashboard.querySelector('[data-testid="energy-block"]');
    const deficit = refill?.title.match(/(?:memakai|uses?)\s+([\d.,]+)/i)?.[1];
    const energyReadout = bar?.innerText.match(/(?:^|\n)\s*(\d{1,3})\s*\/\s*(\d{1,3})(?:\s|$)/);
    const parseCount = value => value != null ? Number(value.replace(/\D/g,'')) : null;
    return {
      active,
      endsSec: ends ? toSeconds(ends) : null,
      ready: remaining ? toSeconds(remaining) : (refill && /isi|fill|ready/i.test(refill.innerText) ? 0 : null),
      stock: parseCount(stock),
      worked: parseCount(worked),
      energy: energyReadout ? Number(energyReadout[1]) : null,
      deficit: parseCount(deficit)
    };
  }

  const ruthlessReasons = {
    margin: 'Batas margin produksi',
    stock: 'Stok minuman habis',
    reserve: 'Cadangan dua bar besok',
    sleep: 'Jam tidur malam event',
    session: 'Sesi otomatis berakhir',
    reset: 'Reset harian'
  };

  function renderRuthlessStop(s) {
    if (!s.isPremium && !s.ruthlessActive) return '';
    const plan = s.ruthlessStop;
    const label = s.ruthlessActive ? 'Mode Tanpa Ampun · aktif' : 'Mode Tanpa Ampun · perkiraan jika dimulai sekarang';
    if (!plan) return `<div class="card"><div class="eyebrow">${esc(label)}</div>
      <div class="tiny">Tekan Perbarui untuk membaca stok, progres produksi, dan harga pasar.</div></div>`;
    const immediate = plan.stopMs <= s.timers.now;
    const when = formatWibClock(plan.stopMs, s.timers.now);
    return `<div class="card">
      <div class="eyebrow">${esc(label)}${s.hasOverride ? ' · simulasi' : ''}</div>
      <div class="lead">${immediate ? 'Matikan sekarang' : 'Matikan pukul ' + esc(when)}</div>
      ${pair(ruthlessReasons[plan.reason], formatWibClock(plan.limitMs, s.timers.now))}
      ${s.ruthlessBread ? pair('Ruang yang disisakan untuk roti', fmtInt(s.ruthlessBread) + ' energi') : ''}
      <div class="tiny">Estimasi memakai cooldown dan pemulihan energi saat ini, dengan jeda 5 menit sebelum batas. Setelah harga atau aktivitas berubah, tekan Perbarui.</div>
      <button type="button" id="btn-ruthless-ics">Unduh pengingat berhenti (.ics)</button>
    </div>`;
  }

  function dashboardBread() {
    const counter = document.querySelector('[data-testid="bread-today"]');
    const quota = counter?.textContent.match(/(\d+)\s*\/\s*(\d+)/);
    if (!quota) return null;
    const [, left, limit] = quota.map(Number);
    if (left > limit || limit < 1 || limit > 100) return null;
    const stock = Core.TIERS.map(tier => {
      const ration = document.querySelector('[data-testid="ration-' + tier + '"]');
      const count = ration?.title.match(/(\d[\d.,]*)\s+(?:dimiliki|owned)\b/i)?.[1]
        ?? ration?.innerText.split('\n').map(s => s.trim()).filter(Boolean)[1];
      return count && /^\d[\d.,]*$/.test(count) ? Number(count.replace(/\D/g, '')) : null;
    });
    return stock.includes(null) ? null : { stock, left, limit };
  }

  let lastBreadBadge = '';
  function readBreadSupply(playerId, now) {
    const badge = location.pathname === '/dashboard' ? dashboardBread() : null;
    const signature = JSON.stringify(badge);
    lastBreadBadge = signature;
    if (!playerId) return null;
    const key = 'bread:' + playerId;
    const saved = loadPrefs()[key];
    if (badge) {
      if (saved?.signature !== signature || now - saved.at >= 60000) {
        savePrefs({ [key]: { ...badge, signature, at: now } });
      }
      return { ...badge, cached: false };
    }
    if (saved && now - saved.at < 1800000 && Math.floor(now / 86400000) === Math.floor(saved.at / 86400000)) {
      return { ...saved, cached: true };
    }
    return null;
  }

  const eventSleepChoices = [15, 30, 45, 60, 90, 120].map(minutes => {
    const time = String(Math.floor(minutes / 60)).padStart(2, '0') + '.' + String(minutes % 60).padStart(2, '0');
    return [minutes, time];
  });

  function planEventNight(now) {
    const midnight = state.eventMidnight;
    const sleep = midnight + state.eventSleepMinutes * 60000;
    // Keep the special sleep window through the morning, then return to the regular schedule.
    return midnight && now >= midnight - 86400000 && now < midnight + 6 * 3600000 ? { midnight, sleep } : null;
  }

  function readSupply(me, now) {
    const key = planKey(me.id);
    const saved = loadPrefs()[key] || {};
    const week = Math.floor((now / 86400000 + 4) / 7);
    const cfg = { enabled:false, ...saved, week };
    if (saved.week !== week || cfg.left == null) cfg.left = 3000;
    const mode = location.pathname === '/dashboard' && [...document.querySelectorAll('[role="radio"][aria-checked="true"]')].find(x => /mingguan|weekly/i.test(x.textContent));
    if (me.id && location.pathname === '/dashboard' && mode) {
      for (const p of document.querySelectorAll('li p')) {
        if (!/energi.*perang|energy.*(?:war|battle)/i.test(p.textContent)) continue;
        const match = p.closest('li').innerText.match(/([0-9.,]+)\s*\/\s*([0-9.,]+)/);
        if (!match) continue;
        const [done, target] = match.slice(1).map(x => Number(x.replace(/\D/g,'')));
        if (target > 0 && done <= target) {
          cfg.left = target - done;
          if (cfg.left !== saved.left || saved.week !== week) savePrefs({[key]:cfg});
        }
        break;
      }
    }
    const stock = Core.readStores(me, state.convoy);
    if (location.pathname === '/convoy') {
      const current = {};
      for (const item of Core.convoyItems) {
        const link = document.querySelector('a[href$="/market#' + marketCode(item) + '"]');
        const n = link?.innerText.match(/[0-9][0-9.,]*\s*$/);
        if (n) current[item] = Number(n[0].replace(/\D/g,''));
      }
      if (me.id && Object.keys(current).length === 7) {
        cfg.seen = current;
        cfg.at = now;
        savePrefs({[key]:cfg});
        Object.assign(stock,current);
      }
    }
    collectMarketStock(me, stock, now);
    if (now - cfg.at < 1800000) {
      for (const item of Core.convoyItems) stock[item] ??= cfg.seen?.[item];
    }
    for (const item of [...Core.convoyItems,'WEAPON']) {
      if (cfg[item] != null) stock[item] = cfg[item];
    }
    return {cfg, stock};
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
    const liveWorkToday = Core.toNum(me.meta?.workEnergyToday ?? me.workEnergyToday, 0);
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
    const timers = Core.calcGameTimers(Date.now(), me.lastEnergyDrinkAt);
    const localTz = getLocalTzInfo();
    const eventNight = planEventNight(timers.now);
    const eventActive = Boolean(eventNight);
    const breadSupply = readBreadSupply(me.id, timers.now);
    const rations = breadSupply ? Core.breadRations(breadSupply.stock, breadSupply.left) : [];
    const breadPower = rations.reduce((total, value) => total + value, 0);
    const breadReady = eventActive ? Math.max(0, Math.ceil((eventNight.midnight - timers.now) / 1000)) : 0;
    const until = eventActive ? Math.floor((eventNight.sleep - timers.now) / 1000) : timers.secToReset;

    const userRegion = getRegionDetailForId(me.regionId) || me.region;
    const country = Core.playerCountry(me, userRegion, state.stateDetails);
    const rawRegion = getRegionDetailForId(rawCompany?.regionId || me.regionId) || userRegion;
    const mfgRegion = getRegionDetailForId(mfgCompany?.regionId || me.regionId) || userRegion;

    const rawStateId = rawRegion?.state?.id || me.citizenStateId || '';
    const mfgStateId = mfgRegion?.state?.id || me.citizenStateId || '';
    const userStateId = country.id;

    const rawStateDetail = state.stateDetails[rawStateId] || {};
    const mfgStateDetail = state.stateDetails[mfgStateId] || {};
    const userStateDetail = state.stateDetails[userStateId] || {};

    const liveProdTaxRate = Core.bpsToRate(
      rawRegion?.productionTaxBps ?? rawRegion?.state?.productionTaxBps ?? rawStateDetail.productionTaxBps,
      0
    );
    const liveExportTaxRate = Core.bpsToRate(country.exportTaxBps);
    const liveIncomeTaxRate = Core.bpsToRate(country.incomeTaxBps);
    const prodTaxRate =
      ov.productionTaxPct !== '' ? Math.max(0, Core.toNum(ov.productionTaxPct, 0) / 100) : liveProdTaxRate;
    const rawExportTaxRate =
      ov.exportTaxPct !== '' ? Math.max(0, Core.toNum(ov.exportTaxPct, 0) / 100) : liveExportTaxRate;
    const effectiveExportTaxRate = rawExportTaxRate;
    const effectiveImportTaxRate = country.importRate;

    function rateForCompany(company, regionObj, stateObj, levelOverride, stats = { economySkill, education, level, productionTaxRate: prodTaxRate }) {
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
      const storageCaps = Core.calcCompanyStorageCap(isRaw, compLevel, tier, company.produces);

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
          economySkill: stats.economySkill,
          education: stats.education,
          level: stats.level,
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
          productionTaxRate: stats.productionTaxRate,
          isOwner,
          productionShareRate: Core.bpsToRate(company.productionShareBps, 1)
        })
      };
    }

    const rawRate = rateForCompany(rawCompany, rawRegion, rawStateDetail, ov.rawLevel);
    const mfgRate = rateForCompany(mfgCompany, mfgRegion, mfgStateDetail, ov.mfgLevel);
    const workerForecast = buildWorkerForecast({
      me, country, rateForCompany, energyNow: liveEnergy, energyMax, worked: Core.toNum(me.meta?.workEnergyToday ?? me.workEnergyToday, NaN),
      premium: livePremium, now: timers.now, ownCompanies: [rawCompany, mfgCompany].filter(Boolean)
    });

    const rawItemType = String(
      rawCompany?.produces ||
        (mfgCompany ? Core.getRawInputForProduct(String(mfgCompany.produces || '').toUpperCase(), mfgCompany.tier).rawItem : 'IRON_RAW')
    ).toUpperCase();
    const rawSlotKey = `${rawItemType}:${String(rawCompany?.tier || 'T1').toUpperCase()}`;
    const mfgItemType = String(mfgCompany?.produces || 'WEAPON').toUpperCase();
    const mfgTier = String(mfgCompany?.tier || 'T1').toUpperCase();
    const mfgSlotKey = `${mfgItemType}:${mfgTier}`;
    const rawReq = Core.getRawInputForProduct(mfgItemType, mfgTier);
    const chainCompatible = Boolean(rawRate && mfgRate && rawReq.standardRawChain && rawItemType === rawReq.rawItem);
    const reqRawSlotKey = `${rawReq.rawItem}:T1`;

    const rawBook = state.globalBook[rawSlotKey] || state.globalBook[rawItemType] || {
      bestAsk: 0, secondAsk: 0, depth: [], avg24h: 0, units24h: 0, totalVolume: 0
    };
    const mfgBook = state.globalBook[mfgSlotKey] || {
      bestAsk: 0, secondAsk: 0, depth: [], avg24h: 0, units24h: 0, totalVolume: 0
    };
    const reqRawBook = state.globalBook[reqRawSlotKey] || state.globalBook[rawReq.rawItem] || {};
    const rawBuyPrice = Core.calcMarketQueueStrategy(reqRawBook, country, [], me.id).buyPrice;
    const rawBuyback = state.bankBuyback.prices[rawItemType] || {
      pricePerUnitGold: 0, price100Gold: 0, avg100Gold: 0
    };

    const rawPriceGold = ov.rawPriceGold !== '' ? Math.max(0, Core.toNum(ov.rawPriceGold, 0)) : rawBook.bestAsk;
    const reqRawPriceGold = rawBuyPrice;
    const mfgPriceGold = ov.mfgPriceGold !== '' ? Math.max(0, Core.toNum(ov.mfgPriceGold, 0)) : mfgBook.bestAsk;

    const remainToThreshold = Math.max(0, threshold - workEnergyToday);
    const totalAvailableEnergy = energyDrinks + liveEnergy;
    const effectiveCustomEnergy = state.customEnergyValue !== null ? state.customEnergyValue : threshold;
    const customAddEnergy = Math.max(0, effectiveCustomEnergy - workEnergyToday);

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
    const simCustom = runSim(rawRate, workEnergyToday, customAddEnergy);
    const simOneShift = runSim(rawRate, workEnergyToday, energyMax);
    const simMfgOneShift = runSim(mfgRate, workEnergyToday, energyMax);

    const chainFullCap = Core.simulateIntegratedChain({
      startEnergyToday: 0, addEnergy: threshold, shiftSize: energyMax, threshold, scale,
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
      taxesKnown: (country.exportTaxBps != null || ov.exportTaxPct !== '') &&
        (rawRegion?.productionTaxBps != null || rawRegion?.state?.productionTaxBps != null ||
         rawStateDetail.productionTaxBps != null || ov.productionTaxPct !== ''),
      importTaxRate: effectiveImportTaxRate,
      incomeTaxRate: liveIncomeTaxRate,
      rawMarketPrice: rawPriceGold,
      landedRawPrice: reqRawPriceGold,
      mfgMarketPrice: mfgPriceGold,
      rawBuybackPrice: rawBuyback.pricePerUnitGold,
      rawLocalPrice: localRawBest,
      mfgLocalPrice: localMfgBest,
      fxLocalPerGold: state.localAndFx.bestLocalPerGold,
      targetMode: 'margin',
      targetPct: state.targetPct,
      minOvertimeMarginPct: state.minOvertimeMarginPct,
      curMarginalEff,
      chainCompatible,
      threshold,
      scale
    });


    const rawProducedStock = Core.toNum(rawCompany?.producedStock, 0);
    const rawOutputCap = rawRate?.storageCaps?.outputCap || 1;
    const rawSpaceLeft = Math.max(0, rawOutputCap - rawProducedStock);
    const rawShiftsUntilFull =
      simOneShift.netUnits > 0 ? Math.floor(rawSpaceLeft / simOneShift.netUnits) : Infinity;

    const mfgRawStock = Core.toNum(mfgCompany?.rawStock, 0);
    const mfgRawCap = mfgRate?.storageCaps?.rawCap || 1;
    const mfgCraftableNow = Math.floor(mfgRawStock / rawReq.unitsPerOutput);
    const mfgRawNeededPerShift = simMfgOneShift.netUnits * rawReq.unitsPerOutput;

    // Live Primary Owned Factory EXP, exact official upgrade cost & burn, and ETA to 100% EXP
    // Tracks highest-priority owned RAW factory, or MFG factory if player only owns MFG
    const upgradeTargetCompany = [rawCompany, mfgCompany].find(c => c && (!c.ownerId || c.ownerId === me.id)) || null;
    const upgradeTargetWf = upgradeTargetCompany?.id ? state.workforceByCompanyId[upgradeTargetCompany.id] : null;
    const rawUpgradeStatus = Core.calcCompanyUpgradeStatus({
      company: upgradeTargetCompany,
      workforce: upgradeTargetWf,
      fallbackExpPerDay: rawRate ? simFullFreshCap.grossUnits || 0 : mfgRate ? runSim(mfgRate, 0, threshold).grossUnits || 0 : 0,
      nowMs: Date.now()
    });
    const effUpgradeRawGold =
      state.upgradeRawGold !== null && state.upgradeRawGold > 0
        ? state.upgradeRawGold
        : rawUpgradeStatus?.goldCost || 0;
    const effUpgradeRawBurn =
      state.upgradeRawBurn !== null && state.upgradeRawBurn > 0
        ? state.upgradeRawBurn
        : rawUpgradeStatus?.burnRawUnits || 0;

    const rawUpgrade = rawRate
      ? Core.calcUpgradeImpact({
          rateObj: rawRate,
          dailyEnergy: threshold,
          unitNetSellGold: econ.raw.netSellPrice,
          upgradeCostGold: effUpgradeRawGold,
          upgradeBurnRaw: effUpgradeRawBurn,
          rawOpportunityPrice: econ.raw.netSellPrice,
          economySkill,
          education,
          level
        })
      : null;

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
      goldenActive: timers.goldenActive,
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

    const activeTraining = getActiveTraining(me);

    // Smart sleep-aware training schedule planner (exact official duration formula)
    const userIdeology = Core.extractIdeology(userStateDetail);
    const trainingPlan = Core.calcTrainingSleepPlan({
      nowMs: Date.now(),
      tzOffsetMinutes: localTz.offsetMin,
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
      eventNight,
      targetEco: state.targetEco,
      targetEdu: state.targetEdu,
      targetStr: Math.max(strength + 50, 300),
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
    const curCode = country.currencyCode || '';
    const apiLocalBal = Core.extractLocalCurrencyFromMe(me, curCode);
    const localBalance = apiLocalBal !== null ? apiLocalBal : Core.toNum(state.domScrapedLocalBalance, 0);

    // Active global market listings evaluation (top-of-book liquid assets vs stuck undercut assets)
    const myActiveListings = state.globalMarketMine.filter(
      (o) => !o.cancelledAt && !o.expiredAt && !o.expired && Core.toNum(o.remaining ?? o.quantity, 0) > 0
    );
    let activeListingsGoldAtBest = 0;
    let activeListingsTotalGold = 0;
    for (const o of myActiveListings) {
      const qty = Core.toNum(o.remaining ?? o.quantity, 0);
      const price = Core.centiToGold(o.pricePerUnit, 0);
      const key = Core.marketSlotKey(o);
      const best = state.globalBook[key]?.bestAsk || 0;
      const netVal = Core.calcGlobalSellProceeds(qty, price, effectiveExportTaxRate).netGold;
      activeListingsTotalGold += netVal;
      if (best <= 0 || price <= best + 0.0001) {
        activeListingsGoldAtBest += netVal;
      }
    }

    const planAt = timers.now;
    const fresh = key => state.endpointStatus[key]?.ok && planAt - state.endpointStatus[key].at < 180000;
    const priceReady = Boolean(fresh('me') && fresh('companies') && fresh('convoy') && fresh('globalMarket') && me.gold != null && me.energy != null);
    const listingsKnown = Boolean(fresh('globalMine'));
    const {cfg, stock} = readSupply(me, planAt);
    const factory = {};
    const ownStock = state.companies.filter(c => me.id && c.ownerId === me.id && c.producedStock > 0);
    for (const c of ownStock) {
      if (c.produces === 'WEAPON' && c.tier !== 'T1') continue;
      const locked = state.includeFactoryUpgrade && c.id === upgradeTargetCompany?.id &&
        c.produces === rawUpgradeStatus?.burnItemType ? rawUpgradeStatus.burnRawUnits : 0;
      if (!Core.convoyItems.includes(c.produces) && c.produces !== 'WEAPON') continue;
      factory[c.produces] = (factory[c.produces] || 0) + Math.max(0,c.producedStock - locked);
    }
    const war = Core.warPlan(liveLevel, cfg.enabled ? cfg.left : 0, stock.WEAPON || 0, factory.WEAPON || 0);
    const convoyPlan = Core.convoyBudget(state.convoyLevels, state.globalBook, country, me.id, myActiveListings, stock, factory);
    const reserved = Object.fromEntries(convoyPlan.transfers.map(t => [t.item,t.qty]));
    reserved.WEAPON = war.keep;
    const stockValue = state.companies.reduce((total, c) => {
      if (!me.id || c.ownerId !== me.id || !(c.producedStock > 0)) return total;
      const price = state.globalBook[c.produces + ':' + (c.tier || 'T1')]?.bestAsk;
      if (!price) return total;
      const locked = state.includeFactoryUpgrade && c.id === upgradeTargetCompany?.id &&
        c.produces === rawUpgradeStatus?.burnItemType ? rawUpgradeStatus.burnRawUnits : 0;
      const available = Math.max(0,c.producedStock - locked);
      const held = c.tier === 'T1' || c.produces !== 'WEAPON' ? Math.min(available,reserved[c.produces] || 0) : 0;
      if (held) reserved[c.produces] -= held;
      return total + Core.calcGlobalSellProceeds(available - held, price, effectiveExportTaxRate).netGold;
    }, 0);

    let firstSale = null;
    for (const item of listingsKnown ? myActiveListings : []) {
      const key = Core.marketSlotKey(item);
      const book = state.globalBook[key];
      if (!book) continue;
      const { hours } = Core.calcMarketQueueStrategy(book, country, [item], me.id).mine[0];
      if (Number.isFinite(hours) && (!firstSale || hours < firstSale.hours))
        firstSale = { hours, name: Core.itemDisplayName(item.itemType || key.split(':')[0], item.tier) };
    }
    const stockKnown = apiDrinks != null || ov.energyDrinks !== '' || state.drinkReadAt > planAt - 180000;
    const advisor = Core.calcCashflowPricingAdvisor({
      convoy: priceReady ? convoyPlan.total : null,
      goldNow: liveGold, nextTrainCostGold: nextTrainChoice.costGold, edCostGold: 0.1,
      activeListingsGoldAtBest, activeListingsTotalGold, activeListingsCount: myActiveListings.length,
      includeFactoryUpgrade: state.includeFactoryUpgrade, rawUpgradeStatus
    });

    const quotesReady = priceReady && listingsKnown && fresh('globalPulse');
    const deals = quotesReady && advisor.balance != null && advisor.balance >= 0
      ? convoyPlan.rows.filter(r => r.deal && stock[r.item] != null) : [];
    function queueFor(key, book) {
      const mine = myActiveListings.filter(o => Core.marketSlotKey(o) === key);
      return Core.calcMarketQueueStrategy(book, country, mine, me.id);
    }

    const rawQueue = queueFor(rawSlotKey, rawBook);
    const mfgQueue = queueFor(mfgSlotKey, mfgBook);
    econ.profitLeader = econ.bestPrimary;
    econ.bestPrimary = Core.chooseSale(econ, rawQueue, mfgQueue);
    const guard = econ.overtimeGuard;
    const integrated = econ.bestPrimary === 'INTEGRATED';
    const routeStop = integrated ? guard.mfgMarginStopE : guard.rawMarginStopE;
    const marginStop = Number.isFinite(routeStop) && ['RAW_DIRECT', 'INTEGRATED'].includes(econ.bestPrimary)
      ? routeStop : 0;
    const spare = Math.max(0, marginStop - workEnergyToday);
    const simSafeMargin = runSim(rawRate, workEnergyToday, spare);
    const freeCash = Math.max(0, advisor.balance || 0);
    const limited = !listingsKnown || activeListingsTotalGold + stockValue > freeCash;
    const regionState = state.stateDetails[userRegion?.stateId || userRegion?.state?.id];
    const regen = Core.recoveryPerMinute(userRegion, regionState?.state || regionState, convoy.fieldHospitalPct);
    const plan = { stock: Math.floor(energyDrinks), capacity: energyMax, energy: liveEnergy,
      spare, timers, limited, affordable: advisor.safeEdBuyCount, regen };
    const ruthlessHud = readRuthlessDashboard();
    const ruthlessActive = Boolean(ruthlessHud?.active);
    const ruthlessBread = breadPower;
    const ruthlessWorked = ov.workEnergyToday === '' ? ruthlessHud?.worked ?? workEnergyToday : workEnergyToday;
    const ruthlessStock = ov.energyDrinks === '' ? ruthlessHud?.stock ?? energyDrinks : energyDrinks;
    const ruthlessEnergy = ruthlessActive ? ruthlessHud.energy ??
      (ruthlessHud.deficit != null && ruthlessStock >= energyMax ? Math.max(0, energyMax - ruthlessHud.deficit) : liveEnergy) : liveEnergy;
    const ruthlessReady = fresh('globalMarket') && fresh('companies') &&
      (fresh('me') || ruthlessHud?.worked != null) && (stockKnown || ruthlessHud?.stock != null) && ['RAW_DIRECT','INTEGRATED','HOLD'].includes(econ.bestPrimary);
    const ruthlessStop = ruthlessReady && (isPremium || ruthlessActive) ? Core.calcRuthlessStop({
      timers: { ...timers, secToEdReady: ruthlessHud?.ready ?? timers.secToEdReady },
      capacity: energyMax, energy: ruthlessEnergy, stock: ruthlessStock,
      spare: marginStop - ruthlessWorked,
      reserve: plan.reserveBars ? energyMax * plan.reserveBars : 0, bread: ruthlessBread,
      regen: fresh('convoy') && userRegion?.infrastructure?.indexes ? regen : Math.max(2.10,regen),
      eventSleepMs: eventNight?.sleep,
      sessionEndMs: ruthlessHud?.endsSec != null ? planAt + ruthlessHud.endsSec * 1000 : null
    }) : null;
    const drink = Core.drinkPlan({ ...plan, bread: rations, breadReady, until, eventMeals: eventActive });
    const rationEnergy = energyDrinks + (eventActive ? drink.breadEnergy : breadPower);
    const simAllEd = runSim(rawRate, workEnergyToday, rationEnergy);
    const chainAllEd = Core.simulateIntegratedChain({
      startEnergyToday: workEnergyToday, addEnergy: rationEnergy, shiftSize: energyMax, threshold, scale,
      rawRate, mfgRate, rawPerMfg: rawReq.unitsPerOutput, level
    });
    const afterReset = Core.drinkPlan({ ...plan, energy: 0, spare: marginStop, limited: false,
      timers: Core.calcGameTimers(timers.nextResetMs) });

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
      breadSupply, breadPower, eventNight,
      ruthlessStop, ruthlessActive, ruthlessBread,
      trainOptions,
      nextTrainChoice,
      advisor, convoyPlan, cfg, stock, war, deals, quotesReady, drink, afterReset, marginStop, regen, stockKnown, firstSale, listingsKnown, priceReady, stockValue,
      rawQueue, mfgQueue, workerForecast,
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
      chainCompatible,
      reqRawPriceGold,
      effectiveCustomEnergy,
      localTz,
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
        country,
        stateName: country.name || 'Negara pemain',
        currencyCode: country.currencyCode,
        prodTaxRate, rawExportTaxRate, effectiveExportTaxRate, effectiveImportTaxRate,
        displayExport: ov.exportTaxPct === '' && country.exportTaxBps == null ? null : effectiveExportTaxRate,
        displayProduction: ov.productionTaxPct === '' && rawRegion?.productionTaxBps == null &&
          rawRegion?.state?.productionTaxBps == null && rawStateDetail.productionTaxBps == null ? null : prodTaxRate,
        incomeTaxRate: liveIncomeTaxRate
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

  const STYLES = `
    :host {
      all: initial; color-scheme: dark; --base:#0b121e; --line:#263345; --sub:#a0b0c5;
      --ink:#edf2fa; --accent:#edbd64; --green:#69d8b1; --red:#ff9299;
      font: 13px/1.45 "Segoe UI",system-ui,sans-serif; color:var(--ink);
      font-variant-numeric:tabular-nums;
    }
    * { box-sizing:border-box }
    [hidden] { display:none !important }
    .visually-hidden { position:absolute; width:1px; height:1px; overflow:hidden; clip-path:inset(50%) }
    button,input,textarea,select { font:inherit; color:inherit; background:#111d2e; border:1px solid #314156; border-radius:5px; padding:6px 10px; min-width:0 }
    button,select,summary,input[type=checkbox] { cursor:pointer }
    button { font-weight:600; white-space:normal }
    button:hover,summary:hover { background:#1a293c; color:white }
    button:disabled { opacity:.6; cursor:wait }
    :focus-visible { outline:2px solid var(--accent); outline-offset:1px }
    input:not([type=checkbox]),textarea,select { width:100%; background:#080e17; min-height:34px }
    textarea { resize:vertical; min-height:90px }
    input[type=checkbox] { accent-color:var(--accent); width:17px; height:17px; flex:none }
    #launcher-wrap,#panel { position:fixed; z-index:2147483600; right:16px; bottom:88px }
    #launcher-wrap { display:flex; gap:6px; touch-action:none }
    #launcher { display:flex; align-items:center; gap:8px; padding:9px 14px; background:var(--base); box-shadow:0 3px 16px #0005; touch-action:none }
    .dot { background:var(--green); width:7px; height:7px; border-radius:50% }
    .dot.warn { background:var(--accent) }
    #panel {
      display:flex; flex-direction:column; width:min(508px,100% - 24px); height:min(748px,100dvh - 24px);
      right:12px; bottom:12px; border:1px solid #354254; background:var(--base); border-radius:10px;
      overflow:hidden; box-shadow:0 12px 42px #0006;
    }
    .hdr,.hdr-left,.hdr-actions,.foot,.card-hd,.toggle-line,.pair,.worker-line {
      display:flex; align-items:center; justify-content:space-between; gap:9px;
    }
    .hdr { padding:12px 14px 10px 9px; background:#101a29 }
    .hdr-left { min-width:0; gap:5px }
    .brand-title { font-weight:650; font-size:15px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap }
    .brand-sub { font-size:12px; color:var(--sub) }
    .hdr-actions { flex:none; gap:5px }
    .drag-handle,#btn-close,.foot button { background:none; border:0; color:var(--sub); padding:4px }
    .drag-handle { touch-action:none; cursor:grab; font-size:19px }
    .dragging { cursor:grabbing }
    #btn-close { font-size:16px }
    .timer-strip { padding:0 15px 10px; display:flex; gap:5px 16px; flex-wrap:wrap; color:var(--sub); font-size:11.5px; background:#101a29 }
    .timer-strip strong { color:var(--ink); font-weight:550 }
    .tabs { display:flex; padding:0 10px; border-block:1px solid var(--line); flex:none }
    .tab-btn { flex:1; padding:11px 3px; color:var(--sub); background:none; border:0; border-bottom:2px solid transparent; border-radius:0 }
    .tab-btn[aria-pressed=true] { color:var(--accent); border-color:currentColor }
    .body { min-height:0; flex:1; overflow:auto; overscroll-behavior:contain; padding:0 17px 12px; scrollbar-width:thin; scrollbar-color:#394962 transparent; overflow-wrap:anywhere }
    .foot { border-top:1px solid var(--line); padding:5px 14px; color:var(--sub); font-size:11.5px }
    .foot button { color:var(--ink); font-size:12px }
    .foot button:hover { color:var(--accent) }
    .card,.fold,.worker-line { padding:14px 0; border-bottom:1px solid var(--line) }
    .card:last-child,.fold:last-child { border:0 }
    .card-hd { margin-bottom:10px; flex-wrap:wrap }
    .card-title,summary { font-size:14px; font-weight:620 }
    .fold { padding:0 }
    summary { padding:12px 0; font-size:13px; list-style:none }
    summary::-webkit-details-marker { display:none }
    summary::after { content:'+'; float:right; color:var(--sub) }
    [open]>summary::after { content:'−' }
    .fold[open] { padding-bottom:12px }
    .kpi-grid { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:10px }
    .kpi-label,.kpi-sub,.tiny,.field label,.muted,.badge { color:var(--sub); font-size:12px }
    .kpi-val { font-size:17px; font-weight:600; margin:1px 0 }
    .pos,.ok,.active { color:var(--green) }
    .neg,.bad { color:var(--red) }
    .gold,.hot,.warn-txt,.warn { color:var(--accent) }
    .sky { color:#a4ceff }
    .row,.chip-row { display:flex; flex-wrap:wrap; gap:8px }
    .field { flex:1 1 125px; min-width:0; display:flex; flex-direction:column; gap:4px }
    .chip,.icon-btn { font-size:12px; padding:6px 9px }
    .chip.active,.primary { background:#253448; border-color:#445570; color:var(--ink) }
    .pair,.toggle-line { padding:5px 0 }
    .pair>span { color:var(--sub) }
    .pair strong,.worker-line>div:last-child { text-align:right }
    .worker-line { padding:10px 0; align-items:baseline }
    .worker-line>div { min-width:0; flex:1 }
    .worker-line>div:last-child { flex:1.4 }
    .callout,.strat-box { padding:9px 11px; background:#152031; margin:10px 0 }
    .lead { font-size:21px; font-weight:620; letter-spacing:-.4px; line-height:1.24; margin:4px 0 6px }
    .eyebrow { color:var(--accent); font-size:11px; text-transform:uppercase; font-weight:650; letter-spacing:.09em }
    .meter { display:block; width:100%; height:4px; margin:10px 0; background:var(--line); overflow:hidden }
    .meter i { display:block; height:100%; background:var(--accent) }
    table { border-collapse:collapse; width:100%; text-align:left; font-size:12.5px }
    td,th { padding:8px 4px; border-bottom:1px solid #1e2b3c }
    td:first-child,th:first-child { padding-left:0 }
    tr:last-child td { border:0 }
    th { font-size:11.5px; color:var(--sub); font-weight:500 }
    .r { text-align:right }
    .selected { color:var(--accent); font-weight:650 }
    .sep { height:1px; background:var(--line); margin:12px 0 }
    @media(max-width:530px) {
      #panel { right:8px; width:calc(100% - 16px); bottom:8px; height:calc(100dvh - 16px) }
      .body { padding:0 12px 12px }
      .tabs { padding:0 6px; display:grid; grid-template-columns:repeat(3,1fr) }
      .tab-btn { padding:7px 2px; font-size:12px }
      .hdr { padding:9px 8px 7px 4px }
      .timer-strip { padding:0 10px 7px; gap:3px 10px }
      .kpi-val { font-size:15px }
      .foot { padding:5px 10px }
      .brand-sub,.tiny,.kpi-sub,.kpi-label { font-size:11.5px }
      td,th { font-size:11.5px; padding:7px 2px }
    }
  `;

  function pair(label, value, tone = '') {
    return `<div class="pair"><span>${esc(label)}</span><strong class="${tone}">${esc(value)}</strong></div>`;
  }

  function meter(percent) {
    return `<div class="meter"><i style="width:${Math.max(0, Math.min(percent, 100))}%"></i></div>`;
  }

  function numberField(id, label, value, step = 1) {
    return `<div class="field"><label for="${id}">${esc(label)}</label>
      <input id="${id}" type="number" min="0" step="${step}" value="${esc(value)}"></div>`;
  }

  function selectField(id, label, items, value) {
    return `<div class="field"><label for="${id}">${esc(label)}</label><select id="${id}">
      ${items.map(([k, v]) => `<option value="${esc(k)}" ${k === value ? 'selected' : ''}>${esc(v)}</option>`).join('')}
    </select></div>`;
  }

  function factoryPicker(s) {
    const choices = list => list.map(c => [c.id, `${Core.itemDisplayName(c.produces, c.tier)} · ${c.name}`]);
    return `<div class="row">
      ${s.rawCompany ? selectField('sel-raw', 'Bahan baku', choices(s.rawList), s.rawCompany.id) : ''}
      ${s.mfgCompany ? selectField('sel-mfg', 'Barang jadi', choices(s.mfgList), s.mfgCompany.id) : ''}
    </div>`;
  }


  function renderWar(s) {
    const w = s.war;
    return '<details class="fold"><summary>Cadangan Senjata T1 · ' +
      (s.cfg.enabled ? w.produce ? 'Produksi ' + fmtInt(w.produce) : 'Cukup' : 'Nonaktif') + '</summary>' +
      '<label class="toggle-line">Sisihkan untuk misi mingguan<input type="checkbox" id="supply-enabled" ' +
      (s.cfg.enabled ? 'checked' : '') + '></label>' + (s.cfg.enabled ?
      '<div class="row">' + numberField('supply-left','Sisa energi perang',s.cfg.left,10) +
      numberField('supply-WEAPON','T1 di inventaris',s.cfg.WEAPON ?? s.stock.WEAPON ?? '') + '</div>' +
      pair('Target · ' + w.per10 + ' per 10 energi',fmtInt(w.goal) + ' T1') +
      pair('Di pabrik / sisihkan',fmtInt(w.factory) + ' / ' + fmtInt(w.keep)) +
      pair('Produksi lagi',fmtInt(w.produce) + ' T1 · ' + fmtInt(w.iron) + ' besi',w.produce ? 'warn' : 'pos') +
      pair('Boleh dijual',fmtInt(w.sell) + ' T1','pos') +
      '<div class="tiny">Buka Misi → Mingguan lalu tekan Perbarui untuk membaca sisa energi, atau isi sendiri. Awal minggu diasumsikan 3.000 energi. Inventaris kosong dianggap 0. Hapus input stok untuk kembali ke data game. Tidak termasuk senjata yang sudah ditawarkan.</div>' : '') + '</details>';
  }

  function convoyBuyAdvice(s, row) {
    if (s.deals.includes(row)) return { text: 'Beli ' + fmtInt(row.deal) + ' · ' + fmtEmas(row.dealCost), good: true };
    if (s.stock[row.item] == null) return { text: 'Cek stok' };
    if (!row.hasPrice) return { text: 'Belum ada harga' };
    if (!s.quotesReady) return { text: 'Perbarui harga' };
    if (!row.target) return { text: 'Belum ada acuan' };
    return { text: row.deal ? 'Cek kas' : 'Tunggu' };
  }

  const rawMarketOrder = ['WHEAT_RAW', 'IRON_RAW', 'OIL_RAW', 'COTTON_RAW', 'WOOD_RAW', 'COAL_RAW', 'COPPER_RAW'];
  function convoyShoppingRows(s) {
    const tabs = isGlobalMarket() ? document.querySelectorAll('[data-testid^="gm-item-btn-"]') : [];
    const itemOrder = [...tabs].map(tab => Core.normalizeItemType(tab.dataset.testid.slice('gm-item-btn-'.length)));
    const rank = new Map([...new Set([...itemOrder, ...rawMarketOrder])].map((item, index) => [item, index]));
    return s.convoyPlan.rows.slice().sort((a, b) => rank.get(a.item) - rank.get(b.item));
  }

  let marketAdvisorCollapsed = Boolean(prefs.marketAdvisorCollapsed);

  function renderGlobalMarketAdvisor(s) {
    const anchor = globalMarketAnchor();
    if (!anchor?.parentElement) return;
    const { rows, sites, transfers } = s.convoyPlan;
    let host = document.getElementById('ph-global-convoy');
    if (!host) {
      host = document.createElement('div');
      host.id = 'ph-global-convoy';
      const panel = host.attachShadow({mode: 'open'});
      panel.innerHTML = `<style>
        :host { display: block; color: #e8edf3; font: 14px/1.4 system-ui,sans-serif; }
        :host([hidden]), [hidden] { display: none; }
        section { padding: 12px 16px; border-bottom: 1px solid #37414c; background: #131d29; }
        header { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px; }
        .actions { display: flex; gap: 8px; flex-wrap: wrap; }
        h2 { margin: 0; font-size: 16px; font-weight: 650; }
        p { margin: 8px 0 0; }
        small, p { color: #aebccd; }
        ul { list-style: none; margin: 8px 0; padding: 0; }
        li { display: grid; grid-template-columns: minmax(9rem, 1fr) minmax(10rem, 1fr) minmax(8rem, auto);
          gap: 4px 16px; align-items: center; margin: 0; padding: 7px 0; border-top: 1px solid #344052; }
        li > a { font-weight: 650; }
        .deal { color: #79e0b5; }
        a { color: #f2ca80; text-underline-offset: .2em; }
        button { font: inherit; padding: 6px 10px; border: 1px solid #596c82; border-radius: 5px;
          background: #182536; color: inherit; cursor: pointer; }
        button:disabled { opacity: .7; cursor: wait; }
        @media (max-width: 550px) {
          section { padding: 10px; }
          li { grid-template-columns: minmax(0, 1fr) auto; }
          li > small { grid-row: 2; grid-column: 1 / -1; }
          li > strong { text-align: right; }
        }
      </style>
      <section aria-labelledby="market-convoy-title">
        <header>
          <h2 id="market-convoy-title">Belanja konvoi</h2>
          <div class="actions">
            <button type="button" id="ph-refresh-market">Perbarui</button>
            <button type="button" id="ph-toggle-market" aria-controls="ph-market-advice">Sembunyikan</button>
          </div>
        </header>
        <div id="ph-market-advice"></div>
      </section>`;
      panel.getElementById('ph-refresh-market').addEventListener('click', () => syncAllLive(true));
      panel.getElementById('ph-toggle-market').addEventListener('click', () => {
        marketAdvisorCollapsed = !marketAdvisorCollapsed;
        savePrefs({ marketAdvisorCollapsed });
        renderGlobalMarketAdvisor(lastSnapshot);
      });
      panel.addEventListener('click', event => {
        const link = event.target.closest('a[data-item]');
        if (!link || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        const tab = document.querySelector('[data-testid="gm-item-btn-' + link.dataset.item + '"]');
        if (!tab) return;
        event.preventDefault();
        if (tab.getAttribute('aria-selected') !== 'true') tab.click();
        requestAnimationFrame(() => {
          document.querySelector('[data-testid="gm-listings"]')?.scrollIntoView({block:'start'});
        });
      });
    }
    if (anchor.nextElementSibling !== host) anchor.after(host);
    host.hidden = s.hasData && sites.length > 0 && rows.length === 0;
    const panel = host.shadowRoot;
    const refresh = panel.getElementById('ph-refresh-market');
    const toggle = panel.getElementById('ph-toggle-market');
    toggle.setAttribute('aria-expanded', String(!marketAdvisorCollapsed));
    toggle.textContent = marketAdvisorCollapsed ? 'Tampilkan' : 'Sembunyikan';
    refresh.hidden = marketAdvisorCollapsed;
    panel.getElementById('market-convoy-title').textContent =
      marketAdvisorCollapsed && rows.length ? 'Belanja konvoi · ' + fmtInt(rows.length) + ' bahan' : 'Belanja konvoi';
    refresh.disabled = state.syncing;
    refresh.textContent = state.syncing ? 'Memuat…' : 'Perbarui';
    const content = panel.getElementById('ph-market-advice');
    content.hidden = marketAdvisorCollapsed;
    if (host.hidden) return;
    let html;
    if (!s.hasData) {
      html = '<p>Menunggu data akun. Tekan Perbarui jika daftar belum muncul.</p>';
    } else if (!sites.length) {
      html = '<p>Pilih level konvoi di Helper → Laba → Konvoi.</p>';
    } else {
      const items = convoyShoppingRows(s).map(row => {
        const advice = convoyBuyAdvice(s, row);
        const current = s.priceReady && row.firstPrice ? fmtDec(row.firstPrice, 4) : '—';
        const target = row.target ? fmtDec(row.target, 4) : '—';
        return `<li><a href="${globalMarketHref(row.item)}" data-item="${marketCode(row.item)}">
          ${esc(Core.itemDisplayName(row.item))} × ${fmtInt(row.qty)}</a>
          <small>Pasar ${current} · target ≤ ${target} emas/unit${row.missing && s.priceReady ? " · Pasar kurang " + fmtInt(row.missing) : ""}</small>
          <strong class="${advice.good ? 'deal' : ''}">${esc(advice.text)}</strong></li>`;
      }).join('');
      const factory = transfers.map(row => fmtInt(row.qty) + ' ' + Core.itemDisplayName(row.item)).join(', ');
      html = items ? '<ul>' + items + '</ul>' : '<p>Kebutuhan pasar sudah tercukupi.</p>';
      if (factory) html += '<p>Tarik dari pabrik ' + esc(factory) + '.</p>';
      if (rows.some(row => s.stock[row.item] == null)) {
        html += '<p>Jumlah dengan status Cek stok masih sementara. Buka <a href="/convoy">Konvoi</a> untuk membaca semua stok, atau pilih bahannya di pasar.</p>';
      }
      if (items) html += '<p><small>Harga termasuk pajak. Target 5% di bawah rata-rata transaksi 24 jam.</small></p>';
    }
    if (content.dataset.html !== html) {
      content.innerHTML = html;
      content.dataset.html = html;
    }
  }

  function shopping(s) {
    const c = s.convoyPlan;
    const link = item => '<a style="color:inherit;text-decoration:underline" href="' + globalMarketHref(item) + '">' +
      esc(Core.itemDisplayName(item)) + '</a>';
    const lines = convoyShoppingRows(s).map(r => {
      const { good, text: action } = convoyBuyAdvice(s, r);
      return '<div class="sep"></div><div class="pair"><strong>' + link(r.item) + ' × ' + fmtInt(r.qty) +
        '</strong><strong class="' + (good ? 'pos' : 'warn') + '">' + action + '</strong></div>' +
        '<div class="tiny">Harga ' + (r.firstPrice ? fmtDec(r.firstPrice,4) : '—') +
        ' · Target ≤ ' + (r.target ? fmtDec(r.target,4) : '—') + ' emas/unit' +
        (r.missing ? ' · Pasar kurang ' + fmtInt(r.missing) : ' · Total ' + fmtEmas(r.cost)) + '</div>';
    }).join('');
    return c.transfers.map(t => pair('Tarik dari pabrik · ' + Core.itemDisplayName(t.item),fmtInt(t.qty))).join('') +
      (lines ? '<div class="tiny">Ketuk bahan untuk buka pasar. Target 5% di bawah rata-rata transaksi 24 jam. Harga beli termasuk pajak. Saran beli hanya untuk jumlah yang memenuhi target dan kas.</div>' + lines : pair('Belanja bahan','Lengkap','pos')) +
      '<details class="fold"><summary>Stok pribadi · cek atau koreksi</summary>' +
      '<div class="tiny">Buka <a style="color:inherit" href="/convoy">Konvoi</a> dan tekan Perbarui untuk membaca gudang. ' +
      (s.cfg.at ? 'Terakhir dibaca ' + esc(new Date(s.cfg.at).toLocaleString('id-ID')) + '. ' : '') +
      'Data halaman disimpan 30 menit. Stok tidak terbaca dihitung 0 untuk anggaran. Isian manual berlaku sampai dihapus.</div>' +
      '<div class="row">' + Core.convoyItems.map(item => numberField('supply-' + item,Core.itemDisplayName(item) +
        (s.cfg[item] != null ? ' · manual' : ''),s.stock[item] ?? '')).join('') + '</div></details>';
  }

  function renderConvoy(s) {
    const c = s.convoyPlan;
    const controls = `<div class="row">${Object.entries(Core.convoyRecipes).map(([key,[label]]) =>
      selectField('cv-' + key, label, Array.from({length:11}, (_,i) => [i, i ? 'Lv ' + i : 'Tidak ikut']),
        Number(state.convoyLevels[key]) || 0)).join('')}</div>`;
    const slots = [25,50,100].filter(n => s.level >= n).length + Number(s.isPremium);
    return `<details class="fold" id="convoy-list"><summary>Konvoi · ${!c.sites.length ? 'Pilih level' : c.total == null ? 'Harga belum lengkap' : fmtEmas(c.total)}</summary>
      ${controls}
      ${c.sites.length > slots ? '<div class="tiny">Pilihan melebihi slot aktif. Anggaran mencakup semua pilihan.</div>' : ''}
      ${c.sites.map(x => pair(x.name + ' Lv ' + x.level, fmtEmas(x.fee))).join('')}
      ${c.sites.length ? pair('Buka lokasi',fmtEmas(c.fee)) + shopping(s) +
        pair('Bahan termasuk pajak impor', c.goods == null ? 'Belum lengkap' : fmtEmas(c.goods)) +
        pair('Total satu siklus', c.total == null ? 'Perbarui harga' : fmtEmas(c.total), 'gold') +
        (c.total != null ? pair('Setara per hari', fmtEmas(c.total / 7)) : '') : ''}
      <div class="tiny">Satu siklus berikutnya, meski konvoi masih aktif. Stok pribadi dan hasil pabrik setelah cadangan upgrade dikurangkan.</div>
    </details>`;
  }

  function renderBreadPlan(s) {
    const bread = s.breadSupply;
    const p = s.drink;
    const event = s.eventNight;
    const shoppingHorizon = Math.min(s.timers.nextResetMs, event?.sleep || Infinity);
    const eventEnabled = Boolean(event);
    const zone = s.localTz.label;
    const parts = bread ? bread.stock.map((count, i) => count ? fmtInt(count) + ' T' + (i + 1) : '').filter(Boolean) : [];
    const midnight = eventEnabled ? formatWibClock(event.midnight, s.timers.now) : '';
    const sleep = eventEnabled ? formatWibClock(event.sleep, s.timers.now) : '';
    return `<div class="sep"></div>
      ${pair('Stok roti', bread ? (parts.join(' · ') || '0') : 'Belum terbaca')}
      ${bread ? pair('Jatah roti tersisa', bread.left + ' / ' + bread.limit + ' roti') : ''}
      ${bread && s.breadPower ? pair('Energi roti dalam jatah', fmtInt(s.breadPower) + ' energi') : ''}
      ${bread && p.breadEnergy ? pair('Roti dalam rencana produksi', p.consumed + ' roti · hemat ' + fmtInt(p.breadEnergy) + ' minuman', 'pos') : ''}
      ${!bread || bread.cached ? '<div class="tiny"><a style="color:inherit" href="/dashboard">Buka Beranda</a> untuk membaca stok dan jatah roti' +
        (bread ? ' terbaru.' : '. Estimasi memakai minuman dan pemulihan gratis.') + '</div>' : ''}
      <label class="toggle-line">Malam event<input id="chk-night-event" type="checkbox" ${eventEnabled ? 'checked' : ''}></label>
      ${eventEnabled ? selectField('sel-event-sleep', 'Tidur malam event (' + zone + ')', eventSleepChoices, state.eventSleepMinutes) +
        '<div class="tiny">' + esc((s.timers.now < event.midnight ? 'Simpan roti sampai ' + midnight + '. ' : 'Roti untuk event sudah bisa dipakai. ') +
          'Hitungan produksi malam ini berakhir ' + formatWibClock(shoppingHorizon, s.timers.now) + '. Jadwal latihan memakai jam tidur ' + sleep + '.') + '</div>' : ''}`;
  }

  function drinkAction(s, plan, clock, safety) {
    const actions = [];
    if (s.eventNight && s.timers.now >= s.eventNight.sleep) return 'Jendela produksi malam event sudah selesai.';
    if (plan.breadEnergy) {
      actions.push('Mulai makan roti ' + (plan.firstBreadAt ? clock(plan.firstBreadAt) : 'sekarang') +
        ' setelah mengosongkan bar lewat produksi. Kerja di antara pengisian.');
    }
    if (plan.use && plan.stopAt !== plan.firstAt) {
      actions.push('Minum ' + (plan.firstAt ? clock(plan.firstAt) : 'saat siap') + ' (±' + fmtInt(plan.use) +
        '). Periksa ulang margin sebelum isi berikutnya.');
    }
    if (plan.pauseAt != null) actions.push('Jeda produksi ' + clock(plan.pauseAt) + ' untuk menyisakan energi kerja bagi roti event.');
    return (actions.join(' ') || 'Pakai energi gratis dan simpan minuman.') + safety;
  }

  function renderDrinkPlan(s) {
    const a = s.advisor, p = s.drink;
    const clock = sec => formatWibClock(s.timers.now + sec * 1000);
    const reset = formatWibClock(s.timers.nextResetMs);
    const ready = p.firstAt;
    const blocked = !s.stockKnown ? 'Cek stok di Dashboard atau isi Stok minuman di simulasi.'
      : !s.priceReady ? 'Tekan Perbarui untuk mengecek kas dan harga pasar.'
      : s.convoyPlan.total == null ? 'Harga konvoi belum lengkap. Cek rincian di Laba.'
      : state.edCostGold !== 0.1 ? 'Kembalikan biaya energi ke 0,10 di Laba untuk saran beli aktual.'
      : s.econ.bestPrimary === 'UNKNOWN' ? 'Cek pabrik dan harga jual di Laba.'
      : s.econ.bestPrimary === 'HOLD' ? 'Harga jual belum menutup biaya energi.'
      : !s.marginStop ? 'Harga sekarang belum memenuhi target margin ' + state.minOvertimeMarginPct + '% pada efisiensi penuh.'
      : s.storage.rawShiftsUntilFull < 1 ? 'Pindahkan atau olah stok agar satu giliran muat.' : '';
    const title = blocked ? 'Tunda pembelian' : p.buy ? 'Beli ' + fmtInt(p.buy) + ' minuman · ' + fmtEmas(p.buy / 10)
      : p.short ? 'Tunggu kas masuk' : 'Stok cukup sampai batas hari ini';
    const gap = Math.max(0, p.dailyDeficit / 10 - a.balance);
    const sale = s.firstSale;
    const next = p.short ? 'Setelah kas masuk' + (p.next != null ? ' · stok habis ' + clock(p.next) : '')
      : p.next != null ? 'Cek lagi ' + (p.next ? clock(p.next) : 'sekarang') : 'Cek setelah reset ' + reset;
    const showReset = s.stockKnown && s.priceReady && s.convoyPlan.total != null && state.edCostGold === 0.1 &&
      s.afterReset.need > 0 && (!p.need || p.stopAt === ready);
    const refill = showReset ? s.afterReset : p;
    const deficit = refill.dailyDeficit;
    const quote = qty => fmtInt(qty) + ' · ' + fmtEmas(qty / 10);
    const safety = p.stopAt == null ? '' : ' Berhenti sebelum ' + clock(p.stopAt) + ' agar isi otomatis tidak melewati batas margin.';
    return `<div class="card"><div class="eyebrow">Rencana energi${s.hasOverride ? ' · simulasi' : ''}</div>
      <strong class="gold">${esc(title)}</strong>
      ${s.stockKnown ? pair('Stok minuman', fmtInt(s.energyDrinks)) : ''}
      ${showReset || !blocked ? pair(showReset ? 'Kebutuhan bersih besok' : 'Kebutuhan bersih hari ini',
        deficit ? quote(deficit) : 'Stok cukup') : ''}
      ${showReset ? pair('Bisa dibeli dari kas saat ini', quote(refill.buy)) : ''}
      ${!blocked && p.short && gap > 0 ? pair('Tambahan kas hingga batas hari ini', fmtEmas(gap), 'warn') : ''}
      ${pair('Kas setelah cadangan', a.balance == null ? '—' : fmtEmas(a.balance), a.balance < 0 ? 'neg' : '')}
      ${pair('Dagangan belum cair', s.listingsKnown ? fmtEmas(a.listed) : 'Belum terbaca')}
      ${!blocked ? pair('Kebutuhan sebelum dikurangi stok', fmtInt(p.need)) + pair('Beli berikutnya', next) : ''}
      ${s.stockValue > 0 && p.limited ? pair('Stok hasil pabrik', fmtEmas(s.stockValue)) : ''}
      <div class="tiny">${esc(blocked || drinkAction(s, p, clock, safety))}</div>
      ${!blocked && p.short && gap > a.listed && s.listingsKnown ? pair('Masih kurang jika semua laku', fmtEmas(gap - a.listed), 'warn') : ''}
      ${sale && (p.short || p.limited) ? pair('Antrean terpendek · ' + sale.name, sale.hours > 0 ? '±' + fmtDur(sale.hours * 3600) + ' sebelum giliran' : 'Di depan antrean') : ''}
      <div class="tiny">${showReset || !blocked ? 'Estimasi ' + fmtDec(s.regen, 2) + ' energi/menit sebelum jam emas. ' : ''}${s.timers.goldenActive ? 'Jam emas aktif, utamakan energi gratis.' : ''}</div>
      <button data-jump-tab="profit">Cek kas dan konvoi</button>
      ${renderBreadPlan(s)}</div>`;
  }

  function renderWorkerForecast(job) {
    if (!job) return '';
    const wage = job.mode === 'WAGE';
    const money = centi => centi == null ? 'Belum tersedia' : fmtDec(centi / 100) + (job.currency ? ' ' + job.currency : '');
    const displayBlock = {
      ENERGY: 'Energi belum cukup untuk membuat 1 unit',
      MATERIAL: 'Bahan pabrik habis',
      STORAGE: 'Gudang barangmu penuh',
      BALANCE: 'Saldo pemberi kerja tidak cukup',
      DATA: 'Data produksi atau kontrak belum lengkap'
    };
    function shiftLine(label, shift) {
      if (shift.blocked) return pair(label, displayBlock[shift.blocked], 'warn');
      const paid = wage ? money(shift.netCenti) : fmtInt(shift.netUnits) + ' ' + job.item;
      return pair(label, paid) + pair('Energi terpakai', fmtInt(shift.actualEnergy) + ' · efektif ' + fmtDec(shift.effectiveCenti / 100));
    }
    const estimate = job.full;
    const worth = estimate.blocked || estimate.valueGold == null ? '' :
      pair('Nilai bersih setara emas', '≈ ' + fmtEmas(estimate.valueGold)) +
      pair('Setelah biaya minuman', '≈ ' + fmtEmas(estimate.profitGold), estimate.profitGold < 0 ? 'neg' : 'pos');
    const base = wage && estimate.rateCenti != null
      ? pair('Tarif / 10 energi efektif', money(estimate.rateCenti) + ' · bonus Ekonomi ' + money(estimate.bonusCenti))
      : '';
    const breakdown = wage && !estimate.blocked
      ? pair('Gaji kotor · pajak', money(estimate.grossCenti) + ' · ' + money(estimate.taxCenti))
      : !wage && !estimate.blocked ? pair('Produksi kotor', fmtInt(estimate.grossUnits) + ' ' + job.item) : '';
    const options = [{ name: job.name + ' (pekerja)', result: estimate }, ...job.alternatives]
      .filter(({ result }) => result.profitGold != null && result.actualEnergy > 0);
    const sameBasis = job.present && job.contextKnown && options.length > 1 && options[0].result === estimate;
    const compare = sameBasis ? '<div class="sep"></div><strong>Laba per 100 energi</strong>' +
      options.map(({ name, result }) => {
        const profit = result.profitGold * 100 / result.actualEnergy;
        return pair(name, '≈ ' + fmtEmas(profit), profit < 0 ? 'neg' : 'pos');
      }).join('') : '';
    return `<div class="card">
      <div class="card-hd"><strong>Kerja di pabrik orang lain</strong>
        <span>${wage ? 'Gaji mata uang' : 'Bagi hasil ' + fmtPct(Core.bpsToRate(job.shareBps), 1)}</span></div>
      <strong>${esc(job.name)}</strong>
      ${job.present ? shiftLine('Giliran dengan energi saat ini', job.current) :
        pair('Giliran saat ini', job.locationIssue, 'warn')}
      <details class="fold"><summary>Estimasi bar penuh · ${fmtInt(job.energyMax)} energi</summary>
        ${shiftLine('Bagian pekerja', estimate)}${base}${breakdown}${worth}
        ${wage ? pair('Kurs beli emas', job.fx > 0 ? fmtDec(job.fx, 4) + ' ' + job.currency + ' / Emas' : 'Belum tersedia') : ''}
        ${compare}
        <div class="tiny">${wage ? 'Kurs memakai penawaran jual emas termurah. Emas ditukar per lot utuh.' :
          'Barang dinilai dengan harga jual pasar global saat ini, setelah pajak ekspor.'}
          Biaya minuman diasumsikan ${fmtEmas(job.energyCostGold)} per energi. Untuk pabrik olahan sendiri, biaya bahan ikut dihitung.</div>
        ${!job.contextKnown ? '<div class="tiny">Data bonus wilayah, batas bahan, atau kapasitas gudang belum lengkap. Hasil dapat berubah.</div>' : ''}
      </details>
    </div>`;
  }

  function renderProdTab(s) {
    const { sims, storage, rawUpgradeStatus: up, rawUpgrade: gain } = s;
    const raw = Core.itemDisplayName(s.rawItemType);
    const product = Core.itemDisplayName(s.mfgItemType, s.mfgTier);
    const stop = s.marginStop;
    const spare = Math.max(0, Math.floor(stop - s.workEnergyToday));
    const line = (name, sim) => `<tr><td>${esc(name)}</td><td class="r">${fmtInt(sim.addEnergy)}</td>
      <td class="r">${fmtInt(sim.netUnits)}</td><td class="r">${fmtInt(sim.workXp)}</td></tr>`;
    return `<div class="card">
      <div class="eyebrow">Kerja hari ini</div>
      <div class="lead">${s.remainToThreshold > 0 ? `${fmtInt(s.remainToThreshold)} energi sebelum lembur`
        : `Lembur ${fmtInt(s.workEnergyToday - s.threshold)} energi`}</div>
      ${meter(s.workEnergyToday / s.threshold * 100)}
      <div class="pair tiny"><span>${fmtInt(s.workEnergyToday)} / ${fmtInt(s.threshold)} energi</span>
        <span>Efisiensi ${fmtPct(s.curMarginalEff)} · ${s.stockKnown ? fmtInt(s.energyDrinks) : '—'} minuman</span></div>
      ${s.rawRate && s.econ.bestPrimary !== 'UNKNOWN' ? pair(`Sisa pada margin ≥ ${state.minOvertimeMarginPct}%`, `${fmtInt(spare)} energi`, spare ? 'pos' : 'warn') : ''}
      ${s.rawRate ? pair(`${raw} per giliran penuh`, `${fmtInt(sims.oneShift.netUnits)} unit`) : ''}
      ${s.mfgRate ? pair(`${product} per giliran penuh`, `${fmtInt(sims.mfgOneShift.netUnits)} unit`) : ''}
      </div>
      ${renderWorkerForecast(s.workerForecast)}
      ${s.rawRate || s.mfgRate ? renderRuthlessStop(s) + renderDrinkPlan(s) : ''}
      ${renderWar(s)}
      <div class="card">
        ${factoryPicker(s)}
        ${!s.rawRate && !s.mfgRate ? 'Belum ada data pabrik.' : ''}
        ${s.rawRate ? `${pair('Gudang ' + raw, `${fmtInt(storage.rawProducedStock)} / ${fmtInt(storage.rawOutputCap)}`)}
          ${pair('Giliran penuh yang masih muat', fmtInt(storage.rawShiftsUntilFull), storage.rawShiftsUntilFull < 1 ? 'neg' : '')}` : ''}
        ${s.mfgRate && s.rawReq.standardRawChain ? `${pair('Bahan di pabrik', `${fmtInt(storage.mfgRawStock)} / ${fmtInt(storage.mfgRawCap)}`)}
          ${pair('Bisa dibuat sekarang', `${fmtInt(storage.mfgCraftableNow)} ${product}`)}` : ''}
        <div class="chip-row"><button data-jump-tab="profit">Bandingkan laba</button><button data-jump-tab="workers">Lihat pekerja</button></div>
      </div>
      ${s.rawRate ? `<details class="fold"><summary>Produksi ${esc(raw)} dan lembur</summary>
        <div class="row">${numberField('inp-ed-val', 'Target energi hari ini', s.effectiveCustomEnergy)}
          ${numberField('inp-ed-stock', 'Stok minuman', s.energyDrinks)}
          ${numberField('inp-min-ot-margin', 'Margin minimum (%)', state.minOvertimeMarginPct)}</div>
        <table><thead><tr><th>Periode</th><th class="r">Energi</th><th class="r">Unit bersih</th><th class="r">XP</th></tr></thead>
          <tbody>${line('Satu giliran', sims.oneShift)}${line('Sisa normal', sims.remainToCap)}
          ${line('Sehari penuh', sims.fullFreshCap)}${line('Minuman + roti', sims.allEd)}
          ${line('Sampai target', sims.custom)}${line('Sisa energi pada margin ≥ ' + state.minOvertimeMarginPct + '%', sims.safeMargin)}</tbody></table>
        <div class="tiny">${s.marginStop ? 'Batas harian untuk ' + esc(s.econ.bestPrimary === 'INTEGRATED' ? product : raw) + ' sekitar ' + fmtInt(s.marginStop) + ' energi.' : 'Belum ada tambahan energi yang memenuhi target pada harga saat ini.'}</div>
        <div class="tiny">Pajak produksi ${fmtPct(s.taxes.prodTaxRate, 2)} · ${fmtInt(sims.custom.lostToOvertime)} unit hilang akibat lembur pada target ini.</div>
        ${s.chainCompatible ? pair('Jika diolah sehari penuh', `${fmtInt(sims.chainFullCap.mfgProduced)} ${product}`) +
          pair('Energi bahan / olahan', `${fmtInt(sims.chainFullCap.rawEnergy)} / ${fmtInt(sims.chainFullCap.mfgEnergy)}`) +
          pair('Jika minuman dan roti dipakai', `${fmtInt(sims.chainAllEd.mfgProduced)} ${product}`) : ''}
        ${pair('Faktor keahlian / industri', `×${fmtDec(s.rawRate.mSkill)} / ×${fmtDec(s.rawRate.mIndustry)}`)}
        ${pair('Faktor wilayah / pabrik', `×${fmtDec(s.rawRate.regionResMult)} / ×${fmtDec(s.rawRate.mCompany)}`)}
      </details>` : ''}
      ${up ? `<details class="fold"><summary>Naik ke level ${up.nextLevel} · ${fmtDec(up.expPct, 1)}% EXP</summary>
        <strong>${esc(up.companyName)}</strong>${meter(up.expPct)}
        ${pair('EXP', `${fmtInt(up.expCurrent)} / ${fmtInt(up.expNeed)}`)}
        ${pair('Perkiraan siap', up.isReadyNow ? 'Sekarang' : up.etaMs ? formatWibClock(up.etaMs) : '—')}
        ${pair('Biaya', `${fmtEmas(up.goldCost, 0)} + ${fmtInt(up.burnRawUnits)} ${up.burnItemName}`)}
        ${pair('Kekurangan di gudang', `${fmtInt(up.burnStockShortfall)} unit`)}
        ${gain ? `${pair('Tambahan per hari', `${fmtInt(gain.extraUnitsPerDay)} unit · ${fmtEmas(gain.extraGoldPerDay)}`)}
          ${pair('Balik modal', Number.isFinite(gain.paybackDays) ? fmtDec(gain.paybackDays, 1) + ' hari' : '—')}
          <div class="row">${numberField('inp-up-raw-g', 'Simulasi emas', s.effUpgradeRawGold)}${numberField('inp-up-raw-b', 'Simulasi bahan', s.effUpgradeRawBurn)}</div>
          <div class="tiny">Simulasi hanya untuk balik modal. Cadangan memakai biaya level berikutnya.</div>` : ''}
      </details>` : ''}`;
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
    const info = getLocalTzInfo();
    const d = new Date(ms + info.offsetMin * 60000);
    const hh = String(d.getUTCHours()).padStart(2, '0');
    const mm = String(d.getUTCMinutes()).padStart(2, '0');
    return `${hh}.${mm}`;
  }

  function renderTrainingSleepCard(s) {
    const tp = s.trainingPlan;
    if (!tp || !tp.bestPlan) return '';
    const bp = tp.bestPlan;
    const tzLbl = s.localTz?.label || getLocalTzInfo().label;
    const disc = tp.discountSummary || { totalDisc: 0, regionDisc: 0, convoyDisc: 0, premDisc: 0, libDisc: 0 };
    const idleMin = bp.sleepIdleMin;
    const effCls = idleMin <= 60 ? 'ok' : idleMin <= 135 ? 'warn' : 'bad';
    const first = bp.firstStep;
    const night = bp.overnightStep;

    const timelineRows = bp.steps
      .map((st, idx) => {
        const tag = st.isOvernight
          ? '<span class="badge info" style="padding:1px 6px;font-size:10px;">Tidur</span>'
          : idx === 0
          ? '<span class="badge ok" style="padding:1px 6px;font-size:10px;">Pertama</span>'
          : '<span class="tiny">Siang</span>';
        return `
          <tr>
            <td class="num" style="white-space:nowrap;"><strong>${fmtWibHm(st.startMs)} → ${fmtWibHm(st.endMs)}</strong></td>
            <td><strong>${esc(st.label)} Lv ${st.targetLv}</strong><div class="tiny">${fmtHmDuration(st.durationSec)} · ${fmtInt(st.costGold)} Emas</div></td>
            <td class="r">${tag}</td>
          </tr>`;
      })
      .join('');
    const durListHtml = ['strength', 'economy', 'education']
      .map((k) => {
        const d = tp.statDurations[k];
        return `<span><strong>${esc(d.label)} Lv ${d.nextLv}:</strong> ${fmtHmDuration(d.durationSec)} (${fmtInt(d.costGold)} Emas)</span>`;
      })
      .join(' · ');

    return `
      <div class="card">
        <div class="card-hd">
          <span class="card-title">Jadwal latihan · ${esc(tzLbl)}</span>
          <span class="badge ${effCls} num">Efisiensi ${fmtDec(bp.efficiencyPct, 0)}%</span>
        </div>
        ${s.eventNight ? pair('Malam event · jam tidur', formatWibClock(s.eventNight.sleep)) : ''}
        ${s.activeTraining ? pair('Sedang latihan', `${s.activeTraining.label} · selesai ${formatWibClock(s.activeTraining.endsAtMs)}`) : ''}
        <div class="kpi-grid" style="margin-bottom:8px;">
          <div class="kpi">
            <div class="kpi-label">Berikutnya</div>
            <div class="kpi-val" style="font-size:13px;">${esc(first.label)} ${first.targetLv}</div>
            <div class="kpi-sub num">${fmtWibHm(first.startMs)} ${esc(tzLbl)} · ${fmtHmDuration(first.durationSec)}</div>
          </div>
          <div class="kpi">
            <div class="kpi-label">${bp.reachedSleep ? `Slot Tidur (${fmtWibHm(tp.sleepStartMs)})` : 'Akhir Rangkaian'}</div>
            <div class="kpi-val sky" style="font-size:13px;">${esc(night.label)} ${night.targetLv}</div>
            <div class="kpi-sub num">${fmtWibHm(night.startMs)} → ${fmtWibHm(night.endMs)}</div>
          </div>
          <div class="kpi">
            <div class="kpi-label">${bp.reachedSleep ? 'Idle Tidur' : 'Total Biaya'}</div>
            <div class="kpi-val num ${effCls === 'ok' ? 'pos' : effCls === 'warn' ? 'warn-txt' : 'neg'}">${bp.reachedSleep ? (idleMin === 0 ? '0 mnt' : fmtHmDuration(idleMin * 60)) : `${fmtInt(bp.totalGold)} Emas`}</div>
            <div class="kpi-sub">${bp.reachedSleep ? `Total ${fmtInt(bp.totalGold)} Emas` : `${bp.steps.length} sesi cepat`}</div>
          </div>
        </div>
        <table>
          <thead>
            <tr><th>Jam ${esc(tzLbl)}</th><th>Urutan Latihan Terbaik</th><th class="r">Sesi</th></tr>
          </thead>
          <tbody>${timelineRows}</tbody>
        </table>
        <div class="chip-row" style="margin-top:8px;">
          <button type="button" class="chip" id="btn-export-ics" title="Unduh jadwal ke aplikasi Kalender HP / Google Calendar (alarm tepat waktu selesai)">Simpan ke Kalender (.ics)</button>
          <button type="button" class="chip ${state.trainNotifyEnabled ? 'active' : ''}" id="btn-toggle-train-notif" title="Bunyi & notifikasi browser saat tab terbuka tepat ketika latihan selesai">Pengingat Tab: ${state.trainNotifyEnabled ? 'Aktif' : 'Mati'}</button>
          <button type="button" class="chip" id="btn-test-chime" title="Tes suara pengingat (menggunakan volume Media)">Tes Bunyi</button>
        </div>
        <details class="fold" style="margin-top:8px;">
          <summary>Atur Jam Tidur (${esc(state.sleepTime)}–${esc(state.wakeTime)} ${esc(tzLbl)}) &amp; Target Stat</summary>
          <div class="row" style="margin-bottom:7px;">
            <div class="field">
              <label for="inp-sleep-time">Jam Tidur (${esc(tzLbl)})</label>
              <input id="inp-sleep-time" type="time" value="${esc(state.sleepTime)}">
            </div>
            <div class="field">
              <label for="inp-wake-time">Jam Bangun (${esc(tzLbl)})</label>
              <input id="inp-wake-time" type="time" value="${esc(state.wakeTime)}">
            </div>
          </div>
          <div class="row" style="margin-bottom:7px;">
            <div class="field">
              <label for="inp-target-eco">Target Ekonomi (kosong = otomatis)</label>
              <input id="inp-target-eco" type="number" min="1" max="999" placeholder="Auto (${fmtInt(tp.resolvedTargetEco)})" value="${state.targetEco !== null ? esc(state.targetEco) : ''}">
            </div>
            <div class="field">
              <label for="inp-target-edu">Target Pendidikan (kosong = otomatis)</label>
              <input id="inp-target-edu" type="number" min="1" max="999" placeholder="Auto (${fmtInt(tp.resolvedTargetEdu)})" value="${state.targetEdu !== null ? esc(state.targetEdu) : ''}">
            </div>
          </div>
          <div class="row" style="margin-bottom:7px;">
            <div class="field">
              <label for="sel-day-focus">Prioritas Latihan Siang</label>
              <select id="sel-day-focus">
                <option value="auto" ${state.trainDayFocus === 'auto' ? 'selected' : ''}>Seimbang (Ekonomi ke target + Kekuatan)</option>
                <option value="strength_first" ${state.trainDayFocus === 'strength_first' ? 'selected' : ''}>Fokus Kekuatan (Tempur / Merc)</option>
                <option value="economy_first" ${state.trainDayFocus === 'economy_first' ? 'selected' : ''}>Fokus Ekonomi (Produksi Pabrik)</option>
                <option value="education_first" ${state.trainDayFocus === 'education_first' ? 'selected' : ''}>Fokus Pendidikan (Percepat Latihan)</option>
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
    if (h === 0) return 'Terdepan';
    if (h < 1) return `~${Math.max(1, Math.round(h * 60))} mnt`;
    if (h < 24) return `~${fmtDec(h, 1)} jam`;
    return `~${fmtDec(h / 24, 1)} hari`;
  }

  function saleAdvice(s) {
    const raw = Core.itemDisplayName(s.rawItemType);
    const product = Core.itemDisplayName(s.mfgItemType, s.mfgTier);
    const { bestPrimary, integrated } = s.econ;
    if (bestPrimary === 'UNKNOWN') return ['Belum bisa dibandingkan', 'Periksa pilihan pabrik, harga pasar dan data pajak.'];
    if (bestPrimary === 'HOLD') return ['Tahan dulu', 'Harga saat ini belum memberikan laba setelah biaya dan pajak.'];
    const process = bestPrimary === 'INTEGRATED';
    const title = process ? `Olah jadi ${product}` : `Jual ${raw}`;
    if (!s.chainCompatible) return [title, 'Hanya bahan baku yang dihitung. Pilih pabrik olahan yang sesuai untuk membandingkan.'];
    const gap = Math.abs(integrated.deltaVsRawPer1E * 1000);
    if (bestPrimary !== s.econ.profitLeader) {
      const [fast, slow] = process ? [s.mfgQueue, s.rawQueue] : [s.rawQueue, s.mfgQueue];
      return [title, `Antrean ${fmtWaitHrs(fast.hours)} vs ${fmtWaitHrs(slow.hours)}. Lebih cepat cair dengan laba ${fmtEmas(gap)} lebih rendah per 1.000 energi.`];
    }
    return [title, gap < 0.005 ? 'Laba setara. Jual langsung menghemat satu tahap.'
      : `Lebih untung ${fmtEmas(gap)} per 1.000 energi dibanding ${process ? 'menjual ' + raw : 'mengolah menjadi ' + product}.`];
  }

  function renderProfitTab(s) {
    const { raw, integrated, marketCraft, bestPrimary } = s.econ;
    const [title, reason] = saleAdvice(s);
    const rawName = Core.itemDisplayName(s.rawItemType);
    const product = Core.itemDisplayName(s.mfgItemType, s.mfgTier);
    const a = s.advisor;
    const tx = s.taxes;
    const options = [['auto', 'Ikuti jadwal'], ...Object.entries(s.trainOptions).map(([key, t]) => [key, `${t.label} Lv ${t.nextLv}`])];
    const routes = [];
    if (s.rawRate && bestPrimary !== 'UNKNOWN') routes.push([rawName, raw, 'RAW_DIRECT']);
    if (s.chainCompatible && bestPrimary !== 'UNKNOWN') routes.push([product, integrated, 'INTEGRATED']);
    const prices = routes.map(([name, r, key]) => {
      const profit = r.marketPrice > 0 ? r.profitPer1E * 1000 : NaN;
      return `<tr><td class="${bestPrimary === key ? 'selected' : ''}">${esc(name)}</td>
        <td class="r">${fmtDec(r.marketPrice || NaN)}</td><td class="r">${fmtDec(r.rec.breakEven)}</td>
        <td class="r ${profit < 0 ? 'neg' : profit > 0 ? 'pos' : ''}">${fmtDec(profit)}</td></tr>`;
    }).join('');
    function queueRow(name, q) {
      return `<tr><td>${esc(name)}</td><td class="r">${fmtInt(q.front)}</td>
        <td class="r">${fmtInt(q.units24h || NaN)}</td><td class="r">${fmtWaitHrs(q.hours)}</td></tr>
        ${q.mine.map(o => `<tr><td colspan="4" class="tiny">Milikmu di ${fmtEmas(o.price)} · ${fmtInt(o.ahead)} unit di depan · ${fmtWaitHrs(o.hours)}</td></tr>`).join('')}`;
    }
    return `${renderWorkerForecast(s.workerForecast)}<div class="card">
        <div class="eyebrow">Pasar global</div>
        <div class="lead">${esc(title)}</div><div>${esc(reason)}</div>
        ${s.cfg.enabled ? pair('T1 di luar cadangan perang',fmtInt(s.war.sell) + ' boleh dijual') : ''}
        ${prices ? `<table><thead><tr><th>Produk</th><th class="r">Harga</th><th class="r">Impas</th><th class="r">Laba / 1.000 E</th></tr></thead>
          <tbody>${prices}</tbody></table>
          <div class="tiny">Dalam emas, pada efisiensi penuh. Sudah termasuk energi ${fmtDec(state.edCostGold)} per unit dan pajak.</div>` : ''}
      </div>
      <div class="card">
        <div class="card-hd"><strong>Pajak · ${esc(tx.stateName)}</strong>
          <span>Impor <strong class="gold">${tx.effectiveImportTaxRate == null ? 'belum tersedia' : fmtPct(tx.effectiveImportTaxRate, 2)}</strong></span>
        </div>
        <div class="tiny">Ekspor ${fmtPct(tx.displayExport, 2)} · Produksi bahan ${fmtPct(tx.displayProduction, 2)} · Tarif impor mengikuti kewarganegaraan.</div>
      </div>
      <div class="card">
        <div class="card-hd"><strong>Antrean pasar</strong>
          <button id="ph-open-contract">Beli via kontrak</button></div>
        <table><thead><tr><th>Produk</th><th class="r">Unit terdepan</th><th class="r">Terjual 24 j</th><th class="r">Waktu</th></tr></thead>
          <tbody>${s.rawRate ? queueRow(rawName, s.rawQueue) : ''}${s.mfgRate ? queueRow(product, s.mfgQueue) : ''}</tbody></table>
        <div class="tiny">Waktu untuk menyerap stok termurah dari negaramu, berdasarkan volume global 24 jam. Urutan mengikuti harga setelah pajak dan pembebasan per penawaran.</div>
      </div>
      <details class="fold"><summary>Biaya, target harga dan pilihan pabrik</summary>
        ${factoryPicker(s)}
        <div class="row" style="margin-top:8px">${numberField('inp-ed-cost', 'Emas per energi', state.edCostGold, 0.01)}
          ${numberField('inp-margin', 'Target margin (%)', state.targetPct)}</div>
        ${routes.map(([name,r]) => pair(name + ' · modal / harga target', `${fmtDec(r.hppPerUnit, 4)} / ${fmtEmas(r.rec.targetPrice)}`)
          + pair('Margin / ROI', r.marketPrice ? `${fmtDec(r.marginPct, 1)}% / ${fmtDec(r.roiPct, 1)}%` : '—')
          + (r.localGoldEq ? pair('Harga lokal bersih', fmtEmas(r.localGoldEq, 4)) : '')).join('')}
        ${s.rawRate && raw.buybackPrice ? pair('Pembelian bank per unit', fmtEmas(raw.buybackPrice, 4)) : ''}
        ${s.mfgRate && s.rawReq.standardRawChain ? `<div class="sep"></div>
          <strong>Jika bahan dibeli di pasar</strong>
          ${pair(`${s.rawReq.unitsPerOutput} ${Core.itemDisplayName(s.rawReq.rawItem)} setelah pajak`, fmtEmas(marketCraft.marketRawBuyCost, 4))}
          ${pair(`Laba per ${product}`, s.mfgPriceGold ? fmtSignedEmas(marketCraft.profitPerUnit, 4) : '—')}` : ''}
      </details>
      ${renderConvoy(s)}
      <details class="fold"><summary>Kas setelah cadangan · ${a.balance == null ? '—' : fmtEmas(a.balance)}</summary>
        ${selectField('sel-next-train', 'Latihan berikutnya', options, state.nextTrainTargetStat)}
        ${pair('Saldo emas', fmtEmas(s.liveGold))}
        ${pair('Latihan ' + s.nextTrainChoice.label, fmtEmas(s.nextTrainChoice.costGold))}
        <label class="toggle-line">Cadangkan biaya naik level pabrik<input id="chk-inc-upgrade" type="checkbox" ${state.includeFactoryUpgrade ? 'checked' : ''}></label>
        ${pair('Cadangan pabrik', fmtEmas(a.reserve))}
        ${state.includeFactoryUpgrade && s.rawUpgradeStatus ? pair(s.rawUpgradeStatus.companyName + ' → Lv ' + s.rawUpgradeStatus.nextLevel,
          fmtInt(s.rawUpgradeStatus.burnRawUnits) + ' ' + s.rawUpgradeStatus.burnItemName) +
          '<div class="tiny">Emas penuh untuk satu kenaikan level. Bahan disiapkan terpisah. Biaya pembelian bahan tambahan belum dipotong.</div>' : ''}
        ${pair('Cadangan konvoi', s.convoyPlan.total == null ? 'Belum lengkap' : fmtEmas(s.convoyPlan.total))}
        ${a.balance == null ? 'Perbarui harga sebelum belanja.' : pair(a.balance < 0 ? 'Kekurangan' : 'Sisa kas', fmtEmas(Math.abs(a.balance)), a.balance < 0 ? 'neg' : 'pos')}
        ${pair('Batas beli minuman · 0,10 emas', a.safeEdBuyCount == null ? '—' : fmtInt(a.safeEdBuyCount))}
        ${pair(`${a.count} penawaran aktif (belum cair)`, fmtEmas(a.listed))}
        ${pair('Di harga terendah', fmtEmas(a.atBest))}
        ${pair('Output pabrik yang bisa dinilai', fmtEmas(s.stockValue))}
        ${s.listingsKnown ? pair('Emas + dagangan + output', fmtEmas(s.liveGold + a.listed + s.stockValue)) : 'Data dagangan belum lengkap.'}
        <div class="tiny">Output pabrik milikmu dinilai pada harga jual terendah setelah pajak, di luar cadangan upgrade, konvoi dan perang. Hanya emas tunai yang dipakai untuk belanja.</div>
        ${s.listingsKnown && a.balance != null ? pair('Jika penawaran laku, setelah cadangan', fmtEmas(a.balance + a.listed)) : ''}
        ${tx.currencyCode ? pair('Saldo lokal', `${fmtDec(s.localBalance)} ${tx.currencyCode}`) : ''}
      </details>`;
  }

  function renderWorkersTab(s) {
    const companies = [...s.rawList, ...s.mfgList];
    if (!companies.length) return '<div class="card">Belum ada data pabrik.</div>';
    const id = companies.find(c => c.id === state.selectedWorkforceCompanyId)?.id || pageCompanyId() || companies[0].id;
    const info = buildWorkforceSummaryForCompany(id, s);
    const picker = `<div class="card row">
      ${selectField('sel-wf-comp', 'Pabrik', companies.map(c => [c.id, c.name]), id)}
      ${selectField('sel-wf-fx', 'Kurs upah', [['fx_sell','Jual emas'],['fx_buy','Beli emas'],['mint','Bank']], state.wageFxMode)}
    </div>`;
    if (!info) return picker + '<div class="card">Data pekerja belum tersedia. Buka perusahaan atau tekan Perbarui.</div>';
    const a = info.analysis;
    const rows = a.rows.filter(r => r.mode !== 'OWNER').sort((x, y) =>
      (Number.isFinite(x.profitGold) ? x.profitGold : Infinity) - (Number.isFinite(y.profitGold) ? y.profitGold : Infinity));
    return picker + `<div class="card">
        <strong>${rows.length ? esc(workerSummary(a)) : 'Belum ada pekerja'}</strong>
        <div class="tiny">${esc(workforceBasis(info))}</div>
        <details><summary>Cara menghitung</summary>
          <div class="tiny">Bagian perusahaan dinilai dengan harga jual termurah setelah pajak. Dikurangi upah yang dibayar dan biaya beli bahan termasuk impor. Batas gaji uang memakai hasil rata-rata per 10 energi, dibulatkan turun. Batas dasar memperhitungkan perkiraan bonus Ekonomi dari rata-rata bayaran dan tarif sekarang. Lembur atau perubahan tarif dapat menggeser hasil. Batas bagi hasil menunjukkan persentase bulat tertinggi yang masih menyisakan laba. Gaji uang dan bagi hasil merupakan pilihan terpisah. Pemilik dan baris tanpa data lengkap tidak masuk total.</div>
        </details>
      </div>
      ${rows.map(r => {
        const { status, limit, tone } = workerLabels(r, a.currency);
        const payment = [r.wage > 0 && `${fmtDec(r.wage)} ${a.currency}`, r.shared > 0 && `${fmtInt(r.shared)} unit`].filter(Boolean).join(' + ');
        return `<div class="worker-line">
          <div><strong>${esc(r.name)}</strong><div class="tiny">${esc(payment || '—')}</div></div>
          <div><strong class="${tone}">${esc(status)}</strong><div class="tiny">${esc(limit).split(" · ").join("<br>")}</div></div>
        </div>`;
      }).join('')}`;
  }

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
          <span class="card-title">Kekuatan serangan</span>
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
    const langOptions = Core.TRANSLATE_LANGS.filter((l) => l.code !== 'id')
      .map((l) => `<option value="${esc(l.code)}" ${state.trBoxTarget === l.code ? 'selected' : ''}>${esc(l.name)}</option>`)
      .join('');

    const multiHtml = state.trBoxMulti
      ? `<div style="display:flex;flex-direction:column;gap:6px;margin-top:8px;">
          ${[
            ['tr', 'Turki', state.trBoxMulti.tr],
            ['es', 'Spanyol', state.trBoxMulti.es],
            ['en', 'Inggris', state.trBoxMulti.en]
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
          <span>Tombol terjemah di halaman</span>
          <button type="button" class="icon-btn primary" id="btn-toggle-tr-ui">${state.trUiHidden ? 'Tampilkan Lagi' : 'Sembunyikan'}</button>
        </div>
        <label class="toggle-line" style="cursor:pointer;margin-bottom:8px;">
          <span>Terjemahkan otomatis pesan bahasa asing ke <strong>Indonesia</strong></span>
          <input id="chk-tr-auto" type="checkbox" ${state.trAutoEnabled ? 'checked' : ''}>
        </label>
        <div class="row">
          <div class="field">
            <label for="sel-tr-skip">Lewati bahasa</label>
            <select id="sel-tr-skip">
              <option value="id_en" ${state.trSkipMode === 'id_en' ? 'selected' : ''}>Indonesia dan Inggris</option>
              <option value="id_only" ${state.trSkipMode === 'id_only' ? 'selected' : ''}>Hanya Indonesia (terjemahkan Inggris juga)</option>
              <option value="none" ${state.trSkipMode === 'none' ? 'selected' : ''}>Terjemahkan semua bahasa selain Indonesia</option>
            </select>
          </div>
          <div class="field" style="flex:0 0 auto;justify-content:flex-end;">
            <label>&nbsp;</label>
            <button type="button" class="icon-btn primary" id="btn-rescan-chat" style="height:32px;">↻ Pindai ulang</button>
          </div>
        </div>
        <div class="tiny" style="margin-top:8px;">
          <strong>Alt + T</strong> untuk menerjemahkan ketikan · <strong>Alt + Shift + T</strong> untuk menampilkan atau menyembunyikan tombol.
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
    `;
  }

  function renderSettings(s) {
    const ov = state.overrides;
    return `<div class="card">
        <div class="card-hd"><strong>Pengaturan panel</strong><span class="tiny">v${VERSION}</span></div>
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
      </div><details class="fold"><summary>Simulasi harga dan kemampuan</summary>
        <div class="card-hd" style="margin-bottom:6px;">
          <span class="tiny">Kosongkan kotak di bawah untuk memakai data asli dari game.</span>
        </div>
        <div class="row" style="margin-bottom:6px;">
          <div class="field"><label>Pajak Prod (%)</label><input data-ov="productionTaxPct" type="number" step="0.1" placeholder="${fmtDec(s.taxes.prodTaxRate * 100, 1)}" value="${esc(ov.productionTaxPct)}"></div>
          <div class="field"><label>Pajak Ekspor (%)</label><input data-ov="exportTaxPct" type="number" step="0.1" placeholder="${fmtDec(s.taxes.rawExportTaxRate * 100, 1)}" value="${esc(ov.exportTaxPct)}"></div>
          <div class="field"><label>Harga Bahan</label><input data-ov="rawPriceGold" type="number" step="0.01" placeholder="${fmtDec(s.rawBook.bestAsk, 2)}" value="${esc(ov.rawPriceGold)}"></div>
          <div class="field"><label>Harga Olahan</label><input data-ov="mfgPriceGold" type="number" step="0.01" placeholder="${fmtDec(s.mfgBook.bestAsk, 2)}" value="${esc(ov.mfgPriceGold)}"></div>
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
    const w = panel.offsetWidth || 508;
    const h = panel.offsetHeight || 540;
    const maxL = Math.max(8, document.documentElement.clientWidth - w - 8);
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
    return [
      `Parlamentum Helper · ${s.me?.name || 'Akun'} · Lv ${s.level}`,
      `Energi hari ini ${fmtInt(s.workEnergyToday)} / ${fmtInt(s.threshold)} · Stok minuman ${fmtInt(s.energyDrinks)}`,
      saleAdvice(s).join(' · '),
      `${s.taxes.stateName} · Impor ${fmtPct(s.taxes.effectiveImportTaxRate, 2)} · Ekspor ${fmtPct(s.taxes.displayExport, 2)}`,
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

  function downloadCalendar(ics, filename) {
    const url = URL.createObjectURL(new Blob([ics], { type: 'text/calendar;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    setTimeout(() => {
      link.remove();
      URL.revokeObjectURL(url);
    }, 1000);
  }

  function exportRuthlessStopIcs() {
    const s = buildSnapshot();
    const plan = s.ruthlessStop;
    if (!plan) {
      announce('Perbarui data Produksi sebelum mengunduh jadwal.');
      return;
    }
    const details = [
      ruthlessReasons[plan.reason] + ' sekitar ' + formatWibClock(plan.limitMs, s.timers.now) + '.',
      'Hitung ulang jika harga atau aktivitas berubah.'
    ].join('\n');
    downloadCalendar(Core.buildRuthlessStopIcs(plan, details), 'parlamentum-stop-tanpa-ampun.ics');
    announce('Pengingat Mode Tanpa Ampun disimpan.');
  }

  function exportTrainingScheduleIcs() {
    const s = buildSnapshot();
    const events = [];
    const seenMinKeys = new Set();
    const tp = s.trainingPlan;
    const steps = tp?.bestPlan?.steps || [];
    const tzInfo = s.localTz || getLocalTzInfo();

    const pushSleepSafeEvent = (rawMs, titleAwake, titleAfterSleep, descAwake) => {
      if (!Number.isFinite(rawMs)) return;
      const cl = Core.clampToWakeTimeIfSleeping(rawMs, state.sleepTime, state.wakeTime, tzInfo.offsetMin, s.eventNight);
      const minKey = Math.round(cl.clampedMs / 60000);
      if (seenMinKeys.has(minKey)) return;
      seenMinKeys.add(minKey);
      const title = cl.wasSleeping ? titleAfterSleep : titleAwake;
      const description = cl.wasSleeping
        ? `Latihan selesai saat tidur (${fmtWibHm(cl.origMs)} ${tzInfo.label}). Alarm otomatis digeser ke jam bangun ${state.wakeTime} ${tzInfo.label} agar tidurmu tidak terganggu! ${descAwake}`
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
    downloadCalendar(ics, 'parlamentum-jadwal-latihan.ics');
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
      <span>Reset <strong>${fmtDur(timers.secToReset)}</strong></span>
      <span class="${timers.goldenActive ? 'hot' : ''}">Jam emas <strong>${fmtDur(timers.secToGolden)}</strong></span>
      <span>Minum <strong>${timers.secToEdReady ? fmtDur(timers.secToEdReady) : 'siap'}</strong></span>
      ${training ? `<span title="${esc(trainWib)}">${esc(training.label)} <strong>${fmtDur(trainSec)}</strong></span>` : ''}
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
        <button type="button" id="btn-recall-tr" aria-label="Tampilkan lagi fitur translate" title="Tampilkan lagi fitur translate di Chat, DM & Artikel (Alt+Shift+T)" hidden>Terjemah</button>
        <button type="button" id="launcher" aria-label="Buka Parlamentum Helper" title="Buka Parlamentum Helper">
          <span class="dot" id="launcher-dot"></span>
          <span id="helper-label">Helper</span>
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
        <nav class="tabs" aria-label="Menu utama">
          ${Object.entries({prod:'Produksi', profit:'Laba', workers:'Pekerja', train:'Latihan', combat:'Serangan', chat:'Terjemah'})
            .map(([key,label]) => `<button class="tab-btn" type="button" data-tab="${key}">${label}</button>`).join('')}
        </nav>
        <div class="body" id="panel-body" tabindex="0"></div>
        <footer class="foot">
          <span id="foot-status"></span>
          <button type="button" data-tab="settings">Pengaturan</button>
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

    panel.addEventListener('keydown', e => {
      if (e.key === 'Escape') {
        btnClose.click();
        launcher.focus();
      }
    });
    shadowRoot.querySelectorAll('[data-tab]').forEach((btn) => {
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
      } else if (el.id === 'sel-wf-comp') {
        state.selectedWorkforceCompanyId = el.value;
        savePrefs({ selectedWorkforceCompanyId: el.value });
        syncAllLive(false);
        renderUI();
      } else if (el.id === 'sel-wf-fx') {
        state.wageFxMode = el.value;
        savePrefs({ wageFxMode: el.value });
        renderUI();
      } else if (el.id === 'sel-next-train') {
        state.nextTrainTargetStat = el.value;
        savePrefs({ nextTrainTargetStat: el.value });
        renderUI();
      } else if (el.id === 'chk-night-event') {
        state.eventMidnight = el.checked ? Core.midnightForEvent(Date.now(), getLocalTzInfo().offsetMin, state.eventSleepMinutes) : 0;
        savePrefs({ eventMidnight: state.eventMidnight });
        renderUI();
      } else if (el.id === 'sel-event-sleep') {
        state.eventSleepMinutes = Number(el.value);
        savePrefs({ eventSleepMinutes: state.eventSleepMinutes });
        renderUI();
      } else if (el.id === 'inp-sleep-time') {
        state.sleepTime = el.value || '22:30';
        savePrefs({ sleepTime: state.sleepTime });
        renderUI();
      } else if (el.id === 'inp-wake-time') {
        state.wakeTime = el.value || '06:00';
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
      } else if (el.id.startsWith('cv-') && Object.hasOwn(Core.convoyRecipes, el.id.slice(3))) {
        state.convoyLevels[el.id.slice(3)] = Number(el.value);
        savePrefs({ convoyLevels: state.convoyLevels });
        renderUI();
      } else if (el.id.startsWith('supply-') && state.me?.id) {
        const field = el.id.slice(7);
        const cfg = { ...lastSnapshot.cfg };
        if (field === 'enabled') cfg.enabled = el.checked;
        else if (el.value === '' && field !== 'left') delete cfg[field];
        else cfg[field] = Math.min(1e9,Math.max(0,Math.floor(Number(el.value) || 0)));
        savePrefs({[planKey(state.me.id)]:cfg});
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

    // Commit numeric fields on change so that decimals can be typed without
    // rebuilding the form and discarding a partially entered number.
    body.addEventListener('input', e => {
      if (e.target.id === 'txt-tr-source') state.trBoxSource = e.target.value;
    });
    body.addEventListener('change', (e) => {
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
        state.targetEco = el.value.trim() === '' ? null : Math.max(1, Math.min(999, Math.floor(Core.toNum(el.value, 100))));
        savePrefs({ targetEco: state.targetEco });
        renderUI();
      } else if (el.id === 'inp-target-edu') {
        state.targetEdu = el.value.trim() === '' ? null : Math.max(1, Math.min(999, Math.floor(Core.toNum(el.value, 100))));
        savePrefs({ targetEdu: state.targetEdu });
        renderUI();
      } else if (el.dataset && el.dataset.ov && el.tagName === 'INPUT') {
        state.overrides[el.dataset.ov] = el.value.trim();
        renderUI();
      }
    });

    body.addEventListener('click', (e) => {
      const btn = e.target.closest('button');
      if (!btn) return;
      if (btn.id === 'ph-open-contract') {
        btnClose.click();
        const search = document.querySelector('[data-testid="composer-search"]');
        const target = search || document.querySelector('#ph-contract');
        if (target) {
          target.scrollIntoView({ block: 'center' });
          search?.focus();
        } else location.assign('/contracts?box=compose');
      } else if (btn.dataset.presetEnergy) {
        state.customEnergyValue = Core.toNum(btn.dataset.presetEnergy, 12500);
        savePrefs({ customEnergyValue: state.customEnergyValue });
        renderUI();
      } else if (btn.dataset.jumpTab) {
        state.activeTab = btn.dataset.jumpTab;
        savePrefs({ activeTab: state.activeTab });
        renderUI();
        if (btn.id === 'buy-convoy') {
          const fold = shadowRoot.getElementById('convoy-list');
          if (fold) { fold.open = true; fold.scrollIntoView({block:'start'}); }
        }
      } else if (btn.id === 'btn-ruthless-ics') {
        exportRuthlessStopIcs();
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
        panel.style.right = '';
        panel.style.bottom = '';
        const lWrap = shadowRoot.getElementById('launcher-wrap');
        if (lWrap) {
          lWrap.style.left = 'auto';
          lWrap.style.top = 'auto';
          lWrap.style.right = '';
          lWrap.style.bottom = '';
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

  let lastSnapshot = null;
  function renderUI() {
    if (!shadowRoot) return;
    const s = lastSnapshot = buildSnapshot();
    if (isGlobalMarket()) renderGlobalMarketAdvisor(s);
    updateWorkforcePage(s);
    if (location.pathname.startsWith('/contracts')) updateContractDraft(s);
    const launcher = shadowRoot.getElementById('launcher');
    const recallTrBtn = shadowRoot.getElementById('btn-recall-tr');
    const launcherDot = shadowRoot.getElementById('launcher-dot');
    const panel = shadowRoot.getElementById('panel');
    const hdrTitle = shadowRoot.getElementById('hdr-title');
    const hdrSub = shadowRoot.getElementById('hdr-sub');
    const btnSync = shadowRoot.getElementById('btn-sync');
    const body = shadowRoot.getElementById('panel-body');
    const footStatus = shadowRoot.getElementById('foot-status');

    shadowRoot.getElementById('helper-label').textContent = s.deals.length ? 'Helper · ' + s.deals.length + ' murah' : 'Helper';
    launcher.hidden = state.open;
    recallTrBtn.hidden = !state.trUiHidden || state.open;
    panel.hidden = !state.open;

    launcherDot.classList.toggle('warn', !s.hasData || s.workEnergyToday > s.threshold);
    launcher.title = s.hasData ? `${saleAdvice(s)[0]} · Sisa ${fmtInt(s.remainToThreshold)} energi` : 'Buka Parlamentum Helper';

    if (!state.open) return;

    const sameTab = body.dataset.view === state.activeTab;
    const openFolds = new Set();
    if (sameTab) body.querySelectorAll('details').forEach((d, i) => { if (d.open) openFolds.add(i); });
    const prevScroll = sameTab ? body.scrollTop : 0;
    body.dataset.view = state.activeTab;
    const activeEl = shadowRoot.activeElement;
    const activeId = activeEl?.id || '';
    const activeOv = activeEl?.dataset?.ov || '';
    const selStart = typeof activeEl?.selectionStart === 'number' ? activeEl.selectionStart : null;

    hdrTitle.textContent = s.hasData ? `${s.me.name || 'Parlamentum'} · Lv ${s.level}` : 'Parlamentum Helper';
    hdrSub.textContent = s.hasData ? `${fmtEmas(s.liveGold, 0)} · ${fmtInt(s.liveEnergy)}/${s.energyMax} energi` : 'Menghubungkan…';
    btnSync.disabled = state.syncing;
    btnSync.textContent = state.syncing ? 'Memuat…' : '↻ Perbarui';

    shadowRoot.querySelectorAll('[data-tab]').forEach((btn) => {
      btn.setAttribute('aria-pressed', String(btn.dataset.tab === state.activeTab));
    });

    const errBanner = state.lastError ? `<div class="callout bad">${esc(state.lastError)}</div>` : '';
    const ovBanner = s.hasOverride
      ? '<div class="callout">Simulasi aktif · <button id="btn-reset-ov">Pakai data game</button></div>'
      : '';

    const render = {prod:renderProdTab, profit:renderProfitTab, workers:renderWorkersTab,
      train:renderTrainingSleepCard, combat:renderCombatTab, chat:renderChatTab, settings:renderSettings};
    const content = !s.hasData && !['settings','chat'].includes(state.activeTab)
      ? '<div class="card">Menunggu data akun. Buka menu game atau tekan Perbarui.</div>'
      : render[state.activeTab](s);
    const alert = s.deals.length ? '<button id="buy-convoy" class="icon-btn" style="width:100%;white-space:normal;color:#65dfb5" data-jump-tab="profit">Harga bagus · ' +
      s.deals.map(r => esc(Core.itemDisplayName(r.item))).join(', ') + ' →</button>' : '';
    body.innerHTML = alert + errBanner + (state.activeTab === 'workers' ? '' : ovBanner) + content;
    body.querySelectorAll('details').forEach((d, i) => { d.open = openFolds.has(i); });
    body.scrollTop = prevScroll;
    updateLiveTimerStrip();

    if (state.lastSyncAt) {
      const t = new Date(state.lastSyncAt);
      footStatus.textContent = `Diperbarui ${t.toTimeString().slice(0, 8)} · Hanya baca`;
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
        if (document.visibilityState === 'visible' && (state.open || pageCompanyId() || isGlobalMarket())) syncAllLive(false);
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
