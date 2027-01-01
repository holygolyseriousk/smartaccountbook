/* js/15-fire-insights.js — #2 목표·은퇴·연금/ISA 역산 시뮬레이터(2단 통합차트: 잔고·양방향 현금흐름(+)/세금·건보료(-) · 혼합 절세인출 1,500만 잔액비례 분산 · 120% 한도 체크) & #3 대시보드 인사이트 (v38.05) */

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

/* ---- 부동산 · 보증금 연동 및 순수 금융자산 헬퍼 (v37.25) ---- */
function calcAmortizedMonthlyPayment(principal, annualRatePct, years) {
  const p = Math.max(0, Number(principal) || 0);
  const yrs = Math.max(1, Number(years) || 30);
  if (p <= 0) return 0;
  const n = Math.round(yrs * 12);
  const rM = (Math.max(0, Number(annualRatePct) || 0) / 100) / 12;
  if (rM <= 0) return Math.round(p / n);
  return Math.round(p * (rM * Math.pow(1 + rM, n)) / (Math.pow(1 + rM, n) - 1));
}

function calcRentalIncomeTaxAnnual(grossAnnualRent, taxMode, bizReg, isRetired) {
  const gross = Math.max(0, Number(grossAnnualRent) || 0);
  const expRate = bizReg === 'reg' ? 0.60 : 0.50;
  const isOver20M = gross > 20000000;
  if (gross <= 0 || taxMode !== 'taxable') {
    return { tax: 0, netAnnual: gross, expenseRate: expRate, basicDed: 0, taxable: 0, isOver20M };
  }
  const basicDed = isRetired ? (bizReg === 'reg' ? 4000000 : 2000000) : 0;
  const taxable = Math.max(0, gross * (1 - expRate) - basicDed);
  const tax = Math.round(taxable * 0.154); // 14% + 지방소득세 1.4% (2,000만 이하 분리과세 간이 산정)
  return {
    tax,
    netAnnual: Math.max(0, gross - tax),
    expenseRate: expRate,
    basicDed,
    taxable: Math.round(taxable),
    isOver20M
  };
}

function getRealEstateLinkSnapshot() {
  const curY = Number(state.currentYear) || new Date().getFullYear();
  const curM = Number(state.currentMonth) || (new Date().getMonth() + 1);
  const curD = Number(state.currentDay) || 28;
  const pad2 = (n) => String(n).padStart(2, '0');
  const refDate = `${curY}-${pad2(curM)}-${pad2(curD)}`;

  const reGrp = (state.assetDetails || []).find(g => g.type === 'realestate' || g.catId === 'ast_re');
  const reItems = (reGrp && Array.isArray(reGrp.items))
    ? reGrp.items.filter(it => it && !it.isDisposed)
    : [];
  const reMarketVal = Math.round(reItems.reduce((s, it) => s + Math.max(0, Number(it.currentValue) || 0), 0));
  const fallbackItemDep = Math.round(reItems.reduce((s, it) => s + Math.max(0, Number(it.deposit) || 0), 0));
  const propNames = reItems.map(it => it.name || it.complexName || '보유 부동산').filter(Boolean);

  const liveLeases = (state.leaseContracts || []).filter(l => l && (l.status === 'active' || l.status === 'renewed'));
  const currentLeases = liveLeases.filter(l => l.startDate && l.endDate && l.startDate <= refDate && refDate <= l.endDate);
  const scheduledLeases = liveLeases
    .filter(l => l.startDate && l.startDate > refDate)
    .sort((a, b) => String(b.endDate || '').localeCompare(String(a.endDate || '')));

  // 부동산별 대표 계약 산정 (예정 계약이 있으면 예정 우선, 없으면 현행 계약, 없으면 assetDetails.deposit)
  let baseDeposit = 0;
  let currentDeposit = 0;
  let scheduledDeposit = 0;
  let baseMonthlyRent = 0;
  let latestEndDate = '';
  let latestStartDate = '';
  let hasScheduled = false;
  let detectedConvRate = 0;

  if (reItems.length > 0) {
    reItems.forEach(it => {
      const pName = it.name || it.complexName || '';
      const pLeases = liveLeases.filter(l => !pName || l.propertyName === pName);
      const pCur = pLeases.find(l => l.startDate && l.endDate && l.startDate <= refDate && refDate <= l.endDate)
        || pLeases.find(l => l.status === 'renewed')
        || null;
      const pSched = pLeases
        .filter(l => l.startDate && l.startDate > refDate)
        .sort((a, b) => String(b.endDate || '').localeCompare(String(a.endDate || '')))[0] || null;
      const pActive = pLeases
        .filter(l => l.status === 'active')
        .sort((a, b) => String(b.endDate || '').localeCompare(String(a.endDate || '')))[0] || null;

      if (pCur) {
        currentDeposit += Math.max(0, Number(pCur.deposit) || 0);
      } else {
        currentDeposit += Math.max(0, Number(it.deposit) || 0);
      }

      if (pSched) {
        hasScheduled = true;
        scheduledDeposit += Math.max(0, Number(pSched.deposit) || 0);
        baseDeposit += Math.max(0, Number(pSched.deposit) || 0);
        if (!latestEndDate || String(pSched.endDate || '') > latestEndDate) latestEndDate = String(pSched.endDate || '');
        if (!latestStartDate || String(pSched.startDate || '') > latestStartDate) latestStartDate = String(pSched.startDate || '');
        if (!detectedConvRate && Number(pSched.conversionRate) > 0) detectedConvRate = Number(pSched.conversionRate);
        if (pSched.rentCycle !== 'lump_sum') {
          baseMonthlyRent += (typeof calcLeaseBillingAmounts === 'function' ? Number(calcLeaseBillingAmounts(pSched).totalRent) : Number(pSched.monthlyRent)) || 0;
        }
      } else if (pCur) {
        baseDeposit += Math.max(0, Number(pCur.deposit) || 0);
        if (!latestEndDate || String(pCur.endDate || '') > latestEndDate) latestEndDate = String(pCur.endDate || '');
        if (!latestStartDate || String(pCur.startDate || '') > latestStartDate) latestStartDate = String(pCur.startDate || '');
        if (!detectedConvRate && Number(pCur.conversionRate) > 0) detectedConvRate = Number(pCur.conversionRate);
        if (pCur.rentCycle !== 'lump_sum') {
          baseMonthlyRent += (typeof calcLeaseBillingAmounts === 'function' ? Number(calcLeaseBillingAmounts(pCur).totalRent) : Number(pCur.monthlyRent)) || 0;
        }
      } else if (pActive) {
        baseDeposit += Math.max(0, Number(pActive.deposit) || 0);
        if (!latestEndDate || String(pActive.endDate || '') > latestEndDate) latestEndDate = String(pActive.endDate || '');
        if (!latestStartDate || String(pActive.startDate || '') > latestStartDate) latestStartDate = String(pActive.startDate || '');
        if (!detectedConvRate && Number(pActive.conversionRate) > 0) detectedConvRate = Number(pActive.conversionRate);
        if (pActive.rentCycle !== 'lump_sum') {
          baseMonthlyRent += (typeof calcLeaseBillingAmounts === 'function' ? Number(calcLeaseBillingAmounts(pActive).totalRent) : Number(pActive.monthlyRent)) || 0;
        }
      } else {
        baseDeposit += Math.max(0, Number(it.deposit) || 0);
        baseMonthlyRent += Math.max(0, Number(it.monthlyRent) || 0);
      }
    });
  } else if (liveLeases.length > 0) {
    const pick = scheduledLeases[0] || currentLeases[0] || liveLeases[0];
    hasScheduled = scheduledLeases.length > 0;
    baseDeposit = Math.max(0, Number(pick.deposit) || 0);
    currentDeposit = Math.max(0, Number((currentLeases[0] || pick).deposit) || 0);
    scheduledDeposit = scheduledLeases.length > 0 ? baseDeposit : 0;
    latestEndDate = String(pick.endDate || '');
    latestStartDate = String(pick.startDate || '');
    detectedConvRate = Number(pick.conversionRate) || 0;
  }

  const baseEndYear = latestEndDate ? (Number(latestEndDate.slice(0, 4)) || 0) : 0;
  const globalConvRate = Number(state.rentConversionRate) > 0 ? Number(state.rentConversionRate) : 4.5;
  const defaultConvRate = detectedConvRate > 0 ? detectedConvRate : globalConvRate;

  return {
    hasProperty: reItems.length > 0 && reMarketVal > 0,
    propertyCount: reItems.length,
    propertyLabel: propNames.length === 1 ? propNames[0] : (propNames.length > 1 ? `${propNames[0]} 외 ${propNames.length - 1}건` : '보유 부동산'),
    refDate,
    baseYear: curY,
    reMarketVal,
    currentDeposit: Math.round(currentDeposit || fallbackItemDep),
    scheduledDeposit: Math.round(scheduledDeposit),
    baseDeposit: Math.round(baseDeposit || fallbackItemDep),
    baseMonthlyRent: Math.round(baseMonthlyRent),
    hasScheduled,
    latestStartDate,
    latestEndDate,
    baseEndYear,
    defaultConvRate,
    globalConvRate
  };
}

function projectReDepositAtCalYear(reSnap, reLink, targetCalYear) {
  const baseDep = (reLink && reLink.depositManual !== null && reLink.depositManual !== undefined)
    ? Math.max(0, Number(reLink.depositManual) || 0)
    : Math.max(0, Number(reSnap && reSnap.baseDeposit) || 0);
  if (baseDep <= 0) return { deposit: 0, renewals: 0 };
  const escPct = Math.max(0, Number(reLink && reLink.depositEscalationPct !== undefined ? reLink.depositEscalationPct : 5.0) || 0);
  const baseEndYear = Number(reSnap && reSnap.baseEndYear) || 0;
  const baseYear = Number(reSnap && reSnap.baseYear) || (new Date().getFullYear());
  let renewals = 0;
  if (baseEndYear > 0) {
    renewals = targetCalYear >= baseEndYear ? Math.floor((targetCalYear - baseEndYear) / 2) + 1 : 0;
  } else {
    renewals = Math.floor(Math.max(0, targetCalYear - baseYear) / 2);
  }
  const deposit = Math.round(baseDep * Math.pow(1 + escPct / 100, renewals));
  return { deposit, renewals };
}

// 미계약 미래 보증금 증액분(예상 증액보증금) 별도 누적 계산 (v37.26)
// - 기본 운용수익률 = 전월세전환율의 절반 (수동 입력 시 수동값 사용)
// - 비연금 잔고(npBal)에 무작정 합산하지 않고 별도 버킷으로 추적하여 표기/충당 토글 지원
function getEffectiveDepReserveRatePct(reLink, reSnap) {
  const rl = reLink || {};
  const convR = Math.max(0.5, Math.min(15, Number(rl.convRatePct) || (reSnap && reSnap.defaultConvRate) || 4.5));
  const isManual = rl.depReserveRateManual !== undefined && rl.depReserveRateManual !== null && rl.depReserveRateManual !== '' && !Number.isNaN(Number(rl.depReserveRateManual));
  const ratePct = isManual
    ? Math.max(0, Math.min(15, Number(rl.depReserveRateManual)))
    : Number((convR * 0.5).toFixed(2));
  return { ratePct, isManual, autoHalfRate: Number((convR * 0.5).toFixed(2)), convRatePct: convR };
}

function calcDepositIncreaseReserveAtCalYear(reSnap, reLink, targetCalYear) {
  const rl = reLink || {};
  const isDepManual = rl.depositManual !== null && rl.depositManual !== undefined;
  const baseDep = isDepManual
    ? Math.max(0, Number(rl.depositManual) || 0)
    : Math.max(0, Number(reSnap && reSnap.baseDeposit) || 0);
  const escPct = Math.max(0, Number(rl.depositEscalationPct !== undefined ? rl.depositEscalationPct : 5.0) || 0);
  const baseEndYear = Number(reSnap && reSnap.baseEndYear) || 0;
  const baseYear = Number(reSnap && reSnap.baseYear) || (new Date().getFullYear());
  const rateInfo = getEffectiveDepReserveRatePct(rl, reSnap);
  const rAnn = rateInfo.ratePct / 100;

  let prevDep = baseDep;
  let principal = 0;
  let bal = 0;
  let renewals = 0;
  const events = [];

  if (baseDep > 0 && targetCalYear > baseYear) {
    for (let yr = baseYear + 1; yr <= targetCalYear; yr++) {
      bal = bal * (1 + rAnn);
      let isRenewalYr = false;
      let k = 0;
      if (baseEndYear > 0) {
        if (yr >= baseEndYear && (yr - baseEndYear) % 2 === 0) {
          isRenewalYr = true;
          k = Math.floor((yr - baseEndYear) / 2) + 1;
        }
      } else if ((yr - baseYear) % 2 === 0) {
        isRenewalYr = true;
        k = Math.floor((yr - baseYear) / 2);
      }
      if (isRenewalYr && k >= 1) {
        const newDep = Math.round(baseDep * Math.pow(1 + escPct / 100, k));
        const inc = Math.max(0, newDep - prevDep);
        prevDep = newDep;
        renewals = k;
        principal += inc;
        bal += inc;
        if (inc > 0) {
          events.push({ calYear: yr, k, newDeposit: newDep, inc, cumBal: Math.round(bal) });
        }
      }
    }
  }

  const total = Math.round(bal);
  const interest = Math.max(0, total - principal);

  // 계약완료 예정 증액분 참고치 (예: 2026-12 기준 2027-01-25 9.00억 → 9.45억 = +4,500만)
  const schedDiff = (!isDepManual && reSnap && reSnap.hasScheduled && reSnap.scheduledDeposit > reSnap.currentDeposit)
    ? Math.round(reSnap.scheduledDeposit - reSnap.currentDeposit)
    : 0;
  const schedStartYear = (reSnap && reSnap.latestStartDate) ? (Number(String(reSnap.latestStartDate).slice(0, 4)) || baseYear + 1) : baseYear + 1;
  const schedYears = Math.max(0, targetCalYear - schedStartYear);
  const schedDiffFv = schedDiff > 0 ? Math.round(schedDiff * Math.pow(1 + rAnn, schedYears)) : 0;

  return {
    baseDeposit: baseDep,
    targetDeposit: prevDep,
    renewals,
    ratePct: rateInfo.ratePct,
    isAutoRate: !rateInfo.isManual,
    autoHalfRate: rateInfo.autoHalfRate,
    convRatePct: rateInfo.convRatePct,
    principal: Math.round(principal),
    interest: Math.round(interest),
    total,
    events,
    schedDiff,
    schedStartYear,
    schedDiffFv
  };
}

// 실거주 입주 시점별 저축 배분 역산 (v37.27)
// - 계약 만기(2년 주기) 및 은퇴 시점별로 예상 보증금·스트레스 DSR 40% 한도·필요 저축액·연금(세액공제) vs 비연금·ISA 권장 배분을 계산
function buildMoveInSavingsPlan(cfg, reSnap, liqAssets, rl) {
  const baseYear = Number(reSnap && reSnap.baseYear) || (Number(state.currentYear) || new Date().getFullYear());
  const curAge = Number(cfg.curAge) || 43;
  const retireAge = Number(cfg.retireAge) || 55;
  const actionAge = Math.max(curAge, Math.min(cfg.lifeExpectancy || 90, Number(rl.actionAge) || retireAge));
  const useIsa = rl.fundingOrder === 'nonpen_then_isa';
  const useDepRes = !!rl.useDepReserve;
  const allocRatePct = Math.max(0, Math.min(15, rl.allocReturnRatePct !== undefined ? Number(rl.allocReturnRatePct) : 4.0));
  const bufferAmt = Math.max(0, Number(rl.allocBufferAmt !== undefined ? rl.allocBufferAmt : 30000000) || 0);
  const loanMode = (rl.allocGoalLoanMode === 'zero_loan' || rl.allocGoalLoanMode === 'custom') ? rl.allocGoalLoanMode : 'dsr_max';
  const customLoanCap = Math.max(0, Number(rl.allocCustomLoanCap !== undefined ? rl.allocCustomLoanCap : 300000000) || 0);
  const loanRatePct = Math.max(0.5, Math.min(15, Number(rl.loanRatePct) || 4.0));
  const loanYears = Math.max(5, Math.min(40, Number(rl.loanYears) || 30));
  const salGrowthPct = Math.max(0, Math.min(15, Number(cfg.salaryGrowthPct) || 0));
  const monthlySave = Math.max(0, Number(cfg.monthlySave) || 0);
  const taxCreditCapM = 750000; // 연 900만 (연금저축1 600만 + 일반 IRP 300만)

  const npStart = Math.max(0, (Number(liqAssets && liqAssets.nonPenGross) || 0) - (Number(liqAssets && liqAssets.nonDepositDebt) || 0));
  const isaStart = Math.max(0, Number(liqAssets && liqAssets.isaCur) || 0);
  const poolStart = npStart + (useIsa ? isaStart : 0);

  const isaAddAnnCur = Math.max(0, Number(cfg.buckets && cfg.buckets.isa && cfg.buckets.isa.annualAdd) || 0);
  const penPersAddAnnCur = ['genIrp', 'penSav', 'penSavNonTax', 'sevIrp'].reduce((s, k) => {
    return s + Math.max(0, Number(cfg.buckets && cfg.buckets[k] && cfg.buckets[k].annualAdd) || 0);
  }, 0);
  const curNpSaveM = Math.max(0, monthlySave - (isaAddAnnCur + penPersAddAnnCur) / 12);
  const curPoolAddM = curNpSaveM + (useIsa ? isaAddAnnCur / 12 : 0);

  // 후보 시점 생성 (예정 만기 → 2년 주기 → 은퇴 시점 / 지정 입주 시점 포함)
  const maxAge = Math.max(retireAge, actionAge);
  const candSet = new Set();
  const baseEndYr = Number(reSnap && reSnap.baseEndYear) || 0;
  let startYr = (baseEndYr > baseYear) ? baseEndYr : (baseYear + 2);
  const maxYr = baseYear + Math.max(2, maxAge - curAge);
  for (let yr = startYr; yr <= maxYr && candSet.size < 6; yr += 2) {
    if (yr > baseYear) candSet.add(yr);
  }
  const retYr = baseYear + (retireAge - curAge);
  const actYr = baseYear + (actionAge - curAge);
  if (retYr > baseYear) candSet.add(retYr);
  if (actYr > baseYear) candSet.add(actYr);

  const yearsSorted = Array.from(candSet).sort((a, b) => a - b);
  const rM = (allocRatePct / 100) / 12;
  const stressRatePct = loanRatePct + 1.5;
  const srM = (stressRatePct / 100) / 12;
  const loanN = Math.round(loanYears * 12);

  const rows = yearsSorted.map(calYear => {
    const yrs = Math.max(1, calYear - baseYear);
    const age = curAge + (calYear - baseYear);
    const n = yrs * 12;
    const isSelected = (age === actionAge);
    const isRetireYr = (age === retireAge);
    const isPostRetire = (age > retireAge);
    const isExpiryCycle = baseEndYr > 0 && calYear >= baseEndYr && (calYear - baseEndYr) % 2 === 0;

    const depRes = calcDepositIncreaseReserveAtCalYear(reSnap, rl, calYear);
    const targetDeposit = depRes.targetDeposit;
    const depResUsed = useDepRes ? Math.min(depRes.total, targetDeposit) : 0;
    const effectiveDepNeed = Math.max(0, targetDeposit - depResUsed);
    const totalCashTarget = effectiveDepNeed + bufferAmt;

    // 스트레스 DSR 40% 간이 추정 (은퇴 후에는 근로소득 종료로 0원)
    const estSalary = Math.round((Number(cfg.baseSalary2026) || 0) * Math.pow(1 + salGrowthPct / 100, yrs));
    let estDsrLimit = 0;
    if (!isPostRetire && estSalary > 0) {
      const maxMPmt = (estSalary * 0.40) / 12;
      estDsrLimit = srM > 0
        ? Math.round(maxMPmt * (1 - Math.pow(1 + srM, -loanN)) / srM)
        : Math.round(maxMPmt * loanN);
    }

    let targetLoanCap = estDsrLimit;
    let dsrCapWarn = false;
    if (loanMode === 'zero_loan') {
      targetLoanCap = 0;
    } else if (loanMode === 'custom') {
      targetLoanCap = customLoanCap;
      if (customLoanCap > estDsrLimit) dsrCapWarn = true;
    }

    const fvStart = poolStart * Math.pow(1 + rM, n);
    const fvFactor = rM > 0 ? ((Math.pow(1 + rM, n) - 1) / rM) : n;
    const curPoolFv = Math.round(fvStart + curPoolAddM * fvFactor);
    const curNeedLoan = Math.max(0, totalCashTarget - curPoolFv);
    const curLoanPmtM = calcAmortizedMonthlyPayment(curNeedLoan, loanRatePct, loanYears);
    const curDsrOk = isPostRetire ? curNeedLoan === 0 : curNeedLoan <= estDsrLimit;

    // 목표 대출 한도(targetLoanCap)를 맞추기 위한 필요 월 적립액 (비연금·ISA 풀 기준)
    const reqCashFromPool = Math.max(0, totalCashTarget - targetLoanCap);
    const reqPoolMonthly = Math.max(0, Math.round(Math.max(0, reqCashFromPool - fvStart) / Math.max(1, fvFactor)));

    let status = 'ok';
    let statusLabel = '여유';
    let recPoolM = reqPoolMonthly;
    let recTaxPenM = taxCreditCapM;
    let recSurplusM = 0;
    let extraSaveNeededM = 0;

    if (reqPoolMonthly <= Math.max(0, monthlySave - taxCreditCapM)) {
      status = 'ok';
      statusLabel = reqPoolMonthly === 0 ? '자체 충족' : '여유';
      recPoolM = reqPoolMonthly;
      recTaxPenM = taxCreditCapM;
      recSurplusM = Math.max(0, monthlySave - taxCreditCapM - reqPoolMonthly);
    } else if (reqPoolMonthly <= monthlySave) {
      status = 'warn';
      statusLabel = '연금 축소';
      recPoolM = reqPoolMonthly;
      recTaxPenM = Math.max(0, monthlySave - reqPoolMonthly);
      recSurplusM = 0;
    } else {
      status = 'short';
      statusLabel = '증액 필요';
      recPoolM = reqPoolMonthly;
      recTaxPenM = 0;
      recSurplusM = 0;
      extraSaveNeededM = reqPoolMonthly - monthlySave;
    }

    // 원클릭 적용용 연간 배분액 (만원 단위 반올림, 총액 = monthlySave × 12 이내 보존)
    const totalSaveAnn = Math.round(monthlySave * 12);
    const poolTargetAnn = Math.min(totalSaveAnn, Math.round(recPoolM / 10000) * 10000 * 12);
    const penAvailAnn = Math.max(0, totalSaveAnn - poolTargetAnn);
    const recPenSavAnn = Math.min(6000000, Math.round(penAvailAnn / 10000) * 10000);
    const recGenIrpAnn = Math.min(3000000, Math.max(0, Math.round((penAvailAnn - recPenSavAnn) / 10000) * 10000));
    const recNonTaxAnn = Math.max(0, Math.round((penAvailAnn - recPenSavAnn - recGenIrpAnn) / 10000) * 10000);
    const recIsaAnn = useIsa ? Math.min(20000000, Math.round(poolTargetAnn / 10000) * 10000) : 0;
    const recNpM = Math.max(0, Math.round(monthlySave - (recPenSavAnn + recGenIrpAnn + recNonTaxAnn + recIsaAnn) / 12));
    const targetLoanPmtM = calcAmortizedMonthlyPayment(targetLoanCap, loanRatePct, loanYears);

    let tagTxt = isExpiryCycle ? '만기' : '';
    if (isRetireYr) tagTxt = tagTxt ? `${tagTxt}·은퇴` : '은퇴';
    if (isSelected && !isRetireYr) tagTxt = tagTxt ? `${tagTxt}·선택` : '선택';

    return {
      calYear,
      yrs,
      age,
      tagTxt,
      isSelected,
      isRetireYr,
      isPostRetire,
      targetDeposit,
      depResTotal: depRes.total,
      depResUsed,
      effectiveDepNeed,
      totalCashTarget,
      estSalary,
      estDsrLimit,
      targetLoanCap,
      targetLoanPmtM,
      dsrCapWarn,
      curPoolFv,
      curNeedLoan,
      curLoanPmtM,
      curDsrOk,
      reqPoolMonthly,
      status,
      statusLabel,
      recPoolM,
      recTaxPenM,
      recSurplusM,
      extraSaveNeededM,
      applyPlan: {
        age,
        calYear,
        penSavAnn: recPenSavAnn,
        genIrpAnn: recGenIrpAnn,
        penSavNonTaxAnn: recNonTaxAnn,
        isaAnn: recIsaAnn,
        npMonthly: recNpM
      }
    };
  });

  return {
    useIsa,
    useDepRes,
    allocRatePct,
    bufferAmt,
    loanMode,
    customLoanCap,
    stressRatePct,
    poolStart,
    curPoolAddM: Math.round(curPoolAddM),
    monthlySave,
    rows
  };
}

function getAutoLiquidFinancialAssets(autoBuckets) {
  const details = state.assetDetails || [];
  let nonPenNonIsaSec = 0, deposits = 0, cash = 0, etc = 0;

  details.forEach(grp => {
    if (!grp) return;
    if (grp.section === 'debt') return;
    if (grp.type === 'realestate' || grp.catId === 'ast_re') return;
    if (grp.type === 'pension' || grp.catId === 'ast_pen') return;
    if (grp.type === 'securities' || grp.catId === 'ast_sec') {
      (grp.items || []).forEach(it => {
        const k = `${it.institution || ''}|${it.account || ''}`;
        if (/ISA/i.test(k)) return;
        nonPenNonIsaSec += (Number(it.qty) || 0) * (Number(it.curPrice) || 0);
      });
      Object.entries(grp.accountMeta || {}).forEach(([k, meta]) => {
        if (/ISA/i.test(k)) return;
        nonPenNonIsaSec += Number(meta && meta.cash) || 0;
      });
    } else {
      const grpSum = (grp.items || []).reduce((s, it) => {
        const val = it.balance !== undefined ? it.balance : (it.currentValue !== undefined ? it.currentValue : (it.amount || 0));
        return s + (Number(val) || 0);
      }, 0);
      if (grp.type === 'deposit' || grp.catId === 'ast_dep') deposits += grpSum;
      else if (grp.type === 'cash' || grp.catId === 'ast_cash') cash += grpSum;
      else etc += grpSum;
    }
  });

  // 보증금 제외 일반 대출 잔액 집계
  let nonDepositDebt = 0;
  (state.debtTransactions || []).forEach(d => {
    if (!d || d.action !== 'start') return;
    if (d.category === '임대보증금') return;
    if (d._isClosed || d._isFullyRepaid) return;
    const rem = d._remainingBalance !== undefined ? Number(d._remainingBalance) : Number(d.amount);
    if (rem > 0) nonDepositDebt += rem;
  });

  const isaCur = Math.round(Number(autoBuckets && autoBuckets.isa) || 0);
  const penCur = Math.round(
    (Number(autoBuckets && autoBuckets.genIrp) || 0) +
    (Number(autoBuckets && autoBuckets.penSav) || 0) +
    (Number(autoBuckets && autoBuckets.penSavNonTax) || 0) +
    (Number(autoBuckets && autoBuckets.dcSeed) || 0) +
    (Number(autoBuckets && autoBuckets.sevIrp) || 0)
  );
  const nonPenGross = Math.round(nonPenNonIsaSec + deposits + cash + etc);
  const nonPenNet = Math.max(0, Math.round(nonPenGross - nonDepositDebt));
  const pureFinNetWorth = Math.round(nonPenGross + isaCur + penCur - nonDepositDebt);

  return {
    nonPenNonIsaSec: Math.round(nonPenNonIsaSec),
    deposits: Math.round(deposits),
    cash: Math.round(cash),
    etc: Math.round(etc),
    nonPenGross,
    nonDepositDebt: Math.round(nonDepositDebt),
    nonPenNet,
    isaCur,
    penCur,
    pureFinNetWorth
  };
}

// 2026년 지역가입자 건강보험료 + 장기요양보험료 연간 추정 (v37.22 / v37.25 부동산 연동 반영)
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

