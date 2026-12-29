// ==UserScript==
// @name         Parlamentum Helper — ED, Produksi, Profit, Serangan & Translate Chat
// @namespace    https://posnew.com/tools
// @version      1.2.2
// @description  HUD real-time & 100% dinamis untuk Parlamentum.org: simulasi Energy Drink & lembur 12.500+, produksi pabrik RAW/T1, kalkulator Profit & Margin (HPP ED vs Global Market/Lokal/Bank Dunia + pajak negara + rekomendasi harga), monitor gudang & listing, radar countdown, kalkulator ROI upgrade, damage serangan, serta translasi otomatis per pesan chat non-ID/EN & translasi ketikan Indonesia ke Turki/Spanyol/Inggris.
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
 * Parlamentum Helper v1.2.0
 * - 100% READ-ONLY untuk mekanik game: tidak pernah mengirim aksi mutasi game (kerja, minum ED, beli/jual, serang, kirim chat otomatis).
 * - 100% DINAMIS: membaca stats, pabrik, konvoi, indeks wilayah, pajak negara, order book pasar
 *   global & lokal, valas, dan buyback Bank Dunia secara live dari API parlamentum.org.
 * - Translasi Chat & DM: otomatis menerjemahkan pesan non-ID/EN ke Bahasa Indonesia per pesan +
 *   toolbar terjemahan cepat ketikan Indonesia -> Turki / Spanyol / Inggris / bahasa lain langsung di kotak chat & DM (Alt+T).
 * - Rumus diverifikasi terhadap Buku Parlamentum (https://book.parlamentum.org/docs/id/formula-reference).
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
    const base = ITEM_LABELS[itemType] || String(itemType || 'Item').replace(/_/g, ' ');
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
    // Require at least 2 letter characters (covers short words like "Ура!" or "evet" or "hola")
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
    // default 'id_en': skip Indonesian/Malay/regional Nusantara languages and English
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

  function langShortLabel(code) {
    const norm = normalizeLangCode(code);
    const found = TRANSLATE_LANGS.find((l) => l.code.toLowerCase() === norm.toLowerCase());
    return found ? found.short : (norm || '?').toUpperCase();
  }

  // ===== 1. FORMULA KELELAHAN / LEMBUR (BOOK: energy-work & formula-reference) =====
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

  // ===== 2. FORMULA PRODUKSI (BOOK: formula-reference) =====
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

    // 3) Buy RAW from Global Market -> Craft MFG with ED -> Sell MFG
    const marketRawBuyCost = rawPerMfg * rawMarketPrice * (1 + importTaxRate);
    const mfgCraftEdCost = energyForMfgPart * edCostGold;
    const mfgMarketHpp = marketRawBuyCost + mfgCraftEdCost;
    const mfgMarketProfitPerUnit = mfgNetSellPrice - mfgMarketHpp;
    const mfgMarketProfitPer1E = energyForMfgPart > 0 ? mfgMarketProfitPerUnit / energyForMfgPart : 0;
    const mfgMarketMarginPct = calcMarginPct(mfgMarketProfitPerUnit, mfgNetSellPrice);
    const mfgMarketRoiPct = calcRoiPct(mfgMarketProfitPerUnit, mfgMarketHpp);

    function buildPriceRec(hpp, bestAsk, secondAsk, avg24h, label) {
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
        const matchRoi = calcRoiPct(matchNet - hpp, hpp);
        if (bestAsk < breakEven) {
          recommended = breakEven;
          strategyNote = `Harga pasar (${bestAsk.toFixed(2)}g) di bawah impas (${breakEven.toFixed(2)}g) — tahan jual atau olah dulu.`;
        } else if (undercut >= breakEven && undercut >= targetPrice) {
          recommended = undercut;
          const uNet = undercut * taxDiv;
          strategyNote = `Undercut di ${undercut.toFixed(2)}g (margin ${calcMarginPct(uNet - hpp, uNet).toFixed(1)}%, ROI +${calcRoiPct(uNet - hpp, hpp).toFixed(1)}%) — antre paling depan & tembus target.`;
        } else if (matchPrice >= breakEven) {
          recommended = matchPrice;
          if (targetPrice > matchPrice) {
            strategyNote = `Match pasar ${matchPrice.toFixed(2)}g (margin ${matchMargin.toFixed(1)}%, ROI +${matchRoi.toFixed(1)}%), atau antre di ${targetPrice.toFixed(2)}g untuk target ${targetPct}%.`;
          } else {
            strategyNote = `Jual di ${matchPrice.toFixed(2)}g (margin ${matchMargin.toFixed(1)}%, ROI +${matchRoi.toFixed(1)}%) — sudah tembus target ${targetPct}%.`;
          }
        }
      } else {
        strategyNote = `Belum ada listing ${label} di Global Market — pasang di ${targetPrice.toFixed(2)}g.`;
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

    const rawRec = buildPriceRec(
      rawHppPerUnit,
      rawMarketPrice,
      toNum(opts.rawSecondAsk, 0),
      toNum(opts.rawAvg24h, 0),
      'RAW'
    );
    const mfgRec = buildPriceRec(
      mfgIntegratedHpp,
      mfgMarketPrice,
      toNum(opts.mfgSecondAsk, 0),
      toNum(opts.mfgAvg24h, 0),
      'MFG'
    );

    const candidates = [
      { id: 'RAW_DIRECT', label: 'Jual Bahan Baku Langsung', val: rawProfitPer1E },
      { id: 'INTEGRATED', label: 'Mandiri: Produksi Bahan → Rakit Manufaktur', val: mfgIntegratedProfitPer1E },
      { id: 'MARKET_CRAFT', label: 'Beli Bahan Market → Rakit Manufaktur', val: mfgMarketProfitPer1E }
    ].filter((c) => Number.isFinite(c.val));
    candidates.sort((a, b) => b.val - a.val);

    return {
      effFactor,
      edCostGold,
      exportTaxRate,
      importTaxRate,
      targetMode,
      targetPct,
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
      },
      bestStrategy: candidates[0]?.id || 'RAW_DIRECT',
      bestStrategyLabel: candidates[0]?.label || 'Jual Bahan Baku Langsung'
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

  // ===== 3. FORMULA SERANGAN / COMBAT =====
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
      byKey[slotKey].orders.push({
        id: o.id,
        priceGold,
        remaining: rem,
        sellerId: o.sellerId,
        sellerStateId: o.sellerStateId
      });
      byKey[slotKey].totalVolume += rem;
      byKey[slotKey].listingCount += 1;
    }

    for (const bucket of Object.values(byKey)) {
      bucket.orders.sort((a, b) => a.priceGold - b.priceGold);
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
        const rate = want / give;
        if (bestLocalPerGold === 0 || rate < bestLocalPerGold) bestLocalPerGold = rate;
      }
    }

    return { localBest, bestLocalPerGold };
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
    parseLocalMarketAndFx
  };
});

