/* js/17-ai-advisor.js — 지출 맞춤 카드 추천 Gemini AI 심층분석 모듈 (v37.72)
   독립 판단 엔진:
   1) 보유 전체 카드에서 최상위 혜택 후보군(동률·근접 포함)을 모두 추출
   2) 동일/유사 혜택 카드가 여러 장이면 최근 6개월 실적 달성률·예정 고정비·당월 진행률을 분석해
      '실적을 못 채울 확률(미달 위험도)'이 더 높은 카드를 1순위로 추천
   3) 월말(21일~말일)에 1단계 최소실적 방어나 큰 한도 상승이 걸린 경우에만 저혜택 카드 역전 비교
   4) 연말정산 공제율은 최하위(3순위 · 참고용)
*/

const _expCardAiState = {
  open: false,
  loading: false,
  statusText: '',
  extraNote: '',
  showPayload: false,
  showAudit: false,
  lastSig: '',
  lastResult: null,
  lastModel: '',
  lastPayload: null,
  lastError: '',
  cache: new Map(),
  reqSeq: 0
};

function isExpCardAiPanelOpen() {
  return !!_expCardAiState.open;
}

function getExpCardAiSignature(ctx, recRes, extraNote = '') {
  const instM = Number(document.getElementById('expInstVal')?.value) || 1;
  const isFree = typeof expInterestFree !== 'undefined' ? !!expInterestFree : false;
  const isTrad = typeof expTradMarket !== 'undefined' ? !!expTradMarket : false;
  return [
    recRes.dateIso || ctx.dateIso || '',
    ctx.cat1 || '',
    ctx.cat2 || '',
    ctx.cat3 || '',
    Math.round(Number(ctx.netAmt) || 0),
    ctx.isOverseas ? '1' : '0',
    isTrad ? '1' : '0',
    instM,
    isFree ? '1' : '0',
    String(extraNote || '').trim()
  ].join('|');
}

function getExpAiGeminiConfig() {
  if (typeof loadGeminiApiConfig === 'function') {
    const cfg = loadGeminiApiConfig();
    if (cfg) return cfg;
  }
  try {
    const key = typeof GEMINI_API_STORAGE_KEY !== 'undefined' ? GEMINI_API_STORAGE_KEY : 'smartview_gemini_api_cfg';
    const raw = localStorage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        apiKey: String(parsed.apiKey || '').trim(),
        model: String(parsed.model || 'auto').trim() || 'auto',
        resolvedModel: String(parsed.resolvedModel || '').trim()
      };
    }
  } catch (e) {}
  return { apiKey: '', model: 'auto', resolvedModel: '' };
}

function extractGeminiResponseInfo(res) {
  if (!res) return { text: '', finishReason: '' };
  if (typeof res === 'string') return { text: res, finishReason: '' };
  const body = res.data || res.json || res.body || res.response || res;
  const cands = (body && typeof body === 'object' && Array.isArray(body.candidates)) ? body.candidates : [];
  const finishReason = (cands.length && cands[0] && cands[0].finishReason) ? String(cands[0].finishReason) : '';
  if (cands.length) {
    const parts = (cands[0].content && Array.isArray(cands[0].content.parts)) ? cands[0].content.parts : [];
    const answerParts = parts.filter(p => p && !p.thought && typeof p.text === 'string' && p.text.trim());
    if (answerParts.length) {
      return { text: answerParts.map(p => p.text).join('\n').trim(), finishReason };
    }
    const fallbackParts = parts.filter(p => p && typeof p.text === 'string' && p.text.trim());
    if (fallbackParts.length) {
      return { text: fallbackParts.map(p => p.text).join('\n').trim(), finishReason };
    }
  }
  if (typeof res.text === 'string' && res.text.trim()) return { text: res.text.trim(), finishReason };
  if (typeof body === 'string' && body.trim()) return { text: body.trim(), finishReason };
  return { text: '', finishReason };
}

function extractGeminiResponseText(res) {
  return extractGeminiResponseInfo(res).text;
}

function computeCard6MonthPerfStats(targetY, targetM) {
  const prevMonths = [];
  for (let i = 1; i <= 6; i++) {
    const pm = getPrevYM(targetY, targetM, i);
    prevMonths.push(ymKey(pm.y, pm.m));
  }
  const prevSet = new Set(prevMonths);
  const perfByCard = new Map();
  const billPerfByCard = new Map();

  (state.expenseTransactions || []).forEach(tx => {
    if (!tx || !tx.date || tx.includePerf === false) return;
    if (tx.payType !== '신용카드' && tx.payType !== '체크카드') return;
    const eff = typeof getExpenseMonthlyEffects === 'function' ? getExpenseMonthlyEffects(tx) : null;
    if (!eff) return;
    const k = `${tx.payType}|${tx.payInst}|${tx.payProd}`;

    Object.entries(eff.perfByYM || {}).forEach(([mk, amt]) => {
      if (!prevSet.has(mk) || !amt) return;
      if (!perfByCard.has(k)) perfByCard.set(k, {});
      const m = perfByCard.get(k);
      m[mk] = (m[mk] || 0) + amt;
    });
    Object.entries(eff.billPerfByYM || {}).forEach(([mk, amt]) => {
      if (!prevSet.has(mk) || !amt) return;
      if (!billPerfByCard.has(k)) billPerfByCard.set(k, {});
      const m = billPerfByCard.get(k);
      m[mk] = (m[mk] || 0) + amt;
    });
  });

  // Also fallback to prod.perfHistory for months without itemized tx records
  (state.paymentHierarchy || []).forEach(inst => {
    (inst.methods || []).forEach(m => {
      if (m.name !== '신용카드' && m.name !== '체크카드') return;
      (m.products || []).forEach(prod => {
        if (!prod || !prod.perfHistory) return;
        const k = `${m.name}|${inst.name}|${prod.name}`;
        const isBill = typeof isPrevBillPerfBasis === 'function' && isPrevBillPerfBasis(prod);
        const mapRef = isBill ? billPerfByCard : perfByCard;
        prevMonths.forEach(mk => {
          const histVal = Number(prod.perfHistory[mk]) || 0;
          if (histVal > 0) {
            if (!mapRef.has(k)) mapRef.set(k, {});
            const cm = mapRef.get(k);
            if (!(Number(cm[mk]) > 0)) cm[mk] = histVal;
          }
        });
      });
    });
  });

  return { prevMonths, perfByCard, billPerfByCard };
}

function computeScheduledRemainingSubsByCard(targetY, targetM, dayOfMonth) {
  const targetYM = ymKey(targetY, targetM);
  const map = new Map();
  const subs = Array.isArray(state.subscriptions) ? state.subscriptions : [];
  if (!subs.length) return map;

  const curMonthTxs = (state.expenseTransactions || []).filter(tx => tx && (tx.date || '').startsWith(targetYM));

  subs.forEach(s => {
    if (!s || s.active === false || s.enabled === false) return;
    const pt = s.payType || '';
    const inst = s.payInst || s.cardInst || '';
    const prod = s.payProd || s.cardProd || '';
    if ((pt !== '신용카드' && pt !== '체크카드') || !inst || !prod) return;
    const amt = Math.round(Number(s.amount ?? s.netAmount) || 0);
    if (!(amt > 0)) return;
    if (s.cycle === 'yearly' && Number(s.billingMonth) > 0 && Number(s.billingMonth) !== targetM) return;
    const payDay = Math.round(Number(s.billingDay ?? s.day ?? s.payDay) || 0);
    if (payDay > 0 && payDay < dayOfMonth) return;

    const alreadyRecorded = curMonthTxs.some(tx =>
      (tx.subscriptionId && s.id && tx.subscriptionId === s.id) ||
      (tx.payInst === inst && tx.payProd === prod && Math.abs((Number(tx.netAmount) || 0) - amt) <= 10 &&
       s.name && String(tx.memo || '').includes(s.name))
    );
    if (alreadyRecorded) return;

    if (typeof findCardPerfExclusionMatch === 'function') {
      const excl = findCardPerfExclusionMatch(pt, inst, prod, s.cat1 || '', s.cat2 || '', s.cat3 || '', !!s.isOverseas);
      if (excl) return;
    }

    const k = `${pt}|${inst}|${prod}`;
    const prev = map.get(k) || { totalAmt: 0, count: 0 };
    prev.totalAmt += amt;
    prev.count += 1;
    map.set(k, prev);
  });

  return map;
}

