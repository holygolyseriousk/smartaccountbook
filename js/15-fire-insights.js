/* js/15-fire-insights.js — #2 목표·은퇴·연금/ISA 역산 시뮬레이터(연봉상승률·DC 1/12·국민연금 자동추산·계좌별 배당률/배당 자동·기타 분리·필요수익률 역산) & #3 대시보드 인사이트 (v37.15) */

/* ================= #2. 순자산 목표 & 은퇴·연금 역산 시뮬레이터 (투자분석 › 목표·은퇴) ================= */

function getActiveLeaseMonthlyRentTotal() {
  const leases = (state.leaseContracts || []).filter(l => l && l.status === 'active');
  let sum = 0;
  leases.forEach(l => {
    if (l.rentCycle === 'lump_sum') return;
    if (typeof calcLeaseBillingAmounts === 'function') {
      sum += Number(calcLeaseBillingAmounts(l).totalRent) || 0;
    } else {
      sum += Number(l.monthlyRent) || 0;
    }
  });
  return Math.round(sum);
}

function getBaseSalary2026Auto() {
  // 1) 2026년 급여명세서 세전 급여 연환산 우선
  const p26 = (state.payrollRecords || []).filter(p => p && String(p.payYM || '').startsWith('2026-'));
  if (p26.length > 0) {
    const months = new Set(p26.map(p => p.payYM).filter(Boolean));
    const grossSum = p26.reduce((s, p) => s + (Number(p.grossPay) || 0), 0);
    if (grossSum > 0) {
      return { amount: Math.round((grossSum / Math.max(1, months.size)) * 12), source: `2026 급여명세서(${months.size}개월)` };
    }
  }
  if (Number(state.dsrSalaryOverride) > 0) return { amount: Math.round(Number(state.dsrSalaryOverride)), source: 'DSR 기준연봉' };
  if (Number(state.annualSalaryOverride) > 0) return { amount: Math.round(Number(state.annualSalaryOverride)), source: '연말정산 기준연봉' };
  const allPay = (state.payrollRecords || []).slice(-12);
  if (allPay.length > 0) {
    const months = new Set(allPay.map(p => p.payYM).filter(Boolean));
    const grossSum = allPay.reduce((s, p) => s + (Number(p.grossPay) || 0), 0);
    if (grossSum > 0) {
      return { amount: Math.round((grossSum / Math.max(1, months.size)) * 12), source: '최근 급여명세서' };
    }
  }
  return { amount: 80000000, source: '기본값(8,000만)' };
}

function classifyPensionIsaBucketKey(inst, acct, groupCatId = '') {
  const k = `${inst || ''}|${acct || ''}`;
  if (/ISA/i.test(k)) return 'isa';
  const accInfo = (state.investAccounts || []).find(a => a.institution === inst && a.account === acct);
  const isPen = groupCatId === 'ast_pen'
    || !!(accInfo && (accInfo.isPension || accInfo.groupCatId === 'ast_pen'))
    || /(연금|IRP|퇴직연금|푸른씨앗|DC)/i.test(k);
  if (!isPen) return null;
  if (/푸른씨앗|DC/i.test(k)) return 'dcSeed';
  if (/퇴직금/.test(k)) return 'sevIrp';
  if (/IRP|퇴직연금/i.test(k)) return 'genIrp';
  return 'penSav';
}

function getAutoPensionAndIsaBuckets() {
  const penGrp = (state.assetDetails || []).find(g => g.catId === 'ast_pen' || g.type === 'pension');
  const secGrp = (state.assetDetails || []).find(g => g.catId === 'ast_sec' || g.type === 'securities');

  const acctTotals = {};
  const addGrp = (grp, isSecOnlyIsa) => {
    if (!grp) return;
    const perAcct = {};
    (grp.items || []).forEach(it => {
      const k = `${it.institution || ''}|${it.account || ''}`;
      perAcct[k] = (perAcct[k] || 0) + (Number(it.qty) || 0) * (Number(it.curPrice) || 0);
    });
    Object.entries(grp.accountMeta || {}).forEach(([k, meta]) => {
      perAcct[k] = (perAcct[k] || 0) + (Number(meta && meta.cash) || 0);
    });
    Object.entries(perAcct).forEach(([k, val]) => {
      if (isSecOnlyIsa && !/ISA/i.test(k)) return;
      acctTotals[k] = (acctTotals[k] || 0) + Math.round(val);
    });
  };
  addGrp(penGrp, false);
  addGrp(secGrp, true);

  let sevIrp = 0, dcSeed = 0, genIrp = 0, penSav = 0, isa = 0;
  Object.entries(acctTotals).forEach(([k, v]) => {
    if (!(v > 0)) return;
    if (/ISA/i.test(k)) isa += v;
    else if (/푸른씨앗|DC/i.test(k)) dcSeed += v;
    else if (/퇴직금/.test(k)) sevIrp += v;
    else if (/IRP|퇴직연금/i.test(k)) genIrp += v;
    else if (/연금저축|연금/i.test(k)) penSav += v;
    else penSav += v;
  });

  const npsTotal = (penGrp && Number(penGrp.nationalPensionTotal)) || 0;
  return {
    sevIrp: Math.round(sevIrp),
    dcSeed: Math.round(dcSeed),
    genIrp: Math.round(genIrp),
    penSav: Math.round(penSav),
    isa: Math.round(isa),
    npsTotal: Math.round(npsTotal)
  };
}

function getAutoPensionDividendStats(autoBuckets) {
  const { currentYear: y, currentMonth: m } = state;
  const months12 = typeof getLastNMonths === 'function' ? getLastNMonths(y, m, 12) : [];
  const startYM = months12.length ? months12[0].key : `${y}-01`;
  const endYM = months12.length ? months12[months12.length - 1].key : ymKey(y, m);
  const cutoffIso = typeof getActiveCutoffDateISO === 'function' ? getActiveCutoffDateISO() : '';

  const keys = ['sevIrp', 'dcSeed', 'genIrp', 'penSav', 'isa'];
  const ttmDiv = { sevIrp: 0, dcSeed: 0, genIrp: 0, penSav: 0, isa: 0 };
  const txCount = { sevIrp: 0, dcSeed: 0, genIrp: 0, penSav: 0, isa: 0 };
  const monthSets = { sevIrp: new Set(), dcSeed: new Set(), genIrp: new Set(), penSav: new Set(), isa: new Set() };

  (state.secTransactions || []).forEach(tx => {
    if (!tx || tx.txType !== 'dividend') return;
    if (typeof isPureStockDividendTx === 'function' && !isPureStockDividendTx(tx)) return;
    const amt = Number(tx.amount) || 0;
    if (!(amt > 0)) return;
    const dt = String(tx.date || '');
    const txYM = dt.slice(0, 7);
    if (!txYM || txYM < startYM || txYM > endYM) return;
    if (cutoffIso && dt > cutoffIso) return;

    const bk = classifyPensionIsaBucketKey(tx.institution, tx.account, tx.groupCatId);
    if (!bk) return;
    ttmDiv[bk] += amt;
    txCount[bk] += 1;
    monthSets[bk].add(txYM);
  });

  const byBucket = {};
  let totalCurBal = 0;
  let totalTtmDiv = 0;
  let totalTxCount = 0;

  keys.forEach(k => {
    const curBal = Math.max(0, Number(autoBuckets && autoBuckets[k]) || 0);
    const annDiv = Math.round(ttmDiv[k]);
    const rawYield = curBal > 0 ? (annDiv / curBal) * 100 : 0;
    const yieldPct = Number(Math.max(0, Math.min(25, rawYield)).toFixed(2));
    byBucket[k] = {
      curBal,
      ttmDiv: annDiv,
      monthlyDiv: Math.round(annDiv / 12),
      yieldPct,
      txCount: txCount[k],
      monthsWithDiv: monthSets[k].size
    };
    totalCurBal += curBal;
    totalTtmDiv += annDiv;
    totalTxCount += txCount[k];
  });

  const weightedCurYield = totalCurBal > 0
    ? Number(Math.max(0, Math.min(25, (totalTtmDiv / totalCurBal) * 100)).toFixed(2))
    : 0;

  return {
    byBucket,
    totalCurBal: Math.round(totalCurBal),
    totalTtmDiv: Math.round(totalTtmDiv),
    totalCurMonthlyDiv: Math.round(totalTtmDiv / 12),
    weightedCurYield,
    totalTxCount,
    windowLabel: `${startYM.slice(2).replace('-', '.')}~${endYM.slice(2).replace('-', '.')}`
  };
}

