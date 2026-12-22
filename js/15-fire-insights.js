/* js/15-fire-insights.js — #2 목표·은퇴·연금/ISA 역산 시뮬레이터(연금저축2 비과세 분리·원금 수동보정·법정인출순서·6개 계좌 고갈 모달) & #3 대시보드 인사이트 (v37.24 · 실적 지출 범위 토글(본인 지출만/전체 지출) 추가) */

/* ================= #2. 순자산 목표 & 은퇴·연금 역산 시뮬레이터 (투자분석 › 목표·은퇴) ================= */

const FIRE_BUCKET_KEYS = ['genIrp', 'penSav', 'penSavNonTax', 'dcSeed', 'sevIrp', 'isa'];

const FIRE_BUCKET_META = [
  { key: 'genIrp',       name: '일반 퇴직연금 / IRP',      shortName: '일반 IRP',    taxGroup: 'included', taxLabel: '종합과세 포함', taxSub: '사적연금 연 1,500만 한도', col: '#4f46e5', isDcAuto: false, isSeverance: false, isNonTaxPrincipal: false },
  { key: 'penSav',       name: '연금저축 (세액공제)',      shortName: '연금저축1',   taxGroup: 'included', taxLabel: '종합과세 포함', taxSub: '사적연금 연 1,500만 한도', col: '#7c3aed', isDcAuto: false, isSeverance: false, isNonTaxPrincipal: false },
  { key: 'penSavNonTax', name: '연금저축 (세액공제 제외)', shortName: '연금저축2',   taxGroup: 'excluded', taxLabel: '종합과세 미포함', taxSub: '납입원금 비과세(0%) · 운용수익만 합산', col: '#0284c7', isDcAuto: false, isSeverance: false, isNonTaxPrincipal: true },
  { key: 'dcSeed',       name: '퇴직연금 DC (푸른씨앗)',   shortName: 'DC(푸른씨앗)', taxGroup: 'excluded', taxLabel: '종합과세 미포함', taxSub: '퇴직금 분리 · 퇴직후 운용수익만 합산', col: '#2563eb', isDcAuto: true,  isSeverance: true,  isNonTaxPrincipal: false },
  { key: 'sevIrp',       name: '퇴직금 IRP',               shortName: '퇴직금 IRP',  taxGroup: 'excluded', taxLabel: '종합과세 미포함', taxSub: '퇴직금 분리 · 운용수익만 합산', col: '#0d9488', isDcAuto: false, isSeverance: true,  isNonTaxPrincipal: false },
  { key: 'isa',          name: 'ISA 계좌',                 shortName: 'ISA',         taxGroup: 'excluded', taxLabel: '종합과세 미포함', taxSub: '비과세·9.9% 분리 · 건보료 제외', col: '#16a34a', isDcAuto: false, isSeverance: false, isNonTaxPrincipal: false }
];

const FIRE_DEFAULT_PRIORITIES = { penSavNonTax: 1, isa: 2, sevIrp: 3, dcSeed: 4, penSav: 5, genIrp: 6 };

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

// 2026년 지역가입자 건강보험료 + 장기요양보험료 연간 추정 (v37.22)
// - 건강보험료율 7.19%, 장기요양보험료율(건보료 대비) 13.14%, 재산 점수당 211.5원, 하한 월 20,160원 / 상한 월 4,591,740원
// - 재산세 과세표준(시세×약 42% 추정)에서 기본공제 1억 원 차감 후 60등급 간이 점수표 적용 (자동차 폐지 반영)
// - 소득평가: 국민연금 50%, 임대소득(월세) 필요경비 50% 차감 추정, 수동배당 연 1,000만 초과 시 전액, 기타 100%, 사적연금·ISA 0%
function calcNhisPropertyScore2026(taxablePropKrw) {
  const v = Math.max(0, Number(taxablePropKrw) || 0);
  if (v <= 0) return 0;
  const pts = [
    [0, 0],
    [4500000, 22],
    [10000000, 210],
    [30000000, 352],
    [50000000, 446],
    [100000000, 646],
    [200000000, 854],
    [300000000, 1020],
    [500000000, 1243],
    [1000000000, 1655],
    [2000000000, 2069],
    [4500000000, 2341]
  ];
  if (v >= pts[pts.length - 1][0]) return 2341;
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1];
    const [x1, y1] = pts[i];
    if (v <= x1) {
      const ratio = (v - x0) / Math.max(1, x1 - x0);
      return Math.round(y0 + ratio * (y1 - y0));
    }
  }
  return 2341;
}

function estimateRetireeAnnualHealthIns(cfg, effRent, effDivMonthly, effExtraOther, effNpsMonthly, includeNps = true) {
  const reGrp = (state.assetDetails || []).find(g => g.type === 'realestate' || g.catId === 'ast_re');
  const reMarketVal = reGrp && Array.isArray(reGrp.items)
    ? reGrp.items.reduce((s, it) => s + Math.max(0, Number(it && it.currentValue) || 0), 0)
    : 0;
  // 재산세 과세표준 간이 추정: 시세 × 공시가격비율(70%) × 공정시장가액비율(60%) ≈ 42%
  const propTaxBase = Math.round(reMarketVal * 0.42);
  const taxableProp = Math.max(0, propTaxBase - 100000000); // 기본공제 1억 원
  const propScore = calcNhisPropertyScore2026(taxableProp);
  const monthlyPropNhi = Math.round(propScore * 211.5);

  const npsEvalAnnual = includeNps ? Math.round((Math.max(0, Number(effNpsMonthly) || 0) * 12) * 0.5) : 0;
  const rentEvalAnnual = Math.round((Math.max(0, Number(effRent) || 0) * 12) * 0.5);
  const manualDivAnnual = (cfg && !cfg.useAutoDiv) ? Math.round(Math.max(0, Number(effDivMonthly) || 0) * 12) : 0;
  const divEvalAnnual = manualDivAnnual > 10000000 ? manualDivAnnual : 0;
  const otherEvalAnnual = Math.round(Math.max(0, Number(effExtraOther) || 0) * 12);

  const annualAssessableIncome = npsEvalAnnual + rentEvalAnnual + divEvalAnnual + otherEvalAnnual;
  const monthlyIncomeNhi = Math.round((annualAssessableIncome / 12) * 0.0719);

  const monthlyBaseNhi = Math.min(4591740, Math.max(20160, monthlyIncomeNhi + monthlyPropNhi));
  const monthlyLtc = Math.round(monthlyBaseNhi * 0.1314);
  const monthlyTotal = monthlyBaseNhi + monthlyLtc;
  return {
    annualTotal: monthlyTotal * 12,
    monthlyTotal,
    annualBaseNhi: monthlyBaseNhi * 12,
    annualLtc: monthlyLtc * 12,
    monthlyIncomeNhi,
    monthlyPropNhi,
    reMarketVal: Math.round(reMarketVal),
    propTaxBase,
    taxableProp,
    annualAssessableIncome
  };
}

function getBaseSalary2026Auto() {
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
  const penGrp = (state.assetDetails || []).find(g => g.catId === 'ast_pen' || g.type === 'pension');
  const penMeta = penGrp && penGrp.accountMeta && penGrp.accountMeta[k];
  const isPen = groupCatId === 'ast_pen'
    || !!(accInfo && (accInfo.isPension || accInfo.groupCatId === 'ast_pen'))
    || /(연금|IRP|퇴직연금|푸른씨앗|DC)/i.test(k);
  if (!isPen) return null;
  if (/푸른씨앗|DC/i.test(k)) return 'dcSeed';
  if (/퇴직금/.test(k)) return 'sevIrp';
  if (/IRP|퇴직연금/i.test(k)) return 'genIrp';
  const isTaxExcludedFlag = (accInfo && accInfo.includeTaxCredit === false)
    || (penMeta && penMeta.includeTaxCredit === false);
  const isNonTaxName = /(비과세|미공제|세액공제\s*제외|연금저축\s*2)/i.test(String(acct || ''));
  if (isTaxExcludedFlag || isNonTaxName) return 'penSavNonTax';
  return 'penSav';
}

function getAutoPensionAndIsaBuckets() {
  const penGrp = (state.assetDetails || []).find(g => g.catId === 'ast_pen' || g.type === 'pension');
  const secGrp = (state.assetDetails || []).find(g => g.catId === 'ast_sec' || g.type === 'securities');

  const acctTotals = {};
  const acctGroupId = {};
  const nonTaxCostAndCash = { cost: 0, cash: 0 };

  const addGrp = (grp, isSecOnlyIsa) => {
    if (!grp) return;
    const perAcct = {};
    (grp.items || []).forEach(it => {
      const k = `${it.institution || ''}|${it.account || ''}`;
      const evalAmt = (Number(it.qty) || 0) * (Number(it.curPrice) || 0);
      perAcct[k] = (perAcct[k] || 0) + evalAmt;
      if (!isSecOnlyIsa && classifyPensionIsaBucketKey(it.institution, it.account, grp.catId) === 'penSavNonTax') {
        nonTaxCostAndCash.cost += (Number(it.qty) || 0) * (Number(it.avgPrice) || Number(it.curPrice) || 0);
      }
    });
    Object.entries(grp.accountMeta || {}).forEach(([k, meta]) => {
      const cAmt = Number(meta && meta.cash) || 0;
      perAcct[k] = (perAcct[k] || 0) + cAmt;
      if (!isSecOnlyIsa) {
        const [inst, acct] = k.split('|');
        if (classifyPensionIsaBucketKey(inst, acct, grp.catId) === 'penSavNonTax') {
          nonTaxCostAndCash.cash += cAmt;
        }
      }
    });
    Object.entries(perAcct).forEach(([k, val]) => {
      if (isSecOnlyIsa && !/ISA/i.test(k)) return;
      acctTotals[k] = (acctTotals[k] || 0) + Math.round(val);
      if (!acctGroupId[k]) acctGroupId[k] = grp.catId || (isSecOnlyIsa ? 'ast_sec' : 'ast_pen');
    });
  };
  addGrp(penGrp, false);
  addGrp(secGrp, true);

  let sevIrp = 0, dcSeed = 0, genIrp = 0, penSav = 0, penSavNonTax = 0, isa = 0;
  Object.entries(acctTotals).forEach(([k, v]) => {
    if (!(v > 0)) return;
    const [inst, acct] = k.split('|');
    const bk = classifyPensionIsaBucketKey(inst, acct, acctGroupId[k] || '');
    if (bk === 'isa') isa += v;
    else if (bk === 'dcSeed') dcSeed += v;
    else if (bk === 'sevIrp') sevIrp += v;
    else if (bk === 'genIrp') genIrp += v;
    else if (bk === 'penSavNonTax') penSavNonTax += v;
    else penSav += v;
  });

  // 연금저축(세액공제 제외) 누적 납입원금 자동 추정: 입금-출금 순입금 우선, 미기록 시 매수원가+예수금 추정
  const cutoffIso = typeof getActiveCutoffDateISO === 'function' ? getActiveCutoffDateISO() : '';
  let netNonTaxDeposit = 0;
  (state.secTransactions || []).forEach(tx => {
    if (!tx || (tx.txType !== 'deposit' && tx.txType !== 'withdraw')) return;
    if (cutoffIso && tx.date && tx.date > cutoffIso) return;
    const bk = classifyPensionIsaBucketKey(tx.institution, tx.account, tx.groupCatId);
    if (bk !== 'penSavNonTax') return;
    const amt = Number(tx.amount) || 0;
    if (tx.txType === 'deposit') netNonTaxDeposit += amt;
    else netNonTaxDeposit -= amt;
  });
  let nonTaxPrincipalAuto = 0;
  let nonTaxPrincipalSource = '입금원장';
  if (netNonTaxDeposit > 0) {
    nonTaxPrincipalAuto = Math.round(Math.min(penSavNonTax > 0 ? penSavNonTax : netNonTaxDeposit, netNonTaxDeposit));
    nonTaxPrincipalSource = '입금원장';
  } else if (penSavNonTax > 0) {
    const est = Math.round(Math.max(0, nonTaxCostAndCash.cost + nonTaxCostAndCash.cash));
    nonTaxPrincipalAuto = Math.min(Math.round(penSavNonTax), est > 0 ? est : Math.round(penSavNonTax));
    nonTaxPrincipalSource = '매수원가 추정';
  }

  const npsTotal = (penGrp && Number(penGrp.nationalPensionTotal)) || 0;
  return {
    sevIrp: Math.round(sevIrp),
    dcSeed: Math.round(dcSeed),
    genIrp: Math.round(genIrp),
    penSav: Math.round(penSav),
    penSavNonTax: Math.round(penSavNonTax),
    isa: Math.round(isa),
    nonTaxPrincipalAuto: Math.round(nonTaxPrincipalAuto),
    nonTaxPrincipalSource,
    npsTotal: Math.round(npsTotal)
  };
}