function computeLowPriorityYearEndTaxContext(targetY, targetM) {
  const yearPrefix = `${targetY}-`;
  const curKey = ymKey(targetY, targetM);
  const primaryUser = (state.users && state.users[0] && state.users[0].name) || '본인';

  let refAnnualSalary = Number(state.annualSalaryOverride) > 0 ? Number(state.annualSalaryOverride) : 0;
  if (!(refAnnualSalary > 0)) {
    const yearPayrolls = (state.payrollRecords || []).filter(p =>
      p && (p.payYM || '').startsWith(yearPrefix) && (p.payYM || '') <= curKey &&
      (typeof isUserSelected !== 'function' || isUserSelected(p.user || primaryUser))
    );
    const monthsSet = new Set();
    let ytdTaxable = 0;
    let ytdNonTax = 0;
    yearPayrolls.forEach(p => {
      monthsSet.add(Number((p.payYM || '').slice(5, 7)));
      ytdTaxable += Number(p.taxablePay) || 0;
      ytdNonTax += Number(p.nonTaxablePay) || 0;
    });
    const mCnt = monthsSet.size;
    const salHist = (state.salaryHistory && typeof state.salaryHistory === 'object') ? state.salaryHistory[String(targetY)] : null;
    if (mCnt >= 12) {
      refAnnualSalary = Math.round(ytdTaxable);
    } else if (salHist && Number(salHist.contractSalary) > 0) {
      const estNonTax = mCnt > 0 ? Math.round((ytdNonTax / mCnt) * 12) : 0;
      refAnnualSalary = Math.max(Math.round(ytdTaxable), Math.max(0, Number(salHist.contractSalary) - estNonTax));
    } else if (mCnt > 0) {
      refAnnualSalary = Math.round((ytdTaxable / mCnt) * 12);
    } else {
      refAnnualSalary = 60000000;
    }
  }

  let creditSpend = 0, checkCashSpend = 0, addSpend = 0;
  (state.expenseTransactions || []).forEach(tx => {
    if (!tx || tx.isVoucherCharge) return;
    if (typeof isUserSelected === 'function' && !isUserSelected(tx.user || primaryUser)) return;
    const tYM = (tx.date || '').slice(0, 7);
    if (!tYM.startsWith(yearPrefix) || tYM > curKey) return;
    const amt = Math.max(0, Number(tx.netAmount) || 0);
    const cInfo = typeof getExpenseCancellationInfo === 'function' ? getExpenseCancellationInfo(tx) : { isCancelled: false, cancelAmount: 0 };
    const effAmt = cInfo.isCancelled && cInfo.cancelYM && cInfo.cancelYM <= curKey ? Math.max(0, amt - (Number(cInfo.cancelAmount) || 0)) : amt;
    if (!(effAmt > 0)) return;

    const cls = typeof classifyExpenseForYearEndTax === 'function'
      ? classifyExpenseForYearEndTax(tx, refAnnualSalary)
      : { cardBucket: tx.includeTax === false ? 'excluded' : (tx.payType === '신용카드' ? 'credit' : 'debit') };
    if (cls.cardBucket === 'credit') creditSpend += effAmt;
    else if (cls.cardBucket === 'debit' || cls.cardBucket === 'cash') checkCashSpend += effAmt;
    else if (cls.cardBucket === 'culture' || cls.cardBucket === 'transit' || cls.cardBucket === 'market') addSpend += effAmt;
  });

  const totalTaxSpend = creditSpend + checkCashSpend + addSpend;
  const threshold25 = Math.round(refAnnualSalary * 0.25);
  const thresholdPassed = totalTaxSpend >= threshold25;
  let remT = threshold25;
  const consume = v => { const u = Math.min(v, remT); remT = Math.max(0, remT - u); return Math.max(0, v - u); };
  const creditExcess = consume(creditSpend);
  const checkExcess = consume(checkCashSpend);
  const cardDedLimit = refAnnualSalary <= 70000000 ? 3000000 : 2500000;
  const estCardDed = Math.min(cardDedLimit, Math.round(creditExcess * 0.15 + checkExcess * 0.30));
  const cardDedFillPct = cardDedLimit > 0 ? Math.min(100, Math.round((estCardDed / cardDedLimit) * 100)) : 100;
  const cardDedFull = estCardDed >= cardDedLimit;
  const applicable = thresholdPassed && !cardDedFull;

  let note = '';
  if (cardDedFull) {
    note = '신용·체크카드 소득공제 기본한도 100% 이미 충족 → 연말정산 공제율 차이 없음 (언급 생략)';
  } else if (!thresholdPassed) {
    note = `총급여 25% 문턱 미달(${Math.round((totalTaxSpend / Math.max(1, threshold25)) * 100)}%) → 공제율 차이 없음 (언급 생략)`;
  } else {
    note = `문턱 통과 · 기본한도 ${cardDedFillPct}% 사용 중(잔여 ${fmtCompact(cardDedLimit - estCardDed)}) — 단, 최하위(3순위) 참고 요소로만 취급`;
  }

  return {
    priorityRank: 3,
    applicable,
    thresholdPassed,
    cardDedFull,
    cardDedFillPct,
    creditSpendYtd: Math.round(creditSpend),
    checkCashSpendYtd: Math.round(checkCashSpend),
    note
  };
}

function evaluateCardShortfallMetrics(c, hist6m, remSubsMap, recRes, calcAmt) {
  const byYM = (c.isBillBasis ? hist6m.billPerfByCard.get(c.key) : hist6m.perfByCard.get(c.key)) || {};
  const recentPerf6m = hist6m.prevMonths.map(ym => Math.round(byYM[ym] || 0));
  const activeVals = recentPerf6m.filter(v => v > 0);
  const activeMonths6m = activeVals.length;
  const avgMonthlyPerf6m = activeMonths6m > 0
    ? Math.round(activeVals.reduce((s, v) => s + v, 0) / activeMonths6m)
    : 0;
  const subInfo = remSubsMap.get(c.key) || { totalAmt: 0, count: 0 };

  const daysInM = Math.max(1, recRes.daysInMonth || 30);
  const dayOfM = Math.max(1, Math.min(daysInM, recRes.dayOfMonth || 1));
  const remDays = Math.max(0, recRes.remainingDays || 0);
  const remRatio = remDays / daysInM;

  // v37.72: 월초(1~7일) 1일차 결제/고정비 폭증 오류 방지 — 과거 6개월 평균과 예정 고정비 중심으로 합리적 월말 예측
  let estNaturalAdditional = subInfo.totalAmt;
  if (dayOfM <= 7) {
    const remFromAvg = Math.max(0, avgMonthlyPerf6m - c.curPerfAmt);
    const variableEst = Math.round(remFromAvg * 0.85 + (avgMonthlyPerf6m > 0 ? Math.min(avgMonthlyPerf6m * 0.15, 100000) * remRatio : 0));
    estNaturalAdditional = Math.max(subInfo.totalAmt, variableEst);
  } else {
    const histRem = avgMonthlyPerf6m > 0 ? Math.round(avgMonthlyPerf6m * remRatio) : 0;
    const paceRem = Math.round((c.curPerfAmt / dayOfM) * remDays * 0.75);
    const cappedPace = avgMonthlyPerf6m > 0 ? Math.min(paceRem, Math.round(avgMonthlyPerf6m * remRatio * 1.6)) : paceRem;
    const blended = histRem > 0 ? Math.round((histRem * 0.65) + (cappedPace * 0.35)) : cappedPace;
    estNaturalAdditional = Math.max(subInfo.totalAmt, blended);
  }
  const projectedMonthEndPerf = Math.round(c.curPerfAmt + estNaturalAdditional);

  const nextTarget = c.nextTier ? Math.round(Number(c.nextTier.amount) || 0) : 0;
  const minTarget = (c.posTiers && c.posTiers.length) ? Math.round(Number(c.posTiers[0].amount) || 0) : 0;
  const projectedMargin = nextTarget > 0 ? Math.round(projectedMonthEndPerf - nextTarget) : 0;

  const targetHitCnt = (nextTarget > 0 && activeMonths6m > 0)
    ? activeVals.filter(v => v >= nextTarget).length
    : 0;
  const targetTierHitRatePct = (nextTarget > 0 && activeMonths6m > 0)
    ? Math.round((targetHitCnt / activeMonths6m) * 100)
    : null;

  const minHitCnt = (minTarget > 0 && activeMonths6m > 0)
    ? activeVals.filter(v => v >= minTarget).length
    : 0;
  const minTierHitRatePct = (minTarget > 0 && activeMonths6m > 0)
    ? Math.round((minHitCnt / activeMonths6m) * 100)
    : null;

  let shortfallRiskLevel = 'none'; // 'high' | 'medium' | 'low' | 'already_met' | 'far' | 'excluded' | 'none'
  let shortfallRiskLabel = '무실적';
  let shortfallRiskScore = 0;

  if (!c.hasTiers) {
    shortfallRiskLevel = 'none';
    shortfallRiskLabel = '무실적';
  } else if (c.isAllTiersMet || !c.nextTier) {
    shortfallRiskLevel = 'already_met';
    shortfallRiskLabel = '실적충족';
  } else if (!c.countsForPerf) {
    shortfallRiskLevel = 'excluded';
    shortfallRiskLabel = `실적제외(${c.matchedPerfExcl})`;
  } else {
    const isStep1 = c.nextTierStep === 1;
    const unreachableLate = recRes.monthPhase === 'late' && c.tierGap > Math.max(400000, avgMonthlyPerf6m * 1.5, calcAmt * 5);
    const marginRatio = nextTarget > 0 ? (projectedMargin / nextTarget) : 0;

    if (unreachableLate) {
      shortfallRiskLevel = 'far';
      shortfallRiskLabel = '달성어려움';
      shortfallRiskScore = 15;
    } else if (projectedMargin < 0) {
      // 평소 패턴대로 쓰면 목표 구간을 못 채울 가능성이 높음 -> 실적 몰아주기 최우선 대상!
      shortfallRiskLevel = 'high';
      shortfallRiskLabel = isStep1 ? '1단계 미달위험 높음' : '구간 미달위험 높음';
      const deficitRatio = Math.min(1, Math.abs(projectedMargin) / Math.max(1, nextTarget));
      shortfallRiskScore = 72
        + (isStep1 ? 15 : 0)
        + (targetTierHitRatePct !== null && targetTierHitRatePct < 70 ? 8 : 0)
        + (c.willCrossTier ? 8 : 0)
        - Math.round(deficitRatio * 12); // 너무 멀어질수록 소폭 감점
      if (recRes.monthPhase === 'late') shortfallRiskScore += 6;
      shortfallRiskScore = Math.max(60, Math.min(100, shortfallRiskScore));
    } else if (marginRatio < 0.15 || (targetTierHitRatePct !== null && targetTierHitRatePct < 67)) {
      // 아슬아슬하게 턱걸이하거나 과거 1/3 이상 실패 경험 있음
      shortfallRiskLevel = 'medium';
      shortfallRiskLabel = isStep1 ? '1단계 턱걸이 주의' : '구간 턱걸이 주의';
      shortfallRiskScore = 48
        + (isStep1 ? 10 : 0)
        + (targetTierHitRatePct !== null ? Math.round((100 - targetTierHitRatePct) * 0.15) : 5)
        + (c.willCrossTier ? 6 : 0);
      shortfallRiskScore = Math.max(40, Math.min(72, shortfallRiskScore));
    } else {
      // 현재 실적·평균 소비상 여유 있게 자연 달성 가능
      shortfallRiskLevel = 'low';
      shortfallRiskLabel = '자연달성 유력';
      shortfallRiskScore = Math.max(10, Math.min(35, 30 - Math.round(marginRatio * 20)));
    }
  }

  return {
    recentPerf6m,
    activeMonths6m,
    avgMonthlyPerf6m,
    scheduledRemainingSubAmt: subInfo.totalAmt,
    projectedMonthEndPerf,
    projectedMargin,
    targetHitCnt,
    targetTierHitRatePct,
    minTierHitRatePct,
    shortfallRiskLevel,
    shortfallRiskLabel,
    shortfallRiskScore
  };
}