function estimateRetireeAnnualHealthIns(cfg, effRent, effDivMonthly, effExtraOther, effNpsMonthly, includeNps = true, reLinkCtx = null) {
  let reMarketVal = 0;
  let rentExpenseRate = 0.50;
  let rentIsExempt = false;
  if (reLinkCtx && reLinkCtx.overrideMarketVal !== undefined) {
    reMarketVal = Math.max(0, Number(reLinkCtx.overrideMarketVal) || 0);
  } else {
    const reGrp = (state.assetDetails || []).find(g => g.type === 'realestate' || g.catId === 'ast_re');
    reMarketVal = reGrp && Array.isArray(reGrp.items)
      ? reGrp.items.reduce((s, it) => s + Math.max(0, Number(it && it.currentValue) || 0), 0)
      : 0;
  }
  if (reLinkCtx) {
    rentExpenseRate = reLinkCtx.bizReg === 'reg' ? 0.60 : 0.50;
    rentIsExempt = !!reLinkCtx.rentIsExempt;
  }
  // 재산세 과세표준 간이 추정: 시세 × 공시가격비율(70%) × 공정시장가액비율(60%) ≈ 42%
  const propTaxBase = Math.round(reMarketVal * 0.42);
  const taxableProp = Math.max(0, propTaxBase - 100000000); // 기본공제 1억 원
  const propScore = calcNhisPropertyScore2026(taxableProp);
  const monthlyPropNhi = Math.round(propScore * 211.5);

  const npsEvalAnnual = includeNps ? Math.round((Math.max(0, Number(effNpsMonthly) || 0) * 12) * 0.5) : 0;
  const rentEvalAnnual = rentIsExempt ? 0 : Math.round((Math.max(0, Number(effRent) || 0) * 12) * (1 - rentExpenseRate));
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
    drawMode: (cfg.drawMode === 'rate' || cfg.drawMode === 'priority' || cfg.drawMode === 'mixed') ? cfg.drawMode : 'mixed',
    lifeChartMode: cfg.lifeChartMode === 'networth' ? 'networth' : 'buckets',
    showNpsInChart: cfg.showNpsInChart !== false,
    bucketsCollapsed: !!cfg.bucketsCollapsed,
    actualExpScope: cfg.actualExpScope === 'all' ? 'all' : 'self',
    preset: cfg.preset || 'min_tax',
    reLink: (() => {
      const rl = (cfg.reLink && typeof cfg.reLink === 'object') ? cfg.reLink : {};
      const cAge = Math.max(20, Math.min(80, Number(cfg.curAge) || 43));
      const rAge = Math.max(30, Math.min(85, Number(cfg.retireAge) || 55));
      const lAge = Math.max(65, Math.min(105, Number(cfg.lifeExpectancy) || 90));
      const reSnap = getRealEstateLinkSnapshot();
      const defConv = reSnap.defaultConvRate || 4.5;
      return {
        enabled: rl.enabled !== false,
        mode: (rl.mode === 'live_in' || rl.mode === 'sell') ? rl.mode : 'rental',
        actionAge: Math.max(cAge, Math.min(lAge, Number(rl.actionAge) || rAge)),
        convertRatioPct: Math.max(0, Math.min(100, rl.convertRatioPct !== undefined ? Number(rl.convertRatioPct) : 0)),
        convRatePct: Math.max(0.5, Math.min(15, (rl.convRatePct !== undefined && Number(rl.convRatePct) > 0) ? Number(rl.convRatePct) : defConv)),
        depositEscalationPct: Math.max(0, Math.min(20, rl.depositEscalationPct !== undefined ? Number(rl.depositEscalationPct) : 5.0)),
        depositManual: (rl.depositManual !== undefined && rl.depositManual !== null && rl.depositManual !== '' && !Number.isNaN(Number(rl.depositManual)))
          ? Math.max(0, Math.round(Number(rl.depositManual)))
          : null,
        reGrowthPct: Math.max(-10, Math.min(15, rl.reGrowthPct !== undefined ? Number(rl.reGrowthPct) : 2.0)),
        fundingOrder: rl.fundingOrder === 'nonpen_then_isa' ? 'nonpen_then_isa' : 'nonpen_only',
        loanRatePct: Math.max(0.5, Math.min(15, rl.loanRatePct !== undefined ? Number(rl.loanRatePct) : 4.0)),
        loanYears: Math.max(5, Math.min(40, Number(rl.loanYears) || 30)),
        sellCostPct: Math.max(0, Math.min(45, rl.sellCostPct !== undefined ? Number(rl.sellCostPct) : 3.0)),
        postSellMonthlyRent: Math.max(0, rl.postSellMonthlyRent !== undefined ? Number(rl.postSellMonthlyRent) : 1000000),
        depReserveRateManual: (rl.depReserveRateManual !== undefined && rl.depReserveRateManual !== null && rl.depReserveRateManual !== '' && !Number.isNaN(Number(rl.depReserveRateManual)))
          ? Math.max(0, Math.min(15, Number(Number(rl.depReserveRateManual).toFixed(2))))
          : null,
        useDepReserve: rl.useDepReserve === true,
        taxMode: rl.taxMode === 'taxable' ? 'taxable' : 'exempt',
        bizReg: rl.bizReg === 'reg' ? 'reg' : 'unreg',
        allocReturnRatePct: (rl.allocReturnRatePct !== undefined && rl.allocReturnRatePct !== null && rl.allocReturnRatePct !== '' && !Number.isNaN(Number(rl.allocReturnRatePct)))
          ? Math.max(0, Math.min(15, Number(Number(rl.allocReturnRatePct).toFixed(2))))
          : 4.0,
        allocBufferAmt: (rl.allocBufferAmt !== undefined && rl.allocBufferAmt !== null && !Number.isNaN(Number(rl.allocBufferAmt)))
          ? Math.max(0, Math.round(Number(rl.allocBufferAmt)))
          : 30000000,
        allocGoalLoanMode: (rl.allocGoalLoanMode === 'zero_loan' || rl.allocGoalLoanMode === 'custom') ? rl.allocGoalLoanMode : 'dsr_max',
        allocCustomLoanCap: (rl.allocCustomLoanCap !== undefined && rl.allocCustomLoanCap !== null && !Number.isNaN(Number(rl.allocCustomLoanCap)))
          ? Math.max(0, Math.round(Number(rl.allocCustomLoanCap)))
          : 300000000,
        allocPanelOpen: rl.allocPanelOpen !== false,
        panelCollapsed: !!rl.panelCollapsed
      };
    })(),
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

/* ---- v37.80: 2020년~현재 과거 실적 계좌별 연말잔고 & 연간 근로소득 재구성 ---- */
function buildFireHistoricalTimeline(cfg, autoBuckets) {
  const curY = Number(state.currentYear) || new Date().getFullYear();
  const curM = Number(state.currentMonth) || (new Date().getMonth() + 1);
  const startYear = Math.min(2020, curY);
  const keys = FIRE_BUCKET_KEYS;

  // 1) 연도별 실제 근로소득 (실수령) 집계 (2020 ~ curY)
  const earnedByYear = {};
  for (let yr = startYear; yr <= curY; yr++) earnedByYear[yr] = 0;

  const incTxs = state.incomeTransactions || [];
  incTxs.forEach(tx => {
    if (!tx || tx.cat1 !== '근로소득' || !tx.date) return;
    const yr = Number(String(tx.date).slice(0, 4));
    if (yr >= startYear && yr <= curY) {
      earnedByYear[yr] = (earnedByYear[yr] || 0) + Math.max(0, Number(tx.amount) || 0);
    }
  });

  const wageCat = ((state.categories && state.categories.income) || []).find(c => c.name === '근로소득');
  for (let yr = startYear; yr <= curY; yr++) {
    if (earnedByYear[yr] <= 0 && wageCat && typeof getCatValue === 'function') {
      let s = 0;
      for (let mo = 1; mo <= 12; mo++) s += Math.max(0, Number(getCatValue(wageCat, yr, mo)) || 0);
      if (s > 0) earnedByYear[yr] = Math.round(s);
    }
    if (earnedByYear[yr] <= 0 && Array.isArray(state.payrollRecords)) {
      const pYr = state.payrollRecords.filter(p => p && String(p.payYM || p.payDate || '').startsWith(`${yr}-`));
      if (pYr.length) {
        earnedByYear[yr] = Math.round(pYr.reduce((s, p) => s + (Number(p.netPay) || Math.round((Number(p.grossPay) || 0) * 0.82)), 0));
      }
    }
    earnedByYear[yr] = Math.round(earnedByYear[yr] || 0);
  }

  // 세전 연봉 -> 예상 실수령 환산비율 (실적과 2027~ 예측의 자연스러운 연결)
  let netToGrossRatio = 0.82;
  const curPayRecs = (state.payrollRecords || []).filter(p => p && String(p.payYM || p.payDate || '').startsWith(`${curY}-`) && Number(p.grossPay) > 0 && Number(p.netPay) > 0);
  if (curPayRecs.length > 0) {
    const gSum = curPayRecs.reduce((s, p) => s + Number(p.grossPay), 0);
    const nSum = curPayRecs.reduce((s, p) => s + Number(p.netPay), 0);
    if (gSum > 0) netToGrossRatio = Math.max(0.62, Math.min(0.96, nSum / gSum));
  } else if (earnedByYear[curY] > 0 && cfg.baseSalary2026 > 0) {
    const annEst = curM < 12 ? (earnedByYear[curY] * (12 / Math.max(1, curM))) : earnedByYear[curY];
    netToGrossRatio = Math.max(0.62, Math.min(0.96, annEst / cfg.baseSalary2026));
  }

  // 2) 연도별(2020 ~ curY-1) 6개 계좌 연말 잔고 재구성 (secTransactions 단일 패스 리플레이)
  const bucketBalByYear = {};
  const emptyBuckets = () => {
    const obj = {};
    keys.forEach(k => { obj[k] = 0; });
    return obj;
  };

  const secGroup = (state.assetDetails || []).find(g => g.catId === 'ast_sec');
  const penGroup = (state.assetDetails || []).find(g => g.catId === 'ast_pen');
  const cashByAcct = {};
  const bucketOfAcct = {};
  (state.investAccounts || []).forEach(acc => {
    if (!acc) return;
    const k = `${acc.institution}|${acc.account}`;
    const bk = classifyPensionIsaBucketKey(acc.institution, acc.account, acc.groupCatId);
    if (!bk) return;
    bucketOfAcct[k] = bk;
    cashByAcct[k] = Number(acc.baseCash) || 0;
  });

  const holdingMap = new Map();
  const seedBase = (grp) => {
    if (!grp) return;
    (grp.baseItems || []).forEach(b => {
      const bk = classifyPensionIsaBucketKey(b.institution, b.account, grp.catId);
      if (!bk) return;
      const hk = `${b.institution}|${b.account}|${b.name}`;
      holdingMap.set(hk, {
        bucket: bk,
        qty: Number(b.qty) || 0,
        avgPrice: Number(b.avgPrice) || 0,
        lastPrice: Number(b.avgPrice) || Number(b.curPrice) || 0
      });
    });
  };
  seedBase(secGroup);
  seedBase(penGroup);

  const sortedTxs = (state.secTransactions || [])
    .filter(tx => tx && tx.date)
    .slice()
    .sort((a, b) => (a.date !== b.date ? (a.date || '').localeCompare(b.date || '') : (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0)));

  const snapshotBuckets = () => {
    const res = emptyBuckets();
    Object.entries(cashByAcct).forEach(([ak, c]) => {
      const bk = bucketOfAcct[ak];
      if (bk && res[bk] !== undefined) res[bk] += Number(c) || 0;
    });
    holdingMap.forEach(h => {
      if (h.qty > 1e-9 && res[h.bucket] !== undefined) {
        const px = h.lastPrice > 0 ? h.lastPrice : h.avgPrice;
        res[h.bucket] += h.qty * px;
      }
    });
    keys.forEach(k => { res[k] = Math.max(0, Math.round(res[k])); });
    return res;
  };

  let txIdx = 0;
  for (let yr = startYear; yr < curY; yr++) {
    const cutoff = `${yr}-12-31`;
    while (txIdx < sortedTxs.length && String(sortedTxs[txIdx].date || '') <= cutoff) {
      const tx = sortedTxs[txIdx++];
      const ak = `${tx.institution}|${tx.account}`;
      const bk = bucketOfAcct[ak] || classifyPensionIsaBucketKey(tx.institution, tx.account, tx.groupCatId);
      if (!bk) continue;
      bucketOfAcct[ak] = bk;
      if (cashByAcct[ak] === undefined) cashByAcct[ak] = 0;

      if (tx.txType === 'deposit' || tx.txType === 'dividend') {
        cashByAcct[ak] += Number(tx.amount) || 0;
      } else if (tx.txType === 'withdraw') {
        cashByAcct[ak] -= Number(tx.amount) || 0;
      } else if (tx.txType === 'buy' || tx.txType === 'sell') {
        const hk = `${tx.institution}|${tx.account}|${tx.itemName}`;
        const qty = Number(tx.qty) || 0;
        const price = Number(tx.price) || 0;
        const tradeAmt = Number(tx.amount) || Math.round(qty * price);
        const fee = Number(tx.fee) || 0;
        const tax = Number(tx.tax) || 0;
        if (tx.txType === 'buy') {
          const buyTot = tradeAmt + fee;
          cashByAcct[ak] -= buyTot;
          let h = holdingMap.get(hk);
          if (!h) {
            h = { bucket: bk, qty: 0, avgPrice: 0, lastPrice: price };
            holdingMap.set(hk, h);
          }
          if (h.qty <= 0) {
            h.qty = qty;
            h.avgPrice = qty > 0 ? (buyTot / qty) : price;
          } else {
            const totCost = h.qty * h.avgPrice + buyTot;
            h.qty += qty;
            h.avgPrice = h.qty > 0 ? (totCost / h.qty) : price;
          }
          if (price > 0) h.lastPrice = price;
        } else {
          cashByAcct[ak] += Math.max(0, tradeAmt - fee - tax);
          const h = holdingMap.get(hk);
          if (h) {
            h.qty = Math.max(0, h.qty - qty);
            if (price > 0) h.lastPrice = price;
            if (h.qty <= 1e-9) { h.qty = 0; h.avgPrice = 0; }
          }
        }
      }
    }
    bucketBalByYear[yr] = snapshotBuckets();
  }

  // curY는 현재 실제 평가잔액(autoBuckets) 그대로 사용 (KPI·테이블과 100% 일치)
  const curSnap = emptyBuckets();
  keys.forEach(k => { curSnap[k] = Math.max(0, Math.round(Number(autoBuckets && autoBuckets[k]) || 0)); });
  bucketBalByYear[curY] = curSnap;

  return {
    startYear,
    curYear: curY,
    earnedByYear,
    bucketBalByYear,
    netToGrossRatio
  };
}

/* ---- 계좌별 미래 기간별 잔고·인출·고갈 시뮬레이터 (v37.16) ---- */
function simulateBucketTrajectories(cfg, autoBuckets, dcNps, bucketProj, effRent, effExtraOther, effDivMonthly, effNpsMonthly, reSnap = null, liqAssets = null) {
  const keys = FIRE_BUCKET_KEYS;
  const baseYear = Number(state.currentYear) || new Date().getFullYear();
  const totalYears = Math.max(1, cfg.lifeExpectancy - cfg.curAge);
  const drawMode = (cfg.drawMode === 'rate' || cfg.drawMode === 'priority' || cfg.drawMode === 'mixed') ? cfg.drawMode : 'mixed';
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
      totalWithdrawn: 0,
      over120Count: 0,
      firstOver120Age: null,
      maxOver120Amt: 0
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
  let totalOver120Events = 0;
  let firstOver120Age = null;
  let firstOver120BucketKey = null;
  let maxOver120Amt = 0;

  // v37.25 부동산 · 보증금 연동 및 비연금 유동성 추적
  const rl = cfg.reLink || {};
  const isReLinked = !!(rl.enabled && reSnap && reSnap.hasProperty && liqAssets);
  const reActionAge = Math.max(cfg.curAge, Math.min(cfg.lifeExpectancy, Number(rl.actionAge) || cfg.retireAge));
  const reMode = rl.mode || 'rental';
  const isaAddAnn = Math.max(0, Number(cfg.buckets.isa && cfg.buckets.isa.annualAdd) || 0);
  const penPersAddAnn = ['genIrp', 'penSav', 'penSavNonTax', 'sevIrp'].reduce((s, k) => s + Math.max(0, Number(cfg.buckets[k] && cfg.buckets[k].annualAdd) || 0), 0);
  const npSaveAnn = Math.max(0, cfg.monthlySave * 12 - (isaAddAnn + penPersAddAnn));
  const npRate = Math.max(0, Math.min(15, Number(cfg.buckets.isa && cfg.buckets.isa.rate) || 4.0)) / 100;
  let npBal = isReLinked ? Math.max(0, liqAssets.nonPenGross - liqAssets.nonDepositDebt) : 0;
  let reTransitioned = false;
  let reLoanBal = 0, reLoanPmtAnn = 0, reLoanEndAge = 0;
  let reNetRentAnnPre = 0, reNetRentAnnPost = 0, rePostSellRentAnn = 0;
  let reEvent = null;
  const nonPenSeries = [{ age: cfg.curAge, calYear: baseYear, endBal: Math.round(npBal), draw: 0 }];

  const execTrajReEvent = (yr, age, calYear) => {
    reTransitioned = true;
    const depRes = calcDepositIncreaseReserveAtCalYear(reSnap, rl, calYear);
    const targetDeposit = depRes.targetDeposit;
    const reserveAvail = depRes.total;
    const useDepRes = !!rl.useDepReserve;
    const salePrice = Math.round(reSnap.reMarketVal * Math.pow(1 + (Number(rl.reGrowthPct) || 0) / 100, yr));
    if (reMode === 'sell') {
      const sellCost = Math.round(salePrice * ((Number(rl.sellCostPct) || 0) / 100));
      const netProceeds = Math.max(0, salePrice - targetDeposit - sellCost);
      const usedDepReserve = useDepRes ? reserveAvail : 0;
      const depReserveLeftover = useDepRes ? 0 : reserveAvail;
      npBal += netProceeds + usedDepReserve;
      rePostSellRentAnn = Math.max(0, Number(rl.postSellMonthlyRent) || 0) * 12;
      reEvent = {
        mode: 'sell', age, calYear, renewals: depRes.renewals, targetDeposit, salePrice, sellCost, netProceeds,
        returnAmt: targetDeposit, usedDepReserve, depReserveLeftover, usedNp: 0, usedIsa: 0, loanCreated: 0, loanPmtM: 0, remainingDeposit: 0,
        altLoanCreated: 0, altLoanPmtM: 0, depReserve: depRes, useDepReserve: useDepRes,
        grossMonthlyRent: 0, netMonthlyRentPre: 0, netMonthlyRentPost: 0, rentTaxPre: 0, rentTaxPost: 0,
        isRentOver20M: false, postSellMonthlyRent: Math.round(rePostSellRentAnn / 12)
      };
    } else {
      const ratio = reMode === 'live_in' ? 100 : Math.max(0, Math.min(100, Number(rl.convertRatioPct) || 0));
      const returnAmt = Math.round(targetDeposit * (ratio / 100));
      const npBefore = Math.max(0, npBal);
      const isaBefore = Math.max(0, bal.isa || 0);

      const usedDepReserve = useDepRes ? Math.min(reserveAvail, returnAmt) : 0;
      const depReserveLeftover = Math.max(0, reserveAvail - usedDepReserve);
      let rem = Math.max(0, returnAmt - usedDepReserve);
      const usedNp = Math.min(npBefore, rem);
      npBal -= usedNp;
      rem -= usedNp;
      const usedIsa = rl.fundingOrder === 'nonpen_then_isa' ? Math.min(isaBefore, rem) : 0;
      if (usedIsa > 0) bal.isa = Math.max(0, Math.round((bal.isa || 0) - usedIsa));
      rem -= usedIsa;
      const loanCreated = Math.max(0, Math.round(rem));

      // 비교용(토글 반대 상태) 동일 시점 대출 역산
      const altRes = useDepRes ? 0 : Math.min(reserveAvail, returnAmt);
      let altRem = Math.max(0, returnAmt - altRes);
      const altUsedNp = Math.min(npBefore, altRem);
      altRem -= altUsedNp;
      const altUsedIsa = rl.fundingOrder === 'nonpen_then_isa' ? Math.min(isaBefore, altRem) : 0;
      altRem -= altUsedIsa;
      const altLoanCreated = Math.max(0, Math.round(altRem));
      const altLoanPmtM = calcAmortizedMonthlyPayment(altLoanCreated, rl.loanRatePct, rl.loanYears);

      let loanPmtM = 0;
      if (loanCreated > 0) {
        reLoanBal = loanCreated;
        loanPmtM = calcAmortizedMonthlyPayment(loanCreated, rl.loanRatePct, rl.loanYears);
        reLoanPmtAnn = loanPmtM * 12;
        reLoanEndAge = age + Math.max(1, Number(rl.loanYears) || 30);
      }
      let grossMonthlyRent = 0;
      let taxPre = { tax: 0, netAnnual: 0, isOver20M: false };
      let taxPost = { tax: 0, netAnnual: 0, isOver20M: false };
      if (reMode === 'rental') {
        const baseM = Number(reSnap.baseMonthlyRent) || 0;
        const convM = Math.round((returnAmt * ((Number(rl.convRatePct) || 4.5) / 100)) / 12);
        grossMonthlyRent = baseM + convM;
        taxPre = calcRentalIncomeTaxAnnual(grossMonthlyRent * 12, rl.taxMode, rl.bizReg, false);
        taxPost = calcRentalIncomeTaxAnnual(grossMonthlyRent * 12, rl.taxMode, rl.bizReg, true);
        reNetRentAnnPre = taxPre.netAnnual;
        reNetRentAnnPost = taxPost.netAnnual;
      }
      reEvent = {
        mode: reMode, age, calYear, renewals: depRes.renewals, targetDeposit, salePrice,
        returnAmt, usedDepReserve: Math.round(usedDepReserve), depReserveLeftover: Math.round(depReserveLeftover),
        usedNp: Math.round(usedNp), usedIsa: Math.round(usedIsa), loanCreated, loanPmtM,
        altLoanCreated, altLoanPmtM, depReserve: depRes, useDepReserve: useDepRes,
        loanEndAge: reLoanEndAge, remainingDeposit: Math.max(0, targetDeposit - returnAmt),
        grossMonthlyRent, netMonthlyRentPre: Math.round(reNetRentAnnPre / 12), netMonthlyRentPost: Math.round(reNetRentAnnPost / 12),
        rentTaxPre: taxPre.tax, rentTaxPost: taxPost.tax, isRentOver20M: taxPost.isOver20M, postSellMonthlyRent: 0
      };
    }
  };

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
      let accUsedIsaRe = 0;
      if (isReLinked) {
        const loanAct = reLoanBal > 0 && age <= reLoanEndAge;
        const loanPay = loanAct ? reLoanPmtAnn : 0;
        const rIn = (reTransitioned && reMode === 'rental') ? reNetRentAnnPre : 0;
        const sOut = (reTransitioned && reMode === 'sell') ? rePostSellRentAnn : 0;
        npBal = Math.max(0, npBal * (1 + npRate) + npSaveAnn + rIn - loanPay - sOut);
        if (reLoanBal > 0 && loanAct) {
          const lR = (Number(rl.loanRatePct) || 0) / 100;
          reLoanBal = Math.max(0, Math.round(reLoanBal * (1 + lR) - loanPay));
        }
        const isActionYr = !reTransitioned && ((reActionAge <= cfg.curAge && yr === 1) || age === reActionAge);
        if (isActionYr) {
          execTrajReEvent(yr, age, calYear);
          accUsedIsaRe = (reEvent && reEvent.usedIsa) || 0;
          if (accUsedIsaRe > 0 && series.isa && series.isa.length) {
            const lastIsa = series.isa[series.isa.length - 1];
            lastIsa.endBal = bal.isa;
            lastIsa.taxTag = '보증금반환';
          }
        }
        nonPenSeries.push({ age, calYear, endBal: Math.round(npBal), draw: 0 });
      }
      allSeries.push({
        age, calYear, startBal: sumStart, add: sumAdd, growth: sumGrow, draw: 0, dividend: sumDiv, endBal: sumEnd,
        shortfall: 0, taxIncDraw: 0, taxExcDraw: 0,
        netRent: (isReLinked && reTransitioned && reMode === 'rental') ? reNetRentAnnPre : 0,
        loanPmt: (isReLinked && reLoanBal >= 0 && reTransitioned && age <= reLoanEndAge && reLoanPmtAnn > 0) ? reLoanPmtAnn : 0,
        postSellRent: (isReLinked && reTransitioned && reMode === 'sell') ? rePostSellRentAnn : 0,
        nonPenBal: Math.round(npBal),
        nonPenDraw: 0,
        isaDepositCut: accUsedIsaRe,
        phase: age === cfg.retireAge ? '은퇴시점' : '축적'
      });
    } else {
      let decUsedIsaRe = 0;
      if (isReLinked && !reTransitioned && ((reActionAge <= cfg.curAge && yr === 1) || age === reActionAge)) {
        execTrajReEvent(yr, age, calYear);
        decUsedIsaRe = (reEvent && reEvent.usedIsa) || 0;
      }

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

      const yrLoanAct = isReLinked && reLoanBal > 0 && age <= reLoanEndAge;
      const yrLoanPmt = yrLoanAct ? reLoanPmtAnn : 0;
      const yrPostSellRent = (isReLinked && reTransitioned && reMode === 'sell') ? rePostSellRentAnn : 0;
      const yrNetRent = isReLinked
        ? ((reTransitioned && reMode === 'rental') ? reNetRentAnnPost : 0)
        : (effRent * 12);
      const annualSpend = cfg.retireMonthlySpend * 12 + yrLoanPmt + yrPostSellRent;
      const annualExternal = yrNetRent + (effExtraOther + (cfg.useAutoDiv ? 0 : effDivMonthly) + (age >= cfg.npsStartAge ? effNpsMonthly : 0)) * 12;

      let nonPenDrawYr = 0;
      let neededFromBuckets = Math.max(0, annualSpend - annualExternal);
      if (isReLinked) {
        const npAvail = Math.max(0, Math.round(npBal * (1 + npRate)));
        if (annualExternal > annualSpend) {
          npBal = npAvail + (annualExternal - annualSpend);
        } else if (neededFromBuckets > 0 && npAvail > 0) {
          nonPenDrawYr = Math.min(npAvail, neededFromBuckets);
          npBal = Math.max(0, npAvail - nonPenDrawYr);
          neededFromBuckets = Math.max(0, neededFromBuckets - nonPenDrawYr);
        } else {
          npBal = npAvail;
        }
        if (yrLoanAct) {
          const lR = (Number(rl.loanRatePct) || 0) / 100;
          reLoanBal = Math.max(0, Math.round(reLoanBal * (1 + lR) - yrLoanPmt));
        }
        nonPenSeries.push({ age, calYear, endBal: Math.round(npBal), draw: Math.round(nonPenDrawYr) });
      }
      let remNeed = neededFromBuckets;

      // v38.03: 계좌별 1~10년차 법정 연금수령한도(120% 룰) 계산 (소득세법 시행령 제40조의2: 연초평가액 / (11 - 연금수령연차) × 120%, 11년차+ 무제한)
      const pensionYearMap = {};
      const limit120Map = {};
      keys.forEach(k => {
        if (k === 'isa') {
          pensionYearMap[k] = 0;
          limit120Map[k] = Infinity;
          return;
        }
        const sAge = Math.max(55, Number(cfg.buckets[k].startAge) || cfg.retireAge);
        const yrIdx = age >= sAge ? (age - sAge + 1) : 0;
        pensionYearMap[k] = yrIdx;
        if (yrIdx <= 0) {
          limit120Map[k] = 0;
        } else if (yrIdx >= 11) {
          limit120Map[k] = Infinity;
        } else {
          limit120Map[k] = Math.floor((startMap[k] / (11 - yrIdx)) * 1.2);
        }
      });

      if (drawMode === 'mixed') {
        // v38.03: 55세 전 계좌 동시 개시 + 과세연금 연 1,500만 잔액비례 분산(500+500+500) + 1~10년차 120% 연금수령한도 자동 방어 + 비과세/퇴직금 혼합 인출
        const TAXABLE_CAP = 15000000;
        let remTaxCap = TAXABLE_CAP;
        const remAvail = {};
        const cap120Rem = {};
        keys.forEach(k => {
          remAvail[k] = availMap[k];
          // 연금저축2 비과세 원금은 120% 페널티 대상 아님 (운용수익만 대상)
          cap120Rem[k] = (k === 'isa') ? Infinity : limit120Map[k];
        });
        const freeRoom = {
          isa: remAvail.isa || 0,
          penSavNonTax: Math.min(remAvail.penSavNonTax || 0, remNonTaxPrincipal || 0),
          sevIrp: Math.min(remAvail.sevIrp || 0, remSeverance.sevIrp || 0),
          dcSeed: Math.min(remAvail.dcSeed || 0, remSeverance.dcSeed || 0)
        };
        const isEligible = (k) => age >= (Number(cfg.buckets[k].startAge) || cfg.retireAge) && (remAvail[k] || 0) > 0;
        const byLowRate = (a, b) => {
          const ra = Number(cfg.buckets[a].rate) || 0;
          const rb = Number(cfg.buckets[b].rate) || 0;
          if (Math.abs(ra - rb) > 0.01) return ra - rb;
          return (cfg.buckets[a].priority || 99) - (cfg.buckets[b].priority || 99);
        };
        const takeFrom = (k, maxWant, isTaxableDraw, respect120) => {
          if (remNeed <= 0 || maxWant <= 0 || !isEligible(k)) return 0;
          let cap = Math.min(remAvail[k], remNeed, maxWant);
          if (isTaxableDraw) cap = Math.min(cap, remTaxCap);
          if (respect120 && Number.isFinite(cap120Rem[k])) cap = Math.min(cap, cap120Rem[k]);
          const amt = Math.round(Math.max(0, cap));
          if (amt <= 0) return 0;
          drawMap[k] += amt;
          remAvail[k] = Math.max(0, remAvail[k] - amt);
          remNeed = Math.max(0, remNeed - amt);
          if (isTaxableDraw) remTaxCap = Math.max(0, remTaxCap - amt);
          if (Number.isFinite(cap120Rem[k])) cap120Rem[k] = Math.max(0, cap120Rem[k] - amt);
          return amt;
        };

        // 1단계: 과세 연금(일반 IRP · 연금저축1)에서 연 1,500만 저율한도를 잔액 비례 분산 인출 (각 계좌 1~10년차 120% 한도 엄수)
        const taxableKeys = ['genIrp', 'penSav'].filter(isEligible);
        if (taxableKeys.length > 0 && remNeed > 0 && remTaxCap > 0) {
          // 2회 패스 워터필링: 잔액 비례로 나누되, 한 계좌가 120% 한도에 먼저 닿으면 남은 1,500만 한도를 다른 계좌로 자동 재배분
          for (let pass = 0; pass < 3 && remNeed > 0 && remTaxCap > 0; pass++) {
            const activeTax = taxableKeys.filter(k => remAvail[k] > 0 && (!Number.isFinite(cap120Rem[k]) || cap120Rem[k] > 0));
            if (!activeTax.length) break;
            const targetBatch = Math.min(remNeed, remTaxCap);
            const balSum = activeTax.reduce((s, k) => s + remAvail[k], 0);
            if (!(balSum > 0)) break;
            let moved = 0;
            activeTax.forEach((k, idx) => {
              if (remNeed <= 0 || remTaxCap <= 0) return;
              const share = (idx === activeTax.length - 1)
                ? Math.min(remNeed, remTaxCap)
                : Math.round(targetBatch * (remAvail[k] / balSum));
              moved += takeFrom(k, share, true, true);
            });
            if (moved <= 0) break;
          }
        }

        // 2단계-A: 비과세 원금(연금저축2 · 0%) & ISA(비과세·9.9%)에서 부족분 우선 충당 (120% 한도 무관 · 저수익률 계좌 우선으로 고수익 복리 유지)
        ['penSavNonTax', 'isa'].filter(isEligible).sort(byLowRate).forEach(k => {
          if (remNeed <= 0 || !(freeRoom[k] > 0)) return;
          const used = takeFrom(k, freeRoom[k], false, false);
          freeRoom[k] = Math.max(0, freeRoom[k] - used);
        });

        // 2단계-B: 퇴직금 계좌(퇴직금 IRP · DC 푸른씨앗) 이연퇴직소득 원금 혼합 충당 (11년차 40% 감면 계좌 우선 → 잔액 비례, 1~10년차는 120% 한도 내)
        const sevKeys = ['sevIrp', 'dcSeed'].filter(k => isEligible(k) && freeRoom[k] > 0);
        if (sevKeys.length > 0 && remNeed > 0) {
          sevKeys.sort((a, b) => {
            const a11 = (pensionYearMap[a] || 0) >= 11 ? 0 : 1;
            const b11 = (pensionYearMap[b] || 0) >= 11 ? 0 : 1;
            if (a11 !== b11) return a11 - b11;
            return byLowRate(a, b);
          });
          for (let pass = 0; pass < 3 && remNeed > 0; pass++) {
            const activeSev = sevKeys.filter(k => freeRoom[k] > 0 && remAvail[k] > 0 && (!Number.isFinite(cap120Rem[k]) || cap120Rem[k] > 0));
            if (!activeSev.length) break;
            const targetBatch = remNeed;
            const roomSum = activeSev.reduce((s, k) => s + freeRoom[k], 0);
            if (!(roomSum > 0)) break;
            let moved = 0;
            activeSev.forEach((k, idx) => {
              if (remNeed <= 0 || !(freeRoom[k] > 0)) return;
              const share = (idx === activeSev.length - 1)
                ? remNeed
                : Math.round(targetBatch * (freeRoom[k] / roomSum));
              const used = takeFrom(k, Math.min(freeRoom[k], share), false, true);
              freeRoom[k] = Math.max(0, freeRoom[k] - used);
              moved += used;
            });
            if (moved <= 0) break;
          }
        }

        // 3단계: 비과세·퇴직금 원금 소진 후 운용수익(과세 전환분)을 남은 1,500만 한도 & 120% 한도 내에서 활용
        if (remNeed > 0 && remTaxCap > 0) {
          ['penSavNonTax', 'sevIrp', 'dcSeed'].filter(isEligible).sort(byLowRate).forEach(k => {
            if (remNeed <= 0 || remTaxCap <= 0) return;
            takeFrom(k, remTaxCap, true, true);
          });
        }

        // 4단계: 모든 안전 한도(1,500만 & 120% 한도)를 다 쓰고도 생활비가 부족한 해에만 최종 완충 인출 (비과세/퇴직금 우선, 저수익률 순)
        if (remNeed > 0) {
          const fallbackOrder = ['isa', 'penSavNonTax', 'sevIrp', 'dcSeed', 'genIrp', 'penSav'].filter(isEligible);
          fallbackOrder.forEach(k => {
            if (remNeed <= 0) return;
            takeFrom(k, remAvail[k], false, false);
          });
        }
      } else if (drawMode === 'priority') {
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

        // v38.03: 1~10년차 120% 연금수령한도 초과 여부 체크 (연금저축2는 운용수익 과세분만, 일반/퇴직 연금은 총 인출액 기준)
        const lim120 = limit120Map[k];
        const subject120Amt = k === 'penSavNonTax' ? kTaxInc : (k === 'isa' ? 0 : dAmt);
        const over120Amt = (Number.isFinite(lim120) && subject120Amt > lim120 + 1) ? Math.round(subject120Amt - lim120) : 0;
        if (over120Amt > 0) {
          stats[k].over120Count += 1;
          if (stats[k].firstOver120Age === null) stats[k].firstOver120Age = age;
          if (over120Amt > stats[k].maxOver120Amt) stats[k].maxOver120Amt = over120Amt;
          totalOver120Events += 1;
          if (firstOver120Age === null) {
            firstOver120Age = age;
            firstOver120BucketKey = k;
          }
          if (over120Amt > maxOver120Amt) maxOver120Amt = over120Amt;
          kTaxTag = `${kTaxTag}·120%↑`;
        }

        series[k].push({
          age, calYear, startBal: sBal, add: 0, growth: gAmt, draw: dAmt,
          taxIncDraw: kTaxInc, taxExcDraw: kTaxExc, taxTag: kTaxTag,
          limit120: lim120, over120Amt,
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
        netRent: Math.round(yrNetRent),
        loanPmt: Math.round(yrLoanPmt),
        postSellRent: Math.round(yrPostSellRent),
        nonPenBal: Math.round(npBal),
        nonPenDraw: Math.round(nonPenDrawYr),
        isaDepositCut: decUsedIsaRe,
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
    firstShortfallAge,
    totalOver120Events,
    firstOver120Age,
    firstOver120BucketKey,
    maxOver120Amt
  };

  return {
    drawMode,
    priorityOrder,
    series,
    stats,
    allSeries,
    allStats,
    nonPenSeries,
    reEvent
  };
}

/* ---- 부동산 · 보증금 연동 순수 금융자산 타임라인 엔진 (v37.25) ---- */
function simulateReLinkedPureFin(cfg, reSnap, liqAssets, autoBuckets, dcNps, bucketProj, accumRatePct, postRatePct) {
  const rl = cfg.reLink || {};
  const isLinked = !!(rl.enabled && reSnap && reSnap.hasProperty);
  const baseYear = Number(state.currentYear) || new Date().getFullYear();
  const totalYears = Math.max(1, cfg.lifeExpectancy - cfg.curAge);
  const effExtraOther = Number(cfg.extraMonthlyOther) || 0;
  const effDivManual = cfg.useAutoDiv ? 0 : (Number(cfg.extraMonthlyDiv) || 0);
  const effNpsMonthly = cfg.useAutoNps ? dcNps.estNpsMonthly : cfg.npsMonthlyManual;
  const rAccM = (accumRatePct / 100) / 12;
  const rPostM = (postRatePct / 100) / 12;

  const actionAge = Math.max(cfg.curAge, Math.min(cfg.lifeExpectancy, Number(rl.actionAge) || cfg.retireAge));
  const mode = rl.mode || 'rental';

  // 개인 추가납입 (비연금 적립 = 전체 월저축 - 개인 연금/ISA 월납입액)
  const isaAddAnn = Math.max(0, Number(cfg.buckets.isa && cfg.buckets.isa.annualAdd) || 0);
  const penPersAddAnn = ['genIrp', 'penSav', 'penSavNonTax', 'sevIrp'].reduce((s, k) => {
    return s + Math.max(0, Number(cfg.buckets[k] && cfg.buckets[k].annualAdd) || 0);
  }, 0);
  const npSaveM = Math.max(0, cfg.monthlySave - (isaAddAnn + penPersAddAnn) / 12);

  let npBal = liqAssets.nonPenGross - liqAssets.nonDepositDebt;
  let isaBal = liqAssets.isaCur;
  let penBal = liqAssets.penCur;

  let transitioned = false;
  let loanBal = 0;
  let loanPmtM = 0;
  let loanEndAge = 0;
  let remDepositAfter = reSnap ? reSnap.baseDeposit : 0;
  let activeGrossRentM = 0;
  let activeNetRentMPre = 0;
  let activeNetRentMPost = 0;
  let activePostSellRentM = 0;
  let reEvent = null;

  const startReEquity = isLinked ? Math.max(0, reSnap.reMarketVal - (reSnap.currentDeposit || reSnap.baseDeposit)) : 0;
  const startPureGross = Math.max(0, npBal + isaBal + penBal);
  const pts = [{
    age: cfg.curAge,
    calYear: baseYear,
    val: Math.round(startPureGross),
    netWithRe: Math.round(startPureGross + startReEquity),
    npBal: Math.round(npBal),
    isaBal: Math.round(isaBal),
    penBal: Math.round(penBal),
    loanBal: 0,
    reEquity: startReEquity
  }];

  let retireNetWorth = Math.round(startPureGross);
  let depletedAge = null;

  const triggerReEvent = (yr, age, calYear) => {
    transitioned = true;
    const depRes = calcDepositIncreaseReserveAtCalYear(reSnap, rl, calYear);
    const targetDeposit = depRes.targetDeposit;
    const reserveAvail = depRes.total;
    const useDepRes = !!rl.useDepReserve;
    const salePrice = Math.round(reSnap.reMarketVal * Math.pow(1 + (Number(rl.reGrowthPct) || 0) / 100, yr));

    if (mode === 'sell') {
      const sellCost = Math.round(salePrice * ((Number(rl.sellCostPct) || 0) / 100));
      const netProceeds = Math.max(0, salePrice - targetDeposit - sellCost);
      const usedDepReserve = useDepRes ? reserveAvail : 0;
      const depReserveLeftover = useDepRes ? 0 : reserveAvail;
      npBal += netProceeds + usedDepReserve;
      remDepositAfter = 0;
      activePostSellRentM = Math.max(0, Number(rl.postSellMonthlyRent) || 0);
      reEvent = {
        mode: 'sell',
        age,
        calYear,
        renewals: depRes.renewals,
        targetDeposit,
        salePrice,
        sellCost,
        netProceeds,
        returnAmt: targetDeposit,
        usedDepReserve: Math.round(usedDepReserve),
        depReserveLeftover: Math.round(depReserveLeftover),
        usedNp: 0,
        usedIsa: 0,
        loanCreated: 0,
        loanPmtM: 0,
        altLoanCreated: 0,
        altLoanPmtM: 0,
        depReserve: depRes,
        useDepReserve: useDepRes,
        remainingDeposit: 0,
        grossMonthlyRent: 0,
        netMonthlyRentPre: 0,
        netMonthlyRentPost: 0,
        rentTaxPre: 0,
        rentTaxPost: 0,
        isRentOver20M: false,
        postSellMonthlyRent: activePostSellRentM
      };
    } else {
      const ratio = mode === 'live_in' ? 100 : Math.max(0, Math.min(100, Number(rl.convertRatioPct) || 0));
      const returnAmt = Math.round(targetDeposit * (ratio / 100));
      const npBefore = Math.max(0, npBal);
      const isaBefore = Math.max(0, isaBal);

      const usedDepReserve = useDepRes ? Math.min(reserveAvail, returnAmt) : 0;
      const depReserveLeftover = Math.max(0, reserveAvail - usedDepReserve);
      let rem = Math.max(0, returnAmt - usedDepReserve);
      const usedNp = Math.min(npBefore, rem);
      npBal -= usedNp;
      rem -= usedNp;
      const usedIsa = rl.fundingOrder === 'nonpen_then_isa' ? Math.min(isaBefore, rem) : 0;
      isaBal -= usedIsa;
      rem -= usedIsa;
      const loanCreated = Math.max(0, Math.round(rem));

      // 비교용(토글 반대 상태) 동일 시점 대출 역산
      const altRes = useDepRes ? 0 : Math.min(reserveAvail, returnAmt);
      let altRem = Math.max(0, returnAmt - altRes);
      const altUsedNp = Math.min(npBefore, altRem);
      altRem -= altUsedNp;
      const altUsedIsa = rl.fundingOrder === 'nonpen_then_isa' ? Math.min(isaBefore, altRem) : 0;
      altRem -= altUsedIsa;
      const altLoanCreated = Math.max(0, Math.round(altRem));
      const altLoanPmtM = calcAmortizedMonthlyPayment(altLoanCreated, rl.loanRatePct, rl.loanYears);

      if (loanCreated > 0) {
        loanBal = loanCreated;
        loanPmtM = calcAmortizedMonthlyPayment(loanCreated, rl.loanRatePct, rl.loanYears);
        loanEndAge = age + Math.max(1, Number(rl.loanYears) || 30);
      }
      remDepositAfter = Math.max(0, targetDeposit - returnAmt);

      let grossMonthlyRent = 0;
      let taxPreObj = { tax: 0, netAnnual: 0, isOver20M: false };
      let taxPostObj = { tax: 0, netAnnual: 0, isOver20M: false };
      if (mode === 'rental') {
        const baseM = Number(reSnap.baseMonthlyRent) || 0;
        const convM = Math.round((returnAmt * ((Number(rl.convRatePct) || 4.5) / 100)) / 12);
        grossMonthlyRent = baseM + convM;
        taxPreObj = calcRentalIncomeTaxAnnual(grossMonthlyRent * 12, rl.taxMode, rl.bizReg, false);
        taxPostObj = calcRentalIncomeTaxAnnual(grossMonthlyRent * 12, rl.taxMode, rl.bizReg, true);
        activeGrossRentM = grossMonthlyRent;
        activeNetRentMPre = Math.round(taxPreObj.netAnnual / 12);
        activeNetRentMPost = Math.round(taxPostObj.netAnnual / 12);
      }

      reEvent = {
        mode,
        age,
        calYear,
        renewals: depRes.renewals,
        targetDeposit,
        salePrice,
        returnAmt,
        usedDepReserve: Math.round(usedDepReserve),
        depReserveLeftover: Math.round(depReserveLeftover),
        usedNp: Math.round(usedNp),
        usedIsa: Math.round(usedIsa),
        loanCreated,
        loanPmtM,
        altLoanCreated,
        altLoanPmtM,
        depReserve: depRes,
        useDepReserve: useDepRes,
        loanEndAge,
        remainingDeposit: remDepositAfter,
        grossMonthlyRent,
        netMonthlyRentPre: activeNetRentMPre,
        netMonthlyRentPost: activeNetRentMPost,
        rentTaxPre: taxPreObj.tax,
        rentTaxPost: taxPostObj.tax,
        isRentOver20M: taxPostObj.isOver20M,
        postSellMonthlyRent: 0
      };
    }
  };

  for (let yr = 1; yr <= totalYears; yr++) {
    const age = cfg.curAge + yr;
    const calYear = baseYear + yr;
    const isActionYr = isLinked && !transitioned && ((actionAge <= cfg.curAge && yr === 1) || age === actionAge);

    if (age <= cfg.retireAge) {
      const dcAddM = (dcNps.dcYearlyList[yr - 1] || 0) / 12;
      const loanActive = loanBal > 0 && age <= loanEndAge;
      const curLoanPmtM = loanActive ? loanPmtM : 0;
      const rentInM = (transitioned && mode === 'rental') ? activeNetRentMPre : 0;
      const sellRentOutM = (transitioned && mode === 'sell') ? activePostSellRentM : 0;
      const effNpM = npSaveM + rentInM - curLoanPmtM - sellRentOutM;
      const loanRM = (Math.max(0, Number(rl.loanRatePct) || 0) / 100) / 12;

      for (let mo = 0; mo < 12; mo++) {
        npBal = npBal * (1 + rAccM) + effNpM;
        isaBal = isaBal * (1 + rAccM) + isaAddAnn / 12;
        penBal = penBal * (1 + rAccM) + penPersAddAnn / 12 + dcAddM;
        if (loanBal > 0) {
          loanBal = Math.max(0, loanBal * (1 + loanRM) - curLoanPmtM);
        }
      }
      if (cfg.lumpYear === yr && cfg.lumpAmount !== 0) npBal += cfg.lumpAmount;
      if (npBal < 0 && rl.fundingOrder === 'nonpen_then_isa' && isaBal > 0) {
        const pull = Math.min(isaBal, -npBal);
        isaBal -= pull;
        npBal += pull;
      }
      if (isActionYr) triggerReEvent(yr, age, calYear);
      if (age === cfg.retireAge) retireNetWorth = Math.round(npBal + isaBal + penBal - loanBal);
    } else {
      if (isActionYr) triggerReEvent(yr, age, calYear);
      const loanActive = loanBal > 0 && age <= loanEndAge;
      const curLoanPmtM = loanActive ? loanPmtM : 0;
      const rentInM = (transitioned && mode === 'rental') ? activeNetRentMPost : 0;
      const sellRentOutM = (transitioned && mode === 'sell') ? activePostSellRentM : 0;
      const monthlyIn = effExtraOther + effDivManual + (age >= cfg.npsStartAge ? effNpsMonthly : 0) + rentInM;
      const monthlyOut = cfg.retireMonthlySpend + curLoanPmtM + sellRentOutM;
      const netDrawM = monthlyOut - monthlyIn;
      const loanRM = (Math.max(0, Number(rl.loanRatePct) || 0) / 100) / 12;

      for (let mo = 0; mo < 12; mo++) {
        npBal = npBal * (1 + rPostM);
        isaBal = isaBal * (1 + rPostM);
        penBal = penBal * (1 + rPostM);
        if (netDrawM >= 0) {
          let rem = netDrawM;
          if (npBal > 0) { const t = Math.min(npBal, rem); npBal -= t; rem -= t; }
          if (rem > 0 && isaBal > 0) { const t = Math.min(isaBal, rem); isaBal -= t; rem -= t; }
          if (rem > 0 && penBal > 0) { const t = Math.min(penBal, rem); penBal -= t; rem -= t; }
          if (rem > 0) npBal -= rem; // shortfall deficit
        } else {
          npBal += (-netDrawM);
        }
        if (loanBal > 0) {
          loanBal = Math.max(0, loanBal * (1 + loanRM) - curLoanPmtM);
        }
      }
      const pureTot = npBal + isaBal + penBal;
      if (pureTot <= 0 && depletedAge === null) depletedAge = age;
    }

    const mktAtAge = isLinked ? Math.round(reSnap.reMarketVal * Math.pow(1 + (Number(rl.reGrowthPct) || 0) / 100, yr)) : 0;
    const depDebtAtAge = isLinked ? (transitioned ? remDepositAfter : projectReDepositAtCalYear(reSnap, rl, calYear).deposit) : 0;
    const reEquityAtAge = (isLinked && !(mode === 'sell' && transitioned)) ? Math.max(0, mktAtAge - depDebtAtAge) : 0;
    const pureSpendable = npBal + isaBal + penBal;
    const clampedPure = Math.max(0, Math.round(pureSpendable));
    pts.push({
      age,
      calYear,
      val: clampedPure,
      rawEnd: pureSpendable - loanBal,
      netWithRe: Math.round(pureSpendable - loanBal + reEquityAtAge),
      npBal: Math.max(0, Math.round(npBal)),
      isaBal: Math.max(0, Math.round(isaBal)),
      penBal: Math.max(0, Math.round(penBal)),
      loanBal: Math.round(loanBal),
      reEquity: reEquityAtAge
    });
  }

  // v37.47: runFullRetirementSimulation()과 동일한 계좌별 출금·배당 요약 필드 포함 (NaN 및 정액출금 크래시 방지)
  const { projAtRetire, totalAnnualBucketAdd, divAtRetire } = bucketProj || { projAtRetire: {}, totalAnnualBucketAdd: 0, divAtRetire: {} };
  const drawAtRetire = {};
  FIRE_BUCKET_KEYS.forEach(k => {
    const bCfg = (cfg.buckets && cfg.buckets[k]) || { rate: 5, drawRate: 4, startAge: cfg.retireAge };
    const dr = (Number(bCfg.drawRate) || 0) / 100;
    drawAtRetire[k] = Math.round((projAtRetire[k] || 0) * dr);
  });
  const privateTaxableAnnual = ((cfg.buckets && cfg.buckets.genIrp && cfg.buckets.genIrp.startAge <= cfg.retireAge) ? drawAtRetire.genIrp : 0)
    + ((cfg.buckets && cfg.buckets.penSav && cfg.buckets.penSav.startAge <= cfg.retireAge) ? drawAtRetire.penSav : 0);
  const taxFreeOrReducedAnnual = ((cfg.buckets && cfg.buckets.penSavNonTax && cfg.buckets.penSavNonTax.startAge <= cfg.retireAge) ? drawAtRetire.penSavNonTax : 0)
    + ((cfg.buckets && cfg.buckets.dcSeed && cfg.buckets.dcSeed.startAge <= cfg.retireAge) ? drawAtRetire.dcSeed : 0)
    + ((cfg.buckets && cfg.buckets.sevIrp && cfg.buckets.sevIrp.startAge <= cfg.retireAge) ? drawAtRetire.sevIrp : 0)
    + ((cfg.buckets && cfg.buckets.isa && cfg.buckets.isa.startAge <= cfg.retireAge) ? drawAtRetire.isa : 0);
  const bridgeActiveDivAnnual = FIRE_BUCKET_KEYS.reduce((s, k) => {
    return s + ((cfg.buckets && cfg.buckets[k] && cfg.buckets[k].startAge <= cfg.retireAge) ? (divAtRetire[k] || 0) : 0);
  }, 0);
  const effRentPost = (reEvent && reEvent.mode === 'rental') ? (Number(reEvent.netMonthlyRentPost) || 0) : 0;
  const bridgeMonthlyIn = Math.round((privateTaxableAnnual + taxFreeOrReducedAnnual) / 12) + effRentPost + effExtraOther + effDivManual;
  const post65PrivateAnnual = drawAtRetire.genIrp + drawAtRetire.penSav;
  const post65MonthlyIn = Math.round((post65PrivateAnnual + drawAtRetire.penSavNonTax + drawAtRetire.dcSeed + drawAtRetire.sevIrp + drawAtRetire.isa) / 12) + effRentPost + effExtraOther + effDivManual + effNpsMonthly;

  return {
    pts,
    retireNetWorth,
    endNetWorth: pts[pts.length - 1].val,
    finalRawNet: pts[pts.length - 1].rawEnd !== undefined ? pts[pts.length - 1].rawEnd : pts[pts.length - 1].val,
    depletedAge,
    reEvent,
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
    isDivOver20M: !cfg.useAutoDiv && (effDivManual * 12) > 20000000
  };
}

function solveRequiredOverallRateReLinked(cfg, reSnap, liqAssets, autoBuckets, dcNps, bucketProj) {
  const evalEnd = (rPct) => simulateReLinkedPureFin(cfg, reSnap, liqAssets, autoBuckets, dcNps, bucketProj, rPct, rPct).finalRawNet;
  if (evalEnd(0) >= 0) return 0.0;
  if (evalEnd(25) < 0) return 25.0;
  let lo = 0, hi = 25;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (evalEnd(mid) >= 0) hi = mid;
    else lo = mid;
  }
  return Number(hi.toFixed(2));
}

function solveRequiredPostRetireRateReLinked(cfg, reSnap, liqAssets, autoBuckets, dcNps, bucketProj, baseAccRate) {
  const evalEnd = (postRPct) => simulateReLinkedPureFin(cfg, reSnap, liqAssets, autoBuckets, dcNps, bucketProj, baseAccRate, postRPct).finalRawNet;
  if (evalEnd(0) >= 0) return 0.0;
  if (evalEnd(25) < 0) return 25.0;
  let lo = 0, hi = 25;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (evalEnd(mid) >= 0) hi = mid;
    else lo = mid;
  }
  return Number(hi.toFixed(2));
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
    cfg.drawMode = 'mixed';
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
let _fireChartHorizon = 'focus'; // 'focus' (2020~은퇴+10년 · 기본) | 'all' (2020~기대수명 전체)
let _fireViewModeOverride = 'auto';  // 'auto' | 'simple' | 'detail' (세션 전용: 기기 간 백업 충돌 방지)
let _fireSimpleAiCardsOpen = false;  // 간편보기 AI 정량 진단 카드 4개 기본 접힘 (v37.29)
let _fireDetailAiCardsOpen = true;   // 상세보기 AI 정량 진단 카드 4개 기본 펼침 (v37.29)
let _fireLastAutoIsSimple = null;
let _fireResizeBound = false;

function isFireMobileViewport() {
  if (typeof isTabletDateMode === 'function') return !isTabletDateMode();
  return typeof window !== 'undefined' && window.innerWidth < 768;
}

function isFireSimpleView() {
  if (_fireViewModeOverride === 'simple') return true;
  if (_fireViewModeOverride === 'detail') return false;
  return isFireMobileViewport();
}

function ensureFireResizeListener() {
  if (_fireResizeBound || typeof window === 'undefined') return;
  _fireResizeBound = true;
  let timer = null;
  const onFireViewportChange = () => {
    if (_fireViewModeOverride !== 'auto') return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      const el = document.getElementById('goalAnalysisContainer');
      const nextIsSimple = isFireMobileViewport();
      if (!el || el.style.display === 'none' || el.offsetParent === null) {
        _fireLastAutoIsSimple = null;
        return;
      }
      const isEmpty = !el.innerHTML || !el.innerHTML.trim();
      if (!isEmpty && _fireLastAutoIsSimple !== null && nextIsSimple === _fireLastAutoIsSimple) return;
      renderGoalRetirementTab();
    }, 180);
  };
  window.addEventListener('resize', onFireViewportChange);
  window.addEventListener('orientationchange', onFireViewportChange);
}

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
    ? { key: 'all', name: '연금 · ISA 전체 합계 (6개 계좌)', shortName: '전체 합계', taxLabel: '통합 잔고 추이', taxSub: `${cfg.drawMode === 'mixed' ? '혼합 절세인출 (연 1,500만 잔액비례 분산 · 120% 한도 준수)' : (cfg.drawMode === 'priority' ? '출금 우선순위 순차인출' : '계좌별 출금률 정액인출')}`, col: '#2563eb' }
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
        <div class="kpi-label">인출 요약 (${cfg.drawMode === 'mixed' ? '혼합 절세' : (cfg.drawMode === 'priority' ? '우선순위' : '정액출금')})</div>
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
    nhiBridge, nhiPost65, reSnap, liqAssets, reEvt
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

  if (cfg.reLink && cfg.reLink.enabled && reEvt) {
    if (reEvt.mode === 'sell') {
      rentCardBadge = `${reEvt.age}세 매각 (+${fmtCompact(reEvt.netProceeds)})`;
      rentCardColor = 'var(--col-purple)';
      rentCardLines.push(`<strong>매각 시나리오 (${reEvt.age}세 · ${reEvt.calYear}년):</strong> 예상 시세 <strong>${fmtCompact(reEvt.salePrice)}</strong>에서 보증금(${fmtCompact(reEvt.targetDeposit)})·비용(${fmtCompact(reEvt.sellCost)})을 차감한 <strong>순현금 ${fmtCompact(reEvt.netProceeds)}</strong>이 비연금 금융자산에 합산됩니다.`);
      rentCardLines.push(`매각 후 <strong>재산 건보료는 0원</strong>이 되며, 대신 임차 월세 <strong>월 ${fmtCompact(reEvt.postSellMonthlyRent)}</strong>가 은퇴 지출에 반영됩니다.`);
      if (reEvt.depReserve && reEvt.depReserve.principal > 0) {
        rentCardLines.push(`<strong>예상 증액보증금 (${reEvt.useDepReserve ? '합산 반영' : '별도 표기'}):</strong> 미계약 추정 원금 ${fmtCompact(reEvt.depReserve.principal)} (연 ${reEvt.depReserve.ratePct}% 운용 시 <strong>${fmtCompact(reEvt.depReserve.total)}</strong>) → 합산 가용현금 <strong>+${fmtCompact(reEvt.netProceeds + reEvt.depReserve.total)}</strong>.`);
      }
    } else if (reEvt.mode === 'live_in') {
      rentCardBadge = reEvt.loanCreated > 0 ? `퇴거대출 ${fmtCompact(reEvt.loanCreated)}` : '자체 현금 입주';
      rentCardColor = reEvt.loanCreated > 0 ? '#d97706' : 'var(--col-income)';
      rentCardLines.push(`<strong>실거주 입주 (${reEvt.age}세 · ${reEvt.calYear}년):</strong> 예상 보증금 <strong>${fmtCompact(reEvt.targetDeposit)}</strong> 전액 반환 시 비연금 <strong>${fmtCompact(reEvt.usedNp)}</strong>${cfg.reLink.fundingOrder === 'nonpen_then_isa' ? ` + ISA <strong>${fmtCompact(reEvt.usedIsa)}</strong>` : ''}이 차감됩니다.`);
      if (reEvt.loanCreated > 0) {
        rentCardLines.push(`부족분 <strong>${fmtCompact(reEvt.loanCreated)}</strong>은 퇴거자금대출(연 ${cfg.reLink.loanRatePct}% · ${cfg.reLink.loanYears}년)로 전환되어 <strong>월 ${fmtCompact(reEvt.loanPmtM)}</strong> 원리금이 발생합니다. 은퇴 전 DSR이 살아있을 때 입주하거나 보증금 상승(계약당 ${cfg.reLink.depositEscalationPct}%) 대비 비연금 저축 비중을 점검하세요.`);
      } else {
        rentCardLines.push(`대출 없이 보유 금융자산만으로 보증금 전액 반환이 가능합니다.`);
      }
      if (reEvt.depReserve && reEvt.depReserve.principal > 0) {
        rentCardLines.push(`<strong>예상 증액보증금 (${reEvt.useDepReserve ? '충당 반영' : '별도 표기'}):</strong> 미계약 추정 원금 ${fmtCompact(reEvt.depReserve.principal)}을 연 ${reEvt.depReserve.ratePct}%로 굴릴 시 <strong>${fmtCompact(reEvt.depReserve.total)}</strong>${!reEvt.useDepReserve ? ` (충당 가정 시 대출 <strong>${fmtCompact(reEvt.altLoanCreated)}</strong> · 월 ${fmtCompact(reEvt.altLoanPmtM)})` : ''}.`);
      }
    } else {
      rentCardBadge = `월세전환 ${cfg.reLink.convertRatioPct}% · 월 ${fmtCompact(reEvt.netMonthlyRentPost)}`;
      rentCardColor = 'var(--col-teal)';
      rentCardLines.push(`<strong>임대 유지 · 전월세 전환 (${reEvt.age}세 · ${reEvt.calYear}년):</strong> 예상 보증금 <strong>${fmtCompact(reEvt.targetDeposit)}</strong> 중 ${cfg.reLink.convertRatioPct}%인 <strong>${fmtCompact(reEvt.returnAmt)}</strong>을 반환하고 전환이율 <strong>연 ${cfg.reLink.convRatePct}%</strong>로 <strong>세전 월 ${fmtCompact(reEvt.grossMonthlyRent)} / 순월세 월 ${fmtCompact(reEvt.netMonthlyRentPost)}</strong>를 확보합니다.`);
      if (reEvt.loanCreated > 0) {
        rentCardLines.push(`반환 재원이 부족해 대출 <strong>${fmtCompact(reEvt.loanCreated)}</strong>(월 원리금 <strong>${fmtCompact(reEvt.loanPmtM)}</strong>)이 발생하므로, 전환이율(${cfg.reLink.convRatePct}%)과 대출금리(${cfg.reLink.loanRatePct}%) 차이를 확인해 전환 비율을 조정하세요.`);
      } else if (reEvt.returnAmt > 0) {
        rentCardLines.push(`반환액은 비연금 <strong>${fmtCompact(reEvt.usedNp)}</strong>${cfg.reLink.fundingOrder === 'nonpen_then_isa' ? ` + ISA <strong>${fmtCompact(reEvt.usedIsa)}</strong>` : ''}로 충당되며 대출 없이 월세가 확보됩니다. (세금 설정: ${cfg.reLink.taxMode === 'exempt' ? '1주택 비과세' : `분리과세 15.4% · 연 ${fmtCompact(reEvt.rentTaxPost)}`})`);
      } else {
        rentCardLines.push(`현재 전세(전환 0%) 유지 설정입니다. 월세 전환 슬라이더를 올려 보증금 축소와 월세 현금흐름의 손익분기점을 비교해 보세요.`);
      }
      if (reEvt.depReserve && reEvt.depReserve.principal > 0) {
        rentCardLines.push(`<strong>예상 증액보증금 (${reEvt.useDepReserve ? '충당 반영' : '별도 표기'}):</strong> 미계약 추정 원금 ${fmtCompact(reEvt.depReserve.principal)} (연 ${reEvt.depReserve.ratePct}% 운용 시 <strong>${fmtCompact(reEvt.depReserve.total)}</strong>)은 비연금 잔고와 분리 관리 중입니다.`);
      }
    }
  } else if (effRent > 0 && rentGap > 0) {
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
    cfg.drawMode === 'mixed'
      ? `<strong>혼합 절세인출 적용 중:</strong> 55세 전 계좌 동시 개시(65세 11년차 한도 해제·퇴직소득세 40% 감면 확보) + 매년 <strong>과세연금 1,500만 잔액비례 분산(1~10년차 120% 한도 방어)</strong> + 부족분은 <strong>연금저축2(0%)·ISA·퇴직금</strong>에서 혼합 충당합니다.`
      : `<strong>절세 인출 순서:</strong> <strong>1순위 연금저축2 비과세 원금(0%)</strong>(홈택스 <em>소득·세액공제 확인서</em> 제출 필수) → <strong>2순위 ISA(비과세·9.9%)</strong> → <strong>3~4순위 퇴직금 IRP·푸른씨앗 DC 원금</strong> 순으로 크레바스를 넘기면 건보료·종소세를 최소화할 수 있습니다.`,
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
      rentConversionRatePct: convRate,
      reLinkConfig: cfg.reLink || null,
      reLinkEvent: reEvt || null,
      pureFinNetWorth: liqAssets ? liqAssets.pureFinNetWorth : null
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
  try {
    renderGoalRetirementTabInner(container);
  } catch (err) {
    console.error('[renderGoalRetirementTab error]', err);
    const errMsg = typeof escapeFireAiHtml === 'function' ? escapeFireAiHtml(err && err.message ? err.message : String(err)) : String(err);
    container.innerHTML = `
      <div style="background:var(--surface); border:1px solid var(--col-expense); border-left:4px solid var(--col-expense); border-radius:12px; padding:14px 16px;">
        <div style="font-size:13px; font-weight:800; color:var(--col-expense); margin-bottom:5px;">⚠ 목표 · 은퇴 화면을 표시하는 중 오류가 발생했습니다.</div>
        <div style="font-size:11.5px; color:var(--text-muted); margin-bottom:10px; word-break:break-all;">${errMsg}</div>
        <div style="display:flex; gap:6px; flex-wrap:wrap;">
          <button type="button" class="btn-mini accent" id="fireErrRetryBtn">다시 시도</button>
          <button type="button" class="btn-mini" id="fireErrResetModeBtn">출금모드 기본값(혼합 절세)으로 복구</button>
        </div>
      </div>
    `;
    const rBtn = container.querySelector('#fireErrRetryBtn');
    if (rBtn) rBtn.addEventListener('click', () => renderGoalRetirementTab());
    const mBtn = container.querySelector('#fireErrResetModeBtn');
    if (mBtn) mBtn.addEventListener('click', () => {
      if (state && state.fireSimConfig) {
        state.fireSimConfig.drawMode = 'mixed';
        if (typeof saveState === 'function') saveState();
      }
      _fireViewModeOverride = 'auto';
      renderGoalRetirementTab();
    });
  }
}