function getActualUserFinanceSnapshot() {
  const { currentYear: y, currentMonth: m } = state;
  const calcMedian = (arr) => {
    if (!arr.length) return 0;
    const s = arr.slice().sort((a, b) => a - b);
    const mid = Math.floor(s.length / 2);
    return s.length % 2 === 0 ? Math.round((s[mid - 1] + s[mid]) / 2) : Math.round(s[mid]);
  };
  const incArr = [], expArr = [];
  let validMonths = 0;
  const months = typeof getLastNMonths === 'function' ? getLastNMonths(y, m, 12) : [];
  months.forEach(mo => {
    const totInc = typeof getSectionTotal === 'function' ? getSectionTotal('income', mo.y, mo.m) : 0;
    const virtInc = typeof getVirtualIncomeForMonth === 'function' ? getVirtualIncomeForMonth(mo.y, mo.m) : 0;
    const cashInc = Math.max(0, totInc - virtInc);
    const exp = typeof getSectionTotal === 'function' ? getSectionTotal('expense', mo.y, mo.m) : 0;
    if (cashInc > 0 || exp > 0) {
      if (cashInc > 0) incArr.push(cashInc);
      if (exp > 0) expArr.push(exp);
      validMonths++;
    }
  });
  const avgCashInc = calcMedian(incArr);
  const avgExp = calcMedian(expArr);
  const avgSave = Math.max(0, avgCashInc - avgExp);
  const saveRatePct = avgCashInc > 0 ? (avgSave / avgCashInc) * 100 : 0;

  const penGrp = (state.assetDetails || []).find(g => g.catId === 'ast_pen' || g.type === 'pension');
  const secGrp = (state.assetDetails || []).find(g => g.catId === 'ast_sec' || g.type === 'securities');
  const bCost = { sevIrp: 0, dcSeed: 0, genIrp: 0, penSav: 0, isa: 0 };
  const bEval = { sevIrp: 0, dcSeed: 0, genIrp: 0, penSav: 0, isa: 0 };

  const scanGrp = (grp, isSecOnlyIsa) => {
    if (!grp || !Array.isArray(grp.items)) return;
    grp.items.forEach(it => {
      const k = `${it.institution || ''}|${it.account || ''}`;
      if (isSecOnlyIsa && !/ISA/i.test(k)) return;
      const bk = classifyPensionIsaBucketKey(it.institution, it.account, grp.catId);
      if (!bk) return;
      const qty = Number(it.qty) || 0;
      const avgP = Number(it.avgPrice) || 0;
      const curP = Number(it.curPrice) || avgP;
      if (qty > 0 && avgP > 0) {
        bCost[bk] += qty * avgP;
        bEval[bk] += qty * curP;
      }
    });
  };
  scanGrp(penGrp, false);
  scanGrp(secGrp, true);

  const totCost = Object.values(bCost).reduce((s, v) => s + v, 0);
  const totEval = Object.values(bEval).reduce((s, v) => s + v, 0);
  const rawOverallRet = totCost > 0 ? ((totEval - totCost) / totCost) * 100 : 5.0;
  const clampRate = (r) => Number(Math.max(1.0, Math.min(12.0, r)).toFixed(1));
  const overallSimRate = clampRate(rawOverallRet);

  const bucketRates = {};
  ['sevIrp', 'dcSeed', 'genIrp', 'penSav', 'isa'].forEach(k => {
    if (bCost[k] > 0) {
      const rawR = ((bEval[k] - bCost[k]) / bCost[k]) * 100;
      bucketRates[k] = { raw: Number(rawR.toFixed(1)), sim: clampRate(rawR), hasData: true };
    } else {
      bucketRates[k] = { raw: Number(rawOverallRet.toFixed(1)), sim: overallSimRate, hasData: false };
    }
  });

  return {
    validMonths,
    avgCashInc,
    avgExp,
    avgSave,
    saveRatePct: Number(saveRatePct.toFixed(1)),
    rawOverallRet: Number(rawOverallRet.toFixed(1)),
    overallSimRate,
    hasReturnData: totCost > 0,
    bucketRates
  };
}

function getFireConfig() {
  const cfg = (state.fireSimConfig && typeof state.fireSimConfig === 'object') ? state.fireSimConfig : {};
  const autoRent = getActiveLeaseMonthlyRentTotal();
  const autoSal = getBaseSalary2026Auto();
  return {
    curAge: Math.max(20, Math.min(80, Number(cfg.curAge) || 43)),
    retireAge: Math.max(30, Math.min(85, Number(cfg.retireAge) || 55)),
    lifeExpectancy: Math.max(65, Math.min(105, Number(cfg.lifeExpectancy) || 90)),
    baseSalary2026: Number(cfg.baseSalary2026) > 0 ? Math.round(Number(cfg.baseSalary2026)) : autoSal.amount,
    salarySource: Number(cfg.baseSalary2026) > 0 ? '직접입력' : autoSal.source,
    salaryGrowthPct: cfg.salaryGrowthPct !== undefined ? Math.max(0, Math.min(15, Number(cfg.salaryGrowthPct) || 0)) : 3.0,
    monthlySave: cfg.monthlySave !== undefined ? Math.max(0, Number(cfg.monthlySave) || 0) : 2500000,
    targetNetWorth: Number(cfg.targetNetWorth) > 0 ? Number(cfg.targetNetWorth) : 2000000000,
    retireMonthlySpend: Number(cfg.retireMonthlySpend) > 0 ? Number(cfg.retireMonthlySpend) : 4000000,
    lumpYear: Math.max(0, Number(cfg.lumpYear) || 0),
    lumpAmount: Number(cfg.lumpAmount) || 0,
    useAutoRent: cfg.useAutoRent !== false,
    extraMonthlyRent: cfg.extraMonthlyRent !== undefined ? Math.max(0, Number(cfg.extraMonthlyRent) || 0) : autoRent,
    useAutoDiv: cfg.useAutoDiv !== false,
    extraMonthlyDiv: Math.max(0, Number(cfg.extraMonthlyDiv) || 0),
    extraMonthlyOther: Math.max(0, Number(cfg.extraMonthlyOther) || 0),
    npsStartAge: Math.max(60, Math.min(70, Number(cfg.npsStartAge) || 65)),
    useAutoNps: cfg.useAutoNps !== false,
    npsMonthlyManual: cfg.npsMonthlyManual !== undefined ? Math.max(0, Number(cfg.npsMonthlyManual) || 0) : 1300000,
    preset: cfg.preset || 'min_tax',
    buckets: (() => {
      const defaults = {
        sevIrp: { rate: 4.5, annualAdd: 0,       divRate: null, drawRate: 8.0,  startAge: 55 },
        dcSeed: { rate: 5.0, annualAdd: 0,       divRate: null, drawRate: 5.0,  startAge: 55 }, // DC는 연봉 1/12 자동 계산
        genIrp: { rate: 5.0, annualAdd: 3000000, divRate: null, drawRate: 4.0,  startAge: 55 },
        penSav: { rate: 5.5, annualAdd: 6000000, divRate: null, drawRate: 4.0,  startAge: 55 },
        isa:    { rate: 6.0, annualAdd: 0,       divRate: null, drawRate: 10.0, startAge: 55 }
      };
      const out = {};
      Object.keys(defaults).forEach(k => {
        const merged = Object.assign({}, defaults[k], (cfg.buckets && cfg.buckets[k]) || {});
        if (merged.divRate === '' || merged.divRate === undefined || merged.divRate === null || Number.isNaN(Number(merged.divRate))) {
          merged.divRate = null;
        } else {
          merged.divRate = Number(Math.max(0, Math.min(25, Number(merged.divRate))).toFixed(2));
        }
        out[k] = merged;
      });
      return out;
    })()
  };
}

function projectDcAndNpsToRetire(cfg, autoBuckets) {
  const yearsToRetire = Math.max(0, cfg.retireAge - cfg.curAge);
  const g = (Number(cfg.salaryGrowthPct) || 0) / 100;
  const dcRate = (Number(cfg.buckets.dcSeed && cfg.buckets.dcSeed.rate) || 5.0) / 100;

  let dcVal = autoBuckets.dcSeed || 0;
  let dcTotalAdd = 0;
  let npsAccum = autoBuckets.npsTotal || 0;
  const npsCapBase = 6170000; // 국민연금 기준소득월액 상한(약 617만원)
  const dcYearlyList = [];

  for (let yr = 1; yr <= yearsToRetire; yr++) {
    const sal = cfg.baseSalary2026 * Math.pow(1 + g, yr - 1);
    const dcAdd = Math.round(sal / 12); // DC(푸른씨앗) = 연봉의 1/12
    dcYearlyList.push(dcAdd);
    dcTotalAdd += dcAdd;
    dcVal = dcVal * (1 + dcRate) + dcAdd;

    // 국민연금: 본인 4.5% + 회사 4.5% = 9% (상한액 연 2% 물가연동 가정)
    const capY = npsCapBase * Math.pow(1.02, yr - 1);
    const monthlyBase = Math.min(capY, sal / 12);
    npsAccum += Math.round(monthlyBase * 0.09 * 12);
  }

  // 은퇴 시점 국민연금 누적 납입액 기준 65세 예상 월 수령액 추정 (누적액의 약 1.05%/월 경험식)
  const estNpsMonthly = Math.round(npsAccum * 0.0105);
  return {
    dcFirstYearAdd: Math.round(cfg.baseSalary2026 / 12),
    dcLastYearAdd: dcYearlyList.length ? dcYearlyList[dcYearlyList.length - 1] : Math.round(cfg.baseSalary2026 / 12),
    dcTotalAdd: Math.round(dcTotalAdd),
    dcProjectedVal: Math.round(dcVal),
    dcYearlyList,
    npsProjectedTotal: Math.round(npsAccum),
    estNpsMonthly
  };
}