function buildExpenseCardAiPayload(ctx, recRes, extraNote = '') {
  const [targetY, targetM] = (recRes.targetYM || '').split('-').map(Number);
  const y = targetY || state.currentYear;
  const m = targetM || state.currentMonth;
  const calcAmt = ctx.netAmt > 0 ? Math.round(ctx.netAmt) : 30000;
  const isSimulatedAmt = !(ctx.netAmt > 0);
  const instMonths = Number(document.getElementById('expInstVal')?.value) || 1;
  const isFree = typeof expInterestFree !== 'undefined' ? !!expInterestFree : false;
  const isTrad = typeof expTradMarket !== 'undefined' ? !!expTradMarket : false;

  const hist6m = computeCard6MonthPerfStats(y, m);
  const remSubsMap = computeScheduledRemainingSubsByCard(y, m, recRes.dayOfMonth);
  const taxContext = computeLowPriorityYearEndTaxContext(y, m);

  const maxBen = (recRes.candidates || []).reduce((mx, c) => Math.max(mx, Number(c.rankBen) || 0), 0);

  const cards = (recRes.candidates || []).map(c => {
    const sf = evaluateCardShortfallMetrics(c, hist6m, remSubsMap, recRes, calcAmt);
    const benefitGapFromMax = Math.max(0, maxBen - (Number(c.rankBen) || 0));
    const isTopBenefitContender = maxBen > 0 && (Number(c.rankBen) || 0) >= Math.round(maxBen * 0.7);

    return {
      payType: c.payType,
      payInst: c.payInst,
      payProd: c.payProd,
      cardName: `${c.payInst} ${c.payProd}`,
      isCurrentlySelected: (c.payType === ctx.curPayType && c.payInst === ctx.curPayInst && c.payProd === ctx.curPayProd),
      isTopBenefitContender,
      benefit: {
        type: c.bTypeLabel,
        calcMode: c.isFixedMode ? '정액' : '비율',
        exemptFromCardTotalLimit: !!c.exemptCardTotalLimit,
        expectedAmount: c.rankBen,
        benefitGapFromMax,
        effectiveRatePct: Number(c.effRate.toFixed(2)),
        matchedService: c.matchedSvcName || '없음',
        statusNote: c.benStatusNote || '',
        prevMonthTierMissed: !!c.tierMissed,
        remainingServiceLimit: c.remSvcLimit,
        remainingCardTotalLimit: c.remCardLimit
      },
      performance: {
        countsForPerf: !!c.countsForPerf,
        excludedReason: c.matchedPerfExcl || '',
        perfBasis: c.isBillBasis ? '전월회수실적' : '전월실적',
        curMonthPerf: Math.round(c.curPerfAmt),
        nextTierTarget: c.nextTier ? Math.round(Number(c.nextTier.amount) || 0) : null,
        nextTierStep: c.nextTierStep || null,
        tierGap: Math.round(c.tierGap),
        progressPct: Math.round(c.progressPct),
        willCrossTierWithThisTx: !!c.willCrossTier,
        nextTierLimitGain: Math.round(c.nextTierLimitGain || 0),
        isAllTiersMet: !!c.isAllTiersMet,
        avgMonthlyPerf6m: sf.avgMonthlyPerf6m,
        activeMonths6m: sf.activeMonths6m,
        targetTierHitRatePct: sf.targetTierHitRatePct,
        minTierHitRatePct: sf.minTierHitRatePct,
        scheduledRemainingSubAmt: sf.scheduledRemainingSubAmt,
        projectedMonthEndPerf: sf.projectedMonthEndPerf,
        projectedMargin: sf.projectedMargin,
        shortfallRiskLevel: sf.shortfallRiskLevel,
        shortfallRiskLabel: sf.shortfallRiskLabel,
        shortfallRiskScore: sf.shortfallRiskScore
      }
    };
  });

  // Sort cards cleanly: top benefit contenders first (by benefit desc, then shortfallRiskScore desc!), then remaining by shortfallRiskScore desc
  cards.sort((a, b) =>
    (b.benefit.expectedAmount - a.benefit.expectedAmount) ||
    (b.performance.shortfallRiskScore - a.performance.shortfallRiskScore) ||
    (Number(b.performance.countsForPerf) - Number(a.performance.countsForPerf))
  );

  const topBenefitContenders = cards
    .filter(c => c.isTopBenefitContender)
    .map(c => ({
      cardName: c.cardName,
      expectedBenefit: c.benefit.expectedAmount,
      countsForPerf: c.performance.countsForPerf,
      curMonthPerf: c.performance.curMonthPerf,
      nextTierTarget: c.performance.nextTierTarget,
      tierGap: c.performance.tierGap,
      avgMonthlyPerf6m: c.performance.avgMonthlyPerf6m,
      projectedMonthEndPerf: c.performance.projectedMonthEndPerf,
      projectedMargin: c.performance.projectedMargin,
      targetTierHitRatePct: c.performance.targetTierHitRatePct,
      shortfallRiskLevel: c.performance.shortfallRiskLevel,
      shortfallRiskLabel: c.performance.shortfallRiskLabel,
      shortfallRiskScore: c.performance.shortfallRiskScore
    }));

  const perfAtRiskContenders = cards
    .filter(c => !c.isTopBenefitContender && c.performance.countsForPerf && (c.performance.shortfallRiskLevel === 'high' || c.performance.shortfallRiskLevel === 'medium') && (c.performance.nextTierTarget || 0) >= 100000)
    .sort((a, b) => b.performance.shortfallRiskScore - a.performance.shortfallRiskScore)
    .slice(0, 4)
    .map(c => ({
      cardName: c.cardName,
      expectedBenefit: c.benefit.expectedAmount,
      nextTierTarget: c.performance.nextTierTarget,
      nextTierStep: c.performance.nextTierStep,
      tierGap: c.performance.tierGap,
      nextTierLimitGain: c.performance.nextTierLimitGain,
      projectedMargin: c.performance.projectedMargin,
      shortfallRiskLabel: c.performance.shortfallRiskLabel,
      shortfallRiskScore: c.performance.shortfallRiskScore
    }));

  const phaseLabel = recRes.monthPhase === 'late'
    ? '월말 (21일~말일 · 실적 채우기 가중치 매우 높음)'
    : (recRes.monthPhase === 'mid' ? '월중 (11~20일 · 혜택 우선 + 실적 미달위험 반영)' : '월초 (1~10일 · 최고혜택 우선, 동률 시 실적 미달위험 높은 카드 우선)');

  return {
    transaction: {
      date: recRes.dateIso,
      dayOfMonth: recRes.dayOfMonth,
      daysInMonth: recRes.daysInMonth,
      remainingDays: recRes.remainingDays,
      monthPhase: recRes.monthPhase,
      monthPhaseLabel: phaseLabel,
      category: [ctx.cat1, ctx.cat2, ctx.cat3].filter(Boolean).join(' > '),
      amount: calcAmt,
      isSimulatedAmount: isSimulatedAmt,
      isOverseas: !!ctx.isOverseas,
      isTradMarket: isTrad,
      installmentMonths: instMonths,
      interestFree: isFree,
      userExtraNote: String(extraNote || '').trim()
    },
    maxExpectedBenefit: maxBen,
    topBenefitContenders,
    perfAtRiskContenders,
    yearEndTaxContext: taxContext,
    cards
  };
}

function buildExpenseCardAiPrompt(payload) {
  return [
    '당신은 한국 개인 신용·체크카드 포트폴리오 최적화 전문가입니다.',
    '주의: 상단 로컬 Top 2 UI에 얽매이지 말고, 아래 입력 JSON의 전체 보유 카드(`cards`), `topBenefitContenders`, `perfAtRiskContenders`를 독립적으로 분석해 최적의 1순위 카드와 차선 대안을 선정하세요.',
    '',
    '[핵심 추천 알고리즘 — 반드시 이 순서대로 판단]',
    '1단계 (최상위 혜택 후보군 비교 — 가장 중요):',
    '  - 먼저 `topBenefitContenders`(최대 혜택의 70% 이상인 카드들) 전체를 비교하세요.',
    '  - **최상위 혜택 카드가 2장 이상(동률 또는 근소 차이)이라면, 반드시 그 후보군끼리 최우선 비교해야 합니다!**',
    '  - 동률/근접 혜택 카드들 중 어떤 카드를 1순위로 뽑을지 기준:',
    '    (a) `countsForPerf === true`(실적 포함)인 카드가 실적 제외 카드보다 우선.',
    '    (b) 둘 다 실적 포함이면 **`shortfallRiskScore`가 더 높고, `projectedMargin < 0`(평소 패턴대로 쓰면 월말 목표 미달 예상)이거나 `targetTierHitRatePct`(최근 6개월 달성률)가 낮아 실적을 못 채울 확률이 높은 카드를 1순위로 추천**하세요! (이미 90% 가까이 찼거나 여유 있게 자연달성될 카드보다, 이번 결제로 실적을 채워줘야 하는 카드에 결제권을 몰아주는 것이 전체 포트폴리오 효율이 높습니다.)',
    '    (c) 동률/근접 혜택 후보가 2장 이상일 때는, **차선 대안(`runnerUp`)도 0원짜리 소액 실적 카드가 아니라 경쟁한 다른 최상위 혜택 카드**로 지정하고, 왜 1순위 카드가 2순위 혜택 카드보다 실적 방어 측면에서 더 급한지 숫자로 비교하세요.',
    '',
    '2단계 (저혜택/0원 실적 카드의 예외적 역전 조건):',
    '  - `perfAtRiskContenders`의 저혜택/0원 카드는 아래 조건을 모두 만족할 때만 최상위 혜택 카드를 제치고 역전 추천(또는 차선 대안)하세요:',
    '    - 월말(`monthPhase === "late"`, 21일~말일)이거나, 이번 결제로 **1단계 최소실적(다음달 혜택 전체 소멸 방어)** 또는 **익월 통합한도 증가분(`nextTierLimitGain`)이 이번 즉시 혜택 손실보다 명백히 큰 중요 구간(목표 10만원 이상)**을 돌파할 때.',
    '    - 월초·월중에 1만원짜리 소액 구간(한도 2천원 등) 때문에 10% 대형 혜택 후보군 비교를 놓치지 마세요!',
    '  - 만약 `topBenefitContenders`가 1장뿐이라면, 그 1장을 1순위로 두고 차선 대안은 (차순위 혜택 카드 vs 실질적으로 미달 위험이 큰 `perfAtRiskContenders` 카드) 중 더 실익이 큰 쪽을 고르세요.',
    '',
    '3단계 (최하위 3순위 — 연말정산 공제율):',
    '  - `yearEndTaxContext.applicable === false`이면 `taxNote`는 반드시 빈 문자열("")로 두고 본문에서도 연말정산 언급을 금지합니다.',
    '  - `applicable === true`여도 1·2단계 결과가 거의 동점일 때만 `taxNote`에 1줄 참고 표시하세요.',
    '',
    '[출력 형식 — 순수 JSON 객체만 출력, 마크다운 코드블록(```) 금지]',
    '{',
    '  "recommendedCard": { "payType": "신용카드", "payInst": "카드사명", "payProd": "상품명" },',
    '  "verdictBadge": "14자 이내 짧은 배지 (예: 동률혜택·실적위험 우선 / 즉시혜택 최우선 / 월말 실적방어 역전)",',
    '  "oneLineSummary": "구체적 혜택액과 실적 미달위험/부족액을 담은 1줄 결론 (60자 이내)",',
    '  "reasons": ["핵심 근거 1 (혜택액·잔여한도 숫자)", "핵심 근거 2 (6개월 평균·달성률·월말 예측 기반 실적 미달위험 비교)", "핵심 근거 3 (경쟁 카드 대비 우위 포인트)"],',
    '  "tradeoffCompare": "1순위 카드와 핵심 경쟁 카드(동률 혜택 카드 또는 월말 실적방어 카드) 간 정량 비교 1~2문장",',
    '  "runnerUp": { "payType": "신용카드", "payInst": "카드사명", "payProd": "상품명", "reason": "차선 대안 선택 기준 1문장" },',
    '  "taxNote": ""',
    '}',
    '',
    '주의: recommendedCard와 runnerUp의 payType, payInst, payProd는 반드시 입력 JSON의 cards 배열에 있는 값과 100% 동일하게 적으세요. (차선 대안이 없으면 runnerUp은 null)',
    '',
    '[분석 입력 데이터 JSON]',
    JSON.stringify(payload)
  ].join('\n');
}