function getAutoPensionDividendStats(autoBuckets) {
  const { currentYear: y, currentMonth: m } = state;
  const months12 = typeof getLastNMonths === 'function' ? getLastNMonths(y, m, 12) : [];
  const startYM = months12.length ? months12[0].key : `${y}-01`;
  const endYM = months12.length ? months12[months12.length - 1].key : ymKey(y, m);
  const cutoffIso = typeof getActiveCutoffDateISO === 'function' ? getActiveCutoffDateISO() : '';

  const keys = FIRE_BUCKET_KEYS;
  const ttmDiv = { sevIrp: 0, dcSeed: 0, genIrp: 0, penSav: 0, penSavNonTax: 0, isa: 0 };
  const txCount = { sevIrp: 0, dcSeed: 0, genIrp: 0, penSav: 0, penSavNonTax: 0, isa: 0 };
  const monthSets = { sevIrp: new Set(), dcSeed: new Set(), genIrp: new Set(), penSav: new Set(), penSavNonTax: new Set(), isa: new Set() };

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

function getActualUserFinanceSnapshot(expScope = 'self') {
  const { currentYear: y, currentMonth: m } = state;
  const scope = expScope === 'all' ? 'all' : 'self';
  const primaryUser = (state.users && state.users[0] && state.users[0].name) || '본인';
  const calcMedian = (arr) => {
    if (!arr.length) return 0;
    const s = arr.slice().sort((a, b) => a - b);
    const mid = Math.floor(s.length / 2);
    return s.length % 2 === 0 ? Math.round((s[mid - 1] + s[mid]) / 2) : Math.round(s[mid]);
  };

  // 본인 지출만 월별 집계 (기타·타 사용자 일시성 지출 제외, 상품권 충전 이체 제외)
  const selfExpByYM = {};
  const hasExpTxs = Array.isArray(state.expenseTransactions) && state.expenseTransactions.length > 0;
  if (scope === 'self' && hasExpTxs) {
    state.expenseTransactions.forEach(tx => {
      if (!tx || tx.isVoucherCharge) return;
      const u = tx.user || primaryUser;
      if (u !== primaryUser) return;
      const ym = String(tx.date || '').slice(0, 7);
      if (!ym) return;
      selfExpByYM[ym] = (selfExpByYM[ym] || 0) + (Number(tx.amount) || 0);
    });
  }

  const incArr = [], expArr = [];
  let validMonths = 0;
  const months = typeof getLastNMonths === 'function' ? getLastNMonths(y, m, 12) : [];
  months.forEach(mo => {
    const totInc = typeof getSectionTotal === 'function' ? getSectionTotal('income', mo.y, mo.m) : 0;
    const virtInc = typeof getVirtualIncomeForMonth === 'function' ? getVirtualIncomeForMonth(mo.y, mo.m) : 0;
    const cashInc = Math.max(0, totInc - virtInc);
    const exp = (scope === 'self' && hasExpTxs)
      ? Math.round(selfExpByYM[mo.key] || 0)
      : (typeof getSectionTotal === 'function' ? getSectionTotal('expense', mo.y, mo.m) : 0);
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
  const bCost = { sevIrp: 0, dcSeed: 0, genIrp: 0, penSav: 0, penSavNonTax: 0, isa: 0 };
  const bEval = { sevIrp: 0, dcSeed: 0, genIrp: 0, penSav: 0, penSavNonTax: 0, isa: 0 };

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
  FIRE_BUCKET_KEYS.forEach(k => {
    if (bCost[k] > 0) {
      const rawR = ((bEval[k] - bCost[k]) / bCost[k]) * 100;
      bucketRates[k] = { raw: Number(rawR.toFixed(1)), sim: clampRate(rawR), hasData: true };
    } else {
      bucketRates[k] = { raw: Number(rawOverallRet.toFixed(1)), sim: overallSimRate, hasData: false };
    }
  });

  return {
    expScope: scope,
    primaryUser,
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

function normalizeBucketPriorities(buckets) {
  const keys = FIRE_BUCKET_KEYS;
  const sorted = keys.slice().sort((a, b) => {
    const pa = Number(buckets[a] && buckets[a].priority) || FIRE_DEFAULT_PRIORITIES[a] || 99;
    const pb = Number(buckets[b] && buckets[b].priority) || FIRE_DEFAULT_PRIORITIES[b] || 99;
    if (pa !== pb) return pa - pb;
    return (FIRE_DEFAULT_PRIORITIES[a] || 99) - (FIRE_DEFAULT_PRIORITIES[b] || 99);
  });
  sorted.forEach((k, idx) => {
    if (buckets[k]) buckets[k].priority = idx + 1;
  });
  return buckets;
}

function getFireConfig() {
  const cfg = (state.fireSimConfig && typeof state.fireSimConfig === 'object') ? state.fireSimConfig : {};
  const autoRent = getActiveLeaseMonthlyRentTotal();
  const autoSal = getBaseSalary2026Auto();
  const hasSavedNonTax = !!(cfg.buckets && cfg.buckets.penSavNonTax);
  const buckets = (() => {
    const defaults = {
      penSavNonTax: { rate: 5.5, annualAdd: 0,       divRate: null, drawRate: 10.0, startAge: 55, priority: 1 },
      isa:          { rate: 6.0, annualAdd: 0,       divRate: null, drawRate: 10.0, startAge: 55, priority: 2 },
      sevIrp:       { rate: 4.5, annualAdd: 0,       divRate: null, drawRate: 8.0,  startAge: 55, priority: 3 },
      dcSeed:       { rate: 5.0, annualAdd: 0,       divRate: null, drawRate: 8.0,  startAge: 55, priority: 4 },
      penSav:       { rate: 5.5, annualAdd: 6000000, divRate: null, drawRate: 4.0,  startAge: 55, priority: 5 },
      genIrp:       { rate: 5.0, annualAdd: 3000000, divRate: null, drawRate: 4.0,  startAge: 55, priority: 6 }
    };
    const out = {};
    Object.keys(defaults).forEach(k => {
      const savedB = (cfg.buckets && cfg.buckets[k]) || null;
      const merged = Object.assign({}, defaults[k], savedB || {});
      if (merged.divRate === '' || merged.divRate === undefined || merged.divRate === null || Number.isNaN(Number(merged.divRate))) {
        merged.divRate = null;
      } else {
        merged.divRate = Number(Math.max(0, Math.min(25, Number(merged.divRate))).toFixed(2));
      }
      // v37.19 마이그레이션: 기존 5개 계좌 설정만 저장돼 있던 경우 연금저축2를 기본 1순위로 배치하고 기존 순위를 +1 시프트
      let rawPrio = Number(merged.priority) || defaults[k].priority;
      if (!hasSavedNonTax && k !== 'penSavNonTax' && savedB && Number(savedB.priority) >= 1) {
        rawPrio = Number(savedB.priority) + 1;
      }
      merged.priority = Math.max(1, Math.min(6, Math.round(rawPrio)));
      out[k] = merged;
    });
    return normalizeBucketPriorities(out);
  })();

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
    penSavNonTaxPrincipalManual: (cfg.penSavNonTaxPrincipalManual !== undefined && cfg.penSavNonTaxPrincipalManual !== null && cfg.penSavNonTaxPrincipalManual !== '' && !Number.isNaN(Number(cfg.penSavNonTaxPrincipalManual)))
      ? Math.max(0, Math.round(Number(cfg.penSavNonTaxPrincipalManual)))
      : null,
    drawMode: cfg.drawMode === 'rate' ? 'rate' : 'priority',
    lifeChartMode: cfg.lifeChartMode === 'buckets' ? 'buckets' : 'networth',
    showNpsInChart: cfg.showNpsInChart !== false,
    bucketsCollapsed: !!cfg.bucketsCollapsed,
    actualExpScope: cfg.actualExpScope === 'all' ? 'all' : 'self',
    preset: cfg.preset || 'min_tax',
    buckets
  };
}

function projectDcAndNpsToRetire(cfg, autoBuckets) {
  const yearsToRetire = Math.max(0, cfg.retireAge - cfg.curAge);
  const g = (Number(cfg.salaryGrowthPct) || 0) / 100;
  const dcRate = (Number(cfg.buckets.dcSeed && cfg.buckets.dcSeed.rate) || 5.0) / 100;

  let dcVal = autoBuckets.dcSeed || 0;
  let dcTotalAdd = 0;
  let npsAccum = autoBuckets.npsTotal || 0;
  const npsCapBase = 6170000;
  const dcYearlyList = [];

  for (let yr = 1; yr <= yearsToRetire; yr++) {
    const sal = cfg.baseSalary2026 * Math.pow(1 + g, yr - 1);
    const dcAdd = Math.round(sal / 12);
    dcYearlyList.push(dcAdd);
    dcTotalAdd += dcAdd;
    dcVal = dcVal * (1 + dcRate) + dcAdd;

    const capY = npsCapBase * Math.pow(1.02, yr - 1);
    const monthlyBase = Math.min(capY, sal / 12);
    npsAccum += Math.round(monthlyBase * 0.09 * 12);
  }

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
  const keys = FIRE_BUCKET_KEYS;
  const projAtRetire = {};
  const effDivRateByBucket = {};
  const divAtRetire = {};
  let totalAnnualBucketAdd = dcNps.dcFirstYearAdd;
  let totalProjBuckets = 0;
  let totalRetireAnnualDiv = 0;

  keys.forEach(k => {
    const bCfg = cfg.buckets[k] || { rate: 5, annualAdd: 0, divRate: null, drawRate: 4, startAge: cfg.retireAge, priority: FIRE_DEFAULT_PRIORITIES[k] || 5 };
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

/* ---- 계좌별 미래 기간별 잔고·인출·고갈 시뮬레이터 (v37.16) ---- */
function simulateBucketTrajectories(cfg, autoBuckets, dcNps, bucketProj, effRent, effExtraOther, effDivMonthly, effNpsMonthly) {
  const keys = FIRE_BUCKET_KEYS;
  const baseYear = Number(state.currentYear) || new Date().getFullYear();
  const totalYears = Math.max(1, cfg.lifeExpectancy - cfg.curAge);
  const drawMode = cfg.drawMode === 'rate' ? 'rate' : 'priority';
  const priorityOrder = keys.slice().sort((a, b) => (cfg.buckets[a].priority || 99) - (cfg.buckets[b].priority || 99));

  const effNonTaxInitPrin = cfg.penSavNonTaxPrincipalManual !== null
    ? Math.max(0, Math.round(cfg.penSavNonTaxPrincipalManual))
    : Math.max(0, Math.round(autoBuckets.nonTaxPrincipalAuto || 0));

  const bal = {};
  const retireBal = {};
  const remSeverance = { dcSeed: 0, sevIrp: 0 };
  let remNonTaxPrincipal = effNonTaxInitPrin;
  const series = {};
  const stats = {};

  keys.forEach(k => {
    const startV = Math.round(autoBuckets[k] || 0);
    bal[k] = startV;
    retireBal[k] = startV;
    if (k === 'sevIrp') remSeverance.sevIrp = startV;
    if (k === 'dcSeed') remSeverance.dcSeed = startV;
    series[k] = [{
      age: cfg.curAge,
      calYear: baseYear,
      startBal: startV,
      add: 0,
      growth: 0,
      draw: 0,
      taxIncDraw: 0,
      taxExcDraw: 0,
      taxTag: '-',
      dividend: Math.round(startV * ((bucketProj.effDivRateByBucket[k] || 0) / 100)),
      endBal: startV,
      phase: '현재'
    }];
    stats[k] = {
      curBal: startV,
      retireBal: startV,
      endBal: startV,
      severancePrincipal: k === 'sevIrp' ? startV : (k === 'dcSeed' ? startV : 0),
      nonTaxPrincipalInit: k === 'penSavNonTax' ? effNonTaxInitPrin : 0,
      nonTaxPrincipalAtRetire: k === 'penSavNonTax' ? effNonTaxInitPrin : 0,
      totalSevWithdrawn: 0,
      totalNonTaxWithdrawn: 0,
      totalGainTaxableWithdrawn: 0,
      gainTaxStartAge: null,
      depletedAge: null,
      depletedYear: null,
      firstDrawAge: null,
      lastDrawAge: null,
      firstActiveDraw: 0,
      firstRetireYearDraw: 0,
      maxAnnualDraw: 0,
      totalAdded: 0,
      totalWithdrawn: 0
    };
  });

  const allSeries = [{
    age: cfg.curAge,
    calYear: baseYear,
    startBal: keys.reduce((s, k) => s + bal[k], 0),
    add: 0,
    growth: 0,
    draw: 0,
    dividend: keys.reduce((s, k) => s + series[k][0].dividend, 0),
    endBal: keys.reduce((s, k) => s + bal[k], 0),
    shortfall: 0,
    taxIncDraw: 0,
    taxExcDraw: 0,
    phase: '현재'
  }];

  let allDepletedAge = null;
  let allDepletedYear = null;
  let maxPrivateTaxableAnnual = 0;
  let maxPrivateTaxableAge = null;
  let totalShortfallYears = 0;
  let firstShortfallAge = null;

  for (let yr = 1; yr <= totalYears; yr++) {
    const age = cfg.curAge + yr;
    const calYear = baseYear + yr;

    if (age <= cfg.retireAge) {
      let sumStart = 0, sumAdd = 0, sumGrow = 0, sumEnd = 0, sumDiv = 0;
      keys.forEach(k => {
        const bCfg = cfg.buckets[k];
        const sBal = bal[k];
        const r = (Number(bCfg.rate) || 0) / 100;
        const add = (k === 'dcSeed')
          ? (dcNps.dcYearlyList[yr - 1] || 0)
          : Math.max(0, Number(bCfg.annualAdd) || 0);
        const growth = Math.round(sBal * r);
        const eBal = Math.max(0, Math.round(sBal + growth + add));
        const divA = Math.round(eBal * ((bucketProj.effDivRateByBucket[k] || 0) / 100));
        bal[k] = eBal;
        stats[k].totalAdded += add;
        if (k === 'penSavNonTax' && add > 0) {
          // 연금저축(세액공제 제외) 추가 납입금도 비과세 원금에 누적
          remNonTaxPrincipal += add;
        }
        if (age === cfg.retireAge) {
          retireBal[k] = eBal;
          stats[k].retireBal = eBal;
          if (k === 'dcSeed') {
            // 푸른씨앗(DC): 퇴직 시점까지 적립된 부담금+재직중 운용수익 전액이 이연퇴직소득
            remSeverance.dcSeed = eBal;
            stats.dcSeed.severancePrincipal = eBal;
          }
          if (k === 'penSavNonTax') {
            stats.penSavNonTax.nonTaxPrincipalAtRetire = Math.round(remNonTaxPrincipal);
          }
        }
        series[k].push({
          age, calYear, startBal: sBal, add, growth, draw: 0, taxIncDraw: 0, taxExcDraw: 0, taxTag: '-', dividend: divA, endBal: eBal,
          phase: age === cfg.retireAge ? '은퇴시점' : '축적'
        });
        sumStart += sBal; sumAdd += add; sumGrow += growth; sumEnd += eBal; sumDiv += divA;
      });
      allSeries.push({
        age, calYear, startBal: sumStart, add: sumAdd, growth: sumGrow, draw: 0, dividend: sumDiv, endBal: sumEnd,
        shortfall: 0, taxIncDraw: 0, taxExcDraw: 0,
        phase: age === cfg.retireAge ? '은퇴시점' : '축적'
      });
    } else {
      const startMap = {}, growMap = {}, availMap = {}, divMap = {}, drawMap = {};
      keys.forEach(k => {
        const bCfg = cfg.buckets[k];
        const sBal = bal[k];
        const r = (Number(bCfg.rate) || 0) / 100;
        const gAmt = Math.round(sBal * r);
        startMap[k] = sBal;
        growMap[k] = gAmt;
        availMap[k] = sBal + gAmt;
        divMap[k] = Math.round(sBal * ((bucketProj.effDivRateByBucket[k] || 0) / 100));
        drawMap[k] = 0;
      });

      const annualSpend = cfg.retireMonthlySpend * 12;
      const annualExternal = (effRent + effExtraOther + (cfg.useAutoDiv ? 0 : effDivMonthly) + (age >= cfg.npsStartAge ? effNpsMonthly : 0)) * 12;
      const neededFromBuckets = Math.max(0, annualSpend - annualExternal);
      let remNeed = neededFromBuckets;

      if (drawMode === 'priority') {
        priorityOrder.forEach(k => {
          const bCfg = cfg.buckets[k];
          if (remNeed <= 0) return;
          if (age < (Number(bCfg.startAge) || cfg.retireAge)) return;
          if (availMap[k] <= 0) return;
          const take = Math.min(availMap[k], remNeed);
          drawMap[k] = Math.round(take);
          remNeed = Math.max(0, remNeed - drawMap[k]);
        });
      } else {
        keys.forEach(k => {
          const bCfg = cfg.buckets[k];
          if (age < (Number(bCfg.startAge) || cfg.retireAge)) return;
          if (availMap[k] <= 0) return;
          const targetDraw = Math.round((retireBal[k] || 0) * ((Number(bCfg.drawRate) || 0) / 100));
          drawMap[k] = Math.round(Math.min(availMap[k], targetDraw));
        });
        const totDrawRate = keys.reduce((s, k) => s + drawMap[k], 0);
        remNeed = Math.max(0, neededFromBuckets - totDrawRate);
      }

      let sumStart = 0, sumGrow = 0, sumDraw = 0, sumEnd = 0, sumDiv = 0;
      let taxIncDraw = 0, taxExcDraw = 0;
      keys.forEach(k => {
        const sBal = startMap[k];
        const gAmt = growMap[k];
        const dAmt = drawMap[k];
        const eBal = Math.max(0, Math.round(availMap[k] - dAmt));
        bal[k] = eBal;

        if (age === cfg.retireAge + 1) stats[k].firstRetireYearDraw = dAmt;
        if (dAmt > 0) {
          if (stats[k].firstDrawAge === null) {
            stats[k].firstDrawAge = age;
            stats[k].firstActiveDraw = dAmt;
          }
          stats[k].lastDrawAge = age;
          stats[k].totalWithdrawn += dAmt;
          if (dAmt > stats[k].maxAnnualDraw) stats[k].maxAnnualDraw = dAmt;
        }
        const hadFunds = sBal > 0 || retireBal[k] > 0;
        if (eBal <= 0 && hadFunds && stats[k].depletedAge === null) {
          stats[k].depletedAge = age;
          stats[k].depletedYear = calYear;
        }

        let phase = '거치';
        if (eBal <= 0 && dAmt > 0) phase = '고갈';
        else if (eBal <= 0 && hadFunds) phase = '소진';
        else if (eBal <= 0) phase = '잔액없음';
        else if (dAmt > 0) phase = '인출';

        let kTaxInc = 0, kTaxExc = 0, kTaxTag = '-';
        if (dAmt > 0) {
          if (k === 'genIrp' || k === 'penSav') {
            kTaxInc = dAmt;
            kTaxTag = '사적연금';
          } else if (k === 'isa') {
            kTaxExc = dAmt;
            kTaxTag = '비과세·분리';
          } else if (k === 'penSavNonTax') {
            // 법정 인출순서 1순위: 세액공제 미적용 납입원금(비과세 0% · 1,500만 제외) 우선 소진 -> 소진 후 운용수익만 사적연금 과세(1,500만 한도)
            const nonTaxTake = Math.min(dAmt, remNonTaxPrincipal || 0);
            remNonTaxPrincipal = Math.max(0, (remNonTaxPrincipal || 0) - nonTaxTake);
            const gainTake = Math.max(0, dAmt - nonTaxTake);
            kTaxExc = Math.round(nonTaxTake);
            kTaxInc = Math.round(gainTake);
            stats[k].totalNonTaxWithdrawn += kTaxExc;
            stats[k].totalGainTaxableWithdrawn += kTaxInc;
            if (kTaxInc > 0 && stats[k].gainTaxStartAge === null) {
              stats[k].gainTaxStartAge = age;
            }
            if (kTaxExc > 0 && kTaxInc > 0) kTaxTag = '비과세+운용';
            else if (kTaxInc > 0) kTaxTag = '운용과세';
            else kTaxTag = '비과세원금';
          } else if (k === 'dcSeed' || k === 'sevIrp') {
            // 법정 인출순서(소득세법 시행령 제40조의3): 이연퇴직소득 원금 우선 소진 -> 소진 후 운용수익만 사적연금 과세(1,500만 한도)
            const sevTake = Math.min(dAmt, remSeverance[k] || 0);
            remSeverance[k] = Math.max(0, (remSeverance[k] || 0) - sevTake);
            const gainTake = Math.max(0, dAmt - sevTake);
            kTaxExc = Math.round(sevTake);
            kTaxInc = Math.round(gainTake);
            stats[k].totalSevWithdrawn += kTaxExc;
            stats[k].totalGainTaxableWithdrawn += kTaxInc;
            if (kTaxInc > 0 && stats[k].gainTaxStartAge === null) {
              stats[k].gainTaxStartAge = age;
            }
            if (kTaxExc > 0 && kTaxInc > 0) kTaxTag = '퇴직+운용';
            else if (kTaxInc > 0) kTaxTag = '운용과세';
            else kTaxTag = '퇴직분리';
          }
        }

        series[k].push({
          age, calYear, startBal: sBal, add: 0, growth: gAmt, draw: dAmt,
          taxIncDraw: kTaxInc, taxExcDraw: kTaxExc, taxTag: kTaxTag,
          dividend: divMap[k], endBal: eBal, phase
        });

        sumStart += sBal; sumGrow += gAmt; sumDraw += dAmt; sumEnd += eBal; sumDiv += divMap[k];
        taxIncDraw += kTaxInc;
        taxExcDraw += kTaxExc;
      });

      if (taxIncDraw > maxPrivateTaxableAnnual) {
        maxPrivateTaxableAnnual = taxIncDraw;
        maxPrivateTaxableAge = age;
      }
      if (remNeed > 0) {
        totalShortfallYears += 1;
        if (firstShortfallAge === null) firstShortfallAge = age;
      }
      if (sumEnd <= 0 && sumStart > 0 && allDepletedAge === null) {
        allDepletedAge = age;
        allDepletedYear = calYear;
      }

      allSeries.push({
        age, calYear, startBal: sumStart, add: 0, growth: sumGrow, draw: sumDraw, dividend: sumDiv, endBal: sumEnd,
        shortfall: Math.round(remNeed), taxIncDraw, taxExcDraw,
        phase: sumEnd <= 0 ? (sumDraw > 0 ? '전체고갈' : '소진') : (sumDraw > 0 ? '인출' : '거치')
      });
    }
  }

  keys.forEach(k => {
    stats[k].endBal = bal[k];
  });

  const allStats = {
    curBal: keys.reduce((s, k) => s + stats[k].curBal, 0),
    retireBal: keys.reduce((s, k) => s + stats[k].retireBal, 0),
    endBal: keys.reduce((s, k) => s + stats[k].endBal, 0),
    depletedAge: allDepletedAge,
    depletedYear: allDepletedYear,
    firstDrawAge: cfg.retireAge + 1,
    totalAdded: keys.reduce((s, k) => s + stats[k].totalAdded, 0),
    totalWithdrawn: keys.reduce((s, k) => s + stats[k].totalWithdrawn, 0),
    maxPrivateTaxableAnnual,
    maxPrivateTaxableAge,
    totalPostRetireGainTaxable: (stats.penSavNonTax.totalGainTaxableWithdrawn || 0) + (stats.dcSeed.totalGainTaxableWithdrawn || 0) + (stats.sevIrp.totalGainTaxableWithdrawn || 0),
    totalShortfallYears,
    firstShortfallAge
  };

  return {
    drawMode,
    priorityOrder,
    series,
    stats,
    allSeries,
    allStats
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
  const keepPrio = (k) => (cfg.buckets && cfg.buckets[k] && cfg.buckets[k].priority) || FIRE_DEFAULT_PRIORITIES[k];

  if (presetKey === 'min_tax') {
    cfg.retireMonthlySpend = 3800000;
    cfg.buckets = {
      penSavNonTax: { rate: 5.5, annualAdd: keepAdd('penSavNonTax', 0), divRate: keepDiv('penSavNonTax'), drawRate: 10.0, startAge: cfg.retireAge, priority: 1 },
      isa:          { rate: 6.0, annualAdd: keepAdd('isa', 0),          divRate: keepDiv('isa'),          drawRate: 10.0, startAge: cfg.retireAge, priority: 2 },
      sevIrp:       { rate: 4.5, annualAdd: keepAdd('sevIrp', 0),       divRate: keepDiv('sevIrp'),       drawRate: 10.0, startAge: cfg.retireAge, priority: 3 },
      dcSeed:       { rate: 5.0, annualAdd: 0,                          divRate: keepDiv('dcSeed'),       drawRate: 8.0,  startAge: cfg.retireAge, priority: 4 },
      penSav:       { rate: 5.5, annualAdd: keepAdd('penSav', 6000000), divRate: keepDiv('penSav'),       drawRate: 3.5,  startAge: cfg.retireAge, priority: 5 },
      genIrp:       { rate: 5.0, annualAdd: keepAdd('genIrp', 3000000), divRate: keepDiv('genIrp'),       drawRate: 3.5,  startAge: cfg.retireAge, priority: 6 }
    };
  } else if (presetKey === 'div_50m') {
    cfg.retireMonthlySpend = 4170000;
    if (!cfg.useAutoDiv) cfg.extraMonthlyDiv = Math.max(cfg.extraMonthlyDiv, 1500000);
    cfg.buckets = {
      penSavNonTax: { rate: 6.0, annualAdd: keepAdd('penSavNonTax', 0), divRate: keepDiv('penSavNonTax'), drawRate: 8.0, startAge: cfg.retireAge, priority: keepPrio('penSavNonTax') },
      isa:          { rate: 6.5, annualAdd: keepAdd('isa', 5000000),    divRate: keepDiv('isa'),          drawRate: 6.0, startAge: cfg.retireAge, priority: keepPrio('isa') },
      sevIrp:       { rate: 5.0, annualAdd: keepAdd('sevIrp', 0),       divRate: keepDiv('sevIrp'),       drawRate: 7.0, startAge: cfg.retireAge, priority: keepPrio('sevIrp') },
      dcSeed:       { rate: 5.5, annualAdd: 0,                          divRate: keepDiv('dcSeed'),       drawRate: 7.0, startAge: cfg.retireAge, priority: keepPrio('dcSeed') },
      penSav:       { rate: 6.0, annualAdd: keepAdd('penSav', 6000000), divRate: keepDiv('penSav'),       drawRate: 5.0, startAge: cfg.retireAge, priority: keepPrio('penSav') },
      genIrp:       { rate: 5.5, annualAdd: keepAdd('genIrp', 3000000), divRate: keepDiv('genIrp'),       drawRate: 5.0, startAge: cfg.retireAge, priority: keepPrio('genIrp') }
    };
  } else if (presetKey === 'bridge_focus') {
    cfg.retireMonthlySpend = 4000000;
    cfg.buckets = {
      penSavNonTax: { rate: 5.5, annualAdd: keepAdd('penSavNonTax', 0), divRate: keepDiv('penSavNonTax'), drawRate: 12.0, startAge: cfg.retireAge,   priority: 1 },
      isa:          { rate: 6.0, annualAdd: keepAdd('isa', 5000000),    divRate: keepDiv('isa'),          drawRate: 12.0, startAge: cfg.retireAge,   priority: 2 },
      sevIrp:       { rate: 4.5, annualAdd: keepAdd('sevIrp', 0),       divRate: keepDiv('sevIrp'),       drawRate: 12.0, startAge: cfg.retireAge,   priority: 3 },
      dcSeed:       { rate: 5.0, annualAdd: 0,                          divRate: keepDiv('dcSeed'),       drawRate: 10.0, startAge: cfg.retireAge,   priority: 4 },
      penSav:       { rate: 5.5, annualAdd: keepAdd('penSav', 6000000), divRate: keepDiv('penSav'),       drawRate: 4.5,  startAge: cfg.npsStartAge, priority: 5 },
      genIrp:       { rate: 5.0, annualAdd: keepAdd('genIrp', 3000000), divRate: keepDiv('genIrp'),       drawRate: 4.0,  startAge: cfg.npsStartAge, priority: 6 }
    };
  } else if (presetKey === 'my_actual') {
    const snap = getActualUserFinanceSnapshot(cfg.actualExpScope);
    if (snap.avgSave > 0) cfg.monthlySave = snap.avgSave;
    if (snap.avgExp >= 500000) cfg.retireMonthlySpend = snap.avgExp;
    cfg.useAutoDiv = true;
    cfg.buckets = {
      penSavNonTax: { rate: snap.bucketRates.penSavNonTax.sim, annualAdd: keepAdd('penSavNonTax', 0), divRate: null, drawRate: 10.0, startAge: cfg.retireAge, priority: keepPrio('penSavNonTax') },
      isa:          { rate: snap.bucketRates.isa.sim,          annualAdd: keepAdd('isa', 0),          divRate: null, drawRate: 8.0,  startAge: cfg.retireAge, priority: keepPrio('isa') },
      sevIrp:       { rate: snap.bucketRates.sevIrp.sim,       annualAdd: keepAdd('sevIrp', 0),       divRate: null, drawRate: 8.0,  startAge: cfg.retireAge, priority: keepPrio('sevIrp') },
      dcSeed:       { rate: snap.bucketRates.dcSeed.sim,       annualAdd: 0,                          divRate: null, drawRate: 7.0,  startAge: cfg.retireAge, priority: keepPrio('dcSeed') },
      penSav:       { rate: snap.bucketRates.penSav.sim,       annualAdd: keepAdd('penSav', 6000000), divRate: null, drawRate: 4.0,  startAge: cfg.retireAge, priority: keepPrio('penSav') },
      genIrp:       { rate: snap.bucketRates.genIrp.sim,       annualAdd: keepAdd('genIrp', 3000000), divRate: null, drawRate: 4.0,  startAge: cfg.retireAge, priority: keepPrio('genIrp') }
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
  const effExternalMonthly = effRent + effExtraOther;
  const effNpsMonthly = cfg.useAutoNps ? dcNps.estNpsMonthly : cfg.npsMonthlyManual;

  const { projAtRetire, totalAnnualBucketAdd, divAtRetire } = bucketProj;
  const drawAtRetire = {};
  FIRE_BUCKET_KEYS.forEach(k => {
    const bCfg = cfg.buckets[k] || { rate: 5, drawRate: 4, startAge: cfg.retireAge };
    const dr = (Number(bCfg.drawRate) || 0) / 100;
    drawAtRetire[k] = Math.round((projAtRetire[k] || 0) * dr);
  });

  const privateTaxableAnnual = (cfg.buckets.genIrp.startAge <= cfg.retireAge ? drawAtRetire.genIrp : 0)
    + (cfg.buckets.penSav.startAge <= cfg.retireAge ? drawAtRetire.penSav : 0);
  const taxFreeOrReducedAnnual = (cfg.buckets.penSavNonTax.startAge <= cfg.retireAge ? drawAtRetire.penSavNonTax : 0)
    + (cfg.buckets.dcSeed.startAge <= cfg.retireAge ? drawAtRetire.dcSeed : 0)
    + (cfg.buckets.sevIrp.startAge <= cfg.retireAge ? drawAtRetire.sevIrp : 0)
    + (cfg.buckets.isa.startAge <= cfg.retireAge ? drawAtRetire.isa : 0);

  const bridgeActiveDivAnnual = FIRE_BUCKET_KEYS.reduce((s, k) => {
    return s + ((cfg.buckets[k] && cfg.buckets[k].startAge <= cfg.retireAge) ? (divAtRetire[k] || 0) : 0);
  }, 0);
  const manualDivExtra = cfg.useAutoDiv ? 0 : effDivMonthly;
  const bridgeMonthlyIn = Math.round((privateTaxableAnnual + taxFreeOrReducedAnnual) / 12) + effRent + effExtraOther + manualDivExtra;
  const post65PrivateAnnual = drawAtRetire.genIrp + drawAtRetire.penSav;
  const post65MonthlyIn = Math.round((post65PrivateAnnual + drawAtRetire.penSavNonTax + drawAtRetire.dcSeed + drawAtRetire.sevIrp + drawAtRetire.isa) / 12) + effRent + effExtraOther + manualDivExtra + effNpsMonthly;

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

/* ================= 계좌별 미래 잔고·고갈 추이 모달 (v37.16) ================= */
let _lastFireModalCtx = null;
let _fireChartSelectedKeys = []; // [] = 전체 6계좌 선택
let _fireChartViewStyle = 'compare'; // 'compare' (개별 비교) | 'sum' (선택 합산)

function closeFireBucketTrendModal() {
  const overlay = document.getElementById('fireBucketTrendModal');
  if (!overlay) return;
  overlay.classList.remove('open');
}

function ensureFireBucketModalDOM() {
  let overlay = document.getElementById('fireBucketTrendModal');
  if (overlay) return overlay;
  overlay = document.createElement('div');
  overlay.id = 'fireBucketTrendModal';
  overlay.className = 'modal-backdrop';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.style.zIndex = '380';
  overlay.innerHTML = `
    <div class="modal-window detail-modal" style="max-width:780px; width:96%;">
      <div class="modal-header">
        <div class="modal-title-wrap">
          <span id="fireBktModalTag" class="modal-tag">계좌 잔고 추이</span>
          <span id="fireBktModalTitle" class="modal-title">미래 기간별 잔고 시뮬레이션</span>
        </div>
        <button type="button" class="modal-close" id="closeFireBktModal" aria-label="닫기">&times;</button>
      </div>
      <div class="modal-body" id="fireBktModalBody" style="max-height:78vh; overflow-y:auto;"></div>
    </div>
  `;
  document.body.appendChild(overlay);
  overlay.querySelector('#closeFireBktModal').addEventListener('click', (e) => {
    e.stopPropagation();
    closeFireBucketTrendModal();
  });
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) closeFireBucketTrendModal();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && overlay.classList.contains('open')) closeFireBucketTrendModal();
  });
  return overlay;
}

function openFireBucketTrendModal(selectedKey = 'all') {
  if (!_lastFireModalCtx) return;
  const overlay = ensureFireBucketModalDOM();
  renderFireBucketTrendModalContent(selectedKey);
  overlay.classList.add('open');
}

function renderFireBucketTrendModalContent(selectedKey = 'all') {
  if (!_lastFireModalCtx) return;
  const _ov = document.getElementById('fireBucketTrendModal');
  if (_ov) _ov.dataset.activeKey = selectedKey;
  const { cfg, traj, bucketProj } = _lastFireModalCtx;
  const isAll = selectedKey === 'all';
  const meta = isAll
    ? { key: 'all', name: '연금 · ISA 전체 합계 (6개 계좌)', shortName: '전체 합계', taxLabel: '통합 잔고 추이', taxSub: `${cfg.drawMode === 'priority' ? '출금 우선순위 순차인출' : '계좌별 출금률 정액인출'}`, col: '#2563eb' }
    : (FIRE_BUCKET_META.find(m => m.key === selectedKey) || FIRE_BUCKET_META[0]);

  const series = isAll ? traj.allSeries : (traj.series[meta.key] || []);
  const st = isAll ? traj.allStats : (traj.stats[meta.key] || {});
  const bCfg = !isAll ? cfg.buckets[meta.key] : null;

  const tagEl = document.getElementById('fireBktModalTag');
  const titleEl = document.getElementById('fireBktModalTitle');
  const bodyEl = document.getElementById('fireBktModalBody');
  if (!bodyEl) return;

  if (tagEl) {
    tagEl.textContent = meta.taxLabel;
    tagEl.style.background = isAll
      ? 'var(--col-asset)'
      : (meta.taxGroup === 'excluded' ? 'var(--col-teal)' : 'var(--col-purple)');
  }
  if (titleEl) titleEl.textContent = `${meta.name} · 잔고 추이`;

  // Tab switcher (전체 합계 + 6개 계좌)
  const tabsHtml = [
    { key: 'all', label: '전체 합계', dep: traj.allStats.depletedAge },
    ...FIRE_BUCKET_META.map(m => ({
      key: m.key,
      label: `${cfg.buckets[m.key].priority}순위 ${m.shortName}`,
      dep: traj.stats[m.key] && traj.stats[m.key].depletedAge
    }))
  ].map(t => {
    const active = t.key === selectedKey;
    const depBadge = t.dep ? `${t.dep}세` : '유지';
    return `<button type="button" class="btn-mini ${active ? 'accent' : ''}" data-fb-modal-tab="${t.key}" style="font-size:11px; padding:4px 8px;">${t.label} <span style="opacity:0.8;">(${depBadge})</span></button>`;
  }).join('');

  // SVG trajectory chart (Balance area/line + Annual withdrawal bars + Retire/NPS/Depletion markers)
  const w = 660, h = 225, lx = 54, rx = 635, ty = 20, by = 188;
  const maxBal = Math.max(...series.map(p => p.endBal), 1);
  const maxDraw = Math.max(...series.map(p => p.draw), 1);
  const hi = maxBal * 1.1;
  const spanAge = Math.max(1, cfg.lifeExpectancy - cfg.curAge);
  const mapX = (age) => lx + ((age - cfg.curAge) / spanAge) * (rx - lx);
  const mapY = (v) => by - (Math.max(0, v) / Math.max(1, hi)) * (by - ty);

  const linePts = series.map(p => `${mapX(p.age).toFixed(1)},${mapY(p.endBal).toFixed(1)}`).join(' ');
  const areaPts = `${mapX(series[0].age).toFixed(1)},${by} ${linePts} ${mapX(series[series.length - 1].age).toFixed(1)},${by}`;

  const barW = Math.max(3, Math.min(11, ((rx - lx) / Math.max(1, spanAge)) * 0.55));
  const drawBarsSvg = series.filter(p => p.draw > 0).map(p => {
    const bh = Math.max(2, (p.draw / Math.max(1, hi)) * (by - ty));
    const bx = mapX(p.age) - barW / 2;
    return `<rect x="${bx.toFixed(1)}" y="${(by - bh).toFixed(1)}" width="${barW.toFixed(1)}" height="${bh.toFixed(1)}" rx="1.5" fill="rgba(225,29,72,0.34)" />`;
  }).join('');

  const retX = mapX(cfg.retireAge);
  const npsX = mapX(cfg.npsStartAge);
  const depPoint = st.depletedAge ? series.find(p => p.age === st.depletedAge) : null;
  const depMarkerSvg = depPoint ? `
    <line x1="${mapX(depPoint.age).toFixed(1)}" y1="${ty}" x2="${mapX(depPoint.age).toFixed(1)}" y2="${by}" stroke="var(--col-expense)" stroke-width="1.5" stroke-dasharray="3 2" />
    <circle cx="${mapX(depPoint.age).toFixed(1)}" cy="${by}" r="4.5" fill="var(--col-expense)" stroke="#fff" stroke-width="1.5" />
    <text x="${Math.min(rx - 30, Math.max(lx + 30, mapX(depPoint.age))).toFixed(1)}" y="${ty + 11}" text-anchor="middle" font-size="10.5" font-weight="800" fill="var(--col-expense)">▼ ${depPoint.age}세 고갈</text>
  ` : '';

  const retPoint = series.find(p => p.age === cfg.retireAge);
  const retPeakSvg = retPoint ? `
    <circle cx="${mapX(retPoint.age).toFixed(1)}" cy="${mapY(retPoint.endBal).toFixed(1)}" r="3.5" fill="${meta.col}" stroke="#fff" stroke-width="1.5" />
    <text x="${mapX(retPoint.age).toFixed(1)}" y="${Math.max(ty + 10, mapY(retPoint.endBal) - 7).toFixed(1)}" text-anchor="middle" font-size="9.5" font-weight="800" fill="${meta.col}">${fmtCompact(retPoint.endBal)}</text>
  ` : '';

  const xLabels = [];
  for (let a = cfg.curAge; a <= cfg.lifeExpectancy; a += 5) {
    xLabels.push(`<text x="${mapX(a).toFixed(1)}" y="${h - 8}" text-anchor="middle" font-size="10" font-weight="700" fill="var(--text-muted)">${a}세</text>`);
  }

  // Depletion comparison bar chart (shown when 'all' is selected)
  let compareBarsHtml = '';
  if (isAll) {
    const postSpan = Math.max(1, cfg.lifeExpectancy - cfg.retireAge);
    const rows = traj.priorityOrder.map(k => {
      const m = FIRE_BUCKET_META.find(x => x.key === k);
      const ks = traj.stats[k];
      const kb = cfg.buckets[k];
      const startA = ks.firstDrawAge || kb.startAge || cfg.retireAge;
      const endA = ks.depletedAge || cfg.lifeExpectancy;
      const leftPct = Math.max(0, Math.min(100, ((startA - cfg.retireAge) / postSpan) * 100));
      const widthPct = ks.curBal === 0 && ks.retireBal === 0
        ? 0
        : Math.max(4, Math.min(100 - leftPct, ((Math.max(startA, endA) - startA) / postSpan) * 100));
      const statusTxt = ks.depletedAge
        ? `<strong style="color:var(--col-expense);">${ks.depletedAge}세 고갈</strong>`
        : (ks.retireBal > 0 ? `<strong style="color:var(--col-income);">${cfg.lifeExpectancy}세 유지 (${fmtCompact(ks.endBal)})</strong>` : `<span style="color:var(--text-muted);">잔액 없음</span>`);
      return `
        <div data-fb-modal-tab="${k}" style="cursor:pointer; display:grid; grid-template-columns:135px 1fr 120px; align-items:center; gap:8px; padding:5px 6px; border-radius:8px; background:var(--surface-2);">
          <div style="font-size:11.5px; font-weight:800; color:var(--text); white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">
            <span style="color:${m.col};">${kb.priority}순위</span> ${m.shortName}
          </div>
          <div style="position:relative; height:14px; background:var(--border); border-radius:999px; overflow:hidden;">
            ${widthPct > 0 ? `<div style="position:absolute; left:${leftPct.toFixed(1)}%; width:${widthPct.toFixed(1)}%; top:0; bottom:0; background:${m.col}; border-radius:999px; opacity:0.85;" title="${startA}세~${endA}세"></div>` : ''}
          </div>
          <div style="font-size:11px; text-align:right; font-variant-numeric:tabular-nums;">${statusTxt}</div>
        </div>
      `;
    }).join('');
    compareBarsHtml = `
      <div style="margin-bottom:12px; padding:10px 12px; background:var(--surface); border:1px solid var(--border); border-radius:10px;">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
          <span style="font-size:12px; font-weight:800; color:var(--text);">■ 출금 우선순위별 인출 · 고갈 타임라인 (${cfg.retireAge}세 → ${cfg.lifeExpectancy}세)</span>
          <span style="font-size:10.5px; color:var(--text-muted);">막대 클릭 시 해당 계좌 상세</span>
        </div>
        <div style="display:flex; flex-direction:column; gap:5px;">${rows}</div>
      </div>
    `;
  }

  const depKpiVal = st.depletedAge
    ? `${st.depletedAge}세 (${st.depletedYear}년)`
    : (st.retireBal > 0 ? `${cfg.lifeExpectancy}세까지 유지` : '잔액 없음');
  const depKpiColor = st.depletedAge ? 'var(--col-expense)' : 'var(--col-income)';
  const drawRangeSub = isAll
    ? `누적 인출 ${fmtCompact(st.totalWithdrawn)}${st.totalShortfallYears > 0 ? ` · 부족 ${st.totalShortfallYears}년(${st.firstShortfallAge}세~)` : ' · 생활비 부족 없음'}`
    : (st.firstDrawAge
      ? `${bCfg.priority}순위 · ${st.firstDrawAge}~${st.lastDrawAge}세 인출 · 누적 ${fmtCompact(st.totalWithdrawn)}`
      : `${bCfg.priority}순위 · 인출 발생 없음 (미사용)`);

  const sevNoteHtml = (!isAll && meta.isNonTaxPrincipal) ? `
    <div style="margin-bottom:10px; padding:8px 11px; border-radius:9px; border:1px solid rgba(2,132,199,0.35); background:rgba(2,132,199,0.07); font-size:11.5px; color:var(--text); line-height:1.45;">
      ⚖ <strong>법정 인출순서 1순위 반영 (${meta.shortName}):</strong>
      은퇴 시점 비과세 납입원금 <strong style="color:#0284c7;">${fmtCompact(st.nonTaxPrincipalAtRetire)}</strong> (현재 ${fmtCompact(st.nonTaxPrincipalInit)} + 추가납입 ${fmtCompact(st.totalAdded)})은 <strong>비과세(0% · 1,500만 제외)</strong>로 먼저 인출되고,
      원금 소진 후 남는 <strong>운용수익(${fmtCompact(st.totalGainTaxableWithdrawn)}${st.gainTaxStartAge ? ` · ${st.gainTaxStartAge}세~` : ' · 미발생'})</strong>만 사적연금 연 1,500만 한도에 합산됩니다.
      <span style="color:var(--text-muted);">(홈택스 소득·세액공제 확인서 제출 전제)</span>
    </div>
  ` : ((!isAll && meta.isSeverance) ? `
    <div style="margin-bottom:10px; padding:8px 11px; border-radius:9px; border:1px solid rgba(13,148,136,0.35); background:rgba(13,148,136,0.07); font-size:11.5px; color:var(--text); line-height:1.45;">
      ⚖ <strong>법정 인출순서 반영 (${meta.shortName}):</strong>
      ${meta.key === 'dcSeed' ? `${cfg.retireAge}세 퇴직 시점 잔액 전액` : '현재 퇴직금 원금'} <strong style="color:var(--col-teal);">${fmtCompact(st.severancePrincipal)}</strong>은 <strong>이연퇴직소득(분리과세 · 1,500만 제외)</strong>으로 먼저 인출되고,
      원금 소진 후 남는 <strong>퇴직 후 운용수익(${fmtCompact(st.totalGainTaxableWithdrawn)}${st.gainTaxStartAge ? ` · ${st.gainTaxStartAge}세~` : ' · 미발생'})</strong>만 사적연금 연 1,500만 한도에 합산됩니다.
    </div>
  ` : (isAll && st.totalPostRetireGainTaxable > 0 ? `
    <div style="margin-bottom:10px; padding:8px 11px; border-radius:9px; border:1px solid rgba(124,58,237,0.3); background:rgba(124,58,237,0.06); font-size:11.5px; color:var(--text); line-height:1.45;">
      ⚖ <strong>비과세·퇴직금 계좌 운용수익 전환 반영:</strong> 연금저축2·DC·퇴직금 IRP의 원금 소진 후 인출되는 <strong>운용수익 누적 ${fmtCompact(st.totalPostRetireGainTaxable)}</strong>이 사적연금 1,500만 과세 한도에 자동 합산되어 있습니다.
    </div>
  ` : ''));

  const tableRowsHtml = series.map(p => {
    const isRetRow = p.age === cfg.retireAge;
    const isDepRow = p.phase === '고갈' || p.phase === '전체고갈';
    const rowBg = isDepRow
      ? 'background:rgba(225,29,72,0.09);'
      : (isRetRow ? 'background:rgba(37,99,235,0.07);' : '');
    const phaseColor = isDepRow ? 'var(--col-expense)' : (p.phase === '인출' ? '#d97706' : (isRetRow ? 'var(--col-asset)' : 'var(--text-muted)'));
    let taxCellHtml = '<span style="color:var(--text-muted);">-</span>';
    if (isAll && p.draw > 0) {
      const over15 = (p.taxIncDraw || 0) > 15000000;
      taxCellHtml = `<span style="font-size:10.5px; font-weight:800; color:${over15 ? 'var(--col-expense)' : (p.taxIncDraw > 0 ? 'var(--col-purple)' : 'var(--col-teal)')};">${p.taxIncDraw > 0 ? `과세 ${fmtCompact(p.taxIncDraw)}` : '전액 분리'}</span>`;
    } else if (!isAll && p.draw > 0) {
      const tCol = p.taxTag === '운용과세' || p.taxTag === '사적연금'
        ? 'var(--col-purple)'
        : ((p.taxTag === '퇴직+운용' || p.taxTag === '비과세+운용') ? '#d97706' : 'var(--col-teal)');
      taxCellHtml = `<span style="font-size:10.5px; font-weight:800; color:${tCol};">${p.taxTag}</span>`;
    }
    return `
      <tr style="${rowBg}">
        <td style="font-weight:700; white-space:nowrap;">${p.age}세 <span style="font-size:10px; color:var(--text-muted);">(${p.calYear})</span></td>
        <td style="text-align:center;"><span style="font-size:10.5px; font-weight:800; color:${phaseColor};">${p.phase}</span></td>
        <td style="text-align:right; font-variant-numeric:tabular-nums;">${fmtCompact(p.startBal)}</td>
        <td style="text-align:right; font-variant-numeric:tabular-nums; color:var(--col-income);">${(p.add + p.growth) > 0 ? `+${fmtCompact(p.add + p.growth)}` : '-'}</td>
        <td style="text-align:right; font-variant-numeric:tabular-nums; color:var(--col-expense); font-weight:${p.draw > 0 ? '800' : '400'};">${p.draw > 0 ? `-${fmtCompact(p.draw)}` : '-'}</td>
        <td style="text-align:center; white-space:nowrap;">${taxCellHtml}</td>
        <td style="text-align:right; font-variant-numeric:tabular-nums; font-weight:800; color:${p.endBal <= 0 ? 'var(--text-muted)' : meta.col};">${fmtCompact(p.endBal)}</td>
        <td style="text-align:right; font-variant-numeric:tabular-nums; font-size:11px; color:var(--col-purple);">${p.dividend > 0 ? fmtCompact(p.dividend) : '-'}</td>
      </tr>
    `;
  }).join('');

  bodyEl.innerHTML = `
    <div style="display:flex; gap:5px; flex-wrap:wrap; margin-bottom:10px;">${tabsHtml}</div>
    ${sevNoteHtml}

    <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(155px, 1fr)); gap:8px; margin-bottom:12px;">
      <div class="kpi-card" style="--kpi-accent: ${meta.col}; padding:9px 11px;">
        <div class="kpi-label">현재 잔액</div>
        <div class="kpi-val" style="font-size:16px; color:${meta.col};">${fmtCompact(st.curBal)}</div>
        <div class="kpi-sub">${meta.taxSub}</div>
      </div>
      <div class="kpi-card" style="--kpi-accent: var(--col-asset); padding:9px 11px;">
        <div class="kpi-label">${cfg.retireAge}세 은퇴 예상 잔액</div>
        <div class="kpi-val" style="font-size:16px; color:var(--col-asset);">${fmtCompact(st.retireBal)}</div>
        <div class="kpi-sub">${isAll ? `누적 납입 ${fmtCompact(st.totalAdded)}` : `수익률 ${bCfg.rate}% · 배당률 ${(bucketProj.effDivRateByBucket[meta.key] || 0).toFixed(1)}%`}</div>
      </div>
      <div class="kpi-card" style="--kpi-accent: ${depKpiColor}; padding:9px 11px;">
        <div class="kpi-label">고갈 예상 시점</div>
        <div class="kpi-val" style="font-size:16px; color:${depKpiColor};">${depKpiVal}</div>
        <div class="kpi-sub">${st.depletedAge ? `은퇴 후 ${st.depletedAge - cfg.retireAge}년 차에 소진` : `${cfg.lifeExpectancy}세 잔여 ${fmtCompact(st.endBal)}`}</div>
      </div>
      <div class="kpi-card" style="--kpi-accent: var(--col-purple); padding:9px 11px;">
        <div class="kpi-label">인출 요약 (${cfg.drawMode === 'priority' ? '우선순위' : '정액출금'})</div>
        <div class="kpi-val" style="font-size:16px; color:var(--col-purple);">${fmtCompact(st.totalWithdrawn)}</div>
        <div class="kpi-sub">${drawRangeSub}</div>
      </div>
    </div>

    <div style="background:var(--surface); border:1px solid var(--border); border-radius:10px; padding:10px 12px; margin-bottom:12px;">
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:4px;">
        <span style="font-size:12px; font-weight:800; color:var(--text);">■ 미래 기간별 잔고 · 연간 인출 추이 (${cfg.curAge}세 → ${cfg.lifeExpectancy}세)</span>
        <span style="font-size:10.5px; font-weight:700; display:flex; gap:9px; flex-wrap:wrap;">
          <span style="color:${meta.col};">● 연말 잔고</span>
          <span style="color:rgba(225,29,72,0.75);">▮ 연간 인출액</span>
          <span style="color:var(--col-debt);">┆ ${cfg.retireAge}세 은퇴</span>
          <span style="color:var(--col-asset);">┆ ${cfg.npsStartAge}세 국민연금</span>
        </span>
      </div>
      <svg viewBox="0 0 ${w} ${h}" style="width:100%; height:215px; display:block;">
        <line x1="${retX.toFixed(1)}" y1="${ty}" x2="${retX.toFixed(1)}" y2="${by}" stroke="var(--col-debt)" stroke-width="1.3" stroke-dasharray="4 3" />
        <line x1="${npsX.toFixed(1)}" y1="${ty}" x2="${npsX.toFixed(1)}" y2="${by}" stroke="var(--col-asset)" stroke-width="1.2" stroke-dasharray="3 3" />
        <polygon points="${areaPts}" fill="${meta.col}" fill-opacity="0.12" />
        ${drawBarsSvg}
        <polyline fill="none" stroke="${meta.col}" stroke-width="2.5" points="${linePts}" />
        ${retPeakSvg}
        ${depMarkerSvg}
        <text x="${lx - 4}" y="${ty + 6}" text-anchor="end" font-size="9.5" fill="var(--text-muted)">${fmtCompact(hi)}</text>
        <text x="${lx - 4}" y="${by}" text-anchor="end" font-size="9.5" fill="var(--text-muted)">0원</text>
        ${xLabels.join('')}
      </svg>
    </div>

    ${compareBarsHtml}

    <div style="background:var(--surface); border:1px solid var(--border); border-radius:10px; padding:10px 12px;">
      <div style="font-size:12px; font-weight:800; color:var(--text); margin-bottom:6px;">■ 연도별 잔고 · 인출 상세표</div>
      <div style="max-height:240px; overflow-y:auto;">
        <table class="detail-table" style="width:100%; font-size:11.5px;">
          <thead>
            <tr>
              <th>나이(연도)</th>
              <th style="text-align:center;">단계</th>
              <th style="text-align:right;">기초 잔액</th>
              <th style="text-align:right;">납입·수익</th>
              <th style="text-align:right;">연간 인출</th>
              <th style="text-align:center;">${isAll ? '1,500만 과세분' : '과세구분'}</th>
              <th style="text-align:right;">기말 잔액</th>
              <th style="text-align:right;">연 배당(참고)</th>
            </tr>
          </thead>
          <tbody>${tableRowsHtml}</tbody>
        </table>
      </div>
    </div>
  `;

  bodyEl.querySelectorAll('[data-fb-modal-tab]').forEach(el => {
    el.addEventListener('click', () => renderFireBucketTrendModalContent(el.dataset.fbModalTab));
  });
}

/* ================= AI 은퇴 · 자산 종합 분석 & Gemini 심층 코칭 엔진 (v37.23) ================= */
const FIRE_AI_REPORT_STORAGE_KEY = 'smartview_fire_ai_report_v1';
let _fireAiLoading = false;
let _fireAiError = '';

function loadCachedFireAiReport() {
  try {
    const raw = localStorage.getItem(FIRE_AI_REPORT_STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

function saveCachedFireAiReport(obj) {
  try {
    localStorage.setItem(FIRE_AI_REPORT_STORAGE_KEY, JSON.stringify(obj));
  } catch (e) {}
}

function escapeFireAiHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderSimpleFireMarkdown(mdText) {
  const lines = String(mdText || '').split(/\r?\n/);
  const out = [];
  let inList = false;
  const closeList = () => { if (inList) { out.push('</ul>'); inList = false; } };
  const inlineFmt = (s) => escapeFireAiHtml(s)
    .replace(/\*\*([^*]+)\*\*/g, '<strong style="color:var(--text);">$1</strong>')
    .replace(/`([^`]+)`/g, '<code style="padding:1px 4px; border-radius:4px; background:var(--surface-2); font-size:11px;">$1</code>');

  lines.forEach(raw => {
    const line = raw.trim();
    if (!line) {
      closeList();
      return;
    }
    if (/^#{1,4}\s+/.test(line)) {
      closeList();
      const txt = line.replace(/^#{1,4}\s+/, '');
      out.push(`<div style="font-size:12.5px; font-weight:800; color:var(--col-asset); margin:10px 0 4px; padding-bottom:2px; border-bottom:1px dashed var(--border);">${inlineFmt(txt)}</div>`);
      return;
    }
    if (/^[-*•]\s+/.test(line) || /^\d+\.\s+/.test(line)) {
      if (!inList) { out.push('<ul style="margin:3px 0 6px; padding-left:18px; display:flex; flex-direction:column; gap:3px;">'); inList = true; }
      const txt = line.replace(/^([-*•]|\d+\.)\s+/, '');
      out.push(`<li style="font-size:12px; line-height:1.5; color:var(--text);">${inlineFmt(txt)}</li>`);
      return;
    }
    closeList();
    out.push(`<p style="margin:4px 0; font-size:12px; line-height:1.55; color:var(--text);">${inlineFmt(line)}</p>`);
  });
  closeList();
  return out.join('');
}

function buildFireAiContextAndInsights(ctx) {
  const {
    cfg, snap, totalAsset, totalDebt, curNetWorth,
    autoBuckets, dcNps, bucketProj, traj,
    autoRent, effRent, effDivMonthly, effExtraOther, effNpsMonthly,
    reqOverallRate, reqPostRate, effPrivateTaxAnnual, isPrivateOver15M,
    nhiBridge, nhiPost65
  } = ctx;

  const yearsToRetire = Math.max(1, cfg.retireAge - cfg.curAge);
  const convRate = Number(state.rentConversionRate) > 0 ? Number(state.rentConversionRate) : 4.5;

  // 1) 부동산 · 임대 현황 집계
  const reGrp = (state.assetDetails || []).find(g => g.type === 'realestate' || g.catId === 'ast_re');
  const reItems = (reGrp && Array.isArray(reGrp.items)) ? reGrp.items : [];
  const reMarketTotal = reItems.reduce((s, it) => s + Math.max(0, Number(it && it.currentValue) || 0), 0);
  const reDepositTotal = reItems.reduce((s, it) => s + Math.max(0, Number(it && it.deposit) || 0), 0);
  const activeLeases = (state.leaseContracts || []).filter(l => l && l.status === 'active');

  // 2) 부채 현황 집계 (임대보증금 vs 일반대출/카드할부)
  const debtTx = state.debtTransactions || [];
  let nonDepositDebt = 0, depositDebt = 0;
  const debtGrpList = (state.assetDetails || []).filter(g => g.section === 'debt');
  if (debtGrpList.length) {
    debtGrpList.forEach(g => {
      (g.items || []).forEach(it => {
        const amt = Math.max(0, Number(it.balance ?? it.amount ?? 0));
        if (/보증금|전세/.test(`${g.name || ''} ${it.name || ''}`)) depositDebt += amt;
        else nonDepositDebt += amt;
      });
    });
  }
  if (nonDepositDebt === 0 && depositDebt === 0 && totalDebt > 0) {
    depositDebt = Math.min(totalDebt, reDepositTotal);
    nonDepositDebt = Math.max(0, totalDebt - depositDebt);
  }
  const debtRatioPct = totalAsset > 0 ? (totalDebt / totalAsset) * 100 : 0;

  // 3) 카드 1: 부동산 · 월세 운용 역산
  const rentGap = Math.max(0, effRent - autoRent);
  const rentCardLines = [];
  let rentCardBadge = '안정';
  let rentCardColor = 'var(--col-teal)';

  if (effRent > 0 && rentGap > 0) {
    const annGap = rentGap * 12;
    const cap4 = Math.round(annGap / 0.04);
    const cap5 = Math.round(annGap / 0.05);
    const cap6 = Math.round(annGap / 0.06);
    const convDepCut = Math.round(annGap / (convRate / 100));
    rentCardBadge = `월 ${fmtCompact(rentGap)} 확보 필요`;
    rentCardColor = '#d97706';
    rentCardLines.push(`목표 월세 <strong>${fmtCompact(effRent)}</strong> 대비 현재 임대 월세는 <strong>${fmtCompact(autoRent)}</strong>으로, <strong>월 ${fmtCompact(rentGap)} (연 ${fmtCompact(annGap)})</strong> 추가 확보가 필요합니다.`);
    rentCardLines.push(`<strong>신규 매입 역산:</strong> 순수익률 연 4% 기준 <strong>${fmtCompact(cap4)}</strong> · 연 5% 기준 <strong>${fmtCompact(cap5)}</strong> · 연 6% 기준 <strong>${fmtCompact(cap6)}</strong> 규모 수익형 부동산(또는 리츠·채권)이 필요합니다.`);
    if (reMarketTotal > 0) {
      rentCardLines.push(`<strong>보유 부동산 활용:</strong> 현재 보유 부동산(${fmtCompact(reMarketTotal)}${reDepositTotal > 0 ? ` · 보증금 ${fmtCompact(reDepositTotal)}` : ''})을 전월세전환율 <strong>연 ${convRate}%</strong> 기준으로 반전세·월세 전환 시, 보증금을 약 <strong>${fmtCompact(convDepCut)}</strong> 낮추면 신규 매입 없이 목표 월세를 만들 수 있습니다.`);
    }
  } else if (effRent > 0 && autoRent >= effRent) {
    const grossYield = reMarketTotal > 0 ? ((autoRent * 12) / reMarketTotal) * 100 : 0;
    rentCardBadge = '목표 충족';
    rentCardColor = 'var(--col-income)';
    rentCardLines.push(`현재 활성 임대계약 월세(<strong>${fmtCompact(autoRent)}</strong>)가 은퇴 계획 목표(${fmtCompact(effRent)})를 충족 중입니다.${grossYield > 0 ? ` (보유 부동산 시세 대비 연 <strong>${grossYield.toFixed(2)}%</strong>)` : ''}`);
    rentCardLines.push(`은퇴 전 만기 갱신 시 공실·수선비(연 1~2개월치) 예비비를 확보하고, 임대소득은 필요경비 50% 공제 후 지역 건보료에 반영되므로 보증금/월세 비율을 함께 점검하세요.`);
  } else {
    rentCardBadge = '월세 미반영';
    rentCardColor = 'var(--text-muted)';
    if (reMarketTotal > 0) {
      const estMonthlyIfHalf = Math.round((reMarketTotal * 0.3 * (convRate / 100)) / 12);
      rentCardLines.push(`현재 은퇴 계획에 월세 수입이 0원으로 설정되어 있습니다. 보유 부동산(${fmtCompact(reMarketTotal)}) 중 일부(예: 30% 수준)를 연 ${convRate}%로 월세화하면 약 <strong>월 ${fmtCompact(estMonthlyIfHalf)}</strong>의 고정 현금흐름을 만들 수 있습니다.`);
    } else {
      rentCardLines.push(`월세 수입 없이 금융자산(연금·ISA)과 국민연금 중심으로 설계되어 있습니다. 은퇴 후 월세 수입을 추가하려면 상단 <strong>월세 자동</strong> 체크를 풀고 목표 월세를 입력해 역산해 보세요.`);
    }
  }

  // 4) 카드 2: 연금 · ISA 추가 납입 & 세액공제 전략
  const penSavAdd = Math.max(0, Number(cfg.buckets.penSav && cfg.buckets.penSav.annualAdd) || 0);
  const genIrpAdd = Math.max(0, Number(cfg.buckets.genIrp && cfg.buckets.genIrp.annualAdd) || 0);
  const penSavNonTaxAdd = Math.max(0, Number(cfg.buckets.penSavNonTax && cfg.buckets.penSavNonTax.annualAdd) || 0);
  const isaAdd = Math.max(0, Number(cfg.buckets.isa && cfg.buckets.isa.annualAdd) || 0);
  const taxCreditUsed = Math.min(6000000, penSavAdd) + Math.min(9000000 - Math.min(6000000, penSavAdd), genIrpAdd);
  const taxCreditRemain = Math.max(0, 9000000 - taxCreditUsed);
  const creditRate = cfg.baseSalary2026 <= 55000000 ? 0.165 : 0.132;
  const maxRefundExtra = Math.round(taxCreditRemain * creditRate);

  const penCardLines = [];
  let penCardBadge = '최적화 양호';
  let penCardColor = 'var(--col-income)';

  if (taxCreditRemain > 0) {
    penCardBadge = `세액공제 ${fmtCompact(taxCreditRemain)} 여력`;
    penCardColor = 'var(--col-asset)';
    penCardLines.push(`현재 연금저축1(${fmtCompact(penSavAdd)}) + 일반 IRP(${fmtCompact(genIrpAdd)}) 세액공제 한도(900만) 중 <strong>연 ${fmtCompact(taxCreditRemain)}</strong> 여력이 남아 있습니다. 한도를 채우면 매년 약 <strong>${fmtCompact(maxRefundExtra)}</strong>(${(creditRate * 100).toFixed(1)}%) 환급이 가능합니다.`);
  } else {
    penCardLines.push(`연금 세액공제 한도(<strong>연 900만</strong>: 연금저축 600만 + IRP 300만)를 100% 활용 중입니다. 추가 여유자금은 <strong>ISA(연 2,000만)</strong> 또는 <strong>연금저축2(비과세 원금)</strong>로 배분하는 게 절세에 유리합니다.`);
  }

  if (traj.allStats.totalShortfallYears > 0 || traj.allStats.depletedAge) {
    penCardBadge = `${traj.allStats.depletedAge || traj.allStats.firstShortfallAge}세 자금부족`;
    penCardColor = 'var(--col-expense)';
    const shortfallAnnual = Math.max(0, (cfg.retireMonthlySpend - effRent - effExtraOther - effNpsMonthly) * 12);
    const neededLump = Math.round(shortfallAnnual * Math.max(1, traj.allStats.totalShortfallYears) * 0.78);
    const r5 = 0.05;
    const fvFactor = (Math.pow(1 + r5, yearsToRetire) - 1) / r5;
    const extraAnnNeeded = fvFactor > 0 ? Math.round(neededLump / fvFactor) : 0;
    penCardLines.push(`<strong>고갈 대응 역산:</strong> 현재 설정으로는 <strong>${traj.allStats.depletedAge || traj.allStats.firstShortfallAge}세</strong>부터 ${traj.allStats.totalShortfallYears}년간 생활비 부족이 발생합니다. 연 5% 복리 기준 은퇴까지 <strong>연 약 ${fmtCompact(extraAnnNeeded)} (월 ${fmtCompact(Math.round(extraAnnNeeded / 12))})</strong>을 ISA·연금저축2에 추가 납입하거나 은퇴 월생활비를 소폭 조정하세요.`);
  } else if (reqOverallRate > 6.5) {
    penCardBadge = `목표수익률 ${reqOverallRate.toFixed(1)}% 높음`;
    penCardColor = '#d97706';
    penCardLines.push(`통합 필요 수익률이 <strong>연 ${reqOverallRate.toFixed(1)}%</strong>로 다소 공격적입니다. ISA(현재 연 ${fmtCompact(isaAdd)})·연금저축2(현재 연 ${fmtCompact(penSavNonTaxAdd)}) 납입을 늘리면 필요 수익률을 5%대 안정 구간으로 낮출 수 있습니다.`);
  } else {
    penCardLines.push(`현재 연금·ISA 적립 추세로 <strong>${cfg.lifeExpectancy}세까지 고갈 없이 유지</strong>됩니다. (은퇴 시점 예상 합계 <strong>${fmtCompact(bucketProj.totalProjBuckets)}</strong> · 예상 배당 <strong>월 ${fmtCompact(bucketProj.autoRetireMonthlyDiv)}</strong>)`);
  }

  if (isPrivateOver15M) {
    penCardLines.push(`<strong>⚠ 1,500만 한도 경고:</strong> ${traj.allStats.maxPrivateTaxableAge ? `${traj.allStats.maxPrivateTaxableAge}세에 ` : ''}사적연금 과세 인출이 <strong>연 ${fmtCompact(effPrivateTaxAnnual)}</strong>으로 1,500만 원을 넘습니다. 연금저축2·ISA·퇴직금 계좌 비중을 키우거나 사적연금 개시 나이를 늦춰 한도 이내로 분산하세요.`);
  }

  // 5) 카드 3: 현금흐름 · 저축 갭 & 부채 현황
  const saveGap = cfg.monthlySave - snap.avgSave;
  const cfCardLines = [];
  let cfCardBadge = '저축 달성 중';
  let cfCardColor = 'var(--col-income)';

  if (snap.validMonths > 0 && saveGap > 100000) {
    const trimPct = snap.avgExp > 0 ? (saveGap / snap.avgExp) * 100 : 0;
    cfCardBadge = `월 ${fmtCompact(saveGap)} 부족`;
    cfCardColor = 'var(--col-expense)';
    cfCardLines.push(`최근 ${snap.validMonths}개월 중앙값 월저축(<strong>${fmtCompact(snap.avgSave)}</strong>)이 시뮬레이션 목표(<strong>${fmtCompact(cfg.monthlySave)}</strong>)보다 <strong>월 ${fmtCompact(saveGap)}</strong> 부족합니다.`);
    cfCardLines.push(`현재 월지출(${fmtCompact(snap.avgExp)})의 약 <strong>${trimPct.toFixed(1)}%</strong>를 줄이거나 부수입을 확보해야 계획한 은퇴 시점 자본에 도달할 수 있습니다.`);
  } else if (snap.validMonths > 0) {
    const surplus = Math.max(0, snap.avgSave - cfg.monthlySave);
    cfCardBadge = surplus > 100000 ? `월 ${fmtCompact(surplus)} 여유` : '목표 일치';
    cfCardColor = 'var(--col-income)';
    cfCardLines.push(`최근 ${snap.validMonths}개월 실제 월저축(<strong>${fmtCompact(snap.avgSave)}</strong> · 저축률 ${snap.saveRatePct}%)이 계획(${fmtCompact(cfg.monthlySave)})을 충족 중입니다.${surplus > 100000 ? ` 남는 <strong>월 ${fmtCompact(surplus)}</strong>을 ISA/연금저축2에 자동이체하면 은퇴 시점을 앞당길 수 있습니다.` : ''}`);
  } else {
    cfCardLines.push(`최근 수지 데이터가 부족해 시뮬레이션 입력값(월저축 ${fmtCompact(cfg.monthlySave)}) 기준으로 평가했습니다.`);
  }

  if (nonDepositDebt > 0) {
    const payPerYear = Math.round(nonDepositDebt / yearsToRetire);
    cfCardLines.push(`<strong>부채 점검:</strong> 총부채 ${fmtCompact(totalDebt)} (자산 대비 ${debtRatioPct.toFixed(1)}%) 중 보증금 외 대출이 약 <strong>${fmtCompact(nonDepositDebt)}</strong>입니다. ${cfg.retireAge}세 은퇴 전 완납하려면 연 약 <strong>${fmtCompact(payPerYear)}</strong> 원금 상환 계획이 필요합니다.`);
  } else if (totalDebt > 0) {
    cfCardLines.push(`<strong>부채 점검:</strong> 총부채 ${fmtCompact(totalDebt)} (자산 대비 ${debtRatioPct.toFixed(1)}%)가 대부분 임대보증금 성격입니다. 만기 반환 유동성(전세금 반환 버퍼)만 별도 관리하면 됩니다.`);
  } else {
    cfCardLines.push(`<strong>부채 점검:</strong> 현재 무부채 상태(순자산 ${fmtCompact(curNetWorth)})로 은퇴 후 원리금 상환 부담이 없습니다.`);
  }

  // 6) 카드 4: 건보료 · 은퇴 실행 체크리스트
  const nhiRatioPct = cfg.retireMonthlySpend > 0 ? (nhiPost65.monthlyTotal / cfg.retireMonthlySpend) * 100 : 0;
  const taxCardLines = [
    `<strong>지역 건보료 부담:</strong> ${cfg.retireAge}~${cfg.npsStartAge - 1}세 연 <strong>${fmtCompact(nhiBridge.annualTotal)}</strong>(월 ${fmtCompact(nhiBridge.monthlyTotal)}) → ${cfg.npsStartAge}세+ 국민연금 개시 후 연 <strong>${fmtCompact(nhiPost65.annualTotal)}</strong>(월 ${fmtCompact(nhiPost65.monthlyTotal)}, 생활비의 ${nhiRatioPct.toFixed(1)}%).`,
    `<strong>절세 인출 순서:</strong> <strong>1순위 연금저축2 비과세 원금(0%)</strong>(홈택스 <em>소득·세액공제 확인서</em> 제출 필수) → <strong>2순위 ISA(비과세·9.9%)</strong> → <strong>3~4순위 퇴직금 IRP·푸른씨앗 DC 원금</strong> 순으로 크레바스를 넘기면 건보료·종소세를 최소화할 수 있습니다.`,
    `<strong>은퇴 직전 준비:</strong> 푸른씨앗(DC)은 퇴직 시 개인 IRP로 이전해 일시금 대신 연금 개시(퇴직소득세 30~40% 감면)하고, 일반계좌 금융소득은 연 1,000만 원 이하(건보료 기준)로 관리하세요.`
  ];

  // Gemini 프롬프트용 구조화 요약 객체
  const aiPayloadSummary = {
    ages: { current: cfg.curAge, retire: cfg.retireAge, lifeExpectancy: cfg.lifeExpectancy, npsStart: cfg.npsStartAge },
    actualFinance: {
      totalAsset, totalDebt, curNetWorth,
      debtRatioPct: Number(debtRatioPct.toFixed(1)),
      nonDepositDebt, depositDebt,
      medianMonthlyIncome: snap.avgCashInc,
      medianMonthlyExpense: snap.avgExp,
      medianMonthlySave: snap.avgSave,
      saveRatePct: snap.saveRatePct,
      pensionEvalReturnPct: snap.rawOverallRet
    },
    realEstateAndRent: {
      propertyCount: reItems.length,
      totalMarketValue: reMarketTotal,
      totalDeposit: reDepositTotal,
      activeLeaseCount: activeLeases.length,
      currentAutoMonthlyRent: autoRent,
      plannedMonthlyRent: effRent,
      rentGapMonthly: rentGap,
      rentConversionRatePct: convRate
    },
    retirementPlan: {
      baseSalary2026: cfg.baseSalary2026,
      salaryGrowthPct: cfg.salaryGrowthPct,
      plannedMonthlySave: cfg.monthlySave,
      retireMonthlySpend: cfg.retireMonthlySpend,
      plannedMonthlyDiv: effDivMonthly,
      useAutoDiv: cfg.useAutoDiv,
      plannedMonthlyOther: effExtraOther,
      estimatedNpsMonthly: effNpsMonthly,
      reqOverallRatePct: reqOverallRate,
      reqPostRetireRatePct: reqPostRate,
      drawMode: cfg.drawMode
    },
    buckets: traj.priorityOrder.map(k => {
      const m = FIRE_BUCKET_META.find(x => x.key === k);
      const b = cfg.buckets[k];
      const st = traj.stats[k];
      return {
        priority: b.priority,
        name: m.name,
        taxGroup: m.taxLabel,
        curBal: st.curBal,
        annualAdd: k === 'dcSeed' ? dcNps.dcFirstYearAdd : b.annualAdd,
        targetRatePct: b.rate,
        retireBal: st.retireBal,
        divYieldPct: bucketProj.effDivRateByBucket[k],
        depletedAge: st.depletedAge,
        gainTaxStartAge: st.gainTaxStartAge
      };
    }),
    riskAndTax: {
      allDepletedAge: traj.allStats.depletedAge,
      shortfallYears: traj.allStats.totalShortfallYears,
      maxPrivateTaxableAnnual: effPrivateTaxAnnual,
      maxPrivateTaxableAge: traj.allStats.maxPrivateTaxableAge,
      isPrivateOver15M,
      nhiBridgeAnnual: nhiBridge.annualTotal,
      nhiPost65Annual: nhiPost65.annualTotal
    }
  };

  return {
    cards: [
      { icon: '🏠', title: '부동산 · 월세 운용 역산', badge: rentCardBadge, color: rentCardColor, lines: rentCardLines },
      { icon: '🏦', title: '연금 · ISA 추가 납입 & 절세', badge: penCardBadge, color: penCardColor, lines: penCardLines },
      { icon: '💰', title: '현금흐름 · 저축 갭 & 부채', badge: cfCardBadge, color: cfCardColor, lines: cfCardLines },
      { icon: '🏥', title: '건보료 · 은퇴 실행 체크리스트', badge: `65세+ 연 ${fmtCompact(nhiPost65.annualTotal)}`, color: 'var(--col-purple)', lines: taxCardLines }
    ],
    aiPayloadSummary
  };
}

async function runFireGeminiDeepAnalysis(aiPayloadSummary) {
  const apiCfg = typeof loadGeminiApiConfig === 'function' ? loadGeminiApiConfig() : { apiKey: '', model: 'auto' };
  const apiKey = String(apiCfg && apiCfg.apiKey || '').trim();
  if (!apiKey) {
    _fireAiError = 'NO_KEY';
    renderGoalRetirementTab();
    return;
  }

  _fireAiLoading = true;
  _fireAiError = '';
  renderGoalRetirementTab();

  const prompt = [
    '당신은 대한민국 세법(연금소득 1,500만 분리과세, 이연퇴직소득, 비과세 원금 법정인출순서, ISA, 2026 지역가입자 건보료)과 부동산·자산배분에 정통한 개인 재무 코치입니다.',
    '아래 JSON 데이터를 바탕으로, 이 사용자가 지금 당장 실행해야 할 구체적인 행동 계획과 은퇴 준비 전략을 한국어로 간결하고 날카롭게 작성해 주세요.',
    '반드시 다음 4개 섹션(### 제목 + 핵심 불릿 2~3개씩, 구체적 금액·수익률·연도 포함)으로 답하고 불필요한 인사말이나 서론은 생략하세요:',
    '### 1. 현재 재무·은퇴 계획 핵심 진단 (강점과 가장 시급한 병목 1~2개)',
    '### 2. 부동산 · 월세 현금흐름 운용 전략 (목표 월세 달성을 위한 수익률/매입가 또는 보유 부동산 보증금·월세 전환 방안)',
    '### 3. 연금 · ISA 추가 납입 및 인출·절세 로드맵 (연간 추가납입 우선순위, 1,500만 한도·건보료 방어)',
    '### 4. 앞으로 1년 내 바로 실행할 Action Plan Top 3',
    '',
    '데이터(JSON, 금액 단위: 원):',
    JSON.stringify(aiPayloadSummary)
  ].join('\n');

  const payload = {
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: { temperature: 0.4, maxOutputTokens: 2048 }
  };

  try {
    let text = '';
    let usedModel = apiCfg.resolvedModel || apiCfg.model || 'gemini-2.5-flash';

    if (typeof callGeminiGenerateWithFallback === 'function') {
      const res = await callGeminiGenerateWithFallback(apiKey, apiCfg.model || 'auto', payload);
      if (res && res.model) usedModel = res.model;
      const body = (res && (res.data || res.json || res.response || res)) || {};
      const parts = body && body.candidates && body.candidates[0] && body.candidates[0].content && body.candidates[0].content.parts;
      if (Array.isArray(parts)) text = parts.map(p => p.text || '').join('\n').trim();
      else if (typeof res.text === 'string') text = res.text.trim();
    } else {
      const targetModel = usedModel === 'auto' ? 'gemini-2.5-flash' : usedModel;
      const resp = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(targetModel)}:generateContent?key=${encodeURIComponent(apiKey)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error((data && data.error && data.error.message) || `HTTP ${resp.status}`);
      const parts = data && data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts;
      if (Array.isArray(parts)) text = parts.map(p => p.text || '').join('\n').trim();
      usedModel = targetModel;
    }

    if (!text) throw new Error('AI 응답 텍스트가 비어 있습니다.');

    saveCachedFireAiReport({
      generatedAt: new Date().toISOString(),
      model: usedModel,
      text
    });
    _fireAiLoading = false;
    _fireAiError = '';
    renderGoalRetirementTab();
    if (typeof showToast === 'function') showToast(`Gemini 심층 분석이 완료되었습니다. (${usedModel})`);
  } catch (err) {
    _fireAiLoading = false;
    _fireAiError = String(err && err.message ? err.message : err || '분석 요청 실패');
    renderGoalRetirementTab();
    if (typeof showToast === 'function') showToast(`Gemini 분석 오류: ${_fireAiError}`, { type: 'error', duration: 4800 });
  }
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
  const snap = getActualUserFinanceSnapshot(cfg.actualExpScope);
  const dcNps = projectDcAndNpsToRetire(cfg, autoBuckets);
  const autoDivStats = getAutoPensionDividendStats(autoBuckets);
  const bucketProj = projectPensionBucketsAndDividends(cfg, autoBuckets, dcNps, autoDivStats);

  const effRent = cfg.useAutoRent ? autoRent : cfg.extraMonthlyRent;
  const effDivMonthly = cfg.useAutoDiv ? bucketProj.autoRetireMonthlyDiv : cfg.extraMonthlyDiv;
  const effExtraOther = cfg.extraMonthlyOther;
  const effExternalMonthly = effRent + effExtraOther;
  const effNpsMonthly = cfg.useAutoNps ? dcNps.estNpsMonthly : cfg.npsMonthlyManual;

  // 계좌별 미래 잔고·인출·고갈 타임라인 계산 (v37.16)
  const traj = simulateBucketTrajectories(cfg, autoBuckets, dcNps, bucketProj, effRent, effExtraOther, effDivMonthly, effNpsMonthly);
  _lastFireModalCtx = { cfg, autoBuckets, dcNps, bucketProj, traj };
  const _openFireModal = document.getElementById('fireBucketTrendModal');
  if (_openFireModal && _openFireModal.classList.contains('open')) {
    renderFireBucketTrendModalContent(_openFireModal.dataset.activeKey || 'all');
  }

  // 역산 1: 은퇴 전·후 통합 필요 수익률
  const reqOverallRate = solveRequiredOverallRate(curNetWorth, cfg, dcNps.dcYearlyList, effExternalMonthly, effNpsMonthly);

  // 역산 2: 은퇴 후 필요 수익률
  const baseAccRate = cfg.preset === 'my_actual' ? snap.overallSimRate : 5.0;
  const simBasePre = runFullRetirementSimulation(curNetWorth, cfg, autoBuckets, dcNps, bucketProj, baseAccRate, 4.0);
  const reqPostRate = solveRequiredPostRetireRate(simBasePre.retireNetWorth, cfg, effExternalMonthly, effNpsMonthly);

  const effDivYieldPct = cfg.useAutoDiv
    ? bucketProj.weightedRetireDivYield
    : (simBasePre.retireNetWorth > 0 ? Number(((effDivMonthly * 12 / simBasePre.retireNetWorth) * 100).toFixed(2)) : 0);
  const postExDivGap = Number(Math.max(0, reqPostRate - effDivYieldPct).toFixed(2));

  const simLow  = runFullRetirementSimulation(curNetWorth, cfg, autoBuckets, dcNps, bucketProj, 3.0, Math.max(3.0, reqPostRate));
  const simReq  = runFullRetirementSimulation(curNetWorth, cfg, autoBuckets, dcNps, bucketProj, reqOverallRate, reqOverallRate);
  const simHigh = runFullRetirementSimulation(curNetWorth, cfg, autoBuckets, dcNps, bucketProj, 7.0, Math.max(4.5, reqPostRate));

  // 크레바스 첫해 및 65세+ 실제 월 현금흐름 (선택된 출금모드 반영)
  const firstPostRow = traj.allSeries.find(p => p.age === cfg.retireAge + 1) || { draw: 0, taxIncDraw: 0 };
  const npsPostRow = traj.allSeries.find(p => p.age === Math.max(cfg.retireAge + 1, cfg.npsStartAge)) || firstPostRow;
  const manualDivExtra = cfg.useAutoDiv ? 0 : effDivMonthly;
  const effBridgeMonthlyIn = cfg.drawMode === 'priority'
    ? Math.round(firstPostRow.draw / 12) + effRent + effExtraOther + manualDivExtra
    : simReq.bridgeMonthlyIn;
  const effPost65MonthlyIn = cfg.drawMode === 'priority'
    ? Math.round(npsPostRow.draw / 12) + effRent + effExtraOther + manualDivExtra + effNpsMonthly
    : simReq.post65MonthlyIn;
  const bridgeGap = effBridgeMonthlyIn - cfg.retireMonthlySpend;

  // 연금수입(계좌 인출 + 국민연금) 및 2026 기준 연간 예상 건보료(지역가입자 · 장기요양 포함) (v37.22)
  const bridgePensionMonthly = cfg.drawMode === 'priority'
    ? Math.round(firstPostRow.draw / 12)
    : Math.round((simReq.privateTaxableAnnual + simReq.taxFreeOrReducedAnnual) / 12);
  const post65BucketMonthly = cfg.drawMode === 'priority'
    ? Math.round(npsPostRow.draw / 12)
    : Math.round(FIRE_BUCKET_KEYS.reduce((s, k) => s + (simReq.drawAtRetire[k] || 0), 0) / 12);
  const post65PensionMonthly = post65BucketMonthly + effNpsMonthly;

  const nhiBridge = estimateRetireeAnnualHealthIns(cfg, effRent, effDivMonthly, effExtraOther, effNpsMonthly, false);
  const nhiPost65 = estimateRetireeAnnualHealthIns(cfg, effRent, effDivMonthly, effExtraOther, effNpsMonthly, true);
  const nhiTooltip = `2026 지역가입자 추정 (건보 7.19% + 장기요양 13.14% · 사적연금/ISA 제외)\n`
    + `· ${cfg.retireAge}~${cfg.npsStartAge - 1}세: 연 ${fmtCompact(nhiBridge.annualTotal)} (월 ${fmtCompact(nhiBridge.monthlyTotal)} = 소득 ${fmtCompact(nhiBridge.monthlyIncomeNhi)} + 재산 ${fmtCompact(nhiBridge.monthlyPropNhi)} + 요양 ${fmtCompact(Math.round(nhiBridge.annualLtc / 12))})\n`
    + `· ${cfg.npsStartAge}세+(국민연금 50% 반영): 연 ${fmtCompact(nhiPost65.annualTotal)} (월 ${fmtCompact(nhiPost65.monthlyTotal)} = 소득 ${fmtCompact(nhiPost65.monthlyIncomeNhi)} + 재산 ${fmtCompact(nhiPost65.monthlyPropNhi)} + 요양 ${fmtCompact(Math.round(nhiPost65.annualLtc / 12))})`
    + (nhiPost65.reMarketVal > 0 ? `\n· 부동산 시세 ${fmtCompact(nhiPost65.reMarketVal)} (추정 과표 ${fmtCompact(nhiPost65.propTaxBase)} · 1억 공제)` : '');

  const effPrivateTaxAnnual = traj.allStats.maxPrivateTaxableAnnual;
  const isPrivateOver15M = effPrivateTaxAnnual > 15000000;

  // Build life-cycle SVG (Mode A: 생애 순자산 곡선 / Mode B: 계좌별 잔고·출금+국민연금 곡선, 다중선택 비교/합산) (v37.21)
  const isBucketsChart = cfg.lifeChartMode === 'buckets';
  const validSel = (_fireChartSelectedKeys || []).filter(k => FIRE_BUCKET_KEYS.includes(k));
  const isAllSelected = validSel.length === 0 || validSel.length >= FIRE_BUCKET_KEYS.length;
  const selectedKeys = isAllSelected
    ? traj.priorityOrder.slice()
    : traj.priorityOrder.filter(k => validSel.includes(k));
  const chartViewStyle = (_fireChartViewStyle === 'sum' && selectedKeys.length > 1) ? 'sum' : 'compare';
  const showNpsBar = cfg.showNpsInChart !== false;
  const npsAnnualAmt = Math.max(0, Math.round(effNpsMonthly * 12));

  const w = 640, h = isBucketsChart ? 236 : 215;
  const lx = 52, rx = isBucketsChart ? 582 : 615, ty = 18, by = isBucketsChart ? 200 : 182;
  const spanAge = Math.max(1, cfg.lifeExpectancy - cfg.curAge);
  const mapX = (age) => lx + ((age - cfg.curAge) / spanAge) * (rx - lx);
  const retX = mapX(cfg.retireAge);
  const npsX = mapX(cfg.npsStartAge);

  const xLabels = [];
  for (let a = cfg.curAge; a <= cfg.lifeExpectancy; a += 5) {
    xLabels.push(`<text x="${mapX(a).toFixed(1)}" y="${h - 8}" text-anchor="middle" font-size="10" font-weight="700" fill="var(--text-muted)">${a}세</text>`);
  }

  let lifeChartSvgInner = '';
  let lifeChartLegendHtml = '';
  let lifeChartSubFooterHtml = '';

  if (!isBucketsChart) {
    const allVals = [...simLow.pts, ...simReq.pts, ...simHigh.pts].map(p => p.val);
    const maxV = Math.max(...allVals, 1);
    const hi = maxV * 1.08;
    const mapY = (v) => by - (Math.max(0, v) / Math.max(1, hi)) * (by - ty);
    const toPoly = (arr) => arr.map(p => `${mapX(p.age).toFixed(1)},${mapY(p.val).toFixed(1)}`).join(' ');
    const midY = mapY(hi * 0.5);

    lifeChartLegendHtml = `
      <span style="color:var(--col-teal);">● 보수 3%</span>
      <span style="color:var(--col-income);">● 목표 역산 ${reqOverallRate.toFixed(1)}%</span>
      <span style="color:var(--col-purple);">● 적극 7%</span>
      <span style="color:var(--col-debt);">┆ ${cfg.retireAge}세 은퇴</span>
      <span style="color:var(--col-asset);">┆ ${cfg.npsStartAge}세 국민연금</span>
    `;
    lifeChartSvgInner = `
      <line x1="${lx}" y1="${midY.toFixed(1)}" x2="${rx}" y2="${midY.toFixed(1)}" stroke="var(--border)" stroke-width="0.8" stroke-dasharray="2 3" />
      <line x1="${retX.toFixed(1)}" y1="${ty}" x2="${retX.toFixed(1)}" y2="${by}" stroke="var(--col-debt)" stroke-width="1.5" stroke-dasharray="4 3" />
      <line x1="${npsX.toFixed(1)}" y1="${ty}" x2="${npsX.toFixed(1)}" y2="${by}" stroke="var(--col-asset)" stroke-width="1.2" stroke-dasharray="3 3" />
      <polyline fill="none" stroke="var(--col-teal)" stroke-width="2" points="${toPoly(simLow.pts)}" />
      <polyline fill="none" stroke="var(--col-income)" stroke-width="2.8" points="${toPoly(simReq.pts)}" />
      <polyline fill="none" stroke="var(--col-purple)" stroke-width="2" points="${toPoly(simHigh.pts)}" />
      <text x="${lx - 4}" y="${ty + 6}" text-anchor="end" font-size="9.5" fill="var(--text-muted)">${fmtCompact(hi)}</text>
      <text x="${lx - 4}" y="${midY.toFixed(1)}" text-anchor="end" font-size="9" fill="var(--text-muted)">${fmtCompact(Math.round(hi * 0.5))}</text>
      <text x="${lx - 4}" y="${by}" text-anchor="end" font-size="9.5" fill="var(--text-muted)">0원</text>
      ${xLabels.join('')}
    `;
  } else {
    const yearCount = traj.allSeries.length;
    // 선택된 계좌들의 연도별 합산 시계열 계산
    const combinedSeries = [];
    let combDepletedAge = null;
    let combDepletedYear = null;
    let combHadFunds = false;
    let combRetireBal = 0;
    let combTotalDraw = 0;
    for (let idx = 0; idx < yearCount; idx++) {
      const refPt = traj.allSeries[idx];
      let endBal = 0, draw = 0;
      selectedKeys.forEach(k => {
        const pt = traj.series[k] && traj.series[k][idx];
        if (pt) {
          endBal += pt.endBal || 0;
          draw += pt.draw || 0;
        }
      });
      if (endBal > 0) combHadFunds = true;
      if (refPt.age === cfg.retireAge) combRetireBal = endBal;
      if (refPt.age > cfg.retireAge) {
        combTotalDraw += draw;
        if (endBal <= 0 && combHadFunds && combDepletedAge === null) {
          combDepletedAge = refPt.age;
          combDepletedYear = refPt.calYear;
        }
      }
      combinedSeries.push({ age: refPt.age, calYear: refPt.calYear, endBal, draw });
    }
    const combCurBal = selectedKeys.reduce((s, k) => s + ((traj.stats[k] && traj.stats[k].curBal) || 0), 0);
    const combEndBal = combinedSeries.length ? combinedSeries[combinedSeries.length - 1].endBal : 0;

    // 좌축 최대값 (합산 보기면 합산 시계열 기준, 비교 보기면 개별 계좌 최대값 기준)
    let maxBal = 1;
    if (chartViewStyle === 'sum') {
      combinedSeries.forEach(p => { if (p.endBal > maxBal) maxBal = p.endBal; });
    } else {
      selectedKeys.forEach(k => {
        (traj.series[k] || []).forEach(p => { if (p.endBal > maxBal) maxBal = p.endBal; });
      });
    }
    const hiBal = maxBal * 1.1;
    const mapYBal = (v) => by - (Math.max(0, v) / Math.max(1, hiBal)) * (by - ty);

    // 우축 연간 수입(계좌 출금 + 국민연금) 막대 스케일
    let maxYearIn = 0;
    for (let idx = 0; idx < yearCount; idx++) {
      const refPt = traj.allSeries[idx];
      if (!refPt || refPt.age <= cfg.retireAge) continue;
      const drawSum = combinedSeries[idx] ? combinedSeries[idx].draw : 0;
      const npsIn = (showNpsBar && refPt.age >= cfg.npsStartAge) ? npsAnnualAmt : 0;
      if (drawSum + npsIn > maxYearIn) maxYearIn = drawSum + npsIn;
    }
    const hiDraw = maxYearIn > 0 ? Math.ceil(maxYearIn * 1.15) : 1;
    const maxBarPx = (by - ty) * 0.52;
    const barW = Math.max(3.5, Math.min(11, ((rx - lx) / Math.max(1, spanAge)) * 0.62));
    const npsBarCol = '#f59e0b';

    // 누적 출금 + 국민연금 수입 막대
    const drawBarsParts = [];
    for (let idx = 0; idx < yearCount; idx++) {
      const refPt = traj.allSeries[idx];
      if (!refPt || refPt.age <= cfg.retireAge) continue;
      const cx = mapX(refPt.age);
      let accH = 0;
      const tipParts = [];
      let totalYearIn = 0;
      selectedKeys.forEach(k => {
        const pt = traj.series[k] && traj.series[k][idx];
        if (!pt || !(pt.draw > 0)) return;
        const mObj = FIRE_BUCKET_META.find(x => x.key === k);
        const segH = Math.max(1.5, (pt.draw / hiDraw) * maxBarPx);
        const yTop = by - accH - segH;
        accH += segH;
        totalYearIn += pt.draw;
        tipParts.push(`${mObj ? mObj.shortName : k} ${fmtCompact(pt.draw)}`);
        drawBarsParts.push(
          `<rect x="${(cx - barW / 2).toFixed(1)}" y="${yTop.toFixed(1)}" width="${barW.toFixed(1)}" height="${segH.toFixed(1)}" rx="1" fill="${mObj ? mObj.col : '#e11d48'}" fill-opacity="0.30" stroke="${mObj ? mObj.col : '#e11d48'}" stroke-opacity="0.45" stroke-width="0.5"><title>${refPt.age}세(${refPt.calYear}) ${mObj ? mObj.shortName : k} 출금 ${fmtCompact(pt.draw)} (기말잔고 ${fmtCompact(pt.endBal)})</title></rect>`
        );
      });
      if (showNpsBar && refPt.age >= cfg.npsStartAge && npsAnnualAmt > 0) {
        const npsH = Math.max(1.5, (npsAnnualAmt / hiDraw) * maxBarPx);
        const yTop = by - accH - npsH;
        accH += npsH;
        totalYearIn += npsAnnualAmt;
        tipParts.push(`국민연금 ${fmtCompact(npsAnnualAmt)}`);
        drawBarsParts.push(
          `<rect x="${(cx - barW / 2).toFixed(1)}" y="${yTop.toFixed(1)}" width="${barW.toFixed(1)}" height="${npsH.toFixed(1)}" rx="1" fill="${npsBarCol}" fill-opacity="0.48" stroke="${npsBarCol}" stroke-opacity="0.8" stroke-width="0.6"><title>${refPt.age}세(${refPt.calYear}) 국민연금 연 ${fmtCompact(npsAnnualAmt)} (월 ${fmtCompact(effNpsMonthly)})</title></rect>`
        );
      }
      if (totalYearIn > 0 && tipParts.length > 1) {
        const yrNhiEst = refPt.age >= cfg.npsStartAge ? nhiPost65.annualTotal : nhiBridge.annualTotal;
        drawBarsParts.push(
          `<rect x="${(cx - barW / 2).toFixed(1)}" y="${(by - accH).toFixed(1)}" width="${barW.toFixed(1)}" height="${accH.toFixed(1)}" fill="transparent"><title>${refPt.age}세(${refPt.calYear}) 연간 총수입 ${fmtCompact(totalYearIn)} (월 ${fmtCompact(Math.round(totalYearIn / 12))}) = ${tipParts.join(' + ')} | 연간 예상 건보료 약 ${fmtCompact(yrNhiEst)}</title></rect>`
        );
      }
    }

    // 계좌별 잔고 꺾은선 (개별 비교 vs 선택 합산) + 고갈 시점 마커
    const lineParts = [];
    const depMarkerParts = [];
    if (chartViewStyle === 'sum') {
      const col = '#2563eb';
      const ptsStr = combinedSeries.map(p => `${mapX(p.age).toFixed(1)},${mapYBal(p.endBal).toFixed(1)}`).join(' ');
      const areaStr = `${mapX(combinedSeries[0].age).toFixed(1)},${by} ${ptsStr} ${mapX(combinedSeries[combinedSeries.length - 1].age).toFixed(1)},${by}`;
      lineParts.push(`<polygon points="${areaStr}" fill="${col}" fill-opacity="0.12" />`);
      lineParts.push(
        `<polyline fill="none" stroke="${col}" stroke-width="2.8" stroke-linejoin="round" stroke-linecap="round" points="${ptsStr}"><title>선택 ${selectedKeys.length}개 계좌 합산 · 은퇴 ${fmtCompact(combRetireBal)} · ${combDepletedAge ? `${combDepletedAge}세 고갈` : `${cfg.lifeExpectancy}세 유지`}</title></polyline>`
      );
      const retPt = combinedSeries.find(p => p.age === cfg.retireAge);
      if (retPt && retPt.endBal > 0) {
        depMarkerParts.push(
          `<circle cx="${mapX(retPt.age).toFixed(1)}" cy="${mapYBal(retPt.endBal).toFixed(1)}" r="3.5" fill="${col}" stroke="#fff" stroke-width="1.4" />` +
          `<text x="${mapX(retPt.age).toFixed(1)}" y="${Math.max(ty + 10, mapYBal(retPt.endBal) - 7).toFixed(1)}" text-anchor="middle" font-size="9.5" font-weight="800" fill="${col}">합산 ${fmtCompact(retPt.endBal)}</text>`
        );
      }
      if (combDepletedAge) {
        const dx = mapX(combDepletedAge);
        depMarkerParts.push(
          `<line x1="${dx.toFixed(1)}" y1="${ty}" x2="${dx.toFixed(1)}" y2="${by}" stroke="var(--col-expense)" stroke-width="1.3" stroke-dasharray="3 2" />` +
          `<circle cx="${dx.toFixed(1)}" cy="${by}" r="4.5" fill="var(--col-expense)" stroke="#fff" stroke-width="1.4" />` +
          `<text x="${Math.min(rx - 32, Math.max(lx + 32, dx)).toFixed(1)}" y="${ty + 11}" text-anchor="middle" font-size="10.5" font-weight="800" fill="var(--col-expense)">▼ 합산 ${combDepletedAge}세 고갈</text>`
        );
      }
    } else {
      const isSingle = selectedKeys.length === 1;
      selectedKeys.forEach(k => {
        const mObj = FIRE_BUCKET_META.find(x => x.key === k);
        const ser = traj.series[k] || [];
        const st = traj.stats[k] || {};
        if (!ser.length) return;
        const hasAny = ser.some(p => p.endBal > 0);
        if (!hasAny && isAllSelected) return;
        const ptsStr = ser.map(p => `${mapX(p.age).toFixed(1)},${mapYBal(p.endBal).toFixed(1)}`).join(' ');
        const col = mObj ? mObj.col : '#2563eb';
        if (isSingle) {
          const areaStr = `${mapX(ser[0].age).toFixed(1)},${by} ${ptsStr} ${mapX(ser[ser.length - 1].age).toFixed(1)},${by}`;
          lineParts.push(`<polygon points="${areaStr}" fill="${col}" fill-opacity="0.10" />`);
        }
        lineParts.push(
          `<polyline fill="none" stroke="${col}" stroke-width="${isSingle ? '2.8' : '2.1'}" stroke-linejoin="round" stroke-linecap="round" points="${ptsStr}"><title>${mObj ? mObj.name : k} · 은퇴 ${fmtCompact(st.retireBal)} · ${st.depletedAge ? `${st.depletedAge}세 고갈` : `${cfg.lifeExpectancy}세 유지`}</title></polyline>`
        );
        if (st.depletedAge) {
          const dx = mapX(st.depletedAge);
          depMarkerParts.push(
            `<circle cx="${dx.toFixed(1)}" cy="${by}" r="4" fill="${col}" stroke="#fff" stroke-width="1.3"><title>${mObj ? mObj.shortName : k} · ${st.depletedAge}세(${st.depletedYear}년) 고갈</title></circle>`
          );
          if (isSingle) {
            depMarkerParts.push(
              `<line x1="${dx.toFixed(1)}" y1="${ty}" x2="${dx.toFixed(1)}" y2="${by}" stroke="${col}" stroke-width="1.2" stroke-dasharray="3 2" />` +
              `<text x="${Math.min(rx - 28, Math.max(lx + 28, dx)).toFixed(1)}" y="${ty + 11}" text-anchor="middle" font-size="10.5" font-weight="800" fill="${col}">▼ ${st.depletedAge}세 고갈</text>`
            );
          }
        }
      });
    }

    const midY = mapYBal(hiBal * 0.5);
    const drawTopY = by - maxBarPx;

    lifeChartLegendHtml = `
      <span style="color:var(--text-muted);">─ ${chartViewStyle === 'sum' ? '선택 합산 잔고' : '계좌별 잔고'}(좌축)</span>
      <span style="color:var(--col-expense);">▮ 계좌 출금(우축)</span>
      ${showNpsBar ? `<span style="color:${npsBarCol};">▮ 국민연금(${cfg.npsStartAge}세~)</span>` : ''}
      <span style="color:var(--col-debt);">┆ ${cfg.retireAge}세 은퇴</span>
      <span style="color:var(--col-asset);">┆ ${cfg.npsStartAge}세 국민연금</span>
    `;

    lifeChartSvgInner = `
      <line x1="${lx}" y1="${midY.toFixed(1)}" x2="${rx}" y2="${midY.toFixed(1)}" stroke="var(--border)" stroke-width="0.8" stroke-dasharray="2 3" />
      <line x1="${lx}" y1="${by}" x2="${rx}" y2="${by}" stroke="var(--border)" stroke-width="1" />
      <line x1="${retX.toFixed(1)}" y1="${ty}" x2="${retX.toFixed(1)}" y2="${by}" stroke="var(--col-debt)" stroke-width="1.5" stroke-dasharray="4 3" />
      <line x1="${npsX.toFixed(1)}" y1="${ty}" x2="${npsX.toFixed(1)}" y2="${by}" stroke="var(--col-asset)" stroke-width="1.2" stroke-dasharray="3 3" />
      ${drawBarsParts.join('')}
      ${lineParts.join('')}
      ${depMarkerParts.join('')}
      <text x="${lx - 4}" y="${ty + 6}" text-anchor="end" font-size="9.5" fill="var(--text-muted)">${fmtCompact(hiBal)}</text>
      <text x="${lx - 4}" y="${midY.toFixed(1)}" text-anchor="end" font-size="9" fill="var(--text-muted)">${fmtCompact(Math.round(hiBal * 0.5))}</text>
      <text x="${lx - 4}" y="${by}" text-anchor="end" font-size="9.5" fill="var(--text-muted)">0원</text>
      ${maxYearIn > 0 ? `
        <text x="${rx + 4}" y="${(drawTopY + 3).toFixed(1)}" text-anchor="start" font-size="9" font-weight="700" fill="var(--col-expense)">수입 ${fmtCompact(hiDraw)}</text>
        <text x="${rx + 4}" y="${by}" text-anchor="start" font-size="9" fill="var(--text-muted)">0원</text>
      ` : ''}
      ${xLabels.join('')}
    `;

    // 계좌 다중 선택 칩 (중복 선택 가능 · 비교/합산 + 국민연금 수입 토글)
    const focusChips = [
      `<button type="button" data-fire-chart-focus="all" style="padding:3px 8px; border-radius:999px; font-size:11px; font-weight:800; cursor:pointer; border:1px solid ${isAllSelected ? 'var(--col-asset)' : 'var(--border)'}; background:${isAllSelected ? 'var(--col-asset)' : 'var(--surface-2)'}; color:${isAllSelected ? '#fff' : 'var(--text)'};">전체 6계좌</button>`,
      ...traj.priorityOrder.map(k => {
        const mObj = FIRE_BUCKET_META.find(x => x.key === k);
        const st = traj.stats[k] || {};
        const prio = cfg.buckets[k] ? cfg.buckets[k].priority : '';
        const isOn = !isAllSelected && selectedKeys.includes(k);
        const depTxt = st.depletedAge ? `${st.depletedAge}세 고갈` : (st.retireBal > 0 ? `${cfg.lifeExpectancy}세 유지` : '잔액없음');
        return `<button type="button" data-fire-chart-focus="${k}" title="클릭하여 중복 선택/해제" style="padding:3px 8px; border-radius:999px; font-size:11px; font-weight:700; cursor:pointer; border:1px solid ${mObj.col}; background:${isOn ? mObj.col : 'var(--surface)'}; color:${isOn ? '#fff' : 'var(--text)'}; display:inline-flex; align-items:center; gap:4px;"><span style="width:7px; height:7px; border-radius:50%; background:${isOn ? '#fff' : mObj.col}; display:inline-block;"></span><span>${prio}.${mObj.shortName}</span><span style="font-size:10px; opacity:0.85;">(${depTxt})</span></button>`;
      })
    ].join('');

    const selNamesTxt = isAllSelected
      ? '전체 6개 계좌'
      : selectedKeys.map(k => (FIRE_BUCKET_META.find(x => x.key === k) || {}).shortName || k).join(' + ');
    const modalOpenKey = selectedKeys.length === 1 ? selectedKeys[0] : 'all';

    lifeChartSubFooterHtml = `
      <div style="margin-top:8px; padding-top:8px; border-top:1px dashed var(--border); display:flex; flex-direction:column; gap:7px;">
        <div style="display:flex; align-items:center; justify-content:space-between; gap:6px; flex-wrap:wrap;">
          <div style="display:flex; gap:5px; flex-wrap:wrap; align-items:center;">${focusChips}</div>
          <div style="display:flex; gap:5px; flex-wrap:wrap; align-items:center;">
            ${selectedKeys.length > 1 ? `
              <div style="display:inline-flex; gap:3px; background:var(--surface-2); padding:2px; border-radius:7px; border:1px solid var(--border);">
                <button type="button" class="btn-mini ${chartViewStyle === 'compare' ? 'accent' : ''}" data-fire-chart-style="compare" style="padding:2px 7px; font-size:10.5px; border:none;">개별 비교</button>
                <button type="button" class="btn-mini ${chartViewStyle === 'sum' ? 'accent' : ''}" data-fire-chart-style="sum" style="padding:2px 7px; font-size:10.5px; border:none;">선택 합산</button>
              </div>
            ` : ''}
            <button type="button" class="btn-mini ${showNpsBar ? 'accent' : ''}" id="fireToggleChartNpsBtn" style="font-size:10.5px; ${showNpsBar ? `background:${npsBarCol}; border-color:${npsBarCol}; color:#fff;` : ''}">국민연금 수입 ${showNpsBar ? 'ON' : 'OFF'}</button>
            <button type="button" class="btn-mini" data-fb-open-modal="${modalOpenKey}" style="font-size:10.5px;">🔍 상세표 모달</button>
          </div>
        </div>
        <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap; padding:6px 10px; border-radius:8px; background:var(--surface-2); font-size:11px; color:var(--text-muted);">
          <span><strong style="color:var(--text);">선택 합산 (${selNamesTxt}):</strong> 현재 <strong style="color:var(--text);">${fmtCompact(combCurBal)}</strong> → ${cfg.retireAge}세 <strong style="color:var(--col-asset);">${fmtCompact(combRetireBal)}</strong> · ${combDepletedAge ? `<strong style="color:var(--col-expense);">${combDepletedAge}세 모두 고갈</strong>` : `<strong style="color:var(--col-income);">${cfg.lifeExpectancy}세 유지 (${fmtCompact(combEndBal)})</strong>`} · 누적출금 <strong>${fmtCompact(combTotalDraw)}</strong></span>
          <span style="display:inline-flex; gap:10px; flex-wrap:wrap; align-items:center;">
            <span style="color:var(--col-asset); font-weight:800;">연금수입 월 ${fmtCompact(bridgePensionMonthly)} → ${cfg.npsStartAge}세+ 월 ${fmtCompact(post65PensionMonthly)}</span>
            ${showNpsBar ? `<span style="color:${npsBarCol}; font-weight:800;">(국민연금 월 ${fmtCompact(effNpsMonthly)})</span>` : ''}
            <span title="${nhiTooltip}" style="color:var(--col-expense); font-weight:800; cursor:help;">예상 건보료 연 ${fmtCompact(nhiBridge.annualTotal)} → ${cfg.npsStartAge}세+ 연 ${fmtCompact(nhiPost65.annualTotal)}</span>
          </span>
        </div>
      </div>
    `;
  }

  const clampR = (v) => Number(Math.max(2.0, Math.min(12.0, v)).toFixed(1));
  const suggestedRates = {
    sevIrp:       clampR(reqOverallRate - 1.0),
    dcSeed:       clampR(reqOverallRate - 0.5),
    genIrp:       clampR(reqOverallRate),
    penSav:       clampR(reqOverallRate + 0.5),
    penSavNonTax: clampR(reqOverallRate + 0.5),
    isa:          clampR(reqOverallRate + 1.0)
  };

  const totalBucketCur = FIRE_BUCKET_META.reduce((s, b) => s + (autoBuckets[b.key] || 0), 0);

  // 계좌별 행 + 종합과세 포함/미포함 소계 + 전체 합계 빌더 (v37.16)
  const buildBucketRowHtml = (b) => {
    const curV = autoBuckets[b.key] || 0;
    const share = totalBucketCur > 0 ? (curV / totalBucketCur) * 100 : 0;
    const bCfg = cfg.buckets[b.key] || { rate: 5, annualAdd: 0, divRate: null, drawRate: 4, startAge: cfg.retireAge, priority: 5 };
    const retV = bucketProj.projAtRetire[b.key] || 0;
    const annDiv = bucketProj.divAtRetire[b.key] || 0;
    const effDivR = bucketProj.effDivRateByBucket[b.key] || 0;
    const actualDivInfo = autoDivStats.byBucket[b.key] || { yieldPct: 0, ttmDiv: 0 };
    const isManualDivR = bCfg.divRate !== null && bCfg.divRate !== undefined;
    const bStat = traj.stats[b.key] || {};
    const annDrawDisp = cfg.drawMode === 'priority'
      ? (bStat.firstActiveDraw || 0)
      : (simReq.drawAtRetire[b.key] || 0);

    const prioOpts = [1, 2, 3, 4, 5, 6].map(n => `<option value="${n}" ${bCfg.priority === n ? 'selected' : ''}>${n}순위</option>`).join('');
    const addCell = b.isDcAuto
      ? `<div style="font-size:11px; font-weight:800; color:var(--col-asset);">${fmtCompact(dcNps.dcFirstYearAdd)}~${fmtCompact(dcNps.dcLastYearAdd)}</div><div style="font-size:9.5px; color:var(--text-muted);">연봉 1/12 자동</div>`
      : `<input type="number" step="50" min="0" data-fb-add="${b.key}" value="${Math.round((Number(bCfg.annualAdd) || 0) / 10000)}" style="width:52px; padding:2px 4px; font-size:11.5px; text-align:right; border:1px solid var(--border); border-radius:5px; background:var(--surface); color:var(--text);" />만`;

    const gainTaxTag = ((b.isSeverance || b.isNonTaxPrincipal) && bStat.gainTaxStartAge)
      ? `<span style="display:inline-block; margin-left:3px; padding:1px 5px; border-radius:999px; font-size:9.5px; font-weight:800; background:rgba(124,58,237,0.12); color:var(--col-purple);" title="비과세·퇴직금 원금 소진 후 운용수익이 1,500만 과세 한도에 합산되는 시점">운용과세 ${bStat.gainTaxStartAge}세~</span>`
      : '';
    const depTagHtml = (bStat.depletedAge
      ? `<span style="display:inline-block; padding:1px 6px; border-radius:999px; font-size:10px; font-weight:800; background:rgba(225,29,72,0.12); color:var(--col-expense);">${bStat.depletedAge}세 고갈</span>`
      : (retV > 0
        ? `<span style="display:inline-block; padding:1px 6px; border-radius:999px; font-size:10px; font-weight:800; background:rgba(22,163,74,0.12); color:var(--col-income);">${cfg.lifeExpectancy}세 유지</span>`
        : `<span style="font-size:10px; color:var(--text-muted);">-</span>`)) + gainTaxTag;

    const taxPillColor = b.taxGroup === 'excluded' ? 'var(--col-teal)' : 'var(--col-purple)';
    const taxPillBg = b.taxGroup === 'excluded' ? 'rgba(13,148,136,0.11)' : 'rgba(124,58,237,0.11)';

    return `
      <tr>
        <td style="text-align:center;">
          <select data-fb-prio="${b.key}" style="padding:2px 4px; font-size:11px; font-weight:800; border:1px solid var(--border); border-radius:6px; background:var(--surface); color:${b.col}; cursor:pointer;">${prioOpts}</select>
        </td>
        <td>
          <button type="button" data-fb-open-modal="${b.key}" style="all:unset; cursor:pointer; display:block; width:100%;" title="클릭하여 미래 기간별 잔고·고갈 그래프 보기">
            <div style="font-weight:800; color:var(--text); display:flex; align-items:center; gap:4px; flex-wrap:wrap;">
              <span style="text-decoration:underline; text-decoration-style:dotted; text-underline-offset:3px;">${b.name}</span>
              <span style="font-size:10px; color:${b.col};">📈</span>
            </div>
            <div style="display:flex; align-items:center; gap:4px; flex-wrap:wrap; margin-top:2px;">
              <span style="font-size:9.5px; font-weight:800; padding:1px 5px; border-radius:4px; background:${taxPillBg}; color:${taxPillColor};">${b.taxLabel}</span>
              <span style="font-size:10px; color:var(--text-muted);">${b.isDcAuto ? `연봉 1/12 (연 ${cfg.salaryGrowthPct}%↑)` : b.taxSub}</span>
            </div>
          </button>
        </td>
        <td style="text-align:right; font-variant-numeric:tabular-nums;">
          <div style="font-weight:800;">${fmtCompact(curV)}</div>
          <div style="font-size:10px; color:var(--text-muted);">${share.toFixed(1)}%</div>
          ${b.isNonTaxPrincipal ? (() => {
            const isManP = cfg.penSavNonTaxPrincipalManual !== null;
            const effP = isManP ? cfg.penSavNonTaxPrincipalManual : (autoBuckets.nonTaxPrincipalAuto || 0);
            const autoMan = Math.round((autoBuckets.nonTaxPrincipalAuto || 0) / 10000);
            return `
              <div style="margin-top:4px; padding-top:3px; border-top:1px dashed var(--border); display:flex; align-items:center; justify-content:flex-end; gap:3px; flex-wrap:wrap;">
                <span style="font-size:9.5px; font-weight:700; color:#0284c7;" title="비과세 납입원금 수동 보정 (비우면 자동 ${autoMan}만 적용)">원금</span>
                <input type="number" step="10" min="0" id="fireNonTaxPrinInp" value="${Math.round(effP / 10000)}" placeholder="${autoMan}" style="width:52px; padding:1px 3px; font-size:10.5px; text-align:right; border:1px solid ${isManP ? '#0284c7' : 'var(--border)'}; border-radius:4px; background:var(--surface); color:var(--text);" />
                <span style="font-size:9.5px; color:var(--text-muted);">만</span>
                ${isManP ? `<button type="button" id="fireResetNonTaxPrinBtn" style="border:none; background:rgba(2,132,199,0.12); color:#0284c7; font-size:9px; font-weight:800; padding:1px 4px; border-radius:4px; cursor:pointer;" title="자동 집계(${autoMan}만 · ${autoBuckets.nonTaxPrincipalSource})로 복원">자동</button>` : ''}
              </div>
              <div style="font-size:9px; color:${isManP ? '#0284c7' : 'var(--text-muted)'};">${isManP ? `수동보정 (자동 ${autoMan}만)` : `${autoBuckets.nonTaxPrincipalSource} ${autoMan}만`}</div>
            `;
          })() : ''}
        </td>
        <td style="text-align:center;">${addCell}</td>
        <td style="text-align:center;">
          <input type="number" step="0.5" data-fb-rate="${b.key}" value="${bCfg.rate}" style="width:46px; padding:2px 4px; font-size:11.5px; text-align:right; border:1px solid var(--border); border-radius:5px; background:var(--surface); color:var(--text);" />%
          <div style="font-size:9.5px; color:var(--col-teal);">권장 ${suggestedRates[b.key]}%</div>
        </td>
        <td style="text-align:right; font-weight:800; color:${b.col}; font-variant-numeric:tabular-nums;">
          <div>${fmtCompact(retV)}</div>
          <div style="margin-top:2px;">${depTagHtml}</div>
        </td>
        <td style="text-align:center;">
          <input type="number" step="0.1" min="0" max="25" data-fb-divrate="${b.key}" value="${effDivR.toFixed(1)}" style="width:46px; padding:2px 4px; font-size:11.5px; text-align:right; border:1px solid ${isManualDivR ? 'var(--col-purple)' : 'var(--border)'}; border-radius:5px; background:var(--surface); color:var(--text);" />%
          <div style="font-size:9.5px; color:${isManualDivR ? 'var(--col-purple)' : 'var(--text-muted)'};">${isManualDivR ? `수동(실적 ${actualDivInfo.yieldPct.toFixed(1)}%)` : `실적 ${actualDivInfo.yieldPct.toFixed(1)}%`}</div>
        </td>
        <td style="text-align:center;">
          <input type="number" step="0.5" data-fb-draw="${b.key}" value="${bCfg.drawRate}" ${cfg.drawMode === 'priority' ? 'title="정액 출금률 모드 전환 시 적용"' : ''} style="width:46px; padding:2px 4px; font-size:11.5px; text-align:right; border:1px solid var(--border); border-radius:5px; background:var(--surface); color:${cfg.drawMode === 'priority' ? 'var(--text-muted)' : 'var(--text)'};" />%
        </td>
        <td style="text-align:center;">
          <input type="number" min="55" max="75" data-fb-age="${b.key}" value="${bCfg.startAge}" style="width:44px; padding:2px 4px; font-size:11.5px; text-align:right; border:1px solid var(--border); border-radius:5px; background:var(--surface); color:var(--text);" />세
        </td>
        <td style="text-align:right; font-weight:800; font-variant-numeric:tabular-nums;">
          <div>${cfg.drawMode === 'priority'
            ? (bStat.firstDrawAge ? `월 ${fmtCompact(Math.round(annDrawDisp / 12))} <span style="font-size:9.5px; color:var(--text-muted);">(${bStat.firstDrawAge}세~)</span>` : '<span style="color:var(--text-muted); font-size:11px;">미인출</span>')
            : `출금 월 ${fmtCompact(Math.round(annDrawDisp / 12))}`}</div>
          <div style="font-size:10px; color:${annDiv > 0 ? 'var(--col-purple)' : 'var(--text-muted)'};">배당 월 ${fmtCompact(Math.round(annDiv / 12))}</div>
        </td>
      </tr>
    `;
  };

  const buildSubtotalRow = (label, subNote, groupKeys, accentColor, bgStyle, isGrandTotal = false) => {
    const curSum = groupKeys.reduce((s, k) => s + (autoBuckets[k] || 0), 0);
    const curShare = totalBucketCur > 0 ? (curSum / totalBucketCur) * 100 : 0;
    const addSum = groupKeys.reduce((s, k) => s + (k === 'dcSeed' ? dcNps.dcFirstYearAdd : Math.max(0, Number(cfg.buckets[k].annualAdd) || 0)), 0);
    const retSum = groupKeys.reduce((s, k) => s + (bucketProj.projAtRetire[k] || 0), 0);
    const divSum = groupKeys.reduce((s, k) => s + (bucketProj.divAtRetire[k] || 0), 0);
    const drawSum = cfg.drawMode === 'priority'
      ? groupKeys.reduce((s, k) => s + ((traj.stats[k] && traj.stats[k].firstRetireYearDraw) || 0), 0)
      : groupKeys.reduce((s, k) => s + (simReq.drawAtRetire[k] || 0), 0);
    const wRate = curSum > 0
      ? groupKeys.reduce((s, k) => s + (autoBuckets[k] || 0) * (Number(cfg.buckets[k].rate) || 0), 0) / curSum
      : (groupKeys.reduce((s, k) => s + (Number(cfg.buckets[k].rate) || 0), 0) / Math.max(1, groupKeys.length));
    const wDivR = retSum > 0 ? (divSum / retSum) * 100 : 0;
    const wDrawR = retSum > 0 ? (drawSum / retSum) * 100 : 0;
    const extraDep = isGrandTotal
      ? (traj.allStats.depletedAge
        ? `<div style="font-size:10px; color:var(--col-expense); margin-top:2px;">전체 ${traj.allStats.depletedAge}세 고갈</div>`
        : `<div style="font-size:10px; color:var(--col-income); margin-top:2px;">${cfg.lifeExpectancy}세 유지 (${fmtCompact(traj.allStats.endBal)})</div>`)
      : '';
    const titleCell = isGrandTotal
      ? `<button type="button" data-fb-open-modal="all" style="all:unset; cursor:pointer; font-weight:900; color:${accentColor};"><span style="text-decoration:underline; text-decoration-style:dotted;">${label}</span> 📈</button><div style="font-size:10px; color:var(--text-muted);">${subNote}</div>`
      : `<div style="font-weight:800; color:${accentColor};">${label}</div><div style="font-size:10px; color:var(--text-muted);">${subNote}</div>`;

    return `
      <tr style="${bgStyle} border-top:1.5px solid var(--border);">
        <td style="text-align:center; font-size:10.5px; font-weight:800; color:${accentColor};">${isGrandTotal ? '합계' : '소계'}</td>
        <td>${titleCell}</td>
        <td style="text-align:right; font-weight:800; font-variant-numeric:tabular-nums;">
          <div>${fmtCompact(curSum)}</div>
          <div style="font-size:10px; color:var(--text-muted);">${curShare.toFixed(1)}%</div>
        </td>
        <td style="text-align:center; font-weight:800; font-variant-numeric:tabular-nums;">연 ${fmtCompact(addSum)}</td>
        <td style="text-align:center; font-weight:700; font-size:11px; color:var(--text-muted);">가중 ${wRate.toFixed(1)}%</td>
        <td style="text-align:right; font-weight:900; color:${accentColor}; font-variant-numeric:tabular-nums;">
          <div>${fmtCompact(retSum)}</div>
          ${extraDep}
        </td>
        <td style="text-align:center; font-weight:800; font-size:11px; color:var(--col-purple);">${wDivR.toFixed(1)}%</td>
        <td style="text-align:center; font-weight:700; font-size:11px; color:var(--text-muted);">${wDrawR.toFixed(1)}%</td>
        <td style="text-align:center; font-size:10.5px; color:var(--text-muted);">-</td>
        <td style="text-align:right; font-weight:900; font-variant-numeric:tabular-nums;">
          <div>${cfg.drawMode === 'priority' ? '첫해 ' : ''}월 ${fmtCompact(Math.round(drawSum / 12))} <span style="font-size:10px; color:var(--text-muted);">(연 ${fmtCompact(drawSum)})</span></div>
          <div style="font-size:10px; color:var(--col-purple);">배당 월 ${fmtCompact(Math.round(divSum / 12))} (연 ${fmtCompact(divSum)})</div>
        </td>
      </tr>
    `;
  };

  const includedMetas = FIRE_BUCKET_META.filter(b => b.taxGroup === 'included');
  const excludedMetas = FIRE_BUCKET_META.filter(b => b.taxGroup === 'excluded');
  const includedKeys = includedMetas.map(b => b.key);
  const excludedKeys = excludedMetas.map(b => b.key);
  const allKeys = FIRE_BUCKET_META.map(b => b.key);

  const tableBodyHtml = `
    <tr style="background:rgba(124,58,237,0.06);">
      <td colspan="10" style="font-size:11px; font-weight:800; color:var(--col-purple); padding:5px 8px;">
        ■ 종합과세 포함 계좌 (사적연금 · 연 1,500만원 이하 3.3~5.5% 저율분리 / 초과 시 종합과세 또는 16.5% · 퇴직금 계좌의 퇴직 후 운용수익도 합산)
      </td>
    </tr>
    ${includedMetas.map(buildBucketRowHtml).join('')}
    ${buildSubtotalRow(
      '소계 · 종합과세 포함 (사적연금)',
      `최대 과세연금 연 ${fmtCompact(effPrivateTaxAnnual)}${traj.allStats.maxPrivateTaxableAge ? ` (${traj.allStats.maxPrivateTaxableAge}세 · 퇴직후 운용수익 포함)` : ''} · ${isPrivateOver15M ? '⚠ 1,500만 초과 구간 있음' : '✓ 1,500만 한도 이내'}`,
      includedKeys,
      'var(--col-purple)',
      'background:rgba(124,58,237,0.05);'
    )}
    <tr style="background:rgba(13,148,136,0.06);">
      <td colspan="10" style="font-size:11px; font-weight:800; color:var(--col-teal); padding:5px 8px;">
        ■ 종합과세 미포함 계좌 (연금저축2 비과세원금 0% · DC/퇴직금 IRP 이연퇴직소득 분리과세 · ISA 비과세/9.9% · 단, 원금 소진 후 운용수익은 1,500만 합산)
      </td>
    </tr>
    ${excludedMetas.map(buildBucketRowHtml).join('')}
    ${buildSubtotalRow(
      '소계 · 종합과세 미포함 (연금2/퇴직금/ISA)',
      traj.allStats.totalPostRetireGainTaxable > 0
        ? `비과세·퇴직금 원금 우선 소진 후 운용수익 누적 ${fmtCompact(traj.allStats.totalPostRetireGainTaxable)}만 1,500만 한도 합산`
        : '비과세원금(0%)·퇴직금 분리·ISA 비과세 · 크레바스 우선 인출 유리',
      excludedKeys,
      'var(--col-teal)',
      'background:rgba(13,148,136,0.05);'
    )}
    ${buildSubtotalRow(
      '전체 합계 (연금 · ISA 6개 계좌)',
      '클릭하여 6개 계좌 통합 잔고·고갈 타임라인 보기',
      allKeys,
      'var(--text)',
      'background:var(--surface-2);',
      true
    )}
  `;

  const reqOverallTone = reqOverallRate <= 4.5 ? 'var(--col-income)' : (reqOverallRate <= 7.0 ? '#d97706' : 'var(--col-expense)');
  const reqPostTone = reqPostRate <= 4.5 ? 'var(--col-income)' : (reqPostRate <= 7.0 ? '#d97706' : 'var(--col-expense)');
  const postRateSub = reqPostRate === 0
    ? `은퇴자본 ${fmtCompact(simBasePre.retireNetWorth)} (연 ${baseAccRate}% 축적 시)`
    : (effDivYieldPct > 0
      ? (postExDivGap === 0
        ? `배당 연 ${effDivYieldPct.toFixed(1)}%만으로 충당 가능! (자본 ${fmtCompact(simBasePre.retireNetWorth)})`
        : `배당 연 ${effDivYieldPct.toFixed(1)}% + 시세차익 ${postExDivGap.toFixed(1)}% (자본 ${fmtCompact(simBasePre.retireNetWorth)})`)
      : `은퇴시점 자본 ${fmtCompact(simBasePre.retireNetWorth)} (연 ${baseAccRate}% 축적 시)`);

  const prioFlowSummary = traj.priorityOrder.map(k => {
    const m = FIRE_BUCKET_META.find(x => x.key === k);
    const dAge = traj.stats[k] && traj.stats[k].depletedAge;
    return `${cfg.buckets[k].priority}.${m.shortName}${dAge ? `(${dAge}세)` : '(유지)'}`;
  }).join(' → ');

  // AI 은퇴 · 자산 종합 분석 (규칙·수식 기반 즉시 진단 + Gemini 심층 리포트 캐시) (v37.23)
  const fireAiData = buildFireAiContextAndInsights({
    cfg, snap, totalAsset, totalDebt, curNetWorth,
    autoBuckets, dcNps, bucketProj, traj,
    autoRent, effRent, effDivMonthly, effExtraOther, effNpsMonthly,
    reqOverallRate, reqPostRate, effPrivateTaxAnnual, isPrivateOver15M,
    nhiBridge, nhiPost65
  });
  const cachedAiReport = loadCachedFireAiReport();
  const hasGeminiKey = !!(typeof loadGeminiApiConfig === 'function' && (loadGeminiApiConfig().apiKey || '').trim());
  const aiCardsHtml = fireAiData.cards.map(c => `
    <div style="background:var(--surface-2); border:1px solid var(--border); border-left:3px solid ${c.color}; border-radius:10px; padding:10px 12px; display:flex; flex-direction:column; gap:5px;">
      <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; flex-wrap:wrap;">
        <span style="font-size:12px; font-weight:800; color:var(--text);">${c.icon} ${c.title}</span>
        <span style="font-size:10.5px; font-weight:800; padding:1px 7px; border-radius:999px; background:var(--surface); border:1px solid ${c.color}; color:${c.color};">${c.badge}</span>
      </div>
      <ul style="margin:0; padding-left:16px; display:flex; flex-direction:column; gap:4px; font-size:11.5px; line-height:1.5; color:var(--text-muted);">
        ${c.lines.map(l => `<li>${l}</li>`).join('')}
      </ul>
    </div>
  `).join('');

  let geminiReportHtml = '';
  if (_fireAiLoading) {
    geminiReportHtml = `<div style="margin-top:10px; padding:12px; border-radius:10px; background:var(--surface-2); border:1px dashed var(--col-purple); font-size:12px; color:var(--col-purple); font-weight:700; text-align:center;">✨ Gemini가 현재 수입·지출·자산·부채·부동산·연금 데이터를 종합 분석하고 있습니다…</div>`;
  } else if (_fireAiError === 'NO_KEY') {
    geminiReportHtml = `
      <div style="margin-top:10px; padding:10px 12px; border-radius:10px; background:rgba(217,119,6,0.08); border:1px solid rgba(217,119,6,0.35); display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; font-size:11.5px; color:var(--text);">
        <span>⚙ Gemini 심층 코칭을 쓰려면 <strong>설정 › API 설정</strong>에 Gemini API 키를 먼저 등록해 주세요. (위 4개 정량 진단은 API 키 없이도 항상 자동 갱신됩니다)</span>
        <button type="button" class="btn-mini accent" id="fireOpenApiCfgBtn">API 설정 열기</button>
      </div>
    `;
  } else if (_fireAiError) {
    geminiReportHtml = `<div style="margin-top:10px; padding:9px 12px; border-radius:10px; background:rgba(225,29,72,0.08); border:1px solid rgba(225,29,72,0.3); font-size:11.5px; color:var(--col-expense);">⚠ Gemini 분석 오류: ${escapeFireAiHtml(_fireAiError)}</div>`;
  } else if (cachedAiReport && cachedAiReport.text) {
    const dtTxt = typeof formatLocalDateTime === 'function'
      ? formatLocalDateTime(cachedAiReport.generatedAt)
      : String(cachedAiReport.generatedAt || '').slice(0, 16).replace('T', ' ');
    geminiReportHtml = `
      <div style="margin-top:10px; padding:12px 14px; border-radius:10px; background:var(--surface-2); border:1px solid rgba(124,58,237,0.35);">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; flex-wrap:wrap; margin-bottom:6px;">
          <span style="font-size:12px; font-weight:800; color:var(--col-purple);">✨ Gemini 심층 맞춤 리포트 <span style="font-size:10.5px; font-weight:600; color:var(--text-muted);">(${escapeFireAiHtml(cachedAiReport.model || 'Gemini')} · ${dtTxt})</span></span>
          <button type="button" class="btn-mini" id="fireClearAiReportBtn" style="font-size:10px;">리포트 지우기</button>
        </div>
        <div>${renderSimpleFireMarkdown(cachedAiReport.text)}</div>
      </div>
    `;
  }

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
      <div style="width:100%; font-size:11px; color:var(--text-muted); padding-top:5px; border-top:1px dashed var(--border); display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap;">
        <div style="display:flex; gap:10px; flex-wrap:wrap; align-items:center;">
          <span>📊 <strong>내 실적 참고(${snap.expScope === 'self' ? `${snap.primaryUser} 지출` : '전체 지출'} · ${snap.validMonths}개월 중앙값):</strong> 월 저축 <strong style="color:var(--col-income);">${fmtCompact(snap.avgSave)}</strong> (${snap.saveRatePct}%)</span>
          <span>· 월 지출 <strong>${fmtCompact(snap.avgExp)}</strong></span>
          <span>· 평가수익률 <strong style="color:var(--col-asset);">${snap.rawOverallRet >= 0 ? '+' : ''}${snap.rawOverallRet}%</strong></span>
          <span>· 연금/ISA 배당률 <strong style="color:var(--col-purple);">연 ${autoDivStats.weightedCurYield.toFixed(2)}%</strong> (12개월 월 ${fmtCompact(autoDivStats.totalCurMonthlyDiv)})</span>
        </div>
        <div style="display:inline-flex; gap:3px; background:var(--surface-2); padding:2px; border-radius:7px; border:1px solid var(--border); flex-shrink:0;">
          <button type="button" class="btn-mini ${cfg.actualExpScope !== 'all' ? 'accent' : ''}" data-fire-expscope="self" style="padding:2px 7px; font-size:10.5px; border:none;">${snap.primaryUser}만</button>
          <button type="button" class="btn-mini ${cfg.actualExpScope === 'all' ? 'accent' : ''}" data-fire-expscope="all" style="padding:2px 7px; font-size:10.5px; border:none;">전체</button>
        </div>
      </div>
    </div>

    <!-- 상단 핵심 결과 KPI 5칸 -->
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
          <div class="kpi-val" style="color:${bridgeGap >= 0 ? 'var(--col-income)' : '#d97706'};">${fmtCompact(effBridgeMonthlyIn)}원/월</div>
          <div class="kpi-sub">65세+ 월 ${fmtCompact(effPost65MonthlyIn)} · 배당 월 ${fmtCompact(cfg.useAutoDiv ? simReq.bridgeActiveDivMonthly : effDivMonthly)}</div>
        </div>
      </div>
    </div>

    <!-- 세금 · 건보료 리스크 체크 바 -->
    <div style="display:flex; gap:8px; flex-wrap:wrap; margin-bottom:12px;">
      <span class="cat-mgr-count" style="padding:4px 10px; font-size:11.5px; color:${isPrivateOver15M ? 'var(--col-expense)' : 'var(--col-income)'}; border-color:${isPrivateOver15M ? 'var(--col-expense)' : 'var(--col-income)'};">
        ${isPrivateOver15M ? '⚠ 종합과세 포함 연금(퇴직후 운용수익 포함) 연 1,500만 초과' : '✓ 종합과세 포함 연금 저율분리(3.3~5.5%) 구간'} (최대 연 ${fmtCompact(effPrivateTaxAnnual)}${traj.allStats.maxPrivateTaxableAge ? ` · ${traj.allStats.maxPrivateTaxableAge}세` : ''})
      </span>
      <span class="cat-mgr-count" style="padding:4px 10px; font-size:11.5px; color:${simReq.isDivOver20M ? 'var(--col-expense)' : 'var(--col-purple)'}; border-color:${simReq.isDivOver20M ? 'var(--col-expense)' : 'var(--col-purple)'};">
        ${cfg.useAutoDiv
          ? `✓ 연금·ISA 예상 배당 연 ${fmtCompact(bucketProj.totalRetireAnnualDiv)} (가중 연 ${bucketProj.weightedRetireDivYield.toFixed(1)}% · 종소세 제외)`
          : (simReq.isDivOver20M
            ? `⚠ 수동 배당 연 2,000만 초과 (연 ${fmtCompact(effDivMonthly * 12)})`
            : `✓ 수동 배당 연 2,000만 이하 (연 ${fmtCompact(effDivMonthly * 12)})`)}
      </span>
      <span class="cat-mgr-count" style="padding:4px 10px; font-size:11.5px; color:var(--col-asset); border-color:var(--col-asset);">
        DC(푸른씨앗) 은퇴까지 자동적립: 총 ${fmtCompact(dcNps.dcTotalAdd)} (연봉 1/12)
      </span>
      <span class="cat-mgr-count" title="${nhiTooltip}" style="padding:4px 10px; font-size:11.5px; color:var(--col-debt); border-color:var(--col-debt); cursor:help;">
        🏥 연간 예상 건보료(지역): ${cfg.retireAge}~${cfg.npsStartAge - 1}세 연 ${fmtCompact(nhiBridge.annualTotal)} / ${cfg.npsStartAge}세+ 연 ${fmtCompact(nhiPost65.annualTotal)} (월 ${fmtCompact(nhiPost65.monthlyTotal)})
      </span>
      ${effExtraOther > 0 ? `<span class="cat-mgr-count" style="padding:4px 10px; font-size:11.5px; color:var(--col-teal); border-color:var(--col-teal);">기타 월수입: 월 ${fmtCompact(effExtraOther)} (연 ${fmtCompact(effExtraOther * 12)})</span>` : ''}
    </div>

    <!-- 컨트롤 변수 설정 패널 -->
    <div class="tax-salary-bar" style="margin-bottom:12px; flex-direction:column; align-items:stretch; gap:8px;">
      <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap; font-size:12px;">
        <label>현재 <input type="number" id="fireCurAge" min="20" max="80" value="${cfg.curAge}" style="width:46px; padding:3px 5px; border:1px solid var(--border); border-radius:6px; background:var(--surface); color:var(--text);" />세</label>
        <label>은퇴 <input type="number" id="fireRetAge" min="30" max="85" value="${cfg.retireAge}" style="width:46px; padding:3px 5px; border:1px solid var(--border); border-radius:6px; background:var(--surface); color:var(--text);" />세</label>
        <label>수명 <input type="number" id="fireLifeAge" min="65" max="105" value="${cfg.lifeExpectancy}" style="width:46px; padding:3px 5px; border:1px solid var(--border); border-radius:6px; background:var(--surface); color:var(--text);" />세</label>
        <label>26년 연봉 <input type="text" inputmode="numeric" id="fireSal26Inp" value="${fmtNum(cfg.baseSalary2026)}" style="width:105px; padding:3px 6px; text-align:right; border:1px solid var(--border); border-radius:6px; background:var(--surface); color:var(--text);" />원</label>
        <label>연봉상승률 <input type="number" step="0.5" id="fireSalGrowInp" value="${cfg.salaryGrowthPct}" style="width:48px; padding:3px 5px; border:1px solid var(--border); border-radius:6px; background:var(--surface); color:var(--text);" />%</label>
        <label>월 저축 <input type="text" inputmode="numeric" id="fireSaveInp" value="${fmtNum(cfg.monthlySave)}" style="width:94px; padding:3px 6px; text-align:right; border:1px solid var(--border); border-radius:6px; background:var(--surface); color:var(--text);" />원</label>
        <label>은퇴 월생활비 <input type="number" step="10" min="50" id="fireSpendInp" value="${Math.round(cfg.retireMonthlySpend / 10000)}" style="width:62px; padding:3px 6px; text-align:right; border:1px solid var(--border); border-radius:6px; background:var(--surface); color:var(--text); font-weight:700;" />만원</label>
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

        <span style="display:inline-flex; align-items:center; gap:6px; flex-wrap:wrap; padding:3px 8px; border-radius:8px; background:var(--surface-2); border:1px solid var(--border); font-size:11px;">
          <span title="은퇴 첫해 계좌인출 월 ${fmtCompact(bridgePensionMonthly)} (연 ${fmtCompact(bridgePensionMonthly * 12)}) / ${cfg.npsStartAge}세+ 계좌인출+국민연금 월 ${fmtCompact(post65PensionMonthly)} (연 ${fmtCompact(post65PensionMonthly * 12)})" style="font-weight:800; color:var(--col-asset); cursor:help;">연금수입 월 ${fmtCompact(bridgePensionMonthly)}<span style="color:var(--text-muted); font-weight:600;"> (${cfg.npsStartAge}세+ ${fmtCompact(post65PensionMonthly)})</span></span>
          <span style="color:var(--border);">|</span>
          <span title="${nhiTooltip}" style="font-weight:800; color:var(--col-expense); cursor:help;">연간 예상 건보료 연 ${fmtCompact(nhiBridge.annualTotal)}<span style="color:var(--text-muted); font-weight:600;"> (${cfg.npsStartAge}세+ ${fmtCompact(nhiPost65.annualTotal)})</span></span>
        </span>

        <button type="button" class="btn-mini accent" id="fireApplyBtn" style="margin-left:auto;">역산 · 적용</button>
      </div>
    </div>

    <!-- 생애 곡선 (토글: 순자산 곡선 / 계좌별 잔고·출금 곡선) (v37.20) -->
    <div style="background:var(--surface); border:1px solid var(--border); border-radius:12px; padding:14px 16px; margin-bottom:12px;">
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:6px;">
        <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
          <span style="font-size:13px; font-weight:800; color:var(--text);">
            ${isBucketsChart
              ? `■ 계좌별 잔고 · 수입(출금+국민연금) 곡선 (${cfg.curAge}세 → ${cfg.retireAge}세 은퇴 → ${cfg.lifeExpectancy}세)`
              : `■ 생애 순자산 곡선 (${cfg.curAge}세 → ${cfg.retireAge}세 은퇴 → ${cfg.lifeExpectancy}세)`}
          </span>
          <div style="display:inline-flex; gap:4px; background:var(--surface-2); padding:2px; border-radius:8px; border:1px solid var(--border);">
            <button type="button" class="btn-mini ${!isBucketsChart ? 'accent' : ''}" data-fire-chartmode="networth" style="padding:3px 8px; font-size:11px; border:none;">순자산</button>
            <button type="button" class="btn-mini ${isBucketsChart ? 'accent' : ''}" data-fire-chartmode="buckets" style="padding:3px 8px; font-size:11px; border:none;">계좌별 잔고·출금</button>
          </div>
        </div>
        <span style="font-size:11px; font-weight:700; display:flex; gap:10px; flex-wrap:wrap;">
          ${lifeChartLegendHtml}
        </span>
      </div>
      <svg viewBox="0 0 ${w} ${h}" style="width:100%; height:${isBucketsChart ? '235px' : '220px'}; display:block;">
        ${lifeChartSvgInner}
      </svg>
      ${lifeChartSubFooterHtml}
    </div>

    <!-- 세분화 연금 · ISA 계좌별 종합과세 구분 · 출금 우선순위 · 고갈 추이 테이블 (접기/펼치기 지원 v37.23) -->
    <div style="background:var(--surface); border:1px solid var(--border); border-radius:12px; padding:12px 14px; margin-bottom:12px;">
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; ${cfg.bucketsCollapsed ? '' : 'margin-bottom:8px;'}">
        <div style="display:flex; align-items:flex-start; gap:8px; flex-wrap:wrap;">
          <button type="button" class="btn-mini" id="fireToggleBucketsCollapseBtn" style="padding:3px 8px; font-size:11px; font-weight:800;">
            ${cfg.bucketsCollapsed ? '▸ 펼치기' : '▾ 접기'}
          </button>
          <div>
            <span style="font-size:13px; font-weight:800; color:var(--text);">■ 세분화 연금 · ISA 계좌별 운용 · 종합과세 구분 · 출금 우선순위</span>
            <div style="font-size:11px; color:var(--text-muted); margin-top:2px;">
              ${cfg.bucketsCollapsed
                ? `현재 <strong style="color:var(--text);">${fmtCompact(totalBucketCur)}</strong> → ${cfg.retireAge}세 <strong style="color:var(--col-asset);">${fmtCompact(bucketProj.totalProjBuckets)}</strong> · 순서: <strong style="color:var(--col-asset);">${prioFlowSummary}</strong>`
                : `계좌명을 클릭하면 <strong>미래 잔고·고갈 그래프</strong>가 열립니다 · 순서: <strong style="color:var(--col-asset);">${prioFlowSummary}</strong>`}
            </div>
          </div>
        </div>
        <div style="display:flex; align-items:center; gap:5px; flex-wrap:wrap;">
          <button type="button" class="btn-mini ${cfg.drawMode === 'priority' ? 'accent' : ''}" data-fire-drawmode="priority" title="은퇴 생활비 부족분을 우선순위 1→6순위 계좌 순서대로 소진">우선순위 순차인출</button>
          <button type="button" class="btn-mini ${cfg.drawMode === 'rate' ? 'accent' : ''}" data-fire-drawmode="rate" title="각 계좌 은퇴잔액 × 연 출금률만큼 정액 인출">계좌별 정액출금</button>
          <button type="button" class="btn-mini" id="fireOpenAllTrendBtn">📈 전체 잔고추이</button>
          <span style="display:${cfg.bucketsCollapsed ? 'none' : 'inline-flex'}; gap:5px; flex-wrap:wrap;">
            <button type="button" class="btn-mini" id="fireResetActualDivBtn">실적 배당률</button>
            <button type="button" class="btn-mini" id="fireMatchDrawToDivBtn">배당→출금</button>
            <button type="button" class="btn-mini accent" id="fireApplySuggestedRatesBtn">권장수익률 적용</button>
          </span>
        </div>
      </div>
      <div id="fireBucketsTableWrap" style="overflow-x:auto; display:${cfg.bucketsCollapsed ? 'none' : 'block'};">
        <table class="detail-table" style="width:100%; min-width:780px;">
          <thead>
            <tr>
              <th style="text-align:center;">우선순위</th>
              <th>계좌 구분 (클릭: 잔고추이)</th>
              <th style="text-align:right;">현재 잔액</th>
              <th style="text-align:center;">연 추가납입</th>
              <th style="text-align:center;">목표수익률</th>
              <th style="text-align:right;">${cfg.retireAge}세 예상 / 고갈</th>
              <th style="text-align:center;">배당률(실적)</th>
              <th style="text-align:center;">연 출금률</th>
              <th style="text-align:center;">개시 나이</th>
              <th style="text-align:right;">예상 수령(배당)</th>
            </tr>
          </thead>
          <tbody>${tableBodyHtml}</tbody>
        </table>
      </div>
    </div>

    <!-- AI 은퇴 · 자산 종합 분석 & 실행 플랜 카드 (v37.23) -->
    <div style="background:var(--surface); border:1px solid var(--border); border-left:3.5px solid var(--col-purple); border-radius:12px; padding:13px 15px;">
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:10px;">
        <div>
          <span style="font-size:13.5px; font-weight:800; color:var(--text);">🤖 AI 은퇴 · 자산 종합 분석 & 실행 플랜</span>
          <div style="font-size:11px; color:var(--text-muted); margin-top:2px;">
            현재 수입·지출·자산·부채·부동산·연금 현황과 은퇴 세팅을 종합 역산해 <strong>지금 해야 할 일</strong>을 제안합니다.
          </div>
        </div>
        <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
          <button type="button" class="btn-mini accent" id="fireRunGeminiAiBtn" ${_fireAiLoading ? 'disabled' : ''} style="background:var(--col-purple); border-color:var(--col-purple); color:#fff; font-weight:800;">
            ${_fireAiLoading ? '✨ 분석 중…' : (cachedAiReport && cachedAiReport.text ? '✨ Gemini 재분석' : (hasGeminiKey ? '✨ Gemini 심층 AI 분석' : '✨ Gemini 심층 분석 (API 키 연동)'))}
          </button>
        </div>
      </div>

      <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(290px, 1fr)); gap:9px;">
        ${aiCardsHtml}
      </div>

      ${geminiReportHtml}
    </div>
  `;

  // Bind presets
  container.querySelectorAll('[data-fire-preset]').forEach(btn => {
    btn.addEventListener('click', () => applyFirePreset(btn.dataset.firePreset));
  });

  // Bind actual expense scope toggle (본인만 / 전체) (v37.24)
  container.querySelectorAll('[data-fire-expscope]').forEach(btn => {
    btn.addEventListener('click', () => {
      const nextScope = btn.dataset.fireExpscope === 'all' ? 'all' : 'self';
      if (cfg.actualExpScope === nextScope) return;
      cfg.actualExpScope = nextScope;
      state.fireSimConfig = cfg;
      if (typeof saveState === 'function') saveState();
      renderGoalRetirementTab();
      if (typeof showToast === 'function') {
        showToast(nextScope === 'self'
          ? `실적·AI 분석 지출 기준을 '${snap.primaryUser} 지출만'으로 변경했습니다.`
          : '실적·AI 분석 지출 기준을 전체 지출(기타 포함)로 변경했습니다.');
      }
    });
  });

  // Bind collapsible buckets table toggle (v37.23)
  const collapseBtn = document.getElementById('fireToggleBucketsCollapseBtn');
  if (collapseBtn) {
    collapseBtn.addEventListener('click', () => {
      cfg.bucketsCollapsed = !cfg.bucketsCollapsed;
      state.fireSimConfig = cfg;
      if (typeof saveState === 'function') saveState();
      renderGoalRetirementTab();
    });
  }

  // Bind Gemini AI deep analysis button (v37.23)
  const runAiBtn = document.getElementById('fireRunGeminiAiBtn');
  if (runAiBtn) {
    runAiBtn.addEventListener('click', () => runFireGeminiDeepAnalysis(fireAiData.aiPayloadSummary));
  }
  const clearAiBtn = document.getElementById('fireClearAiReportBtn');
  if (clearAiBtn) {
    clearAiBtn.addEventListener('click', () => {
      try { localStorage.removeItem(FIRE_AI_REPORT_STORAGE_KEY); } catch (e) {}
      _fireAiError = '';
      renderGoalRetirementTab();
    });
  }
  const openApiBtn = document.getElementById('fireOpenApiCfgBtn');
  if (openApiBtn) {
    openApiBtn.addEventListener('click', () => {
      const target = document.getElementById('openApiSettingsBtn');
      if (target) target.click();
    });
  }

  // Bind life chart mode toggle (순자산 / 계좌별 잔고·출금) (v37.20)
  container.querySelectorAll('[data-fire-chartmode]').forEach(btn => {
    btn.addEventListener('click', () => {
      const nextChartMode = btn.dataset.fireChartmode === 'buckets' ? 'buckets' : 'networth';
      if (cfg.lifeChartMode === nextChartMode) return;
      cfg.lifeChartMode = nextChartMode;
      state.fireSimConfig = cfg;
      if (typeof saveState === 'function') saveState();
      renderGoalRetirementTab();
    });
  });

  // Bind multi-select account filter chips inside buckets chart (v37.21)
  container.querySelectorAll('[data-fire-chart-focus]').forEach(btn => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.fireChartFocus || 'all';
      if (target === 'all') {
        _fireChartSelectedKeys = [];
      } else if (FIRE_BUCKET_KEYS.includes(target)) {
        const cur = (_fireChartSelectedKeys || []).filter(k => FIRE_BUCKET_KEYS.includes(k));
        if (cur.length === 0) {
          _fireChartSelectedKeys = [target];
        } else if (cur.includes(target)) {
          _fireChartSelectedKeys = cur.filter(k => k !== target);
        } else {
          const next = [...cur, target];
          _fireChartSelectedKeys = next.length >= FIRE_BUCKET_KEYS.length ? [] : next;
        }
      }
      renderGoalRetirementTab();
    });
  });

  // Bind compare vs sum view toggle inside buckets chart
  container.querySelectorAll('[data-fire-chart-style]').forEach(btn => {
    btn.addEventListener('click', () => {
      const nextStyle = btn.dataset.fireChartStyle === 'sum' ? 'sum' : 'compare';
      if (_fireChartViewStyle === nextStyle) return;
      _fireChartViewStyle = nextStyle;
      renderGoalRetirementTab();
    });
  });

  // Bind National Pension income bar toggle
  const npsToggleBtn = document.getElementById('fireToggleChartNpsBtn');
  if (npsToggleBtn) {
    npsToggleBtn.addEventListener('click', () => {
      cfg.showNpsInChart = !(cfg.showNpsInChart !== false);
      state.fireSimConfig = cfg;
      if (typeof saveState === 'function') saveState();
      renderGoalRetirementTab();
    });
  }

  // Bind draw mode toggle
  container.querySelectorAll('[data-fire-drawmode]').forEach(btn => {
    btn.addEventListener('click', () => {
      const nextMode = btn.dataset.fireDrawmode === 'rate' ? 'rate' : 'priority';
      if (cfg.drawMode === nextMode) return;
      cfg.drawMode = nextMode;
      state.fireSimConfig = cfg;
      if (typeof saveState === 'function') saveState();
      renderGoalRetirementTab();
      if (typeof showToast === 'function') {
        showToast(nextMode === 'priority'
          ? '출금 우선순위 순차인출 모드로 전환했습니다.'
          : '계좌별 출금률 정액인출 모드로 전환했습니다.');
      }
    });
  });

  // Bind account name click -> open balance/depletion modal
  container.querySelectorAll('[data-fb-open-modal]').forEach(el => {
    el.addEventListener('click', () => openFireBucketTrendModal(el.dataset.fbOpenModal));
  });
  const openAllBtn = document.getElementById('fireOpenAllTrendBtn');
  if (openAllBtn) openAllBtn.addEventListener('click', () => openFireBucketTrendModal('all'));

  // Bind priority dropdown swap (instant save + re-render)
  container.querySelectorAll('[data-fb-prio]').forEach(sel => {
    sel.addEventListener('change', () => {
      const targetKey = sel.dataset.fbPrio;
      const newPrio = Math.max(1, Math.min(6, Number(sel.value) || 1));
      const oldPrio = cfg.buckets[targetKey].priority;
      if (newPrio === oldPrio) return;
      const otherKey = Object.keys(cfg.buckets).find(k => k !== targetKey && cfg.buckets[k].priority === newPrio);
      cfg.buckets[targetKey].priority = newPrio;
      if (otherKey) cfg.buckets[otherKey].priority = oldPrio;
      normalizeBucketPriorities(cfg.buckets);
      state.fireSimConfig = cfg;
      if (typeof saveState === 'function') saveState();
      renderGoalRetirementTab();
      const metaObj = FIRE_BUCKET_META.find(x => x.key === targetKey);
      if (typeof showToast === 'function' && metaObj) {
        showToast(`${metaObj.shortName} 출금 우선순위를 ${newPrio}순위로 변경했습니다.`);
      }
    });
  });

  // Comma formatting
  ['fireSal26Inp', 'fireSaveInp', 'fireRentInp', 'fireDivInp', 'fireOtherInp', 'fireNpsInp'].forEach(id => {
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

  const resetNonTaxPrinBtn = document.getElementById('fireResetNonTaxPrinBtn');
  if (resetNonTaxPrinBtn) {
    resetNonTaxPrinBtn.addEventListener('click', () => {
      cfg.penSavNonTaxPrincipalManual = null;
      state.fireSimConfig = cfg;
      if (typeof saveState === 'function') saveState();
      renderGoalRetirementTab();
      if (typeof showToast === 'function') showToast(`연금저축(세액공제 제외) 원금을 자동 집계(${fmtCompact(autoBuckets.nonTaxPrincipalAuto)})로 복원했습니다.`);
    });
  }

  const resetDivBtn = document.getElementById('fireResetActualDivBtn');
  if (resetDivBtn) {
    resetDivBtn.addEventListener('click', () => {
      FIRE_BUCKET_KEYS.forEach(k => {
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
      FIRE_BUCKET_KEYS.forEach(k => {
        if (cfg.buckets[k] && bucketProj.effDivRateByBucket[k] > 0) {
          cfg.buckets[k].drawRate = Number(bucketProj.effDivRateByBucket[k].toFixed(1));
        }
      });
      state.fireSimConfig = cfg;
      if (typeof saveState === 'function') saveState();
      renderGoalRetirementTab();
      if (typeof showToast === 'function') showToast('배당이 있는 계좌의 연 출금률을 배당률에 맞췄습니다.');
    });
  }

  const applySuggBtn = document.getElementById('fireApplySuggestedRatesBtn');
  if (applySuggBtn) {
    applySuggBtn.addEventListener('click', () => {
      FIRE_BUCKET_KEYS.forEach(k => {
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
      FIRE_BUCKET_KEYS.forEach(k => {
        const addEl = container.querySelector(`[data-fb-add="${k}"]`);
        const rEl = container.querySelector(`[data-fb-rate="${k}"]`);
        const drEl = container.querySelector(`[data-fb-divrate="${k}"]`);
        const dEl = container.querySelector(`[data-fb-draw="${k}"]`);
        const aEl = container.querySelector(`[data-fb-age="${k}"]`);
        const pEl = container.querySelector(`[data-fb-prio="${k}"]`);
        const actualY = (autoDivStats.byBucket[k] && autoDivStats.byBucket[k].yieldPct) || 0;
        const prevWasManual = cfg.buckets[k] && cfg.buckets[k].divRate !== null && cfg.buckets[k].divRate !== undefined;
        const inpDivR = drEl ? Math.max(0, Math.min(25, Number(drEl.value) || 0)) : actualY;
        const keepAutoDivR = !prevWasManual && Math.abs(inpDivR - Number(actualY.toFixed(1))) < 0.05;
        nextBuckets[k] = {
          annualAdd: k === 'dcSeed' ? 0 : Math.max(0, Math.round((Number(addEl && addEl.value) || 0) * 10000)),
          rate: Math.max(0, Math.min(20, Number(rEl && rEl.value) || 0)),
          divRate: keepAutoDivR ? null : Number(inpDivR.toFixed(2)),
          drawRate: Math.max(0, Math.min(30, Number(dEl && dEl.value) || 0)),
          startAge: Math.max(55, Math.min(75, Number(aEl && aEl.value) || 55)),
          priority: Math.max(1, Math.min(6, Number(pEl && pEl.value) || (cfg.buckets[k] && cfg.buckets[k].priority) || FIRE_DEFAULT_PRIORITIES[k]))
        };
      });
      normalizeBucketPriorities(nextBuckets);
      const nonTaxPrinEl = document.getElementById('fireNonTaxPrinInp');
      let nextNonTaxPrinManual = cfg.penSavNonTaxPrincipalManual;
      if (nonTaxPrinEl) {
        const rawP = String(nonTaxPrinEl.value || '').trim();
        if (rawP === '') {
          nextNonTaxPrinManual = null;
        } else {
          const inpKrw = Math.max(0, Math.round((Number(rawP) || 0) * 10000));
          const autoManKrw = Math.round((autoBuckets.nonTaxPrincipalAuto || 0) / 10000) * 10000;
          if (cfg.penSavNonTaxPrincipalManual === null && Math.abs(inpKrw - autoManKrw) < 50000) {
            nextNonTaxPrinManual = null;
          } else {
            nextNonTaxPrinManual = inpKrw;
          }
        }
      }
      const useAutoDivNext = !!(autoDivChk && autoDivChk.checked);
      const nextManualDiv = useAutoDivNext
        ? cfg.extraMonthlyDiv
        : Math.max(0, parseNum(divInp ? divInp.value : 0));
      state.fireSimConfig = {
        ...cfg,
        penSavNonTaxPrincipalManual: nextNonTaxPrinManual,
        preset: 'custom',
        curAge: Math.max(20, Math.min(80, Number(document.getElementById('fireCurAge').value) || 43)),
        retireAge: Math.max(30, Math.min(85, Number(document.getElementById('fireRetAge').value) || 55)),
        lifeExpectancy: Math.max(65, Math.min(105, Number(document.getElementById('fireLifeAge').value) || 90)),
        baseSalary2026: Math.max(10000000, parseNum(document.getElementById('fireSal26Inp').value)),
        salaryGrowthPct: Math.max(0, Math.min(15, Number(document.getElementById('fireSalGrowInp').value) || 0)),
        monthlySave: Math.max(0, parseNum(document.getElementById('fireSaveInp').value)),
        retireMonthlySpend: Math.max(500000, Math.round((Number(parseNum(document.getElementById('fireSpendInp').value)) || 0) * 10000)),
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
      if (typeof showToast === 'function') showToast('은퇴 역산 · 계좌별 출금 우선순위 시뮬레이션이 갱신되었습니다.');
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