function projectPensionBucketsAndDividends(cfg, autoBuckets, dcNps, autoDivStats) {
  const yearsToRetire = Math.max(0, cfg.retireAge - cfg.curAge);
  const keys = ['sevIrp', 'dcSeed', 'genIrp', 'penSav', 'isa'];
  const projAtRetire = {};
  const effDivRateByBucket = {};
  const divAtRetire = {};
  let totalAnnualBucketAdd = dcNps.dcFirstYearAdd;
  let totalProjBuckets = 0;
  let totalRetireAnnualDiv = 0;

  keys.forEach(k => {
    const bCfg = cfg.buckets[k] || { rate: 5, annualAdd: 0, divRate: null, drawRate: 4, startAge: cfg.retireAge };
    if (k === 'dcSeed') {
      projAtRetire.dcSeed = dcNps.dcProjectedVal;
    } else {
      const startVal = autoBuckets[k] || 0;
      const annAdd = Math.max(0, Number(bCfg.annualAdd) || 0);
      totalAnnualBucketAdd += annAdd;
      const r = (Number(bCfg.rate) || 0) / 100;
      const fvStart = startVal * Math.pow(1 + r, yearsToRetire);
      const fvAdd = yearsToRetire > 0
        ? (r > 0 ? annAdd * ((Math.pow(1 + r, yearsToRetire) - 1) / r) : annAdd * yearsToRetire)
        : 0;
      projAtRetire[k] = Math.round(fvStart + fvAdd);
    }
    const autoY = (autoDivStats && autoDivStats.byBucket && autoDivStats.byBucket[k]) ? autoDivStats.byBucket[k].yieldPct : 0;
    const effDivR = (bCfg.divRate !== null && bCfg.divRate !== undefined) ? Number(bCfg.divRate) : autoY;
    effDivRateByBucket[k] = Number(Math.max(0, Math.min(25, effDivR)).toFixed(2));
    divAtRetire[k] = Math.round((projAtRetire[k] || 0) * (effDivRateByBucket[k] / 100));
    totalProjBuckets += projAtRetire[k] || 0;
    totalRetireAnnualDiv += divAtRetire[k];
  });

  const weightedRetireDivYield = totalProjBuckets > 0
    ? Number(((totalRetireAnnualDiv / totalProjBuckets) * 100).toFixed(2))
    : 0;

  return {
    projAtRetire,
    totalAnnualBucketAdd,
    totalProjBuckets: Math.round(totalProjBuckets),
    effDivRateByBucket,
    divAtRetire,
    totalRetireAnnualDiv: Math.round(totalRetireAnnualDiv),
    autoRetireMonthlyDiv: Math.round(totalRetireAnnualDiv / 12),
    weightedRetireDivYield
  };
}

function solveRequiredPostRetireRate(retireNetWorth, cfg, effExternalMonthly, effNpsMonthly) {
  const postYears = Math.max(1, cfg.lifeExpectancy - cfg.retireAge);
  const evalEnd = (annualRatePct) => {
    const rM = (annualRatePct / 100) / 12;
    let cur = retireNetWorth;
    for (let yr = 1; yr <= postYears; yr++) {
      const age = cfg.retireAge + yr;
      const monthlyIn = age >= cfg.npsStartAge ? (effExternalMonthly + effNpsMonthly) : effExternalMonthly;
      const netDrawM = cfg.retireMonthlySpend - monthlyIn;
      for (let mo = 0; mo < 12; mo++) {
        cur = cur * (1 + rM) - netDrawM;
      }
    }
    return cur;
  };
  if (evalEnd(0) >= 0) return 0.0;
  if (evalEnd(25) < 0) return 25.0;
  let lo = 0, hi = 25;
  for (let i = 0; i < 45; i++) {
    const mid = (lo + hi) / 2;
    if (evalEnd(mid) >= 0) hi = mid;
    else lo = mid;
  }
  return Number(hi.toFixed(2));
}

function solveRequiredOverallRate(curNetWorth, cfg, dcYearlyList, effExternalMonthly, effNpsMonthly) {
  const totalYears = Math.max(1, cfg.lifeExpectancy - cfg.curAge);
  const evalEnd = (annualRatePct) => {
    const rM = (annualRatePct / 100) / 12;
    let cur = curNetWorth;
    for (let yr = 1; yr <= totalYears; yr++) {
      const age = cfg.curAge + yr;
      if (age <= cfg.retireAge) {
        const dcAddM = (dcYearlyList[yr - 1] || 0) / 12;
        for (let mo = 0; mo < 12; mo++) {
          cur = cur * (1 + rM) + cfg.monthlySave + dcAddM;
        }
        if (cfg.lumpYear === yr && cfg.lumpAmount !== 0) cur += cfg.lumpAmount;
      } else {
        const monthlyIn = age >= cfg.npsStartAge ? (effExternalMonthly + effNpsMonthly) : effExternalMonthly;
        const netDrawM = cfg.retireMonthlySpend - monthlyIn;
        for (let mo = 0; mo < 12; mo++) {
          cur = cur * (1 + rM) - netDrawM;
        }
      }
    }
    return cur;
  };
  if (evalEnd(0) >= 0) return 0.0;
  if (evalEnd(25) < 0) return 25.0;
  let lo = 0, hi = 25;
  for (let i = 0; i < 45; i++) {
    const mid = (lo + hi) / 2;
    if (evalEnd(mid) >= 0) hi = mid;
    else lo = mid;
  }
  return Number(hi.toFixed(2));
}

function applyFirePreset(presetKey) {
  const cfg = getFireConfig();
  cfg.preset = presetKey;
  const keepAdd = (k, fallback) => (cfg.buckets && cfg.buckets[k] && cfg.buckets[k].annualAdd !== undefined) ? Number(cfg.buckets[k].annualAdd) : fallback;
  const keepDiv = (k) => (cfg.buckets && cfg.buckets[k] && cfg.buckets[k].divRate !== undefined) ? cfg.buckets[k].divRate : null;

  if (presetKey === 'min_tax') {
    cfg.retireMonthlySpend = 3800000;
    cfg.buckets = {
      sevIrp: { rate: 4.5, annualAdd: keepAdd('sevIrp', 0),       divRate: keepDiv('sevIrp'), drawRate: 10.0, startAge: cfg.retireAge },
      dcSeed: { rate: 5.0, annualAdd: 0,                          divRate: keepDiv('dcSeed'), drawRate: 3.5,  startAge: cfg.retireAge },
      genIrp: { rate: 5.0, annualAdd: keepAdd('genIrp', 3000000), divRate: keepDiv('genIrp'), drawRate: 3.5,  startAge: cfg.retireAge },
      penSav: { rate: 5.5, annualAdd: keepAdd('penSav', 6000000), divRate: keepDiv('penSav'), drawRate: 3.5,  startAge: cfg.retireAge },
      isa:    { rate: 6.0, annualAdd: keepAdd('isa', 0),          divRate: keepDiv('isa'),    drawRate: 10.0, startAge: cfg.retireAge }
    };
  } else if (presetKey === 'div_50m') {
    cfg.retireMonthlySpend = 4170000;
    if (!cfg.useAutoDiv) cfg.extraMonthlyDiv = Math.max(cfg.extraMonthlyDiv, 1500000);
    cfg.buckets = {
      sevIrp: { rate: 5.0, annualAdd: keepAdd('sevIrp', 0),       divRate: keepDiv('sevIrp'), drawRate: 7.0, startAge: cfg.retireAge },
      dcSeed: { rate: 5.5, annualAdd: 0,                          divRate: keepDiv('dcSeed'), drawRate: 5.0, startAge: cfg.retireAge },
      genIrp: { rate: 5.5, annualAdd: keepAdd('genIrp', 3000000), divRate: keepDiv('genIrp'), drawRate: 5.0, startAge: cfg.retireAge },
      penSav: { rate: 6.0, annualAdd: keepAdd('penSav', 6000000), divRate: keepDiv('penSav'), drawRate: 5.0, startAge: cfg.retireAge },
      isa:    { rate: 6.5, annualAdd: keepAdd('isa', 5000000),    divRate: keepDiv('isa'),    drawRate: 6.0, startAge: cfg.retireAge }
    };
  } else if (presetKey === 'bridge_focus') {
    cfg.retireMonthlySpend = 4000000;
    cfg.buckets = {
      sevIrp: { rate: 4.5, annualAdd: keepAdd('sevIrp', 0),       divRate: keepDiv('sevIrp'), drawRate: 12.0, startAge: cfg.retireAge },
      dcSeed: { rate: 5.0, annualAdd: 0,                          divRate: keepDiv('dcSeed'), drawRate: 4.0,  startAge: cfg.npsStartAge },
      genIrp: { rate: 5.0, annualAdd: keepAdd('genIrp', 3000000), divRate: keepDiv('genIrp'), drawRate: 4.0,  startAge: cfg.npsStartAge },
      penSav: { rate: 5.5, annualAdd: keepAdd('penSav', 6000000), divRate: keepDiv('penSav'), drawRate: 4.5,  startAge: cfg.npsStartAge },
      isa:    { rate: 6.0, annualAdd: keepAdd('isa', 5000000),    divRate: keepDiv('isa'),    drawRate: 12.0, startAge: cfg.retireAge }
    };
  } else if (presetKey === 'my_actual') {
    const snap = getActualUserFinanceSnapshot();
    if (snap.avgSave > 0) cfg.monthlySave = snap.avgSave;
    if (snap.avgExp >= 500000) cfg.retireMonthlySpend = snap.avgExp;
    cfg.useAutoDiv = true;
    cfg.buckets = {
      sevIrp: { rate: snap.bucketRates.sevIrp.sim, annualAdd: keepAdd('sevIrp', 0),       divRate: null, drawRate: 8.0, startAge: cfg.retireAge },
      dcSeed: { rate: snap.bucketRates.dcSeed.sim, annualAdd: 0,                          divRate: null, drawRate: 4.5, startAge: cfg.retireAge },
      genIrp: { rate: snap.bucketRates.genIrp.sim, annualAdd: keepAdd('genIrp', 3000000), divRate: null, drawRate: 4.0, startAge: cfg.retireAge },
      penSav: { rate: snap.bucketRates.penSav.sim, annualAdd: keepAdd('penSav', 6000000), divRate: null, drawRate: 4.0, startAge: cfg.retireAge },
      isa:    { rate: snap.bucketRates.isa.sim,    annualAdd: keepAdd('isa', 0),          divRate: null, drawRate: 8.0, startAge: cfg.retireAge }
    };
    if (typeof showToast === 'function') {
      showToast(`내 현황 반영 완료 (중앙값 월저축 ${fmtCompact(cfg.monthlySave)} · 수익률 ${snap.overallSimRate}% · 실적 배당률 적용)`);
    }
  }
  state.fireSimConfig = cfg;
  if (typeof saveState === 'function') saveState();
  renderGoalRetirementTab();
}