function parseExpenseCardAiJson(rawText, candidates) {
  const txt = String(rawText || '').trim();
  if (!txt) return null;
  let cleaned = txt.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  let parsed = null;
  try {
    parsed = JSON.parse(cleaned);
  } catch (e) {
    const m = cleaned.match(/\{[\s\S]*\}/);
    if (m) {
      try { parsed = JSON.parse(m[0]); } catch (e2) {}
    }
  }

  const resolveCard = (obj) => {
    if (!obj || typeof obj !== 'object') return null;
    const list = Array.isArray(candidates) ? candidates : [];
    const exact = list.find(c =>
      c.payInst === obj.payInst && c.payProd === obj.payProd && (!obj.payType || c.payType === obj.payType)
    );
    if (exact) return { payType: exact.payType, payInst: exact.payInst, payProd: exact.payProd, cardName: `${exact.payInst} ${exact.payProd}` };
    const nameStr = String(obj.cardName || `${obj.payInst || ''} ${obj.payProd || ''}`).trim();
    if (nameStr) {
      const fuzzy = list.find(c => nameStr.includes(c.payProd) && (!obj.payInst || nameStr.includes(c.payInst)));
      if (fuzzy) return { payType: fuzzy.payType, payInst: fuzzy.payInst, payProd: fuzzy.payProd, cardName: `${fuzzy.payInst} ${fuzzy.payProd}` };
    }
    return null;
  };

  if (parsed && typeof parsed === 'object') {
    const rec = resolveCard(parsed.recommendedCard);
    const run = parsed.runnerUp ? resolveCard(parsed.runnerUp) : null;
    return {
      isStructured: true,
      recommendedCard: rec,
      verdictBadge: String(parsed.verdictBadge || 'AI 맞춤 추천').trim(),
      oneLineSummary: String(parsed.oneLineSummary || '').trim(),
      reasons: Array.isArray(parsed.reasons) ? parsed.reasons.map(r => String(r || '').trim()).filter(Boolean).slice(0, 4) : [],
      tradeoffCompare: String(parsed.tradeoffCompare || '').trim(),
      runnerUp: run ? Object.assign({}, run, { reason: String((parsed.runnerUp && parsed.runnerUp.reason) || '').trim() }) : null,
      taxNote: String(parsed.taxNote || '').trim(),
      rawText: txt
    };
  }

  return {
    isStructured: false,
    recommendedCard: null,
    verdictBadge: 'AI 분석 결과',
    oneLineSummary: '',
    reasons: [],
    tradeoffCompare: '',
    runnerUp: null,
    taxNote: '',
    rawText: txt
  };
}

function applyExpAiRecommendedCard(payType, payInst, payProd) {
  const ptSel = document.getElementById('expPayType');
  if (!ptSel || ![...ptSel.options].some(o => o.value === payType)) {
    showToast('해당 결제수단을 찾을 수 없습니다.');
    return;
  }
  ptSel.value = payType;
  if (typeof syncExpPayInst === 'function') syncExpPayInst(payInst, payProd);
  if (typeof syncExpPerfAutoFromCard === 'function') syncExpPerfAutoFromCard(true);
  showToast(`'${payInst} ${payProd}' 결제수단이 적용되었습니다.`);
}

async function runExpenseCardAiAnalysis(ctx, recRes, forceRefresh = false) {
  const noteInp = document.getElementById('expAiExtraNoteInp');
  if (noteInp) _expCardAiState.extraNote = noteInp.value || '';

  const cfg = getExpAiGeminiConfig();
  _expCardAiState.open = true;
  _expCardAiState.lastError = '';

  if (!cfg.apiKey) {
    _expCardAiState.loading = false;
    _expCardAiState.lastError = 'NO_API_KEY';
    const slot = document.getElementById('expRecAiPanelSlot');
    if (slot) renderExpCardAiPanelInto(slot, ctx, recRes);
    return;
  }

  if (!recRes || !Array.isArray(recRes.candidates) || !recRes.candidates.length) {
    _expCardAiState.loading = false;
    _expCardAiState.lastError = '분석할 추천 대상 카드가 없습니다. [추천카드 설정]에서 카드를 포함해 주세요.';
    const slot = document.getElementById('expRecAiPanelSlot');
    if (slot) renderExpCardAiPanelInto(slot, ctx, recRes);
    return;
  }

  const sig = getExpCardAiSignature(ctx, recRes, _expCardAiState.extraNote);
  if (!forceRefresh && _expCardAiState.cache.has(sig)) {
    const cached = _expCardAiState.cache.get(sig);
    _expCardAiState.loading = false;
    _expCardAiState.lastSig = sig;
    _expCardAiState.lastResult = cached.result;
    _expCardAiState.lastModel = cached.model;
    _expCardAiState.lastPayload = cached.payload;
    const slot = document.getElementById('expRecAiPanelSlot');
    if (slot) renderExpCardAiPanelInto(slot, ctx, recRes);
    return;
  }

  const payload = buildExpenseCardAiPayload(ctx, recRes, _expCardAiState.extraNote);
  const promptText = buildExpenseCardAiPrompt(payload);
  const mySeq = ++_expCardAiState.reqSeq;

  _expCardAiState.loading = true;
  _expCardAiState.lastPayload = payload;
  _expCardAiState.statusText = '보유 전체 카드 혜택 · 6개월 실적 미달위험을 분석 중...';
  const slot0 = document.getElementById('expRecAiPanelSlot');
  if (slot0) renderExpCardAiPanelInto(slot0, ctx, recRes);

  try {
    const buildReqBody = (useJsonMime) => {
      const genCfg = {
        temperature: 0.2,
        maxOutputTokens: 4096
      };
      if (useJsonMime) genCfg.responseMimeType = 'application/json';
      return {
        contents: [{ parts: [{ text: promptText }] }],
        generationConfig: genCfg
      };
    };

    const invokeGemini = async (bodyObj) => {
      if (typeof callGeminiGenerateWithFallback === 'function') {
        return await callGeminiGenerateWithFallback(
          cfg.apiKey,
          cfg.model || 'auto',
          bodyObj,
          tryingM => {
            if (mySeq !== _expCardAiState.reqSeq) return;
            _expCardAiState.statusText = `Gemini AI 심층분석 중... (${tryingM})`;
            const stEl = document.getElementById('expAiLoadingTxt');
            if (stEl) stEl.textContent = _expCardAiState.statusText;
          }
        );
      }
      const mName = (cfg.model && cfg.model !== 'auto') ? cfg.model : (cfg.resolvedModel || 'gemini-2.5-flash');
      const resp = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(mName)}:generateContent?key=${encodeURIComponent(cfg.apiKey)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(bodyObj)
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error((json && json.error && json.error.message) || `HTTP ${resp.status}`);
      return { data: json, model: mName };
    };

    let rawRes = null;
    try {
      rawRes = await invokeGemini(buildReqBody(true));
    } catch (jsonMimeErr) {
      const msg = String((jsonMimeErr && jsonMimeErr.message) || '');
      if (/responseMimeType|JSON mode|mime|INVALID_ARGUMENT/i.test(msg)) {
        rawRes = await invokeGemini(buildReqBody(false));
      } else {
        throw jsonMimeErr;
      }
    }

    let usedModel = (rawRes && rawRes.model) || cfg.resolvedModel || cfg.model || 'gemini-2.5-flash';
    if (mySeq !== _expCardAiState.reqSeq) return;

    const info = extractGeminiResponseInfo(rawRes);
    const text = info.text;
    if (!text) throw new Error('AI 응답이 비어 있습니다. 다시 시도해 주세요.');

    const parsed = parseExpenseCardAiJson(text, recRes.candidates);
    if (parsed && info.finishReason === 'MAX_TOKENS' && !parsed.isStructured) {
      parsed.truncatedWarning = true;
    }

    _expCardAiState.loading = false;
    _expCardAiState.lastSig = sig;
    _expCardAiState.lastResult = parsed;
    _expCardAiState.lastModel = usedModel;
    _expCardAiState.lastPayload = payload;
    _expCardAiState.lastError = '';
    _expCardAiState.cache.set(sig, { result: parsed, model: usedModel, payload });
    if (_expCardAiState.cache.size > 20) {
      const oldestKey = _expCardAiState.cache.keys().next().value;
      _expCardAiState.cache.delete(oldestKey);
    }
  } catch (err) {
    if (mySeq !== _expCardAiState.reqSeq) return;
    _expCardAiState.loading = false;
    _expCardAiState.lastError = (err && err.message) ? err.message : String(err);
  }

  const slot1 = document.getElementById('expRecAiPanelSlot');
  if (slot1) renderExpCardAiPanelInto(slot1, ctx, recRes);
}