function renderGoalRetirementTabInner(container) {
  ensureFireResizeListener();
  const isSimpleView = isFireSimpleView();
  if (_fireViewModeOverride === 'auto') _fireLastAutoIsSimple = isSimpleView;
  const aiCardsOpen = isSimpleView ? _fireSimpleAiCardsOpen : _fireDetailAiCardsOpen;

  const { currentYear: y, currentMonth: m } = state;
  const totalAsset = typeof getSectionTotal === 'function' ? getSectionTotal('asset', y, m) : 0;
  const totalDebt = typeof getSectionTotal === 'function' ? getSectionTotal('debt', y, m) : 0;
  const curNetWorth = Math.round(totalAsset - totalDebt);

  const cfg = getFireConfig();
  const rl = cfg.reLink || {};
  const autoBuckets = getAutoPensionAndIsaBuckets();
  const reSnap = getRealEstateLinkSnapshot();
  const liqAssets = getAutoLiquidFinancialAssets(autoBuckets);
  const isReLinked = !!(rl.enabled && reSnap.hasProperty);
  const startCapForSim = isReLinked ? liqAssets.pureFinNetWorth : curNetWorth;
  const reCurrentEquity = Math.max(0, reSnap.reMarketVal - (reSnap.currentDeposit || reSnap.baseDeposit));

  const autoRent = getActiveLeaseMonthlyRentTotal();
  const snap = getActualUserFinanceSnapshot(cfg.actualExpScope);
  const dcNps = projectDcAndNpsToRetire(cfg, autoBuckets);
  const autoDivStats = getAutoPensionDividendStats(autoBuckets);
  const bucketProj = projectPensionBucketsAndDividends(cfg, autoBuckets, dcNps, autoDivStats);

  const effDivMonthly = cfg.useAutoDiv ? bucketProj.autoRetireMonthlyDiv : cfg.extraMonthlyDiv;
  const effExtraOther = cfg.extraMonthlyOther;
  const effNpsMonthly = cfg.useAutoNps ? dcNps.estNpsMonthly : cfg.npsMonthlyManual;

  // 역산 1 & 2 (부동산·보증금 연동 ON이면 순수 금융자산 기준!) (v37.25)
  const baseAccRate = cfg.preset === 'my_actual' ? snap.overallSimRate : 5.0;
  let reqOverallRate = 0, reqPostRate = 0, simLow, simReq, simHigh, simBasePre;
  if (isReLinked) {
    reqOverallRate = solveRequiredOverallRateReLinked(cfg, reSnap, liqAssets, autoBuckets, dcNps, bucketProj);
    simBasePre = simulateReLinkedPureFin(cfg, reSnap, liqAssets, autoBuckets, dcNps, bucketProj, baseAccRate, 4.0);
    reqPostRate = solveRequiredPostRetireRateReLinked(cfg, reSnap, liqAssets, autoBuckets, dcNps, bucketProj, baseAccRate);
    simLow  = simulateReLinkedPureFin(cfg, reSnap, liqAssets, autoBuckets, dcNps, bucketProj, 3.0, Math.max(3.0, reqPostRate));
    simReq  = simulateReLinkedPureFin(cfg, reSnap, liqAssets, autoBuckets, dcNps, bucketProj, reqOverallRate, reqOverallRate);
    simHigh = simulateReLinkedPureFin(cfg, reSnap, liqAssets, autoBuckets, dcNps, bucketProj, 7.0, Math.max(4.5, reqPostRate));
  } else {
    const tmpRent = cfg.useAutoRent ? autoRent : cfg.extraMonthlyRent;
    const tmpExt = tmpRent + effExtraOther;
    reqOverallRate = solveRequiredOverallRate(curNetWorth, cfg, dcNps.dcYearlyList, tmpExt, effNpsMonthly);
    simBasePre = runFullRetirementSimulation(curNetWorth, cfg, autoBuckets, dcNps, bucketProj, baseAccRate, 4.0);
    reqPostRate = solveRequiredPostRetireRate(simBasePre.retireNetWorth, cfg, tmpExt, effNpsMonthly);
    simLow  = runFullRetirementSimulation(curNetWorth, cfg, autoBuckets, dcNps, bucketProj, 3.0, Math.max(3.0, reqPostRate));
    simReq  = runFullRetirementSimulation(curNetWorth, cfg, autoBuckets, dcNps, bucketProj, reqOverallRate, reqOverallRate);
    simHigh = runFullRetirementSimulation(curNetWorth, cfg, autoBuckets, dcNps, bucketProj, 7.0, Math.max(4.5, reqPostRate));
  }

  const reEvt = isReLinked ? (simReq.reEvent || null) : null;
  const effRent = isReLinked
    ? ((reEvt && reEvt.mode === 'rental') ? reEvt.netMonthlyRentPost : 0)
    : (cfg.useAutoRent ? autoRent : cfg.extraMonthlyRent);
  const effExternalMonthly = effRent + effExtraOther;

  // 계좌별 미래 잔고·인출·고갈 타임라인 계산 (v37.25 부동산 연동 반영)
  const traj = simulateBucketTrajectories(cfg, autoBuckets, dcNps, bucketProj, effRent, effExtraOther, effDivMonthly, effNpsMonthly, reSnap, liqAssets);
  _lastFireModalCtx = { cfg, autoBuckets, dcNps, bucketProj, traj };
  const _openFireModal = document.getElementById('fireBucketTrendModal');
  if (_openFireModal && _openFireModal.classList.contains('open')) {
    renderFireBucketTrendModalContent(_openFireModal.dataset.activeKey || 'all');
  }

  const effDivYieldPct = cfg.useAutoDiv
    ? bucketProj.weightedRetireDivYield
    : (simBasePre.retireNetWorth > 0 ? Number(((effDivMonthly * 12 / simBasePre.retireNetWorth) * 100).toFixed(2)) : 0);
  const postExDivGap = Number(Math.max(0, reqPostRate - effDivYieldPct).toFixed(2));

  // 크레바스 첫해 및 65세+ 실제 월 현금흐름 (선택된 출금모드 + 연동 순월세 + 비연금 인출 반영)
  const firstPostRow = traj.allSeries.find(p => p.age === cfg.retireAge + 1) || { draw: 0, nonPenDraw: 0, netRent: effRent * 12, loanPmt: 0, postSellRent: 0, taxIncDraw: 0 };
  const npsPostRow = traj.allSeries.find(p => p.age === Math.max(cfg.retireAge + 1, cfg.npsStartAge)) || firstPostRow;
  const manualDivExtra = cfg.useAutoDiv ? 0 : effDivMonthly;
  const effFirstRentM = isReLinked ? Math.round((firstPostRow.netRent || 0) / 12) : effRent;
  const effNpsRentM = isReLinked ? Math.round((npsPostRow.netRent || 0) / 12) : effRent;
  const effFirstDrawM = Math.round(((firstPostRow.draw || 0) + (firstPostRow.nonPenDraw || 0)) / 12);
  const effNpsDrawM = Math.round(((npsPostRow.draw || 0) + (npsPostRow.nonPenDraw || 0)) / 12);
  const isTrajDrawMode = cfg.drawMode !== 'rate';
  const effBridgeMonthlyIn = isTrajDrawMode
    ? effFirstDrawM + effFirstRentM + effExtraOther + manualDivExtra
    : (simReq.bridgeMonthlyIn || (effFirstDrawM + effFirstRentM + effExtraOther + manualDivExtra));
  const effPost65MonthlyIn = isTrajDrawMode
    ? effNpsDrawM + effNpsRentM + effExtraOther + manualDivExtra + effNpsMonthly
    : (simReq.post65MonthlyIn || (effNpsDrawM + effNpsRentM + effExtraOther + manualDivExtra + effNpsMonthly));
  const effBridgeOutM = cfg.retireMonthlySpend + Math.round(((firstPostRow.loanPmt || 0) + (firstPostRow.postSellRent || 0)) / 12);
  const bridgeGap = effBridgeMonthlyIn - effBridgeOutM;

  // 연금수입(계좌 인출 + 국민연금) 및 2026 기준 연간 예상 건보료(지역가입자 · 장기요양 포함)
  const bridgePensionMonthly = isTrajDrawMode
    ? Math.round((firstPostRow.draw || 0) / 12)
    : Math.round(((simReq.privateTaxableAnnual || 0) + (simReq.taxFreeOrReducedAnnual || 0)) / 12);
  const post65BucketMonthly = Math.round((npsPostRow.draw || 0) / 12);
  const post65PensionMonthly = post65BucketMonthly + effNpsMonthly;

  const nhiCtx = isReLinked ? {
    overrideMarketVal: (reEvt && reEvt.mode === 'sell') ? 0 : reSnap.reMarketVal,
    bizReg: rl.bizReg,
    rentIsExempt: rl.taxMode === 'exempt' || (reEvt && reEvt.mode !== 'rental')
  } : null;
  const nhiRentForCalc = isReLinked ? ((reEvt && reEvt.mode === 'rental') ? reEvt.grossMonthlyRent : 0) : effRent;
  const nhiBridge = estimateRetireeAnnualHealthIns(cfg, nhiRentForCalc, effDivMonthly, effExtraOther, effNpsMonthly, false, nhiCtx);
  const nhiPost65 = estimateRetireeAnnualHealthIns(cfg, nhiRentForCalc, effDivMonthly, effExtraOther, effNpsMonthly, true, nhiCtx);
  const nhiTooltip = `2026 지역가입자 추정 (건보 7.19% + 장기요양 13.14% · 사적연금/ISA 제외${isReLinked && rl.taxMode === 'exempt' ? ' · 1주택 비과세 임대소득 제외' : ''})\n`
    + `· ${cfg.retireAge}~${cfg.npsStartAge - 1}세: 연 ${fmtCompact(nhiBridge.annualTotal)} (월 ${fmtCompact(nhiBridge.monthlyTotal)} = 소득 ${fmtCompact(nhiBridge.monthlyIncomeNhi)} + 재산 ${fmtCompact(nhiBridge.monthlyPropNhi)} + 요양 ${fmtCompact(Math.round(nhiBridge.annualLtc / 12))})\n`
    + `· ${cfg.npsStartAge}세+(국민연금 50% 반영): 연 ${fmtCompact(nhiPost65.annualTotal)} (월 ${fmtCompact(nhiPost65.monthlyTotal)} = 소득 ${fmtCompact(nhiPost65.monthlyIncomeNhi)} + 재산 ${fmtCompact(nhiPost65.monthlyPropNhi)} + 요양 ${fmtCompact(Math.round(nhiPost65.annualLtc / 12))})`
    + (nhiPost65.reMarketVal > 0 ? `\n· 부동산 시세 ${fmtCompact(nhiPost65.reMarketVal)} (추정 과표 ${fmtCompact(nhiPost65.propTaxBase)} · 1억 공제)` : '\n· 매각 완료로 재산 건보료 0원 반영');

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

  const histData = buildFireHistoricalTimeline(cfg, autoBuckets);
  const curCalYear = histData.curYear;
  const retireCalYear = curCalYear + Math.max(0, cfg.retireAge - cfg.curAge);
  const npsCalYear = curCalYear + Math.max(0, cfg.npsStartAge - cfg.curAge);
  const endCalYearAll = curCalYear + Math.max(1, cfg.lifeExpectancy - cfg.curAge);
  const horizonMode = _fireChartHorizon === 'all' ? 'all' : 'focus';
  const focusEndCalYear = Math.min(endCalYearAll, Math.max(retireCalYear + 10, curCalYear + 16));

  let w = 640, h = 215;
  let lifeChartSvgHtml = '';
  let lifeChartLegendHtml = '';
  let lifeChartSubFooterHtml = '';
  let lifeChartRangeBtnsHtml = '';

  if (!isBucketsChart) {
    const lx = 52, rx = 615, ty = 18, by = 182;
    const spanAge = Math.max(1, cfg.lifeExpectancy - cfg.curAge);
    const mapX = (age) => lx + ((age - cfg.curAge) / spanAge) * (rx - lx);
    const retX = mapX(cfg.retireAge);
    const npsX = mapX(cfg.npsStartAge);
    const xLabels = [];
    for (let a = cfg.curAge; a <= cfg.lifeExpectancy; a += 5) {
      xLabels.push(`<text x="${mapX(a).toFixed(1)}" y="${h - 8}" text-anchor="middle" font-size="10" font-weight="700" fill="var(--text-muted)">${a}세</text>`);
    }

    const netRePts = (isReLinked && simReq.pts.some(p => p.netWithRe !== undefined))
      ? simReq.pts.map(p => ({ age: p.age, val: p.netWithRe }))
      : [];
    const allVals = [
      ...simLow.pts.map(p => p.val),
      ...simReq.pts.map(p => p.val),
      ...simHigh.pts.map(p => p.val),
      ...netRePts.map(p => p.val)
    ];
    const maxV = Math.max(...allVals, 1);
    const hi = maxV * 1.08;
    const mapY = (v) => by - (Math.max(0, v) / Math.max(1, hi)) * (by - ty);
    const toPoly = (arr) => arr.map(p => `${mapX(p.age).toFixed(1)},${mapY(p.val).toFixed(1)}`).join(' ');
    const midY = mapY(hi * 0.5);
    const actLineX = (isReLinked && reEvt) ? mapX(reEvt.age) : null;

    lifeChartLegendHtml = `
      <span style="color:var(--col-teal);">● 보수 3%</span>
      <span style="color:var(--col-income);">● ${isReLinked ? '순수금융 ' : ''}역산 ${reqOverallRate.toFixed(1)}%</span>
      <span style="color:var(--col-purple);">● 적극 7%</span>
      ${netRePts.length ? `<span style="color:#64748b;">┄ 총순자산(부동산포함)</span>` : ''}
      <span style="color:var(--col-debt);">┆ ${cfg.retireAge}세 은퇴</span>
      <span style="color:var(--col-asset);">┆ ${cfg.npsStartAge}세 국민연금</span>
    `;
    const svgInner = `
      <line x1="${lx}" y1="${midY.toFixed(1)}" x2="${rx}" y2="${midY.toFixed(1)}" stroke="var(--border)" stroke-width="0.8" stroke-dasharray="2 3" />
      <line x1="${retX.toFixed(1)}" y1="${ty}" x2="${retX.toFixed(1)}" y2="${by}" stroke="var(--col-debt)" stroke-width="1.5" stroke-dasharray="4 3" />
      <line x1="${npsX.toFixed(1)}" y1="${ty}" x2="${npsX.toFixed(1)}" y2="${by}" stroke="var(--col-asset)" stroke-width="1.2" stroke-dasharray="3 3" />
      ${actLineX !== null && Math.abs(actLineX - retX) > 2 ? `<line x1="${actLineX.toFixed(1)}" y1="${ty}" x2="${actLineX.toFixed(1)}" y2="${by}" stroke="#d97706" stroke-width="1.3" stroke-dasharray="2 2" /><text x="${actLineX.toFixed(1)}" y="${ty + 10}" text-anchor="middle" font-size="9" font-weight="700" fill="#d97706">${reEvt.mode === 'sell' ? '매각' : (reEvt.mode === 'live_in' ? '입주' : '전환')}</text>` : ''}
      ${netRePts.length ? `<polyline fill="none" stroke="#64748b" stroke-width="1.6" stroke-dasharray="5 3" points="${toPoly(netRePts)}" />` : ''}
      <polyline fill="none" stroke="var(--col-teal)" stroke-width="2" points="${toPoly(simLow.pts)}" />
      <polyline fill="none" stroke="var(--col-income)" stroke-width="2.8" points="${toPoly(simReq.pts)}" />
      <polyline fill="none" stroke="var(--col-purple)" stroke-width="2" points="${toPoly(simHigh.pts)}" />
      <text x="${lx - 4}" y="${ty + 6}" text-anchor="end" font-size="9.5" fill="var(--text-muted)">${fmtCompact(hi)}</text>
      <text x="${lx - 4}" y="${midY.toFixed(1)}" text-anchor="end" font-size="9" fill="var(--text-muted)">${fmtCompact(Math.round(hi * 0.5))}</text>
      <text x="${lx - 4}" y="${by}" text-anchor="end" font-size="9.5" fill="var(--text-muted)">0원</text>
      ${xLabels.join('')}
    `;
    lifeChartSvgHtml = `<svg viewBox="0 0 ${w} ${h}" style="width:100%; height:${isSimpleView ? '185px' : '220px'}; display:block;">${svgInner}</svg>`;
  } else {
    // ================= OPTION B: X-AXIS SYNCHRONIZED 2-TIER FULL-WIDTH CHART (2020 ~ RETIREMENT ~ LIFE) =================
    const startCalYear = histData.startYear;
    const visEndYear = horizonMode === 'all' ? endCalYearAll : focusEndCalYear;
    const trajByCalYear = new Map();
    (traj.allSeries || []).forEach((pt, idx) => trajByCalYear.set(pt.calYear, idx));
    const salGrowth = (Number(cfg.salaryGrowthPct) || 0) / 100;
    const targetAnnualSpend = Math.max(0, Math.round(cfg.retireMonthlySpend * 12));
    const npsBarCol = '#f59e0b';

    // Build unified timeline from 2020 to endCalYearAll
    const fullTimeline = [];
    let combDepletedAge = null;
    let combDepletedYear = null;
    let combHadFunds = false;
    let combRetireBal = 0;
    let combTotalDraw = 0;

    for (let yr = startCalYear; yr <= endCalYearAll; yr++) {
      const age = cfg.curAge + (yr - curCalYear);
      const isHist = yr <= curCalYear;
      const isRet = yr > retireCalYear;
      const balByK = {};
      const drawByK = {};
      let sumSelBal = 0;
      let sumSelDraw = 0;
      let rentIn = 0;
      let nonPenDraw = 0;
      let otherExtIn = 0;
      let loanPmt = 0;
      let postSellRent = 0;

      if (yr < curCalYear) {
        const snapY = histData.bucketBalByYear[yr] || {};
        FIRE_BUCKET_KEYS.forEach(k => {
          balByK[k] = Math.max(0, Math.round(Number(snapY[k]) || 0));
          drawByK[k] = 0;
        });
      } else {
        const tIdx = trajByCalYear.get(yr);
        const refAll = (tIdx !== undefined && traj.allSeries[tIdx]) ? traj.allSeries[tIdx] : null;
        FIRE_BUCKET_KEYS.forEach(k => {
          const pt = (tIdx !== undefined && traj.series[k]) ? traj.series[k][tIdx] : null;
          balByK[k] = pt ? Math.max(0, Math.round(pt.endBal || 0)) : 0;
          drawByK[k] = pt ? Math.max(0, Math.round(pt.draw || 0)) : 0;
        });
        if (refAll) {
          rentIn = isReLinked ? Math.max(0, Number(refAll.netRent) || 0) : (isRet ? Math.round(effRent * 12) : 0);
          nonPenDraw = isRet ? Math.max(0, Math.round(Number(refAll.nonPenDraw) || 0)) : 0;
          otherExtIn = isRet ? Math.max(0, Math.round((effExtraOther + manualDivExtra) * 12)) : 0;
          loanPmt = Number(refAll.loanPmt) || 0;
          postSellRent = Number(refAll.postSellRent) || 0;
        }
      }

      selectedKeys.forEach(k => {
        sumSelBal += balByK[k] || 0;
        sumSelDraw += drawByK[k] || 0;
      });
      if (yr >= curCalYear) {
        if (sumSelBal > 0) combHadFunds = true;
        if (yr === retireCalYear) combRetireBal = sumSelBal;
        if (isRet) {
          combTotalDraw += sumSelDraw;
          if (sumSelBal <= 0 && combHadFunds && combDepletedAge === null) {
            combDepletedAge = age;
            combDepletedYear = yr;
          }
        }
      }

      let earnedIn = 0;
      let earnedGrossRef = 0;
      if (!isRet) {
        if (isHist) {
          earnedIn = Math.max(0, Math.round(Number(histData.earnedByYear[yr]) || 0));
          earnedGrossRef = earnedIn > 0 ? Math.round(earnedIn / Math.max(0.5, histData.netToGrossRatio || 0.82)) : 0;
        } else {
          earnedGrossRef = Math.round(cfg.baseSalary2026 * Math.pow(1 + salGrowth, yr - curCalYear));
          earnedIn = Math.round(earnedGrossRef * histData.netToGrossRatio);
        }
      }
      const npsIn = (isRet && showNpsBar && age >= cfg.npsStartAge) ? npsAnnualAmt : 0;
      const totalBarIn = isRet ? (sumSelDraw + nonPenDraw + rentIn + otherExtIn + npsIn) : earnedIn;

      // v38.04: 연도별 연간 소득세 + 지역가입자 건보료(장기요양 포함) 계산
      let pensionTax = 0;
      let sevTax = 0;
      let rentTaxYr = 0;
      let npsTaxYr = 0;
      let incomeTaxYr = 0;
      let nhiTaxYr = 0;
      let preRetTaxIns = 0;
      let over120SumYr = 0;
      let taxIncDrawYr = 0;
      let isOver15MYr = false;

      if (!isRet) {
        preRetTaxIns = Math.max(0, earnedGrossRef - earnedIn);
      } else {
        const tIdx2 = trajByCalYear.get(yr);
        const refAll2 = (tIdx2 !== undefined && traj.allSeries[tIdx2]) ? traj.allSeries[tIdx2] : null;
        taxIncDrawYr = refAll2 ? Math.max(0, Number(refAll2.taxIncDraw) || 0) : 0;
        isOver15MYr = taxIncDrawYr > 15000000;

        // 1) 사적연금 소득세 (55~69세 5.5% · 70대 4.4% · 80대+ 3.3% · 1,500만 초과/120% 초과 16.5%)
        const agePenRate = age >= 80 ? 0.033 : (age >= 70 ? 0.044 : 0.055);
        FIRE_BUCKET_KEYS.forEach(k => {
          const pt = (tIdx2 !== undefined && traj.series[k]) ? traj.series[k][tIdx2] : null;
          if (!pt) return;
          if (pt.over120Amt > 0) over120SumYr += Number(pt.over120Amt) || 0;
          // 2) 퇴직금 원금(이연퇴직소득) 퇴직소득세 추정 (1~10년차 30% 감면 ≈ 3.5%, 11년차+ 40% 감면 ≈ 3.0%)
          if ((k === 'dcSeed' || k === 'sevIrp') && pt.taxExcDraw > 0) {
            const sAge = Math.max(55, Number(cfg.buckets[k].startAge) || cfg.retireAge);
            const yrIdx = age >= sAge ? (age - sAge + 1) : 1;
            sevTax += Math.round(pt.taxExcDraw * (yrIdx >= 11 ? 0.030 : 0.035));
          }
        });
        const normalTaxInc = Math.max(0, taxIncDrawYr - over120SumYr);
        pensionTax = Math.round(
          over120SumYr * 0.165
          + Math.min(15000000, normalTaxInc) * agePenRate
          + Math.max(0, normalTaxInc - 15000000) * 0.165
        );

        // 3) 임대소득세 (연동 과세 설정 시)
        if (isReLinked && reEvt && reEvt.mode === 'rental' && age >= reEvt.age) {
          rentTaxYr = Math.max(0, Math.round(Number(reEvt.rentTaxPost) || 0));
        }

        // 4) 국민연금 공적연금 소득세 간이 추정 (연금소득공제 + 기본공제 150만)
        const npsGrossYr = age >= cfg.npsStartAge ? npsAnnualAmt : 0;
        if (npsGrossYr > 0) {
          let penDed = 0;
          if (npsGrossYr <= 3500000) penDed = npsGrossYr;
          else if (npsGrossYr <= 7000000) penDed = 3500000 + (npsGrossYr - 3500000) * 0.4;
          else if (npsGrossYr <= 14000000) penDed = 4900000 + (npsGrossYr - 7000000) * 0.2;
          else penDed = Math.min(9000000, 6300000 + (npsGrossYr - 14000000) * 0.1);
          const npsTaxBase = Math.max(0, npsGrossYr - penDed - 1500000);
          npsTaxYr = Math.round(npsTaxBase <= 14000000 ? npsTaxBase * 0.066 : (14000000 * 0.066 + (npsTaxBase - 14000000) * 0.165));
        }

        incomeTaxYr = pensionTax + sevTax + rentTaxYr + npsTaxYr;
        nhiTaxYr = age >= cfg.npsStartAge ? nhiPost65.annualTotal : nhiBridge.annualTotal;
      }
      const totalTaxBurden = isRet ? (incomeTaxYr + nhiTaxYr) : preRetTaxIns;

      fullTimeline.push({
        year: yr,
        age,
        isHist,
        isRet,
        balByK,
        drawByK,
        sumSelBal,
        sumSelDraw,
        nonPenDraw,
        otherExtIn,
        earnedIn,
        earnedGrossRef,
        rentIn,
        npsIn,
        loanPmt,
        postSellRent,
        totalBarIn,
        pensionTax,
        sevTax,
        rentTaxYr,
        npsTaxYr,
        incomeTaxYr,
        nhiTaxYr,
        preRetTaxIns,
        over120SumYr,
        taxIncDrawYr,
        isOver15MYr,
        totalTaxBurden
      });
    }

    const combCurBal = selectedKeys.reduce((s, k) => s + ((traj.stats[k] && traj.stats[k].curBal) || 0), 0);
    const combEndBal = fullTimeline.length ? fullTimeline[fullTimeline.length - 1].sumSelBal : 0;

    const visRows = fullTimeline.filter(r => r.year <= visEndYear);
    const nCols = Math.max(1, visRows.length);
    const padL = 64, padR = 24;
    const minColW = isSimpleView ? 24 : (horizonMode === 'all' ? 27 : 34);
    const svgW = Math.max(isSimpleView ? 640 : 1120, padL + padR + nCols * minColW);
    const tTop = 34, tH = isSimpleView ? 132 : 154;
    const tBase = tTop + tH;
    const divY = tBase + 18;
    const bTop = divY + 18, bH = isSimpleView ? 132 : 156;
    const bBase = bTop + bH; // 0원 기준선 (위 +소득 / 아래 -세금·건보료)
    const bNegH = isSimpleView ? 54 : 66;
    const bBot = bBase + bNegH;
    const svgH = bBot + 34;
    const plotW = svgW - padL - padR;
    const colW = plotW / nCols;
    const barW = Math.max(11, Math.min(30, colW * 0.68));

    // Top Tier Y Scale (Balance)
    let maxBal = 10000;
    if (chartViewStyle === 'sum' || isAllSelected) {
      visRows.forEach(r => { if (r.sumSelBal > maxBal) maxBal = r.sumSelBal; });
    } else {
      visRows.forEach(r => {
        selectedKeys.forEach(k => { if ((r.balByK[k] || 0) > maxBal) maxBal = r.balByK[k]; });
      });
    }
    const hiBal = maxBal * 1.18;
    const yBal = v => tBase - (Math.max(0, v) / Math.max(1, hiBal)) * tH;

    // Bottom Tier Y Scale (Annual Cashflow: Earned Income -> Retirement Inflows + Target Spend)
    let maxCF = Math.max(targetAnnualSpend, 10000);
    visRows.forEach(r => { if (r.totalBarIn > maxCF) maxCF = r.totalBarIn; });
    const hiCF = maxCF * 1.16;
    const yCF = v => bBase - (Math.max(0, v) / Math.max(1, hiCF)) * bH;

    // Tier 3 Y Scale (Post-Retirement Annual Tax + Health Insurance)
    const retVisRows = visRows.filter(r => r.isRet);
    let maxRetTax = 1000000;
    retVisRows.forEach(r => { if (r.totalTaxBurden > maxRetTax) maxRetTax = r.totalTaxBurden; });
    const hiTax = maxRetTax * 1.24;
    const retAllRows = fullTimeline.filter(r => r.isRet);
    const totalLifeIncomeTax = retAllRows.reduce((s, r) => s + r.incomeTaxYr, 0);
    const totalLifeNhiTax = retAllRows.reduce((s, r) => s + r.nhiTaxYr, 0);
    const avgRetAnnualTax = retAllRows.length ? Math.round((totalLifeIncomeTax + totalLifeNhiTax) / retAllRows.length) : 0;

    const colCenter = idx => padL + idx * colW + colW / 2;
    const curIdx = visRows.findIndex(r => r.year === curCalYear);
    const retIdx = visRows.findIndex(r => r.year === retireCalYear);
    const npsIdx = visRows.findIndex(r => r.year === npsCalYear);

    const xCurDivider = curIdx >= 0 ? (padL + (curIdx + 1) * colW) : padL;
    const xRetDivider = retIdx >= 0 ? (padL + (retIdx + 1) * colW) : (svgW - padR);
    const xNpsLine = npsIdx >= 0 ? colCenter(npsIdx) : null;

    const svgParts = [];

    // Phase background shading spanning Tier 1 & bidirectional Tier 2
    [[tTop, tH], [bTop, bH + bNegH]].forEach(([y0, hh]) => {
      if (curIdx >= 0) {
        svgParts.push(`<rect x="${padL}" y="${y0}" width="${(xCurDivider - padL).toFixed(1)}" height="${hh}" fill="var(--surface-2)" fill-opacity="0.82"/>`);
      }
      if (retIdx >= 0 && xRetDivider < svgW - padR) {
        svgParts.push(`<rect x="${xRetDivider.toFixed(1)}" y="${y0}" width="${(svgW - padR - xRetDivider).toFixed(1)}" height="${hh}" fill="rgba(124,58,237,0.045)"/>`);
      }
    });
    // Subtle tint for negative tax/NHI zone below 0원 baseline
    svgParts.push(`<rect x="${padL}" y="${bBase}" width="${plotW.toFixed(1)}" height="${bNegH}" fill="rgba(225,29,72,0.032)"/>`);

    // Zone titles at very top
    if (curIdx >= 0) {
      svgParts.push(`<text x="${((padL + xCurDivider) / 2).toFixed(1)}" y="18" text-anchor="middle" font-size="11" font-weight="800" fill="var(--text-sub)">실적 구간 (${startCalYear}~${curCalYear})</text>`);
    }
    if (retIdx > curIdx) {
      svgParts.push(`<text x="${((xCurDivider + xRetDivider) / 2).toFixed(1)}" y="18" text-anchor="middle" font-size="11" font-weight="800" fill="var(--col-teal)">은퇴 준비 · 근로소득 (${curCalYear + 1}~${retireCalYear})</text>`);
    }
    if (retIdx >= 0 && xRetDivider < svgW - padR - 40) {
      svgParts.push(`<text x="${((xRetDivider + svgW - padR) / 2).toFixed(1)}" y="18" text-anchor="middle" font-size="11" font-weight="800" fill="var(--col-purple)">은퇴 후 연금 · 인출 (${retireCalYear + 1}~${visEndYear})</text>`);
    }

    // --- TOP TIER: Account Balance Curves ---
    svgParts.push(`<text x="${padL + 8}" y="${tTop + 14}" font-size="11" font-weight="900" fill="var(--text)">① 계좌별 잔고 곡선 (${chartViewStyle === 'sum' ? '선택 합산' : (isAllSelected ? '합계 + 6계좌 개별' : '선택 계좌 비교')})</text>`);
    [0, 1 / 3, 2 / 3, 1].forEach(frac => {
      const gy = tBase - tH * frac;
      svgParts.push(`<line x1="${padL}" y1="${gy.toFixed(1)}" x2="${svgW - padR}" y2="${gy.toFixed(1)}" stroke="var(--border)" stroke-dasharray="${frac === 0 ? '' : '3 3'}" stroke-width="${frac === 0 ? '1' : '0.85'}"/>`);
      svgParts.push(`<text x="${padL - 8}" y="${(gy + 3.5).toFixed(1)}" text-anchor="end" font-size="9.5" font-weight="700" fill="var(--text-muted)">${frac === 0 ? '0' : fmtCompact(Math.round(hiBal * frac))}</text>`);
    });

    if (chartViewStyle === 'sum') {
      const col = '#2563eb';
      const ptsStr = visRows.map((r, i) => `${colCenter(i).toFixed(1)},${yBal(r.sumSelBal).toFixed(1)}`).join(' ');
      const areaStr = `${colCenter(0).toFixed(1)},${tBase} ${ptsStr} ${colCenter(nCols - 1).toFixed(1)},${tBase}`;
      svgParts.push(`<polygon points="${areaStr}" fill="${col}" fill-opacity="0.11"/>`);
      svgParts.push(`<polyline fill="none" stroke="${col}" stroke-width="2.8" stroke-linejoin="round" stroke-linecap="round" points="${ptsStr}"/>`);
    } else {
      // Subtle total sum area + bold dark curve when multiple accounts selected
      if (selectedKeys.length > 1) {
        const sumPts = visRows.map((r, i) => `${colCenter(i).toFixed(1)},${yBal(r.sumSelBal).toFixed(1)}`).join(' ');
        const sumArea = `${colCenter(0).toFixed(1)},${tBase} ${sumPts} ${colCenter(nCols - 1).toFixed(1)},${tBase}`;
        svgParts.push(`<polygon points="${sumArea}" fill="#2563eb" fill-opacity="0.06"/>`);
        svgParts.push(`<polyline fill="none" stroke="var(--text)" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round" points="${sumPts}"><title>선택 계좌 합계 · 현재 ${fmtCompact(combCurBal)} → ${cfg.retireAge}세 ${fmtCompact(combRetireBal)}</title></polyline>`);
      }
      const isSingle = selectedKeys.length === 1;
      selectedKeys.forEach(k => {
        const mObj = FIRE_BUCKET_META.find(x => x.key === k);
        const st = traj.stats[k] || {};
        const hasAny = visRows.some(r => (r.balByK[k] || 0) > 0);
        if (!hasAny && isAllSelected) return;
        const col = mObj ? mObj.col : '#2563eb';
        const ptsStr = visRows.map((r, i) => `${colCenter(i).toFixed(1)},${yBal(r.balByK[k] || 0).toFixed(1)}`).join(' ');
        if (isSingle) {
          const areaStr = `${colCenter(0).toFixed(1)},${tBase} ${ptsStr} ${colCenter(nCols - 1).toFixed(1)},${tBase}`;
          svgParts.push(`<polygon points="${areaStr}" fill="${col}" fill-opacity="0.11"/>`);
        }
        svgParts.push(`<polyline fill="none" stroke="${col}" stroke-width="${isSingle ? '2.8' : '1.9'}" stroke-linejoin="round" stroke-linecap="round" points="${ptsStr}"><title>${mObj ? mObj.name : k} · 현재 ${fmtCompact(st.curBal)} → 은퇴 ${fmtCompact(st.retireBal)} · ${st.depletedAge ? `${st.depletedAge}세 고갈` : `${cfg.lifeExpectancy}세 유지`}</title></polyline>`);
        if (st.depletedYear && st.depletedYear <= visEndYear) {
          const dIdx = visRows.findIndex(r => r.year === st.depletedYear);
          if (dIdx >= 0) {
            const dx = colCenter(dIdx);
            svgParts.push(`<circle cx="${dx.toFixed(1)}" cy="${tBase}" r="3.8" fill="${col}" stroke="var(--surface)" stroke-width="1.3"><title>${mObj ? mObj.shortName : k} · ${st.depletedAge}세(${st.depletedYear}년) 고갈</title></circle>`);
          }
        }
      });
    }

    // Milestone labels on top total/selected curve
    const markYears = [
      { idx: 0, prefix: '' },
      { idx: curIdx, prefix: '현재 ' },
      { idx: retIdx, prefix: '은퇴 ' },
      { idx: nCols - 1, prefix: '' }
    ];
    const usedMarkIdx = new Set();
    markYears.forEach(({ idx, prefix }) => {
      if (idx < 0 || idx >= nCols || usedMarkIdx.has(idx)) return;
      usedMarkIdx.add(idx);
      const r = visRows[idx];
      const v = r.sumSelBal;
      if (idx === 0 && v <= 0) return;
      const cx = colCenter(idx);
      const cy = yBal(v);
      const dx = idx === nCols - 1 ? -10 : (idx === retIdx ? -6 : 0);
      svgParts.push(`<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="4" fill="var(--surface)" stroke="var(--text)" stroke-width="2.2"/>`);
      svgParts.push(`<text x="${(cx + dx).toFixed(1)}" y="${Math.max(tTop + 12, cy - 8).toFixed(1)}" text-anchor="middle" font-size="9.5" font-weight="900" fill="var(--text)" stroke="var(--surface)" stroke-width="2.5" paint-order="stroke">${prefix}${fmtCompact(v)}</text>`);
    });

    // Divider line between Top Tier & Bottom Tier
    svgParts.push(`<line x1="${padL}" y1="${divY}" x2="${svgW - padR}" y2="${divY}" stroke="var(--border-strong)" stroke-width="1"/>`);

    // --- BOTTOM TIER: Annual Earned Income -> Retirement Pension & Withdrawal Bars ---
    const hasAnyNonPenDraw = visRows.some(r => r.isRet && r.nonPenDraw > 0);
    const hasAnyOtherExt = visRows.some(r => r.isRet && r.otherExtIn > 0);
    const nonPenBarCol = '#94a3b8';
    const otherExtBarCol = '#ec4899';
    const firstRetRow = visRows.find(r => r.isRet);
    const firstRetExtraOut = firstRetRow ? ((firstRetRow.loanPmt || 0) + (firstRetRow.postSellRent || 0)) : 0;
    const taxIncomeCol = '#e11d48';
    const taxNhiCol = '#f97316';
    svgParts.push(`<text x="${padL + 8}" y="${bTop + 14}" font-size="11" font-weight="900" fill="var(--text)">② 연간 현금흐름(+) · 세금/건보료(-): ${hasAnyNonPenDraw ? '일반자산·' : ''}계좌출금·월세·국민연금 vs 소득세·건보료</text>`);
    const rightBadges = [];
    if (targetAnnualSpend > 0) {
      rightBadges.push(firstRetExtraOut > 0
        ? `┄ 생활비 연 ${fmtCompact(targetAnnualSpend)} (+${fmtCompact(firstRetExtraOut)})`
        : `┄ 목표생활비 연 ${fmtCompact(targetAnnualSpend)}`);
    }
    if (retAllRows.length > 0) {
      rightBadges.push(`세부담 평균 -연 ${fmtCompact(avgRetAnnualTax)}`);
    }
    if (rightBadges.length) {
      svgParts.push(`<text x="${svgW - padR - 4}" y="${bTop + 14}" text-anchor="end" font-size="9.8" font-weight="800" fill="#e11d48">${rightBadges.join('  ·  ')}</text>`);
    }
    // Positive Y gridlines above 0원 baseline
    [1 / 3, 2 / 3, 1].forEach(frac => {
      const gy = bBase - bH * frac;
      svgParts.push(`<line x1="${padL}" y1="${gy.toFixed(1)}" x2="${svgW - padR}" y2="${gy.toFixed(1)}" stroke="var(--border)" stroke-dasharray="3 3" stroke-width="0.85"/>`);
      svgParts.push(`<text x="${padL - 8}" y="${(gy + 3.5).toFixed(1)}" text-anchor="end" font-size="9.5" font-weight="700" fill="var(--text-muted)">+${fmtCompact(Math.round(hiCF * frac))}</text>`);
    });
    // Zero baseline separating (+) income and (-) tax/NHI
    svgParts.push(`<line x1="${padL}" y1="${bBase}" x2="${svgW - padR}" y2="${bBase}" stroke="var(--text-muted)" stroke-width="1.25"/>`);
    svgParts.push(`<text x="${padL - 8}" y="${(bBase + 3.5).toFixed(1)}" text-anchor="end" font-size="9.5" font-weight="800" fill="var(--text)">0</text>`);
    // Negative Y gridlines below 0원 baseline (scaled to hiTax for clear visibility)
    [0.5, 1].forEach(frac => {
      const gy = bBase + bNegH * frac;
      svgParts.push(`<line x1="${padL}" y1="${gy.toFixed(1)}" x2="${svgW - padR}" y2="${gy.toFixed(1)}" stroke="rgba(225,29,72,0.22)" stroke-dasharray="${frac === 1 ? '' : '3 3'}" stroke-width="${frac === 1 ? '0.9' : '0.75'}"/>`);
      svgParts.push(`<text x="${padL - 8}" y="${(gy + 3.2).toFixed(1)}" text-anchor="end" font-size="8.8" font-weight="700" fill="#ea580c">-${fmtCompact(Math.round(hiTax * frac))}</text>`);
    });

    visRows.forEach((r, i) => {
      const cx = colCenter(i);
      const bx = cx - barW / 2;

      if (!r.isRet) {
        if (r.earnedIn > 0) {
          const bh = Math.max(2, (r.earnedIn / hiCF) * bH);
          const fill = r.isHist ? '#10b981' : '#34d399';
          const op = r.isHist ? '0.92' : '0.70';
          const tip = r.isHist
            ? `${r.year}년(${r.age}세 · 실적) · 근로소득 ${fmtNum(r.earnedIn)}원 · 선택계좌 잔고 ${fmtCompact(r.sumSelBal)}`
            : `${r.year}년(${r.age}세 · 예상) · 예상 근로소득(실수령) ${fmtNum(r.earnedIn)}원 (세전 약 ${fmtCompact(r.earnedGrossRef)}) · 선택계좌 잔고 ${fmtCompact(r.sumSelBal)}`;
          svgParts.push(`<rect x="${bx.toFixed(1)}" y="${(bBase - bh).toFixed(1)}" width="${barW.toFixed(1)}" height="${bh.toFixed(1)}" rx="3" fill="${fill}" fill-opacity="${op}"><title>${tip}</title></rect>`);
          const showLbl = r.year === startCalYear || r.year === curCalYear || r.year === retireCalYear || (r.year > curCalYear && r.year < retireCalYear && (r.year - curCalYear) % 6 === 0);
          if (showLbl) {
            svgParts.push(`<text x="${cx.toFixed(1)}" y="${Math.max(bTop + 12, bBase - bh - 4).toFixed(1)}" text-anchor="middle" font-size="8.8" font-weight="800" fill="#047857">${fmtCompact(r.earnedIn)}</text>`);
          }
        } else {
          svgParts.push(`<rect x="${bx.toFixed(1)}" y="${(bBase - 2).toFixed(1)}" width="${barW.toFixed(1)}" height="2" rx="1" fill="var(--border)"><title>${r.year}년(${r.age}세) · 근로소득 기록 없음 · 선택계좌 잔고 ${fmtCompact(r.sumSelBal)}</title></rect>`);
        }
      } else {
        let curB = bBase;
        const tipParts = [];
        // Stack: National Pension (bottom) -> Rental Cash -> Other/Manual Div -> Non-Pension General Asset Draw -> Selected Buckets
        if (r.npsIn > 0) {
          const sh = Math.max(1.8, (r.npsIn / hiCF) * bH);
          svgParts.push(`<rect x="${bx.toFixed(1)}" y="${(curB - sh).toFixed(1)}" width="${barW.toFixed(1)}" height="${sh.toFixed(1)}" rx="1.5" fill="${npsBarCol}" fill-opacity="0.88" stroke="var(--surface)" stroke-width="0.6"/>`);
          curB -= sh;
          tipParts.push(`국민연금 ${fmtCompact(r.npsIn)}`);
        }
        if (r.rentIn > 0) {
          const sh = Math.max(1.8, (r.rentIn / hiCF) * bH);
          svgParts.push(`<rect x="${bx.toFixed(1)}" y="${(curB - sh).toFixed(1)}" width="${barW.toFixed(1)}" height="${sh.toFixed(1)}" rx="1.5" fill="#0d9488" fill-opacity="0.86" stroke="var(--surface)" stroke-width="0.6"/>`);
          curB -= sh;
          tipParts.push(`순월세 ${fmtCompact(r.rentIn)}`);
        }
        if (r.otherExtIn > 0) {
          const sh = Math.max(1.8, (r.otherExtIn / hiCF) * bH);
          svgParts.push(`<rect x="${bx.toFixed(1)}" y="${(curB - sh).toFixed(1)}" width="${barW.toFixed(1)}" height="${sh.toFixed(1)}" rx="1.5" fill="${otherExtBarCol}" fill-opacity="0.82" stroke="var(--surface)" stroke-width="0.6"/>`);
          curB -= sh;
          tipParts.push(`기타·배당 ${fmtCompact(r.otherExtIn)}`);
        }
        if (r.nonPenDraw > 0) {
          const sh = Math.max(1.8, (r.nonPenDraw / hiCF) * bH);
          svgParts.push(`<rect x="${bx.toFixed(1)}" y="${(curB - sh).toFixed(1)}" width="${barW.toFixed(1)}" height="${sh.toFixed(1)}" rx="1.5" fill="${nonPenBarCol}" fill-opacity="0.85" stroke="var(--surface)" stroke-width="0.6"/>`);
          curB -= sh;
          tipParts.push(`일반자산(비연금) 인출 ${fmtCompact(r.nonPenDraw)}`);
        }
        selectedKeys.forEach(k => {
          const dv = r.drawByK[k] || 0;
          if (!(dv > 0)) return;
          const mObj = FIRE_BUCKET_META.find(x => x.key === k);
          const sh = Math.max(1.8, (dv / hiCF) * bH);
          svgParts.push(`<rect x="${bx.toFixed(1)}" y="${(curB - sh).toFixed(1)}" width="${barW.toFixed(1)}" height="${sh.toFixed(1)}" rx="1.5" fill="${mObj ? mObj.col : '#7c3aed'}" fill-opacity="0.85" stroke="var(--surface)" stroke-width="0.6"/>`);
          curB -= sh;
          tipParts.push(`${mObj ? mObj.shortName : k} ${fmtCompact(dv)}`);
        });
        const extraOutParts = [];
        if (r.loanPmt > 0) extraOutParts.push(`대출원리금 연 ${fmtCompact(r.loanPmt)}`);
        if (r.postSellRent > 0) extraOutParts.push(`임차월세 연 ${fmtCompact(r.postSellRent)}`);
        const extraOutTip = extraOutParts.length ? ` (+${extraOutParts.join(' · ')})` : '';
        const fullRetTip = `${r.year}년(${r.age}세 · 은퇴 후) · 연 총수입 ${fmtCompact(r.totalBarIn)} (월 ${fmtCompact(Math.round(r.totalBarIn / 12))})${tipParts.length ? ` = ${tipParts.join(' + ')}` : ''} · 목표생활비 연 ${fmtCompact(targetAnnualSpend)}${extraOutTip} · 연금·ISA 잔고 ${fmtCompact(r.sumSelBal)}`;
        if (r.totalBarIn > 0) {
          svgParts.push(`<rect x="${bx.toFixed(1)}" y="${curB.toFixed(1)}" width="${barW.toFixed(1)}" height="${(bBase - curB).toFixed(1)}" fill="transparent"><title>${fullRetTip}</title></rect>`);
        }
        const showRetLbl = r.year === retireCalYear + 1 || r.year === npsCalYear || (r.year === visEndYear && Math.abs(visEndYear - npsCalYear) >= 2);
        if (showRetLbl && r.totalBarIn > 0) {
          svgParts.push(`<text x="${cx.toFixed(1)}" y="${Math.max(bTop + 26, curB - 4).toFixed(1)}" text-anchor="middle" font-size="8.8" font-weight="800" fill="var(--col-purple)" stroke="var(--surface)" stroke-width="2.4" paint-order="stroke">${fmtCompact(r.totalBarIn)}</text>`);
        }
      }

    });

    // Target Annual Living Cost dashed line across Tier 2 (label placed in Tier 2 header to prevent overlap)
    if (targetAnnualSpend > 0) {
      const spendY = yCF(targetAnnualSpend);
      svgParts.push(`<line x1="${padL}" y1="${spendY.toFixed(1)}" x2="${svgW - padR}" y2="${spendY.toFixed(1)}" stroke="#e11d48" stroke-width="1.8" stroke-dasharray="5 4" style="pointer-events:none;"/>`);
    }

    // --- DOWNWARD NEGATIVE BARS BELOW 0원 BASELINE: Annual Tax (-) & Health Insurance (-) (v38.05) ---
    visRows.forEach((r, i) => {
      const cx = colCenter(i);
      const bx = cx - barW / 2;

      if (!r.isRet) {
        if (r.preRetTaxIns > 0) {
          const rawH = (r.preRetTaxIns / Math.max(1, hiTax)) * bNegH;
          const cappedH = Math.min(bNegH * 0.68, Math.max(2, rawH));
          const preTip = `${r.year}년(${r.age}세 · 근로 구간) · 추정 근로소득세+4대보험 -연 ${fmtCompact(r.preRetTaxIns)} (세전 ${fmtCompact(r.earnedGrossRef)} − 실수령 ${fmtCompact(r.earnedIn)})`;
          svgParts.push(`<rect x="${bx.toFixed(1)}" y="${(bBase + 0.6).toFixed(1)}" width="${barW.toFixed(1)}" height="${cappedH.toFixed(1)}" rx="2" fill="#94a3b8" fill-opacity="0.30"><title>${preTip}</title></rect>`);
        }
      } else {
        let curDownY = bBase + 0.6;
        if (r.nhiTaxYr > 0) {
          const sh = Math.max(1.8, (r.nhiTaxYr / Math.max(1, hiTax)) * bNegH);
          svgParts.push(`<rect x="${bx.toFixed(1)}" y="${curDownY.toFixed(1)}" width="${barW.toFixed(1)}" height="${sh.toFixed(1)}" rx="1.5" fill="${taxNhiCol}" fill-opacity="0.86" stroke="var(--surface)" stroke-width="0.6"/>`);
          curDownY += sh;
        }
        if (r.incomeTaxYr > 0) {
          const sh = Math.max(1.8, (r.incomeTaxYr / Math.max(1, hiTax)) * bNegH);
          svgParts.push(`<rect x="${bx.toFixed(1)}" y="${curDownY.toFixed(1)}" width="${barW.toFixed(1)}" height="${sh.toFixed(1)}" rx="1.5" fill="${taxIncomeCol}" fill-opacity="0.90" stroke="var(--surface)" stroke-width="0.6"/>`);
          curDownY += sh;
        }
        const incParts = [];
        if (r.pensionTax > 0) incParts.push(`연금소득세 ${fmtCompact(r.pensionTax)}`);
        if (r.sevTax > 0) incParts.push(`퇴직소득세 ${fmtCompact(r.sevTax)}`);
        if (r.rentTaxYr > 0) incParts.push(`임대세 ${fmtCompact(r.rentTaxYr)}`);
        if (r.npsTaxYr > 0) incParts.push(`국민연금세 ${fmtCompact(r.npsTaxYr)}`);
        const effTaxPct = r.totalBarIn > 0 ? ((r.totalTaxBurden / r.totalBarIn) * 100).toFixed(1) : '0.0';
        const spikeNote = (r.isOver15MYr || r.over120SumYr > 0) ? ' ⚠ 한도초과 16.5% 적용' : '';
        const taxTip = `${r.year}년(${r.age}세) · 총 세부담 -연 ${fmtCompact(r.totalTaxBurden)} (월 ${fmtCompact(Math.round(r.totalTaxBurden / 12))} · 수입 대비 ${effTaxPct}%)${spikeNote} = 건보료 ${fmtCompact(r.nhiTaxYr)} + 소득세 ${fmtCompact(r.incomeTaxYr)}${incParts.length ? ` (${incParts.join(' + ')})` : ''}`;
        if (r.totalTaxBurden > 0) {
          svgParts.push(`<rect x="${bx.toFixed(1)}" y="${(bBase + 0.6).toFixed(1)}" width="${barW.toFixed(1)}" height="${Math.max(2, curDownY - (bBase + 0.6)).toFixed(1)}" fill="transparent"><title>${taxTip}</title></rect>`);
        }
        const isTaxMilestone = r.year === retireCalYear + 1 || r.year === npsCalYear || r.age === 70 || r.age === 80 || (r.year === visEndYear && Math.abs(visEndYear - npsCalYear) >= 2) || r.isOver15MYr || r.over120SumYr > 0;
        if (isTaxMilestone && r.totalTaxBurden > 0) {
          const lblCol = (r.isOver15MYr || r.over120SumYr > 0) ? taxIncomeCol : '#c2410c';
          svgParts.push(`<text x="${cx.toFixed(1)}" y="${Math.min(bBot - 2, curDownY + 9.5).toFixed(1)}" text-anchor="middle" font-size="8.2" font-weight="800" fill="${lblCol}" stroke="var(--surface)" stroke-width="2.2" paint-order="stroke">-${fmtCompact(r.totalTaxBurden)}</text>`);
        }
      }

      // Shared X-Axis year & milestone age labels below negative tax zone
      const isKeyYr = r.year === curCalYear || r.year === retireCalYear || r.year === npsCalYear;
      const stepYr = nCols > 36 ? 3 : 2;
      if (isKeyYr || i === 0 || i === nCols - 1 || r.year % stepYr === 0) {
        svgParts.push(`<text x="${cx.toFixed(1)}" y="${bBot + 15}" text-anchor="middle" font-size="9.8" font-weight="${isKeyYr ? '900' : '700'}" fill="${isKeyYr ? 'var(--text)' : 'var(--text-muted)'}">${String(r.year).slice(2)}년</text>`);
        if (isKeyYr || i === nCols - 1) {
          svgParts.push(`<text x="${cx.toFixed(1)}" y="${bBot + 26}" text-anchor="middle" font-size="8.5" font-weight="700" fill="var(--text-muted)">${r.age}세</text>`);
        }
      }
    });

    // Continuous vertical milestone lines spanning Tier 1 & bidirectional Tier 2
    if (curIdx >= 0) {
      svgParts.push(`<line x1="${xCurDivider.toFixed(1)}" y1="${tTop}" x2="${xCurDivider.toFixed(1)}" y2="${bBot}" stroke="#2563eb" stroke-width="1.6" stroke-dasharray="4 3"/>`);
      svgParts.push(`<rect x="${(xCurDivider - 26).toFixed(1)}" y="${divY - 9}" width="52" height="18" rx="9" fill="#2563eb"/>`);
      svgParts.push(`<text x="${xCurDivider.toFixed(1)}" y="${divY + 3.5}" text-anchor="middle" font-size="9.5" font-weight="800" fill="#fff">현재 ${String(curCalYear).slice(2)}</text>`);
    }
    if (retIdx >= 0) {
      svgParts.push(`<line x1="${xRetDivider.toFixed(1)}" y1="${tTop}" x2="${xRetDivider.toFixed(1)}" y2="${bBot}" stroke="#e11d48" stroke-width="1.8" stroke-dasharray="4 3"/>`);
      svgParts.push(`<rect x="${(xRetDivider - 26).toFixed(1)}" y="${divY - 9}" width="52" height="18" rx="9" fill="#e11d48"/>`);
      svgParts.push(`<text x="${xRetDivider.toFixed(1)}" y="${divY + 3.5}" text-anchor="middle" font-size="9.5" font-weight="800" fill="#fff">은퇴 ${String(retireCalYear).slice(2)}</text>`);
    }
    if (xNpsLine !== null && Math.abs(xNpsLine - xRetDivider) > 28) {
      svgParts.push(`<line x1="${xNpsLine.toFixed(1)}" y1="${tTop}" x2="${xNpsLine.toFixed(1)}" y2="${bBot}" stroke="${npsBarCol}" stroke-width="1.3" stroke-dasharray="3 3" stroke-opacity="0.75"/>`);
      svgParts.push(`<rect x="${(xNpsLine - 27).toFixed(1)}" y="${divY - 8.5}" width="54" height="17" rx="8.5" fill="${npsBarCol}"/>`);
      svgParts.push(`<text x="${xNpsLine.toFixed(1)}" y="${divY + 3}" text-anchor="middle" font-size="9" font-weight="800" fill="#fff">국민 ${cfg.npsStartAge}세</text>`);
    }

    lifeChartLegendHtml = `
      <span style="color:var(--text);">─ 선택 합계</span>
      <span style="color:#10b981;">▮ 근로(실적)</span>
      <span style="color:#34d399;">▮ 근로(예상)</span>
      ${hasAnyNonPenDraw ? `<span style="color:${nonPenBarCol};">▮ 일반자산 인출</span>` : ''}
      <span style="color:var(--col-purple);">▮ 계좌출금</span>
      ${hasAnyOtherExt ? `<span style="color:${otherExtBarCol};">▮ 기타·배당</span>` : ''}
      ${isReLinked && reEvt && reEvt.mode === 'rental' && reEvt.netMonthlyRentPost > 0 ? `<span style="color:#0d9488;">▮ 순월세</span>` : ''}
      ${showNpsBar ? `<span style="color:${npsBarCol};">▮ 국민연금(${cfg.npsStartAge}세~)</span>` : ''}
      <span style="color:${taxNhiCol};">▮ 건보료(-)</span>
      <span style="color:${taxIncomeCol};">▮ 소득세(-)</span>
      <span style="color:#e11d48;">┄ 목표생활비</span>
    `;

    lifeChartRangeBtnsHtml = `
      <div style="display:inline-flex; gap:3px; background:var(--surface-2); padding:2px; border-radius:8px; border:1px solid var(--border);">
        <button type="button" class="btn-mini ${horizonMode === 'focus' ? 'accent' : ''}" data-fire-horizon="focus" style="padding:2px 7px; font-size:10.5px; border:none;">${startCalYear}~은퇴+10년</button>
        <button type="button" class="btn-mini ${horizonMode === 'all' ? 'accent' : ''}" data-fire-horizon="all" style="padding:2px 7px; font-size:10.5px; border:none;">전체 (${cfg.lifeExpectancy}세)</button>
      </div>
    `;

    lifeChartSvgHtml = `
      <div class="fire-wide-chart-scroll" id="fireWideChartScroll">
        <svg viewBox="0 0 ${svgW} ${svgH}" width="${svgW}" height="${svgH}" style="min-width:${svgW}px; width:100%; height:auto; display:block;">
          ${svgParts.join('')}
        </svg>
      </div>
    `;

    // 계좌 다중 선택 칩 (중복 선택 가능 · 비교/합산 + 국민연금 수입 토글)
    const focusChips = [
      `<button type="button" data-fire-chart-focus="all" style="padding:${isSimpleView ? '2px 7px' : '3px 8px'}; border-radius:999px; font-size:${isSimpleView ? '10.5px' : '11px'}; font-weight:800; cursor:pointer; white-space:nowrap; flex-shrink:0; border:1px solid ${isAllSelected ? 'var(--col-asset)' : 'var(--border)'}; background:${isAllSelected ? 'var(--col-asset)' : 'var(--surface-2)'}; color:${isAllSelected ? '#fff' : 'var(--text)'};">${isSimpleView ? '전체' : '전체 6계좌'}</button>`,
      ...traj.priorityOrder.map(k => {
        const mObj = FIRE_BUCKET_META.find(x => x.key === k);
        const st = traj.stats[k] || {};
        const prio = cfg.buckets[k] ? cfg.buckets[k].priority : '';
        const isOn = !isAllSelected && selectedKeys.includes(k);
        const depTxt = isSimpleView
          ? (st.depletedAge ? `${st.depletedAge}세` : (st.retireBal > 0 ? '유지' : '-'))
          : (st.depletedAge ? `${st.depletedAge}세 고갈` : (st.retireBal > 0 ? `${cfg.lifeExpectancy}세 유지` : '잔액없음'));
        return `<button type="button" data-fire-chart-focus="${k}" title="클릭하여 중복 선택/해제" style="padding:${isSimpleView ? '2px 7px' : '3px 8px'}; border-radius:999px; font-size:${isSimpleView ? '10.5px' : '11px'}; font-weight:700; cursor:pointer; white-space:nowrap; flex-shrink:0; border:1px solid ${mObj.col}; background:${isOn ? mObj.col : 'var(--surface)'}; color:${isOn ? '#fff' : 'var(--text)'}; display:inline-flex; align-items:center; gap:3px;"><span style="width:6.5px; height:6.5px; border-radius:50%; background:${isOn ? '#fff' : mObj.col}; display:inline-block;"></span><span>${prio}.${mObj.shortName}</span><span style="font-size:9.5px; opacity:0.85;">(${depTxt})</span></button>`;
      })
    ].join('');

    const selNamesTxt = isAllSelected
      ? '전체 6개 계좌'
      : selectedKeys.map(k => (FIRE_BUCKET_META.find(x => x.key === k) || {}).shortName || k).join(' + ');
    const modalOpenKey = selectedKeys.length === 1 ? selectedKeys[0] : 'all';

    lifeChartSubFooterHtml = `
      <div style="margin-top:8px; padding-top:8px; border-top:1px dashed var(--border); display:flex; flex-direction:column; gap:7px;">
        <div style="display:flex; align-items:center; justify-content:space-between; gap:6px; flex-wrap:wrap;">
          <div style="display:flex; gap:5px; flex-wrap:${isSimpleView ? 'nowrap' : 'wrap'}; ${isSimpleView ? 'overflow-x:auto; max-width:100%; padding-bottom:2px; -webkit-overflow-scrolling:touch;' : ''} align-items:center;">${focusChips}</div>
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
        ${isSimpleView ? `
          <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; flex-wrap:wrap; padding:5px 8px; border-radius:8px; background:var(--surface-2); font-size:10.5px; color:var(--text-muted);">
            <span><strong style="color:var(--text);">${selNamesTxt}:</strong> ${fmtCompact(combCurBal)} → ${cfg.retireAge}세 <strong style="color:var(--col-asset);">${fmtCompact(combRetireBal)}</strong> (${combDepletedAge ? `<strong style="color:var(--col-expense);">${combDepletedAge}세 고갈</strong>` : `<strong style="color:var(--col-income);">${cfg.lifeExpectancy}세 유지</strong>`})</span>
            <span style="color:var(--col-expense); font-weight:700;">건보 연 ${fmtCompact(nhiBridge.annualTotal)}→${fmtCompact(nhiPost65.annualTotal)}</span>
          </div>
        ` : `
          <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap; padding:6px 10px; border-radius:8px; background:var(--surface-2); font-size:11px; color:var(--text-muted);">
            <span><strong style="color:var(--text);">선택 합산 (${selNamesTxt}):</strong> 현재 <strong style="color:var(--text);">${fmtCompact(combCurBal)}</strong> → ${cfg.retireAge}세 <strong style="color:var(--col-asset);">${fmtCompact(combRetireBal)}</strong> · ${combDepletedAge ? `<strong style="color:var(--col-expense);">${combDepletedAge}세 모두 고갈</strong>` : `<strong style="color:var(--col-income);">${cfg.lifeExpectancy}세 유지 (${fmtCompact(combEndBal)})</strong>`} · 누적출금 <strong>${fmtCompact(combTotalDraw)}</strong></span>
            <span style="display:inline-flex; gap:10px; flex-wrap:wrap; align-items:center;">
              <span style="color:var(--col-asset); font-weight:800;">연금수입 월 ${fmtCompact(bridgePensionMonthly)} → ${cfg.npsStartAge}세+ 월 ${fmtCompact(post65PensionMonthly)}</span>
              ${showNpsBar ? `<span style="color:${npsBarCol}; font-weight:800;">(국민연금 월 ${fmtCompact(effNpsMonthly)})</span>` : ''}
              <span title="${nhiTooltip}" style="color:var(--col-expense); font-weight:800; cursor:help;">예상 건보료 연 ${fmtCompact(nhiBridge.annualTotal)} → ${cfg.npsStartAge}세+ 연 ${fmtCompact(nhiPost65.annualTotal)}</span>
            </span>
          </div>
        `}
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
    const annDrawDisp = isTrajDrawMode
      ? (bStat.firstActiveDraw || 0)
      : ((simReq && simReq.drawAtRetire && simReq.drawAtRetire[b.key]) || 0);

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
          <input type="number" step="0.5" data-fb-draw="${b.key}" value="${bCfg.drawRate}" ${isTrajDrawMode ? 'title="정액 출금률 모드 전환 시 적용"' : ''} style="width:46px; padding:2px 4px; font-size:11.5px; text-align:right; border:1px solid var(--border); border-radius:5px; background:var(--surface); color:${isTrajDrawMode ? 'var(--text-muted)' : 'var(--text)'};" />%
        </td>
        <td style="text-align:center;">
          <input type="number" min="55" max="75" data-fb-age="${b.key}" value="${bCfg.startAge}" style="width:44px; padding:2px 4px; font-size:11.5px; text-align:right; border:1px solid var(--border); border-radius:5px; background:var(--surface); color:var(--text);" />세
        </td>
        <td style="text-align:right; font-weight:800; font-variant-numeric:tabular-nums;">
          <div>${isTrajDrawMode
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
    const drawSum = isTrajDrawMode
      ? groupKeys.reduce((s, k) => s + ((traj.stats[k] && traj.stats[k].firstRetireYearDraw) || 0), 0)
      : groupKeys.reduce((s, k) => s + ((simReq && simReq.drawAtRetire && simReq.drawAtRetire[k]) || 0), 0);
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
          <div>${isTrajDrawMode ? '첫해 ' : ''}월 ${fmtCompact(Math.round(drawSum / 12))} <span style="font-size:10px; color:var(--text-muted);">(연 ${fmtCompact(drawSum)})</span></div>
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
    nhiBridge, nhiPost65, reSnap, liqAssets, reEvt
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

  // v37.25 부동산 · 보증금 연동 패널 HTML 조립
  const nextExpiryYr = reSnap.baseEndYear || 0;
  const nextExpiryAge = nextExpiryYr > 0 ? Math.max(cfg.curAge, cfg.curAge + (nextExpiryYr - reSnap.baseYear)) : cfg.retireAge;
  const reDepAutoMan = Math.round((reSnap.baseDeposit || 0) / 10000);
  const reDepIsMan = rl.depositManual !== null && rl.depositManual !== undefined;
  const reDepDispMan = Math.round(((reDepIsMan ? rl.depositManual : reSnap.baseDeposit) || 0) / 10000);
  const reModeLabelMap = { rental: '임대 유지 (전·월세 전환)', live_in: '실거주 입주 (전액 반환)', sell: '은퇴/지정시점 매각 (현금화)' };
  const depRateInfo = getEffectiveDepReserveRatePct(rl, reSnap);
  const reDepResInfo = (isReLinked && reEvt && reEvt.depReserve)
    ? reEvt.depReserve
    : calcDepositIncreaseReserveAtCalYear(reSnap, rl, reSnap.baseYear + Math.max(0, (Number(rl.actionAge) || cfg.retireAge) - cfg.curAge));

  const reSummaryPills = [];
  let reDepReserveBarHtml = '';
  if (isReLinked && reEvt) {
    reSummaryPills.push(`<span style="font-weight:700; color:var(--text);">순수 금융자산 <strong>${fmtCompact(liqAssets.pureFinNetWorth)}</strong> <span style="color:var(--text-muted); font-weight:500;">(비연금 ${fmtCompact(liqAssets.nonPenNet)} + ISA ${fmtCompact(liqAssets.isaCur)} + 연금 ${fmtCompact(liqAssets.penCur)} · 부동산 지분 ${fmtCompact(reCurrentEquity)} 분리)</span></span>`);
    if (reEvt.mode === 'sell') {
      const sellResTxt = (reEvt.useDepReserve && reEvt.usedDepReserve > 0)
        ? ` + 예상증액보증금 ${fmtCompact(reEvt.usedDepReserve)} = 총 +${fmtCompact(reEvt.netProceeds + reEvt.usedDepReserve)}`
        : ` = 순현금 +${fmtCompact(reEvt.netProceeds)}`;
      reSummaryPills.push(`<span style="color:var(--col-income); font-weight:800;">${reEvt.age}세(${reEvt.calYear}) 예상매각 ${fmtCompact(reEvt.salePrice)} − 보증금 ${fmtCompact(reEvt.targetDeposit)} − 비용 ${fmtCompact(reEvt.sellCost)}${sellResTxt}</span>`);
      reSummaryPills.push(`<span style="color:var(--col-expense); font-weight:700;">매각 후 임차 월세 ${fmtCompact(reEvt.postSellMonthlyRent)} · 재산 건보료 0원</span>`);
    } else {
      reSummaryPills.push(`<span style="color:var(--col-asset); font-weight:800;">${reEvt.age}세(${reEvt.calYear}) 예상보증금 ${fmtCompact(reEvt.targetDeposit)}${reEvt.renewals > 0 ? ` (${reEvt.renewals}회×${rl.depositEscalationPct}%)` : ''}</span>`);
      if (reEvt.returnAmt > 0) {
        const resPartTxt = (reEvt.useDepReserve && reEvt.usedDepReserve > 0) ? `예상증액 ${fmtCompact(reEvt.usedDepReserve)} + ` : '';
        reSummaryPills.push(`<span style="color:#d97706; font-weight:800;">반환 ${fmtCompact(reEvt.returnAmt)} = ${resPartTxt}비연금 ${fmtCompact(reEvt.usedNp)}${rl.fundingOrder === 'nonpen_then_isa' ? ` + ISA ${fmtCompact(reEvt.usedIsa)}` : ''}${reEvt.loanCreated > 0 ? ` + 대출 ${fmtCompact(reEvt.loanCreated)} (월 ${fmtCompact(reEvt.loanPmtM)})` : ''}</span>`);
      } else {
        reSummaryPills.push(`<span style="color:var(--text-muted); font-weight:700;">보증금 전액 유지(반환 0원)</span>`);
      }
      if (reEvt.mode === 'rental') {
        reSummaryPills.push(`<span style="color:var(--col-teal); font-weight:800;">세전 월 ${fmtCompact(reEvt.grossMonthlyRent)} → 순월세 월 ${fmtCompact(reEvt.netMonthlyRentPost)}${reEvt.rentTaxPost > 0 ? ` (세금 연 ${fmtCompact(reEvt.rentTaxPost)})` : ' (비과세)'}${reEvt.isRentOver20M ? ' ⚠연2천만초과' : ''}</span>`);
      } else {
        reSummaryPills.push(`<span style="color:var(--col-purple); font-weight:700;">실거주 입주 · 잔여 보증금 0원 · 임대 건보료 0원</span>`);
      }
    }

    // 예상 증액보증금 전용 표기 바 (미계약 추정 증액분 · 비연금 잔고와 분리) (v37.26)
    if (reDepResInfo.principal > 0 || reDepResInfo.schedDiff > 0) {
      const rateTag = reDepResInfo.isAutoRate
        ? `연 ${reDepResInfo.ratePct}% (전환율 ${reDepResInfo.convRatePct}%÷2)`
        : `연 ${reDepResInfo.ratePct}% (수동)`;
      const resTip = reDepResInfo.events.length
        ? reDepResInfo.events.map(ev => `${ev.calYear}년 ${ev.k}회차: 보증금 ${fmtCompact(ev.newDeposit)} (+${fmtCompact(ev.inc)}) → 누적 ${fmtCompact(ev.cumBal)}`).join('&#10;')
        : '미계약 추정 증액 없음';
      let compareTxt = '';
      if (reEvt.mode === 'sell') {
        if (!reEvt.useDepReserve && reDepResInfo.total > 0) {
          compareTxt = `↳ 증액보증금 합산 시 가용현금: <strong>+${fmtCompact(reEvt.netProceeds + reDepResInfo.total)}</strong>`;
        } else if (reEvt.useDepReserve) {
          compareTxt = `↳ 미충당(보수적) 매각 순현금: <strong>+${fmtCompact(reEvt.netProceeds)}</strong>`;
        }
      } else if (reEvt.returnAmt > 0 && reDepResInfo.total > 0) {
        if (!reEvt.useDepReserve) {
          compareTxt = reEvt.altLoanCreated > 0
            ? `↳ 충당 가정 시 대출: ${fmtCompact(reEvt.loanCreated)} → <strong style="color:var(--col-teal);">${fmtCompact(reEvt.altLoanCreated)}</strong> (월 ${fmtCompact(reEvt.altLoanPmtM)})`
            : `↳ 충당 가정 시: <strong style="color:var(--col-income);">대출 0원 (자체 충당 가능)</strong>`;
        } else {
          compareTxt = reEvt.altLoanCreated > 0
            ? `↳ 미충당(보수적) 시 대출: <strong>${fmtCompact(reEvt.altLoanCreated)}</strong> (월 ${fmtCompact(reEvt.altLoanPmtM)})`
            : `↳ 미충당(보수적) 시에도 대출 0원`;
        }
      }
      const schedTxt = reDepResInfo.schedDiff > 0
        ? `<span style="color:var(--text-muted);" title="이미 체결된 예정 갱신 계약의 보증금 차액으로, 미계약 추정치와 별도 참고 표기됩니다.">계약예정(${reDepResInfo.schedStartYear}년) +${fmtCompact(reDepResInfo.schedDiff)} (${reDepResInfo.ratePct}% 기준 약 ${fmtCompact(reDepResInfo.schedDiffFv)})</span>`
        : '';
      const statusBadge = reEvt.useDepReserve
        ? `<span style="padding:1px 6px; border-radius:999px; font-size:10px; font-weight:800; background:rgba(13,148,136,0.16); color:var(--col-teal);">반환·매각 시 충당 ON</span>`
        : `<span style="padding:1px 6px; border-radius:999px; font-size:10px; font-weight:800; background:rgba(217,119,6,0.14); color:#d97706;">별도 표기 (비연금 미포함)</span>`;
      reDepReserveBarHtml = `
        <div title="${resTip}" style="padding:6px 10px; border-radius:8px; background:rgba(13,148,136,0.06); border:1px dashed rgba(13,148,136,0.38); font-size:11px; display:flex; gap:8px; flex-wrap:wrap; align-items:center; line-height:1.45; cursor:help;">
          <span style="font-weight:800; color:var(--col-teal);">💼 예상 증액보증금</span>
          ${statusBadge}
          ${reDepResInfo.principal > 0
            ? `<span><strong style="color:var(--text);">${fmtCompact(reDepResInfo.total)}</strong> <span style="color:var(--text-muted);">(미계약 원금 ${fmtCompact(reDepResInfo.principal)} + 이자 ${fmtCompact(reDepResInfo.interest)} · ${rateTag})</span></span>`
            : `<span style="color:var(--text-muted);">미계약 추정 증액 0원</span>`}
          ${compareTxt ? `<span style="color:var(--text);">${compareTxt}</span>` : ''}
          ${schedTxt ? `<span style="color:var(--border);">|</span>${schedTxt}` : ''}
        </div>
      `;
    }
  } else if (!reSnap.hasProperty) {
    reSummaryPills.push(`<span style="color:var(--text-muted);">등록된 보유 부동산이 없습니다. (자산 상세 › 부동산에 물건 등록 시 자동 연동)</span>`);
  } else {
    reSummaryPills.push(`<span style="color:var(--text-muted);">연동 OFF: 기존 방식(총 순자산 ${fmtCompact(curNetWorth)} · 부동산 순지분 ${fmtCompact(reCurrentEquity)} 포함)으로 계산 중입니다.</span>`);
  }

  // v37.27 실거주 입주 시점별 저축 배분 역산 UI 조립
  const moveInPlan = (isReLinked && rl.mode === 'live_in') ? buildMoveInSavingsPlan(cfg, reSnap, liqAssets, rl) : null;
  let reMoveInAllocHtml = '';
  if (moveInPlan) {
    const allocOpen = rl.allocPanelOpen !== false;
    const poolLabel = moveInPlan.useIsa ? '비연금+ISA' : '비연금';
    const loanModeLabel = moveInPlan.loanMode === 'zero_loan'
      ? '무대출(전액현금)'
      : (moveInPlan.loanMode === 'custom' ? `대출 상한 ${fmtCompact(moveInPlan.customLoanCap)}` : `DSR 40% 한도 내`);
    const rowsHtml = moveInPlan.rows.map(r => {
      const rowBg = r.isSelected ? 'background:rgba(37,99,235,0.08);' : '';
      const badgeCol = r.status === 'ok' ? 'var(--col-income)' : (r.status === 'warn' ? '#d97706' : 'var(--col-expense)');
      const recPenTotM = Math.round((r.applyPlan.penSavAnn + r.applyPlan.genIrpAnn + r.applyPlan.penSavNonTaxAnn) / 12);
      const recPoolTotM = Math.round(r.applyPlan.isaAnn / 12 + r.applyPlan.npMonthly);
      const depSub = (moveInPlan.useDepRes && r.depResUsed > 0)
        ? `<div style="font-size:10px; color:var(--col-teal);">증액충당 -${fmtCompact(r.depResUsed)}</div>`
        : (r.depResTotal > 0 ? `<div style="font-size:10px; color:var(--text-muted);">증액별도 ${fmtCompact(r.depResTotal)}</div>` : '');
      const curLoanTxt = r.curNeedLoan > 0
        ? `<div style="font-weight:700; color:${r.curDsrOk ? 'var(--text)' : 'var(--col-expense)'};">대출 ${fmtCompact(r.curNeedLoan)}${!r.curDsrOk ? ' ⚠' : ''}</div><div style="font-size:10px; color:var(--text-muted);">월 ${fmtCompact(r.curLoanPmtM)}</div>`
        : `<div style="font-weight:800; color:var(--col-income);">대출 0원 ✓</div>`;
      const allocDetailSub = r.status === 'short'
        ? `<div style="font-size:10px; color:var(--col-expense); font-weight:700;">총 저축 +월 ${fmtCompact(r.extraSaveNeededM)} 추가 필요</div>`
        : (r.recSurplusM > 0
          ? `<div style="font-size:10px; color:var(--col-income);">세액공제 연900만 유지 · 여유 +월 ${fmtCompact(r.recSurplusM)}</div>`
          : `<div style="font-size:10px; color:#d97706;">세액공제 연 ${fmtCompact(r.applyPlan.penSavAnn + r.applyPlan.genIrpAnn)}로 축소</div>`);
      return `
        <tr style="${rowBg} border-bottom:1px solid var(--border);">
          <td style="padding:6px 7px; white-space:nowrap;">
            <strong style="color:${r.isSelected ? 'var(--col-asset)' : 'var(--text)'};">${r.calYear} (${r.age}세)</strong>
            ${r.tagTxt ? `<span style="margin-left:3px; padding:0 5px; border-radius:999px; font-size:9.5px; font-weight:800; background:${r.isSelected ? 'var(--col-asset)' : 'var(--surface-2)'}; color:${r.isSelected ? '#fff' : 'var(--text-muted)'};">${r.tagTxt}</span>` : ''}
          </td>
          <td style="padding:6px 7px; text-align:right; font-variant-numeric:tabular-nums;">
            <div style="font-weight:700;">${fmtCompact(r.effectiveDepNeed)}</div>
            ${depSub}
          </td>
          <td style="padding:6px 7px; text-align:right; font-variant-numeric:tabular-nums;">
            ${r.isPostRetire
              ? `<span style="font-size:10.5px; color:var(--col-expense); font-weight:700;">은퇴후 0원</span>`
              : `<div>${fmtCompact(r.estDsrLimit)}</div><div style="font-size:10px; color:var(--text-muted);">연봉 ~${fmtCompact(r.estSalary)}</div>`}
            ${r.dsrCapWarn ? `<div style="font-size:9.5px; color:var(--col-expense);">상한>DSR</div>` : ''}
          </td>
          <td style="padding:6px 7px; text-align:right; font-variant-numeric:tabular-nums;">
            <div style="font-size:10px; color:var(--text-muted);">모인돈 ${fmtCompact(r.curPoolFv)}</div>
            ${curLoanTxt}
          </td>
          <td style="padding:6px 7px; text-align:right; font-variant-numeric:tabular-nums;">
            <div style="font-weight:800; color:var(--text);">${poolLabel} 월 ${fmtCompact(r.reqPoolMonthly)}</div>
            <div style="font-size:10px; font-weight:800; color:${badgeCol};">${r.statusLabel} (목표대출 ${fmtCompact(r.targetLoanCap)})</div>
          </td>
          <td style="padding:6px 7px; font-size:11px; font-variant-numeric:tabular-nums;">
            <div><strong>연금</strong> 월 ${fmtCompact(recPenTotM)} <span style="color:var(--border);">|</span> <strong>${poolLabel}</strong> 월 ${fmtCompact(recPoolTotM)}${moveInPlan.useIsa && r.applyPlan.isaAnn > 0 ? ` <span style="font-size:10px; color:var(--text-muted);">(ISA 연 ${fmtCompact(r.applyPlan.isaAnn)})</span>` : ''}</div>
            ${allocDetailSub}
          </td>
          <td style="padding:6px 7px; text-align:center; white-space:nowrap;">
            <button type="button" class="btn-mini ${r.isSelected ? 'accent' : ''}" data-fire-apply-movein="${r.age}" style="padding:2px 7px; font-size:10.5px; ${r.isSelected ? 'background:var(--col-asset); border-color:var(--col-asset); color:#fff;' : ''}" title="${r.age}세 입주 및 위 월 배분(연금·ISA·비연금)을 시뮬레이션에 즉시 적용">적용</button>
          </td>
        </tr>
      `;
    }).join('');

    reMoveInAllocHtml = `
      <div style="border-radius:9px; background:var(--surface); border:1px solid rgba(37,99,235,0.32); padding:8px 10px;">
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; ${allocOpen ? 'margin-bottom:7px;' : ''}">
          <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
            <button type="button" class="btn-mini" id="fireToggleAllocOpenBtn" style="padding:1px 6px; font-size:10px; font-weight:800;">${allocOpen ? '▾ 접기' : '▸ 펼치기'}</button>
            <span style="font-size:12px; font-weight:800; color:var(--col-asset);">🎯 실거주 입주 시점별 저축 배분 역산</span>
            <span style="font-size:10.5px; color:var(--text-muted);">${poolLabel} 시작 <strong>${fmtCompact(moveInPlan.poolStart)}</strong> · ${loanModeLabel} · 연 ${moveInPlan.allocRatePct}% · 버퍼 ${fmtCompact(moveInPlan.bufferAmt)}</span>
          </div>
          <span style="font-size:10.5px; color:var(--text-muted);">설정 월저축 <strong>${fmtCompact(moveInPlan.monthlySave)}</strong>${snap.validMonths > 0 ? ` (실적 중앙값 <strong>${fmtCompact(snap.avgSave)}</strong>)` : ''}</span>
        </div>
        ${allocOpen ? `
          <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap; font-size:11px; margin-bottom:7px; padding-bottom:6px; border-bottom:1px dashed var(--border);">
            <div style="display:inline-flex; align-items:center; gap:3px; background:var(--surface-2); padding:2px; border-radius:7px; border:1px solid var(--border);">
              <span style="font-size:10px; color:var(--text-muted); padding:0 4px;">목표대출</span>
              <button type="button" class="btn-mini ${moveInPlan.loanMode === 'dsr_max' ? 'accent' : ''}" data-fire-allocloan="dsr_max" style="padding:2px 6px; font-size:10px; border:none;">DSR 한도 내</button>
              <button type="button" class="btn-mini ${moveInPlan.loanMode === 'zero_loan' ? 'accent' : ''}" data-fire-allocloan="zero_loan" style="padding:2px 6px; font-size:10px; border:none;">무대출(0원)</button>
              <button type="button" class="btn-mini ${moveInPlan.loanMode === 'custom' ? 'accent' : ''}" data-fire-allocloan="custom" style="padding:2px 6px; font-size:10px; border:none;">상한 지정</button>
            </div>
            ${moveInPlan.loanMode === 'custom' ? `<label>대출상한 <input type="number" step="5000" min="0" id="fireReAllocCustomLoanInp" value="${Math.round(moveInPlan.customLoanCap / 10000)}" style="width:66px; padding:2px 4px; text-align:right; border:1px solid var(--col-asset); border-radius:6px; background:var(--surface); color:var(--text); font-weight:700;" />만원</label>` : ''}
            <label title="보증금 마련용 비연금(및 ISA 선택 시) 적립 예상 연 수익률">적립 운용률 <input type="number" step="0.5" min="0" max="15" id="fireReAllocRateInp" value="${moveInPlan.allocRatePct}" style="width:46px; padding:2px 4px; text-align:right; border:1px solid var(--border); border-radius:6px; background:var(--surface); color:var(--text);" />%</label>
            <label title="이사비·중개수수료·수리비·비상금으로 입주 시 남겨둘 현금">이사·비상 버퍼 <input type="number" step="500" min="0" id="fireReAllocBufInp" value="${Math.round(moveInPlan.bufferAmt / 10000)}" style="width:58px; padding:2px 4px; text-align:right; border:1px solid var(--border); border-radius:6px; background:var(--surface); color:var(--text);" />만원</label>
            <button type="button" class="btn-mini accent" id="fireApplyAllocOptsBtn" style="padding:2px 7px; font-size:10px; margin-left:auto;">역산 갱신</button>
          </div>
          <div style="overflow-x:auto;">
            <table style="width:100%; min-width:720px; border-collapse:collapse; font-size:11px;">
              <thead>
                <tr style="background:var(--surface-2); color:var(--text-muted); border-bottom:1.5px solid var(--border);">
                  <th style="padding:5px 7px; text-align:left;">입주 시점</th>
                  <th style="padding:5px 7px; text-align:right;">예상 보증금</th>
                  <th style="padding:5px 7px; text-align:right;">DSR 한도(추정)</th>
                  <th style="padding:5px 7px; text-align:right;">현 배분 모인돈/대출</th>
                  <th style="padding:5px 7px; text-align:right;">필요 적립(${poolLabel})</th>
                  <th style="padding:5px 7px; text-align:left;">권장 월 배분 (연금 vs ${poolLabel})</th>
                  <th style="padding:5px 7px; text-align:center;">적용</th>
                </tr>
              </thead>
              <tbody>${rowsHtml}</tbody>
            </table>
          </div>
          <div style="font-size:10px; color:var(--text-muted); margin-top:5px;">
            ※ DSR 한도는 연봉상승률 ${cfg.salaryGrowthPct}% · 스트레스 금리 ${moveInPlan.stressRatePct.toFixed(1)}%(금리+1.5%p) · DSR 40% · ${rl.loanYears}년 원리금균등 간이 추정이며, 실제 오피스텔 LTV·규제·금리에 따라 달라질 수 있습니다. '적용' 클릭 시 입주 나이와 연금·ISA·비연금 배분이 한 번에 갱신됩니다.
          </div>
        ` : ''}
      </div>
    `;
  }

  const reLinkPanelHtml = `
    <!-- 부동산 · 보증금 연동 패널 (순수 은퇴 시뮬레이션 v37.25) -->
    <div style="background:var(--surface); border:1px solid ${isReLinked ? 'rgba(13,148,136,0.45)' : 'var(--border)'}; border-left:3.5px solid var(--col-teal); border-radius:12px; padding:11px 14px; margin-bottom:12px;">
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; ${rl.panelCollapsed ? '' : 'margin-bottom:8px;'}">
        <div style="display:flex; align-items:center; gap:7px; flex-wrap:wrap;">
          <button type="button" class="btn-mini" id="fireToggleReCollapseBtn" style="padding:2px 7px; font-size:10.5px; font-weight:800;">
            ${rl.panelCollapsed ? '▸ 펼치기' : '▾ 접기'}
          </button>
          <span style="font-size:13px; font-weight:800; color:var(--text);">🏠 부동산 · 보증금 연동 (순수 은퇴 시뮬레이션)</span>
          ${reSnap.hasProperty ? `<span style="font-size:11px; color:var(--text-muted);">${escapeFireAiHtml(reSnap.propertyLabel)} 시세 <strong>${fmtCompact(reSnap.reMarketVal)}</strong> · 현행 ${fmtCompact(reSnap.currentDeposit)}${reSnap.hasScheduled ? ` → <strong style="color:var(--col-teal);">예정 ${fmtCompact(reSnap.scheduledDeposit)}</strong> (${reSnap.latestEndDate.slice(0,7)} 만기)` : (reSnap.latestEndDate ? ` (${reSnap.latestEndDate.slice(0,7)} 만기)` : '')}</span>` : ''}
        </div>
        <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
          <label style="display:inline-flex; align-items:center; gap:4px; font-size:11.5px; font-weight:800; color:${isReLinked ? 'var(--col-teal)' : 'var(--text-muted)'}; cursor:pointer;">
            <input type="checkbox" id="fireReLinkEnabledChk" ${rl.enabled ? 'checked' : ''} /> 부동산 분리 · 연동
          </label>
          ${isReLinked && !rl.panelCollapsed ? `<button type="button" class="btn-mini accent" id="fireApplyReLinkBtn" style="background:var(--col-teal); border-color:var(--col-teal); color:#fff;">연동 적용</button>` : ''}
        </div>
      </div>

      ${!rl.panelCollapsed && isReLinked ? `
        <div style="display:flex; flex-direction:column; gap:8px;">
          <!-- Row 1: 3가지 운용 모드 -->
          <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap; font-size:11.5px;">
            <span style="font-weight:800; color:var(--text-muted); margin-right:2px;">운용 모드</span>
            <button type="button" class="btn-mini ${rl.mode === 'rental' ? 'accent' : ''}" data-fire-remode="rental" style="${rl.mode === 'rental' ? 'background:var(--col-teal); border-color:var(--col-teal); color:#fff;' : ''}">① 임대 유지 (전·월세 전환)</button>
            <button type="button" class="btn-mini ${rl.mode === 'live_in' ? 'accent' : ''}" data-fire-remode="live_in" style="${rl.mode === 'live_in' ? 'background:var(--col-asset); border-color:var(--col-asset); color:#fff;' : ''}">② 실거주 입주 (전액 반환)</button>
            <button type="button" class="btn-mini ${rl.mode === 'sell' ? 'accent' : ''}" data-fire-remode="sell" style="${rl.mode === 'sell' ? 'background:var(--col-purple); border-color:var(--col-purple); color:#fff;' : ''}">③ 매각 (현금화 · 임차)</button>

            <span style="margin-left:auto; display:inline-flex; align-items:center; gap:5px; flex-wrap:wrap;">
              <label>시점 <input type="number" id="fireReActionAge" min="${cfg.curAge}" max="${cfg.lifeExpectancy}" value="${rl.actionAge}" style="width:46px; padding:2px 4px; text-align:right; border:1px solid var(--border); border-radius:6px; background:var(--surface); color:var(--text); font-weight:700;" />세</label>
              ${nextExpiryYr > 0 && nextExpiryAge !== rl.actionAge ? `<button type="button" class="btn-mini" data-fire-reage="${nextExpiryAge}" style="padding:2px 6px; font-size:10px;">${nextExpiryYr} 만기(${nextExpiryAge}세)</button>` : ''}
              ${rl.actionAge !== cfg.retireAge ? `<button type="button" class="btn-mini" data-fire-reage="${cfg.retireAge}" style="padding:2px 6px; font-size:10px;">은퇴시(${cfg.retireAge}세)</button>` : ''}
            </span>
          </div>

          <!-- Row 2: 보증금 · 상승률 · 전환이율 · 예상 증액 운용률 기준 -->
          <div style="display:flex; align-items:center; gap:9px; flex-wrap:wrap; font-size:11.5px; padding-top:6px; border-top:1px dashed var(--border);">
            <label>기준 보증금
              <input type="number" step="500" min="0" id="fireReDepManualInp" value="${reDepDispMan}" placeholder="${reDepAutoMan}" style="width:74px; padding:2px 5px; text-align:right; border:1px solid ${reDepIsMan ? 'var(--col-teal)' : 'var(--border)'}; border-radius:6px; background:var(--surface); color:var(--text); font-weight:700;" />만원
              <span style="font-size:10.5px; color:var(--text-muted);">(${(reDepDispMan / 10000).toFixed(2)}억${reSnap.hasScheduled && !reDepIsMan ? ' · 예정 반영' : ''})</span>
            </label>
            ${reDepIsMan ? `<button type="button" class="btn-mini" id="fireResetReDepBtn" style="padding:1px 6px; font-size:10px;">자동복원</button>` : ''}
            <label title="예정 계약 만료 이후 2년 계약 주기마다 상승 가정">계약당(2년) 상승 <input type="number" step="0.5" min="0" max="20" id="fireReEscPctInp" value="${rl.depositEscalationPct}" style="width:46px; padding:2px 4px; text-align:right; border:1px solid var(--border); border-radius:6px; background:var(--surface); color:var(--text);" />%</label>
            <label>연 시세상승 <input type="number" step="0.5" min="-10" max="15" id="fireReGrowthPctInp" value="${rl.reGrowthPct}" style="width:46px; padding:2px 4px; text-align:right; border:1px solid var(--border); border-radius:6px; background:var(--surface); color:var(--text);" />%</label>
            <label title="전월세 전환이율 (예상 증액보증금 기본 운용률은 이 값의 절반으로 자동 연동)">전환이율 <input type="number" step="0.1" min="0.5" max="15" id="fireReConvRateInp" value="${rl.convRatePct}" style="width:48px; padding:2px 4px; text-align:right; border:1px solid var(--border); border-radius:6px; background:var(--surface); color:var(--text);" />%</label>
            <label title="미계약 예상 증액보증금 별도 운용수익률 (비우거나 '절반' 클릭 시 전환율의 절반 자동 적용)">증액 운용률
              <input type="number" step="0.05" min="0" max="15" id="fireReDepResRateInp" value="${depRateInfo.ratePct}" style="width:52px; padding:2px 4px; text-align:right; border:1px solid ${depRateInfo.isManual ? 'var(--col-teal)' : 'var(--border)'}; border-radius:6px; background:var(--surface); color:${depRateInfo.isManual ? 'var(--col-teal)' : 'var(--text)'}; font-weight:700;" />%
              <span style="font-size:10px; color:var(--text-muted);">${depRateInfo.isManual ? '(수동)' : '(절반)'}</span>
            </label>
            ${depRateInfo.isManual ? `<button type="button" class="btn-mini" id="fireResetDepResRateBtn" style="padding:1px 6px; font-size:10px;" title="전환이율의 절반(${depRateInfo.autoHalfRate}%)으로 복원">절반복원</button>` : ''}
          </div>

          <!-- Row 3: 모드별 상세 컨트롤 + 예상 증액보증금 충당 토글 -->
          <div style="display:flex; align-items:center; gap:9px; flex-wrap:wrap; font-size:11.5px; padding-top:6px; border-top:1px dashed var(--border);">
            ${rl.mode === 'rental' ? `
              <label style="display:inline-flex; align-items:center; gap:5px; font-weight:800; color:var(--col-teal);">
                월세 전환비율
                <input type="range" id="fireReConvRatioRange" min="0" max="100" step="5" value="${rl.convertRatioPct}" style="width:105px; accent-color:var(--col-teal);" />
                <input type="number" id="fireReConvRatioInp" min="0" max="100" step="5" value="${rl.convertRatioPct}" style="width:44px; padding:2px 4px; text-align:right; border:1px solid var(--col-teal); border-radius:6px; background:var(--surface); color:var(--col-teal); font-weight:800;" />%
              </label>
            ` : ''}
            ${rl.mode !== 'sell' ? `
              <div style="display:inline-flex; align-items:center; gap:3px; background:var(--surface-2); padding:2px; border-radius:7px; border:1px solid var(--border);">
                <span style="font-size:10px; color:var(--text-muted); padding:0 4px;">반환재원</span>
                <button type="button" class="btn-mini ${rl.fundingOrder !== 'nonpen_then_isa' ? 'accent' : ''}" data-fire-refund="nonpen_only" style="padding:2px 6px; font-size:10.5px; border:none;">비연금→대출</button>
                <button type="button" class="btn-mini ${rl.fundingOrder === 'nonpen_then_isa' ? 'accent' : ''}" data-fire-refund="nonpen_then_isa" style="padding:2px 6px; font-size:10.5px; border:none;">비연금→ISA→대출</button>
              </div>
              <label>대출금리 <input type="number" step="0.1" min="0.5" max="15" id="fireReLoanRateInp" value="${rl.loanRatePct}" style="width:46px; padding:2px 4px; text-align:right; border:1px solid var(--border); border-radius:6px; background:var(--surface); color:var(--text);" />%</label>
              <label>만기 <input type="number" step="5" min="5" max="40" id="fireReLoanYearsInp" value="${rl.loanYears}" style="width:42px; padding:2px 4px; text-align:right; border:1px solid var(--border); border-radius:6px; background:var(--surface); color:var(--text);" />년</label>
            ` : `
              <label>매도비용·양도세 <input type="number" step="0.5" min="0" max="45" id="fireReSellCostInp" value="${rl.sellCostPct}" style="width:48px; padding:2px 4px; text-align:right; border:1px solid var(--border); border-radius:6px; background:var(--surface); color:var(--text);" />%</label>
              <label>매각 후 임차 월세 <input type="number" step="10" min="0" id="fireRePostSellRentInp" value="${Math.round((rl.postSellMonthlyRent || 0) / 10000)}" style="width:62px; padding:2px 5px; text-align:right; border:1px solid var(--border); border-radius:6px; background:var(--surface); color:var(--text);" />만원</label>
            `}
            <div style="display:inline-flex; align-items:center; gap:3px; background:var(--surface-2); padding:2px; border-radius:7px; border:1px solid var(--border);" title="미계약 예상 증액보증금은 비연금 잔고에 합산하지 않고 별도 추적됩니다">
              <span style="font-size:10px; color:var(--text-muted); padding:0 4px;">예상증액</span>
              <button type="button" class="btn-mini ${!rl.useDepReserve ? 'accent' : ''}" data-fire-usedepres="off" style="padding:2px 6px; font-size:10.5px; border:none;">별도 표기</button>
              <button type="button" class="btn-mini ${rl.useDepReserve ? 'accent' : ''}" data-fire-usedepres="on" style="padding:2px 6px; font-size:10.5px; border:none; ${rl.useDepReserve ? 'background:var(--col-teal); color:#fff;' : ''}">반환·매각 시 충당</button>
            </div>
            ${rl.mode === 'rental' ? `
              <div style="display:inline-flex; align-items:center; gap:3px; background:var(--surface-2); padding:2px; border-radius:7px; border:1px solid var(--border);">
                <button type="button" class="btn-mini ${rl.taxMode !== 'taxable' ? 'accent' : ''}" data-fire-retax="exempt" style="padding:2px 6px; font-size:10.5px; border:none;" title="1주택 기준시가 12억 이하 비과세(소득세 0원 · 건보료 소득 제외)">비과세(12억↓)</button>
                <button type="button" class="btn-mini ${rl.taxMode === 'taxable' ? 'accent' : ''}" data-fire-retax="taxable" style="padding:2px 6px; font-size:10.5px; border:none;" title="연 2,000만 이하 분리과세 15.4% 추정 (필요경비 50/60% 공제)">과세(분리15.4%)</button>
              </div>
              <div style="display:inline-flex; align-items:center; gap:3px; background:var(--surface-2); padding:2px; border-radius:7px; border:1px solid var(--border);">
                <button type="button" class="btn-mini ${rl.bizReg !== 'reg' ? 'accent' : ''}" data-fire-rebiz="unreg" style="padding:2px 6px; font-size:10.5px; border:none;">미등록(50%)</button>
                <button type="button" class="btn-mini ${rl.bizReg === 'reg' ? 'accent' : ''}" data-fire-rebiz="reg" style="padding:2px 6px; font-size:10.5px; border:none;">등록(60%)</button>
              </div>
            ` : ''}
          </div>

          <!-- Row 4: 연동 계산 결과 요약 바 -->
          <div style="padding:6px 10px; border-radius:8px; background:var(--surface-2); font-size:11px; display:flex; gap:10px; flex-wrap:wrap; align-items:center; line-height:1.45;">
            ${reSummaryPills.join('<span style="color:var(--border);">|</span>')}
          </div>
          ${reDepReserveBarHtml}
          ${reMoveInAllocHtml}
        </div>
      ` : `
        <div style="font-size:11px; color:var(--text-muted); margin-top:4px;">${reSummaryPills.slice(0, 2).join(' · ')}</div>
      `}
    </div>
  `;

  // v37.29 간편보기 전용 부동산·보증금 적용 상태 1줄 배지 & 뷰 토글 HTML
  const reStatusShort = (() => {
    if (!isReLinked || !reEvt) return '연동 OFF · 총순자산 기준';
    if (reEvt.mode === 'sell') return `순수금융 · ${reEvt.age}세 매각`;
    if (reEvt.mode === 'live_in') return `순수금융 · ${reEvt.age}세 실거주(${fmtCompact(reEvt.targetDeposit)})`;
    return `순수금융 · 임대 유지(전환 ${rl.convertRatioPct}% · ${reEvt.age}세)`;
  })();
  const viewModeToggleHtml = `
    <div style="display:inline-flex; gap:2px; background:var(--surface-2); padding:2px; border-radius:7px; border:1px solid var(--border); flex-shrink:0;" title="${_fireViewModeOverride === 'auto' ? '자동 감지 (768px 미만 간편보기 · 클릭해 수동 전환)' : '수동 전환 중'}">
      <button type="button" class="btn-mini ${isSimpleView ? 'accent' : ''}" data-fire-viewmode="simple" style="padding:2px 7px; font-size:10.5px; border:none;">간편</button>
      <button type="button" class="btn-mini ${!isSimpleView ? 'accent' : ''}" data-fire-viewmode="detail" style="padding:2px 7px; font-size:10.5px; border:none;">상세</button>
    </div>
  `;

  container.innerHTML = `
    <!-- 전략 프리셋 바 + 간편/상세 뷰 토글 (v37.29) -->
    ${isSimpleView ? `
      <div style="display:flex; flex-direction:column; gap:6px; margin-bottom:9px; padding:8px 10px; background:var(--surface); border:1px solid var(--border); border-radius:12px;">
        <div style="display:flex; align-items:center; justify-content:space-between; gap:6px;">
          <span style="font-size:12px; font-weight:800; color:var(--text);">🎯 은퇴 간편보기</span>
          <div style="display:flex; align-items:center; gap:5px;">
            <div style="display:inline-flex; gap:2px; background:var(--surface-2); padding:2px; border-radius:7px; border:1px solid var(--border);">
              <button type="button" class="btn-mini ${cfg.actualExpScope !== 'all' ? 'accent' : ''}" data-fire-expscope="self" style="padding:2px 6px; font-size:10px; border:none;">${snap.primaryUser}만</button>
              <button type="button" class="btn-mini ${cfg.actualExpScope === 'all' ? 'accent' : ''}" data-fire-expscope="all" style="padding:2px 6px; font-size:10px; border:none;">전체</button>
            </div>
            ${viewModeToggleHtml}
          </div>
        </div>
        <div style="display:flex; gap:4px; overflow-x:auto; -webkit-overflow-scrolling:touch; padding-bottom:1px;">
          <button type="button" class="btn-mini ${cfg.preset === 'my_actual' ? 'accent' : ''}" data-fire-preset="my_actual" style="padding:3px 7px; font-size:10.5px; white-space:nowrap; flex-shrink:0; ${cfg.preset === 'my_actual' ? '' : 'border-color:var(--col-teal); color:var(--col-teal);'}">★ 내현황</button>
          <button type="button" class="btn-mini ${cfg.preset === 'min_tax' ? 'accent' : ''}" data-fire-preset="min_tax" style="padding:3px 7px; font-size:10.5px; white-space:nowrap; flex-shrink:0;">① 최저세</button>
          <button type="button" class="btn-mini ${cfg.preset === 'div_50m' ? 'accent' : ''}" data-fire-preset="div_50m" style="padding:3px 7px; font-size:10.5px; white-space:nowrap; flex-shrink:0;">② 연5천</button>
          <button type="button" class="btn-mini ${cfg.preset === 'bridge_focus' ? 'accent' : ''}" data-fire-preset="bridge_focus" style="padding:3px 7px; font-size:10.5px; white-space:nowrap; flex-shrink:0;">③ 크레바스</button>
        </div>
      </div>
    ` : `
      <div style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:8px; margin-bottom:10px; padding:8px 12px; background:var(--surface); border:1px solid var(--border); border-radius:12px;">
        <span style="font-size:12px; font-weight:800; color:var(--text);">🎯 은퇴 · 인출 전략 프리셋</span>
        <div style="display:flex; gap:6px; flex-wrap:wrap; align-items:center;">
          <button type="button" class="btn-mini ${cfg.preset === 'my_actual' ? 'accent' : ''}" data-fire-preset="my_actual" style="${cfg.preset === 'my_actual' ? '' : 'border-color:var(--col-teal); color:var(--col-teal);'}">★ 내 현황 기준 (실적 자동)</button>
          <button type="button" class="btn-mini ${cfg.preset === 'min_tax' ? 'accent' : ''}" data-fire-preset="min_tax">① 최저 세금 · 건보료</button>
          <button type="button" class="btn-mini ${cfg.preset === 'div_50m' ? 'accent' : ''}" data-fire-preset="div_50m">② 연 5,000만 현금흐름</button>
          <button type="button" class="btn-mini ${cfg.preset === 'bridge_focus' ? 'accent' : ''}" data-fire-preset="bridge_focus">③ 55~64세 크레바스 집중</button>
          ${viewModeToggleHtml}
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
    `}

    <!-- 상단 핵심 결과 KPI (간편보기: 핵심 2칸 / 상세보기: 5칸 전체) -->
    ${isSimpleView ? `
      <div style="display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); gap:8px; margin-bottom:9px;">
        <div class="kpi-card" style="--kpi-accent: ${reqOverallTone}; padding:10px 11px;">
          <div class="kpi-label" style="font-size:10.5px;">★ 목표 필요 수익률</div>
          <div class="kpi-val-row" style="flex-direction:column; align-items:flex-start; gap:2px;">
            <div class="kpi-val" style="color:${reqOverallTone}; font-size:17px;">${reqOverallRate === 0 ? '0.0% (충분)' : `연 ${reqOverallRate.toFixed(2)}%`}</div>
            <div class="kpi-sub" style="font-size:10px;">${isReLinked ? `순수금융 ${fmtCompact(liqAssets.pureFinNetWorth)}` : `총순자산 ${fmtCompact(curNetWorth)}`} · 월 ${fmtCompact(cfg.retireMonthlySpend)}</div>
          </div>
        </div>

        <div class="kpi-card" style="--kpi-accent: ${bridgeGap >= 0 ? 'var(--col-income)' : '#d97706'}; padding:10px 11px;">
          <div class="kpi-label" style="font-size:10.5px;">${cfg.retireAge}~${cfg.npsStartAge - 1}세 크레바스</div>
          <div class="kpi-val-row" style="flex-direction:column; align-items:flex-start; gap:2px;">
            <div class="kpi-val" style="color:${bridgeGap >= 0 ? 'var(--col-income)' : '#d97706'}; font-size:17px;">${fmtCompact(effBridgeMonthlyIn)}/월</div>
            <div class="kpi-sub" style="font-size:10px;">${cfg.npsStartAge}세+ 월 ${fmtCompact(effPost65MonthlyIn)}</div>
          </div>
        </div>
      </div>
    ` : `
      <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(195px, 1fr)); gap:10px; margin-bottom:12px;">
        <div class="kpi-card" style="--kpi-accent: ${reqOverallTone};">
          <div class="kpi-label">★ 목표 필요 수익률 (통합 역산)</div>
          <div class="kpi-val-row">
            <div class="kpi-val" style="color:${reqOverallTone};">${reqOverallRate === 0 ? '0.0% (충분)' : `연 ${reqOverallRate.toFixed(2)}%`}</div>
            <div class="kpi-sub">${isReLinked ? `순수금융 ${fmtCompact(liqAssets.pureFinNetWorth)} 시작 (부동산 분리)` : `총순자산 ${fmtCompact(curNetWorth)} 시작 (연동 OFF)`} · 월 ${fmtCompact(cfg.retireMonthlySpend)}</div>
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
            <div class="kpi-sub">65세+ 월 ${fmtCompact(effPost65MonthlyIn)} · 배당 월 ${fmtCompact(cfg.useAutoDiv ? (simReq.bridgeActiveDivMonthly !== undefined ? simReq.bridgeActiveDivMonthly : bucketProj.autoRetireMonthlyDiv) : effDivMonthly)}</div>
          </div>
        </div>
      </div>

      <!-- 세금 · 건보료 리스크 체크 바 -->
      <div style="display:flex; gap:8px; flex-wrap:wrap; margin-bottom:12px;">
        <span class="cat-mgr-count" style="padding:4px 10px; font-size:11.5px; color:${isPrivateOver15M ? 'var(--col-expense)' : 'var(--col-income)'}; border-color:${isPrivateOver15M ? 'var(--col-expense)' : 'var(--col-income)'};">
          ${isPrivateOver15M ? '⚠ 종합과세 포함 연금(퇴직후 운용수익 포함) 연 1,500만 초과' : '✓ 종합과세 포함 연금 저율분리(3.3~5.5%) 구간'} (최대 연 ${fmtCompact(effPrivateTaxAnnual)}${traj.allStats.maxPrivateTaxableAge ? ` · ${traj.allStats.maxPrivateTaxableAge}세` : ''})
        </span>
        <span class="cat-mgr-count" title="1~10년차 계좌별 연금수령한도 = 연초 잔액 ÷ (11 − 연차) × 120% (11년차부터 무제한 · 초과 시 16.5% 기타소득세)" style="padding:4px 10px; font-size:11.5px; cursor:help; color:${traj.allStats.totalOver120Events > 0 ? 'var(--col-expense)' : 'var(--col-teal)'}; border-color:${traj.allStats.totalOver120Events > 0 ? 'var(--col-expense)' : 'var(--col-teal)'};">
          ${traj.allStats.totalOver120Events > 0
            ? `⚠ 1~10년차 120% 한도 초과 ${traj.allStats.totalOver120Events}회 (${traj.allStats.firstOver120Age}세 ${(FIRE_BUCKET_META.find(m => m.key === traj.allStats.firstOver120BucketKey) || {}).shortName || ''} · 최대 +${fmtCompact(traj.allStats.maxOver120Amt)})`
            : '✓ 1~10년차 120% 연금수령한도 전 계좌 준수 (16.5% 페널티 없음)'}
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
    `}

    <!-- 컨트롤 변수 설정 패널 -->
    ${isSimpleView ? `
      <div class="tax-salary-bar" style="margin-bottom:9px; padding:9px 10px; flex-direction:column; align-items:stretch; gap:7px;">
        <div style="display:grid; grid-template-columns:repeat(3, minmax(0, 1fr)); gap:6px; font-size:11px;">
          <label style="display:flex; flex-direction:column; gap:2px; font-weight:700; color:var(--text-muted);">현재(세)
            <input type="number" id="fireCurAge" min="20" max="80" value="${cfg.curAge}" style="width:100%; box-sizing:border-box; padding:4px 6px; text-align:right; border:1px solid var(--border); border-radius:6px; background:var(--surface); color:var(--text); font-weight:700;" />
          </label>
          <label style="display:flex; flex-direction:column; gap:2px; font-weight:700; color:var(--text-muted);">은퇴(세)
            <input type="number" id="fireRetAge" min="30" max="85" value="${cfg.retireAge}" style="width:100%; box-sizing:border-box; padding:4px 6px; text-align:right; border:1px solid var(--border); border-radius:6px; background:var(--surface); color:var(--text); font-weight:700;" />
          </label>
          <label style="display:flex; flex-direction:column; gap:2px; font-weight:700; color:var(--text-muted);">수명(세)
            <input type="number" id="fireLifeAge" min="65" max="105" value="${cfg.lifeExpectancy}" style="width:100%; box-sizing:border-box; padding:4px 6px; text-align:right; border:1px solid var(--border); border-radius:6px; background:var(--surface); color:var(--text); font-weight:700;" />
          </label>
        </div>
        <div style="display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); gap:6px; font-size:11px;">
          <label style="display:flex; flex-direction:column; gap:2px; font-weight:700; color:var(--text-muted);">26년 연봉(원)
            <input type="text" inputmode="numeric" id="fireSal26Inp" value="${fmtNum(cfg.baseSalary2026)}" style="width:100%; box-sizing:border-box; padding:4px 6px; text-align:right; border:1px solid var(--border); border-radius:6px; background:var(--surface); color:var(--text); font-weight:700;" />
          </label>
          <label style="display:flex; flex-direction:column; gap:2px; font-weight:700; color:var(--text-muted);">월 저축(원)
            <input type="text" inputmode="numeric" id="fireSaveInp" value="${fmtNum(cfg.monthlySave)}" style="width:100%; box-sizing:border-box; padding:4px 6px; text-align:right; border:1px solid var(--border); border-radius:6px; background:var(--surface); color:var(--text); font-weight:700;" />
          </label>
        </div>
        <div style="display:flex; align-items:flex-end; gap:8px;">
          <label style="flex:1; display:flex; flex-direction:column; gap:2px; font-size:11px; font-weight:700; color:var(--text-muted);">은퇴 월생활비(만원)
            <input type="number" step="10" min="50" id="fireSpendInp" value="${Math.round(cfg.retireMonthlySpend / 10000)}" style="width:100%; box-sizing:border-box; padding:4px 6px; text-align:right; border:1px solid var(--border); border-radius:6px; background:var(--surface); color:var(--text); font-weight:800;" />
          </label>
          <button type="button" class="btn-mini accent" id="fireApplyBtn" style="height:30px; padding:0 16px; font-weight:800;">역산 · 적용</button>
        </div>
      </div>

      <!-- 간편보기: 숨김 처리된 부동산·연동 설정 상태 1줄 배지 -->
      <div style="display:flex; align-items:center; justify-content:space-between; gap:6px; padding:5px 10px; margin-bottom:9px; border-radius:8px; background:var(--surface); border:1px dashed rgba(13,148,136,0.4); font-size:10.5px;">
        <span style="color:var(--col-teal); font-weight:700; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">🏠 ${reStatusShort}</span>
        <button type="button" class="btn-mini" data-fire-viewmode="detail" style="padding:1px 7px; font-size:10px; flex-shrink:0;">상세보기 ▸</button>
      </div>
    ` : `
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
          ${isReLinked ? `
            <span style="display:inline-flex; align-items:center; gap:4px; font-weight:800; color:var(--col-teal); padding:2px 7px; border-radius:6px; background:rgba(13,148,136,0.1); border:1px solid rgba(13,148,136,0.3);" title="아래 '부동산·보증금 연동' 패널에서 전월세전환/입주/매각 설정을 조정하세요">
              🏠 연동 순월세 ${fmtCompact(effRent)}
            </span>
          ` : `
            <label style="display:inline-flex; align-items:center; gap:4px; font-weight:700; color:var(--col-teal);">
              <input type="checkbox" id="fireAutoRentChk" ${cfg.useAutoRent ? 'checked' : ''} /> 월세 자동(${fmtCompact(autoRent)})
            </label>
            <input type="text" inputmode="numeric" id="fireRentInp" value="${fmtNum(effRent)}" ${cfg.useAutoRent ? 'disabled' : ''} style="width:82px; padding:3px 6px; text-align:right; border:1px solid var(--border); border-radius:6px; background:var(--surface); color:var(--text);" />
          `}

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

      ${reLinkPanelHtml}
    `}

    <!-- 생애 곡선 (v37.80: 2020년 실적~은퇴후 X축 동기화 2단 풀와이드 차트) -->
    <div style="background:var(--surface); border:1px solid var(--border); border-radius:12px; padding:${isSimpleView ? '11px 11px' : '14px 16px'}; margin-bottom:${isSimpleView ? '9px' : '12px'};">
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:6px;">
        <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
          <span style="font-size:${isSimpleView ? '12px' : '13px'}; font-weight:800; color:var(--text);">
            ${isBucketsChart
              ? (isSimpleView ? `■ 잔고 · 현금(+)·세금(-) (${histData.startYear}→${cfg.lifeExpectancy}세)` : `■ 생애 계좌별 잔고 & 현금흐름(+)·세금/건보료(-) 통합 차트 (${histData.startYear}년 실적 → ${retireCalYear}년 은퇴 → ${cfg.lifeExpectancy}세)`)
              : (isSimpleView ? `■ 생애 순자산 (${cfg.curAge}→${cfg.lifeExpectancy}세)` : `■ 생애 순자산 곡선 (${cfg.curAge}세 → ${cfg.retireAge}세 은퇴 → ${cfg.lifeExpectancy}세)`)}
          </span>
          <div style="display:inline-flex; gap:3px; background:var(--surface-2); padding:2px; border-radius:8px; border:1px solid var(--border);">
            <button type="button" class="btn-mini ${!isBucketsChart ? 'accent' : ''}" data-fire-chartmode="networth" style="padding:2px 7px; font-size:10.5px; border:none;">순자산</button>
            <button type="button" class="btn-mini ${isBucketsChart ? 'accent' : ''}" data-fire-chartmode="buckets" style="padding:2px 7px; font-size:10.5px; border:none;">${isSimpleView ? '계좌별 2단' : '잔고·현금/세금(2단)'}</button>
          </div>
          ${lifeChartRangeBtnsHtml}
        </div>
        ${isSimpleView ? '' : `<span style="font-size:11px; font-weight:700; display:flex; gap:10px; flex-wrap:wrap;">${lifeChartLegendHtml}</span>`}
      </div>
      ${lifeChartSvgHtml}
      ${isSimpleView ? `<div style="font-size:10px; color:var(--text-muted); display:flex; gap:8px; flex-wrap:wrap; margin-top:4px;">${lifeChartLegendHtml}</div>` : ''}
      ${lifeChartSubFooterHtml}
    </div>

    ${isSimpleView ? '' : `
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
            <button type="button" class="btn-mini ${cfg.drawMode === 'mixed' ? 'accent' : ''}" data-fire-drawmode="mixed" title="55세 전 계좌 동시 개시 · 과세연금 연 1,500만 잔액비례 분산(1~10년차 120% 한도 방어) + 부족분 비과세·퇴직금 혼합 인출">혼합 절세인출 (1,500만·120%)</button>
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
    `}

    <!-- AI 은퇴 · 자산 종합 분석 & 실행 플랜 카드 (간편보기: 정량 진단 4카드 기본 접힘 v37.29) -->
    <div style="background:var(--surface); border:1px solid var(--border); border-left:3.5px solid var(--col-purple); border-radius:12px; padding:${isSimpleView ? '11px 12px' : '13px 15px'};">
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; ${aiCardsOpen || geminiReportHtml ? 'margin-bottom:9px;' : ''}">
        <div>
          <span style="font-size:${isSimpleView ? '12.5px' : '13.5px'}; font-weight:800; color:var(--text);">🤖 ${isSimpleView ? 'AI 은퇴 분석' : 'AI 은퇴 · 자산 종합 분석 & 실행 플랜'}</span>
          ${isSimpleView ? '' : `
            <div style="font-size:11px; color:var(--text-muted); margin-top:2px;">
              현재 수입·지출·자산·부채·부동산·연금 현황과 은퇴 세팅을 종합 역산해 <strong>지금 해야 할 일</strong>을 제안합니다.
            </div>
          `}
        </div>
        <div style="display:flex; align-items:center; gap:5px; flex-wrap:wrap;">
          <button type="button" class="btn-mini" id="fireToggleAiCardsBtn" style="padding:3px 7px; font-size:10.5px; font-weight:700;">
            ${aiCardsOpen ? '▾ 진단카드 접기' : '▸ 진단카드 4개 펼치기'}
          </button>
          <button type="button" class="btn-mini accent" id="fireRunGeminiAiBtn" ${_fireAiLoading ? 'disabled' : ''} style="background:var(--col-purple); border-color:var(--col-purple); color:#fff; font-weight:800;">
            ${_fireAiLoading ? '✨ 분석 중…' : (cachedAiReport && cachedAiReport.text ? '✨ Gemini 재분석' : (hasGeminiKey ? (isSimpleView ? '✨ Gemini 분석' : '✨ Gemini 심층 AI 분석') : (isSimpleView ? '✨ Gemini (API키)' : '✨ Gemini 심층 분석 (API 키 연동)')))}
          </button>
        </div>
      </div>

      ${aiCardsOpen ? `
        <div style="display:grid; grid-template-columns:${isSimpleView ? '1fr' : 'repeat(auto-fit, minmax(290px, 1fr))'}; gap:9px;">
          ${aiCardsHtml}
        </div>
      ` : ''}

      ${geminiReportHtml}
    </div>
  `;

  // Bind presets
  container.querySelectorAll('[data-fire-preset]').forEach(btn => {
    btn.addEventListener('click', () => applyFirePreset(btn.dataset.firePreset));
  });

  // Bind 간편/상세 보기 전환 토글 (v37.29)
  container.querySelectorAll('[data-fire-viewmode]').forEach(btn => {
    btn.addEventListener('click', () => {
      const next = btn.dataset.fireViewmode === 'simple' ? 'simple' : 'detail';
      if ((next === 'simple') === isSimpleView && _fireViewModeOverride === next) return;
      _fireViewModeOverride = next;
      renderGoalRetirementTab();
      if (typeof showToast === 'function') {
        showToast(next === 'simple'
          ? '간편보기(핵심 KPI · 기본설정 · 곡선 · AI)로 전환했습니다.'
          : '상세보기(부동산 연동 · 6계좌 · 진단카드 전체)로 전환했습니다.');
      }
    });
  });

  // Bind AI 정량 진단 카드 4개 접기/펼치기 (간편보기 기본 접힘 · 상세보기 기본 펼침 v37.29)
  const toggleAiCardsBtn = document.getElementById('fireToggleAiCardsBtn');
  if (toggleAiCardsBtn) {
    toggleAiCardsBtn.addEventListener('click', () => {
      if (isSimpleView) _fireSimpleAiCardsOpen = !_fireSimpleAiCardsOpen;
      else _fireDetailAiCardsOpen = !_fireDetailAiCardsOpen;
      renderGoalRetirementTab();
    });
  }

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

  // Bind 부동산 · 보증금 연동 패널 이벤트 (v37.25)
  const saveReLinkFromDom = (overridePatch = {}) => {
    const nextRl = { ...cfg.reLink };
    const enChk = document.getElementById('fireReLinkEnabledChk');
    if (enChk) nextRl.enabled = enChk.checked;
    const actEl = document.getElementById('fireReActionAge');
    if (actEl) nextRl.actionAge = Math.max(cfg.curAge, Math.min(cfg.lifeExpectancy, Number(actEl.value) || cfg.retireAge));
    const depEl = document.getElementById('fireReDepManualInp');
    if (depEl) {
      const rawD = String(depEl.value || '').trim();
      if (rawD === '') nextRl.depositManual = null;
      else {
        const krw = Math.max(0, Math.round((Number(rawD) || 0) * 10000));
        const autoManKrw = Math.round((reSnap.baseDeposit || 0) / 10000) * 10000;
        nextRl.depositManual = (nextRl.depositManual === null && Math.abs(krw - autoManKrw) < 50000) ? null : krw;
      }
    }
    const escEl = document.getElementById('fireReEscPctInp');
    if (escEl) nextRl.depositEscalationPct = Math.max(0, Math.min(20, Number(escEl.value) || 0));
    const grEl = document.getElementById('fireReGrowthPctInp');
    if (grEl) nextRl.reGrowthPct = Math.max(-10, Math.min(15, Number(grEl.value) || 0));
    const ratioEl = document.getElementById('fireReConvRatioInp');
    if (ratioEl) nextRl.convertRatioPct = Math.max(0, Math.min(100, Number(ratioEl.value) || 0));
    const crEl = document.getElementById('fireReConvRateInp');
    if (crEl) nextRl.convRatePct = Math.max(0.5, Math.min(15, Number(crEl.value) || reSnap.defaultConvRate || 4.5));
    const drrEl = document.getElementById('fireReDepResRateInp');
    if (drrEl) {
      const rawR = String(drrEl.value || '').trim();
      const autoHalf = Number(((nextRl.convRatePct || reSnap.defaultConvRate || 4.5) * 0.5).toFixed(2));
      if (rawR === '') {
        nextRl.depReserveRateManual = null;
      } else {
        const valR = Math.max(0, Math.min(15, Number(Number(rawR).toFixed(2)) || 0));
        if (nextRl.depReserveRateManual === null && Math.abs(valR - autoHalf) < 0.01) {
          nextRl.depReserveRateManual = null;
        } else {
          nextRl.depReserveRateManual = valR;
        }
      }
    }
    const lrEl = document.getElementById('fireReLoanRateInp');
    if (lrEl) nextRl.loanRatePct = Math.max(0.5, Math.min(15, Number(lrEl.value) || 4.0));
    const lyEl = document.getElementById('fireReLoanYearsInp');
    if (lyEl) nextRl.loanYears = Math.max(5, Math.min(40, Number(lyEl.value) || 30));
    const scEl = document.getElementById('fireReSellCostInp');
    if (scEl) nextRl.sellCostPct = Math.max(0, Math.min(45, Number(scEl.value) || 0));
    const prEl = document.getElementById('fireRePostSellRentInp');
    if (prEl) nextRl.postSellMonthlyRent = Math.max(0, Math.round((Number(prEl.value) || 0) * 10000));
    const arEl = document.getElementById('fireReAllocRateInp');
    if (arEl) nextRl.allocReturnRatePct = Math.max(0, Math.min(15, Number(Number(arEl.value).toFixed(2)) || 0));
    const abEl = document.getElementById('fireReAllocBufInp');
    if (abEl) nextRl.allocBufferAmt = Math.max(0, Math.round((Number(abEl.value) || 0) * 10000));
    const acEl = document.getElementById('fireReAllocCustomLoanInp');
    if (acEl) nextRl.allocCustomLoanCap = Math.max(0, Math.round((Number(acEl.value) || 0) * 10000));
    Object.assign(nextRl, overridePatch);
    cfg.reLink = nextRl;
    return nextRl;
  };

  const reEnChk = document.getElementById('fireReLinkEnabledChk');
  if (reEnChk) {
    reEnChk.addEventListener('change', () => {
      saveReLinkFromDom({ enabled: reEnChk.checked });
      state.fireSimConfig = cfg;
      if (typeof saveState === 'function') saveState();
      renderGoalRetirementTab();
      if (typeof showToast === 'function') {
        showToast(reEnChk.checked
          ? '부동산·보증금 연동(순수 금융자산 기준) 모드를 켰습니다.'
          : '연동을 끄고 기존 총 순자산 기준으로 전환했습니다.');
      }
    });
  }

  const reColBtn = document.getElementById('fireToggleReCollapseBtn');
  if (reColBtn) {
    reColBtn.addEventListener('click', () => {
      cfg.reLink.panelCollapsed = !cfg.reLink.panelCollapsed;
      state.fireSimConfig = cfg;
      if (typeof saveState === 'function') saveState();
      renderGoalRetirementTab();
    });
  }

  const reResetDepBtn = document.getElementById('fireResetReDepBtn');
  if (reResetDepBtn) {
    reResetDepBtn.addEventListener('click', () => {
      saveReLinkFromDom({ depositManual: null });
      state.fireSimConfig = cfg;
      if (typeof saveState === 'function') saveState();
      renderGoalRetirementTab();
    });
  }

  const reResetDepResRateBtn = document.getElementById('fireResetDepResRateBtn');
  if (reResetDepResRateBtn) {
    reResetDepResRateBtn.addEventListener('click', () => {
      saveReLinkFromDom({ depReserveRateManual: null });
      state.fireSimConfig = cfg;
      if (typeof saveState === 'function') saveState();
      renderGoalRetirementTab();
      if (typeof showToast === 'function') {
        const autoHalf = Number(((cfg.reLink.convRatePct || 4.5) * 0.5).toFixed(2));
        showToast(`예상 증액보증금 운용률을 전환율의 절반(${autoHalf}%)으로 복원했습니다.`);
      }
    });
  }

  container.querySelectorAll('[data-fire-usedepres]').forEach(btn => {
    btn.addEventListener('click', () => {
      const nextUse = btn.dataset.fireUsedepres === 'on';
      saveReLinkFromDom({ useDepReserve: nextUse });
      state.fireSimConfig = cfg;
      if (typeof saveState === 'function') saveState();
      renderGoalRetirementTab();
      if (typeof showToast === 'function') {
        showToast(nextUse
          ? '예상 증액보증금을 반환·매각 시점에 별도 버킷에서 충당하도록 반영했습니다.'
          : '예상 증액보증금을 비연금 잔고와 분리해 별도 표기만 하도록 전환했습니다.');
      }
    });
  });

  container.querySelectorAll('[data-fire-remode]').forEach(btn => {
    btn.addEventListener('click', () => {
      const m = btn.dataset.fireRemode;
      saveReLinkFromDom({ mode: m });
      state.fireSimConfig = cfg;
      if (typeof saveState === 'function') saveState();
      renderGoalRetirementTab();
    });
  });

  container.querySelectorAll('[data-fire-reage]').forEach(btn => {
    btn.addEventListener('click', () => {
      const a = Math.max(cfg.curAge, Math.min(cfg.lifeExpectancy, Number(btn.dataset.fireReage) || cfg.retireAge));
      saveReLinkFromDom({ actionAge: a });
      state.fireSimConfig = cfg;
      if (typeof saveState === 'function') saveState();
      renderGoalRetirementTab();
    });
  });

  container.querySelectorAll('[data-fire-refund]').forEach(btn => {
    btn.addEventListener('click', () => {
      saveReLinkFromDom({ fundingOrder: btn.dataset.fireRefund });
      state.fireSimConfig = cfg;
      if (typeof saveState === 'function') saveState();
      renderGoalRetirementTab();
    });
  });

  container.querySelectorAll('[data-fire-retax]').forEach(btn => {
    btn.addEventListener('click', () => {
      saveReLinkFromDom({ taxMode: btn.dataset.fireRetax });
      state.fireSimConfig = cfg;
      if (typeof saveState === 'function') saveState();
      renderGoalRetirementTab();
    });
  });

  container.querySelectorAll('[data-fire-rebiz]').forEach(btn => {
    btn.addEventListener('click', () => {
      saveReLinkFromDom({ bizReg: btn.dataset.fireRebiz });
      state.fireSimConfig = cfg;
      if (typeof saveState === 'function') saveState();
      renderGoalRetirementTab();
    });
  });

  const reRatioRange = document.getElementById('fireReConvRatioRange');
  const reRatioInp = document.getElementById('fireReConvRatioInp');
  if (reRatioRange && reRatioInp) {
    reRatioRange.addEventListener('input', () => { reRatioInp.value = reRatioRange.value; });
    reRatioRange.addEventListener('change', () => {
      saveReLinkFromDom({ convertRatioPct: Number(reRatioRange.value) || 0 });
      state.fireSimConfig = cfg;
      if (typeof saveState === 'function') saveState();
      renderGoalRetirementTab();
    });
    reRatioInp.addEventListener('input', () => { reRatioRange.value = Math.max(0, Math.min(100, Number(reRatioInp.value) || 0)); });
  }

  const allocToggleBtn = document.getElementById('fireToggleAllocOpenBtn');
  if (allocToggleBtn) {
    allocToggleBtn.addEventListener('click', () => {
      saveReLinkFromDom({ allocPanelOpen: !(cfg.reLink.allocPanelOpen !== false) });
      state.fireSimConfig = cfg;
      if (typeof saveState === 'function') saveState();
      renderGoalRetirementTab();
    });
  }

  container.querySelectorAll('[data-fire-allocloan]').forEach(btn => {
    btn.addEventListener('click', () => {
      saveReLinkFromDom({ allocGoalLoanMode: btn.dataset.fireAllocloan });
      state.fireSimConfig = cfg;
      if (typeof saveState === 'function') saveState();
      renderGoalRetirementTab();
    });
  });

  const allocApplyOptsBtn = document.getElementById('fireApplyAllocOptsBtn');
  if (allocApplyOptsBtn) {
    allocApplyOptsBtn.addEventListener('click', () => {
      saveReLinkFromDom();
      state.fireSimConfig = cfg;
      if (typeof saveState === 'function') saveState();
      renderGoalRetirementTab();
      if (typeof showToast === 'function') showToast('입주 시점별 저축 배분 역산을 갱신했습니다.');
    });
  }

  container.querySelectorAll('[data-fire-apply-movein]').forEach(btn => {
    btn.addEventListener('click', () => {
      if (!moveInPlan) return;
      const targetAge = Number(btn.dataset.fireApplyMovein);
      const row = moveInPlan.rows.find(x => x.age === targetAge);
      if (!row) return;
      const ap = row.applyPlan;
      saveReLinkFromDom({ actionAge: ap.age });
      if (!cfg.buckets) cfg.buckets = {};
      if (cfg.buckets.penSav) cfg.buckets.penSav.annualAdd = ap.penSavAnn;
      if (cfg.buckets.genIrp) cfg.buckets.genIrp.annualAdd = ap.genIrpAnn;
      if (cfg.buckets.penSavNonTax) cfg.buckets.penSavNonTax.annualAdd = ap.penSavNonTaxAnn;
      if (cfg.buckets.isa) cfg.buckets.isa.annualAdd = ap.isaAnn;
      state.fireSimConfig = cfg;
      if (typeof saveState === 'function') saveState();
      renderGoalRetirementTab();
      if (typeof showToast === 'function') {
        showToast(`${ap.calYear}(${ap.age}세) 입주 배분 적용: 연금저축1 ${fmtCompact(ap.penSavAnn)} · IRP ${fmtCompact(ap.genIrpAnn)}${ap.penSavNonTaxAnn > 0 ? ` · 연금저축2 ${fmtCompact(ap.penSavNonTaxAnn)}` : ''}${ap.isaAnn > 0 ? ` · ISA ${fmtCompact(ap.isaAnn)}` : ''} · 비연금 월 ${fmtCompact(ap.npMonthly)}`);
      }
    });
  });

  const reApplyBtn = document.getElementById('fireApplyReLinkBtn');
  if (reApplyBtn) {
    reApplyBtn.addEventListener('click', () => {
      saveReLinkFromDom();
      state.fireSimConfig = cfg;
      if (typeof saveState === 'function') saveState();
      renderGoalRetirementTab();
      if (typeof showToast === 'function') showToast('부동산·보증금 연동 시뮬레이션이 갱신되었습니다.');
    });
  }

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

  // Bind life chart mode toggle (순자산 / 계좌별 잔고·현금흐름 2단) & horizon toggle (v37.80)
  container.querySelectorAll('[data-fire-chartmode]').forEach(btn => {
    btn.addEventListener('click', () => {
      const nextChartMode = btn.dataset.fireChartmode === 'networth' ? 'networth' : 'buckets';
      if (cfg.lifeChartMode === nextChartMode) return;
      cfg.lifeChartMode = nextChartMode;
      state.fireSimConfig = cfg;
      if (typeof saveState === 'function') saveState();
      renderGoalRetirementTab();
    });
  });

  container.querySelectorAll('[data-fire-horizon]').forEach(btn => {
    btn.addEventListener('click', () => {
      const nextH = btn.dataset.fireHorizon === 'all' ? 'all' : 'focus';
      if (_fireChartHorizon === nextH) return;
      _fireChartHorizon = nextH;
      renderGoalRetirementTab();
    });
  });

  const fireWideScrollEl = document.getElementById('fireWideChartScroll');
  if (fireWideScrollEl && typeof enableDragScroll === 'function') {
    enableDragScroll(fireWideScrollEl);
  }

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

  // Bind draw mode toggle (v38.02: mixed / priority / rate)
  container.querySelectorAll('[data-fire-drawmode]').forEach(btn => {
    btn.addEventListener('click', () => {
      const rawM = btn.dataset.fireDrawmode;
      const nextMode = (rawM === 'rate' || rawM === 'priority' || rawM === 'mixed') ? rawM : 'mixed';
      if (cfg.drawMode === nextMode) return;
      cfg.drawMode = nextMode;
      state.fireSimConfig = cfg;
      if (typeof saveState === 'function') saveState();
      renderGoalRetirementTab();
      if (typeof showToast === 'function') {
        showToast(nextMode === 'mixed'
          ? '혼합 절세인출 모드(매년 과세연금 1,500만 한도 + 비과세 혼합)로 전환했습니다.'
          : (nextMode === 'priority'
            ? '출금 우선순위 순차인출 모드로 전환했습니다.'
            : '계좌별 출금률 정액인출 모드로 전환했습니다.'));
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
      const hasBucketTable = !!container.querySelector('[data-fb-rate="genIrp"]');
      const nextBuckets = {};
      FIRE_BUCKET_KEYS.forEach(k => {
        if (!hasBucketTable) {
          nextBuckets[k] = { ...(cfg.buckets[k] || {}) };
          return;
        }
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
      const salGrowEl = document.getElementById('fireSalGrowInp');
      const otherEl = document.getElementById('fireOtherInp');
      const useAutoDivNext = autoDivChk ? !!autoDivChk.checked : cfg.useAutoDiv;
      const nextManualDiv = (autoDivChk && !useAutoDivNext && divInp)
        ? Math.max(0, parseNum(divInp.value))
        : cfg.extraMonthlyDiv;
      const hasRePanel = !!document.getElementById('fireReLinkEnabledChk');
      const syncedReLink = hasRePanel ? saveReLinkFromDom() : cfg.reLink;
      state.fireSimConfig = {
        ...cfg,
        reLink: syncedReLink,
        penSavNonTaxPrincipalManual: nextNonTaxPrinManual,
        preset: 'custom',
        curAge: Math.max(20, Math.min(80, Number(document.getElementById('fireCurAge').value) || cfg.curAge || 43)),
        retireAge: Math.max(30, Math.min(85, Number(document.getElementById('fireRetAge').value) || cfg.retireAge || 55)),
        lifeExpectancy: Math.max(65, Math.min(105, Number(document.getElementById('fireLifeAge').value) || cfg.lifeExpectancy || 90)),
        baseSalary2026: Math.max(10000000, parseNum(document.getElementById('fireSal26Inp').value)),
        salaryGrowthPct: salGrowEl ? Math.max(0, Math.min(15, Number(salGrowEl.value) || 0)) : cfg.salaryGrowthPct,
        monthlySave: Math.max(0, parseNum(document.getElementById('fireSaveInp').value)),
        retireMonthlySpend: Math.max(500000, Math.round((Number(parseNum(document.getElementById('fireSpendInp').value)) || 0) * 10000)),
        useAutoRent: autoRentChk ? !!autoRentChk.checked : cfg.useAutoRent,
        extraMonthlyRent: rentInp ? Math.max(0, parseNum(rentInp.value)) : cfg.extraMonthlyRent,
        useAutoDiv: useAutoDivNext,
        extraMonthlyDiv: nextManualDiv,
        extraMonthlyOther: otherEl ? Math.max(0, parseNum(otherEl.value)) : cfg.extraMonthlyOther,
        useAutoNps: autoNpsChk ? !!autoNpsChk.checked : cfg.useAutoNps,
        npsMonthlyManual: npsInp ? Math.max(0, parseNum(npsInp.value)) : cfg.npsMonthlyManual,
        buckets: nextBuckets
      };
      if (typeof saveState === 'function') saveState();
      renderGoalRetirementTab();
      if (typeof showToast === 'function') showToast('은퇴 역산 · 계좌별 출금 우선순위 시뮬레이션이 갱신되었습니다.');
    });
  }
}

/* ================= #3. 대시보드 고정비·구독 요약 & 월 구독 관리·체크리스트 일괄추가 (v37.43) ================= */
let subModalActiveTab = 'batch'; // 'batch' | 'candidates' | 'manage'
let subModalTargetYM = '';
let subModalBatchDrafts = {}; // `${targetYM}|${subId}` -> { checked, date, amount, foreignAmt, fxRate, memo }
let subModalEditingId = null;
let subModalShowDismissed = false;
let subModalKeyBound = false;

function subEsc(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function ensureSubStore() {
  if (typeof ensureSubscriptionsState === 'function') ensureSubscriptionsState(state);
  else {
    if (!Array.isArray(state.subscriptions)) state.subscriptions = [];
    if (!Array.isArray(state.subscriptionDismissed)) state.subscriptionDismissed = [];
  }
}

function normalizeSubMemoKey(rawMemo) {
  let s = String(rawMemo || '').trim();
  if (!s) return '';
  s = s.replace(/\s*\(\d+분할\)\s*$/g, '');
  s = s.replace(/[\(\[]\s*(?:\d{2,4}[./-])?\d{1,2}월(?:분)?\s*[\)\]]/g, ' ');
  s = s.replace(/\b\d{4}[./-]\d{1,2}(?:[./-]\d{1,2})?\b/g, ' ');
  s = s.replace(/^\s*\d{1,2}월(?:분)?\s+/g, '');
  s = s.replace(/\s+\d{1,2}월(?:분)?\s*$/g, '');
  s = s.replace(/\s+/g, ' ').trim().toLowerCase();
  return s;
}

function circularDayDiff(d1, d2) {
  const diff = Math.abs(Number(d1) - Number(d2));
  return Math.min(diff, 31 - diff);
}

function pickCircularCenterDay(days) {
  if (!days || !days.length) return 1;
  let bestDay = days[0];
  let bestSum = Infinity;
  let bestMax = Infinity;
  days.forEach(anchor => {
    const diffs = days.map(d => circularDayDiff(d, anchor));
    const s = diffs.reduce((acc, v) => acc + v, 0);
    const mx = Math.max(...diffs);
    if (s < bestSum || (s === bestSum && mx < bestMax)) {
      bestSum = s;
      bestMax = mx;
      bestDay = anchor;
    }
  });
  return { centerDay: bestDay, maxSpread: bestMax };
}

function getSubClampedDateISO(ymStr, dayOfMonth) {
  const [y, m] = String(ymStr || '').split('-').map(Number);
  const safeY = y || Number(state.currentYear) || new Date().getFullYear();
  const safeM = m || Number(state.currentMonth) || (new Date().getMonth() + 1);
  const maxD = typeof daysInMonth === 'function' ? daysInMonth(safeY, safeM) : new Date(safeY, safeM, 0).getDate();
  const d = Math.max(1, Math.min(maxD, Math.round(Number(dayOfMonth) || 1)));
  return `${safeY}-${pad2(safeM)}-${pad2(d)}`;
}

function getRegisteredSubKeywordsSet() {
  ensureSubStore();
  const set = new Set();
  (state.subscriptions || []).forEach(sub => {
    if (!sub) return;
    const kw = normalizeSubMemoKey(sub.memoKeyword || '');
    const nm = normalizeSubMemoKey(sub.name || '');
    if (kw) set.add(kw);
    if (nm) set.add(nm);
  });
  return set;
}

function isTxFullCancelledSafe(tx) {
  if (!tx || !tx.isCancelled) return false;
  if (typeof getExpenseCancellationInfo === 'function') return !!getExpenseCancellationInfo(tx).isFullCancel;
  return Number(tx.cancelAmount) >= Number(tx.netAmount);
}

/* ---- 최근 3개월 연속 · ±5일 · 유사금액 구독 후보 자동 탐지 ---- */
function detectSubscriptionCandidates(targetY = null, targetM = null) {
  ensureSubStore();
  const y = Number(targetY) || Number(state.currentYear) || new Date().getFullYear();
  const m = Number(targetM) || Number(state.currentMonth) || (new Date().getMonth() + 1);

  const wA = [shiftYM(y, m, -2), shiftYM(y, m, -1), { y, m }].map(o => ymKey(o.y, o.m));
  const wB = [shiftYM(y, m, -3), shiftYM(y, m, -2), shiftYM(y, m, -1)].map(o => ymKey(o.y, o.m));
  const scanYMs = new Set([...wA, ...wB]);

  const dismissedSet = new Set(state.subscriptionDismissed || []);
  const regKwSet = getRegisteredSubKeywordsSet();
  const activeCfRuleKws = new Set(
    (state.cashflowRules || [])
      .filter(r => r && r.active !== false && r.type !== 'income')
      .map(r => normalizeSubMemoKey(r.keyword))
      .filter(Boolean)
  );
  const subFallbackCatRe = /(구독|요금|보험|임대|관리비|통신|OTT|멤버십|렌탈|창고|헬스|회비|넷플|유튜브|월세)/i;

  // groupKey -> { key, displayName, memoKeyword, byYM: Map<ym, tx[]> }
  const groups = new Map();
  (state.expenseTransactions || []).forEach(tx => {
    if (!tx || tx.isVoucherCharge || tx.sourceSubId) return;
    if (isTxFullCancelledSafe(tx)) return;
    if ((Number(tx.installment) || 1) > 1) return;
    const dt = String(tx.date || '');
    const ym = dt.slice(0, 7);
    if (!scanYMs.has(ym)) return;
    const netAmt = Math.round(Number(tx.netAmount ?? tx.amount) || 0);
    if (!(netAmt > 0)) return;

    const rawMemo = String(tx.memo || '').trim();
    const normMemo = normalizeSubMemoKey(rawMemo);
    let gKey = '';
    let dispName = '';
    let memoKw = '';
    if (normMemo && normMemo.length >= 2) {
      gKey = `m::${normMemo}`;
      memoKw = rawMemo.replace(/\s*\(\d+분할\)\s*$/g, '').trim();
      dispName = memoKw;
    } else if (tx.cat3 && tx.cat3 !== '기타' && subFallbackCatRe.test(`${tx.cat2 || ''} ${tx.cat3 || ''}`)) {
      gKey = `c::${tx.cat1 || ''}|${tx.cat2 || ''}|${tx.cat3 || ''}|${tx.payProd || ''}|${tx.user || ''}`;
      memoKw = '';
      dispName = tx.cat3;
    } else {
      return;
    }

    if (!groups.has(gKey)) {
      groups.set(gKey, { key: gKey, displayName: dispName, memoKeyword: memoKw, byYM: new Map() });
    }
    const g = groups.get(gKey);
    if (normMemo && memoKw) {
      // prefer cleaner shorter display memo without month tag
      const cleanRaw = rawMemo.replace(/\s*\(\d+분할\)\s*$/g, '').trim();
      if (!g.memoKeyword || cleanRaw.length < g.memoKeyword.length) g.memoKeyword = cleanRaw;
      g.displayName = g.memoKeyword;
    }
    if (!g.byYM.has(ym)) g.byYM.set(ym, []);
    g.byYM.get(ym).push(tx);
  });

  const cands = [];
  const dismissedList = [];
  groups.forEach(g => {
    // Check if already covered by registered subscriptions
    if (g.key.startsWith('m::')) {
      const mNorm = g.key.slice(3);
      if (regKwSet.has(mNorm)) return;
      for (const rkw of regKwSet) {
        if (rkw.length >= 2 && (mNorm === rkw || (mNorm.length >= 3 && rkw.length >= 3 && (mNorm.includes(rkw) || rkw.includes(mNorm))))) {
          return;
        }
      }
    }

    // Try Window A (m-2, m-1, m) first, then Window B (m-3, m-2, m-1)
    let matchedTxs = null;
    let matchedWin = '';
    for (const [label, win] of [['A', wA], ['B', wB]]) {
      const countsOk = win.every(ym => {
        const arr = g.byYM.get(ym);
        return arr && arr.length === 1;
      });
      if (!countsOk) continue;
      const txs3 = win.map(ym => g.byYM.get(ym)[0]);
      const days = txs3.map(t => Number((t.date || '').slice(8, 10)) || 1);
      const { centerDay, maxSpread } = pickCircularCenterDay(days);
      if (maxSpread > 5) continue;

      const allFx = txs3.every(t => t.isOverseas && Number(t.foreignAmt) > 0);
      const anyFx = txs3.some(t => !!t.isOverseas);
      let amtOk = false;
      if (allFx) {
        const fs = txs3.map(t => Number(t.foreignAmt)).sort((a, b) => a - b);
        const medF = fs[1];
        amtOk = fs.every(f => Math.abs(f - medF) <= Math.max(0.5, medF * 0.01));
      } else {
        const as = txs3.map(t => Math.round(Number(t.netAmount ?? t.amount) || 0)).sort((a, b) => a - b);
        const medA = as[1];
        const tolPct = anyFx ? 0.15 : 0.05;
        amtOk = as.every(a => Math.abs(a - medA) <= Math.max(1000, medA * tolPct));
      }
      if (!amtOk) continue;

      matchedTxs = { txs3, centerDay, allFx, anyFx };
      matchedWin = label;
      break;
    }

    if (!matchedTxs) return;
    const latest = matchedTxs.txs3[matchedTxs.txs3.length - 1];
    const normM = g.key.startsWith('m::') ? g.key.slice(3) : '';
    const item = {
      key: g.key,
      window: matchedWin,
      name: g.displayName || latest.cat3 || '정기구독',
      memoKeyword: g.memoKeyword || g.displayName || '',
      dayOfMonth: matchedTxs.centerDay,
      amount: Math.round(Number(latest.netAmount ?? latest.amount) || 0),
      isOverseas: !!matchedTxs.anyFx,
      foreignAmt: matchedTxs.allFx ? Number(latest.foreignAmt) || 0 : (latest.isOverseas ? (Number(latest.foreignAmt) || 0) : 0),
      fxCurrency: latest.fxCurrency || 'USD',
      fxRate: Number(latest.fxRate) || 0,
      cat1: latest.cat1 || '',
      cat2: latest.cat2 || '',
      cat3: latest.cat3 || '',
      payType: latest.payType || '신용카드',
      payInst: latest.payInst || '',
      payProd: latest.payProd || '',
      user: latest.user || (state.users && state.users[0] && state.users[0].name) || '본인',
      includePerf: latest.includePerf !== false,
      includeTax: latest.includeTax !== false,
      syncAccountBalance: latest.syncAccountBalance !== false,
      inCashflowRules: !!(normM && activeCfRuleKws.has(normM)),
      trail: matchedTxs.txs3.map(t => ({
        date: t.date || '',
        ym: (t.date || '').slice(0, 7),
        amount: Math.round(Number(t.netAmount ?? t.amount) || 0),
        foreignAmt: t.isOverseas ? (Number(t.foreignAmt) || 0) : 0,
        isOverseas: !!t.isOverseas
      }))
    };

    if (dismissedSet.has(g.key)) dismissedList.push(item);
    else cands.push(item);
  });

  const sortFn = (a, b) => (a.window !== b.window ? a.window.localeCompare(b.window) : b.amount - a.amount);
  return {
    candidates: cands.sort(sortFn),
    dismissed: dismissedList.sort(sortFn)
  };
}

function getSubStatusForMonth(sub, targetYM) {
  const exactTx = (state.expenseTransactions || []).find(tx =>
    tx && !isTxFullCancelledSafe(tx) && tx.sourceSubId === sub.id && (tx.subYM === targetYM || (tx.date || '').slice(0, 7) === targetYM)
  );
  if (exactTx) return { status: 'added', tx: exactTx };

  const kw = normalizeSubMemoKey(sub.memoKeyword || '');
  const nm = normalizeSubMemoKey(sub.name || '');
  const matchKeys = [kw, nm].filter(k => k && k.length >= 2);
  if (matchKeys.length) {
    const suspectTx = (state.expenseTransactions || []).find(tx => {
      if (!tx || tx.isVoucherCharge || isTxFullCancelledSafe(tx)) return false;
      if (!(tx.date || '').startsWith(targetYM)) return false;
      const mNorm = normalizeSubMemoKey(tx.memo || '');
      if (!mNorm) return false;
      return matchKeys.some(k => mNorm.includes(k));
    });
    if (suspectTx) return { status: 'suspect', tx: suspectTx };
  }
  return { status: 'ready', tx: null };
}

function getLatestSubBatchInfo() {
  let latestId = '';
  let latestAt = 0;
  const byBatch = new Map();
  (state.expenseTransactions || []).forEach(tx => {
    if (!tx || !tx.subBatchId) return;
    if (!byBatch.has(tx.subBatchId)) byBatch.set(tx.subBatchId, []);
    byBatch.get(tx.subBatchId).push(tx);
    const t = Number(tx.createdAt) || 0;
    if (t >= latestAt) {
      latestAt = t;
      latestId = tx.subBatchId;
    }
  });
  if (!latestId) return null;
  const txs = byBatch.get(latestId) || [];
  return { id: latestId, count: txs.length, ym: (txs[0] && (txs[0].subYM || (txs[0].date || '').slice(0, 7))) || '', txs };
}

function ensureSubBatchDraft(sub, targetYM, statusObj) {
  const key = `${targetYM}|${sub.id}`;
  if (!subModalBatchDrafts[key]) {
    let defaultFxRate = Number(sub.fxRate) || 0;
    if (sub.isOverseas && !(defaultFxRate > 0)) {
      try {
        const cached = Number(localStorage.getItem('smartview_last_exp_fx_rate'));
        if (cached > 0) defaultFxRate = cached;
      } catch (e) {}
      if (!(defaultFxRate > 0)) defaultFxRate = 1400;
    }
    const defAmt = Math.round(Number(sub.amount) || 0);
    subModalBatchDrafts[key] = {
      checked: sub.active !== false && statusObj.status === 'ready',
      date: getSubClampedDateISO(targetYM, sub.dayOfMonth),
      amount: defAmt,
      foreignAmt: Number(sub.foreignAmt) || 0,
      fxRate: defaultFxRate,
      memo: sub.memoKeyword || sub.name || ''
    };
  }
  return subModalBatchDrafts[key];
}

function getDedupedActiveCashflowRules() {
  const subKwSet = getRegisteredSubKeywordsSet();
  return (state.cashflowRules || []).filter(r => {
    if (!r || r.type === 'income') return false;
    if (r.active === false || r.enabled === false) return false;
    const kw = normalizeSubMemoKey(r.keyword || '');
    if (kw && subKwSet.has(kw)) return false;
    return true;
  });
}

function openSubscriptionModal(initialTab = null) {
  ensureSubStore();
  subModalTargetYM = ymKey(state.currentYear, state.currentMonth);
  subModalEditingId = null;
  subModalShowDismissed = false;
  subModalBatchDrafts = {};

  const activeSubs = (state.subscriptions || []).filter(s => s && s.active !== false);
  const { candidates } = detectSubscriptionCandidates(state.currentYear, state.currentMonth);

  if (initialTab === 'batch' || initialTab === 'candidates' || initialTab === 'manage') {
    subModalActiveTab = initialTab;
  } else if (activeSubs.length > 0) {
    subModalActiveTab = 'batch';
  } else if (candidates.length > 0) {
    subModalActiveTab = 'candidates';
  } else {
    subModalActiveTab = 'manage';
  }

  renderSubscriptionModal();
  const modal = document.getElementById('subscriptionModal');
  if (modal) modal.classList.add('open');

  if (!subModalKeyBound) {
    subModalKeyBound = true;
    const closeBtn = document.getElementById('closeSubscriptionModal');
    if (closeBtn) closeBtn.addEventListener('click', () => {
      const m = document.getElementById('subscriptionModal');
      if (m) m.classList.remove('open');
    });
    if (modal) {
      modal.addEventListener('click', e => {
        if (e.target.id === 'subscriptionModal') modal.classList.remove('open');
      });
    }
    document.addEventListener('keydown', e => {
      const m = document.getElementById('subscriptionModal');
      if (e.key === 'Escape' && m && m.classList.contains('open')) m.classList.remove('open');
    });
  }
}

function getCatTreeHelpers() {
  const c1List = (state.categories && state.categories.expense || []).map(c => c.name);
  const getC2 = (c1) => {
    const obj = (state.categories.expense || []).find(c => c.name === c1);
    const subs = (obj && Array.isArray(obj.subcategories)) ? obj.subcategories : [];
    return subs.length ? subs.map(s => s.name) : ['일반'];
  };
  const getC3 = (c1, c2) => {
    const obj = (state.categories.expense || []).find(c => c.name === c1);
    const mid = (obj && Array.isArray(obj.subcategories)) ? obj.subcategories.find(s => s.name === c2) : null;
    const items = (mid && Array.isArray(mid.items)) ? mid.items : [];
    return items.length ? items.map(s => s.name) : ['기타'];
  };
  return { c1List: c1List.length ? c1List : ['주거/통신'], getC2, getC3 };
}

function applySubscriptionBatchToLedger(targetYM) {
  ensureSubStore();
  const activeSubs = (state.subscriptions || []).filter(s => s && s.active !== false);
  const toInsert = [];
  const pendingSoFar = [];
  const batchId = `subb_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const nowTs = Date.now();

  activeSubs.forEach(sub => {
    const st = getSubStatusForMonth(sub, targetYM);
    const draft = ensureSubBatchDraft(sub, targetYM, st);
    if (!draft.checked) return;
    const amt = Math.max(0, Math.round(Number(draft.amount) || 0));
    if (!(amt > 0)) return;
    const dateIso = /^\d{4}-\d{2}-\d{2}$/.test(String(draft.date || ''))
      ? String(draft.date)
      : getSubClampedDateISO(targetYM, sub.dayOfMonth);
    const effYM = dateIso.slice(0, 7);
    const isCreditCardPay = sub.payType === '신용카드';

    const benRes = typeof computeExpenseBenefitForTx === 'function'
      ? computeExpenseBenefitForTx({
          date: dateIso,
          cat1: sub.cat1, cat2: sub.cat2, cat3: sub.cat3,
          payType: sub.payType, payInst: sub.payInst, payProd: sub.payProd,
          netAmount: amt,
          isOverseas: !!sub.isOverseas,
          includePerf: sub.includePerf !== false
        }, pendingSoFar)
      : { benefit: 0, includePerf: sub.includePerf !== false };

    const txObj = {
      id: `etx_sub_${nowTs}_${toInsert.length}_${Math.random().toString(36).slice(2, 5)}`,
      date: dateIso,
      user: sub.user || (state.users && state.users[0] && state.users[0].name) || '본인',
      cat1: sub.cat1 || '',
      cat2: sub.cat2 || '',
      cat3: sub.cat3 || '',
      payType: sub.payType || '신용카드',
      payInst: sub.payInst || '',
      payProd: sub.payProd || '',
      amount: amt,
      benefit: benRes.benefit || 0,
      benefitAuto: true,
      discountApplied: false,
      discountAmt: 0,
      netAmount: amt,
      installment: 1,
      interestFree: false,
      includePerf: sub.includePerf !== false,
      includeTax: sub.isOverseas ? false : (sub.includeTax !== false),
      isTradMarket: false,
      isOnnuriPay: false,
      onnuriVoucherGroup: '',
      onnuriVoucherItem: '',
      syncAccountBalance: isCreditCardPay ? false : (sub.syncAccountBalance !== false),
      isVoucherCharge: false,
      voucherGroup: '',
      voucherItem: '',
      voucherFaceValue: 0,
      isOverseas: !!sub.isOverseas,
      foreignAmt: sub.isOverseas ? (Number(draft.foreignAmt) || 0) : 0,
      fxRate: sub.isOverseas ? (Number(draft.fxRate) || 0) : 0,
      fxCurrency: sub.isOverseas ? (sub.fxCurrency || 'USD') : '',
      memo: String(draft.memo || sub.memoKeyword || sub.name || '').trim(),
      sourceSubId: sub.id,
      subYM: effYM,
      subBatchId: batchId,
      createdAt: nowTs + toInsert.length
    };
    toInsert.push(txObj);
    pendingSoFar.push(txObj);
  });

  if (!toInsert.length) {
    showToast('선택된 구독 항목이 없습니다.');
    return 0;
  }

  if (!Array.isArray(state.expenseTransactions)) state.expenseTransactions = [];
  const touchedCards = new Set();
  toInsert.forEach(tx => {
    state.expenseTransactions.push(tx);
    touchedCards.add(`${tx.payType}|${tx.payInst}|${tx.payProd}|${(tx.date || '').slice(0, 7)}`);
  });

  if (typeof recomputeCurBillCardBenefits === 'function') {
    touchedCards.forEach(k => {
      const [pt, pi, pp, ym] = k.split('|');
      recomputeCurBillCardBenefits(pt, pi, pp, ym);
    });
  }
  if (typeof recomputeAllDerivedLedgers === 'function') recomputeAllDerivedLedgers();
  if (typeof saveState === 'function') saveState();
  subModalBatchDrafts = {};
  if (typeof renderAll === 'function') renderAll();
  renderSubscriptionModal();
  const sumAmt = toInsert.reduce((s, t) => s + t.netAmount, 0);
  const sumBen = toInsert.reduce((s, t) => s + (t.benefit || 0), 0);
  showToast(`${targetYM.replace('-', '.')} 구독 지출 ${toInsert.length}건(-${fmtNum(sumAmt)}원${sumBen > 0 ? ` · 혜택 +${fmtNum(sumBen)}원` : ''}) 일괄 추가 완료`);
  return toInsert.length;
}

function renderSubscriptionModal() {
  const body = document.getElementById('subscriptionModalBody');
  if (!body) return;
  ensureSubStore();

  const [ty, tm] = (subModalTargetYM || ymKey(state.currentYear, state.currentMonth)).split('-').map(Number);
  const targetYM = ymKey(ty, tm);
  subModalTargetYM = targetYM;

  const allSubs = state.subscriptions || [];
  const activeSubs = allSubs.filter(s => s && s.active !== false);
  const { candidates, dismissed } = detectSubscriptionCandidates(ty, tm);
  const latestBatch = getLatestSubBatchInfo();

  // Compute batch preview rows & sequential benefits
  const batchRows = [];
  const pendingSim = [];
  let checkedCnt = 0;
  let checkedSum = 0;
  let checkedBenSum = 0;
  let readyCnt = 0;

  activeSubs.forEach(sub => {
    const stObj = getSubStatusForMonth(sub, targetYM);
    const draft = ensureSubBatchDraft(sub, targetYM, stObj);
    if (stObj.status === 'ready') readyCnt++;
    let benPreview = { benefit: 0, benefitType: 'discount', label: '', cappedNote: '' };
    if (draft.checked && Number(draft.amount) > 0) {
      if (typeof computeExpenseBenefitForTx === 'function') {
        benPreview = computeExpenseBenefitForTx({
          date: draft.date,
          cat1: sub.cat1, cat2: sub.cat2, cat3: sub.cat3,
          payType: sub.payType, payInst: sub.payInst, payProd: sub.payProd,
          netAmount: Math.round(Number(draft.amount) || 0),
          isOverseas: !!sub.isOverseas,
          includePerf: sub.includePerf !== false
        }, pendingSim);
      }
      pendingSim.push({
        date: draft.date,
        cat1: sub.cat1, cat2: sub.cat2, cat3: sub.cat3,
        payType: sub.payType, payInst: sub.payInst, payProd: sub.payProd,
        netAmount: Math.round(Number(draft.amount) || 0),
        benefit: benPreview.benefit,
        isOverseas: !!sub.isOverseas
      });
      checkedCnt++;
      checkedSum += Math.round(Number(draft.amount) || 0);
      checkedBenSum += benPreview.benefit || 0;
    }
    batchRows.push({ sub, stObj, draft, benPreview });
  });

  const activeMonthTotal = activeSubs.reduce((s, x) => s + (Number(x.amount) || 0), 0);

  let tabBodyHtml = '';

  if (subModalActiveTab === 'batch') {
    const rowsHtml = batchRows.length
      ? batchRows.map(({ sub, stObj, draft, benPreview }) => {
          const pillCls = stObj.status;
          const pillTxt = stObj.status === 'added'
            ? `이미 추가됨 (${(stObj.tx.date || '').slice(5).replace('-', '/')})`
            : (stObj.status === 'suspect'
              ? `수동입력 의심 (${(stObj.tx.date || '').slice(5).replace('-', '/')} · ${fmtCompact(stObj.tx.netAmount ?? stObj.tx.amount)})`
              : '추가 가능');
          const fxHtml = sub.isOverseas ? `
            <div class="sub-batch-fx-row">
              <span>해외 ${subEsc(sub.fxCurrency || 'USD')}</span>
              <input type="number" step="0.01" min="0" data-sub-bfxamt="${subEsc(sub.id)}" value="${draft.foreignAmt || ''}" placeholder="외화" />
              <span>× 환율</span>
              <input type="number" step="0.1" min="0" data-sub-bfxrate="${subEsc(sub.id)}" value="${draft.fxRate || ''}" placeholder="환율" />
            </div>
          ` : '';
          const benHtml = (draft.checked && (benPreview.benefit > 0 || benPreview.cappedNote))
            ? `<div class="sub-batch-ben">${benPreview.benefit > 0 ? `✨ 예상 ${benPreview.benefitType === 'point' ? '적립' : '할인'}: +${fmtNum(benPreview.benefit)}원${benPreview.label ? ` (${subEsc(benPreview.label)})` : ''}` : ''}${benPreview.cappedNote ? ` · <span style="color:var(--col-debt);">${subEsc(benPreview.cappedNote)}</span>` : ''}</div>`
            : '';
          const catPayMeta = `${[sub.cat1, sub.cat2, sub.cat3].filter(Boolean).join(' › ')} · ${sub.payInst || ''} ${sub.payProd || ''} (${sub.user || '본인'})`;
          const suspectSub = stObj.status === 'suspect' && stObj.tx && stObj.tx.memo
            ? `<div style="color:var(--col-debt); font-size:10px; font-weight:700; margin-top:2px;">↳ 감지된 내역: "${subEsc(stObj.tx.memo)}" (${fmtNum(stObj.tx.netAmount ?? stObj.tx.amount)}원)</div>`
            : '';

          return `
            <div class="sub-batch-row ${draft.checked ? 'is-checked' : ''} ${stObj.status === 'added' ? 'is-added' : ''} ${stObj.status === 'suspect' ? 'is-suspect' : ''}">
              <input type="checkbox" class="sub-batch-chk" data-sub-bchk="${subEsc(sub.id)}" ${draft.checked ? 'checked' : ''} aria-label="${subEsc(sub.name)} 선택" />
              <div>
                <div class="sub-batch-title">
                  <span>${subEsc(sub.name || sub.memoKeyword)}</span>
                  ${sub.isOverseas ? `<span class="overseas-pill">해외</span>` : ''}
                  <span class="sub-status-pill ${pillCls}">${pillTxt}</span>
                </div>
                <div class="sub-batch-meta">${subEsc(catPayMeta)}</div>
                ${suspectSub}
                ${fxHtml}
              </div>
              <div class="sub-batch-field">
                <label>사용일자 (매월 ${sub.dayOfMonth}일)</label>
                <input type="date" data-sub-bdate="${subEsc(sub.id)}" value="${subEsc(draft.date)}" />
              </div>
              <div class="sub-batch-field">
                <label>결제 금액 (원)</label>
                <input type="text" inputmode="numeric" data-sub-bamt="${subEsc(sub.id)}" value="${fmtNum(draft.amount)}" style="text-align:right;" />
              </div>
              ${benHtml}
            </div>
          `;
        }).join('')
      : `<div style="padding:26px 12px; text-align:center; color:var(--text-muted); font-size:12.5px; background:var(--surface-2); border-radius:10px; border:1px dashed var(--border);">
           등록된 활성 월 구독이 없습니다.<br/>
           <div style="margin-top:9px; display:flex; gap:6px; justify-content:center; flex-wrap:wrap;">
             <button type="button" class="btn-mini accent" data-sub-goto-tab="candidates">자동 감지 후보 보기 (${candidates.length}건)</button>
             <button type="button" class="btn-mini" data-sub-goto-tab="manage">직접 등록하기</button>
           </div>
         </div>`;

    tabBodyHtml = `
      <div class="sub-summary-strip">
        <span>활성 구독 <strong>${activeSubs.length}건</strong> (월 ${fmtNum(activeMonthTotal)}원) · 선택 <strong style="color:var(--col-teal);" id="subCheckedCountTxt">${checkedCnt}건</strong> (<strong style="color:var(--col-expense);" id="subCheckedSumTxt">-${fmtNum(checkedSum)}원</strong><span style="color:var(--col-asset); margin-left:4px;" id="subCheckedBenTxt">${checkedBenSum > 0 ? `· 혜택 +${fmtNum(checkedBenSum)}원` : ''}</span>)</span>
        <div style="display:flex; gap:5px;">
          <button type="button" class="btn-mini" id="subSelectReadyBtn">미추가 전체선택 (${readyCnt})</button>
          <button type="button" class="btn-mini" id="subSelectNoneBtn">전체해제</button>
        </div>
      </div>
      <div class="sub-list-wrap">${rowsHtml}</div>
      <div class="sub-footer-bar">
        <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
          ${latestBatch ? `<button type="button" class="btn-mini" id="subUndoBatchBtn" style="color:var(--col-expense); border-color:color-mix(in srgb, var(--col-expense) 40%, var(--border));">↩ 직전 일괄추가 취소 (${latestBatch.ym.replace('-', '.')} · ${latestBatch.count}건)</button>` : `<span style="font-size:11px; color:var(--text-muted);">체크한 항목만 각 사용일자에 지출로 저장됩니다.</span>`}
        </div>
        <button type="button" class="btn-primary" id="subApplyBatchBtn" ${checkedCnt === 0 ? 'disabled' : ''} style="background:var(--col-teal); border-color:var(--col-teal); padding:8px 16px; font-size:12.5px;">
          선택 ${checkedCnt}건 지출 일괄 추가 (-${fmtNum(checkedSum)}원)
        </button>
      </div>
    `;
  } else if (subModalActiveTab === 'candidates') {
    const candsHtml = candidates.length
      ? candidates.map((c, idx) => {
          const trailHtml = c.trail.map(t => `<span class="sub-trail-chip">${t.date.slice(5).replace('-', '/')} ${t.isOverseas && t.foreignAmt > 0 ? `${subEsc(c.fxCurrency)} ${t.foreignAmt}` : `${fmtNum(t.amount)}원`}</span>`).join('');
          return `
            <div class="sub-cand-card">
              <div style="min-width:0; flex:1 1 280px;">
                <div class="sub-batch-title">
                  <span>${subEsc(c.name)}</span>
                  ${c.isOverseas ? `<span class="overseas-pill">해외</span>` : ''}
                  <span class="sub-status-pill ready">매월 약 ${c.dayOfMonth}일</span>
                  <span class="sub-status-pill added">3개월 연속</span>
                  ${c.inCashflowRules ? `<span class="sub-status-pill suspect">현금흐름 규칙 연동</span>` : ''}
                </div>
                <div class="sub-batch-meta">
                  ${subEsc([c.cat1, c.cat2, c.cat3].filter(Boolean).join(' › '))} · ${subEsc(c.payInst)} ${subEsc(c.payProd)} (${subEsc(c.user)}) · 기준액 <strong>${fmtNum(c.amount)}원</strong>
                </div>
                <div class="sub-cand-trail">${trailHtml}</div>
              </div>
              <div style="display:flex; gap:5px; align-items:center; flex-shrink:0;">
                <button type="button" class="btn-mini" data-sub-dismiss-cand="${subEsc(c.key)}">숨김</button>
                <button type="button" class="btn-mini accent" data-sub-add-cand="${idx}" style="background:var(--col-teal); border-color:var(--col-teal); color:#fff; padding:4px 10px;">+ 구독 추가</button>
              </div>
            </div>
          `;
        }).join('')
      : `<div style="padding:24px 12px; text-align:center; color:var(--text-muted); font-size:12.5px; background:var(--surface-2); border-radius:10px; border:1px dashed var(--border);">
           조건에 맞는 새 3개월 연속 정기결제 후보가 없습니다.
         </div>`;

    const dismissedHtml = (dismissed.length > 0)
      ? `<div style="margin-top:10px; text-align:right;">
           <button type="button" class="btn-mini" id="subToggleDismissedBtn">${subModalShowDismissed ? '숨긴 항목 접기' : `숨긴 후보 ${dismissed.length}건 보기 · 복원`}</button>
         </div>
         ${subModalShowDismissed ? `<div style="margin-top:7px; display:flex; flex-direction:column; gap:5px;">
           ${dismissed.map(d => `
             <div class="sub-manage-row is-paused">
               <span style="font-size:12px; font-weight:700;">${subEsc(d.name)} <span style="color:var(--text-muted); font-weight:600;">(매월 ${d.dayOfMonth}일 · ${fmtNum(d.amount)}원)</span></span>
               <button type="button" class="btn-mini" data-sub-restore-cand="${subEsc(d.key)}">복원</button>
             </div>
           `).join('')}
         </div>` : ''}`
      : '';

    tabBodyHtml = `
      <div class="sub-summary-strip">
        <span style="font-size:11.5px;">탐지 기준: <strong>3개월 연속</strong> · 결제일 <strong>±5일</strong> · 금액 <strong>원화 ±5%</strong> (해외 외화 ±1% / 원화 ±15%) · 할부·전액취소·충전 제외</span>
        <span style="color:var(--col-purple);">${candidates.length}건 감지</span>
      </div>
      <div class="sub-list-wrap">${candsHtml}</div>
      ${dismissedHtml}
    `;
  } else {
    // Manage & Manual Add/Edit tab
    const editSub = subModalEditingId ? (allSubs.find(s => s.id === subModalEditingId) || null) : null;
    const { c1List, getC2, getC3 } = getCatTreeHelpers();
    const defC1 = (editSub && c1List.includes(editSub.cat1)) ? editSub.cat1 : c1List[0];
    const c2List = getC2(defC1);
    const defC2 = (editSub && c2List.includes(editSub.cat2)) ? editSub.cat2 : c2List[0];
    const c3List = getC3(defC1, defC2);
    const defC3 = (editSub && c3List.includes(editSub.cat3)) ? editSub.cat3 : c3List[0];

    const ptList = typeof getPayMethodTypes === 'function' ? getPayMethodTypes() : ['신용카드', '체크카드', '계좌이체', '현금'];
    const defPT = (editSub && ptList.includes(editSub.payType)) ? editSub.payType : ptList[0];
    const instList = typeof getPayInstsByType === 'function' ? getPayInstsByType(defPT) : [];
    const defInst = (editSub && instList.includes(editSub.payInst)) ? editSub.payInst : (instList[0] || '');
    const prodList = typeof getPayProdsByTypeAndInst === 'function' ? getPayProdsByTypeAndInst(defPT, defInst).map(p => p.name) : [];
    const defProd = (editSub && prodList.includes(editSub.payProd)) ? editSub.payProd : (prodList[0] || '');

    const userNames = (state.users && state.users.length) ? state.users.map(u => u.name) : ['본인'];
    const defUser = (editSub && userNames.includes(editSub.user)) ? editSub.user : userNames[0];

    const manageRowsHtml = allSubs.length
      ? allSubs.map(sub => `
          <div class="sub-manage-row ${sub.active === false ? 'is-paused' : ''}">
            <div style="min-width:0; flex:1 1 240px;">
              <div class="sub-batch-title">
                <span>${subEsc(sub.name)}</span>
                ${sub.isOverseas ? `<span class="overseas-pill">해외</span>` : ''}
                ${sub.active === false ? `<span class="sub-status-pill paused">일시정지</span>` : `<span class="sub-status-pill ready">매월 ${sub.dayOfMonth}일</span>`}
              </div>
              <div class="sub-batch-meta">
                키워드: '${subEsc(sub.memoKeyword || sub.name)}' · ${subEsc([sub.cat1, sub.cat2, sub.cat3].filter(Boolean).join(' › '))} · ${subEsc(sub.payInst)} ${subEsc(sub.payProd)} (${subEsc(sub.user || '본인')})
              </div>
            </div>
            <div style="display:flex; align-items:center; gap:5px; flex-wrap:wrap;">
              <strong style="color:var(--col-expense); margin-right:4px;">${fmtNum(sub.amount)}원</strong>
              <button type="button" class="btn-mini" data-sub-toggle-active="${subEsc(sub.id)}">${sub.active === false ? '켜기' : '일시정지'}</button>
              <button type="button" class="btn-copy" data-sub-edit="${subEsc(sub.id)}">수정</button>
              <button type="button" class="btn-danger" data-sub-del="${subEsc(sub.id)}">삭제</button>
            </div>
          </div>
        `).join('')
      : `<div style="padding:18px; text-align:center; color:var(--text-muted); font-size:12px;">아직 등록된 월 구독이 없습니다.</div>`;

    const cfRulesLeft = getDedupedActiveCashflowRules();
    const cfImportHtml = cfRulesLeft.length ? `
      <div style="margin-top:11px; padding:9px 11px; background:var(--surface-2); border:1px dashed var(--border-strong); border-radius:9px;">
        <div style="font-size:11px; font-weight:800; color:var(--text-sub); margin-bottom:5px;">현금흐름 › 키워드 반복 규칙에서 가져오기 (${cfRulesLeft.length}건)</div>
        <div style="display:flex; flex-wrap:wrap; gap:5px;">
          ${cfRulesLeft.map(r => `<button type="button" class="btn-mini" data-sub-import-cf="${subEsc(r.id)}">+ ${subEsc(r.label || r.keyword)} (매월 ${r.dayOfMonth}일 · ${fmtCompact(r.amount)})</button>`).join('')}
        </div>
      </div>
    ` : '';

    tabBodyHtml = `
      <div class="sub-form-card">
        <div style="font-size:12px; font-weight:800; color:var(--text); display:flex; justify-content:space-between; align-items:center;">
          <span>${editSub ? `${typeof UI_ICON_EDIT_SVG !== 'undefined' ? UI_ICON_EDIT_SVG : ''} '${subEsc(editSub.name)}' 구독 수정` : '+ 새 월 구독 직접 등록'}</span>
          ${editSub ? `<button type="button" class="btn-mini" id="subCancelEditBtn">수정 취소</button>` : ''}
        </div>
        <div class="sub-form-grid">
          <div class="sub-span-2">
            <label for="subFormName">구독명</label>
            <input type="text" id="subFormName" value="${subEsc(editSub ? editSub.name : '')}" placeholder="예: 넷플릭스, 유튜브 프리미엄" />
          </div>
          <div>
            <label for="subFormKw">메모 키워드</label>
            <input type="text" id="subFormKw" value="${subEsc(editSub ? (editSub.memoKeyword || '') : '')}" placeholder="예: 넷플릭스" />
          </div>
          <div>
            <label for="subFormDay">매월 결제일</label>
            <input type="number" id="subFormDay" min="1" max="31" value="${editSub ? editSub.dayOfMonth : 1}" />
          </div>
          <div>
            <label for="subFormAmt">기본 금액 (원)</label>
            <input type="text" inputmode="numeric" id="subFormAmt" value="${editSub ? fmtNum(editSub.amount) : ''}" placeholder="17,000" style="text-align:right;" />
          </div>
          <div>
            <label for="subFormUser">사용자</label>
            <select id="subFormUser">${userNames.map(u => `<option value="${subEsc(u)}" ${u === defUser ? 'selected' : ''}>${subEsc(u)}</option>`).join('')}</select>
          </div>
          <div>
            <label for="subFormCat1">대분류</label>
            <select id="subFormCat1">${c1List.map(c => `<option value="${subEsc(c)}" ${c === defC1 ? 'selected' : ''}>${subEsc(c)}</option>`).join('')}</select>
          </div>
          <div>
            <label for="subFormCat2">중분류</label>
            <select id="subFormCat2">${c2List.map(c => `<option value="${subEsc(c)}" ${c === defC2 ? 'selected' : ''}>${subEsc(c)}</option>`).join('')}</select>
          </div>
          <div>
            <label for="subFormCat3">소분류</label>
            <select id="subFormCat3">${c3List.map(c => `<option value="${subEsc(c)}" ${c === defC3 ? 'selected' : ''}>${subEsc(c)}</option>`).join('')}</select>
          </div>
          <div>
            <label for="subFormPayType">결제수단</label>
            <select id="subFormPayType">${ptList.map(p => `<option value="${subEsc(p)}" ${p === defPT ? 'selected' : ''}>${subEsc(p)}</option>`).join('')}</select>
          </div>
          <div>
            <label for="subFormPayInst">금융사</label>
            <select id="subFormPayInst">${instList.map(i => `<option value="${subEsc(i)}" ${i === defInst ? 'selected' : ''}>${subEsc(i)}</option>`).join('')}</select>
          </div>
          <div>
            <label for="subFormPayProd">카드·계좌</label>
            <select id="subFormPayProd">${prodList.map(p => `<option value="${subEsc(p)}" ${p === defProd ? 'selected' : ''}>${subEsc(p)}</option>`).join('')}</select>
          </div>
          <div class="sub-span-4" style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:8px; padding-top:4px;">
            <div style="display:flex; align-items:center; gap:10px; flex-wrap:wrap; font-size:11.5px; font-weight:700;">
              <label style="display:inline-flex; align-items:center; gap:4px; margin:0; cursor:pointer;"><input type="checkbox" id="subFormPerf" style="width:auto;" ${(!editSub || editSub.includePerf !== false) ? 'checked' : ''} /> 실적포함</label>
              <label style="display:inline-flex; align-items:center; gap:4px; margin:0; cursor:pointer;"><input type="checkbox" id="subFormTax" style="width:auto;" ${(!editSub || editSub.includeTax !== false) ? 'checked' : ''} /> 연말정산</label>
              <label style="display:inline-flex; align-items:center; gap:4px; margin:0; cursor:pointer;"><input type="checkbox" id="subFormBal" style="width:auto;" ${(!editSub || editSub.syncAccountBalance !== false) ? 'checked' : ''} /> 잔고차감(비카드)</label>
              <label style="display:inline-flex; align-items:center; gap:4px; margin:0; cursor:pointer;"><input type="checkbox" id="subFormFx" style="width:auto;" ${(editSub && editSub.isOverseas) ? 'checked' : ''} /> 해외결제</label>
              <input type="number" step="0.01" min="0" id="subFormFxAmt" value="${editSub && editSub.foreignAmt > 0 ? editSub.foreignAmt : ''}" placeholder="외화금액" style="width:76px; padding:3px 5px; display:${editSub && editSub.isOverseas ? '' : 'none'};" />
            </div>
            <button type="button" class="btn-primary" id="subSaveFormBtn" style="padding:6px 14px; font-size:12px; background:var(--col-teal); border-color:var(--col-teal);">${editSub ? '수정 저장' : '구독 등록'}</button>
          </div>
        </div>
      </div>
      <div style="font-size:11.5px; font-weight:800; color:var(--text-sub); margin-bottom:6px;">■ 등록된 월 구독 목록 (${allSubs.length}건 · 활성 월 ${fmtNum(activeMonthTotal)}원)</div>
      <div class="sub-list-wrap" style="max-height:30vh;">${manageRowsHtml}</div>
      ${cfImportHtml}
    `;
  }

  body.innerHTML = `
    <div class="sub-top-bar">
      <div class="sub-tab-bar">
        <button type="button" class="sub-tab-btn ${subModalActiveTab === 'batch' ? 'active' : ''}" data-sub-tab="batch">이번 달 일괄추가 (${activeSubs.length})</button>
        <button type="button" class="sub-tab-btn ${subModalActiveTab === 'candidates' ? 'active' : ''}" data-sub-tab="candidates">3개월 자동감지 (${candidates.length})</button>
        <button type="button" class="sub-tab-btn ${subModalActiveTab === 'manage' ? 'active' : ''}" data-sub-tab="manage">등록 관리 · 직접추가</button>
      </div>
      <div class="sub-ym-nav">
        <button type="button" class="btn-mini" id="subPrevYmBtn" title="이전 달">◀</button>
        <span class="sub-ym-label">${ty}년 ${pad2(tm)}월</span>
        <button type="button" class="btn-mini" id="subNextYmBtn" title="다음 달">▶</button>
      </div>
    </div>
    ${tabBodyHtml}
  `;

  // Bind common header nav & tabs
  body.querySelectorAll('[data-sub-tab]').forEach(btn => {
    btn.addEventListener('click', () => {
      subModalActiveTab = btn.dataset.subTab;
      renderSubscriptionModal();
    });
  });
  body.querySelectorAll('[data-sub-goto-tab]').forEach(btn => {
    btn.addEventListener('click', () => {
      subModalActiveTab = btn.dataset.subGotoTab;
      renderSubscriptionModal();
    });
  });
  const prevYmBtn = body.querySelector('#subPrevYmBtn');
  if (prevYmBtn) prevYmBtn.addEventListener('click', () => {
    subModalTargetYM = shiftYMString(subModalTargetYM, -1);
    renderSubscriptionModal();
  });
  const nextYmBtn = body.querySelector('#subNextYmBtn');
  if (nextYmBtn) nextYmBtn.addEventListener('click', () => {
    subModalTargetYM = shiftYMString(subModalTargetYM, 1);
    renderSubscriptionModal();
  });

  // Bind Batch Checklist events
  if (subModalActiveTab === 'batch') {
    body.querySelectorAll('[data-sub-bchk]').forEach(chk => {
      chk.addEventListener('change', () => {
        const subId = chk.dataset.subBchk;
        const sub = activeSubs.find(s => s.id === subId);
        if (!sub) return;
        const draft = ensureSubBatchDraft(sub, targetYM, getSubStatusForMonth(sub, targetYM));
        draft.checked = chk.checked;
        renderSubscriptionModal();
      });
    });
    const syncSubBatchTotalsInPlace = () => {
      let cCnt = 0, cSum = 0, cBen = 0;
      const pSim = [];
      activeSubs.forEach(sub => {
        const dr = ensureSubBatchDraft(sub, targetYM, getSubStatusForMonth(sub, targetYM));
        if (!dr.checked || !(Number(dr.amount) > 0)) return;
        const aVal = Math.round(Number(dr.amount) || 0);
        let bVal = 0;
        if (typeof computeExpenseBenefitForTx === 'function') {
          const bRes = computeExpenseBenefitForTx({
            date: dr.date,
            cat1: sub.cat1, cat2: sub.cat2, cat3: sub.cat3,
            payType: sub.payType, payInst: sub.payInst, payProd: sub.payProd,
            netAmount: aVal,
            isOverseas: !!sub.isOverseas,
            includePerf: sub.includePerf !== false
          }, pSim);
          bVal = bRes.benefit || 0;
        }
        pSim.push({
          date: dr.date,
          cat1: sub.cat1, cat2: sub.cat2, cat3: sub.cat3,
          payType: sub.payType, payInst: sub.payInst, payProd: sub.payProd,
          netAmount: aVal,
          benefit: bVal,
          isOverseas: !!sub.isOverseas
        });
        cCnt++;
        cSum += aVal;
        cBen += bVal;
      });
      const cntEl = body.querySelector('#subCheckedCountTxt');
      if (cntEl) cntEl.textContent = `${cCnt}건`;
      const sumEl = body.querySelector('#subCheckedSumTxt');
      if (sumEl) sumEl.textContent = `-${fmtNum(cSum)}원`;
      const benEl = body.querySelector('#subCheckedBenTxt');
      if (benEl) {
        benEl.textContent = cBen > 0 ? `혜택 +${fmtNum(cBen)}원` : '';
      }
      const subBtn = body.querySelector('#subApplyBatchBtn');
      if (subBtn) {
        subBtn.disabled = cCnt === 0;
        subBtn.textContent = `선택 ${cCnt}건 지출 일괄 추가 (-${fmtNum(cSum)}원)`;
      }
    };
    body.querySelectorAll('[data-sub-bdate]').forEach(inp => {
      inp.addEventListener('input', () => {
        const subId = inp.dataset.subBdate;
        const sub = activeSubs.find(s => s.id === subId);
        if (!sub) return;
        const draft = ensureSubBatchDraft(sub, targetYM, getSubStatusForMonth(sub, targetYM));
        draft.date = inp.value;
        syncSubBatchTotalsInPlace();
      });
    });
    body.querySelectorAll('[data-sub-bamt]').forEach(inp => {
      inp.addEventListener('input', () => {
        const fmt = formatCommaInputStr(inp.value, false);
        if (inp.value !== fmt) inp.value = fmt;
        const subId = inp.dataset.subBamt;
        const sub = activeSubs.find(s => s.id === subId);
        if (!sub) return;
        const draft = ensureSubBatchDraft(sub, targetYM, getSubStatusForMonth(sub, targetYM));
        draft.amount = parseNum(fmt) || 0;
        syncSubBatchTotalsInPlace();
      });
    });
    body.querySelectorAll('[data-sub-bfxamt]').forEach(inp => {
      inp.addEventListener('input', () => {
        const subId = inp.dataset.subBfxamt;
        const sub = activeSubs.find(s => s.id === subId);
        if (!sub) return;
        const draft = ensureSubBatchDraft(sub, targetYM, getSubStatusForMonth(sub, targetYM));
        draft.foreignAmt = Number(inp.value) || 0;
        if (draft.foreignAmt > 0 && draft.fxRate > 0) {
          draft.amount = Math.round(draft.foreignAmt * draft.fxRate);
          const amtEl = body.querySelector(`[data-sub-bamt="${subId}"]`);
          if (amtEl) amtEl.value = fmtNum(draft.amount);
        }
        syncSubBatchTotalsInPlace();
      });
    });
    body.querySelectorAll('[data-sub-bfxrate]').forEach(inp => {
      inp.addEventListener('input', () => {
        const subId = inp.dataset.subBfxrate;
        const sub = activeSubs.find(s => s.id === subId);
        if (!sub) return;
        const draft = ensureSubBatchDraft(sub, targetYM, getSubStatusForMonth(sub, targetYM));
        draft.fxRate = Number(inp.value) || 0;
        if (draft.foreignAmt > 0 && draft.fxRate > 0) {
          draft.amount = Math.round(draft.foreignAmt * draft.fxRate);
          const amtEl = body.querySelector(`[data-sub-bamt="${subId}"]`);
          if (amtEl) amtEl.value = fmtNum(draft.amount);
        }
        syncSubBatchTotalsInPlace();
      });
    });
    const selReadyBtn = body.querySelector('#subSelectReadyBtn');
    if (selReadyBtn) selReadyBtn.addEventListener('click', () => {
      activeSubs.forEach(sub => {
        const stObj = getSubStatusForMonth(sub, targetYM);
        const draft = ensureSubBatchDraft(sub, targetYM, stObj);
        draft.checked = stObj.status === 'ready';
      });
      renderSubscriptionModal();
    });
    const selNoneBtn = body.querySelector('#subSelectNoneBtn');
    if (selNoneBtn) selNoneBtn.addEventListener('click', () => {
      activeSubs.forEach(sub => {
        const draft = ensureSubBatchDraft(sub, targetYM, getSubStatusForMonth(sub, targetYM));
        draft.checked = false;
      });
      renderSubscriptionModal();
    });
    const applyBatchBtn = body.querySelector('#subApplyBatchBtn');
    if (applyBatchBtn) applyBatchBtn.addEventListener('click', () => applySubscriptionBatchToLedger(targetYM));

    const undoBatchBtn = body.querySelector('#subUndoBatchBtn');
    if (undoBatchBtn && latestBatch) {
      undoBatchBtn.addEventListener('click', () => {
        if (!confirm(`직전 일괄 추가(${latestBatch.ym.replace('-', '.')} · ${latestBatch.count}건)를 모두 삭제할까요?`)) return;
        const touched = new Set();
        latestBatch.txs.forEach(t => touched.add(`${t.payType}|${t.payInst}|${t.payProd}|${(t.date || '').slice(0, 7)}`));
        state.expenseTransactions = (state.expenseTransactions || []).filter(t => t.subBatchId !== latestBatch.id);
        if (typeof recomputeCurBillCardBenefits === 'function') {
          touched.forEach(k => {
            const [pt, pi, pp, ym] = k.split('|');
            recomputeCurBillCardBenefits(pt, pi, pp, ym);
          });
        }
        if (typeof recomputeAllDerivedLedgers === 'function') recomputeAllDerivedLedgers();
        if (typeof saveState === 'function') saveState();
        subModalBatchDrafts = {};
        if (typeof renderAll === 'function') renderAll();
        renderSubscriptionModal();
        showToast(`직전 일괄 추가 ${latestBatch.count}건을 취소했습니다.`);
      });
    }
  }

  // Bind Candidate events
  if (subModalActiveTab === 'candidates') {
    body.querySelectorAll('[data-sub-add-cand]').forEach(btn => {
      btn.addEventListener('click', () => {
        const c = candidates[Number(btn.dataset.subAddCand)];
        if (!c) return;
        state.subscriptions.push({
          id: `sub_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          name: c.name,
          memoKeyword: c.memoKeyword || c.name,
          dayOfMonth: c.dayOfMonth,
          amount: c.amount,
          isOverseas: !!c.isOverseas,
          foreignAmt: c.foreignAmt || 0,
          fxCurrency: c.fxCurrency || 'USD',
          fxRate: c.fxRate || 0,
          cat1: c.cat1,
          cat2: c.cat2,
          cat3: c.cat3,
          payType: c.payType,
          payInst: c.payInst,
          payProd: c.payProd,
          user: c.user,
          includePerf: c.includePerf !== false,
          includeTax: c.includeTax !== false,
          syncAccountBalance: c.syncAccountBalance !== false,
          active: true,
          createdAt: Date.now()
        });
        saveState();
        renderDashboardInsights();
        renderSubscriptionModal();
        showToast(`'${c.name}' 구독이 등록되었습니다.`);
      });
    });
    body.querySelectorAll('[data-sub-dismiss-cand]').forEach(btn => {
      btn.addEventListener('click', () => {
        const k = btn.dataset.subDismissCand;
        if (k && !state.subscriptionDismissed.includes(k)) {
          state.subscriptionDismissed.push(k);
          saveState();
          renderDashboardInsights();
          renderSubscriptionModal();
        }
      });
    });
    const togDisBtn = body.querySelector('#subToggleDismissedBtn');
    if (togDisBtn) togDisBtn.addEventListener('click', () => {
      subModalShowDismissed = !subModalShowDismissed;
      renderSubscriptionModal();
    });
    body.querySelectorAll('[data-sub-restore-cand]').forEach(btn => {
      btn.addEventListener('click', () => {
        const k = btn.dataset.subRestoreCand;
        state.subscriptionDismissed = (state.subscriptionDismissed || []).filter(x => x !== k);
        saveState();
        renderDashboardInsights();
        renderSubscriptionModal();
      });
    });
  }

  // Bind Manage / Manual Form events
  if (subModalActiveTab === 'manage') {
    const { getC2, getC3 } = getCatTreeHelpers();
    const c1Sel = body.querySelector('#subFormCat1');
    const c2Sel = body.querySelector('#subFormCat2');
    const c3Sel = body.querySelector('#subFormCat3');
    const ptSel = body.querySelector('#subFormPayType');
    const piSel = body.querySelector('#subFormPayInst');
    const ppSel = body.querySelector('#subFormPayProd');
    const amtInp = body.querySelector('#subFormAmt');
    const fxChk = body.querySelector('#subFormFx');
    const fxAmtInp = body.querySelector('#subFormFxAmt');

    if (amtInp) amtInp.addEventListener('input', () => {
      const f = formatCommaInputStr(amtInp.value, false);
      if (amtInp.value !== f) amtInp.value = f;
    });
    if (fxChk && fxAmtInp) fxChk.addEventListener('change', () => {
      fxAmtInp.style.display = fxChk.checked ? '' : 'none';
    });
    if (c1Sel && c2Sel && c3Sel) {
      c1Sel.addEventListener('change', () => {
        const l2 = getC2(c1Sel.value);
        c2Sel.innerHTML = l2.map(n => `<option value="${subEsc(n)}">${subEsc(n)}</option>`).join('');
        const l3 = getC3(c1Sel.value, l2[0]);
        c3Sel.innerHTML = l3.map(n => `<option value="${subEsc(n)}">${subEsc(n)}</option>`).join('');
      });
      c2Sel.addEventListener('change', () => {
        const l3 = getC3(c1Sel.value, c2Sel.value);
        c3Sel.innerHTML = l3.map(n => `<option value="${subEsc(n)}">${subEsc(n)}</option>`).join('');
      });
    }
    if (ptSel && piSel && ppSel) {
      ptSel.addEventListener('change', () => {
        const insts = typeof getPayInstsByType === 'function' ? getPayInstsByType(ptSel.value) : [];
        piSel.innerHTML = insts.map(n => `<option value="${subEsc(n)}">${subEsc(n)}</option>`).join('');
        const prods = typeof getPayProdsByTypeAndInst === 'function' ? getPayProdsByTypeAndInst(ptSel.value, insts[0] || '').map(p => p.name) : [];
        ppSel.innerHTML = prods.map(n => `<option value="${subEsc(n)}">${subEsc(n)}</option>`).join('');
      });
      piSel.addEventListener('change', () => {
        const prods = typeof getPayProdsByTypeAndInst === 'function' ? getPayProdsByTypeAndInst(ptSel.value, piSel.value).map(p => p.name) : [];
        ppSel.innerHTML = prods.map(n => `<option value="${subEsc(n)}">${subEsc(n)}</option>`).join('');
      });
    }
    const cancelEditBtn = body.querySelector('#subCancelEditBtn');
    if (cancelEditBtn) cancelEditBtn.addEventListener('click', () => {
      subModalEditingId = null;
      renderSubscriptionModal();
    });
    const saveFormBtn = body.querySelector('#subSaveFormBtn');
    if (saveFormBtn) saveFormBtn.addEventListener('click', () => {
      const name = (body.querySelector('#subFormName').value || '').trim();
      const kw = (body.querySelector('#subFormKw').value || '').trim() || name;
      const day = Math.max(1, Math.min(31, Math.round(Number(body.querySelector('#subFormDay').value) || 1)));
      const amt = Math.round(parseNum(body.querySelector('#subFormAmt').value) || 0);
      if (!name) { showToast('구독명을 입력하세요.'); return; }
      if (!(amt > 0)) { showToast('기본 금액을 입력하세요.'); return; }
      const obj = {
        id: subModalEditingId || `sub_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name,
        memoKeyword: kw,
        dayOfMonth: day,
        amount: amt,
        user: body.querySelector('#subFormUser').value || '본인',
        cat1: c1Sel.value || '',
        cat2: c2Sel.value || '',
        cat3: c3Sel.value || '',
        payType: ptSel.value || '신용카드',
        payInst: piSel.value || '',
        payProd: ppSel.value || '',
        includePerf: !!body.querySelector('#subFormPerf').checked,
        includeTax: !!body.querySelector('#subFormTax').checked,
        syncAccountBalance: !!body.querySelector('#subFormBal').checked,
        isOverseas: !!(fxChk && fxChk.checked),
        foreignAmt: (fxChk && fxChk.checked) ? (Number(fxAmtInp.value) || 0) : 0,
        fxCurrency: 'USD',
        fxRate: 0,
        active: true,
        createdAt: Date.now()
      };
      if (subModalEditingId) {
        const i = state.subscriptions.findIndex(s => s.id === subModalEditingId);
        if (i >= 0) {
          obj.active = state.subscriptions[i].active !== false;
          obj.createdAt = state.subscriptions[i].createdAt || Date.now();
          state.subscriptions[i] = obj;
        }
        subModalEditingId = null;
        showToast(`'${name}' 구독이 수정되었습니다.`);
      } else {
        state.subscriptions.push(obj);
        showToast(`'${name}' 구독이 등록되었습니다.`);
      }
      subModalBatchDrafts = {};
      saveState();
      renderDashboardInsights();
      renderSubscriptionModal();
    });
    body.querySelectorAll('[data-sub-toggle-active]').forEach(btn => {
      btn.addEventListener('click', () => {
        const s = state.subscriptions.find(x => x.id === btn.dataset.subToggleActive);
        if (!s) return;
        s.active = s.active === false;
        subModalBatchDrafts = {};
        saveState();
        renderDashboardInsights();
        renderSubscriptionModal();
      });
    });
    body.querySelectorAll('[data-sub-edit]').forEach(btn => {
      btn.addEventListener('click', () => {
        subModalEditingId = btn.dataset.subEdit;
        renderSubscriptionModal();
      });
    });
    body.querySelectorAll('[data-sub-del]').forEach(btn => {
      btn.addEventListener('click', () => {
        const s = state.subscriptions.find(x => x.id === btn.dataset.subDel);
        if (!s || !confirm(`'${s.name}' 구독을 삭제할까요? (이미 입력된 지출 내역은 유지됩니다)`)) return;
        state.subscriptions = state.subscriptions.filter(x => x.id !== s.id);
        if (subModalEditingId === s.id) subModalEditingId = null;
        subModalBatchDrafts = {};
        saveState();
        renderDashboardInsights();
        renderSubscriptionModal();
      });
    });
    body.querySelectorAll('[data-sub-import-cf]').forEach(btn => {
      btn.addEventListener('click', () => {
        const r = (state.cashflowRules || []).find(x => x.id === btn.dataset.subImportCf);
        if (!r) return;
        body.querySelector('#subFormName').value = r.label || r.keyword || '';
        body.querySelector('#subFormKw').value = r.keyword || r.label || '';
        body.querySelector('#subFormDay').value = r.dayOfMonth || 1;
        body.querySelector('#subFormAmt').value = fmtNum(r.amount || 0);
        // Try to match last transaction memo for category & payment auto-fill
        const kwLow = String(r.keyword || '').trim().toLowerCase();
        const hist = (state.expenseTransactions || []).slice().reverse().find(t => t && kwLow && String(t.memo || '').toLowerCase().includes(kwLow));
        if (hist) {
          if (hist.cat1 && [...c1Sel.options].some(o => o.value === hist.cat1)) {
            c1Sel.value = hist.cat1;
            const l2 = getC2(hist.cat1);
            c2Sel.innerHTML = l2.map(n => `<option value="${subEsc(n)}">${subEsc(n)}</option>`).join('');
            if (hist.cat2 && l2.includes(hist.cat2)) c2Sel.value = hist.cat2;
            const l3 = getC3(c1Sel.value, c2Sel.value);
            c3Sel.innerHTML = l3.map(n => `<option value="${subEsc(n)}">${subEsc(n)}</option>`).join('');
            if (hist.cat3 && l3.includes(hist.cat3)) c3Sel.value = hist.cat3;
          }
          if (hist.payType && [...ptSel.options].some(o => o.value === hist.payType)) {
            ptSel.value = hist.payType;
            const insts = typeof getPayInstsByType === 'function' ? getPayInstsByType(hist.payType) : [];
            piSel.innerHTML = insts.map(n => `<option value="${subEsc(n)}">${subEsc(n)}</option>`).join('');
            if (hist.payInst && insts.includes(hist.payInst)) piSel.value = hist.payInst;
            const prods = typeof getPayProdsByTypeAndInst === 'function' ? getPayProdsByTypeAndInst(ptSel.value, piSel.value).map(p => p.name) : [];
            ppSel.innerHTML = prods.map(n => `<option value="${subEsc(n)}">${subEsc(n)}</option>`).join('');
            if (hist.payProd && prods.includes(hist.payProd)) ppSel.value = hist.payProd;
          }
        }
        showToast(`'${r.label || r.keyword}' 정보를 채웠습니다. 분류·결제수단 확인 후 등록하세요.`);
        body.querySelector('#subFormName').focus();
      });
    });
  }
}

function renderDashboardInsights() {
  const slot = document.getElementById('dashboardInsightsSlot');
  if (!slot) return;
  ensureSubStore();

  const { currentYear: y, currentMonth: m } = state;
  const curYM = ymKey(y, m);
  const ufActive = typeof isUserFilterActive === 'function' && isUserFilterActive();
  const passUser = (u) => !ufActive || (typeof isUserSelected === 'function' ? isUserSelected(u) : true);

  const activeSubs = (state.subscriptions || []).filter(s => s && s.active !== false && passUser(s.user));
  const extraCfRules = getDedupedActiveCashflowRules().filter(r => passUser(r.user));

  const subSum = activeSubs.reduce((s, r) => s + (Number(r.amount) || 0), 0);
  const cfSum = extraCfRules.reduce((s, r) => s + (Number(r.amount) || 0), 0);
  const fixedSum = subSum + cfSum;
  const totalCount = activeSubs.length + extraCfRules.length;
  const unaddedCnt = activeSubs.filter(s => getSubStatusForMonth(s, curYM).status === 'ready').length;
  const { candidates } = detectSubscriptionCandidates(y, m);

  const combinedItems = [
    ...activeSubs.map(s => ({ label: s.name || s.memoKeyword, amount: Number(s.amount) || 0 })),
    ...extraCfRules.map(r => ({ label: r.label || r.keyword, amount: Number(r.amount) || 0 }))
  ].sort((a, b) => b.amount - a.amount);
  const topChips = combinedItems.slice(0, 4);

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

  const fixedChips = topChips.length
    ? topChips.map(r => `<span class="cat-mgr-count" style="font-size:11px;">${subEsc(r.label)} ${fmtCompact(r.amount)}</span>`).join(' ')
      + (combinedItems.length > 4 ? ` <span style="font-size:10.5px; color:var(--text-muted); font-weight:700;">+${combinedItems.length - 4}건</span>` : '')
    : '<span style="font-size:11.5px; color:var(--text-muted);">눌러서 3개월 연속 결제 후보를 확인하거나 직접 등록하세요</span>';

  const statusBadges = [];
  if (candidates.length > 0) statusBadges.push(`<span class="dash-sub-alert-pill">추천 +${candidates.length}건</span>`);
  if (unaddedCnt > 0) statusBadges.push(`<span class="dash-sub-open-pill">${m}월 미추가 ${unaddedCnt}건</span>`);
  statusBadges.push(`<span style="font-size:10.5px; color:var(--col-teal); font-weight:800;">관리·추가 ▸</span>`);

  const anomalyHtml = anomalies.length
    ? anomalies.slice(0, 3).map(a => `
        <div style="display:flex; justify-content:space-between; align-items:center; font-size:12px; padding:3px 0;">
          <span style="font-weight:800; color:var(--text);">${subEsc(a.name)}</span>
          <span style="color:var(--col-expense); font-weight:800; font-variant-numeric:tabular-nums;">+${a.pct.toFixed(0)}% <span style="font-size:11px; color:var(--text-muted); font-weight:600;">(평균 ${fmtCompact(a.avg3)} → ${fmtCompact(a.curVal)})</span></span>
        </div>
      `).join('')
    : `<div style="font-size:12px; color:var(--col-income); font-weight:700;">✓ 최근 3개월 평균 대비 30% 이상 급증한 이상지출이 없습니다.</div>`;

  slot.innerHTML = `
    <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(290px, 1fr)); gap:10px;">
      <div id="dashOpenSubCard" role="button" tabindex="0" class="dash-insight-card-clickable" style="background:var(--surface); border:1px solid var(--border); border-radius:12px; padding:11px 14px; border-left:3px solid var(--col-teal);" title="클릭하여 월 구독 상세 내역 · 3개월 자동감지 · 일괄 지출 추가 열기">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; margin-bottom:5px; flex-wrap:wrap;">
          <span style="font-size:12.5px; font-weight:800; color:var(--text);">📌 월 고정비 · 구독 요약 (${totalCount}건)</span>
          <span style="font-size:14px; font-weight:900; color:var(--col-teal); font-variant-numeric:tabular-nums;">${fmtNum(fixedSum)}원/월</span>
        </div>
        <div style="display:flex; flex-wrap:wrap; gap:5px; align-items:center; justify-content:space-between;">
          <div style="display:flex; flex-wrap:wrap; gap:5px; align-items:center;">${fixedChips}</div>
          <div style="display:inline-flex; flex-wrap:wrap; gap:4px; align-items:center; margin-left:auto;">${statusBadges.join('')}</div>
        </div>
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

  const subCard = document.getElementById('dashOpenSubCard');
  if (subCard) {
    subCard.addEventListener('click', () => openSubscriptionModal(null));
    subCard.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openSubscriptionModal(null);
      }
    });
  }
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