function runFullRetirementSimulation(curNetWorth, cfg, autoBuckets, dcNps, bucketProj, accumRatePct, postRatePct) {
  const totalYears = Math.max(1, cfg.lifeExpectancy - cfg.curAge);
  const effRent = cfg.useAutoRent ? getActiveLeaseMonthlyRentTotal() : cfg.extraMonthlyRent;
  const effDivMonthly = cfg.useAutoDiv ? bucketProj.autoRetireMonthlyDiv : cfg.extraMonthlyDiv;
  const effExtraOther = cfg.extraMonthlyOther;
  // 순자산 성장(총수익률) 시뮬레이션에서는 포트폴리오 외부 현금흐름(월세 + 기타 + 국민연금)만 차감해 배당 이중계산 방지
  const effExternalMonthly = effRent + effExtraOther;
  const effNpsMonthly = cfg.useAutoNps ? dcNps.estNpsMonthly : cfg.npsMonthlyManual;

  const { projAtRetire, totalAnnualBucketAdd, divAtRetire } = bucketProj;
  const drawAtRetire = {};
  ['sevIrp', 'dcSeed', 'genIrp', 'penSav', 'isa'].forEach(k => {
    const bCfg = cfg.buckets[k] || { rate: 5, drawRate: 4, startAge: cfg.retireAge };
    const dr = (Number(bCfg.drawRate) || 0) / 100;
    drawAtRetire[k] = Math.round((projAtRetire[k] || 0) * dr);
  });

  const privateTaxableAnnual = (cfg.buckets.dcSeed.startAge <= cfg.retireAge ? drawAtRetire.dcSeed : 0)
    + (cfg.buckets.genIrp.startAge <= cfg.retireAge ? drawAtRetire.genIrp : 0)
    + (cfg.buckets.penSav.startAge <= cfg.retireAge ? drawAtRetire.penSav : 0);
  const taxFreeOrReducedAnnual = (cfg.buckets.sevIrp.startAge <= cfg.retireAge ? drawAtRetire.sevIrp : 0)
    + (cfg.buckets.isa.startAge <= cfg.retireAge ? drawAtRetire.isa : 0);

  const bridgeActiveDivAnnual = ['sevIrp', 'dcSeed', 'genIrp', 'penSav', 'isa'].reduce((s, k) => {
    return s + ((cfg.buckets[k] && cfg.buckets[k].startAge <= cfg.retireAge) ? (divAtRetire[k] || 0) : 0);
  }, 0);
  // 배당 자동 시 연금·ISA 배당은 계좌 출금 안에 포함되므로 이중합산 방지; 수동 배당 시 별도 현금흐름으로 합산
  const manualDivExtra = cfg.useAutoDiv ? 0 : effDivMonthly;
  const bridgeMonthlyIn = Math.round((privateTaxableAnnual + taxFreeOrReducedAnnual) / 12) + effRent + effExtraOther + manualDivExtra;
  const post65PrivateAnnual = drawAtRetire.dcSeed + drawAtRetire.genIrp + drawAtRetire.penSav;
  const post65MonthlyIn = Math.round((post65PrivateAnnual + drawAtRetire.sevIrp + drawAtRetire.isa) / 12) + effRent + effExtraOther + manualDivExtra + effNpsMonthly;

  const pts = [{ age: cfg.curAge, val: Math.round(curNetWorth) }];
  let cur = curNetWorth;
  let retireNetWorth = Math.round(curNetWorth);
  let depletedAge = null;
  const rAccM = (accumRatePct / 100) / 12;
  const rPostM = (postRatePct / 100) / 12;

  for (let yr = 1; yr <= totalYears; yr++) {
    const age = cfg.curAge + yr;
    if (age <= cfg.retireAge) {
      const dcAddM = (dcNps.dcYearlyList[yr - 1] || 0) / 12;
      for (let mo = 0; mo < 12; mo++) {
        cur = cur * (1 + rAccM) + cfg.monthlySave + dcAddM;
      }
      if (cfg.lumpYear === yr && cfg.lumpAmount !== 0) cur += cfg.lumpAmount;
      if (age === cfg.retireAge) retireNetWorth = Math.round(cur);
    } else {
      const monthlyIn = age >= cfg.npsStartAge ? (effExternalMonthly + effNpsMonthly) : effExternalMonthly;
      const netDrawM = cfg.retireMonthlySpend - monthlyIn;
      for (let mo = 0; mo < 12; mo++) {
        cur = cur * (1 + rPostM) - netDrawM;
      }
      if (cur <= 0) {
        cur = 0;
        if (depletedAge === null) depletedAge = age;
      }
    }
    pts.push({ age, val: Math.round(cur) });
  }

  return {
    pts,
    retireNetWorth,
    endNetWorth: pts[pts.length - 1].val,
    depletedAge,
    effRent,
    effDivMonthly,
    effExtraOther,
    effExternalMonthly,
    effNpsMonthly,
    projAtRetire,
    totalAnnualBucketAdd,
    divAtRetire,
    bridgeActiveDivMonthly: Math.round(bridgeActiveDivAnnual / 12),
    drawAtRetire,
    privateTaxableAnnual,
    taxFreeOrReducedAnnual,
    bridgeMonthlyIn,
    post65MonthlyIn,
    isPrivateOver15M: privateTaxableAnnual > 15000000,
    isDivOver20M: !cfg.useAutoDiv && (effDivMonthly * 12) > 20000000
  };
}