function triggerExpCardAiAnalysis(ctx, recRes) {
  if (_expCardAiState.open && !_expCardAiState.loading) {
    const curSig = getExpCardAiSignature(ctx, recRes, _expCardAiState.extraNote);
    if (_expCardAiState.lastResult && _expCardAiState.lastSig === curSig) {
      _expCardAiState.open = false;
      const btn = document.getElementById('expRecAiAnalyzeBtn');
      if (btn) btn.classList.remove('is-open');
      const slot = document.getElementById('expRecAiPanelSlot');
      if (slot) slot.innerHTML = '';
      return;
    }
  }
  _expCardAiState.open = true;
  const btn = document.getElementById('expRecAiAnalyzeBtn');
  if (btn) btn.classList.add('is-open');
  runExpenseCardAiAnalysis(ctx, recRes, false);
}

function riskPillHtml(level, label) {
  const cls = level === 'high' ? 'high' : (level === 'medium' ? 'medium' : (level === 'low' ? 'low' : 'done'));
  return `<span class="exp-ai-risk-pill ${cls}">${label}</span>`;
}

function renderExpCardAiPanelInto(slot, ctx, recRes) {
  if (!slot) return;
  if (!_expCardAiState.open) {
    slot.innerHTML = '';
    return;
  }

  const esc = s => (typeof escapeHtml === 'function'
    ? escapeHtml(s)
    : String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'));

  const curSig = getExpCardAiSignature(ctx, recRes, _expCardAiState.extraNote);
  const isStale = !_expCardAiState.loading && _expCardAiState.lastResult && _expCardAiState.lastSig !== curSig;
  const isLate = recRes.monthPhase === 'late';
  const priorityDesc = isLate
    ? `① 최상위 혜택 후보군 비교 (동률 시 실적 미달위험↑ 우선) ↔ ② <strong>월말 실적방어 (D-${recRes.remainingDays})</strong>`
    : `① <strong>최상위 혜택 후보군</strong> 내 <strong>실적 미달위험↑ 카드 우선</strong> › ② 실적 배분 › ③ 연말정산(최저)`;
  const simAmtBadge = !(ctx.netAmt > 0)
    ? `<span style="font-size:10px; color:#d97706; font-weight:700;">(금액 미입력 · 3만원 기준)</span>`
    : `<span style="font-size:10px; color:var(--text-muted); font-weight:700;">(${fmtNum(ctx.netAmt)}원 · ${esc(ctx.cat3 || ctx.cat2 || ctx.cat1)})</span>`;

  // Show top-benefit contenders strip right away if payload exists
  let contendersStripHtml = '';
  const topCont = (_expCardAiState.lastPayload && Array.isArray(_expCardAiState.lastPayload.topBenefitContenders))
    ? _expCardAiState.lastPayload.topBenefitContenders
    : [];
  if (topCont.length >= 2) {
    contendersStripHtml = `
      <div class="exp-ai-contenders-bar">
        <span style="font-size:10.5px; font-weight:800; color:var(--text-muted); align-self:center;">최상위 혜택 경합(${topCont.length}장):</span>
        ${topCont.map(tc => `
          <span class="exp-ai-contender-chip">
            <span>${esc(tc.cardName)}</span>
            <strong style="color:var(--col-asset);">+${fmtNum(tc.expectedBenefit)}원</strong>
            ${riskPillHtml(tc.shortfallRiskLevel, esc(tc.shortfallRiskLabel))}
          </span>
        `).join('')}
      </div>
    `;
  }

  let bodyHtml = '';
  if (_expCardAiState.loading) {
    bodyHtml = `
      <div class="exp-ai-loading">
        <span class="exp-ai-spinner"></span>
        <span id="expAiLoadingTxt">${esc(_expCardAiState.statusText || 'Gemini AI 분석 중...')}</span>
      </div>
    `;
  } else if (_expCardAiState.lastError === 'NO_API_KEY') {
    bodyHtml = `
      <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap; padding:8px 9px; border-radius:9px; background:var(--surface-2); border:1px solid var(--border);">
        <span style="color:var(--text-sub); font-weight:700;">Gemini API 키가 설정되지 않았습니다. 급여 스캔과 동일한 API 키를 그대로 사용합니다.</span>
        <button type="button" class="btn-mini accent" id="expAiOpenApiCfgBtn">API 키 설정 열기</button>
      </div>
    `;
  } else if (_expCardAiState.lastError) {
    bodyHtml = `
      <div style="padding:8px 9px; border-radius:9px; background:rgba(240,68,82,0.08); border:1px solid rgba(240,68,82,0.3); color:var(--col-expense); font-weight:700;">
        AI 분석 실패: ${esc(_expCardAiState.lastError)}
      </div>
    `;
  } else if (_expCardAiState.lastResult) {
    const r = _expCardAiState.lastResult;
    if (r.isStructured) {
      const rec = r.recommendedCard;
      const isRecApplied = rec && rec.payType === ctx.curPayType && rec.payInst === ctx.curPayInst && rec.payProd === ctx.curPayProd;
      const recApplyBtn = rec
        ? `<button type="button" class="btn-mini ${isRecApplied ? '' : 'accent'}" data-ai-apply-pt="${esc(rec.payType)}" data-ai-apply-inst="${esc(rec.payInst)}" data-ai-apply-prod="${esc(rec.payProd)}" style="padding:3px 9px; font-size:11px;">${isRecApplied ? '✓ 적용됨' : '이 카드 적용'}</button>`
        : '';

      const reasonsHtml = r.reasons.length
        ? `<ul class="exp-ai-reasons">${r.reasons.map(item => `<li>${esc(item)}</li>`).join('')}</ul>`
        : '';

      const tradeoffHtml = r.tradeoffCompare
        ? `<div class="exp-ai-tradeoff">⚖️ ${esc(r.tradeoffCompare)}</div>`
        : '';

      let runnerHtml = '';
      if (r.runnerUp) {
        const ru = r.runnerUp;
        const isRuApplied = ru.payType === ctx.curPayType && ru.payInst === ctx.curPayInst && ru.payProd === ctx.curPayProd;
        runnerHtml = `
          <div class="exp-ai-runner-up">
            <span><strong>차선 대안:</strong> ${esc(ru.cardName)}${ru.reason ? ` — ${esc(ru.reason)}` : ''}</span>
            <button type="button" class="btn-mini" data-ai-apply-pt="${esc(ru.payType)}" data-ai-apply-inst="${esc(ru.payInst)}" data-ai-apply-prod="${esc(ru.payProd)}" style="padding:2px 8px; font-size:10.5px;">${isRuApplied ? '✓ 적용됨' : '적용'}</button>
          </div>
        `;
      }

      const taxHtml = r.taxNote
        ? `<div class="exp-ai-tax-note">🧾 연말정산 참고: ${esc(r.taxNote)}</div>`
        : '';

      bodyHtml = `
        ${contendersStripHtml}
        <div class="exp-ai-verdict-card">
          <div class="exp-ai-verdict-head">
            <div style="display:inline-flex; align-items:center; gap:6px; flex-wrap:wrap;">
              <span class="exp-ai-verdict-badge">${esc(r.verdictBadge)}</span>
              ${rec ? `<span class="exp-ai-verdict-card-name">${esc(rec.cardName)}</span>` : ''}
            </div>
            ${recApplyBtn}
          </div>
          ${r.oneLineSummary ? `<div class="exp-ai-one-line">${esc(r.oneLineSummary)}</div>` : ''}
          ${reasonsHtml}
          ${tradeoffHtml}
        </div>
        ${runnerHtml}
        ${taxHtml}
      `;
    } else {
      const truncNotice = r.truncatedWarning
        ? `<div style="margin-bottom:6px; font-size:10.5px; font-weight:800; color:#d97706;">※ 모델 응답이 길이 제한에 걸려 일부 잘렸습니다. [다시 분석]을 눌러 재시도해 주세요.</div>`
        : '';
      bodyHtml = `
        ${contendersStripHtml}
        <div class="exp-ai-verdict-card" style="white-space:pre-wrap; font-weight:600; color:var(--text-sub);">${truncNotice}${esc(r.rawText)}</div>
      `;
    }
  }

  let auditBoxHtml = '';
  if (_expCardAiState.showAudit) {
    const [ay, am] = (recRes.targetYM || '').split('-').map(Number);
    const hist6m = computeCard6MonthPerfStats(ay || state.currentYear, am || state.currentMonth);
    const remSubsMap = computeScheduledRemainingSubsByCard(ay || state.currentYear, am || state.currentMonth, recRes.dayOfMonth);
    const calcAmt = ctx.netAmt > 0 ? Math.round(ctx.netAmt) : 30000;
    const enriched = (recRes.candidates || []).map(c => ({
      c,
      sf: evaluateCardShortfallMetrics(c, hist6m, remSubsMap, recRes, calcAmt)
    })).sort((a, b) => (b.c.rankBen - a.c.rankBen) || (b.sf.shortfallRiskScore - a.sf.shortfallRiskScore));

    const exList = Array.isArray(recRes.excludedCards) ? recRes.excludedCards : [];
    const activeRows = enriched.map(({ c, sf }) => {
      const benTxt = c.rankBen > 0
        ? `<strong style="color:${c.bType === 'point' ? 'var(--col-purple)' : 'var(--col-asset)'};">+${fmtNum(c.rankBen)}원</strong> (${c.effRate.toFixed(1)}%)`
        : `<span style="color:var(--text-muted);">0원</span>`;
      const reasonTxt = c.tierMissed
        ? `<span style="color:var(--col-expense); font-weight:700;">${esc(c.tierLabel || '전월실적 미달')}</span>`
        : (c.benStatusNote ? esc(c.benStatusNote) : '매칭 혜택 없음');
      const perfTxt = c.countsForPerf
        ? (c.nextTier
          ? `당월 ${fmtCompact(c.curPerfAmt)}/${fmtCompact(c.nextTier.amount)} · 6개월평균 ${fmtCompact(sf.avgMonthlyPerf6m)}${sf.targetTierHitRatePct !== null ? `(달성 ${sf.targetTierHitRatePct}%)` : ''}`
          : (c.isAllTiersMet ? '실적충족' : '무실적'))
        : `실적제외(${esc(c.matchedPerfExcl)})`;
      return `
        <div class="exp-ai-audit-row">
          <span class="exp-ai-audit-name">${esc(c.payInst)} ${esc(c.payProd)} ${riskPillHtml(sf.shortfallRiskLevel, esc(sf.shortfallRiskLabel))}</span>
          <span class="exp-ai-audit-meta">${benTxt} · ${reasonTxt} · ${perfTxt}</span>
        </div>
      `;
    }).join('');
    const exclRows = exList.map(ex => `
      <div class="exp-ai-audit-row" style="opacity:0.72;">
        <span class="exp-ai-audit-name">${esc(ex.cardName)} <span style="font-size:10px; color:var(--text-muted); font-weight:600;">(${esc(ex.payType)})</span></span>
        <span class="exp-ai-audit-meta" style="color:var(--col-expense);">${esc(ex.reason)}</span>
      </div>
    `).join('');
    auditBoxHtml = `
      <div class="exp-ai-audit-box">
        <div style="font-size:10.5px; font-weight:800; color:var(--text-sub); margin-bottom:5px;">
          📋 ${esc(recRes.targetYM)} 전체 보유카드 혜택 · 실적 미달위험 계산 (${enriched.length}장 분석 · ${exList.length}장 제외)
        </div>
        ${activeRows}${exclRows}
      </div>
    `;
  }

  const payloadPreHtml = (_expCardAiState.showPayload && _expCardAiState.lastPayload)
    ? `<pre class="exp-ai-payload-pre">${esc(JSON.stringify(_expCardAiState.lastPayload, null, 2))}</pre>`
    : '';

  slot.innerHTML = `
    <div class="exp-ai-panel">
      <div class="exp-ai-top-bar">
        <span class="exp-ai-title">✦ AI 카드 심층분석 ${simAmtBadge}</span>
        <div style="display:inline-flex; gap:5px; align-items:center;">
          <button type="button" class="btn-mini accent" id="expAiRunBtn" ${_expCardAiState.loading ? 'disabled' : ''}>${_expCardAiState.lastResult ? '다시 분석' : '분석 실행'}</button>
          <button type="button" class="btn-mini" id="expAiCloseBtn">닫기 ✕</button>
        </div>
      </div>

      <div class="exp-ai-priority-strip">
        <span>${priorityDesc}</span>
        <span>보유 ${recRes.activeCardCount}장 독립 비교</span>
      </div>

      <div class="exp-ai-note-row">
        <input type="text" id="expAiExtraNoteInp" value="${esc(_expCardAiState.extraNote)}" placeholder="선택 조건 추가 (예: 이번달 EV카드 추가결제 예정, 무이자 3개월)" />
      </div>

      ${isStale ? `<div class="exp-ai-stale-bar"><span>결제 금액·카테고리 또는 조건이 변경되었습니다.</span><button type="button" class="btn-mini accent" id="expAiRefreshStaleBtn">새 조건으로 분석</button></div>` : ''}

      ${bodyHtml}

      <div class="exp-ai-foot">
        <span>${_expCardAiState.lastModel ? `모델: ${esc(_expCardAiState.lastModel)} · 개인정보(메모·계좌번호) 미전송` : '집계된 카드 수치만 전송 (메모·계좌번호 미전송)'}</span>
        <div style="display:inline-flex; gap:4px; align-items:center;">
          <button type="button" class="btn-mini" id="expAiToggleAuditBtn" style="padding:1px 6px; font-size:10px;">${_expCardAiState.showAudit ? '전체카드 계산 숨기기 ▴' : `전체카드 계산 보기 (${recRes.totalCardCount}장) ▾`}</button>
          ${_expCardAiState.lastPayload ? `<button type="button" class="btn-mini" id="expAiTogglePayloadBtn" style="padding:1px 6px; font-size:10px;">${_expCardAiState.showPayload ? '전송 JSON 숨기기 ▴' : '전송 JSON 보기 ▾'}</button>` : ''}
        </div>
      </div>
      ${auditBoxHtml}
      ${payloadPreHtml}
    </div>
  `;

  const noteEl = slot.querySelector('#expAiExtraNoteInp');
  if (noteEl) {
    noteEl.addEventListener('input', () => {
      _expCardAiState.extraNote = noteEl.value || '';
    });
    noteEl.addEventListener('keydown', e => {
      if (e.key === 'Enter') {
        e.preventDefault();
        runExpenseCardAiAnalysis(ctx, recRes, true);
      }
    });
  }
  const runBtn = slot.querySelector('#expAiRunBtn');
  if (runBtn) runBtn.addEventListener('click', () => runExpenseCardAiAnalysis(ctx, recRes, true));
  const refreshBtn = slot.querySelector('#expAiRefreshStaleBtn');
  if (refreshBtn) refreshBtn.addEventListener('click', () => runExpenseCardAiAnalysis(ctx, recRes, false));
  const closeBtn = slot.querySelector('#expAiCloseBtn');
  if (closeBtn) {
    closeBtn.addEventListener('click', () => {
      _expCardAiState.open = false;
      const trig = document.getElementById('expRecAiAnalyzeBtn');
      if (trig) trig.classList.remove('is-open');
      slot.innerHTML = '';
    });
  }
  const apiCfgBtn = slot.querySelector('#expAiOpenApiCfgBtn');
  if (apiCfgBtn) {
    apiCfgBtn.addEventListener('click', () => {
      if (typeof openApiSettingsModal === 'function') openApiSettingsModal();
      if (typeof openSettingsModal === 'function') openSettingsModal('apiSettingsModal');
    });
  }
  const togAuditBtn = slot.querySelector('#expAiToggleAuditBtn');
  if (togAuditBtn) {
    togAuditBtn.addEventListener('click', () => {
      _expCardAiState.showAudit = !_expCardAiState.showAudit;
      renderExpCardAiPanelInto(slot, ctx, recRes);
    });
  }
  const togPayloadBtn = slot.querySelector('#expAiTogglePayloadBtn');
  if (togPayloadBtn) {
    togPayloadBtn.addEventListener('click', () => {
      _expCardAiState.showPayload = !_expCardAiState.showPayload;
      renderExpCardAiPanelInto(slot, ctx, recRes);
    });
  }
  slot.querySelectorAll('[data-ai-apply-pt]').forEach(btn => {
    btn.addEventListener('click', () => {
      applyExpAiRecommendedCard(btn.dataset.aiApplyPt, btn.dataset.aiApplyInst, btn.dataset.aiApplyProd);
    });
  });
}


/* ================= ANNUAL ASSET·DEBT·LEVERAGE AI DIAGNOSTIC (v37.79) ================= */
const _annualAssetAiState = {
  open: false,
  loading: false,
  statusText: '',
  extraNote: '',
  showPayload: false,
  lastSig: '',
  lastResult: null,
  lastModel: '',
  lastPayload: null,
  lastError: '',
  cache: new Map(),
  reqSeq: 0
};

function isAnnualAssetAiPanelOpen() {
  return !!_annualAssetAiState.open;
}

function getAnnualAssetAiSignature(annualData, roiModel, extraNote = '') {
  const ufLbl = typeof getSelectedUsersLabel === 'function' ? getSelectedUsersLabel() : '전체';
  return [
    roiModel.targetYear,
    roiModel.includeValuation ? '1' : '0',
    Math.round(roiModel.avgAsset),
    Math.round(roiModel.avgDebt),
    Math.round(roiModel.effectiveAssetReturn),
    Math.round(roiModel.totDebtInterest),
    ufLbl,
    String(extraNote || '').trim()
  ].join('|');
}

function buildAnnualAssetDebtAiPayload(annualData, roiModel, extraNote = '') {
  const m = roiModel;
  const months = (annualData && annualData.monthsData) || [];
  const validM = months.filter(d => d.asset !== null && d.debt !== null);
  const firstM = validM[0] || null;
  const lastM = validM[validM.length - 1] || null;

  return {
    year: m.targetYear,
    activeMonths: m.activeMonthCount,
    evaluationBasis: m.includeValuation ? '시세·평가변동 포함 총수익 기준' : '확정 현금흐름 수익 기준',
    userQuestion: String(extraNote || '').trim(),
    balanceSheet: {
      startMonth: firstM ? firstM.month : 1,
      endMonth: lastM ? lastM.month : 12,
      startNetWorth: firstM ? Math.round(firstM.netWorth) : 0,
      endNetWorth: lastM ? Math.round(lastM.netWorth) : 0,
      netWorthChange: Math.round(m.nwDiff),
      avgTotalAsset: Math.round(m.avgAsset),
      avgTotalDebt: Math.round(m.avgDebt),
      avgNetWorth: Math.round(m.avgNetWorth),
      endTotalAsset: lastM ? Math.round(lastM.asset) : 0,
      endTotalDebt: lastM ? Math.round(lastM.debt) : 0,
      debtToAssetRatioPct: (lastM && lastM.asset > 0) ? Number(((lastM.debt / lastM.asset) * 100).toFixed(1)) : 0
    },
    returnsAndCosts: {
      dividend: m.totDividend,
      interest: m.totInterest,
      realizedGain: m.totRealized,
      rentCash: m.totRentCash,
      totalConfirmedAssetReturn: m.totConfirmedReturn,
      totalAssetReturnUsed: m.effectiveAssetReturn,
      totalDebtInterestCost: m.totDebtInterest,
      totalDebtPrincipalRepaid: m.totDebtRepaid,
      netCarry: m.effectiveNetReturn
    },
    leverageMetrics: {
      roaPct: Number(m.roaPct.toFixed(2)),
      roePct: m.roePct !== null ? Number(m.roePct.toFixed(2)) : null,
      leverageEffectPctPoint: m.leverageEffectPct !== null ? Number(m.leverageEffectPct.toFixed(2)) : null,
      leverageRatio: m.leverageRatio !== null ? Number(m.leverageRatio.toFixed(2)) : null,
      avgInterestBearingDebt: m.avgInterestDebt,
      avgZeroInterestDebt: m.avgZeroIntDebt,
      interestBearingDebtRatePct: Number(m.interestDebtRatePct.toFixed(2)),
      effectiveAllDebtRatePct: Number(m.effectiveDebtRatePct.toFixed(2)),
      spreadVsAllDebtPctPoint: m.spreadPct !== null ? Number(m.spreadPct.toFixed(2)) : null,
      spreadVsInterestDebtPctPoint: m.interestDebtSpreadPct !== null ? Number(m.interestDebtSpreadPct.toFixed(2)) : null,
      zeroInterestRefRatePct: Number((m.zeroIntRefRatePct || 0).toFixed(2)),
      depositConvRatePct: Number((m.depositConvRatePct || 0).toFixed(2)),
      zeroInterestDebtSavedAnnualEst: m.zeroIntInterestSaved
    },
    netWorthBridge: m.bridge,
    assetClassRoi: (m.assetClassRoi || []).map(a => ({
      assetClass: a.name,
      avgBalance: a.avgBal,
      latestBalance: a.latestBal,
      sharePct: m.avgAsset > 0 ? Number(((a.avgBal / m.avgAsset) * 100).toFixed(1)) : 0,
      confirmedReturn: a.confirmedReturn,
      roiPct: Number(a.roiPct.toFixed(2))
    })),
    realEstateEquity: m.reEquityInfo ? {
      count: m.reEquityInfo.count,
      totalValue: m.reEquityInfo.totalValue,
      deposit: m.reEquityInfo.deposit,
      mortgage: m.reEquityInfo.mortgage,
      equity: m.reEquityInfo.equity,
      leverageMult: Number(m.reEquityInfo.leverageMult.toFixed(2)),
      netAnnualRentCarry: m.reEquityInfo.netCarry,
      equityRoePct: Number(m.reEquityInfo.equityRoePct.toFixed(2)),
      unrealizedGainFromBuy: m.reEquityInfo.unrealizedGain
    } : null,
    interestBearingLoans: (m.loanBreakdown || []).map(l => ({
      category: l.category,
      ratePct: Number((l.rate || 0).toFixed(2)),
      latestBalance: Math.round(l.latestBalance || 0),
      annualInterestPaid: Math.round(l.annualInterest || 0),
      aboveRoa: (Number(l.rate) || 0) > m.roaPct
    }))
  };
}

function buildAnnualAssetDebtAiPrompt(payload) {
  return [
    '당신은 한국 개인 자산운용·부채·레버리지 전략 전문가입니다.',
    '아래 JSON은 사용자의 연간 자산·부채·ROI·레버리지 집계 데이터입니다. 개인정보는 제거되어 있으며 모든 금액은 원화(KRW) 기준입니다.',
    '',
    '[분석 원칙]',
    '1. 뻔한 수치 나열 대신, 반드시 구체적 숫자(%, %p, 만원/억원)를 근거로 운용 효율과 개선 포인트를 진단하세요.',
    '2. 레버리지 분석: ROA vs ROE, 레버리지 효과(%p), 유이자 대출 금리 vs 무이자 부채(전세 임대보증금 등)의 실효 조달금리 차이를 정확히 구분해 평가하세요.',
    '   - 유이자 대출 중 금리가 ROA보다 높은 역레버리지 부채(aboveRoa=true)가 있으면 조기상환 우선순위를 구체적으로 짚어주세요.',
    '   - 무이자 보증금 덕분에 전체 실효금리가 낮아져 정(+)의 레버리지가 작동한다면 그 구조적 장점과 만기 리스크(역전세 등)도 함께 언급하세요.',
    '3. 순자산 증감 분해(netWorthBridge): 저축(근로·기타 잉여) 주도형인지, 자산 운용수익 주도형인지 판정하세요.',
    '4. 자산군별 ROI: 수익률이 낮은 유휴 현금/예적금 과다 비중이나 절세 계좌(ISA·연금저축/IRP) 활용 개선점을 실용적으로 제안하세요.',
    '5. userQuestion이 비어 있지 않다면 해당 질문에 대한 구체적 답을 headline 또는 실행 제안에 반드시 반영하세요.',
    '',
    '[출력 형식 — 순수 JSON 객체만 출력, 마크다운 코드블록(```) 금지]',
    '{',
    '  "gradeBadge": "14자 이내 핵심 등급/진단 배지 (예: 정(+)의 레버리지 양호 / 저축주도·수익률 개선필요)",',
    '  "headline": "핵심 수치를 포함한 1~2문장 총평 (85자 이내)",',
    '  "leverageVerdict": "ROA vs ROE, 유이자/무이자 부채 구조, 부동산 실투자금 ROE 포함 레버리지 정량 평가 (2~3문장)",',
    '  "growthStructure": "순자산 증감 요인(저축 vs 확정수익 vs 이자 vs 시세변동) 기반 성장 구조 진단 (2문장)",',
    '  "debtActions": ["부채·이자 최적화 실행안 1 (숫자 포함)", "부채·이자 최적화 실행안 2 (해당 시)"],',
    '  "assetRebalance": ["자산군 ROI 및 절세 리밸런싱 제안 1", "자산군 ROI 및 절세 리밸런싱 제안 2"],',
    '  "nextYearTarget": "다음 해(year+1) 핵심 목표 지표 1문장"',
    '}',
    '',
    '[연간 자산·부채·레버리지 집계 JSON]',
    JSON.stringify(payload)
  ].join('\n');
}

function parseAnnualAssetDebtAiJson(rawText) {
  const txt = String(rawText || '').trim();
  if (!txt) return null;
  const cleaned = txt.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  let parsed = null;
  try {
    parsed = JSON.parse(cleaned);
  } catch (e) {
    const m = cleaned.match(/\{[\s\S]*\}/);
    if (m) {
      try { parsed = JSON.parse(m[0]); } catch (e2) {}
    }
  }
  if (parsed && typeof parsed === 'object') {
    return {
      isStructured: true,
      gradeBadge: String(parsed.gradeBadge || 'AI 자산·레버리지 진단').trim(),
      headline: String(parsed.headline || '').trim(),
      leverageVerdict: String(parsed.leverageVerdict || '').trim(),
      growthStructure: String(parsed.growthStructure || '').trim(),
      debtActions: Array.isArray(parsed.debtActions) ? parsed.debtActions.map(x => String(x || '').trim()).filter(Boolean).slice(0, 4) : [],
      assetRebalance: Array.isArray(parsed.assetRebalance) ? parsed.assetRebalance.map(x => String(x || '').trim()).filter(Boolean).slice(0, 4) : [],
      nextYearTarget: String(parsed.nextYearTarget || '').trim(),
      rawText: txt
    };
  }
  return {
    isStructured: false,
    gradeBadge: 'AI 자산·부채 진단',
    headline: '',
    leverageVerdict: '',
    growthStructure: '',
    debtActions: [],
    assetRebalance: [],
    nextYearTarget: '',
    rawText: txt
  };
}

async function runAnnualAssetAiAnalysis(annualData, roiModel, forceRefresh = false) {
  const noteInp = document.getElementById('dashAnnAiNoteInp');
  if (noteInp) _annualAssetAiState.extraNote = noteInp.value || '';

  const cfg = getExpAiGeminiConfig();
  _annualAssetAiState.open = true;
  _annualAssetAiState.lastError = '';

  if (!cfg.apiKey) {
    _annualAssetAiState.loading = false;
    _annualAssetAiState.lastError = 'NO_API_KEY';
    const slot = document.getElementById('dashAnnAssetAiSlot');
    if (slot) renderAnnualAssetAiPanelInto(slot, annualData, roiModel);
    return;
  }

  const sig = getAnnualAssetAiSignature(annualData, roiModel, _annualAssetAiState.extraNote);
  if (!forceRefresh && _annualAssetAiState.cache.has(sig)) {
    const cached = _annualAssetAiState.cache.get(sig);
    _annualAssetAiState.loading = false;
    _annualAssetAiState.lastSig = sig;
    _annualAssetAiState.lastResult = cached.result;
    _annualAssetAiState.lastModel = cached.model;
    _annualAssetAiState.lastPayload = cached.payload;
    const slot = document.getElementById('dashAnnAssetAiSlot');
    if (slot) renderAnnualAssetAiPanelInto(slot, annualData, roiModel);
    return;
  }

  const payload = buildAnnualAssetDebtAiPayload(annualData, roiModel, _annualAssetAiState.extraNote);
  const promptText = buildAnnualAssetDebtAiPrompt(payload);
  const mySeq = ++_annualAssetAiState.reqSeq;

  _annualAssetAiState.loading = true;
  _annualAssetAiState.lastPayload = payload;
  _annualAssetAiState.statusText = `${roiModel.targetYear}년 자산 ROI · 레버리지 · 부채구조를 Gemini AI로 진단 중...`;
  const slot0 = document.getElementById('dashAnnAssetAiSlot');
  if (slot0) renderAnnualAssetAiPanelInto(slot0, annualData, roiModel);

  try {
    const buildReqBody = (useJsonMime) => {
      const genCfg = { temperature: 0.25, maxOutputTokens: 4096 };
      if (useJsonMime) genCfg.responseMimeType = 'application/json';
      return { contents: [{ parts: [{ text: promptText }] }], generationConfig: genCfg };
    };
    const invokeGemini = async (bodyObj) => {
      if (typeof callGeminiGenerateWithFallback === 'function') {
        return await callGeminiGenerateWithFallback(
          cfg.apiKey,
          cfg.model || 'auto',
          bodyObj,
          tryingM => {
            if (mySeq !== _annualAssetAiState.reqSeq) return;
            _annualAssetAiState.statusText = `Gemini AI 연간 진단 중... (${tryingM})`;
            const stEl = document.getElementById('dashAnnAiLoadingTxt');
            if (stEl) stEl.textContent = _annualAssetAiState.statusText;
          }
        );
      }
      const mName = (cfg.model && cfg.model !== 'auto') ? cfg.model : (cfg.resolvedModel || 'gemini-2.5-flash');
      const resp = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(mName)}:generateContent?key=${encodeURIComponent(cfg.apiKey)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(bodyObj)
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error((json && json.error && json.error.message) || `HTTP ${resp.status}`);
      return { data: json, model: mName };
    };

    let rawRes = null;
    try {
      rawRes = await invokeGemini(buildReqBody(true));
    } catch (jsonMimeErr) {
      const msg = String((jsonMimeErr && jsonMimeErr.message) || '');
      if (/responseMimeType|JSON mode|mime|INVALID_ARGUMENT/i.test(msg)) {
        rawRes = await invokeGemini(buildReqBody(false));
      } else {
        throw jsonMimeErr;
      }
    }

    const usedModel = (rawRes && rawRes.model) || cfg.resolvedModel || cfg.model || 'gemini-2.5-flash';
    if (mySeq !== _annualAssetAiState.reqSeq) return;

    const info = extractGeminiResponseInfo(rawRes);
    if (!info.text) throw new Error('AI 응답이 비어 있습니다. 다시 시도해 주세요.');

    const parsed = parseAnnualAssetDebtAiJson(info.text);
    _annualAssetAiState.loading = false;
    _annualAssetAiState.lastSig = sig;
    _annualAssetAiState.lastResult = parsed;
    _annualAssetAiState.lastModel = usedModel;
    _annualAssetAiState.lastPayload = payload;
    _annualAssetAiState.lastError = '';
    _annualAssetAiState.cache.set(sig, { result: parsed, model: usedModel, payload });
    if (_annualAssetAiState.cache.size > 12) {
      const oldest = _annualAssetAiState.cache.keys().next().value;
      _annualAssetAiState.cache.delete(oldest);
    }
  } catch (err) {
    if (mySeq !== _annualAssetAiState.reqSeq) return;
    _annualAssetAiState.loading = false;
    _annualAssetAiState.lastError = (err && err.message) ? err.message : String(err);
  }

  const slot1 = document.getElementById('dashAnnAssetAiSlot');
  if (slot1) renderAnnualAssetAiPanelInto(slot1, annualData, roiModel);
}

function triggerAnnualAssetAiAnalysis(annualData, roiModel) {
  const curSig = getAnnualAssetAiSignature(annualData, roiModel, _annualAssetAiState.extraNote);
  if (_annualAssetAiState.open && !_annualAssetAiState.loading && _annualAssetAiState.lastResult && _annualAssetAiState.lastSig === curSig) {
    _annualAssetAiState.open = false;
    const btn = document.getElementById('dashAnnAssetAiBtn');
    if (btn) btn.classList.remove('is-open');
    const slot = document.getElementById('dashAnnAssetAiSlot');
    if (slot) slot.innerHTML = '';
    return;
  }
  _annualAssetAiState.open = true;
  const btn = document.getElementById('dashAnnAssetAiBtn');
  if (btn) btn.classList.add('is-open');
  runAnnualAssetAiAnalysis(annualData, roiModel, false);
}

function renderAnnualAssetAiPanelInto(slot, annualData, roiModel) {
  if (!slot) return;
  if (!_annualAssetAiState.open) {
    slot.innerHTML = '';
    return;
  }

  const esc = s => (typeof escapeHtml === 'function'
    ? escapeHtml(s)
    : String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'));

  const curSig = getAnnualAssetAiSignature(annualData, roiModel, _annualAssetAiState.extraNote);
  const isStale = !_annualAssetAiState.loading && _annualAssetAiState.lastResult && _annualAssetAiState.lastSig !== curSig;

  let bodyHtml = '';
  if (_annualAssetAiState.loading) {
    bodyHtml = `
      <div class="exp-ai-loading">
        <span class="exp-ai-spinner"></span>
        <span id="dashAnnAiLoadingTxt">${esc(_annualAssetAiState.statusText || 'Gemini AI 연간 진단 중...')}</span>
      </div>
    `;
  } else if (_annualAssetAiState.lastError === 'NO_API_KEY') {
    bodyHtml = `
      <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap; padding:8px 9px; border-radius:9px; background:var(--surface-2); border:1px solid var(--border);">
        <span style="color:var(--text-sub); font-weight:700;">Gemini API 키가 설정되지 않았습니다. 카드 AI 분석·급여 스캔과 동일한 API 키를 사용합니다.</span>
        <button type="button" class="btn-mini accent" id="dashAnnAiOpenApiBtn">API 키 설정 열기</button>
      </div>
    `;
  } else if (_annualAssetAiState.lastError) {
    bodyHtml = `
      <div style="padding:8px 9px; border-radius:9px; background:rgba(240,68,82,0.08); border:1px solid rgba(240,68,82,0.3); color:var(--col-expense); font-weight:700;">
        AI 진단 실패: ${esc(_annualAssetAiState.lastError)}
      </div>
    `;
  } else if (_annualAssetAiState.lastResult) {
    const r = _annualAssetAiState.lastResult;
    if (r.isStructured) {
      const debtActsHtml = r.debtActions.length
        ? `<ul>${r.debtActions.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`
        : '<div>별도 긴급 조정 사항 없음</div>';
      const assetActsHtml = r.assetRebalance.length
        ? `<ul>${r.assetRebalance.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`
        : '<div>현재 자산 배분 유지</div>';
      bodyHtml = `
        <div class="exp-ai-verdict-card">
          <div class="exp-ai-verdict-head">
            <span class="exp-ai-verdict-badge">${esc(r.gradeBadge)}</span>
            <span style="font-size:11px; color:var(--text-muted); font-weight:700;">${roiModel.targetYear}년 · ${roiModel.includeValuation ? '시세변동 포함' : '확정수익 기준'}</span>
          </div>
          ${r.headline ? `<div class="exp-ai-one-line">${esc(r.headline)}</div>` : ''}
          ${r.leverageVerdict ? `<div class="exp-ai-tradeoff" style="margin-top:4px;">⚖️ <strong>레버리지 진단:</strong> ${esc(r.leverageVerdict)}</div>` : ''}
          ${r.growthStructure ? `<div class="exp-ai-tradeoff" style="margin-top:5px;">📈 <strong>성장 구조:</strong> ${esc(r.growthStructure)}</div>` : ''}
          <div class="dash-ann-ai-sections">
            <div class="dash-ann-ai-subcard">
              <div class="dash-ann-ai-subcard-title" style="color:var(--col-expense);">💳 부채 · 이자 최적화</div>
              ${debtActsHtml}
            </div>
            <div class="dash-ann-ai-subcard">
              <div class="dash-ann-ai-subcard-title" style="color:var(--col-teal);">📊 자산 배분 · 절세 리밸런싱</div>
              ${assetActsHtml}
            </div>
          </div>
          ${r.nextYearTarget ? `<div class="exp-ai-tax-note" style="margin-top:7px; margin-bottom:0;">🎯 <strong>${roiModel.targetYear + 1}년 핵심 목표:</strong> ${esc(r.nextYearTarget)}</div>` : ''}
        </div>
      `;
    } else {
      bodyHtml = `<div class="exp-ai-verdict-card" style="white-space:pre-wrap; font-weight:600; color:var(--text-sub);">${esc(r.rawText)}</div>`;
    }
  }

  const payloadPreHtml = (_annualAssetAiState.showPayload && _annualAssetAiState.lastPayload)
    ? `<pre class="exp-ai-payload-pre">${esc(JSON.stringify(_annualAssetAiState.lastPayload, null, 2))}</pre>`
    : '';

  slot.innerHTML = `
    <div class="exp-ai-panel" style="margin-top:10px;">
      <div class="exp-ai-top-bar">
        <span class="exp-ai-title">✦ AI ${roiModel.targetYear}년 자산 · 부채 · 레버리지 진단</span>
        <div style="display:inline-flex; gap:5px; align-items:center;">
          <button type="button" class="btn-mini accent" id="dashAnnAiRunBtn" ${_annualAssetAiState.loading ? 'disabled' : ''}>${_annualAssetAiState.lastResult ? '다시 진단' : '진단 실행'}</button>
          <button type="button" class="btn-mini" id="dashAnnAiCloseBtn">닫기 ✕</button>
        </div>
      </div>
      <div class="exp-ai-note-row">
        <input type="text" id="dashAnnAiNoteInp" value="${esc(_annualAssetAiState.extraNote)}" placeholder="추가 질문 입력 (예: 여유자금 3,000만원 생기면 대출상환 vs 투자?, 내년 자산배분 전략)" />
      </div>
      ${isStale ? `<div class="exp-ai-stale-bar"><span>연도·기준 토글 또는 질문이 변경되었습니다.</span><button type="button" class="btn-mini accent" id="dashAnnAiRefreshBtn">새 조건으로 진단</button></div>` : ''}
      ${bodyHtml}
      <div class="exp-ai-foot">
        <span>${_annualAssetAiState.lastModel ? `모델: ${esc(_annualAssetAiState.lastModel)} · 개인정보(메모·계좌번호) 미전송` : '익명화된 집계 수치만 전송 (메모·계좌번호 미전송)'}</span>
        ${_annualAssetAiState.lastPayload ? `<button type="button" class="btn-mini" id="dashAnnAiTogglePayloadBtn" style="padding:1px 6px; font-size:10px;">${_annualAssetAiState.showPayload ? '전송 JSON 숨기기 ▴' : '전송 JSON 보기 ▾'}</button>` : ''}
      </div>
      ${payloadPreHtml}
    </div>
  `;

  const noteEl = slot.querySelector('#dashAnnAiNoteInp');
  if (noteEl) {
    noteEl.addEventListener('input', () => { _annualAssetAiState.extraNote = noteEl.value || ''; });
    noteEl.addEventListener('keydown', e => {
      if (e.key === 'Enter') {
        e.preventDefault();
        runAnnualAssetAiAnalysis(annualData, roiModel, true);
      }
    });
  }
  const runBtn = slot.querySelector('#dashAnnAiRunBtn');
  if (runBtn) runBtn.addEventListener('click', () => runAnnualAssetAiAnalysis(annualData, roiModel, true));
  const refBtn = slot.querySelector('#dashAnnAiRefreshBtn');
  if (refBtn) refBtn.addEventListener('click', () => runAnnualAssetAiAnalysis(annualData, roiModel, false));
  const closeBtn = slot.querySelector('#dashAnnAiCloseBtn');
  if (closeBtn) {
    closeBtn.addEventListener('click', () => {
      _annualAssetAiState.open = false;
      const trig = document.getElementById('dashAnnAssetAiBtn');
      if (trig) trig.classList.remove('is-open');
      slot.innerHTML = '';
    });
  }
  const apiBtn = slot.querySelector('#dashAnnAiOpenApiBtn');
  if (apiBtn) {
    apiBtn.addEventListener('click', () => {
      if (typeof openApiSettingsModal === 'function') openApiSettingsModal();
      if (typeof openSettingsModal === 'function') openSettingsModal('apiSettingsModal');
    });
  }
  const togPBtn = slot.querySelector('#dashAnnAiTogglePayloadBtn');
  if (togPBtn) {
    togPBtn.addEventListener('click', () => {
      _annualAssetAiState.showPayload = !_annualAssetAiState.showPayload;
      renderAnnualAssetAiPanelInto(slot, annualData, roiModel);
    });
  }
}
