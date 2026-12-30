/* js/17-ai-advisor.js — 지출 맞춤 카드 추천 Gemini AI 심층분석 모듈 (v37.70)
   우선순위: ① 이번 결제 즉시 혜택 > ② 당월 실적 채우기 (월말일수록 가중치 강화) > ③ 연말정산 공제율 (최저 · 참고용)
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
    // v37.71: 추론(thinking) 모델의 thought 파트 제외, 실제 답변 텍스트 파트만 결합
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

function computeCard3MonthPerfStats(targetY, targetM) {
  const prevMonths = [];
  for (let i = 1; i <= 3; i++) {
    const pm = getPrevYM(targetY, targetM, i);
    prevMonths.push(ymKey(pm.y, pm.m));
  }
  const prevSet = new Set(prevMonths);
  const byCard = new Map(); // key -> { byYM: { ym: amt } }

  (state.expenseTransactions || []).forEach(tx => {
    if (!tx || !tx.date || tx.includePerf === false) return;
    if (tx.payType !== '신용카드' && tx.payType !== '체크카드') return;
    const eff = typeof getExpenseMonthlyEffects === 'function' ? getExpenseMonthlyEffects(tx) : null;
    if (!eff) return;
    const k = `${tx.payType}|${tx.payInst}|${tx.payProd}`;
    Object.entries(eff.perfByYM || {}).forEach(([mk, amt]) => {
      if (!prevSet.has(mk) || !amt) return;
      if (!byCard.has(k)) byCard.set(k, {});
      const m = byCard.get(k);
      m[mk] = (m[mk] || 0) + amt;
    });
  });

  return { prevMonths, byCard };
}

function computeScheduledRemainingSubsByCard(targetY, targetM, dayOfMonth) {
  const targetYM = ymKey(targetY, targetM);
  const map = new Map(); // "payType|payInst|payProd" -> { totalAmt, count }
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
    // Skip annual subscriptions not due in targetM
    if (s.cycle === 'yearly' && Number(s.billingMonth) > 0 && Number(s.billingMonth) !== targetM) return;
    const payDay = Math.round(Number(s.billingDay ?? s.day ?? s.payDay) || 0);
    if (payDay > 0 && payDay < dayOfMonth) return;

    // Avoid double counting if already recorded this month for this subscription
    const alreadyRecorded = curMonthTxs.some(tx =>
      (tx.subscriptionId && s.id && tx.subscriptionId === s.id) ||
      (tx.payInst === inst && tx.payProd === prod && Math.abs((Number(tx.netAmount) || 0) - amt) <= 10 &&
       s.name && String(tx.memo || '').includes(s.name))
    );
    if (alreadyRecorded) return;

    // Check if subscription category is excluded from card perf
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

  // Estimate annual taxable salary (same hierarchy as 연말정산 탭)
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

function buildExpenseCardAiPayload(ctx, recRes, extraNote = '') {
  const [targetY, targetM] = (recRes.targetYM || '').split('-').map(Number);
  const y = targetY || state.currentYear;
  const m = targetM || state.currentMonth;
  const calcAmt = ctx.netAmt > 0 ? Math.round(ctx.netAmt) : 30000;
  const isSimulatedAmt = !(ctx.netAmt > 0);
  const instMonths = Number(document.getElementById('expInstVal')?.value) || 1;
  const isFree = typeof expInterestFree !== 'undefined' ? !!expInterestFree : false;
  const isTrad = typeof expTradMarket !== 'undefined' ? !!expTradMarket : false;

  const hist3m = computeCard3MonthPerfStats(y, m);
  const remSubsMap = computeScheduledRemainingSubsByCard(y, m, recRes.dayOfMonth);
  const taxContext = computeLowPriorityYearEndTaxContext(y, m);

  const cards = (recRes.candidates || []).map(c => {
    const byYM = hist3m.byCard.get(c.key) || {};
    const mVals = hist3m.prevMonths.map(ym => Math.round(byYM[ym] || 0));
    const nonZeroVals = mVals.filter(v => v > 0);
    const avgMonthlyPerf3m = nonZeroVals.length ? Math.round(nonZeroVals.reduce((s, v) => s + v, 0) / nonZeroVals.length) : 0;
    const subInfo = remSubsMap.get(c.key) || { totalAmt: 0, count: 0 };

    const paceRem = recRes.dayOfMonth > 0
      ? Math.round((c.curPerfAmt / recRes.dayOfMonth) * recRes.remainingDays * 0.7)
      : 0;
    const histRem = avgMonthlyPerf3m > 0
      ? Math.round(avgMonthlyPerf3m * (recRes.remainingDays / Math.max(1, recRes.daysInMonth)))
      : 0;
    const estNaturalAdditional = Math.max(
      subInfo.totalAmt,
      histRem > 0 ? Math.round((paceRem + histRem) / 2) : paceRem
    );
    const projectedMonthEndPerf = Math.round(c.curPerfAmt + estNaturalAdditional);

    let naturalReachForecast = 'no_tier';
    if (!c.hasTiers) {
      naturalReachForecast = 'no_tier';
    } else if (c.isAllTiersMet || !c.nextTier) {
      naturalReachForecast = 'already_met';
    } else {
      const nextAmt = Number(c.nextTier.amount) || 0;
      if (projectedMonthEndPerf >= nextAmt) {
        naturalReachForecast = 'likely_natural';
      } else if (c.willCrossTier || (nextAmt - projectedMonthEndPerf) <= Math.max(150000, calcAmt * 2)) {
        naturalReachForecast = 'needs_push';
      } else {
        naturalReachForecast = 'far';
      }
    }

    return {
      payType: c.payType,
      payInst: c.payInst,
      payProd: c.payProd,
      cardName: `${c.payInst} ${c.payProd}`,
      isCurrentlySelected: (c.payType === ctx.curPayType && c.payInst === ctx.curPayInst && c.payProd === ctx.curPayProd),
      benefit: {
        type: c.bTypeLabel,
        calcMode: c.isFixedMode ? '정액' : '비율',
        exemptFromCardTotalLimit: !!c.exemptCardTotalLimit,
        expectedAmount: c.rankBen,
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
        willCrossTierWithThisTx: !!c.willCrossTier,
        nextTierLimitGain: Math.round(c.nextTierLimitGain || 0),
        isAllTiersMet: !!c.isAllTiersMet,
        avgMonthlyPerf3m,
        scheduledRemainingSubAmt: subInfo.totalAmt,
        projectedMonthEndPerf,
        naturalReachForecast
      }
    };
  });

  const phaseLabel = recRes.monthPhase === 'late'
    ? '월말 (21일~말일 · 실적 채우기 가중치 높음)'
    : (recRes.monthPhase === 'mid' ? '월중 (11~20일 · 혜택 우선 + 실적 균형)' : '월초 (1~10일 · 즉시 혜택 최우선)');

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
    priorityRules: {
      rank1: '이번 결제 즉시 혜택(할인·적립액 및 잔여한도) 극대화',
      rank2: '당월 실적 구간 채우기 (월말로 갈수록 중요도 급상승 — 특히 needs_push·willCrossTierWithThisTx 카드의 익월 통합한도 증가분 vs 이번 즉시 혜택 차액 비교)',
      rank3: '연말정산 카드 공제율 (최저 우선순위 — 사용자가 신용카드 비중이 높아 기본한도 충족 시 언급 생략, 예외적 동점 시에만 1줄 참고)'
    },
    localTop2: (recRes.picks || []).map(p => ({
      role: p.roleLabel,
      cardName: `${p.card.payInst} ${p.card.payProd}`,
      expectedBenefit: p.card.rankBen,
      tierGap: Math.round(p.card.tierGap)
    })),
    yearEndTaxContext: taxContext,
    cards
  };
}

function buildExpenseCardAiPrompt(payload) {
  return [
    '당신은 한국 개인 신용·체크카드 최적화 전문가입니다.',
    '아래 JSON은 사용자의 지출 입력 조건과 보유 카드별 로컬 정밀 계산 결과(혜택, 잔여한도, 정액 통합한도 예외, 실적제외, 최근 3개월 패턴 기반 월말 예측, 예정 구독 고정비, 연말정산 참고 상태)입니다.',
    '',
    '[핵심 판단 우선순위 — 반드시 준수]',
    '1순위: 이번 결제 즉시 혜택(benefit.expectedAmount)이 큰 카드. (단, 정액 혜택은 카드 통합한도 제외 규칙이 이미 반영되어 있음)',
    '2순위: 당월 실적 구간 채우기(performance). 월 진행 시점(transaction.monthPhase)에 따라 가중치를 다르게 적용하세요:',
    '  - early(월초 1~10일): 실적 채울 날짜가 충분하므로 1순위 즉시 혜택을 최우선으로 선택.',
    '  - mid(월중 11~20일): 즉시 혜택이 기본 우선이되, naturalReachForecast="needs_push"이고 이번 결제로 구간 돌파(willCrossTierWithThisTx=true)하며 익월 한도 증가(nextTierLimitGain)가 즉시 혜택 차액보다 크면 실적 카드를 우대.',
    '  - late(월말 21일~말일): **실적 마감이 매우 중요함!** countsForPerf=true이고 naturalReachForecast="needs_push" 또는 willCrossTierWithThisTx=true인 카드가 있다면, 즉시 혜택 손실액과 익월 통합한도 증가분(nextTierLimitGain)·다음달 혜택 유지 가치를 정량 비교해 실적 채우기 카드를 1순위로 역전 추천할 수 있음. 반대로 already_met·likely_natural·far 카드는 굳이 실적을 몰아줄 필요가 없음을 명확히 구분.',
    '  - countsForPerf=false(실적제외 카테고리)인 카드는 당월 실적에 도움이 되지 않음에 유의.',
    '  - 체크카드는 결제 시 원금이 출금되고 추후 캐시백 입금 방식임을 참고.',
    '3순위(최저 우선순위): 연말정산 카드 공제율(yearEndTaxContext).',
    '  - yearEndTaxContext.applicable === false(기본한도 100% 충족 또는 25% 문턱 미달)이면 taxNote를 반드시 빈 문자열("")로 두고 본문에서도 연말정산 언급을 생략하세요.',
    '  - applicable === true라도 1·2순위 효용이 거의 비등(500원 이내)할 때만 taxNote에 1문장으로 짧게 참고 표시하세요.',
    '',
    '[출력 형식 — 순수 JSON 객체만 출력, 마크다운 코드블록(```) 금지]',
    '{',
    '  "recommendedCard": { "payType": "신용카드", "payInst": "카드사명", "payProd": "상품명" },',
    '  "verdictBadge": "12자 이내 짧은 배지 (예: 즉시혜택 최우선 / 월말 실적돌파 역전 / 혜택·실적 동시최적)",',
    '  "oneLineSummary": "구체적 금액·비율을 포함한 1줄 핵심 결론 (55자 이내)",',
    '  "reasons": ["핵심 근거 1 (숫자 포함)", "핵심 근거 2 (월말/실적 패턴 반영)", "핵심 근거 3 (필요 시)"],',
    '  "tradeoffCompare": "즉시 혜택 1위 카드와 실적 채우기 유력 카드 간 손익 비교 1~2문장",',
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
  _expCardAiState.statusText = '보유 카드 혜택·실적 패턴을 Gemini AI로 분석 중...';
  const slot0 = document.getElementById('expRecAiPanelSlot');
  if (slot0) renderExpCardAiPanelInto(slot0, ctx, recRes);

  try {
    // v37.71: 추론형 Gemini 2.5/3.x 모델이 thinking 토큰 때문에 응답을 자르지 않도록 maxOutputTokens 4096 + JSON 모드 적용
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
            _expCardAiState.statusText = `Gemini AI 분석 중... (${tryingM})`;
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
      // Already showing fresh result -> toggle close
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
    ? `① 즉시 혜택 ↔ ② <strong>월말 실적 집중 (잔여 ${recRes.remainingDays}일)</strong> › ③ 연말정산(최저·참고)`
    : `① <strong>즉시 혜택</strong> › ② 실적 배분 (월말 갈수록 강화 · ${recRes.dayOfMonth}일) › ③ 연말정산(최저·참고)`;
  const simAmtBadge = !(ctx.netAmt > 0)
    ? `<span style="font-size:10px; color:#d97706; font-weight:700;">(금액 미입력 · 3만원 기준 시뮬레이션)</span>`
    : `<span style="font-size:10px; color:var(--text-muted); font-weight:700;">(${fmtNum(ctx.netAmt)}원 · ${esc(ctx.cat3 || ctx.cat2 || ctx.cat1)})</span>`;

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
        <div class="exp-ai-verdict-card" style="white-space:pre-wrap; font-weight:600; color:var(--text-sub);">${truncNotice}${esc(r.rawText)}</div>
      `;
    }
  }

  let auditBoxHtml = '';
  if (_expCardAiState.showAudit) {
    const cList = (recRes.candidates || []).slice().sort((a, b) => (b.rankBen - a.rankBen) || (b.perfScore - a.perfScore));
    const exList = Array.isArray(recRes.excludedCards) ? recRes.excludedCards : [];
    const activeRows = cList.map(c => {
      const benTxt = c.rankBen > 0
        ? `<strong style="color:${c.bType === 'point' ? 'var(--col-purple)' : 'var(--col-asset)'};">+${fmtNum(c.rankBen)}원</strong> (${c.effRate.toFixed(1)}%)`
        : `<span style="color:var(--text-muted);">0원</span>`;
      const reasonTxt = c.tierMissed
        ? `<span style="color:var(--col-expense); font-weight:700;">${esc(c.tierLabel || '전월실적 미달')}</span>`
        : (c.benStatusNote ? esc(c.benStatusNote) : '이 카테고리 매칭 혜택 없음');
      const perfTxt = c.countsForPerf
        ? (c.nextTier ? `당월 ${fmtCompact(c.curPerfAmt)}/${fmtCompact(c.nextTier.amount)}` : (c.isAllTiersMet ? '실적충족' : '무실적'))
        : `실적제외(${esc(c.matchedPerfExcl)})`;
      return `
        <div class="exp-ai-audit-row">
          <span class="exp-ai-audit-name">${esc(c.payInst)} ${esc(c.payProd)} <span style="font-size:10px; color:var(--text-muted); font-weight:600;">(${esc(c.payType)})</span></span>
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
          📋 ${esc(recRes.targetYM)} 기준 전체 보유카드 계산 내역 (${cList.length}장 분석 · ${exList.length}장 제외) — 전월실적은 직전월 기준 판정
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
        <span>보유 ${recRes.activeCardCount}장 전체 비교</span>
      </div>

      <div class="exp-ai-note-row">
        <input type="text" id="expAiExtraNoteInp" value="${esc(_expCardAiState.extraNote)}" placeholder="선택 조건 추가 (예: 이번달 추가결제 없음, 무이자 3개월 예정)" />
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