function renderGoalRetirementTab() {
  const container = document.getElementById('goalAnalysisContainer');
  if (!container) return;

  const { currentYear: y, currentMonth: m } = state;
  const totalAsset = typeof getSectionTotal === 'function' ? getSectionTotal('asset', y, m) : 0;
  const totalDebt = typeof getSectionTotal === 'function' ? getSectionTotal('debt', y, m) : 0;
  const curNetWorth = Math.round(totalAsset - totalDebt);

  const cfg = getFireConfig();
  const autoBuckets = getAutoPensionAndIsaBuckets();
  const autoRent = getActiveLeaseMonthlyRentTotal();
  const snap = getActualUserFinanceSnapshot();
  const dcNps = projectDcAndNpsToRetire(cfg, autoBuckets);
  const autoDivStats = getAutoPensionDividendStats(autoBuckets);
  const bucketProj = projectPensionBucketsAndDividends(cfg, autoBuckets, dcNps, autoDivStats);

  const effRent = cfg.useAutoRent ? autoRent : cfg.extraMonthlyRent;
  const effDivMonthly = cfg.useAutoDiv ? bucketProj.autoRetireMonthlyDiv : cfg.extraMonthlyDiv;
  const effExtraOther = cfg.extraMonthlyOther;
  const effExternalMonthly = effRent + effExtraOther;
  const effNpsMonthly = cfg.useAutoNps ? dcNps.estNpsMonthly : cfg.npsMonthlyManual;

  // 역산 1: 은퇴 전·후 통합 필요 수익률 (총수익률 기준: 배당 + 시세차익)
  const reqOverallRate = solveRequiredOverallRate(curNetWorth, cfg, dcNps.dcYearlyList, effExternalMonthly, effNpsMonthly);

  // 기준 축적 수익률로 은퇴 시점 자본 산출 후 -> 역산 2: 은퇴 후 필요 수익률 (총수익률 기준)
  const baseAccRate = cfg.preset === 'my_actual' ? snap.overallSimRate : 5.0;
  const simBasePre = runFullRetirementSimulation(curNetWorth, cfg, autoBuckets, dcNps, bucketProj, baseAccRate, 4.0);
  const reqPostRate = solveRequiredPostRetireRate(simBasePre.retireNetWorth, cfg, effExternalMonthly, effNpsMonthly);

  // 배당으로 충당되는 수익률 및 추가 시세차익 필요분
  const effDivYieldPct = cfg.useAutoDiv
    ? bucketProj.weightedRetireDivYield
    : (simBasePre.retireNetWorth > 0 ? Number(((effDivMonthly * 12 / simBasePre.retireNetWorth) * 100).toFixed(2)) : 0);
  const postExDivGap = Number(Math.max(0, reqPostRate - effDivYieldPct).toFixed(2));

  // 그래프용 3개 곡선: 보수(3%), 필요수익률(역산 r*), 적극(7%)
  const simLow  = runFullRetirementSimulation(curNetWorth, cfg, autoBuckets, dcNps, bucketProj, 3.0, Math.max(3.0, reqPostRate));
  const simReq  = runFullRetirementSimulation(curNetWorth, cfg, autoBuckets, dcNps, bucketProj, reqOverallRate, reqOverallRate);
  const simHigh = runFullRetirementSimulation(curNetWorth, cfg, autoBuckets, dcNps, bucketProj, 7.0, Math.max(4.5, reqPostRate));

  const bridgeGap = simReq.bridgeMonthlyIn - cfg.retireMonthlySpend;

  // Build life-cycle SVG
  const allVals = [...simLow.pts, ...simReq.pts, ...simHigh.pts].map(p => p.val);
  const maxV = Math.max(...allVals, 1);
  const hi = maxV * 1.08, lo = 0;
  const w = 640, h = 215, lx = 50, rx = 615, ty = 18, by = 182;
  const spanAge = Math.max(1, cfg.lifeExpectancy - cfg.curAge);
  const mapX = (age) => lx + ((age - cfg.curAge) / spanAge) * (rx - lx);
  const mapY = (v) => by - ((v - lo) / Math.max(1, hi - lo)) * (by - ty);
  const toPoly = (arr) => arr.map(p => `${mapX(p.age).toFixed(1)},${mapY(p.val).toFixed(1)}`).join(' ');
  const retX = mapX(cfg.retireAge);
  const npsX = mapX(cfg.npsStartAge);

  const xLabels = [];
  for (let a = cfg.curAge; a <= cfg.lifeExpectancy; a += 5) {
    xLabels.push(`<text x="${mapX(a).toFixed(1)}" y="${h - 8}" text-anchor="middle" font-size="10" font-weight="700" fill="var(--text-muted)">${a}세</text>`);
  }

  // 계좌별 목표 수익률 배분 가이드 (역산된 통합 필요수익률 reqOverallRate 기준)
  const clampR = (v) => Number(Math.max(2.0, Math.min(12.0, v)).toFixed(1));
  const suggestedRates = {
    sevIrp: clampR(reqOverallRate - 1.0),
    dcSeed: clampR(reqOverallRate - 0.5),
    genIrp: clampR(reqOverallRate),
    penSav: clampR(reqOverallRate + 0.5),
    isa:    clampR(reqOverallRate + 1.0)
  };

  const bucketMeta = [
    { key: 'sevIrp', name: '퇴직금 IRP', tag: '퇴직세 감면 · 건보료제외', col: '#0d9488' },
    { key: 'dcSeed', name: '퇴직연금 DC (푸른씨앗)', tag: `연봉 1/12 자동 (연 ${cfg.salaryGrowthPct}%↑)`, col: '#2563eb', isDcAuto: true },
    { key: 'genIrp', name: '일반 퇴직연금 / IRP', tag: '사적연금 1,500만 한도', col: '#4f46e5' },
    { key: 'penSav', name: '연금저축 1 · 2', tag: '사적연금 1,500만 한도', col: '#7c3aed' },
    { key: 'isa',    name: 'ISA 계좌', tag: '비과세·9.9% · 건보료제외', col: '#16a34a' }
  ];
  const totalBucketCur = bucketMeta.reduce((s, b) => s + (autoBuckets[b.key] || 0), 0);

  const bucketRowsHtml = bucketMeta.map(b => {
    const curV = autoBuckets[b.key] || 0;
    const share = totalBucketCur > 0 ? (curV / totalBucketCur) * 100 : 0;
    const bCfg = cfg.buckets[b.key] || { rate: 5, annualAdd: 0, divRate: null, drawRate: 4, startAge: cfg.retireAge };
    const retV = bucketProj.projAtRetire[b.key] || 0;
    const annDraw = simReq.drawAtRetire[b.key] || 0;
    const annDiv = bucketProj.divAtRetire[b.key] || 0;
    const effDivR = bucketProj.effDivRateByBucket[b.key] || 0;
    const actualDivInfo = autoDivStats.byBucket[b.key] || { yieldPct: 0, ttmDiv: 0 };
    const isManualDivR = bCfg.divRate !== null && bCfg.divRate !== undefined;
    const addCell = b.isDcAuto
      ? `<div style="font-size:11px; font-weight:800; color:var(--col-asset);">${fmtCompact(dcNps.dcFirstYearAdd)}~${fmtCompact(dcNps.dcLastYearAdd)}</div><div style="font-size:9.5px; color:var(--text-muted);">연봉 1/12 자동</div>`
      : `<input type="number" step="50" min="0" data-fb-add="${b.key}" value="${Math.round((Number(bCfg.annualAdd) || 0) / 10000)}" style="width:54px; padding:2px 4px; font-size:11.5px; text-align:right; border:1px solid var(--border); border-radius:5px; background:var(--surface); color:var(--text);" />만`;
    return `
      <tr>
        <td>
          <div style="font-weight:800; color:var(--text);">${b.name}</div>
          <div style="font-size:10px; color:var(--text-muted);">${b.tag}</div>
        </td>
        <td style="text-align:right; font-variant-numeric:tabular-nums;">
          <div style="font-weight:800;">${fmtCompact(curV)}</div>
          <div style="font-size:10px; color:var(--text-muted);">${share.toFixed(1)}%</div>
        </td>
        <td style="text-align:center;">${addCell}</td>
        <td style="text-align:center;">
          <input type="number" step="0.5" data-fb-rate="${b.key}" value="${bCfg.rate}" style="width:46px; padding:2px 4px; font-size:11.5px; text-align:right; border:1px solid var(--border); border-radius:5px; background:var(--surface); color:var(--text);" />%
          <div style="font-size:9.5px; color:var(--col-teal);">권장 ${suggestedRates[b.key]}%</div>
        </td>
        <td style="text-align:right; font-weight:800; color:${b.col}; font-variant-numeric:tabular-nums;">${fmtCompact(retV)}</td>
        <td style="text-align:center;">
          <input type="number" step="0.1" min="0" max="25" data-fb-divrate="${b.key}" value="${effDivR.toFixed(1)}" style="width:46px; padding:2px 4px; font-size:11.5px; text-align:right; border:1px solid ${isManualDivR ? 'var(--col-purple)' : 'var(--border)'}; border-radius:5px; background:var(--surface); color:var(--text);" />%
          <div style="font-size:9.5px; color:${isManualDivR ? 'var(--col-purple)' : 'var(--text-muted)'};">${isManualDivR ? `수동(실적 ${actualDivInfo.yieldPct.toFixed(1)}%)` : `실적 ${actualDivInfo.yieldPct.toFixed(1)}%`}</div>
        </td>
        <td style="text-align:center;">
          <input type="number" step="0.5" data-fb-draw="${b.key}" value="${bCfg.drawRate}" style="width:46px; padding:2px 4px; font-size:11.5px; text-align:right; border:1px solid var(--border); border-radius:5px; background:var(--surface); color:var(--text);" />%
        </td>
        <td style="text-align:center;">
          <input type="number" min="55" max="75" data-fb-age="${b.key}" value="${bCfg.startAge}" style="width:44px; padding:2px 4px; font-size:11.5px; text-align:right; border:1px solid var(--border); border-radius:5px; background:var(--surface); color:var(--text);" />세
        </td>
        <td style="text-align:right; font-weight:800; font-variant-numeric:tabular-nums;">
          <div>출금 월 ${fmtCompact(Math.round(annDraw / 12))}</div>
          <div style="font-size:10px; color:${annDiv > 0 ? 'var(--col-purple)' : 'var(--text-muted)'};">배당 월 ${fmtCompact(Math.round(annDiv / 12))}</div>
        </td>
      </tr>
    `;
  }).join('');

  const reqOverallTone = reqOverallRate <= 4.5 ? 'var(--col-income)' : (reqOverallRate <= 7.0 ? '#d97706' : 'var(--col-expense)');
  const reqPostTone = reqPostRate <= 4.5 ? 'var(--col-income)' : (reqPostRate <= 7.0 ? '#d97706' : 'var(--col-expense)');
  const postRateSub = reqPostRate === 0
    ? `은퇴자본 ${fmtCompact(simBasePre.retireNetWorth)} (연 ${baseAccRate}% 축적 시)`
    : (effDivYieldPct > 0
      ? (postExDivGap === 0
        ? `배당 연 ${effDivYieldPct.toFixed(1)}%만으로 충당 가능! (자본 ${fmtCompact(simBasePre.retireNetWorth)})`
        : `배당 연 ${effDivYieldPct.toFixed(1)}% + 시세차익 ${postExDivGap.toFixed(1)}% (자본 ${fmtCompact(simBasePre.retireNetWorth)})`)
      : `은퇴시점 자본 ${fmtCompact(simBasePre.retireNetWorth)} (연 ${baseAccRate}% 축적 시)`);

  container.innerHTML = `
    <!-- 전략 프리셋 바 -->
    <div style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:8px; margin-bottom:10px; padding:8px 12px; background:var(--surface); border:1px solid var(--border); border-radius:12px;">
      <span style="font-size:12px; font-weight:800; color:var(--text);">🎯 은퇴 · 인출 전략 프리셋</span>
      <div style="display:flex; gap:6px; flex-wrap:wrap;">
        <button type="button" class="btn-mini ${cfg.preset === 'my_actual' ? 'accent' : ''}" data-fire-preset="my_actual" style="${cfg.preset === 'my_actual' ? '' : 'border-color:var(--col-teal); color:var(--col-teal);'}">★ 내 현황 기준 (실적 자동)</button>
        <button type="button" class="btn-mini ${cfg.preset === 'min_tax' ? 'accent' : ''}" data-fire-preset="min_tax">① 최저 세금 · 건보료</button>
        <button type="button" class="btn-mini ${cfg.preset === 'div_50m' ? 'accent' : ''}" data-fire-preset="div_50m">② 연 5,000만 현금흐름</button>
        <button type="button" class="btn-mini ${cfg.preset === 'bridge_focus' ? 'accent' : ''}" data-fire-preset="bridge_focus">③ 55~64세 크레바스 집중</button>
      </div>
      <div style="width:100%; font-size:11px; color:var(--text-muted); padding-top:5px; border-top:1px dashed var(--border); display:flex; gap:12px; flex-wrap:wrap;">
        <span>📊 <strong>내 실적 참고(${snap.validMonths}개월 중앙값):</strong> 월 저축 <strong style="color:var(--col-income);">${fmtCompact(snap.avgSave)}</strong> (${snap.saveRatePct}%)</span>
        <span>· 월 지출 <strong>${fmtCompact(snap.avgExp)}</strong></span>
        <span>· 평가수익률 <strong style="color:var(--col-asset);">${snap.rawOverallRet >= 0 ? '+' : ''}${snap.rawOverallRet}%</strong></span>
        <span>· 연금/ISA 배당률 <strong style="color:var(--col-purple);">연 ${autoDivStats.weightedCurYield.toFixed(2)}%</strong> (12개월 월 ${fmtCompact(autoDivStats.totalCurMonthlyDiv)})</span>
      </div>
    </div>

    <!-- 상단 핵심 결과 KPI 5칸 (목표 수익률 · 은퇴후 수익률 · 예상 배당 · 국민연금 · 크레바스 월 흐름) -->
    <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(195px, 1fr)); gap:10px; margin-bottom:12px;">
      <div class="kpi-card" style="--kpi-accent: ${reqOverallTone};">
        <div class="kpi-label">★ 목표 필요 수익률 (통합 역산)</div>
        <div class="kpi-val-row">
          <div class="kpi-val" style="color:${reqOverallTone};">${reqOverallRate === 0 ? '0.0% (충분)' : `연 ${reqOverallRate.toFixed(2)}%`}</div>
          <div class="kpi-sub">${cfg.retireAge}세 은퇴 · ${cfg.lifeExpectancy}세까지 월 ${fmtCompact(cfg.retireMonthlySpend)} 유지</div>
        </div>
      </div>

      <div class="kpi-card" style="--kpi-accent: ${reqPostTone};">
        <div class="kpi-label">은퇴 후 필요 수익률 (${cfg.retireAge}→${cfg.lifeExpectancy}세)</div>
        <div class="kpi-val-row">
          <div class="kpi-val" style="color:${reqPostTone};">${reqPostRate === 0 ? '0.0% (원금충분)' : `연 ${reqPostRate.toFixed(2)}%`}</div>
          <div class="kpi-sub">${postRateSub}</div>
        </div>
      </div>

      <div class="kpi-card" style="--kpi-accent: var(--col-purple);">
        <div class="kpi-label">${cfg.retireAge}세 예상 배당 (${cfg.useAutoDiv ? '계좌별 자동' : '수동 입력'})</div>
        <div class="kpi-val-row">
          <div class="kpi-val" style="color:var(--col-purple);">월 ${fmtCompact(effDivMonthly)}원</div>
          <div class="kpi-sub">${cfg.useAutoDiv
            ? `은퇴 가중배당률 연 ${bucketProj.weightedRetireDivYield.toFixed(2)}% · 현재 연 ${autoDivStats.weightedCurYield.toFixed(2)}%`
            : `연 ${fmtCompact(effDivMonthly * 12)} (은퇴자본 대비 연 ${effDivYieldPct.toFixed(1)}%)`}</div>
        </div>
      </div>

      <div class="kpi-card" style="--kpi-accent: var(--col-asset);">
        <div class="kpi-label">국민연금 자동추산 (${cfg.npsStartAge}세 개시)</div>
        <div class="kpi-val-row">
          <div class="kpi-val" style="color:var(--col-asset);">월 ${fmtCompact(effNpsMonthly)}원</div>
          <div class="kpi-sub">${cfg.retireAge}세 누적예상 ${fmtCompact(dcNps.npsProjectedTotal)} (현재 ${fmtCompact(autoBuckets.npsTotal)})</div>
        </div>
      </div>

      <div class="kpi-card" style="--kpi-accent: ${bridgeGap >= 0 ? 'var(--col-income)' : '#d97706'};">
        <div class="kpi-label">${cfg.retireAge}~${cfg.npsStartAge - 1}세 크레바스 월 흐름</div>
        <div class="kpi-val-row">
          <div class="kpi-val" style="color:${bridgeGap >= 0 ? 'var(--col-income)' : '#d97706'};">${fmtCompact(simReq.bridgeMonthlyIn)}원/월</div>
          <div class="kpi-sub">65세+ 월 ${fmtCompact(simReq.post65MonthlyIn)} · 배당 월 ${fmtCompact(cfg.useAutoDiv ? simReq.bridgeActiveDivMonthly : effDivMonthly)}</div>
        </div>
      </div>
    </div>

    <!-- 세금 · 건보료 리스크 체크 바 -->
    <div style="display:flex; gap:8px; flex-wrap:wrap; margin-bottom:12px;">
      <span class="cat-mgr-count" style="padding:4px 10px; font-size:11.5px; color:${simReq.isPrivateOver15M ? 'var(--col-expense)' : 'var(--col-income)'}; border-color:${simReq.isPrivateOver15M ? 'var(--col-expense)' : 'var(--col-income)'};">
        ${simReq.isPrivateOver15M ? '⚠ 사적연금 과세 인출 연 1,500만 초과' : '✓ 사적연금 저율분리과세(3.3~5.5%) 구간'} (연 ${fmtCompact(simReq.privateTaxableAnnual)})
      </span>
      <span class="cat-mgr-count" style="padding:4px 10px; font-size:11.5px; color:${simReq.isDivOver20M ? 'var(--col-expense)' : 'var(--col-purple)'}; border-color:${simReq.isDivOver20M ? 'var(--col-expense)' : 'var(--col-purple)'};">
        ${cfg.useAutoDiv
          ? `✓ 연금·ISA 예상 배당 연 ${fmtCompact(bucketProj.totalRetireAnnualDiv)} (가중 연 ${bucketProj.weightedRetireDivYield.toFixed(1)}% · 종소세 제외)`
          : (simReq.isDivOver20M
            ? `⚠ 수동 배당 연 2,000만 초과 (일반계좌 시 종소세·건보료 주의 · 연 ${fmtCompact(effDivMonthly * 12)})`
            : `✓ 수동 배당 연 2,000만 이하 (연 ${fmtCompact(effDivMonthly * 12)})`)}
      </span>
      <span class="cat-mgr-count" style="padding:4px 10px; font-size:11.5px; color:var(--col-asset); border-color:var(--col-asset);">
        DC(푸른씨앗) 은퇴까지 자동적립: 총 ${fmtCompact(dcNps.dcTotalAdd)} (연봉 1/12)
      </span>
      ${effExtraOther > 0 ? `<span class="cat-mgr-count" style="padding:4px 10px; font-size:11.5px; color:var(--col-teal); border-color:var(--col-teal);">기타 월수입: 월 ${fmtCompact(effExtraOther)} (연 ${fmtCompact(effExtraOther * 12)})</span>` : ''}
    </div>

    <!-- 컨트롤 변수 설정 패널 (퇴직시기 · 연봉상승률 · 납입금 · 생활비 · 월세/배당/기타/국민연금) -->
    <div class="tax-salary-bar" style="margin-bottom:12px; flex-direction:column; align-items:stretch; gap:8px;">
      <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap; font-size:12px;">
        <label>현재 <input type="number" id="fireCurAge" min="20" max="80" value="${cfg.curAge}" style="width:46px; padding:3px 5px; border:1px solid var(--border); border-radius:6px; background:var(--surface); color:var(--text);" />세</label>
        <label>은퇴 <input type="number" id="fireRetAge" min="30" max="85" value="${cfg.retireAge}" style="width:46px; padding:3px 5px; border:1px solid var(--border); border-radius:6px; background:var(--surface); color:var(--text);" />세</label>
        <label>수명 <input type="number" id="fireLifeAge" min="65" max="105" value="${cfg.lifeExpectancy}" style="width:46px; padding:3px 5px; border:1px solid var(--border); border-radius:6px; background:var(--surface); color:var(--text);" />세</label>
        <label>26년 연봉 <input type="text" inputmode="numeric" id="fireSal26Inp" value="${fmtNum(cfg.baseSalary2026)}" style="width:105px; padding:3px 6px; text-align:right; border:1px solid var(--border); border-radius:6px; background:var(--surface); color:var(--text);" />원</label>
        <label>연봉상승률 <input type="number" step="0.5" id="fireSalGrowInp" value="${cfg.salaryGrowthPct}" style="width:48px; padding:3px 5px; border:1px solid var(--border); border-radius:6px; background:var(--surface); color:var(--text);" />%</label>
        <label>월 저축 <input type="text" inputmode="numeric" id="fireSaveInp" value="${fmtNum(cfg.monthlySave)}" style="width:94px; padding:3px 6px; text-align:right; border:1px solid var(--border); border-radius:6px; background:var(--surface); color:var(--text);" />원</label>
        <label>은퇴 월생활비 <input type="text" inputmode="numeric" id="fireSpendInp" value="${fmtNum(cfg.retireMonthlySpend)}" style="width:94px; padding:3px 6px; text-align:right; border:1px solid var(--border); border-radius:6px; background:var(--surface); color:var(--text);" />원</label>
      </div>
      <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap; font-size:12px; padding-top:6px; border-top:1px dashed var(--border);">
        <label style="display:inline-flex; align-items:center; gap:4px; font-weight:700; color:var(--col-teal);">
          <input type="checkbox" id="fireAutoRentChk" ${cfg.useAutoRent ? 'checked' : ''} /> 월세 자동(${fmtCompact(autoRent)})
        </label>
        <input type="text" inputmode="numeric" id="fireRentInp" value="${fmtNum(effRent)}" ${cfg.useAutoRent ? 'disabled' : ''} style="width:82px; padding:3px 6px; text-align:right; border:1px solid var(--border); border-radius:6px; background:var(--surface); color:var(--text);" />

        <label style="display:inline-flex; align-items:center; gap:4px; font-weight:700; color:var(--col-purple);">
          <input type="checkbox" id="fireAutoDivChk" ${cfg.useAutoDiv ? 'checked' : ''} /> 배당 자동(${fmtCompact(bucketProj.autoRetireMonthlyDiv)} · 연 ${bucketProj.weightedRetireDivYield.toFixed(1)}%)
        </label>
        <input type="text" inputmode="numeric" id="fireDivInp" value="${fmtNum(effDivMonthly)}" ${cfg.useAutoDiv ? 'disabled' : ''} style="width:82px; padding:3px 6px; text-align:right; border:1px solid var(--border); border-radius:6px; background:var(--surface); color:var(--text);" />

        <label>기타 <input type="text" inputmode="numeric" id="fireOtherInp" value="${fmtNum(effExtraOther)}" placeholder="0" style="width:82px; padding:3px 6px; text-align:right; border:1px solid var(--border); border-radius:6px; background:var(--surface); color:var(--text);" />원</label>

        <label style="display:inline-flex; align-items:center; gap:4px; font-weight:700; color:var(--col-asset);">
          <input type="checkbox" id="fireAutoNpsChk" ${cfg.useAutoNps ? 'checked' : ''} /> 국민연금 자동(${fmtCompact(dcNps.estNpsMonthly)})
        </label>
        <input type="text" inputmode="numeric" id="fireNpsInp" value="${fmtNum(effNpsMonthly)}" ${cfg.useAutoNps ? 'disabled' : ''} style="width:82px; padding:3px 6px; text-align:right; border:1px solid var(--border); border-radius:6px; background:var(--surface); color:var(--text);" />

        <button type="button" class="btn-mini accent" id="fireApplyBtn" style="margin-left:auto;">역산 · 적용</button>
      </div>
    </div>

    <!-- 생애 순자산 축적·인출 곡선 (역산 목표수익률 기준선 강조) -->
    <div style="background:var(--surface); border:1px solid var(--border); border-radius:12px; padding:14px 16px; margin-bottom:12px;">
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:6px;">
        <span style="font-size:13px; font-weight:800; color:var(--text);">■ 생애 순자산 곡선 (${cfg.curAge}세 → ${cfg.retireAge}세 은퇴 → ${cfg.lifeExpectancy}세)</span>
        <span style="font-size:11px; font-weight:700; display:flex; gap:10px; flex-wrap:wrap;">
          <span style="color:var(--col-teal);">● 보수 3%</span>
          <span style="color:var(--col-income);">● 목표 역산 ${reqOverallRate.toFixed(1)}%</span>
          <span style="color:var(--col-purple);">● 적극 7%</span>
          <span style="color:var(--col-debt);">┆ ${cfg.retireAge}세 은퇴</span>
          <span style="color:var(--col-asset);">┆ ${cfg.npsStartAge}세 국민연금</span>
        </span>
      </div>
      <svg viewBox="0 0 ${w} ${h}" style="width:100%; height:220px; display:block;">
        <line x1="${retX.toFixed(1)}" y1="${ty}" x2="${retX.toFixed(1)}" y2="${by}" stroke="var(--col-debt)" stroke-width="1.5" stroke-dasharray="4 3" />
        <line x1="${npsX.toFixed(1)}" y1="${ty}" x2="${npsX.toFixed(1)}" y2="${by}" stroke="var(--col-asset)" stroke-width="1.2" stroke-dasharray="3 3" />
        <polyline fill="none" stroke="var(--col-teal)" stroke-width="2" points="${toPoly(simLow.pts)}" />
        <polyline fill="none" stroke="var(--col-income)" stroke-width="2.8" points="${toPoly(simReq.pts)}" />
        <polyline fill="none" stroke="var(--col-purple)" stroke-width="2" points="${toPoly(simHigh.pts)}" />
        <text x="${lx - 4}" y="${ty + 6}" text-anchor="end" font-size="9.5" fill="var(--text-muted)">${fmtCompact(hi)}</text>
        <text x="${lx - 4}" y="${by}" text-anchor="end" font-size="9.5" fill="var(--text-muted)">0원</text>
        ${xLabels.join('')}
      </svg>
    </div>

    <!-- 세분화 연금 · ISA 계좌별 운용 · 배당률 · 출금 테이블 -->
    <div style="background:var(--surface); border:1px solid var(--border); border-radius:12px; padding:12px 14px;">
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:8px;">
        <span style="font-size:13px; font-weight:800; color:var(--text);">■ 세분화 연금 · ISA 계좌별 목표수익률 · 배당률 · 출금</span>
        <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
          <span style="font-size:11px; color:var(--text-muted);">현재 ${fmtCompact(totalBucketCur)} · 연납입 ${fmtCompact(bucketProj.totalAnnualBucketAdd)} · 은퇴예상 ${fmtCompact(bucketProj.totalProjBuckets)} (배당 월 ${fmtCompact(bucketProj.autoRetireMonthlyDiv)})</span>
          <button type="button" class="btn-mini" id="fireResetActualDivBtn">실적 배당률 복원</button>
          <button type="button" class="btn-mini" id="fireMatchDrawToDivBtn">배당률→출금 맞추기</button>
          <button type="button" class="btn-mini accent" id="fireApplySuggestedRatesBtn">권장 목표수익률 일괄적용</button>
        </div>
      </div>
      <div style="overflow-x:auto;">
        <table class="detail-table" style="width:100%; min-width:680px;">
          <thead>
            <tr>
              <th>계좌 구분</th>
              <th style="text-align:right;">현재 잔액</th>
              <th style="text-align:center;">연 추가납입</th>
              <th style="text-align:center;">목표수익률</th>
              <th style="text-align:right;">${cfg.retireAge}세 예상</th>
              <th style="text-align:center;">배당률(실적)</th>
              <th style="text-align:center;">연 출금률</th>
              <th style="text-align:center;">개시 나이</th>
              <th style="text-align:right;">예상 수령(배당)</th>
            </tr>
          </thead>
          <tbody>${bucketRowsHtml}</tbody>
        </table>
      </div>
    </div>
  `;

  // Bind presets
  container.querySelectorAll('[data-fire-preset]').forEach(btn => {
    btn.addEventListener('click', () => applyFirePreset(btn.dataset.firePreset));
  });

  // Comma formatting
  ['fireSal26Inp', 'fireSaveInp', 'fireSpendInp', 'fireRentInp', 'fireDivInp', 'fireOtherInp', 'fireNpsInp'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.addEventListener('input', () => { const f = formatCommaInputStr(el.value, false); if (el.value !== f) el.value = f; });
  });

  const autoRentChk = document.getElementById('fireAutoRentChk');
  const rentInp = document.getElementById('fireRentInp');
  if (autoRentChk && rentInp) {
    autoRentChk.addEventListener('change', () => {
      rentInp.disabled = autoRentChk.checked;
      if (autoRentChk.checked) rentInp.value = fmtNum(autoRent);
    });
  }

  const autoDivChk = document.getElementById('fireAutoDivChk');
  const divInp = document.getElementById('fireDivInp');
  if (autoDivChk && divInp) {
    autoDivChk.addEventListener('change', () => {
      divInp.disabled = autoDivChk.checked;
      if (autoDivChk.checked) {
        divInp.value = fmtNum(bucketProj.autoRetireMonthlyDiv);
      } else if (cfg.extraMonthlyDiv > 0) {
        divInp.value = fmtNum(cfg.extraMonthlyDiv);
      }
    });
  }

  const autoNpsChk = document.getElementById('fireAutoNpsChk');
  const npsInp = document.getElementById('fireNpsInp');
  if (autoNpsChk && npsInp) {
    autoNpsChk.addEventListener('change', () => {
      npsInp.disabled = autoNpsChk.checked;
      if (autoNpsChk.checked) npsInp.value = fmtNum(dcNps.estNpsMonthly);
    });
  }

  const resetDivBtn = document.getElementById('fireResetActualDivBtn');
  if (resetDivBtn) {
    resetDivBtn.addEventListener('click', () => {
      ['sevIrp', 'dcSeed', 'genIrp', 'penSav', 'isa'].forEach(k => {
        if (cfg.buckets[k]) cfg.buckets[k].divRate = null;
      });
      cfg.useAutoDiv = true;
      state.fireSimConfig = cfg;
      if (typeof saveState === 'function') saveState();
      renderGoalRetirementTab();
      if (typeof showToast === 'function') showToast(`최근 12개월 실제 계좌별 배당률(가중 연 ${autoDivStats.weightedCurYield.toFixed(2)}%)이 복원되었습니다.`);
    });
  }

  const matchDrawBtn = document.getElementById('fireMatchDrawToDivBtn');
  if (matchDrawBtn) {
    matchDrawBtn.addEventListener('click', () => {
      ['sevIrp', 'dcSeed', 'genIrp', 'penSav', 'isa'].forEach(k => {
        if (cfg.buckets[k] && bucketProj.effDivRateByBucket[k] > 0) {
          cfg.buckets[k].drawRate = Number(bucketProj.effDivRateByBucket[k].toFixed(1));
        }
      });
      state.fireSimConfig = cfg;
      if (typeof saveState === 'function') saveState();
      renderGoalRetirementTab();
      if (typeof showToast === 'function') showToast('배당이 있는 계좌의 연 출금률을 배당률에 맞췄습니다. (원금 보존 기준)');
    });
  }

  const applySuggBtn = document.getElementById('fireApplySuggestedRatesBtn');
  if (applySuggBtn) {
    applySuggBtn.addEventListener('click', () => {
      ['sevIrp', 'dcSeed', 'genIrp', 'penSav', 'isa'].forEach(k => {
        if (cfg.buckets[k]) cfg.buckets[k].rate = suggestedRates[k];
      });
      state.fireSimConfig = cfg;
      if (typeof saveState === 'function') saveState();
      renderGoalRetirementTab();
      if (typeof showToast === 'function') showToast(`목표 역산(${reqOverallRate.toFixed(1)}%) 기준 계좌별 권장 수익률이 적용되었습니다.`);
    });
  }

  const applyBtn = document.getElementById('fireApplyBtn');
  if (applyBtn) {
    applyBtn.addEventListener('click', () => {
      const nextBuckets = {};
      ['sevIrp', 'dcSeed', 'genIrp', 'penSav', 'isa'].forEach(k => {
        const addEl = container.querySelector(`[data-fb-add="${k}"]`);
        const rEl = container.querySelector(`[data-fb-rate="${k}"]`);
        const drEl = container.querySelector(`[data-fb-divrate="${k}"]`);
        const dEl = container.querySelector(`[data-fb-draw="${k}"]`);
        const aEl = container.querySelector(`[data-fb-age="${k}"]`);
        const actualY = (autoDivStats.byBucket[k] && autoDivStats.byBucket[k].yieldPct) || 0;
        const prevWasManual = cfg.buckets[k] && cfg.buckets[k].divRate !== null && cfg.buckets[k].divRate !== undefined;
        const inpDivR = drEl ? Math.max(0, Math.min(25, Number(drEl.value) || 0)) : actualY;
        const keepAutoDivR = !prevWasManual && Math.abs(inpDivR - Number(actualY.toFixed(1))) < 0.05;
        nextBuckets[k] = {
          annualAdd: k === 'dcSeed' ? 0 : Math.max(0, Math.round((Number(addEl && addEl.value) || 0) * 10000)),
          rate: Math.max(0, Math.min(20, Number(rEl && rEl.value) || 0)),
          divRate: keepAutoDivR ? null : Number(inpDivR.toFixed(2)),
          drawRate: Math.max(0, Math.min(30, Number(dEl && dEl.value) || 0)),
          startAge: Math.max(55, Math.min(75, Number(aEl && aEl.value) || 55))
        };
      });
      const useAutoDivNext = !!(autoDivChk && autoDivChk.checked);
      const nextManualDiv = useAutoDivNext
        ? cfg.extraMonthlyDiv
        : Math.max(0, parseNum(divInp ? divInp.value : 0));
      state.fireSimConfig = {
        ...cfg,
        preset: 'custom',
        curAge: Math.max(20, Math.min(80, Number(document.getElementById('fireCurAge').value) || 43)),
        retireAge: Math.max(30, Math.min(85, Number(document.getElementById('fireRetAge').value) || 55)),
        lifeExpectancy: Math.max(65, Math.min(105, Number(document.getElementById('fireLifeAge').value) || 90)),
        baseSalary2026: Math.max(10000000, parseNum(document.getElementById('fireSal26Inp').value)),
        salaryGrowthPct: Math.max(0, Math.min(15, Number(document.getElementById('fireSalGrowInp').value) || 0)),
        monthlySave: Math.max(0, parseNum(document.getElementById('fireSaveInp').value)),
        retireMonthlySpend: Math.max(500000, parseNum(document.getElementById('fireSpendInp').value)),
        useAutoRent: !!(autoRentChk && autoRentChk.checked),
        extraMonthlyRent: Math.max(0, parseNum(rentInp ? rentInp.value : 0)),
        useAutoDiv: useAutoDivNext,
        extraMonthlyDiv: nextManualDiv,
        extraMonthlyOther: Math.max(0, parseNum(document.getElementById('fireOtherInp') ? document.getElementById('fireOtherInp').value : 0)),
        useAutoNps: !!(autoNpsChk && autoNpsChk.checked),
        npsMonthlyManual: Math.max(0, parseNum(npsInp ? npsInp.value : 0)),
        buckets: nextBuckets
      };
      if (typeof saveState === 'function') saveState();
      renderGoalRetirementTab();
      if (typeof showToast === 'function') showToast('은퇴 역산 · 배당 시뮬레이션이 갱신되었습니다.');
    });
  }
}