// ============================================================================
// BROWSER RUNTIME: API Interceptor + Chat Translator + Shadow DOM Draggable HUD
// ============================================================================
(function () {
  'use strict';
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const pageWin = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
  if (pageWin.location.hostname !== 'parlamentum.org') return;
  if (pageWin.__PARLAMENTUM_HELPER_LOADED__) return;
  pageWin.__PARLAMENTUM_HELPER_LOADED__ = true;

  const Core = (typeof globalThis !== 'undefined' && globalThis.ParlamentumHelperCore) || window.ParlamentumHelperCore;
  const VERSION = '1.2.2';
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

  function fmtGold(n, digits = 2) {
    if (!Number.isFinite(n)) return '—';
    return `${fmtDec(n, digits)} g`;
  }

  function fmtSignedGold(n, digits = 2) {
    if (!Number.isFinite(n)) return '—';
    const sign = n > 0 ? '+' : '';
    return `${sign}${fmtDec(n, digits)} g`;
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

  // ---- Universal Captured API Headers (Authorization, x-device-id, x-fp, any x-*) ----
  // Captures ALL auth/custom headers from Parlamentum's own successful /api/* requests!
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
        if (typeof h.forEach === 'function') {
          h.forEach((v, k) => put(k, v));
        }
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
      .join(' · ');
  }

  loadStoredHeaders();

  // ---- Live Store ----
  const prefs = loadPrefs();
  const state = {
    open: Boolean(prefs.open),
    activeTab: prefs.activeTab || 'prod',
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
    stateDetails: {},
    globalMarketRaw: null,
    globalMarketPulse: null,
    globalMarketMine: [],
    globalBook: {},
    bankRaw: null,
    bankBuyback: { prices: {}, budgetGold: 0, spentGold: 0, remainingBudgetGold: 0 },
    localMarketRaw: null,
    fxRaw: null,
    localAndFx: { localBest: {}, bestLocalPerGold: 0 },
    domScrapedDrinks: Core.toNum(prefs.lastKnownDrinks, null),
    endpointStatus: {},

    selectedRawCompanyId: prefs.selectedRawCompanyId || '',
    selectedMfgCompanyId: prefs.selectedMfgCompanyId || '',
    customEnergyMode: prefs.customEnergyMode || 'target',
    customEnergyValue: Core.toNum(prefs.customEnergyValue, 15000),
    edCostGold: Core.toNum(prefs.edCostGold, 0.1),
    targetMode: prefs.targetMode === 'roi' ? 'roi' : 'margin',
    targetPct: Core.toNum(prefs.targetPct, 35),
    assumeWtoBuyer: prefs.assumeWtoBuyer !== undefined ? Boolean(prefs.assumeWtoBuyer) : false,
    profitEffMode: prefs.profitEffMode || 'normal',
    combatRegionSlug: prefs.combatRegionSlug || '',
    combatEnergyMode: prefs.combatEnergyMode || 'bar',
    combatCustomEnergy: Core.toNum(prefs.combatCustomEnergy, 300),
    combatWhatIfStr: 0,
    combatWhatIfLv: 0,
    upgradeRawGold: Core.toNum(prefs.upgradeRawGold, 1155),
    upgradeRawBurn: Core.toNum(prefs.upgradeRawBurn, 11926),
    upgradeMfgGold: Core.toNum(prefs.upgradeMfgGold, 285),
    upgradeMfgBurn: Core.toNum(prefs.upgradeMfgBurn, 1375),

    // Chat translation state
    trAutoEnabled: prefs.trAutoEnabled !== undefined ? Boolean(prefs.trAutoEnabled) : true,
    trSkipMode: prefs.trSkipMode || 'id_en', // 'id_en' | 'id_only' | 'none'
    trReplyLang: prefs.trReplyLang || 'tr', // 'tr' | 'es' | 'en' | ...
    trBoxSource: '',
    trBoxTarget: prefs.trBoxTarget || 'tr',
    trBoxResult: '',
    trBoxMulti: null, // { tr, es, en }
    trBoxBusy: false,
    trStatsCount: 0,
    trLastDetectedForeignLang: '',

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

  function ingestApiResponse(pathname, data) {
    if (!data || typeof data !== 'object') return;
    if (pathname === '/api/me') {
      state.me = data;
      const ed = Core.extractEnergyDrinksFromMe(data);
      if (ed !== null) {
        state.domScrapedDrinks = ed;
        savePrefs({ lastKnownDrinks: ed });
      }
      markEndpoint('me', true);
    } else if (pathname === '/api/companies') {
      state.companies = Array.isArray(data)
        ? data
        : Array.isArray(data.companies)
        ? data.companies
        : [];
      markEndpoint('companies', true);
    } else if (pathname === '/api/convoy') {
      state.convoy = data;
      markEndpoint('convoy', true);
    } else if (pathname === '/api/regions') {
      const list = Array.isArray(data) ? data : Array.isArray(data.regions) ? data.regions : [];
      state.regionsList = list;
      for (const r of list) {
        if (r && r.id) state.regionsById[r.id] = r;
        if (r && r.slug) state.regionsBySlug[r.slug] = r;
      }
      markEndpoint('regions', true);
    } else if (pathname.startsWith('/api/regions/')) {
      const slug = decodeURIComponent(pathname.slice('/api/regions/'.length));
      if (slug && !slug.includes('/')) {
        state.regionDetails[slug] = data;
        if (data.id) state.regionsById[data.id] = { ...(state.regionsById[data.id] || {}), ...data };
        if (data.slug) state.regionsBySlug[data.slug] = { ...(state.regionsBySlug[data.slug] || {}), ...data };
        markEndpoint('regionDetail', true);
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
    } else if (pathname.startsWith('/api/messages') || pathname.startsWith('/api/chat')) {
      setTimeout(scanChatDomSoon, 200);
      return;
    } else {
      return;
    }
    state.lastSyncAt = Date.now();
    scheduleRender();
  }

  // ---- Intercept pageWin.fetch & XHR (Captures ALL auth headers from live 200 OK game requests) ----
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
            // Confirm headers from a genuinely 200 OK game request!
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
    const reqOpts = {
      method: 'GET',
      credentials: 'include',
      headers
    };

    // Pass cloned options into pageWin.fetch in Firefox Xray environments, and fall back to window.fetch if needed.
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

    // If Parlamentum itself wrapped pageWin.fetch after document-start, try calling the current pageWin.fetch as fallback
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

  // ---- Cross-Origin Translation Engine (Google GTX + MyMemory fallback + LRU Cache) ----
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
        const arr = [...trCache.entries()].slice(-400);
        localStorage.setItem(TR_CACHE_KEY, JSON.stringify(arr));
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
          onerror() {
            reject(new Error('Network error'));
          },
          ontimeout() {
            reject(new Error('Timeout'));
          }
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
    // 1. Primary: Google Translate GTX (free, supports auto-detect + returns detected language in data[2])
    try {
      const gUrl = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${encodeURIComponent(
        sl
      )}&tl=${encodeURIComponent(tl)}&dt=t&q=${encodeURIComponent(text)}`;
      const data = await crossOriginGetJson(gUrl);
      if (Array.isArray(data) && Array.isArray(data[0])) {
        const translated = data[0].map((seg) => (Array.isArray(seg) ? seg[0] || '' : '')).join('').trim();
        const detectedLang = Core.normalizeLangCode(typeof data[2] === 'string' ? data[2] : sl);
        if (translated) {
          return { translated, detectedLang, provider: 'google' };
        }
      }
    } catch (_) {}

    // 2. Fallback: MyMemory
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

  // ---- Chat & DM DOM Integration (React-Safe Native Setter + Per-Message Translation) ----
  function setReactInputValue(el, value) {
    if (!el) return;
    const proto =
      el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const desc = Object.getOwnPropertyDescriptor(proto, 'value');
    if (desc && typeof desc.set === 'function') {
      desc.set.call(el, value);
    } else {
      el.value = value;
    }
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
        border-left: 2px solid #f59e0b; background: rgba(15,23,42,0.82);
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
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  function extractChatMsgText(el) {
    if (!el) return '';
    // For DM bubble: first <p> holds the message body, second <p> holds timestamp
    if (el.getAttribute('data-testid') === 'pm-bubble') {
      const firstP = el.querySelector('p');
      return firstP ? (firstP.innerText || firstP.textContent || '').trim() : '';
    }
    // For public chat p[data-testid="chat-msg"]: collect direct text & non-link-card spans (skip our own nodes)
    const parts = [];
    for (const node of el.childNodes) {
      if (node.nodeType === Node.TEXT_NODE) {
        parts.push(node.textContent || '');
      } else if (node.nodeType === Node.ELEMENT_NODE) {
        if (node.classList.contains('ph-msg-tr-btn') || node.classList.contains('ph-tr-line')) continue;
        if (node.tagName === 'A') continue; // skip article preview card; headline is separate if needed
        parts.push(node.innerText || node.textContent || '');
      }
    }
    let text = parts.join(' ').replace(/\s+/g, ' ').trim();
    // If message was purely an article card (Turkish/Spanish newspaper share), translate card headline
    if (!text) {
      const cardLink = el.querySelector('a');
      if (cardLink) text = (cardLink.innerText || cardLink.textContent || '').replace(/\s+/g, ' ').trim();
    }
    return text;
  }

  function setReplyLanguageEverywhere(langCode, focusNearestInput = false) {
    const norm = Core.normalizeLangCode(langCode) || 'tr';
    if (norm === 'id') return;
    state.trReplyLang = norm;
    state.trBoxTarget = norm;
    savePrefs({ trReplyLang: norm, trBoxTarget: norm });
    document.querySelectorAll('.ph-composer-bar').forEach((bar) => syncComposerBarLangUI(bar));
    if (focusNearestInput) {
      const visibleInputs = [...document.querySelectorAll('textarea[data-testid="pm-input"], input[data-testid="chat-input"]')]
        .filter((inp) => inp.offsetParent !== null);
      const target = visibleInputs[visibleInputs.length - 1];
      if (target) target.focus();
    }
    scheduleRender();
  }

  function renderTranslationUnderMessage(anchorHost, result, isManual) {
    // Remove previous line if any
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
      state.trLastDetectedForeignLang = normSrc;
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
    // Choose a React-safe host outside <p> for public chat, or inside bubble container for DM
    let trHost = isPm ? el : el.parentElement;
    if (!trHost) return;

    // For public chat, ensure our translation renders cleanly below the bubble row
    if (!isPm) {
      const rowWrap = el.closest('span.group') || el.parentElement;
      if (rowWrap && rowWrap.parentElement) {
        trHost = rowWrap.parentElement;
      }
      // Make a dedicated sibling host right after rowWrap so each chat-msg keeps its own line
      let ownHost = el.nextElementSibling;
      if (!ownHost || !ownHost.classList.contains('ph-msg-host')) {
        // Check right after rowWrap instead if rowWrap is flex-row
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

    // Add tiny manual translate button next to message if not yet added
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
          // Ensure message DOM didn't change while translating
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
    if (goBtn) goBtn.textContent = `🌐 ID → ${Core.langShortLabel(lang)} (Alt+T)`;
  }

  function attachComposerToolbar(inputEl) {
    if (!inputEl || inputEl.dataset.phComposerBound) return;
    const form = inputEl.closest('form');
    if (!form || !form.parentElement) return;
    inputEl.dataset.phComposerBound = '1';

    let lastOriginalText = '';
    const bar = document.createElement('div');
    bar.className = 'ph-composer-bar';
    bar.style.width = '100%';
    bar.style.boxSizing = 'border-box';

    // CRITICAL: Never apply flex-basis: 100% inside a flex-column container (that stretches height 100% and crushes chat messages!).
    // Only use flex-basis: 100% when the parent is a horizontal flex-row.
    try {
      const parentStyle = window.getComputedStyle(form.parentElement);
      const isFlexRow =
        parentStyle.display.includes('flex') && String(parentStyle.flexDirection || '').startsWith('row');
      if (isFlexRow) {
        form.parentElement.style.flexWrap = 'wrap';
        bar.style.flex = '0 0 100%';
      } else {
        bar.style.flex = '0 0 auto';
      }
    } catch (_) {
      bar.style.flex = '0 0 auto';
    }

    const quickLangs = [
      { code: 'tr', label: 'TR 🇹🇷' },
      { code: 'es', label: 'ES 🇪🇸' },
      { code: 'en', label: 'EN 🇬🇧' }
    ];
    for (const q of quickLangs) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ph-c-btn ph-c-lang';
      b.dataset.lang = q.code;
      b.textContent = q.label;
      b.title = `Terjemahkan ketikan Indonesia ke ${q.code.toUpperCase()}`;
      b.addEventListener('click', () => setReplyLanguageEverywhere(q.code, false));
      bar.appendChild(b);
    }

    const sel = document.createElement('select');
    sel.className = 'ph-c-sel';
    sel.setAttribute('aria-label', 'Pilih bahasa terjemahan');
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
    goBtn.title = 'Terjemahkan teks Indonesia di kotak input (Shortcut: Alt+T)';
    bar.appendChild(goBtn);

    const undoBtn = document.createElement('button');
    undoBtn.type = 'button';
    undoBtn.className = 'ph-c-btn';
    undoBtn.textContent = '↩ Asli';
    undoBtn.hidden = true;
    undoBtn.title = 'Kembalikan teks Indonesia sebelum diterjemahkan';
    bar.appendChild(undoBtn);

    const status = document.createElement('span');
    status.className = 'ph-c-status';
    bar.appendChild(status);

    async function runTranslateInput() {
      const raw = String(inputEl.value || '').trim();
      if (!raw) {
        status.textContent = 'Ketik dulu…';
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
            status.textContent = `Dipotong ${maxLen} char`;
          } else {
            status.textContent = `✓ ID→${Core.langShortLabel(tl)}`;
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
      if (e.altKey && !e.ctrlKey && !e.metaKey && String(e.key || '').toLowerCase() === 't') {
        e.preventDefault();
        runTranslateInput();
      }
    });

    syncComposerBarLangUI(bar);
    form.insertAdjacentElement('beforebegin', bar);
  }

  let chatScanTimer = null;
  function scanChatDomSoon() {
    if (chatScanTimer) return;
    chatScanTimer = setTimeout(() => {
      chatScanTimer = null;
      scanChatDomNow();
    }, 180);
  }

  function scanChatDomNow() {
    if (!document.body) return;
    injectChatPageStyles();
    document.querySelectorAll('p[data-testid="chat-msg"], div[data-testid="pm-bubble"]').forEach((el) => {
      processSingleMessageEl(el, false);
    });
    document.querySelectorAll('input[data-testid="chat-input"], textarea[data-testid="pm-input"]').forEach((inp) => {
      attachComposerToolbar(inp);
    });
  }

  function isInsideOurUi(node) {
    let cur = node && node.nodeType === Node.ELEMENT_NODE ? node : node?.parentElement;
    while (cur) {
      if (
        cur.id === 'parlamentum-helper-host' ||
        cur.classList?.contains('ph-tr-line') ||
        cur.classList?.contains('ph-msg-host') ||
        cur.classList?.contains('ph-composer-bar') ||
        cur.classList?.contains('ph-msg-tr-btn')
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

    // Re-scan when switching DM threads in /messages or chat tabs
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

  // ---- Scrape Energy Drinks Fallback & Live API Sync ----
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

  async function syncAllLive(userTriggered = false) {
    if (state.syncing) return;
    if (!hasUsableAuth()) loadStoredHeaders();
    if (!hasUsableAuth()) {
      pendingAutoSyncAfterCapture = true;
      state.lastError =
        'Menunggu 1 trafik sesi game (klik menu/halaman apa saja di Parlamentum) agar header sesi tertangkap otomatis.';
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
        state.lastError = `Autentikasi API tertolak (${sampleErr}; hdr: ${hdrNames.join(', ') || 'kosong'}) — klik menu/refresh 1× di Parlamentum lalu tekan ↻ Sync.`;
      }

      const slugsToFetch = new Set();
      const statesToFetch = new Set();
      const me = state.me;

      function queueRegionById(regionId) {
        if (!regionId) return;
        const r = state.regionsById[regionId];
        if (r && r.slug) slugsToFetch.add(r.slug);
      }

      if (me) {
        queueRegionById(me.regionId);
        if (me.citizenStateId) statesToFetch.add(me.citizenStateId);
      }
      const { rawCompany, mfgCompany } = resolveSelectedCompanies();
      if (rawCompany) queueRegionById(rawCompany.regionId);
      if (mfgCompany) queueRegionById(mfgCompany.regionId);
      if (state.combatRegionSlug) slugsToFetch.add(state.combatRegionSlug);

      const regionRes = await Promise.allSettled(
        [...slugsToFetch].map((slug) => apiGet(`/api/regions/${encodeURIComponent(slug)}`))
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
      await Promise.allSettled(stage3);

      scrapeEnergyDrinksFromDom();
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
    const summary = state.regionsById[regionId];
    const slug = summary?.slug;
    if (slug && state.regionDetails[slug]) return state.regionDetails[slug];
    return summary || null;
  }

  function getActiveTraining(me) {
    if (!me) return null;
    const now = Date.now();
    const candidates = [
      { label: 'Strength', at: me.strengthTrainingEndsAt },
      { label: 'Education', at: me.educationTrainingEndsAt },
      { label: 'Economy', at: me.economyTrainingEndsAt }
    ];
    for (const c of candidates) {
      if (c.at) {
        const ts = Date.parse(c.at);
        if (Number.isFinite(ts) && ts > now) return { label: c.label, endsAtMs: ts };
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
    const drinksSource =
      ov.energyDrinks !== ''
        ? 'Simulasi'
        : apiDrinks !== null
        ? 'API'
        : state.domScrapedDrinks !== null
        ? 'DOM'
        : 'Manual';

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
        ideology,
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
      bestAsk: 0,
      secondAsk: 0,
      depth: [],
      avg24h: 0,
      units24h: 0,
      totalVolume: 0
    };
    const mfgBook = state.globalBook[mfgSlotKey] || {
      bestAsk: 0,
      secondAsk: 0,
      depth: [],
      avg24h: 0,
      units24h: 0,
      totalVolume: 0
    };
    const rawBuyback = state.bankBuyback.prices[rawItemType] || {
      pricePerUnitGold: 0,
      price100Gold: 0,
      avg100Gold: 0
    };

    const rawPriceGold = ov.rawPriceGold !== '' ? Math.max(0, Core.toNum(ov.rawPriceGold, 0)) : rawBook.bestAsk;
    const mfgPriceGold = ov.mfgPriceGold !== '' ? Math.max(0, Core.toNum(ov.mfgPriceGold, 0)) : mfgBook.bestAsk;

    const remainToThreshold = Math.max(0, threshold - workEnergyToday);
    const totalAvailableEnergy = energyDrinks + liveEnergy;
    const customAddEnergy =
      state.customEnergyMode === 'target'
        ? Math.max(0, state.customEnergyValue - workEnergyToday)
        : Math.max(0, state.customEnergyValue);

    function runSim(rateObj, startE, addE) {
      if (!rateObj || addE <= 0) {
        return Core.simulateWorkSession({
          startEnergyToday: startE,
          addEnergy: 0,
          shiftSize: energyMax,
          threshold,
          scale,
          u: 1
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
      startEnergyToday: 0,
      addEnergy: threshold,
      shiftSize: energyMax,
      threshold,
      scale,
      rawRate,
      mfgRate,
      rawPerMfg: rawReq.unitsPerOutput,
      level
    });
    const chainAllEd = Core.simulateIntegratedChain({
      startEnergyToday: workEnergyToday,
      addEnergy: energyDrinks,
      shiftSize: energyMax,
      threshold,
      scale,
      rawRate,
      mfgRate,
      rawPerMfg: rawReq.unitsPerOutput,
      level
    });

    const curMarginalEff = Core.marginalEfficiencyAt(workEnergyToday, threshold, scale);
    const effFactorForProfit = state.profitEffMode === 'current' ? curMarginalEff : 1.0;
    const localRawBest = state.localAndFx.localBest[rawSlotKey]?.bestAskLocal || 0;
    const localMfgBest = state.localAndFx.localBest[mfgSlotKey]?.bestAskLocal || 0;

    const econ = Core.calcEconomics({
      edCostGold: state.edCostGold,
      rawRate,
      mfgRate,
      rawPerMfg: rawReq.unitsPerOutput,
      efficiencyFactor: effFactorForProfit,
      exportTaxRate: effectiveExportTaxRate,
      importTaxRate: effectiveImportTaxRate,
      incomeTaxRate: liveIncomeTaxRate,
      rawMarketPrice: rawPriceGold,
      rawSecondAsk: rawBook.secondAsk,
      rawAvg24h: rawBook.avg24h,
      mfgMarketPrice: mfgPriceGold,
      mfgSecondAsk: mfgBook.secondAsk,
      mfgAvg24h: mfgBook.avg24h,
      rawBuybackPrice: rawBuyback.pricePerUnitGold,
      rawLocalPrice: localRawBest,
      mfgLocalPrice: localMfgBest,
      fxLocalPerGold: state.localAndFx.bestLocalPerGold,
      targetMode: state.targetMode,
      targetPct: state.targetPct,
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
    const mfgEnergyForStock =
      mfgRate && mfgRate.estNetPer1E > 0 ? Math.ceil(mfgCraftableNow / mfgRate.estNetPer1E) : 0;
    const mfgRawNeededPerShift = simMfgOneShift.netUnits * rawReq.unitsPerOutput;

    const rawUpgrade = Core.calcUpgradeImpact({
      rateObj: rawRate,
      dailyEnergy: threshold,
      unitNetSellGold: econ.raw.netSellPrice,
      upgradeCostGold: state.upgradeRawGold,
      upgradeBurnRaw: state.upgradeRawBurn,
      rawOpportunityPrice: rawPriceGold,
      economySkill,
      education,
      level
    });
    const mfgUpgrade = Core.calcUpgradeImpact({
      rateObj: mfgRate,
      dailyEnergy: threshold * (econ.integrated.mfgEnergyShareRatio || 0.1),
      unitNetSellGold: Math.max(0, econ.integrated.netSellPrice - rawReq.unitsPerOutput * rawPriceGold),
      upgradeCostGold: state.upgradeMfgGold,
      upgradeBurnRaw: state.upgradeMfgBurn,
      rawOpportunityPrice: rawPriceGold,
      economySkill,
      education,
      level
    });

    const combatRegion =
      (state.combatRegionSlug && state.regionDetails[state.combatRegionSlug]) ||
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
    const heavyPrices = {};
    for (const t of Core.TIERS) {
      weaponPrices[t] = state.globalBook[`WEAPON:${t}`]?.bestAsk || 0;
      heavyPrices[t] = state.globalBook[`SHIP:${t}`]?.bestAsk || state.globalBook[`DRONE:${t}`]?.bestAsk || 0;
    }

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
      weaponPrices,
      heavyPrices
    });

    const timers = Core.calcGameTimers(Date.now(), me.lastEnergyDrinkAt);
    const activeTraining = getActiveTraining(me);

    const hasOverride = Object.entries(ov).some(([k, v]) => {
      if (k === 'isPremium' || k === 'combatNationalism') return v !== 'auto';
      return v !== '';
    });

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
      drinksSource,
      liveGold,
      isPremium,
      threshold,
      scale,
      curMarginalEff,
      remainToThreshold,
      convoy,
      timers,
      activeTraining,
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
        mfgEnergyForStock,
        mfgRawNeededPerShift
      },
      upgrades: { raw: rawUpgrade, mfg: mfgUpgrade },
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
        chainFullCap,
        chainAllEd
      },
      econ,
      combat,
      combatRegion,
      combatIdeology,
      combatNationalism,
      combatForwardPct
    };
  }

  // ---- Shadow DOM CSS (Positioned at bottom: 76px so it never blocks Parlamentum's Global Chat button) ----
  const STYLES = `
    :host {
      all: initial;
      position: fixed;
      inset: 0;
      pointer-events: none;
      z-index: 2147483645;
      font-family: Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
      color: #e5edf7;
      font-size: 12.5px;
      line-height: 1.45;
    }
    *, *::before, *::after { box-sizing: border-box; }
    .visually-hidden {
      position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px;
      overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0;
    }
    .num { font-variant-numeric: tabular-nums; }

    #launcher {
      pointer-events: auto;
      position: fixed;
      right: 16px;
      bottom: 76px;
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 8px 13px;
      border-radius: 999px;
      border: 1px solid rgba(245, 158, 11, 0.48);
      background: linear-gradient(135deg, rgba(13, 20, 34, 0.96), rgba(20, 31, 51, 0.96));
      color: #f8fafc;
      font: 700 12px/1.2 Inter, system-ui, sans-serif;
      cursor: pointer;
      box-shadow: 0 10px 30px rgba(0, 0, 0, 0.48), 0 0 0 1px rgba(255,255,255,0.06) inset;
      transition: transform .16s ease, border-color .16s ease;
    }
    #launcher:hover { transform: translateY(-2px); border-color: rgba(245, 158, 11, 0.9); }
    #launcher .dot {
      width: 8px; height: 8px; border-radius: 50%;
      background: #10b981; box-shadow: 0 0 8px rgba(16, 185, 129, 0.8); flex: 0 0 auto;
    }
    #launcher .dot.warn { background: #f59e0b; box-shadow: 0 0 8px rgba(245, 158, 11, 0.8); }
    #launcher .pill-meta {
      color: #94a3b8; font-weight: 600; font-size: 11px;
      border-left: 1px solid rgba(148, 163, 184, 0.25); padding-left: 8px;
    }
    #launcher[hidden], #panel[hidden] { display: none !important; }

    #panel {
      pointer-events: auto;
      position: fixed;
      right: 16px;
      bottom: 76px;
      width: min(500px, calc(100vw - 20px));
      max-height: min(84vh, 780px);
      display: flex;
      flex-direction: column;
      border-radius: 16px;
      border: 1px solid rgba(148, 163, 184, 0.22);
      background: rgba(10, 15, 26, 0.96);
      backdrop-filter: blur(12px);
      box-shadow: 0 20px 55px rgba(0, 0, 0, 0.65), 0 0 0 1px rgba(255, 255, 255, 0.05) inset;
      overflow: hidden;
    }

    .hdr {
      display: flex; align-items: center; justify-content: space-between; gap: 8px;
      padding: 10px 12px;
      background: linear-gradient(180deg, rgba(245, 158, 11, 0.13), rgba(15, 23, 42, 0.55));
      border-bottom: 1px solid rgba(148, 163, 184, 0.16);
      flex: 0 0 auto;
    }
    .hdr-left { display: flex; align-items: center; gap: 7px; min-width: 0; }
    .drag-handle {
      display: inline-flex; align-items: center; justify-content: center;
      width: 24px; height: 24px; border-radius: 7px;
      border: 1px solid rgba(148, 163, 184, 0.22);
      background: rgba(30, 41, 59, 0.7); color: #94a3b8;
      cursor: grab; touch-action: none; -webkit-user-select: none; user-select: none;
      font-size: 13px; padding: 0; flex: 0 0 auto;
    }
    .drag-handle:hover { color: #f8fafc; border-color: rgba(245, 158, 11, 0.55); }
    .drag-handle.dragging { cursor: grabbing; background: rgba(245, 158, 11, 0.2); color: #fbbf24; }
    .brand-title { font-weight: 800; font-size: 13px; color: #f8fafc; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .brand-sub { font-size: 10.5px; color: #94a3b8; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .hdr-actions { display: flex; align-items: center; gap: 5px; flex: 0 0 auto; }

    .icon-btn {
      display: inline-flex; align-items: center; justify-content: center; gap: 4px;
      height: 26px; padding: 0 8px; border-radius: 7px;
      border: 1px solid rgba(148, 163, 184, 0.22);
      background: rgba(30, 41, 59, 0.75); color: #cbd5e1;
      font: 700 11px/1 Inter, system-ui, sans-serif; cursor: pointer;
    }
    .icon-btn:hover { background: rgba(51, 65, 85, 0.9); color: #ffffff; border-color: rgba(245, 158, 11, 0.5); }
    .icon-btn.primary { background: rgba(245, 158, 11, 0.18); border-color: rgba(245, 158, 11, 0.5); color: #fcd34d; }
    .icon-btn:disabled { opacity: 0.55; cursor: wait; }

    .timer-strip {
      display: flex; align-items: center; gap: 6px; flex-wrap: wrap;
      padding: 5px 10px;
      background: rgba(8, 13, 23, 0.85);
      border-bottom: 1px solid rgba(148, 163, 184, 0.12);
      font-size: 10.5px; color: #94a3b8; flex: 0 0 auto;
    }
    .timer-pill {
      display: inline-flex; align-items: center; gap: 4px;
      padding: 2px 6px; border-radius: 6px;
      background: rgba(30, 41, 59, 0.6); border: 1px solid rgba(148, 163, 184, 0.15);
      color: #cbd5e1; white-space: nowrap;
    }
    .timer-pill.hot { background: rgba(245, 158, 11, 0.18); border-color: rgba(245, 158, 11, 0.45); color: #fde68a; }
    .timer-pill.ok { background: rgba(16, 185, 129, 0.15); border-color: rgba(16, 185, 129, 0.4); color: #6ee7b7; }

    .quick-nav {
      display: flex; gap: 4px; overflow-x: auto; scrollbar-width: none;
      padding: 5px 10px; background: rgba(12, 19, 34, 0.72);
      border-bottom: 1px solid rgba(148, 163, 184, 0.12); flex: 0 0 auto;
    }
    .quick-nav::-webkit-scrollbar { display: none; }
    .qlink {
      flex: 0 0 auto; text-decoration: none;
      padding: 3px 7px; border-radius: 6px; font-size: 10.5px; font-weight: 700;
      color: #94a3b8; background: rgba(30, 41, 59, 0.45); border: 1px solid rgba(148, 163, 184, 0.14);
    }
    .qlink:hover { color: #fde68a; border-color: rgba(245, 158, 11, 0.45); background: rgba(245, 158, 11, 0.12); }

    .tabs {
      display: grid; grid-template-columns: repeat(6, 1fr); gap: 3px;
      padding: 6px 8px; background: rgba(15, 23, 42, 0.85);
      border-bottom: 1px solid rgba(148, 163, 184, 0.14); flex: 0 0 auto;
    }
    .tab-btn {
      border: 1px solid transparent; background: transparent; color: #94a3b8;
      font: 700 10.5px/1.2 Inter, system-ui, sans-serif;
      padding: 6px 2px; border-radius: 8px; cursor: pointer;
      transition: background .15s, color .15s, border-color .15s;
      white-space: nowrap;
    }
    .tab-btn:hover { color: #e2e8f0; background: rgba(30, 41, 59, 0.6); }
    .tab-btn[aria-selected="true"] {
      background: rgba(245, 158, 11, 0.16); border-color: rgba(245, 158, 11, 0.48); color: #fde68a;
    }

    .body {
      overflow-y: auto; padding: 11px 12px 14px;
      display: flex; flex-direction: column; gap: 10px; flex: 1 1 auto;
    }
    .body::-webkit-scrollbar { width: 6px; }
    .body::-webkit-scrollbar-thumb { background: rgba(148, 163, 184, 0.28); border-radius: 99px; }

    .card {
      background: rgba(18, 27, 45, 0.78);
      border: 1px solid rgba(148, 163, 184, 0.15);
      border-radius: 11px; padding: 10px 11px;
    }
    .card-hd { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 8px; }
    .card-title { font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.04em; color: #cbd5e1; }
    .badge {
      display: inline-flex; align-items: center; gap: 4px;
      padding: 2px 7px; border-radius: 999px; font-size: 10.5px; font-weight: 700;
      border: 1px solid rgba(148, 163, 184, 0.25); background: rgba(30, 41, 59, 0.8); color: #cbd5e1;
      white-space: nowrap;
    }
    .badge.ok { background: rgba(16, 185, 129, 0.16); border-color: rgba(16, 185, 129, 0.45); color: #6ee7b7; }
    .badge.warn { background: rgba(245, 158, 11, 0.16); border-color: rgba(245, 158, 11, 0.45); color: #fcd34d; }
    .badge.bad { background: rgba(239, 68, 68, 0.16); border-color: rgba(239, 68, 68, 0.45); color: #fca5a5; }
    .badge.info { background: rgba(56, 189, 248, 0.16); border-color: rgba(56, 189, 248, 0.45); color: #7dd3fc; }

    .kpi-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 7px; }
    .kpi-grid.cols-2 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .kpi-grid.cols-4 { grid-template-columns: repeat(4, minmax(0, 1fr)); }
    .kpi {
      background: rgba(10, 16, 28, 0.72);
      border: 1px solid rgba(148, 163, 184, 0.13);
      border-radius: 9px; padding: 7px 8px; min-width: 0;
    }
    .kpi-label { font-size: 10px; color: #94a3b8; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .kpi-val { font-size: 13px; font-weight: 800; color: #f8fafc; margin-top: 2px; }
    .kpi-sub { font-size: 10px; color: #94a3b8; margin-top: 1px; }

    .pos { color: #34d399 !important; }
    .neg { color: #f87171 !important; }
    .gold { color: #fbbf24 !important; }
    .sky { color: #38bdf8 !important; }
    .warn-txt { color: #fcd34d !important; }

    .bar-wrap { margin-top: 6px; }
    .bar-track {
      height: 7px; border-radius: 99px; background: rgba(30, 41, 59, 0.9);
      overflow: hidden; border: 1px solid rgba(148, 163, 184, 0.15);
    }
    .bar-fill { height: 100%; background: linear-gradient(90deg, #10b981, #f59e0b); border-radius: 99px; transition: width .2s ease; }
    .bar-fill.over { background: linear-gradient(90deg, #f59e0b, #ef4444); }
    .bar-meta { display: flex; justify-content: space-between; font-size: 10.5px; color: #94a3b8; margin-top: 3px; }

    .row { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; }
    .field { display: flex; flex-direction: column; gap: 3px; flex: 1 1 95px; min-width: 0; }
    .field label { font-size: 10.5px; font-weight: 700; color: #94a3b8; }
    input[type="number"], input[type="text"], select, textarea {
      width: 100%; padding: 5px 8px; border-radius: 7px;
      border: 1px solid rgba(148, 163, 184, 0.24);
      background: rgba(9, 14, 24, 0.9); color: #f8fafc;
      font: 600 12px/1.3 Inter, system-ui, sans-serif; outline: none;
    }
    input[type="number"], input[type="text"], select { height: 30px; }
    textarea { min-height: 66px; resize: vertical; font-weight: 500; }
    input:focus, select:focus, textarea:focus { border-color: #f59e0b; box-shadow: 0 0 0 2px rgba(245, 158, 11, 0.18); }

    .chip-row { display: flex; flex-wrap: wrap; gap: 5px; margin-top: 6px; }
    .chip {
      border: 1px solid rgba(148, 163, 184, 0.24); background: rgba(30, 41, 59, 0.65); color: #cbd5e1;
      border-radius: 7px; padding: 4px 8px; font: 700 11px/1.2 Inter, system-ui, sans-serif; cursor: pointer;
    }
    .chip:hover { border-color: rgba(245, 158, 11, 0.55); color: #fde68a; }
    .chip.active { background: rgba(245, 158, 11, 0.2); border-color: rgba(245, 158, 11, 0.7); color: #fde68a; }

    table { width: 100%; border-collapse: collapse; font-size: 11.5px; }
    th {
      text-align: left; font-size: 10px; font-weight: 700; text-transform: uppercase;
      letter-spacing: 0.03em; color: #94a3b8; padding: 5px 4px;
      border-bottom: 1px solid rgba(148, 163, 184, 0.18);
    }
    td { padding: 6px 4px; border-bottom: 1px solid rgba(148, 163, 184, 0.09); vertical-align: middle; }
    tr:last-child td { border-bottom: 0; }
    th.r, td.r { text-align: right; }

    .callout {
      padding: 8px 10px; border-radius: 9px;
      border: 1px solid rgba(245, 158, 11, 0.35); background: rgba(245, 158, 11, 0.1);
      color: #fde68a; font-size: 11.5px;
    }
    .callout.ok { border-color: rgba(16, 185, 129, 0.35); background: rgba(16, 185, 129, 0.1); color: #a7f3d0; }
    .callout.bad { border-color: rgba(239, 68, 68, 0.4); background: rgba(239, 68, 68, 0.12); color: #fecaca; }
    .callout.info { border-color: rgba(56, 189, 248, 0.35); background: rgba(56, 189, 248, 0.1); color: #bae6fd; }

    .toggle-line {
      display: flex; align-items: center; justify-content: space-between; gap: 8px;
      padding: 6px 8px; border-radius: 8px;
      background: rgba(10, 16, 28, 0.65); border: 1px solid rgba(148, 163, 184, 0.12);
      font-size: 11.5px;
    }
    .toggle-line input[type="checkbox"] { width: 15px; height: 15px; accent-color: #f59e0b; cursor: pointer; }

    .foot {
      display: flex; align-items: center; justify-content: space-between; gap: 8px;
      padding: 7px 12px; border-top: 1px solid rgba(148, 163, 184, 0.14);
      background: rgba(11, 18, 31, 0.9); font-size: 10.5px; color: #94a3b8; flex: 0 0 auto;
    }
    .foot a { color: #fbbf24; text-decoration: none; font-weight: 700; }
    .foot a:hover { text-decoration: underline; }
    .tiny { font-size: 10.5px; color: #94a3b8; }
    .sep { height: 1px; background: rgba(148, 163, 184, 0.14); margin: 7px 0; }
    .strat-box {
      padding: 8px 9px; border-radius: 9px;
      border: 1px solid rgba(148, 163, 184, 0.16); background: rgba(10, 16, 28, 0.65);
    }
    .strat-box.best { border-color: rgba(16, 185, 129, 0.55); background: rgba(16, 185, 129, 0.08); }
  `;

  // ---- Tab Renderers ----
  function renderProdTab(s) {
    const rawComp = s.rawCompany;
    const mfgComp = s.mfgCompany;
    const rawRate = s.rawRate;
    const mfgRate = s.mfgRate;
    const pctCap = Math.min(100, (s.workEnergyToday / s.threshold) * 100);
    const overCap = s.workEnergyToday > s.threshold;

    const rawOptions = s.rawList.length
      ? s.rawList
          .map(
            (c) =>
              `<option value="${esc(c.id)}" ${rawComp && c.id === rawComp.id ? 'selected' : ''}>${esc(
                c.name
              )} (${esc(Core.itemDisplayName(c.produces, c.tier))} · Lv ${Core.toNum(c.level, 1)})</option>`
          )
          .join('')
      : `<option value="">Belum ada pabrik RAW terdeteksi</option>`;

    const mfgOptions = s.mfgList.length
      ? s.mfgList
          .map(
            (c) =>
              `<option value="${esc(c.id)}" ${mfgComp && c.id === mfgComp.id ? 'selected' : ''}>${esc(
                c.name
              )} (${esc(Core.itemDisplayName(c.produces, c.tier))} · Lv ${Core.toNum(c.level, 1)})</option>`
          )
          .join('')
      : `<option value="">Belum ada pabrik Manufaktur terdeteksi</option>`;

    const rawItemName = Core.itemDisplayName(s.rawItemType, 'T1');
    const mfgItemName = Core.itemDisplayName(s.mfgItemType, s.mfgTier);
    const shiftsNeededToCap = Math.ceil(s.remainToThreshold / Math.max(1, s.energyMax));
    const canFinishBeforeReset = shiftsNeededToCap <= s.timers.maxDrinkCyclesBeforeReset;

    const rows = [
      { label: `1 Shift Penuh (${fmtInt(s.energyMax)} E)`, sim: s.sims.oneShift, note: 'Dari posisi energi hari ini' },
      {
        label: `Sisa ke ${fmtInt(s.threshold)}`,
        sim: s.sims.remainToCap,
        note:
          s.remainToThreshold > 0
            ? `100% eff · ${shiftsNeededToCap}× minum (${canFinishBeforeReset ? 'sempat sblm reset' : 'mepet reset UTC!'})`
            : 'Sudah melewati ambang lembur!'
      },
      { label: `Full 0 → ${fmtInt(s.threshold)}`, sim: s.sims.fullFreshCap, note: 'Target harian optimal penuh' },
      {
        label: `Habis Semua ED (${fmtInt(s.energyDrinks)})`,
        sim: s.sims.allEd,
        note:
          s.sims.allEd.overtimeEnergyUsed > 0
            ? `Lembur ${fmtInt(s.sims.allEd.overtimeEnergyUsed)} E · Hilang ${fmtInt(s.sims.allEd.lostToOvertime)} unit`
            : 'Semua ED di zona 100%'
      },
      {
        label:
          state.customEnergyMode === 'target'
            ? `Target Harian ${fmtInt(state.customEnergyValue)} E`
            : `Tambah +${fmtInt(state.customEnergyValue)} E`,
        sim: s.sims.custom,
        note:
          s.sims.custom.overtimeEnergyUsed > 0
            ? `Eff akhir ${fmtPct(s.sims.custom.endMarginalEfficiency)} · Hilang ${fmtInt(s.sims.custom.lostToOvertime)}`
            : `Eff akhir ${fmtPct(s.sims.custom.endMarginalEfficiency)}`
      }
    ];

    const tableRowsHtml = rows
      .map((r) => {
        const sellNet = Core.calcGlobalSellProceeds(
          r.sim.netUnits,
          s.rawPriceGold,
          s.taxes.effectiveExportTaxRate
        ).netGold;
        const edCost = r.sim.addEnergy * state.edCostGold;
        const profit = sellNet - edCost;
        const marginPct = Core.calcMarginPct(profit, sellNet);
        return `
          <tr>
            <td><strong>${esc(r.label)}</strong><div class="tiny">${esc(r.note)}</div></td>
            <td class="r num">${fmtInt(r.sim.addEnergy)}</td>
            <td class="r num"><strong class="gold">${fmtInt(r.sim.netUnits)}</strong><div class="tiny">pjk ${fmtInt(r.sim.taxUnits)}</div></td>
            <td class="r num">
              <strong class="${profit >= 0 ? 'pos' : 'neg'}">${s.rawPriceGold > 0 ? fmtSignedGold(profit, 1) : '—'}</strong>
              <div class="tiny">${s.rawPriceGold > 0 ? `Mgn ${fmtDec(marginPct, 1)}%` : `HPP ${fmtGold(edCost, 1)}`}</div>
            </td>
          </tr>`;
      })
      .join('');

    const stopE = s.econ.raw.overtimeStopE;
    const stopChainE = s.econ.integrated.overtimeStopE;
    const stopCallout =
      s.rawPriceGold > 0
        ? stopE > 0
          ? `<div class="callout ${s.workEnergyToday > stopE ? 'bad' : 'info'}">
              <strong>Batas Stop Lembur Optimal (HPP ${fmtGold(state.edCostGold)}/ED):</strong><br>
              • Jual ${esc(rawItemName)} (${fmtGold(s.rawPriceGold)}): berhenti di <strong class="num">${fmtInt(stopE)} E/hari</strong> (di atas ini tiap ED rugi).<br>
              ${
                mfgRate && s.mfgPriceGold > 0 && stopChainE > 0
                  ? `• Rantai Mandiri → ${esc(mfgItemName)} (${fmtGold(s.mfgPriceGold)}): berhenti di <strong class="num">${fmtInt(stopChainE)} E/hari</strong>.`
                  : ''
              }
            </div>`
          : `<div class="callout bad"><strong>Peringatan:</strong> Pada harga ${esc(rawItemName)} ${fmtGold(s.rawPriceGold)} &amp; HPP ${fmtGold(state.edCostGold)}/ED, produksi langsung saat ini belum menutup HPP ED bahkan sebelum lembur.</div>`
        : '';

    const chainHtml =
      rawRate && mfgRate
        ? `
      <div class="card">
        <div class="card-hd">
          <span class="card-title">Rantai Mandiri: ${esc(rawItemName)} → ${esc(mfgItemName)}</span>
          <span class="badge info">1 ${esc(mfgItemName)} = ${fmtInt(s.rawReq.unitsPerOutput)} ${esc(rawItemName)}</span>
        </div>
        <div class="tiny" style="margin-bottom:7px;">
          Rasio energi optimal: <strong class="num">${fmtPct(s.econ.integrated.rawEnergyShareRatio)}</strong> pabrik RAW ·
          <strong class="num">${fmtPct(s.econ.integrated.mfgEnergyShareRatio)}</strong> pabrik ${esc(mfgItemName)}
          (1 shift ${fmtInt(s.energyMax)} E di ${esc(mfgComp.name)} = <strong class="num">${fmtInt(s.sims.mfgOneShift.netUnits)}</strong> ${esc(mfgItemName)}, butuh ${fmtInt(s.storage.mfgRawNeededPerShift)} bahan).
        </div>
        <div class="kpi-grid cols-2">
          <div class="kpi">
            <div class="kpi-label">Full 0 → ${fmtInt(s.threshold)} E</div>
            <div class="kpi-val num gold">${fmtInt(s.sims.chainFullCap.mfgProduced)} ${esc(mfgItemName)}</div>
            <div class="kpi-sub num">RAW ${fmtInt(s.sims.chainFullCap.rawEnergy)} E (${fmtInt(s.sims.chainFullCap.rawProduced)}) + Rakit ${fmtInt(s.sims.chainFullCap.mfgEnergy)} E</div>
          </div>
          <div class="kpi">
            <div class="kpi-label">Habis Semua ED (${fmtInt(s.energyDrinks)} E)</div>
            <div class="kpi-val num gold">${fmtInt(s.sims.chainAllEd.mfgProduced)} ${esc(mfgItemName)}</div>
            <div class="kpi-sub num">RAW ${fmtInt(s.sims.chainAllEd.rawEnergy)} E + Rakit ${fmtInt(s.sims.chainAllEd.mfgEnergy)} E</div>
          </div>
        </div>
      </div>`
        : '';

    return `
      <div class="card">
        <div class="card-hd">
          <span class="card-title">Status Energi &amp; Lembur Hari Ini</span>
          <span class="badge ${overCap ? 'warn' : 'ok'}">${overCap ? `Lembur · ${fmtPct(s.curMarginalEff)}` : 'Efisiensi 100%'}</span>
        </div>
        <div class="kpi-grid">
          <div class="kpi">
            <div class="kpi-label">Kerja Hari Ini</div>
            <div class="kpi-val num">${fmtInt(s.workEnergyToday)}</div>
            <div class="kpi-sub num">Ambang ${fmtInt(s.threshold)} ${s.isPremium ? '(Prem)' : '(Std)'}</div>
          </div>
          <div class="kpi">
            <div class="kpi-label">Sisa ke ${fmtInt(s.threshold)}</div>
            <div class="kpi-val num ${s.remainToThreshold > 0 ? 'pos' : 'warn-txt'}">${fmtInt(s.remainToThreshold)}</div>
            <div class="kpi-sub num">~${fmtInt(shiftsNeededToCap)} shift (${fmtDur(shiftsNeededToCap * 600)})</div>
          </div>
          <div class="kpi">
            <div class="kpi-label">Stok ED (${esc(s.drinksSource)})</div>
            <div class="kpi-val num sky">${fmtInt(s.energyDrinks)}</div>
            <div class="kpi-sub num">Bar ${fmtInt(s.liveEnergy)}/${fmtInt(s.energyMax)}</div>
          </div>
        </div>
        <div class="bar-wrap">
          <div class="bar-track"><div class="bar-fill ${overCap ? 'over' : ''}" style="width:${pctCap.toFixed(1)}%"></div></div>
          <div class="bar-meta num">
            <span>0</span>
            <span>${fmtPct(s.workEnergyToday / s.threshold, 1)} dari ambang lembur</span>
            <span>${fmtInt(s.threshold)}</span>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-hd">
          <span class="card-title">Pabrik Aktif (Otomatis Live)</span>
          <span class="badge">Lv ${fmtInt(s.level)} · Eco ${fmtInt(s.economySkill)} · Edu ${fmtInt(s.education)}</span>
        </div>
        <div class="row">
          <div class="field"><label for="sel-raw">Pabrik Bahan Baku (RAW)</label><select id="sel-raw">${rawOptions}</select></div>
          <div class="field"><label for="sel-mfg">Pabrik Manufaktur (T1–T5)</label><select id="sel-mfg">${mfgOptions}</select></div>
        </div>
        ${
          rawRate
            ? `<div class="tiny" style="margin-top:7px;">
                <strong>${esc(rawComp.name)}</strong> (${esc(rawRate.regionName)}, Mahkota ×${fmtDec(rawRate.crown, 2)}, Konvoi +${fmtPct(rawRate.convoyInd, 0)}, Pjk Prod ${fmtPct(rawRate.rawTaxRate, 1)}):<br>
                Laju <strong class="num">${fmtDec(rawRate.u, 2)}</strong> / 10 E → <strong class="num pos">${fmtDec(rawRate.estNetPer1E, 3)} ${esc(rawItemName)} bersih / 1 ED</strong>
                (M_skill ${fmtDec(rawRate.mSkill, 2)} × m_co ${fmtDec(rawRate.mCompany, 2)} × m_ind ${fmtDec(rawRate.mIndustry, 3)} × 0.9)
              </div>`
            : `<div class="tiny" style="margin-top:7px;">Menunggu data pabrik dari /api/companies…</div>`
        }
      </div>

      <div class="card">
        <div class="card-hd">
          <span class="card-title">Simulasi Hasil ${esc(rawItemName)} &amp; Lembur</span>
          <span class="badge ok">Per Shift ${fmtInt(s.energyMax)} E</span>
        </div>
        <div class="row" style="margin-bottom:6px;">
          <div class="field" style="flex:0 0 110px;">
            <label for="inp-ed-mode">Mode Input</label>
            <select id="inp-ed-mode">
              <option value="target" ${state.customEnergyMode === 'target' ? 'selected' : ''}>Target Harian</option>
              <option value="add" ${state.customEnergyMode === 'add' ? 'selected' : ''}>Tambah ED/E</option>
            </select>
          </div>
          <div class="field">
            <label for="inp-ed-val">${state.customEnergyMode === 'target' ? 'Total Energi Harian' : 'Tambahan Energi/ED'}</label>
            <input id="inp-ed-val" type="number" min="0" step="500" value="${esc(state.customEnergyValue)}">
          </div>
          <div class="field" style="flex:0 0 100px;">
            <label for="inp-ed-stock">Stok ED (Edit)</label>
            <input id="inp-ed-stock" type="number" min="0" step="100" placeholder="${fmtInt(s.energyDrinks)}" value="${esc(state.overrides.energyDrinks)}">
          </div>
        </div>
        <div class="chip-row" style="margin-bottom:8px;">
          ${[12500, 15000, 17500, 20000, 25000, 30000]
            .map(
              (v) =>
                `<button type="button" class="chip ${
                  state.customEnergyMode === 'target' && state.customEnergyValue === v ? 'active' : ''
                }" data-preset-energy="${v}">${fmtInt(v)}</button>`
            )
            .join('')}
        </div>
        <table>
          <thead>
            <tr><th>Skenario</th><th class="r">Energi</th><th class="r">${esc(rawItemName)}</th><th class="r">Untung &amp; Margin*</th></tr>
          </thead>
          <tbody>${tableRowsHtml}</tbody>
        </table>
        <div class="tiny" style="margin-top:6px;">*Untung = Hasil jual bersih Global Market (${fmtGold(s.rawPriceGold)}, bea ekspor ${fmtPct(s.taxes.effectiveExportTaxRate, 1)}) − HPP ED (${fmtGold(state.edCostGold)}/ED). Mgn = Margin (% dari omzet bersih).</div>
      </div>

      ${stopCallout}
      ${chainHtml}
    `;
  }

  function renderProfitTab(s) {
    const rawItemName = Core.itemDisplayName(s.rawItemType, 'T1');
    const mfgItemName = Core.itemDisplayName(s.mfgItemType, s.mfgTier);
    const ec = s.econ;
    const tx = s.taxes;

    const rawDepthHtml = s.rawBook.depth.length
      ? s.rawBook.depth.slice(0, 3).map((d) => `<span class="badge num">${fmtGold(d.priceGold)} (${fmtInt(d.volume)})</span>`).join(' ')
      : '<span class="tiny">Order book kosong / belum sync</span>';
    const mfgDepthHtml = s.mfgBook.depth.length
      ? s.mfgBook.depth.slice(0, 3).map((d) => `<span class="badge num">${fmtGold(d.priceGold)} (${fmtInt(d.volume)})</span>`).join(' ')
      : '<span class="tiny">Order book kosong / belum sync</span>';

    const myListings = state.globalMarketMine.filter(
      (o) => !o.cancelledAt && !o.expiredAt && !o.expired && Core.toNum(o.remaining ?? o.quantity, 0) > 0
    );
    const myListHtml = myListings.length
      ? `<div class="sep"></div>
         <div class="tiny" style="margin-bottom:4px;"><strong>Radar Listing Aktifmu di Global Market:</strong></div>
         <div style="display:flex;flex-direction:column;gap:4px;">
           ${myListings
             .map((o) => {
               const qty = Core.toNum(o.remaining ?? o.quantity, 0);
               const price = Core.centiToGold(o.pricePerUnit, 0);
               const key = o.slotKey || `${String(o.itemType || '').toUpperCase()}:${String(o.tier || 'T1').toUpperCase()}`;
               const best = state.globalBook[key]?.bestAsk || 0;
               const undercutDiff = best > 0 ? price - best : 0;
               const hppRef = key === s.rawSlotKey ? ec.raw.hppPerUnit : key === s.mfgSlotKey ? ec.integrated.hppPerUnit : 0;
               const netProceeds = Core.calcGlobalSellProceeds(qty, price, tx.effectiveExportTaxRate).netGold;
               const estProfit = hppRef > 0 ? netProceeds - hppRef * qty : 0;
               const estMargin = hppRef > 0 ? Core.calcMarginPct(estProfit, netProceeds) : 0;
               const statusBadge =
                 best <= 0
                   ? '<span class="badge">Menunggu pasar</span>'
                   : undercutDiff <= 0.0001
                   ? '<span class="badge ok">Termurah ✓</span>'
                   : `<span class="badge warn">Kalah +${fmtGold(undercutDiff)} vs ${fmtGold(best)}</span>`;
               return `<div class="toggle-line">
                 <div class="num">
                   <strong>${esc(Core.itemDisplayName(o.itemType, o.tier))} ×${fmtInt(qty)}</strong> @ <span class="gold">${fmtGold(price)}</span>
                   ${hppRef > 0 ? `<div class="tiny">Est. Untung <strong class="${estProfit >= 0 ? 'pos' : 'neg'}">${fmtSignedGold(estProfit, 1)}</strong> · Margin <strong>${fmtDec(estMargin, 1)}%</strong></div>` : ''}
                 </div>
                 ${statusBadge}
               </div>`;
             })
             .join('')}
         </div>`
      : '';

    const fxRate = state.localAndFx.bestLocalPerGold;
    const channelRows = [
      { name: `Global Market (${fmtGold(s.rawPriceGold)})`, netUnit: ec.raw.netSellPrice, profit1E: ec.raw.profitPer1E, margin: ec.raw.marginPct },
      { name: `Bank Dunia Buyback (sisa ${fmtGold(state.bankBuyback.remainingBudgetGold, 0)})`, netUnit: ec.raw.buybackPrice, profit1E: ec.raw.buybackProfitPer1E, margin: ec.raw.buybackMarginPct }
    ];
    if (ec.raw.localGoldEq > 0) {
      channelRows.push({
        name: `Pasar Lokal ${esc(tx.currencyCode)} → Valas (${fmtDec(fxRate, 2)}/g)`,
        netUnit: ec.raw.localGoldEq,
        profit1E: ec.raw.localProfitPer1E,
        margin: ec.raw.localMarginPct
      });
    }
    const bestChanNet = Math.max(...channelRows.map((c) => c.netUnit));

    return `
      <div class="card">
        <div class="card-hd">
          <span class="card-title">Pajak Negara &amp; Parameter Pasar Live</span>
          <span class="badge ${tx.sellerIsWto ? 'ok' : ''}">${esc(tx.stateName)}${tx.sellerIsWto ? ' · WTO' : ''}</span>
        </div>
        <div class="kpi-grid cols-4" style="margin-bottom:8px;">
          <div class="kpi"><div class="kpi-label">Pjk Prod</div><div class="kpi-val num">${fmtPct(tx.prodTaxRate, 1)}</div></div>
          <div class="kpi"><div class="kpi-label">Bea Ekspor</div><div class="kpi-val num">${fmtPct(tx.effectiveExportTaxRate, 1)}</div></div>
          <div class="kpi"><div class="kpi-label">Bea Impor</div><div class="kpi-val num">${fmtPct(tx.effectiveImportTaxRate, 1)}</div></div>
          <div class="kpi"><div class="kpi-label">Pjk Lokal</div><div class="kpi-val num">${fmtPct(tx.incomeTaxRate, 1)}</div></div>
        </div>

        <div class="row" style="margin-bottom:7px;">
          <div class="field" style="flex:0 0 92px;"><label for="inp-ed-cost">HPP ED (g)</label><input id="inp-ed-cost" type="number" min="0" step="0.01" value="${esc(state.edCostGold)}"></div>
          <div class="field" style="flex:0 0 100px;">
            <label for="sel-target-mode">Basis Target</label>
            <select id="sel-target-mode">
              <option value="margin" ${state.targetMode === 'margin' ? 'selected' : ''}>Margin (%)</option>
              <option value="roi" ${state.targetMode === 'roi' ? 'selected' : ''}>ROI/Markup (%)</option>
            </select>
          </div>
          <div class="field" style="flex:0 0 72px;"><label for="inp-margin">Target %</label><input id="inp-margin" type="number" min="0" max="950" step="5" value="${esc(state.targetPct)}"></div>
          <div class="field">
            <label for="sel-eff-mode">Efisiensi</label>
            <select id="sel-eff-mode">
              <option value="normal" ${state.profitEffMode === 'normal' ? 'selected' : ''}>100%</option>
              <option value="current" ${state.profitEffMode === 'current' ? 'selected' : ''}>Kini ${fmtPct(s.curMarginalEff, 0)}</option>
            </select>
          </div>
        </div>

        <label class="toggle-line" style="cursor:pointer;">
          <span>Pembeli sesama anggota <strong>WTO</strong> (Bea Ekspor &amp; Impor = 0%)</span>
          <input id="chk-wto-buyer" type="checkbox" ${state.assumeWtoBuyer ? 'checked' : ''}>
        </label>

        <div class="sep"></div>
        <div class="tiny"><strong>Global Market — ${esc(rawItemName)}</strong> (Avg 24j: <span class="num">${fmtGold(s.rawBook.avg24h, 4)}</span> · Buyback Bank: <span class="num">${fmtGold(s.rawBuyback.pricePerUnitGold, 4)}</span>)</div>
        <div class="chip-row" style="margin-bottom:6px;">${rawDepthHtml}</div>
        <div class="tiny"><strong>Global Market — ${esc(mfgItemName)}</strong> (Avg 24j: <span class="num">${fmtGold(s.mfgBook.avg24h, 3)}</span>)</div>
        <div class="chip-row">${mfgDepthHtml}</div>
        ${myListHtml}
      </div>

      <div class="callout ok">
        <strong>Strategi Paling Cuan Saat Ini:</strong> ${esc(ec.bestStrategyLabel)}
        ${
          s.rawRate && s.mfgRate
            ? `<div class="tiny" style="color:#d1fae5;margin-top:2px;">Selisih Mandiri ${esc(mfgItemName)} vs Jual ${esc(rawItemName)}: <strong class="num">${fmtSignedGold(ec.integrated.deltaVsRawPer1E, 4)}/ED</strong> (${fmtSignedGold(ec.integrated.deltaVsRawPer1E * s.threshold, 1)} per ${fmtInt(s.threshold)} E).</div>`
            : ''
        }
      </div>

      <div class="card">
        <div class="card-hd">
          <span class="card-title">Untung Gold, Margin &amp; ROI (HPP Energy Drink)</span>
          <span class="badge">Eff ${fmtPct(ec.effFactor, 0)}</span>
        </div>
        <div style="display:flex;flex-direction:column;gap:7px;">
          <div class="strat-box ${ec.bestStrategy === 'RAW_DIRECT' ? 'best' : ''}">
            <div class="card-hd" style="margin-bottom:5px;">
              <strong>1. Jual ${esc(rawItemName)} @ ${fmtGold(s.rawPriceGold)}</strong>
              <span class="badge ${ec.raw.profitPer1E >= 0 ? 'ok' : 'bad'} num">Margin ${fmtDec(ec.raw.marginPct, 1)}% · ROI ${fmtSignedPctVal(ec.raw.roiPct, 1)}</span>
            </div>
            <div class="kpi-grid cols-4">
              <div class="kpi"><div class="kpi-label">HPP / Unit</div><div class="kpi-val num">${fmtGold(ec.raw.hppPerUnit, 4)}</div></div>
              <div class="kpi"><div class="kpi-label">Untung / ED</div><div class="kpi-val num ${ec.raw.profitPer1E >= 0 ? 'pos' : 'neg'}">${fmtSignedGold(ec.raw.profitPer1E, 4)}</div></div>
              <div class="kpi"><div class="kpi-label">Untung / 100</div><div class="kpi-val num ${ec.raw.profitPer100 >= 0 ? 'pos' : 'neg'}">${fmtSignedGold(ec.raw.profitPer100, 2)}</div></div>
              <div class="kpi"><div class="kpi-label">Untung / ${fmtInt(s.threshold)}</div><div class="kpi-val num ${ec.raw.profitPer1E >= 0 ? 'pos' : 'neg'}">${fmtSignedGold(ec.raw.profitPer1E * s.threshold, 1)}</div></div>
            </div>
          </div>

          <div class="strat-box ${ec.bestStrategy === 'INTEGRATED' ? 'best' : ''}">
            <div class="card-hd" style="margin-bottom:5px;">
              <strong>2. Mandiri: ${esc(rawItemName)} → ${esc(mfgItemName)} @ ${fmtGold(s.mfgPriceGold)}</strong>
              <span class="badge ${ec.integrated.profitPer1E >= 0 ? 'ok' : 'bad'} num">Margin ${fmtDec(ec.integrated.marginPct, 1)}% · ROI ${fmtSignedPctVal(ec.integrated.roiPct, 1)}</span>
            </div>
            <div class="kpi-grid cols-4">
              <div class="kpi"><div class="kpi-label">HPP ED / Unit</div><div class="kpi-val num">${fmtGold(ec.integrated.hppPerUnit, 3)}</div><div class="kpi-sub num">${fmtDec(ec.integrated.totalEnergyPerMfg, 2)} E</div></div>
              <div class="kpi"><div class="kpi-label">Untung / Unit</div><div class="kpi-val num ${ec.integrated.profitPerUnit >= 0 ? 'pos' : 'neg'}">${fmtSignedGold(ec.integrated.profitPerUnit, 3)}</div></div>
              <div class="kpi"><div class="kpi-label">Untung / ED</div><div class="kpi-val num ${ec.integrated.profitPer1E >= 0 ? 'pos' : 'neg'}">${fmtSignedGold(ec.integrated.profitPer1E, 4)}</div></div>
              <div class="kpi"><div class="kpi-label">Untung / ${fmtInt(s.threshold)}</div><div class="kpi-val num ${ec.integrated.profitPer1E >= 0 ? 'pos' : 'neg'}">${fmtSignedGold(ec.integrated.profitPer1E * s.threshold, 1)}</div></div>
            </div>
          </div>

          <div class="strat-box ${ec.bestStrategy === 'MARKET_CRAFT' ? 'best' : ''}">
            <div class="card-hd" style="margin-bottom:5px;">
              <strong>3. Beli ${esc(rawItemName)} Market → Rakit ${esc(mfgItemName)}</strong>
              <span class="badge ${ec.marketCraft.profitPer1E >= 0 ? 'ok' : 'bad'} num">Margin ${fmtDec(ec.marketCraft.marginPct, 1)}% · ROI ${fmtSignedPctVal(ec.marketCraft.roiPct, 1)}</span>
            </div>
            <div class="kpi-grid cols-4">
              <div class="kpi"><div class="kpi-label">Modal Total</div><div class="kpi-val num">${fmtGold(ec.marketCraft.hppPerUnit, 3)}</div><div class="kpi-sub num">Bhn ${fmtGold(ec.marketCraft.marketRawBuyCost, 2)}</div></div>
              <div class="kpi"><div class="kpi-label">Untung / Unit</div><div class="kpi-val num ${ec.marketCraft.profitPerUnit >= 0 ? 'pos' : 'neg'}">${fmtSignedGold(ec.marketCraft.profitPerUnit, 3)}</div></div>
              <div class="kpi"><div class="kpi-label">Untung / ED</div><div class="kpi-val num ${ec.marketCraft.profitPer1E >= 0 ? 'pos' : 'neg'}">${fmtSignedGold(ec.marketCraft.profitPer1E, 4)}</div></div>
              <div class="kpi"><div class="kpi-label">Untung / Shift</div><div class="kpi-val num ${ec.marketCraft.profitPer1E >= 0 ? 'pos' : 'neg'}">${fmtSignedGold(ec.marketCraft.profitPer1E * s.energyMax, 1)}</div></div>
            </div>
          </div>
        </div>
        <div class="tiny" style="margin-top:6px;"><strong>Margin</strong> = Untung ÷ Harga Jual Bersih · <strong>ROI</strong> = Untung ÷ Modal (HPP Energy Drink).</div>
      </div>

      <div class="card">
        <div class="card-hd">
          <span class="card-title">Rekomendasi Harga Jual Global Market</span>
          <span class="badge warn">Target ${state.targetMode === 'margin' ? 'Margin' : 'ROI'} ${fmtInt(state.targetPct)}%</span>
        </div>
        <table>
          <thead>
            <tr><th>Produk</th><th class="r">Impas</th><th class="r">Target</th><th class="r">Rekomendasi</th></tr>
          </thead>
          <tbody>
            <tr>
              <td><strong>${esc(rawItemName)}</strong><div class="tiny">Pasar ${fmtGold(s.rawPriceGold)}</div></td>
              <td class="r num">${fmtGold(ec.raw.rec.breakEven)}</td>
              <td class="r num">${fmtGold(ec.raw.rec.targetPrice)}</td>
              <td class="r num"><strong class="gold">${fmtGold(ec.raw.rec.recommended)}</strong><div class="tiny pos">Mgn ${fmtDec(ec.raw.rec.recMarginPct, 1)}%</div></td>
            </tr>
            <tr>
              <td><strong>${esc(mfgItemName)}</strong><div class="tiny">Pasar ${fmtGold(s.mfgPriceGold)}</div></td>
              <td class="r num">${fmtGold(ec.integrated.rec.breakEven)}</td>
              <td class="r num">${fmtGold(ec.integrated.rec.targetPrice)}</td>
              <td class="r num"><strong class="gold">${fmtGold(ec.integrated.rec.recommended)}</strong><div class="tiny pos">Mgn ${fmtDec(ec.integrated.rec.recMarginPct, 1)}%</div></td>
            </tr>
          </tbody>
        </table>
        <div class="tiny" style="margin-top:7px;">
          • <strong>${esc(rawItemName)}:</strong> ${esc(ec.raw.rec.strategyNote)}<br>
          • <strong>${esc(mfgItemName)}:</strong> ${esc(ec.integrated.rec.strategyNote)}
        </div>
      </div>

      <div class="card">
        <div class="card-hd">
          <span class="card-title">Perbandingan Kanal Jual ${esc(rawItemName)}</span>
          <span class="badge info">Net Gold Eq</span>
        </div>
        <table>
          <thead>
            <tr><th>Kanal</th><th class="r">Net / Unit</th><th class="r">Untung / ED</th><th class="r">Margin</th></tr>
          </thead>
          <tbody>
            ${channelRows
              .map(
                (ch) => `<tr>
                  <td>${ch.netUnit === bestChanNet && bestChanNet > 0 ? '🏆 ' : ''}${ch.name}</td>
                  <td class="r num">${fmtGold(ch.netUnit, 4)}</td>
                  <td class="r num ${ch.profit1E >= 0 ? 'pos' : 'neg'}">${fmtSignedGold(ch.profit1E, 4)}</td>
                  <td class="r num">${fmtDec(ch.margin, 1)}%</td>
                </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  function renderFactoryOpsTab(s) {
    const rawComp = s.rawCompany;
    const mfgComp = s.mfgCompany;
    const st = s.storage;
    const rawItemName = Core.itemDisplayName(s.rawItemType, 'T1');
    const mfgItemName = Core.itemDisplayName(s.mfgItemType, s.mfgTier);
    const rawFillPct = Math.min(100, (st.rawProducedStock / Math.max(1, st.rawOutputCap)) * 100);
    const mfgRawFillPct = Math.min(100, (st.mfgRawStock / Math.max(1, st.mfgRawCap)) * 100);
    const uRaw = s.upgrades.raw;
    const uMfg = s.upgrades.mfg;
    const convoyExpireSec = s.convoy.earliestExpireAt
      ? Math.max(0, Math.floor((Date.parse(s.convoy.earliestExpireAt) - Date.now()) / 1000))
      : null;

    return `
      <div class="card">
        <div class="card-hd">
          <span class="card-title">Monitor Gudang &amp; Anti-Macet Pabrik</span>
          <span class="badge ${st.mfgCraftableNow < s.sims.mfgOneShift.netUnits ? 'warn' : 'ok'}">Live Stok</span>
        </div>
        ${
          rawComp
            ? `<div style="margin-bottom:9px;">
                <div class="row" style="justify-content:space-between;">
                  <strong>${esc(rawComp.name)} (Lv ${Core.toNum(rawComp.level, 1)})</strong>
                  <span class="num tiny">${fmtInt(st.rawProducedStock)} / ${fmtInt(st.rawOutputCap)} (${fmtDec(rawFillPct, 1)}%)</span>
                </div>
                <div class="bar-wrap">
                  <div class="bar-track"><div class="bar-fill ${rawFillPct > 85 ? 'over' : ''}" style="width:${rawFillPct.toFixed(1)}%"></div></div>
                  <div class="bar-meta num">
                    <span>Sisa ruang: ${fmtInt(st.rawSpaceLeft)} ${esc(rawItemName)}</span>
                    <span>Muat ~${fmtInt(st.rawShiftsUntilFull)} shift (${fmtInt(st.rawShiftsUntilFull * s.energyMax)} E)</span>
                  </div>
                </div>
              </div>`
            : ''
        }
        ${
          mfgComp
            ? `<div>
                <div class="row" style="justify-content:space-between;">
                  <strong>${esc(mfgComp.name)} (Lv ${Core.toNum(mfgComp.level, 1)})</strong>
                  <span class="num tiny">Bahan: ${fmtInt(st.mfgRawStock)} / ${fmtInt(st.mfgRawCap)} (${fmtDec(mfgRawFillPct, 1)}%)</span>
                </div>
                <div class="bar-wrap">
                  <div class="bar-track"><div class="bar-fill ${st.mfgCraftableNow < s.sims.mfgOneShift.netUnits ? 'over' : ''}" style="width:${Math.max(2, mfgRawFillPct).toFixed(1)}%"></div></div>
                  <div class="bar-meta num">
                    <span>Cukup untuk <strong class="gold">${fmtInt(st.mfgCraftableNow)}</strong> ${esc(mfgItemName)} (~${fmtInt(st.mfgEnergyForStock)} E)</span>
                    <span>1 shift butuh ${fmtInt(st.mfgRawNeededPerShift)} bahan</span>
                  </div>
                </div>
                <div class="tiny" style="margin-top:5px;">
                  Kebutuhan transfer bahan untuk kerja di ${esc(mfgComp.name)}:
                  <span class="badge num">5 shift = ${fmtInt(st.mfgRawNeededPerShift * 5)}</span>
                  <span class="badge num">10 shift = ${fmtInt(st.mfgRawNeededPerShift * 10)}</span>
                </div>
              </div>`
            : ''
        }
      </div>

      <div class="card">
        <div class="card-hd">
          <span class="card-title">Kalkulator Balik Modal (ROI) Upgrade Pabrik</span>
          <span class="badge info">Basis ${fmtInt(s.threshold)} E/hari</span>
        </div>
        <div class="row" style="margin-bottom:6px;">
          <div class="field"><label for="inp-up-raw-g">Upgrade RAW (Gold)</label><input id="inp-up-raw-g" type="number" min="0" value="${esc(state.upgradeRawGold)}"></div>
          <div class="field"><label for="inp-up-raw-b">Bakar Besi RAW</label><input id="inp-up-raw-b" type="number" min="0" value="${esc(state.upgradeRawBurn)}"></div>
        </div>
        ${
          uRaw
            ? `<div class="strat-box" style="margin-bottom:8px;">
                <div class="card-hd" style="margin-bottom:4px;">
                  <strong>${esc(rawComp?.name || 'Pabrik RAW')} Lv ${s.rawRate.compLevel} → ${s.rawRate.compLevel + 1}</strong>
                  <span class="badge warn num">Balik modal ${Number.isFinite(uRaw.paybackDays) ? `${fmtDec(uRaw.paybackDays, 1)} hari` : '—'}</span>
                </div>
                <div class="tiny num">
                  Total biaya: <strong>${fmtGold(uRaw.totalUpgradeCostGold, 1)}</strong> ·
                  Tambahan output: <strong class="pos">+${fmtInt(uRaw.extraUnitsPerDay)} ${esc(rawItemName)}/hari</strong> (+${fmtGold(uRaw.extraGoldPerDay, 2)}/hari).
                </div>
              </div>`
            : ''
        }

        <div class="row" style="margin-bottom:6px;">
          <div class="field"><label for="inp-up-mfg-g">Upgrade MFG (Gold)</label><input id="inp-up-mfg-g" type="number" min="0" value="${esc(state.upgradeMfgGold)}"></div>
          <div class="field"><label for="inp-up-mfg-b">Bakar Besi MFG</label><input id="inp-up-mfg-b" type="number" min="0" value="${esc(state.upgradeMfgBurn)}"></div>
        </div>
        ${
          uMfg
            ? `<div class="strat-box">
                <div class="card-hd" style="margin-bottom:4px;">
                  <strong>${esc(mfgComp?.name || 'Pabrik MFG')} Lv ${s.mfgRate.compLevel} → ${s.mfgRate.compLevel + 1}</strong>
                  <span class="badge info num">Balik modal ${Number.isFinite(uMfg.paybackDays) ? `${fmtDec(uMfg.paybackDays, 1)} hari` : '—'}</span>
                </div>
                <div class="tiny num">
                  Total biaya: <strong>${fmtGold(uMfg.totalUpgradeCostGold, 1)}</strong> ·
                  Tambahan rakitan (+2% base): <strong class="pos">+${fmtInt(uMfg.extraUnitsPerDay)} ${esc(mfgItemName)}/hari</strong>.
                </div>
              </div>`
            : ''
        }
      </div>

      ${
        uRaw
          ? `<div class="card">
              <div class="card-hd">
                <span class="card-title">Prioritas Latihan Stat (Dampak per ${fmtInt(s.threshold)} E)</span>
                <span class="badge ok">Auto-Hitung</span>
              </div>
              <div class="kpi-grid">
                <div class="kpi"><div class="kpi-label">+1 Economy</div><div class="kpi-val num pos">+${fmtDec(uRaw.gainPlus1EcoUnits, 1)}</div><div class="kpi-sub">${esc(rawItemName)} / hari</div></div>
                <div class="kpi"><div class="kpi-label">+1 Education</div><div class="kpi-val num sky">+${fmtDec(uRaw.gainPlus1EduUnits, 1)}</div><div class="kpi-sub">${esc(rawItemName)} / hari</div></div>
                <div class="kpi"><div class="kpi-label">+1 Level</div><div class="kpi-val num gold">+${fmtDec(uRaw.gainPlus1LvUnits, 1)}</div><div class="kpi-sub">${esc(rawItemName)} / hari</div></div>
              </div>
              <div class="tiny" style="margin-top:6px;">
                Konvoi aktif: <strong>${s.convoy.activeCount} struktur</strong> (Bengkel +${fmtDec(s.convoy.mobileWorkshopPct, 0)}% · RS +${fmtDec(s.convoy.fieldHospitalPct, 0)}% · Akademi -${fmtDec(s.convoy.fieldAcademyPct, 0)}% · KD +${fmtDec(s.convoy.forwardCommandPct, 0)}%)
                ${convoyExpireSec !== null ? ` · Habis paling cepat: <strong class="${convoyExpireSec < 86400 ? 'neg' : 'gold'}">${fmtDur(convoyExpireSec)}</strong>` : ''}
              </div>
            </div>`
          : ''
      }
    `;
  }

  function renderCombatTab(s) {
    const c = s.combat;
    const regionName = s.combatRegion?.name || 'Wilayah Saat Ini';
    const regionOptions = state.regionsList.length
      ? state.regionsList
          .slice()
          .sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')))
          .map(
            (r) =>
              `<option value="${esc(r.slug)}" ${s.combatRegion && r.slug === s.combatRegion.slug ? 'selected' : ''}>${esc(
                r.name
              )}</option>`
          )
          .join('')
      : `<option value="">${esc(regionName)}</option>`;

    const weaponRows = c.weapons
      .map(
        (w) => `
        <tr>
          <td><strong>Senjata ${w.tier}</strong><div class="tiny">×${fmtDec(w.mTier, 1)} · ${fmtInt(w.count)} unit</div></td>
          <td class="r num"><strong class="gold">${fmtInt(w.mean)}</strong><div class="tiny">${fmtInt(w.minNormal)}–${fmtInt(w.maxNormal)}</div></td>
          <td class="r num"><span class="pos">${fmtInt(w.minCrit)}–${fmtInt(w.maxCrit)}</span><div class="tiny">E[D] ${fmtInt(w.expected)}</div></td>
          <td class="r num">${w.unitPrice > 0 ? `${fmtGold(w.weaponCostGold, 1)}<div class="tiny">${fmtInt(w.dmgPerGold)} d/g</div>` : `<span class="tiny">XP ${fmtInt(w.xp)}</span>`}</td>
        </tr>`
      )
      .join('');

    const heavyRows = c.heavy
      .map(
        (h) => `
        <tr>
          <td><strong>Kapal/Drone ${h.tier}</strong><div class="tiny">${fmtInt(h.count)} unit (${fmtInt(h.energyUsed)} E)</div></td>
          <td class="r num"><strong class="sky">${fmtInt(h.mean)}</strong><div class="tiny">${fmtInt(h.minNormal)}–${fmtInt(h.maxNormal)}</div></td>
          <td class="r num">${fmtInt(h.expected)}</td>
          <td class="r num">${fmtInt(h.xp)} XP</td>
        </tr>`
      )
      .join('');

    return `
      <div class="card">
        <div class="card-hd">
          <span class="card-title">Kekuatan Serangan Stats Saat Ini</span>
          <span class="badge ok">Buff ×${fmtDec(c.buffMult, 3)}</span>
        </div>
        <div class="kpi-grid cols-4">
          <div class="kpi"><div class="kpi-label">Level</div><div class="kpi-val num">${fmtInt(c.level)}</div><div class="kpi-sub num">+${fmtInt(c.milestone.levelsNeeded)} lv → w${c.milestone.nextW10}</div></div>
          <div class="kpi"><div class="kpi-label">Strength</div><div class="kpi-val num">${fmtInt(c.strength)}</div><div class="kpi-sub num">d_w ${fmtDec(c.dw, 1)}</div></div>
          <div class="kpi"><div class="kpi-label">Senjata/10E</div><div class="kpi-val num gold">${fmtInt(c.w10)}</div><div class="kpi-sub num">${fmtInt(c.weaponsBurned)} total</div></div>
          <div class="kpi"><div class="kpi-label">T1 (${fmtInt(c.energy)} E)</div><div class="kpi-val num pos">${fmtInt(c.weapons[0].mean)}</div><div class="kpi-sub num">E[D] ${fmtInt(c.weapons[0].expected)}</div></div>
        </div>
        <div class="tiny" style="margin-top:7px;">
          Front: <strong>${esc(regionName)}</strong> · Militer +${fmtPct(c.bMilitary, 1)} · Nasionalisme ${c.bNationalism > 0 ? '+10%' : '0%'} · Komando Depan +${fmtPct(c.bKd, 0)}${c.mCapital < 1 ? ' · Penalti Ibu Kota -10%' : ''}
        </div>
      </div>

      <div class="card">
        <div class="card-hd"><span class="card-title">Pengaturan Front &amp; Simulasi Stats</span></div>
        <div class="row" style="margin-bottom:7px;">
          <div class="field"><label for="sel-combat-region">Wilayah Front</label><select id="sel-combat-region">${regionOptions}</select></div>
          <div class="field" style="flex:0 0 115px;">
            <label for="sel-combat-energy">Energi Serang</label>
            <select id="sel-combat-energy">
              <option value="10" ${state.combatEnergyMode === '10' ? 'selected' : ''}>10 E (1 Klik)</option>
              <option value="100" ${state.combatEnergyMode === '100' ? 'selected' : ''}>100 E</option>
              <option value="bar" ${state.combatEnergyMode === 'bar' ? 'selected' : ''}>1 Bar (${fmtInt(s.energyMax)} E)</option>
              <option value="all_ed" ${state.combatEnergyMode === 'all_ed' ? 'selected' : ''}>Semua ED (${fmtInt(s.energyDrinks + s.liveEnergy)} E)</option>
              <option value="custom" ${state.combatEnergyMode === 'custom' ? 'selected' : ''}>Custom E</option>
            </select>
          </div>
          ${
            state.combatEnergyMode === 'custom'
              ? `<div class="field" style="flex:0 0 85px;"><label for="inp-combat-e">Energi</label><input id="inp-combat-e" type="number" min="10" step="10" value="${esc(state.combatCustomEnergy)}"></div>`
              : ''
          }
        </div>
        <div class="row">
          <div class="field"><label for="inp-whatif-str">Simulasi +Strength</label><input id="inp-whatif-str" type="number" step="5" value="${esc(state.combatWhatIfStr)}"></div>
          <div class="field"><label for="inp-whatif-lv">Simulasi +Level</label><input id="inp-whatif-lv" type="number" step="1" value="${esc(state.combatWhatIfLv)}"></div>
          <div class="field"><label for="inp-kd-pct">Komando Depan (%)</label><input id="inp-kd-pct" type="number" min="0" max="8" step="1" placeholder="${fmtDec(s.convoy.forwardCommandPct, 0)}" value="${esc(state.overrides.combatForwardPct)}"></div>
        </div>
      </div>

      <div class="card">
        <div class="card-hd">
          <span class="card-title">Damage Senjata T1–T5 (${fmtInt(c.energy)} E)</span>
          <span class="badge">Crit 1.5× (5%)</span>
        </div>
        <table>
          <thead><tr><th>Senjata</th><th class="r">Rata-rata / Normal</th><th class="r">Crit 1.5×</th><th class="r">Biaya / XP</th></tr></thead>
          <tbody>${weaponRows}</tbody>
        </table>
      </div>

      <div class="card">
        <div class="card-hd">
          <span class="card-title">Damage Kapal / Drone T1–T5 (40 E/Blok, ×4.4)</span>
          <span class="badge info">${fmtInt(c.blocks40)} Blok</span>
        </div>
        <table>
          <thead><tr><th>Unit</th><th class="r">Rata-rata / Normal</th><th class="r">E[Damage]</th><th class="r">XP</th></tr></thead>
          <tbody>${heavyRows}</tbody>
        </table>
      </div>
    `;
  }

  function renderChatTab() {
    const langOptions = Core.TRANSLATE_LANGS.filter((l) => l.code !== 'id')
      .map((l) => `<option value="${esc(l.code)}" ${state.trBoxTarget === l.code ? 'selected' : ''}>${esc(l.name)}</option>`)
      .join('');

    const multiHtml = state.trBoxMulti
      ? `<div style="display:flex;flex-direction:column;gap:5px;margin-top:8px;">
          ${[
            ['tr', '🇹🇷 Turki (TR)', state.trBoxMulti.tr],
            ['es', '🇪🇸 Spanyol (ES)', state.trBoxMulti.es],
            ['en', '🇬🇧 Inggris (EN)', state.trBoxMulti.en]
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
                <div style="font-size:12px;color:#f8fafc;word-break:break-word;">${esc(val || '—')}</div>
              </div>`
            )
            .join('')}
        </div>`
      : '';

    return `
      <div class="card">
        <div class="card-hd">
          <span class="card-title">Auto-Translate Chat Publik &amp; DM</span>
          <span class="badge ${state.trAutoEnabled ? 'ok' : ''}">${state.trAutoEnabled ? 'Aktif' : 'Manual'} · ${fmtInt(state.trStatsCount)} teks</span>
        </div>
        <label class="toggle-line" style="cursor:pointer;margin-bottom:7px;">
          <span>Terjemahkan otomatis tiap pesan chat asing ke <strong>Bahasa Indonesia</strong></span>
          <input id="chk-tr-auto" type="checkbox" ${state.trAutoEnabled ? 'checked' : ''}>
        </label>
        <div class="row">
          <div class="field">
            <label for="sel-tr-skip">Bahasa yang Dilewati (Tidak Auto-Terjemah)</label>
            <select id="sel-tr-skip">
              <option value="id_en" ${state.trSkipMode === 'id_en' ? 'selected' : ''}>Indonesia &amp; Inggris (hanya terjemah TR, ES, RU, dll)</option>
              <option value="id_only" ${state.trSkipMode === 'id_only' ? 'selected' : ''}>Hanya Indonesia (terjemahkan Inggris juga)</option>
              <option value="none" ${state.trSkipMode === 'none' ? 'selected' : ''}>Jangan lewati (terjemahkan semua selain ID)</option>
            </select>
          </div>
          <div class="field" style="flex:0 0 auto;justify-content:flex-end;">
            <label>&nbsp;</label>
            <button type="button" class="icon-btn primary" id="btn-rescan-chat" style="height:30px;">↻ Scan Chat</button>
          </div>
        </div>
        <div class="tiny" style="margin-top:6px;">
          • Setiap pesan chat &amp; DM juga punya tombol <strong>🌐</strong> untuk terjemah manual kapan saja, plus tombol <strong>↩ Balas [TR/ES/...]</strong>.<br>
          • Di atas kotak ketik Chat &amp; DM tersedia tombol cepat <strong>TR / ES / EN</strong> + <strong>🌐 ID → Target</strong> (atau tekan <strong>Alt+T</strong> saat mengetik).
        </div>
      </div>

      <div class="card">
        <div class="card-hd">
          <span class="card-title">Translator Cepat Ketikan Indonesia</span>
          <span class="badge info">Shortcut Chat: Alt+T</span>
        </div>
        <div class="field" style="margin-bottom:7px;">
          <label for="txt-tr-source">Tulis pesan dalam Bahasa Indonesia</label>
          <textarea id="txt-tr-source" placeholder="Contoh: Halo teman, apakah kalian mau beli senjata T1 dengan harga bagus?">${esc(state.trBoxSource)}</textarea>
        </div>
        <div class="row" style="margin-bottom:7px;">
          <div class="field">
            <label for="sel-tr-target">Bahasa Tujuan Tunggal</label>
            <select id="sel-tr-target">${langOptions}</select>
          </div>
          <div class="field" style="flex:0 0 auto;justify-content:flex-end;">
            <label>&nbsp;</label>
            <div class="row">
              <button type="button" class="icon-btn primary" id="btn-tr-single" style="height:30px;" ${state.trBoxBusy ? 'disabled' : ''}>Terjemahkan</button>
              <button type="button" class="icon-btn" id="btn-tr-multi" style="height:30px;" ${state.trBoxBusy ? 'disabled' : ''}>TR + ES + EN</button>
            </div>
          </div>
        </div>
        ${
          state.trBoxResult
            ? `<div class="strat-box best">
                <div class="card-hd" style="margin-bottom:4px;">
                  <strong>Hasil (ID → ${Core.langShortLabel(state.trBoxTarget)})</strong>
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

  function renderSettingsTab(s) {
    const ov = state.overrides;
    const epList = [
      ['me', '/api/me'],
      ['companies', '/api/companies'],
      ['convoy', '/api/convoy'],
      ['regions', '/api/regions'],
      ['regionDetail', '/api/regions/{slug}'],
      ['stateDetail', '/api/states/{id}'],
      ['globalMarket', '/api/global-market'],
      ['bank', '/api/bank'],
      ['localMarket', '/api/market'],
      ['fx', '/api/fx/{cur}']
    ];
    const badges = epList
      .map(([k, lbl]) => {
        const st = state.endpointStatus[k];
        return `<span class="badge ${st?.ok ? 'ok' : ''}">${st?.ok ? '●' : '○'} ${esc(lbl)}</span>`;
      })
      .join(' ');

    return `
      <div class="card">
        <div class="card-hd">
          <span class="card-title">Status Data Live &amp; Auto-Refresh</span>
          <span class="badge ${hasUsableAuth() ? 'ok' : 'warn'}">${
            hasUsableAuth() ? 'Auth Sesi Siap' : 'Menunggu Trafik Game'
          }</span>
        </div>
        <div class="chip-row" style="margin-bottom:8px;">${badges}</div>
        <div class="tiny num" style="margin-bottom:8px;">
          Header tertangkap: <strong>${esc(authHeaderSummary())}</strong>
        </div>
        <div class="row">
          <div class="field">
            <label for="sel-refresh">Auto-Refresh Live (saat panel terbuka)</label>
            <select id="sel-refresh">
              <option value="0" ${state.autoRefreshSec === 0 ? 'selected' : ''}>Mati (Hanya pasif + tombol Sync)</option>
              <option value="30" ${state.autoRefreshSec === 30 ? 'selected' : ''}>Setiap 30 detik</option>
              <option value="60" ${state.autoRefreshSec === 60 ? 'selected' : ''}>Setiap 60 detik</option>
              <option value="120" ${state.autoRefreshSec === 120 ? 'selected' : ''}>Setiap 2 menit</option>
            </select>
          </div>
          <div class="field" style="flex:0 0 auto;justify-content:flex-end;">
            <label>&nbsp;</label>
            <button type="button" class="icon-btn primary" id="btn-copy-summary" style="height:30px;">Salin Ringkasan</button>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-hd">
          <span class="card-title">Override / Simulasi What-If (Kosongkan = Live)</span>
          ${
            s.hasOverride
              ? `<button type="button" class="icon-btn primary" id="btn-reset-ov">Reset Semua ke Live</button>`
              : `<span class="badge ok">100% Live</span>`
          }
        </div>
        <div class="tiny" style="margin-bottom:8px;">Semua angka default ditarik live dari server. Isi kotak di bawah hanya jika ingin simulasi kenaikan stats, level pabrik, perubahan pajak negara, atau harga pasar.</div>
        <div class="row" style="margin-bottom:6px;">
          <div class="field"><label>Level</label><input data-ov="level" type="number" placeholder="${fmtInt(Core.toNum(s.me.level, 1))}" value="${esc(ov.level)}"></div>
          <div class="field"><label>Strength</label><input data-ov="strength" type="number" placeholder="${fmtInt(Core.toNum(s.me.strength, 0))}" value="${esc(ov.strength)}"></div>
          <div class="field"><label>Economy</label><input data-ov="economySkill" type="number" placeholder="${fmtInt(Core.toNum(s.me.economySkill, 0))}" value="${esc(ov.economySkill)}"></div>
          <div class="field"><label>Education</label><input data-ov="education" type="number" placeholder="${fmtInt(Core.toNum(s.me.education, 0))}" value="${esc(ov.education)}"></div>
        </div>
        <div class="row" style="margin-bottom:6px;">
          <div class="field"><label>Kerja Hari Ini</label><input data-ov="workEnergyToday" type="number" placeholder="${fmtInt(Core.toNum(s.me.workEnergyToday, 0))}" value="${esc(ov.workEnergyToday)}"></div>
          <div class="field"><label>Lv Pabrik RAW</label><input data-ov="rawLevel" type="number" placeholder="${fmtInt(Core.toNum(s.rawCompany?.level, 1))}" value="${esc(ov.rawLevel)}"></div>
          <div class="field"><label>Lv Pabrik MFG</label><input data-ov="mfgLevel" type="number" placeholder="${fmtInt(Core.toNum(s.mfgCompany?.level, 1))}" value="${esc(ov.mfgLevel)}"></div>
        </div>
        <div class="row" style="margin-bottom:6px;">
          <div class="field"><label>Pjk Prod (%)</label><input data-ov="productionTaxPct" type="number" step="0.1" placeholder="${fmtDec(s.taxes.prodTaxRate * 100, 1)}" value="${esc(ov.productionTaxPct)}"></div>
          <div class="field"><label>Bea Ekspor (%)</label><input data-ov="exportTaxPct" type="number" step="0.1" placeholder="${fmtDec(s.taxes.rawExportTaxRate * 100, 1)}" value="${esc(ov.exportTaxPct)}"></div>
          <div class="field"><label>Bea Impor (%)</label><input data-ov="importTaxPct" type="number" step="0.1" placeholder="${fmtDec(s.taxes.rawImportTaxRate * 100, 1)}" value="${esc(ov.importTaxPct)}"></div>
        </div>
        <div class="row" style="margin-bottom:6px;">
          <div class="field"><label>Harga RAW (g)</label><input data-ov="rawPriceGold" type="number" step="0.01" placeholder="${fmtDec(s.rawBook.bestAsk, 2)}" value="${esc(ov.rawPriceGold)}"></div>
          <div class="field"><label>Harga MFG (g)</label><input data-ov="mfgPriceGold" type="number" step="0.01" placeholder="${fmtDec(s.mfgBook.bestAsk, 2)}" value="${esc(ov.mfgPriceGold)}"></div>
          <div class="field">
            <label>Premium</label>
            <select data-ov="isPremium">
              <option value="auto" ${ov.isPremium === 'auto' ? 'selected' : ''}>Auto (${s.isPremium ? 'Ya' : 'Tidak'})</option>
              <option value="yes" ${ov.isPremium === 'yes' ? 'selected' : ''}>Ya (12.500)</option>
              <option value="no" ${ov.isPremium === 'no' ? 'selected' : ''}>Tidak (10.000)</option>
            </select>
          </div>
        </div>
        <div class="row">
          <div class="field">
            <label>Nasionalisme Front</label>
            <select data-ov="combatNationalism">
              <option value="auto" ${ov.combatNationalism === 'auto' ? 'selected' : ''}>Auto (${s.combatNationalism ? '+10%' : '0%'})</option>
              <option value="yes" ${ov.combatNationalism === 'yes' ? 'selected' : ''}>Aktif (+10%)</option>
              <option value="no" ${ov.combatNationalism === 'no' ? 'selected' : ''}>Nonaktif (0%)</option>
            </select>
          </div>
          <div class="field" style="flex:0 0 auto;justify-content:flex-end;">
            <label>Posisi Panel</label>
            <div class="row">
              <button type="button" class="chip" id="btn-dock-left">Dock Kiri</button>
              <button type="button" class="chip" id="btn-dock-right">Dock Kanan</button>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  function clampPanelPosition(left, top) {
    if (!shadowRoot) return;
    const panel = shadowRoot.getElementById('panel');
    if (!panel) return;
    const w = panel.offsetWidth || 480;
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

  function announce(msg) {
    if (!announceEl) return;
    announceEl.textContent = msg;
    setTimeout(() => {
      if (announceEl && announceEl.textContent === msg) announceEl.textContent = '';
    }, 1200);
  }

  function insertTextIntoActiveChatInput(text) {
    if (!text) return false;
    const visibleInputs = [...document.querySelectorAll('textarea[data-testid="pm-input"], input[data-testid="chat-input"]')]
      .filter((inp) => inp.offsetParent !== null);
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
      `[Parlamentum Helper v${VERSION}] ${s.me?.name || 'Player'} (Lv ${s.level} · STR ${s.strength} · ECO ${s.economySkill} · EDU ${s.education})`,
      `Kerja Hari Ini: ${fmtInt(s.workEnergyToday)} / ${fmtInt(s.threshold)} E | Stok ED: ${fmtInt(s.energyDrinks)}`,
      `Pabrik RAW: ${s.rawCompany?.name || '-'} (Lv ${s.rawRate?.compLevel || '-'}) → ${fmtDec(s.rawRate?.estNetPer1E || 0, 3)} ${rawName} bersih/ED`,
      `• Sisa ke ${fmtInt(s.threshold)} (${fmtInt(s.remainToThreshold)} E): ${fmtInt(s.sims.remainToCap.netUnits)} ${rawName}`,
      `• Full 0→${fmtInt(s.threshold)}: ${fmtInt(s.sims.fullFreshCap.netUnits)} ${rawName}`,
      `• Habis Semua ED (${fmtInt(s.energyDrinks)} E): ${fmtInt(s.sims.allEd.netUnits)} ${rawName} (lembur ${fmtInt(s.sims.allEd.overtimeEnergyUsed)} E)`,
      `Pasar Global & Pajak (${s.taxes.stateName}): Pjk Prod ${fmtPct(s.taxes.prodTaxRate, 1)} | Bea Ekspor ${fmtPct(s.taxes.effectiveExportTaxRate, 1)}`,
      `• ${rawName}: Pasar ${fmtGold(s.rawPriceGold)} | Impas ${fmtGold(s.econ.raw.rec.breakEven)} | Rek ${fmtGold(s.econ.raw.rec.recommended)} | Untung ${fmtSignedGold(s.econ.raw.profitPer1E, 4)}/ED | Margin ${fmtDec(s.econ.raw.marginPct, 1)}% | ROI ${fmtSignedPctVal(s.econ.raw.roiPct, 1)}`,
      `• ${mfgName} (Mandiri): Pasar ${fmtGold(s.mfgPriceGold)} | Impas ${fmtGold(s.econ.integrated.rec.breakEven)} | Rek ${fmtGold(s.econ.integrated.rec.recommended)} | Untung ${fmtSignedGold(s.econ.integrated.profitPer1E, 4)}/ED | Margin ${fmtDec(s.econ.integrated.marginPct, 1)}% | ROI ${fmtSignedPctVal(s.econ.integrated.roiPct, 1)}`,
      `Serangan (${fmtInt(s.combat.energy)} E, w10=${s.combat.w10}, d_w=${fmtDec(s.combat.dw, 1)}, Buff ×${fmtDec(s.combat.buffMult, 2)}): T1 ${fmtInt(s.combat.weapons[0].mean)} | T3 ${fmtInt(s.combat.weapons[2].mean)} | T5 ${fmtInt(s.combat.weapons[4].mean)}`
    ].join('\n');
  }

  function updateLiveTimerStrip() {
    if (!shadowRoot || !state.open) return;
    const strip = shadowRoot.getElementById('timer-strip');
    if (!strip) return;
    const timers = Core.calcGameTimers(Date.now(), state.me?.lastEnergyDrinkAt);
    const training = getActiveTraining(state.me);
    const trainSec = training ? Math.max(0, Math.floor((training.endsAtMs - Date.now()) / 1000)) : 0;

    strip.innerHTML = `
      <span class="timer-pill num" title="Reset harian 00:00 UTC (lembur 12.500 & jatah roti)">🕛 Reset UTC: <strong>${fmtDur(timers.secToReset)}</strong></span>
      <span class="timer-pill num ${timers.goldenActive ? 'hot' : ''}" title="Jam Emas 17:00–18:00 UTC (×2 XP & ×2 regen energi)">✨ ${timers.goldenActive ? 'Golden AKTIF' : 'Golden'}: <strong>${fmtDur(timers.secToGolden)}</strong></span>
      <span class="timer-pill num ${timers.secToEdReady === 0 ? 'ok' : ''}" title="Jeda 10 menit antar minum Energy Drink">🥤 ED: <strong>${fmtDur(timers.secToEdReady)}</strong></span>
      ${training ? `<span class="timer-pill num" title="Latihan stat berjalan">📚 ${esc(training.label)}: <strong>${fmtDur(trainSec)}</strong></span>` : ''}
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
      <button type="button" id="launcher" aria-label="Buka Parlamentum Helper">
        <span class="dot" id="launcher-dot"></span>
        <span>Parlamentum Helper</span>
        <span class="pill-meta num" id="launcher-meta">Memuat…</span>
      </button>
      <section id="panel" role="region" aria-label="Parlamentum Helper" hidden>
        <header class="hdr">
          <div class="hdr-left">
            <button type="button" class="drag-handle" id="drag-handle" title="Geser panel (atau gunakan tombol panah saat fokus)" aria-label="Pegangan geser panel Parlamentum Helper. Gunakan tombol panah untuk memindahkan.">⠿</button>
            <div style="min-width:0;">
              <div class="brand-title" id="hdr-title">Parlamentum Helper</div>
              <div class="brand-sub num" id="hdr-sub">Menunggu data live…</div>
            </div>
          </div>
          <div class="hdr-actions">
            <button type="button" class="icon-btn primary" id="btn-sync" title="Ambil data terbaru dari API">↻ Sync</button>
            <button type="button" class="icon-btn" id="btn-close" aria-label="Tutup panel">✕</button>
          </div>
        </header>
        <div class="timer-strip" id="timer-strip"></div>
        <nav class="quick-nav" aria-label="Navigasi cepat Parlamentum">
          <a class="qlink" href="/dashboard">Dashboard</a>
          <a class="qlink" href="/company">Pabrik</a>
          <a class="qlink" href="/global-market">Pasar Global</a>
          <a class="qlink" href="/market">Pasar Lokal</a>
          <a class="qlink" href="/bank">Bank Dunia</a>
          <a class="qlink" href="/fx">Valas</a>
          <a class="qlink" href="/messages">DM</a>
          <a class="qlink" href="/wars/world">Perang</a>
        </nav>
        <div class="tabs" role="tablist" aria-label="Bagian kalkulator">
          <button type="button" class="tab-btn" role="tab" data-tab="prod" aria-selected="true">⚡ ED</button>
          <button type="button" class="tab-btn" role="tab" data-tab="profit" aria-selected="false">💰 Profit</button>
          <button type="button" class="tab-btn" role="tab" data-tab="ops" aria-selected="false">🏭 Pabrik</button>
          <button type="button" class="tab-btn" role="tab" data-tab="combat" aria-selected="false">⚔️ Serang</button>
          <button type="button" class="tab-btn" role="tab" data-tab="chat" aria-selected="false">🌐 Chat</button>
          <button type="button" class="tab-btn" role="tab" data-tab="settings" aria-selected="false">⚙️ Sim</button>
        </div>
        <div class="body" id="panel-body"></div>
        <footer class="foot">
          <span id="foot-status">Read-only · Dinamis</span>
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
    const launcher = shadowRoot.getElementById('launcher');
    const panel = shadowRoot.getElementById('panel');
    const btnClose = shadowRoot.getElementById('btn-close');
    const btnSync = shadowRoot.getElementById('btn-sync');
    const handle = shadowRoot.getElementById('drag-handle');

    launcher.addEventListener('click', () => {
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
        announce('Panel Parlamentum Helper dipindahkan');
      }
    });

    handle.addEventListener('keydown', (e) => {
      const step = e.shiftKey ? 45 : 15;
      const rect = panel.getBoundingClientRect();
      let l = rect.left;
      let t = rect.top;
      let dir = '';
      if (e.key === 'ArrowLeft') { l -= step; dir = 'ke kiri'; }
      else if (e.key === 'ArrowRight') { l += step; dir = 'ke kanan'; }
      else if (e.key === 'ArrowUp') { t -= step; dir = 'ke atas'; }
      else if (e.key === 'ArrowDown') { t += step; dir = 'ke bawah'; }
      else return;
      e.preventDefault();
      clampPanelPosition(l, t);
      savePrefs({ panelPos });
      announce(`Panel dipindahkan ${dir}`);
    });

    window.addEventListener('resize', () => {
      if (state.open && panelPos) clampPanelPosition(panelPos.left, panelPos.top);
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
      } else if (el.id === 'inp-ed-mode') {
        state.customEnergyMode = el.value;
        savePrefs({ customEnergyMode: el.value });
        renderUI();
      } else if (el.id === 'sel-target-mode') {
        state.targetMode = el.value === 'roi' ? 'roi' : 'margin';
        savePrefs({ targetMode: state.targetMode });
        renderUI();
      } else if (el.id === 'sel-eff-mode') {
        state.profitEffMode = el.value;
        savePrefs({ profitEffMode: el.value });
        renderUI();
      } else if (el.id === 'chk-wto-buyer') {
        state.assumeWtoBuyer = Boolean(el.checked);
        savePrefs({ assumeWtoBuyer: state.assumeWtoBuyer });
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
        state.targetPct = Math.max(0, Core.toNum(el.value, 30));
        savePrefs({ targetPct: state.targetPct });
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
        state.upgradeRawGold = Math.max(0, Core.toNum(el.value, 0));
        savePrefs({ upgradeRawGold: state.upgradeRawGold });
        renderUI();
      } else if (el.id === 'inp-up-raw-b') {
        state.upgradeRawBurn = Math.max(0, Core.toNum(el.value, 0));
        savePrefs({ upgradeRawBurn: state.upgradeRawBurn });
        renderUI();
      } else if (el.id === 'inp-up-mfg-g') {
        state.upgradeMfgGold = Math.max(0, Core.toNum(el.value, 0));
        savePrefs({ upgradeMfgGold: state.upgradeMfgGold });
        renderUI();
      } else if (el.id === 'inp-up-mfg-b') {
        state.upgradeMfgBurn = Math.max(0, Core.toNum(el.value, 0));
        savePrefs({ upgradeMfgBurn: state.upgradeMfgBurn });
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
        state.customEnergyMode = 'target';
        state.customEnergyValue = Core.toNum(btn.dataset.presetEnergy, 12500);
        savePrefs({ customEnergyMode: 'target', customEnergyValue: state.customEnergyValue });
        renderUI();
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
        announce('Panel diletakkan di sisi kiri');
      } else if (btn.id === 'btn-dock-right') {
        panelPos = null;
        savePrefs({ panelPos: null });
        panel.style.left = 'auto';
        panel.style.top = 'auto';
        panel.style.right = '16px';
        panel.style.bottom = '76px';
        announce('Panel dikembalikan ke kanan bawah');
      } else if (btn.id === 'btn-copy-summary') {
        const snap = buildSnapshot();
        const text = buildCopySummary(snap);
        navigator.clipboard?.writeText(text).then(
          () => {
            btn.textContent = '✓ Tersalin';
            setTimeout(() => { btn.textContent = 'Salin Ringkasan'; }, 1600);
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
    const launcherDot = shadowRoot.getElementById('launcher-dot');
    const launcherMeta = shadowRoot.getElementById('launcher-meta');
    const panel = shadowRoot.getElementById('panel');
    const hdrTitle = shadowRoot.getElementById('hdr-title');
    const hdrSub = shadowRoot.getElementById('hdr-sub');
    const btnSync = shadowRoot.getElementById('btn-sync');
    const body = shadowRoot.getElementById('panel-body');
    const footStatus = shadowRoot.getElementById('foot-status');

    launcher.hidden = state.open;
    panel.hidden = !state.open;

    launcherDot.classList.toggle('warn', !s.hasData || s.workEnergyToday > s.threshold);
    if (s.hasData) {
      const useChain = s.econ.integrated.profitPer1E > s.econ.raw.profitPer1E && s.mfgRate;
      const bestP = useChain ? s.econ.integrated.profitPer1E : s.econ.raw.profitPer1E;
      const bestMgn = useChain ? s.econ.integrated.marginPct : s.econ.raw.marginPct;
      launcherMeta.textContent = `Sisa ${fmtInt(s.remainToThreshold)}E · ⚔️ ${fmtInt(s.combat.weapons[0].mean)} · ${fmtSignedGold(bestP, 3)}/ED (${fmtDec(bestMgn, 0)}%)`;
    } else {
      launcherMeta.textContent = 'Klik untuk Sync Live';
    }

    if (!state.open) return;

    const prevScroll = body.scrollTop;
    const activeEl = shadowRoot.activeElement;
    const activeId = activeEl?.id || '';
    const activeOv = activeEl?.dataset?.ov || '';
    const selStart = typeof activeEl?.selectionStart === 'number' ? activeEl.selectionStart : null;

    hdrTitle.textContent = s.hasData ? `Parlamentum Helper · ${s.me.name || 'Akun'}` : 'Parlamentum Helper';
    hdrSub.textContent = s.hasData
      ? `Lv ${s.level} · STR ${s.strength} · ECO ${s.economySkill} · EDU ${s.education} · ${fmtGold(s.liveGold)}`
      : 'Menunggu sinkronisasi API live…';
    btnSync.disabled = state.syncing;
    btnSync.textContent = state.syncing ? '… Sync' : '↻ Sync';

    shadowRoot.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.setAttribute('aria-selected', btn.dataset.tab === state.activeTab ? 'true' : 'false');
    });

    const errBanner = state.lastError ? `<div class="callout bad">${esc(state.lastError)}</div>` : '';
    const ovBanner = s.hasOverride
      ? `<div class="callout"><strong>Mode Simulasi Aktif:</strong> sebagian angka di-override manual (buka tab ⚙️ Sim untuk reset ke Live).</div>`
      : '';

    let contentHtml = '';
    if (state.activeTab === 'prod') contentHtml = renderProdTab(s);
    else if (state.activeTab === 'profit') contentHtml = renderProfitTab(s);
    else if (state.activeTab === 'ops') contentHtml = renderFactoryOpsTab(s);
    else if (state.activeTab === 'combat') contentHtml = renderCombatTab(s);
    else if (state.activeTab === 'chat') contentHtml = renderChatTab();
    else contentHtml = renderSettingsTab(s);

    body.innerHTML = errBanner + ovBanner + contentHtml;
    body.scrollTop = prevScroll;
    updateLiveTimerStrip();

    if (state.lastSyncAt) {
      const t = new Date(state.lastSyncAt);
      footStatus.textContent = `Live ${t.toTimeString().slice(0, 8)} · Read-only`;
    } else {
      footStatus.textContent = 'Belum tersinkronisasi · Klik ↻ Sync';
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
    }, 1000);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }
})();