/* ================= #3. 대시보드 고정비·구독 요약 & 이상지출 알림 ================= */
function renderDashboardInsights() {
  const slot = document.getElementById('dashboardInsightsSlot');
  if (!slot) return;

  const { currentYear: y, currentMonth: m } = state;
  const expRules = (state.cashflowRules || []).filter(r => r && r.enabled !== false && r.type !== 'income');
  const fixedSum = expRules.reduce((s, r) => s + (Number(r.amount) || 0), 0);
  const topRules = expRules.slice().sort((a, b) => (Number(b.amount) || 0) - (Number(a.amount) || 0)).slice(0, 4);

  const anomalies = [];
  const expCats = (state.categories && state.categories.expense) || [];
  expCats.forEach(cat => {
    const curVal = typeof getCatValue === 'function' ? getCatValue(cat, y, m) : 0;
    if (!(curVal >= 50000)) return;
    let sum3 = 0, cnt3 = 0;
    for (let k = 1; k <= 3; k++) {
      const p = getPrevYM(y, m, k);
      const pv = typeof getCatValue === 'function' ? getCatValue(cat, p.y, p.m) : 0;
      if (pv > 0) { sum3 += pv; cnt3++; }
    }
    if (cnt3 === 0) return;
    const avg3 = sum3 / cnt3;
    const diff = curVal - avg3;
    const pct = avg3 > 0 ? (diff / avg3) * 100 : 0;
    if (pct >= 30 && diff >= 50000) {
      anomalies.push({ name: cat.name, curVal, avg3: Math.round(avg3), diff: Math.round(diff), pct });
    }
  });
  anomalies.sort((a, b) => b.diff - a.diff);

  const fixedChips = topRules.length
    ? topRules.map(r => `<span class="cat-mgr-count" style="font-size:11px;">${r.label || r.keyword} ${fmtCompact(r.amount)}</span>`).join(' ')
    : '<span style="font-size:11.5px; color:var(--text-muted);">현금흐름 › 키워드 규칙에 고정비 등록 시 자동 집계</span>';

  const anomalyHtml = anomalies.length
    ? anomalies.slice(0, 3).map(a => `
        <div style="display:flex; justify-content:space-between; align-items:center; font-size:12px; padding:3px 0;">
          <span style="font-weight:800; color:var(--text);">${a.name}</span>
          <span style="color:var(--col-expense); font-weight:800; font-variant-numeric:tabular-nums;">+${a.pct.toFixed(0)}% <span style="font-size:11px; color:var(--text-muted); font-weight:600;">(평균 ${fmtCompact(a.avg3)} → ${fmtCompact(a.curVal)})</span></span>
        </div>
      `).join('')
    : `<div style="font-size:12px; color:var(--col-income); font-weight:700;">✓ 최근 3개월 평균 대비 30% 이상 급증한 이상지출이 없습니다.</div>`;

  slot.innerHTML = `
    <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(290px, 1fr)); gap:10px;">
      <div style="background:var(--surface); border:1px solid var(--border); border-radius:12px; padding:11px 14px; border-left:3px solid var(--col-teal);">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:5px;">
          <span style="font-size:12.5px; font-weight:800; color:var(--text);">📌 월 고정비 · 구독 요약 (${expRules.length}건)</span>
          <span style="font-size:14px; font-weight:900; color:var(--col-teal); font-variant-numeric:tabular-nums;">${fmtNum(fixedSum)}원/월</span>
        </div>
        <div style="display:flex; flex-wrap:wrap; gap:5px;">${fixedChips}</div>
      </div>

      <div style="background:var(--surface); border:1px solid var(--border); border-radius:12px; padding:11px 14px; border-left:3px solid ${anomalies.length ? 'var(--col-expense)' : 'var(--col-income)'};">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:5px;">
          <span style="font-size:12.5px; font-weight:800; color:var(--text);">🔔 ${m}월 이상지출 알림 (3개월 평균 +30%↑)</span>
          <span class="cat-mgr-count" style="color:${anomalies.length ? 'var(--col-expense)' : 'var(--col-income)'};">${anomalies.length ? `${anomalies.length}건 주의` : '안정'}</span>
        </div>
        ${anomalyHtml}
      </div>
    </div>
  `;
}

(function initFireAndInsightsHooks() {
  if (typeof renderDashboard === 'function') {
    const _origRenderDash = renderDashboard;
    renderDashboard = function() {
      const res = _origRenderDash.apply(this, arguments);
      renderDashboardInsights();
      return res;
    };
  }
  if (typeof renderInvestAnalysis === 'function') {
    const _origRenderInv2 = renderInvestAnalysis;
    renderInvestAnalysis = function() {
      const res = _origRenderInv2.apply(this, arguments);
      if (typeof activeInvestSubTab !== 'undefined' && activeInvestSubTab === 'goal') {
        renderGoalRetirementTab();
      }
      return res;
    };
  }
  setTimeout(() => {
    if (document.getElementById('dashboardInsightsSlot')) renderDashboardInsights();
  }, 50);
})();
