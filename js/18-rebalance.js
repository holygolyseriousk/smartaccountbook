/* js/18-rebalance.js — 투자분석 › 리밸런싱 (자산군별 유동성 고정금액·세후월급여% 3단토글 · 국민연금 비유동 잠금행 분리 · 종목 다중태그 1/N 분할 · 시나리오 프리셋) (v38.01) */

const REB_OTHER_TAG_KEY = '__OTHER_TAGS__';

function ensureRebalanceConfig(st) {
  const target = st || state;
  if (!target.rebalanceConfig || typeof target.rebalanceConfig !== 'object') {
    target.rebalanceConfig = {};
  }
  const c = target.rebalanceConfig;
  if (c.mode !== 'asset' && c.mode !== 'tag') c.mode = 'asset';
  if (c.calcMode !== 'deposit' && c.calcMode !== 'full') c.calcMode = 'deposit';
  if (typeof c.includeRealEstate !== 'boolean') c.includeRealEstate = false;
  if (c.tagScope !== 'all' && c.tagScope !== 'sec' && c.tagScope !== 'pen') c.tagScope = 'all';
  if (typeof c.extraCash !== 'number' || !Number.isFinite(c.extraCash) || c.extraCash < 0) c.extraCash = 2000000;
  // v38.01: 유동성(CMA) 목표 모드 ('pct' | 'fixed' | 'salary')
  if (c.cashTargetMode !== 'pct' && c.cashTargetMode !== 'fixed' && c.cashTargetMode !== 'salary') {
    c.cashTargetMode = 'salary';
  }
  if (typeof c.cashFixedAmount !== 'number' || !Number.isFinite(c.cashFixedAmount) || c.cashFixedAmount < 0) {
    c.cashFixedAmount = 15000000;
  }
  if (typeof c.cashSalaryPct !== 'number' || !Number.isFinite(c.cashSalaryPct) || c.cashSalaryPct < 0) {
    c.cashSalaryPct = 200;
  }
  if (!c.assetTargets || typeof c.assetTargets !== 'object') c.assetTargets = {};
  if (!c.tagTargetsByScope || typeof c.tagTargetsByScope !== 'object') {
    c.tagTargetsByScope = { all: {}, sec: {}, pen: {} };
    if (c.tagTargets && typeof c.tagTargets === 'object' && Object.keys(c.tagTargets).length) {
      c.tagTargetsByScope[c.tagScope] = JSON.parse(JSON.stringify(c.tagTargets));
    }
  }
  ['all', 'sec', 'pen'].forEach(sc => {
    if (!c.tagTargetsByScope[sc] || typeof c.tagTargetsByScope[sc] !== 'object') c.tagTargetsByScope[sc] = {};
  });
  if (!c.selectedTagsByScope || typeof c.selectedTagsByScope !== 'object') {
    c.selectedTagsByScope = { all: null, sec: null, pen: null };
  }
  if (typeof c.activeAssetScenario !== 'string') c.activeAssetScenario = '';
  if (!c.activeTagScenarioByScope || typeof c.activeTagScenarioByScope !== 'object') {
    c.activeTagScenarioByScope = { all: '', sec: '', pen: '' };
  }
  return c;
}

function rebEsc(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

const REB_PALETTE = ['#2563eb', '#7c3aed', '#0ea5e9', '#0d9488', '#f59e0b', '#e11d48', '#16a34a', '#db2777', '#ea580c', '#4f46e5'];

const REB_ASSET_SCENARIOS = [
  {
    id: 'age30_agg',
    label: '30대·공격형',
    desc: '주식·사적연금 성장자산 집중 (증권 60 · 사적연금 25 · 예적금 5 · 현금 5 · 대체 5 · 국민연금 참고 10%)',
    weights: { ast_sec: 60, ast_pen: 25, ast_dep: 5, ast_cash: 5, ast_etc: 5 },
    npsRefPct: 10
  },
  {
    id: 'age40_bal',
    label: '40대·균형형',
    desc: '성장과 안정의 균형 배분 (증권 45 · 사적연금 30 · 예적금 15 · 현금 5 · 대체 5 · 국민연금 참고 15%)',
    weights: { ast_sec: 45, ast_pen: 30, ast_dep: 15, ast_cash: 5, ast_etc: 5 },
    npsRefPct: 15
  },
  {
    id: 'age50_inc',
    label: '50대·안정형',
    desc: '은퇴 준비 · 연금·안전자산 강화 (증권 30 · 사적연금 35 · 예적금 25 · 현금 5 · 대체 5 · 국민연금 참고 20%)',
    weights: { ast_sec: 30, ast_pen: 35, ast_dep: 25, ast_cash: 5, ast_etc: 5 },
    npsRefPct: 20
  },
  {
    id: 'defensive',
    label: '방어형',
    desc: '하락장 대비 안전자산 강화 (증권 25 · 사적연금 20 · 예적금 35 · 현금 15 · 대체 5 · 국민연금 참고 15%)',
    weights: { ast_sec: 25, ast_pen: 20, ast_dep: 35, ast_cash: 15, ast_etc: 5 },
    npsRefPct: 15
  },
  {
    id: 'allweather',
    label: '올웨더 분산',
    desc: '전 자산군 분산 + 대체자산 10% (증권 40 · 사적연금 25 · 예적금 20 · 현금 5 · 대체 10 · 국민연금 참고 15%)',
    weights: { ast_sec: 40, ast_pen: 25, ast_dep: 20, ast_cash: 5, ast_etc: 10 },
    npsRefPct: 15
  }
];

const REB_TAG_SCENARIOS = [
  {
    id: 'tag_agg',
    label: '공격형 (성장중심)',
    desc: '성장/지수 70% · 배당 20% · 채권/현금 10% (보유 태그 자동 매핑)',
    buckets: { growth: 70, dividend: 20, safe: 10, etc: 0 }
  },
  {
    id: 'tag_bal',
    label: '균형형 (40대 추천)',
    desc: '성장/지수 45% · 배당 30% · 채권/현금 25% (보유 태그 자동 매핑)',
    buckets: { growth: 45, dividend: 30, safe: 25, etc: 0 }
  },
  {
    id: 'tag_div',
    label: '배당·인컴형',
    desc: '배당/월배당 55% · 채권/현금 25% · 성장 20% (보유 태그 자동 매핑)',
    buckets: { dividend: 55, safe: 25, growth: 20, etc: 0 }
  },
  {
    id: 'tag_def',
    label: '방어형 (채권·현금)',
    desc: '채권/현금 50% · 배당 30% · 성장 20% (보유 태그 자동 매핑)',
    buckets: { safe: 50, dividend: 30, growth: 20, etc: 0 }
  },
  {
    id: 'tag_equal',
    label: '균등 배분 (1/N)',
    desc: '표시된 모든 항목에 동일한 비중 배분',
    buckets: null
  }
];

function getLatestAfterTaxMonthlySalary() {
  const primaryUser = (state.users && state.users[0] && state.users[0].name) || '본인';
  const payrolls = Array.isArray(state.payrollRecords) ? state.payrollRecords : [];
  if (payrolls.length) {
    const byYM = new Map();
    payrolls.forEach(p => {
      if (!p || !p.payYM) return;
      if (p.user && p.user !== primaryUser) return;
      let net = Number(p.netPay) || 0;
      if (!(net > 0)) {
        const gross = Number(p.grossPay) || 0;
        const d = p.deductions || {};
        const dedSum = (Number(d.incomeTax) || 0) + (Number(d.localIncomeTax) || 0)
          + (Number(d.nationalPension) || 0) + (Number(d.healthInsurance) || 0)
          + (Number(d.longTermCare) || 0) + (Number(d.employmentInsurance) || 0)
          + (p.otherDeductions || []).reduce((s, o) => s + (Number(o.amount) || 0), 0);
        net = Math.max(0, gross - dedSum);
      }
      if (net > 0) byYM.set(p.payYM, (byYM.get(p.payYM) || 0) + Math.round(net));
    });
    if (byYM.size) {
      const latestYM = [...byYM.keys()].sort().pop();
      return { amount: byYM.get(latestYM), label: `급여 ${latestYM.replace('-', '.')} 실수령` };
    }
  }

  // Fallback 1: 최근 근로소득 입금 내역
  const incTxs = Array.isArray(state.incomeTransactions) ? state.incomeTransactions : [];
  const wageByYM = new Map();
  incTxs.forEach(tx => {
    if (!tx || !tx.date || tx.cat1 !== '근로소득') return;
    if (tx.user && tx.user !== primaryUser) return;
    const ym = tx.date.slice(0, 7);
    const amt = Math.round(Number(tx.amount) || 0);
    if (amt > 0) wageByYM.set(ym, (wageByYM.get(ym) || 0) + amt);
  });
  if (wageByYM.size) {
    const latestYM = [...wageByYM.keys()].sort().pop();
    return { amount: wageByYM.get(latestYM), label: `근로소득 ${latestYM.replace('-', '.')}` };
  }

  // Fallback 2: 계약연봉 히스토리 (세후 약 82% 추정)
  const salHist = state.salaryHistory && typeof state.salaryHistory === 'object' ? state.salaryHistory : {};
  const years = Object.keys(salHist).filter(y => Number(salHist[y] && salHist[y].contractSalary) > 0).sort();
  if (years.length) {
    const ly = years[years.length - 1];
    const estNet = Math.round((Number(salHist[ly].contractSalary) / 12) * 0.82);
    return { amount: estNet, label: `${ly} 계약연봉 추정 세후` };
  }

  return { amount: 4000000, label: '기본 추정 (급여 미등록)' };
}

function classifyTagBucket(tagKey) {
  if (tagKey === REB_OTHER_TAG_KEY || tagKey === '#미분류') return 'etc';
  if (/채권|국채|회사채|현금|예수금|파킹|CMA|MMF|예금|단기|달러|금현물|안전자산/i.test(tagKey)) return 'safe';
  if (/배당|인컴|리츠|REIT|커버드콜|고배당|월배당|분배/i.test(tagKey)) return 'dividend';
  return 'growth';
}

function applyAssetScenario(scenarioId, items, targetsMap, cashTargetMode) {
  const sc = REB_ASSET_SCENARIOS.find(s => s.id === scenarioId);
  if (!sc || !items.length) return;

  const isCashFixed = cashTargetMode === 'fixed' || cashTargetMode === 'salary';
  const editableItems = items.filter(it => !it.isLocked && !(isCashFixed && it.key === 'ast_cash'));
  if (!editableItems.length) return;

  const totalEditableCur = editableItems.reduce((s, it) => s + it.currentValue, 0);
  const reItem = editableItems.find(it => it.key === 'ast_re');
  let reFixedPct = 0;
  if (reItem && totalEditableCur > 0) {
    reFixedPct = Number(((reItem.currentValue / totalEditableCur) * 100).toFixed(1));
  }
  const remPct = Math.max(0, 100 - reFixedPct);
  const finItems = editableItems.filter(it => it.key !== 'ast_re');
  const rawSum = finItems.reduce((s, it) => s + (Number(sc.weights[it.key]) || 0), 0);

  let acc = 0;
  if (reItem) {
    targetsMap[reItem.key] = reFixedPct;
    acc += reFixedPct;
  }
  finItems.forEach((it, idx) => {
    if (idx === finItems.length - 1) {
      targetsMap[it.key] = Math.max(0, Number((100 - acc).toFixed(1)));
    } else {
      const w = rawSum > 0 ? ((Number(sc.weights[it.key]) || 0) / rawSum) * remPct : (remPct / finItems.length);
      const p = Number(w.toFixed(1));
      targetsMap[it.key] = p;
      acc += p;
    }
  });
}

function applyTagScenario(scenarioId, items, targetsMap) {
  const sc = REB_TAG_SCENARIOS.find(s => s.id === scenarioId);
  if (!sc || !items.length) return;

  if (!sc.buckets) {
    let acc = 0;
    items.forEach((it, idx) => {
      if (idx === items.length - 1) {
        targetsMap[it.key] = Math.max(0, Number((100 - acc).toFixed(1)));
      } else {
        const p = Number((100 / items.length).toFixed(1));
        targetsMap[it.key] = p;
        acc += p;
      }
    });
    return;
  }

  const grouped = { growth: [], dividend: [], safe: [], etc: [] };
  items.forEach(it => {
    grouped[classifyTagBucket(it.key)].push(it);
  });

  const coreBuckets = ['growth', 'dividend', 'safe'].filter(b => grouped[b].length > 0);
  const totalCur = items.reduce((s, it) => s + it.currentValue, 0);
  let etcTarget = 0;
  if (grouped.etc.length > 0) {
    if (coreBuckets.length === 0) {
      etcTarget = 100;
    } else {
      const etcCur = grouped.etc.reduce((s, it) => s + it.currentValue, 0);
      const etcCurPct = totalCur > 0 ? (etcCur / totalCur) * 100 : 5;
      etcTarget = Number(Math.min(15, Math.max(0, Math.round(etcCurPct / 5) * 5)).toFixed(1));
    }
  }

  const coreAvail = Math.max(0, 100 - etcTarget);
  const rawCoreSum = coreBuckets.reduce((s, b) => s + (sc.buckets[b] || 0), 0);

  const rawByKey = {};
  coreBuckets.forEach(b => {
    const bPct = rawCoreSum > 0 ? ((sc.buckets[b] || 0) / rawCoreSum) * coreAvail : (coreAvail / coreBuckets.length);
    const list = grouped[b];
    const bCurSum = list.reduce((s, it) => s + it.currentValue, 0);
    list.forEach(it => {
      const share = bCurSum > 0 ? (it.currentValue / bCurSum) : (1 / list.length);
      rawByKey[it.key] = bPct * share;
    });
  });
  if (grouped.etc.length > 0) {
    const etcCurSum = grouped.etc.reduce((s, it) => s + it.currentValue, 0);
    grouped.etc.forEach(it => {
      const share = etcCurSum > 0 ? (it.currentValue / etcCurSum) : (1 / grouped.etc.length);
      rawByKey[it.key] = etcTarget * share;
    });
  }

  let acc = 0;
  items.forEach((it, idx) => {
    if (idx === items.length - 1) {
      targetsMap[it.key] = Math.max(0, Number((100 - acc).toFixed(1)));
    } else {
      const p = Number((rawByKey[it.key] || 0).toFixed(1));
      targetsMap[it.key] = p;
      acc += p;
    }
  });
}

function collectRebalanceAssetItems(includeRealEstate, activeScenarioId) {
  const y = Number(state.currentYear) || new Date().getFullYear();
  const m = Number(state.currentMonth) || (new Date().getMonth() + 1);
  const cats = state.categories && Array.isArray(state.categories.asset) ? state.categories.asset : [];
  const getVal = (catId) => {
    const cat = cats.find(c => c && c.id === catId);
    return cat && typeof getCatValue === 'function' ? Math.max(0, Math.round(Number(getCatValue(cat, y, m)) || 0)) : 0;
  };

  // v38.01: 국민연금을 사적연금(연금저축/IRP)과 별도 비유동 잠금 행으로 분리
  const penGroup = (state.assetDetails || []).find(g => g && g.catId === 'ast_pen');
  let npsVal = Math.max(0, Math.round(Number(penGroup && penGroup.nationalPensionTotal) || 0));
  if (!(npsVal > 0) && typeof computeNationalPensionTotalAsOf === 'function') {
    npsVal = Math.max(0, Math.round(Number(computeNationalPensionTotalAsOf(ymKey(y, m))) || 0));
  }
  const penTotal = getVal('ast_pen');
  const privatePenVal = Math.max(0, penTotal - npsVal);

  const defs = [
    { key: 'ast_sec', name: '증권 (주식/ETF)', color: '#2563eb', currentValue: getVal('ast_sec') },
    { key: 'ast_pen', name: '사적연금 (연금저축/IRP)', color: '#7c3aed', currentValue: privatePenVal },
    { key: 'ast_dep', name: '예적금', color: '#0ea5e9', currentValue: getVal('ast_dep') },
    { key: 'ast_cash', name: '유동성 (입출금/CMA)', color: '#0d9488', currentValue: getVal('ast_cash') },
    { key: 'ast_etc', name: '대체/기타자산', color: '#f59e0b', currentValue: getVal('ast_etc') }
  ];
  if (includeRealEstate) {
    defs.push({ key: 'ast_re', name: '부동산', color: '#64748b', currentValue: getVal('ast_re') });
  }

  const out = defs.filter(x => x.currentValue > 0 || x.key === 'ast_sec' || x.key === 'ast_pen' || x.key === 'ast_cash');

  if (npsVal > 0) {
    const scObj = REB_ASSET_SCENARIOS.find(s => s.id === activeScenarioId) || null;
    const refPct = scObj ? scObj.npsRefPct : 15;
    out.push({
      key: 'ast_nps',
      name: '국민연금 (비유동)',
      subDesc: '매매불가 · 리밸런싱 배분 제외 (참고 비중 비교)',
      color: '#94a3b8',
      currentValue: npsVal,
      isLocked: true,
      refTargetPct: refPct
    });
  }
  return out;
}

function collectRebalanceTagData(tagScope) {
  const groups = (state.assetDetails || []).filter(g => {
    if (!g) return false;
    if (tagScope === 'sec') return g.catId === 'ast_sec';
    if (tagScope === 'pen') return g.catId === 'ast_pen';
    return g.catId === 'ast_sec' || g.catId === 'ast_pen';
  });

  const holdings = [];
  const tagExposureMap = new Map();
  let cashSum = 0;
  let totalPortfolioVal = 0;

  groups.forEach(g => {
    const meta = g.accountMeta || {};
    Object.entries(meta).forEach(([k, info]) => {
      if (!info) return;
      const acctNm = k.includes('|') ? k.split('|').slice(1).join('|') : k;
      if (g.catId === 'ast_sec' && (typeof isCmaSecuritiesAccount === 'function' ? isCmaSecuritiesAccount(acctNm, g.catId) : /CMA/i.test(acctNm))) return;
      const c = Number(info.cash) || 0;
      if (c > 0) cashSum += c;
    });
    (g.items || []).forEach(it => {
      if (!it || it.isDisposed) return;
      const qty = Number(it.qty) || 0;
      const price = Number(it.currentPrice) || Number(it.curPrice) || Number(it.avgPrice) || 0;
      const val = Math.max(0, Math.round(
        Number(it.evalAmt) || Number(it.currentValue) || (qty * price) || 0
      ));
      if (!(val > 0)) return;
      const rawTags = Array.isArray(it.tags) ? it.tags.map(t => String(t || '').trim()).filter(Boolean) : [];
      const uniqTags = rawTags.length ? [...new Set(rawTags)] : ['#미분류'];
      holdings.push({ value: val, tags: uniqTags });
      totalPortfolioVal += val;
      uniqTags.forEach(tk => {
        tagExposureMap.set(tk, (tagExposureMap.get(tk) || 0) + val);
      });
    });
  });

  if (cashSum > 0) {
    const cVal = Math.round(cashSum);
    holdings.push({ value: cVal, tags: ['#현금(예수금)'] });
    totalPortfolioVal += cVal;
    tagExposureMap.set('#현금(예수금)', (tagExposureMap.get('#현금(예수금)') || 0) + cVal);
  }

  const allTagItems = [...tagExposureMap.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([k, val], idx) => ({
      key: k,
      name: k,
      color: REB_PALETTE[idx % REB_PALETTE.length],
      currentValue: val
    }));

  return { holdings, allTagItems, totalPortfolioVal };
}

function buildSelectedTagItems(holdings, allTagItems, selectedTagKeys) {
  const selSet = new Set(selectedTagKeys || []);
  const colorByKey = new Map(allTagItems.map(it => [it.key, it.color]));
  const allocMap = new Map();
  (selectedTagKeys || []).forEach(k => allocMap.set(k, 0));

  let otherSum = 0;
  let splitCount = 0;
  const otherTagSet = new Set();

  (holdings || []).forEach(h => {
    const matched = h.tags.filter(t => selSet.has(t));
    if (matched.length === 1) {
      allocMap.set(matched[0], (allocMap.get(matched[0]) || 0) + h.value);
    } else if (matched.length > 1) {
      splitCount += 1;
      const base = Math.floor(h.value / matched.length);
      const rem = h.value - base * matched.length;
      matched.forEach((tk, idx) => {
        allocMap.set(tk, (allocMap.get(tk) || 0) + base + (idx < rem ? 1 : 0));
      });
    } else {
      otherSum += h.value;
      h.tags.forEach(tk => otherTagSet.add(tk));
    }
  });

  const selected = allTagItems
    .filter(it => selSet.has(it.key))
    .map(it => ({
      key: it.key,
      name: it.name,
      color: colorByKey.get(it.key) || '#2563eb',
      currentValue: allocMap.get(it.key) || 0
    }))
    .sort((a, b) => b.currentValue - a.currentValue);

  if (otherSum > 0) {
    const otherTagList = [...otherTagSet];
    const previewNames = otherTagList.slice(0, 3).join(', ') + (otherTagList.length > 3 ? ` 외 ${otherTagList.length - 3}개` : '');
    selected.push({
      key: REB_OTHER_TAG_KEY,
      name: `기타 (${otherTagList.length}개 태그)`,
      subDesc: previewNames,
      color: '#64748b',
      currentValue: otherSum
    });
  }

  return { items: selected, splitCount };
}

function computeRebalancePlan(items, targetsMap, calcMode, extraCash, cashFixedGoalAmt = null) {
  const totalCur = items.reduce((s, it) => s + it.currentValue, 0);
  const addCash = Math.max(0, Math.round(Number(extraCash) || 0));
  const totalAfter = totalCur + addCash;

  const isCashFixed = cashFixedGoalAmt !== null && Number.isFinite(cashFixedGoalAmt) && cashFixedGoalAmt >= 0;
  const lockedCurSum = items.filter(it => it.isLocked).reduce((s, it) => s + it.currentValue, 0);
  const tradeableAfter = Math.max(0, totalAfter - lockedCurSum);
  const hasCashRow = items.some(it => it.key === 'ast_cash');
  const effCashGoal = (isCashFixed && hasCashRow) ? Math.min(tradeableAfter, Math.round(cashFixedGoalAmt)) : 0;
  const pctPoolAfter = Math.max(0, tradeableAfter - (isCashFixed && hasCashRow ? effCashGoal : 0));

  const pctItems = items.filter(it => !it.isLocked && !(isCashFixed && it.key === 'ast_cash'));
  const targetSum = pctItems.reduce((s, it) => s + Math.max(0, Number(targetsMap[it.key]) || 0), 0);

  const rows = items.map(it => {
    const curPct = totalCur > 0 ? (it.currentValue / totalCur) * 100 : 0;
    if (it.isLocked) {
      const refPct = Number(it.refTargetPct) || 0;
      const afterPct = totalAfter > 0 ? (it.currentValue / totalAfter) * 100 : 0;
      return {
        ...it,
        curPct,
        tgtPct: refPct,
        overallTgtPct: refPct,
        barTgtPct: afterPct,
        idealAfterAmt: it.currentValue,
        rawDiff: 0,
        actionAmt: 0,
        afterAmt: it.currentValue,
        afterPct
      };
    }

    if (isCashFixed && it.key === 'ast_cash') {
      const overallPct = totalAfter > 0 ? (effCashGoal / totalAfter) * 100 : 0;
      return {
        ...it,
        isCashFixedRow: true,
        fixedGoalAmt: effCashGoal,
        curPct,
        tgtPct: overallPct,
        overallTgtPct: overallPct,
        barTgtPct: overallPct,
        idealAfterAmt: effCashGoal,
        rawDiff: effCashGoal - it.currentValue,
        actionAmt: 0,
        afterAmt: it.currentValue,
        afterPct: curPct
      };
    }

    const tgtPct = Math.max(0, Number(targetsMap[it.key]) || 0);
    const normW = targetSum > 0 ? (tgtPct / targetSum) : 0;
    const idealAfterAmt = Math.round(pctPoolAfter * normW);
    const overallPct = totalAfter > 0 ? (idealAfterAmt / totalAfter) * 100 : 0;
    return {
      ...it,
      curPct,
      tgtPct,
      overallTgtPct: overallPct,
      barTgtPct: overallPct,
      idealAfterAmt,
      rawDiff: idealAfterAmt - it.currentValue,
      actionAmt: 0,
      afterAmt: it.currentValue,
      afterPct: curPct
    };
  });

  if (calcMode === 'full') {
    rows.forEach(r => {
      if (r.isLocked) return;
      r.actionAmt = r.rawDiff;
      r.afterAmt = Math.max(0, r.currentValue + r.actionAmt);
      r.afterPct = totalAfter > 0 ? (r.afterAmt / totalAfter) * 100 : 0;
    });
  } else {
    const posDeficits = rows.map(r => r.isLocked ? 0 : Math.max(0, r.rawDiff));
    const sumDef = posDeficits.reduce((s, v) => s + v, 0);
    let allocated = 0;
    rows.forEach((r, idx) => {
      if (r.isLocked) {
        r.actionAmt = 0;
        return;
      }
      if (addCash > 0 && sumDef > 0 && posDeficits[idx] > 0) {
        const share = Math.round((addCash * posDeficits[idx]) / sumDef);
        r.actionAmt = share;
        allocated += share;
      } else {
        r.actionAmt = 0;
      }
    });
    if (addCash > 0 && sumDef > 0 && allocated !== addCash) {
      let maxIdx = -1, maxDef = -1;
      posDeficits.forEach((d, idx) => { if (d > maxDef) { maxDef = d; maxIdx = idx; } });
      if (maxIdx >= 0) rows[maxIdx].actionAmt = Math.max(0, rows[maxIdx].actionAmt + (addCash - allocated));
    }
    rows.forEach(r => {
      if (r.isLocked) return;
      r.afterAmt = r.currentValue + r.actionAmt;
      r.afterPct = totalAfter > 0 ? (r.afterAmt / totalAfter) * 100 : 0;
    });
  }

  return { rows, totalCur, totalAfter, addCash, targetSum, lockedCurSum, effCashGoal, isCashFixed };
}

function initTargetsFromCurrent(items, targetsMap, cashTargetMode = 'pct') {
  const isCashFixed = cashTargetMode === 'fixed' || cashTargetMode === 'salary';
  const editable = items.filter(it => !it.isLocked && !(isCashFixed && it.key === 'ast_cash'));
  const tot = editable.reduce((s, it) => s + it.currentValue, 0);
  if (tot <= 0) return;
  let sum = 0;
  editable.forEach((it, idx) => {
    if (idx === editable.length - 1) {
      targetsMap[it.key] = Math.max(0, Number((100 - sum).toFixed(1)));
    } else {
      const p = Number(((it.currentValue / tot) * 100).toFixed(1));
      targetsMap[it.key] = p;
      sum += p;
    }
  });
}

function renderRebalanceTab() {
  const container = document.getElementById('rebalanceAnalysisContainer');
  if (!container) return;
  const cfg = ensureRebalanceConfig(state);

  let items = [];
  let allTagItems = [];
  let tagHoldings = [];
  let totalPortfolioValForTags = 0;
  let splitHoldingCount = 0;
  let selectedTagKeys = [];
  let targetsMap = cfg.assetTargets;
  let cashFixedGoalAmt = null;
  let salaryInfo = null;

  if (cfg.mode === 'tag') {
    const tagData = collectRebalanceTagData(cfg.tagScope);
    tagHoldings = tagData.holdings;
    allTagItems = tagData.allTagItems;
    totalPortfolioValForTags = tagData.totalPortfolioVal;
    targetsMap = cfg.tagTargetsByScope[cfg.tagScope];
    const validKeySet = new Set(allTagItems.map(x => x.key));

    if (!Array.isArray(cfg.selectedTagsByScope[cfg.tagScope])) {
      const realTags = allTagItems.filter(x => x.key !== '#미분류');
      const pickSrc = realTags.length >= 4 ? realTags : allTagItems;
      cfg.selectedTagsByScope[cfg.tagScope] = pickSrc.slice(0, 4).map(x => x.key);
    } else {
      cfg.selectedTagsByScope[cfg.tagScope] = cfg.selectedTagsByScope[cfg.tagScope].filter(k => validKeySet.has(k));
    }
    selectedTagKeys = cfg.selectedTagsByScope[cfg.tagScope];
    const built = buildSelectedTagItems(tagHoldings, allTagItems, selectedTagKeys);
    items = built.items;
    splitHoldingCount = built.splitCount;
  } else {
    items = collectRebalanceAssetItems(cfg.includeRealEstate, cfg.activeAssetScenario);
    targetsMap = cfg.assetTargets;
    salaryInfo = getLatestAfterTaxMonthlySalary();
    if (cfg.cashTargetMode === 'fixed') {
      cashFixedGoalAmt = Math.max(0, Math.round(Number(cfg.cashFixedAmount) || 0));
    } else if (cfg.cashTargetMode === 'salary') {
      cashFixedGoalAmt = Math.max(0, Math.round(salaryInfo.amount * ((Number(cfg.cashSalaryPct) || 0) / 100)));
    }
  }

  const effCashMode = cfg.mode === 'asset' ? cfg.cashTargetMode : 'pct';
  const isCashFixed = effCashMode === 'fixed' || effCashMode === 'salary';
  const editableItems = items.filter(it => !it.isLocked && !(isCashFixed && it.key === 'ast_cash'));
  const hasAnyTarget = editableItems.some(it => Number(targetsMap[it.key]) > 0);
  if (!hasAnyTarget && editableItems.length) {
    initTargetsFromCurrent(items, targetsMap, effCashMode);
  }

  const plan = computeRebalancePlan(items, targetsMap, cfg.calcMode, cfg.extraCash, cashFixedGoalAmt);
  const sumDiff = Number((100 - plan.targetSum).toFixed(1));
  const isSumOk = Math.abs(sumDiff) < 0.11;
  const hasSpecialLock = plan.lockedCurSum > 0 || plan.isCashFixed;
  const sumLabelPrefix = hasSpecialLock ? '투자비중 합계' : '목표 합계';
  const sumBadgeHtml = isSumOk
    ? `<span class="cat-level-pill" style="color:var(--col-income);">${sumLabelPrefix} 100% ✓</span>`
    : `<span class="cat-level-pill" style="color:var(--col-expense);">${sumLabelPrefix} ${plan.targetSum.toFixed(1)}% (${sumDiff > 0 ? `${sumDiff}% 부족` : `${Math.abs(sumDiff)}% 초과`})</span>`;

  const totalBuy = plan.rows.reduce((s, r) => s + (r.actionAmt > 0 ? r.actionAmt : 0), 0);
  const totalSell = plan.rows.reduce((s, r) => s + (r.actionAmt < 0 ? Math.abs(r.actionAmt) : 0), 0);

  const activeScenarioId = cfg.mode === 'tag'
    ? (cfg.activeTagScenarioByScope[cfg.tagScope] || '')
    : (cfg.activeAssetScenario || '');
  const scenarioList = cfg.mode === 'tag' ? REB_TAG_SCENARIOS : REB_ASSET_SCENARIOS;
  const activeScenarioObj = scenarioList.find(s => s.id === activeScenarioId) || null;

  const scenarioBtnsHtml = scenarioList.map(sc => `
    <button type="button" class="btn-mini ${activeScenarioId === sc.id ? 'accent' : ''}" data-reb-scenario="${sc.id}" title="${rebEsc(sc.desc)}">${rebEsc(sc.label)}</button>
  `).join('');

  // v38.01: 유동성(CMA) 목표 3단 토글 패널 (자산군별 모드 전용)
  const cashModePanelHtml = cfg.mode === 'asset' ? `
    <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; padding-top:8px; border-top:1px dashed var(--border);">
      <div style="display:inline-flex; align-items:center; gap:6px; flex-wrap:wrap;">
        <span style="font-size:11.5px; font-weight:800; color:var(--text-sub);">💧 유동성(CMA) 목표</span>
        <div style="display:inline-flex; gap:3px; background:var(--surface-2); padding:2px; border-radius:7px; border:1px solid var(--border);">
          <button type="button" class="btn-mini ${cfg.cashTargetMode === 'pct' ? 'accent' : ''}" data-reb-cash-mode="pct" style="padding:2px 7px; font-size:10.5px;">비율(%)</button>
          <button type="button" class="btn-mini ${cfg.cashTargetMode === 'fixed' ? 'accent' : ''}" data-reb-cash-mode="fixed" style="padding:2px 7px; font-size:10.5px;">고정금액</button>
          <button type="button" class="btn-mini ${cfg.cashTargetMode === 'salary' ? 'accent' : ''}" data-reb-cash-mode="salary" style="padding:2px 7px; font-size:10.5px;">세후 월급여 %</button>
        </div>
      </div>
      ${cfg.cashTargetMode === 'fixed' ? `
        <div style="display:inline-flex; align-items:center; gap:5px; flex-wrap:wrap; font-size:11.5px; font-weight:700;">
          <input type="text" inputmode="numeric" id="rebCashFixedInp" value="${fmtNum(cfg.cashFixedAmount)}" style="width:110px; padding:3px 7px; text-align:right; border:1px solid var(--border); border-radius:6px; background:var(--surface); color:var(--text); font-weight:800;" />
          <span>원</span>
          <button type="button" class="btn-mini" data-reb-cash-fixed-set="5000000">500만</button>
          <button type="button" class="btn-mini" data-reb-cash-fixed-set="10000000">1,000만</button>
          <button type="button" class="btn-mini" data-reb-cash-fixed-set="15000000">1,500만</button>
          <button type="button" class="btn-mini" data-reb-cash-fixed-set="20000000">2,000만</button>
        </div>
      ` : (cfg.cashTargetMode === 'salary' ? `
        <div style="display:inline-flex; align-items:center; gap:5px; flex-wrap:wrap; font-size:11.5px; font-weight:700;">
          <input type="number" step="50" min="0" max="1200" id="rebCashSalPctInp" value="${cfg.cashSalaryPct}" style="width:64px; padding:3px 6px; text-align:right; border:1px solid var(--border); border-radius:6px; background:var(--surface); color:var(--text); font-weight:800;" />
          <span>%</span>
          <button type="button" class="btn-mini" data-reb-cash-sal-set="100">100%</button>
          <button type="button" class="btn-mini" data-reb-cash-sal-set="200">200%</button>
          <button type="button" class="btn-mini" data-reb-cash-sal-set="300">300%</button>
          <button type="button" class="btn-mini" data-reb-cash-sal-set="600">600%</button>
          <span style="font-size:11px; color:var(--col-teal); font-weight:800;">= ${fmtNum(cashFixedGoalAmt)}원 <span style="font-weight:600; color:var(--text-muted);">(${rebEsc(salaryInfo.label)} ${fmtCompact(salaryInfo.amount)})</span></span>
        </div>
      ` : `<span style="font-size:11px; color:var(--text-muted);">유동성(CMA)을 아래 표에서 비율(%)로 직접 설정합니다.</span>`)}
    </div>
  ` : '';

  // Tag selector panel (only in tag mode)
  const totalAllTagVal = totalPortfolioValForTags;
  const selTagSet = new Set(selectedTagKeys);
  const splitHintHtml = splitHoldingCount > 0 ? ` · <span style="color:var(--col-teal);">겹친 태그 ${splitHoldingCount}종목 1/N 균등분할</span>` : '';
  const tagPickerHtml = cfg.mode === 'tag' && allTagItems.length ? `
    <div style="display:flex; flex-direction:column; gap:6px; padding-top:8px; border-top:1px dashed var(--border);">
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px;">
        <span style="font-size:11.5px; font-weight:800; color:var(--text-sub);">🏷️ 핵심 태그 선택 <span style="font-weight:600; color:var(--text-muted);">(전체 ${allTagItems.length}개 중 ${selectedTagKeys.length}개 선택 · 미선택은 '기타' 통합${splitHintHtml})</span></span>
        <div style="display:inline-flex; gap:4px;">
          <button type="button" class="btn-mini" data-reb-tag-quick="top4">상위 4개</button>
          <button type="button" class="btn-mini" data-reb-tag-quick="top6">상위 6개</button>
          <button type="button" class="btn-mini" data-reb-tag-quick="all">전체</button>
        </div>
      </div>
      <div style="display:flex; flex-wrap:wrap; gap:5px;">
        ${allTagItems.map(it => {
          const isOn = selTagSet.has(it.key);
          const pct = totalAllTagVal > 0 ? ((it.currentValue / totalAllTagVal) * 100).toFixed(1) : '0.0';
          return `<button type="button" class="btn-mini ${isOn ? 'accent' : ''}" data-reb-tag-toggle="${rebEsc(it.key)}" style="padding:3px 8px; font-size:11px; ${isOn ? '' : 'opacity:0.68;'}" title="${rebEsc(it.name)} (${fmtNum(it.currentValue)}원 · ${pct}%)">${isOn ? '✓ ' : ''}${rebEsc(it.name)} <span style="opacity:0.8; font-size:10px;">${pct}%</span></button>`;
        }).join('')}
      </div>
    </div>
  ` : '';

  const rowsHtml = plan.rows.length
    ? plan.rows.map(r => {
        const gapPct = r.curPct - r.overallTgtPct;
        const gapTxt = `${gapPct >= 0 ? '+' : ''}${gapPct.toFixed(1)}%p`;
        const gapCol = Math.abs(gapPct) < 1 ? 'var(--text-muted)' : (gapPct > 0 ? 'var(--col-expense)' : 'var(--col-asset)');

        let targetCellHtml = '';
        if (r.isLocked) {
          targetCellHtml = `
            <div style="display:inline-flex; flex-direction:column; align-items:center; gap:1px;">
              <span class="cat-mgr-count" style="color:var(--text-muted); border-color:var(--border);">🔒 참고 ${r.tgtPct.toFixed(1)}%</span>
            </div>
          `;
        } else if (r.isCashFixedRow) {
          targetCellHtml = `
            <div style="display:inline-flex; flex-direction:column; align-items:center; gap:1px;">
              <span class="cat-mgr-count" style="color:var(--col-teal); border-color:var(--col-teal);">고정 ${fmtCompact(r.fixedGoalAmt)}원</span>
              <span style="font-size:10px; color:var(--text-muted);">전체 ${r.overallTgtPct.toFixed(1)}%</span>
            </div>
          `;
        } else {
          targetCellHtml = `
            <div style="display:inline-flex; flex-direction:column; align-items:center; gap:1px;">
              <div style="display:inline-flex; align-items:center; gap:3px;">
                <input type="number" step="0.5" min="0" max="100" data-reb-target="${rebEsc(r.key)}" value="${Number(r.tgtPct) || 0}" style="width:58px; padding:3px 5px; text-align:right; border:1px solid var(--border); border-radius:6px; background:var(--surface); color:var(--text); font-weight:700;" />
                <span style="font-size:11px; color:var(--text-muted);">%</span>
              </div>
              ${hasSpecialLock ? `<span style="font-size:10px; color:var(--text-muted);">전체 ${r.overallTgtPct.toFixed(1)}%</span>` : ''}
            </div>
          `;
        }

        let actionBadge = `<span style="color:var(--text-muted); font-weight:700;">유지</span>`;
        if (r.isLocked) {
          actionBadge = `<span style="color:var(--text-muted); font-weight:700; font-size:11.5px;">🔒 매매불가 (고정)</span>`;
        } else if (r.actionAmt > 0) {
          actionBadge = `<strong style="color:var(--col-income);">+${fmtNum(r.actionAmt)}원 매수</strong>`;
        } else if (r.actionAmt < 0) {
          actionBadge = `<strong style="color:var(--col-expense);">-${fmtNum(Math.abs(r.actionAmt))}원 매도</strong>`;
        }

        const rowStyle = r.isLocked ? ' style="background:rgba(148,163,184,0.06);"' : '';
        return `
          <tr${rowStyle}>
            <td class="td-main" style="text-align:left;">
              <div style="display:flex; align-items:center; gap:6px;">
                <span style="width:9px; height:9px; border-radius:999px; background:${r.color}; flex-shrink:0;"></span>
                <div>
                  <div>${rebEsc(r.name)}</div>
                  ${r.subDesc ? `<div style="font-size:10px; font-weight:600; color:var(--text-muted); margin-top:1px;">${rebEsc(r.subDesc)}</div>` : ''}
                </div>
              </div>
            </td>
            <td style="text-align:right; font-variant-numeric:tabular-nums;">${fmtNum(r.currentValue)}원</td>
            <td style="text-align:right; font-weight:700;">${r.curPct.toFixed(1)}%</td>
            <td style="text-align:center;">${targetCellHtml}</td>
            <td style="text-align:right; color:${gapCol}; font-weight:700;">${gapTxt}</td>
            <td style="text-align:right; font-variant-numeric:tabular-nums;">${actionBadge}</td>
            <td style="text-align:right; font-weight:700; color:var(--col-teal);">${r.afterPct.toFixed(1)}%</td>
          </tr>
        `;
      }).join('')
    : `<tr><td colspan="7" style="text-align:center; padding:18px; color:var(--text-muted);">표시할 보유 자산 데이터가 없습니다.</td></tr>`;

  const buildBarHtml = (valKey) => plan.rows.map(r => {
    const w = valKey === 'cur' ? r.curPct : r.barTgtPct;
    if (w < 0.5) return '';
    return `<div style="width:${w.toFixed(2)}%; background:${r.color}; height:100%;" title="${rebEsc(r.name)} ${w.toFixed(1)}%"></div>`;
  }).join('');

  container.innerHTML = `
    <div style="display:flex; flex-direction:column; gap:12px;">
      <!-- 상단 요약 KPI -->
      <div class="kpi-grid">
        <div class="kpi-card" style="--kpi-accent: var(--col-asset);">
          <div class="kpi-label">현재 평가액 (${cfg.mode === 'tag' ? '증권·연금 태그 기준' : (cfg.includeRealEstate ? '부동산 포함' : '금융자산 기준')})</div>
          <div class="kpi-val-row">
            <div class="kpi-val" style="color:var(--col-asset);">${fmtNum(plan.totalCur)}원</div>
            <div class="kpi-sub">${plan.lockedCurSum > 0 ? `운용가능 ${fmtCompact(plan.totalCur - plan.lockedCurSum)} · 국민연금 ${fmtCompact(plan.lockedCurSum)}` : `${plan.rows.length}개 항목`}</div>
          </div>
        </div>
        <div class="kpi-card" style="--kpi-accent: var(--col-teal);">
          <div class="kpi-label">${cfg.calcMode === 'deposit' ? '여윳돈 투입 후 총액' : '리밸런싱 후 총액'}</div>
          <div class="kpi-val-row">
            <div class="kpi-val" style="color:var(--col-teal);">${fmtNum(plan.totalAfter)}원</div>
            <div class="kpi-sub">추가투입 +${fmtNum(plan.addCash)}원</div>
          </div>
        </div>
        <div class="kpi-card" style="--kpi-accent: var(--col-income);">
          <div class="kpi-label">권장 실행 요약 (${cfg.calcMode === 'deposit' ? '매도 없음' : '전체 조정'})</div>
          <div class="kpi-val-row">
            <div class="kpi-val" style="color:var(--col-income);">매수 +${fmtCompact(totalBuy)}원</div>
            <div class="kpi-sub">${totalSell > 0 ? `매도 -${fmtCompact(totalSell)}원` : '세금·수수료 부담 없음'}</div>
          </div>
        </div>
      </div>

      <!-- 컨트롤 패널 -->
      <div class="tax-card">
        <div style="padding:12px 14px; display:flex; flex-direction:column; gap:10px;">
          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
            <div style="display:inline-flex; gap:4px; background:var(--surface-2); padding:3px; border-radius:8px; border:1px solid var(--border);">
              <button type="button" class="btn-mini ${cfg.mode === 'asset' ? 'accent' : ''}" data-reb-mode="asset">자산군별</button>
              <button type="button" class="btn-mini ${cfg.mode === 'tag' ? 'accent' : ''}" data-reb-mode="tag">종목 태그별</button>
            </div>
            <div style="display:inline-flex; gap:4px; background:var(--surface-2); padding:3px; border-radius:8px; border:1px solid var(--border);">
              <button type="button" class="btn-mini ${cfg.calcMode === 'deposit' ? 'accent' : ''}" data-reb-calc="deposit">여윳돈 추가 투입</button>
              <button type="button" class="btn-mini ${cfg.calcMode === 'full' ? 'accent' : ''}" data-reb-calc="full">전체 매수/매도</button>
            </div>
            ${cfg.mode === 'asset'
              ? `<label style="display:inline-flex; align-items:center; gap:5px; font-size:11.5px; font-weight:700; cursor:pointer;">
                   <input type="checkbox" id="rebIncludeReChk" ${cfg.includeRealEstate ? 'checked' : ''} /> 부동산 포함
                 </label>`
              : `<div style="display:inline-flex; gap:4px;">
                   <button type="button" class="btn-mini ${cfg.tagScope === 'all' ? 'accent' : ''}" data-reb-scope="all">증권+연금</button>
                   <button type="button" class="btn-mini ${cfg.tagScope === 'sec' ? 'accent' : ''}" data-reb-scope="sec">증권만</button>
                   <button type="button" class="btn-mini ${cfg.tagScope === 'pen' ? 'accent' : ''}" data-reb-scope="pen">연금만</button>
                 </div>`
            }
          </div>

          <!-- 목표비중 시나리오 프리셋 -->
          <div style="display:flex; flex-direction:column; gap:5px; padding-top:8px; border-top:1px dashed var(--border);">
            <div style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:6px;">
              <div style="display:inline-flex; align-items:center; gap:5px; flex-wrap:wrap;">
                <span style="font-size:11.5px; font-weight:800; color:var(--text-sub);">🎯 추천 시나리오</span>
                ${scenarioBtnsHtml}
              </div>
              ${activeScenarioObj ? `<span style="font-size:10.5px; color:var(--col-teal); font-weight:700;">${rebEsc(activeScenarioObj.desc)}</span>` : ''}
            </div>
          </div>

          ${cashModePanelHtml}
          ${tagPickerHtml}

          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; padding-top:8px; border-top:1px dashed var(--border);">
            <div style="display:inline-flex; align-items:center; gap:6px; flex-wrap:wrap; font-size:12px; font-weight:700;">
              <span>💰 추가 투입 여윳돈</span>
              <input type="text" inputmode="numeric" id="rebExtraCashInp" value="${fmtNum(cfg.extraCash)}" style="width:120px; padding:4px 8px; text-align:right; border:1px solid var(--border); border-radius:6px; background:var(--surface); color:var(--text); font-weight:800;" />
              <span>원</span>
              <button type="button" class="btn-mini" data-reb-add-cash="500000">+50만</button>
              <button type="button" class="btn-mini" data-reb-add-cash="1000000">+100만</button>
              <button type="button" class="btn-mini" data-reb-add-cash="5000000">+500만</button>
              <button type="button" class="btn-mini" id="rebClearCashBtn">0원</button>
            </div>
            <div style="display:inline-flex; align-items:center; gap:6px; flex-wrap:wrap;">
              ${sumBadgeHtml}
              <button type="button" class="btn-mini" id="rebResetToCurBtn">현재비중 복사</button>
              <button type="button" class="btn-mini accent" id="rebNormalize100Btn">100% 자동맞춤</button>
            </div>
          </div>

          <!-- 현재 vs 목표 비중 비교 바 -->
          <div style="display:flex; flex-direction:column; gap:5px; padding-top:4px;">
            <div style="display:flex; align-items:center; gap:8px; font-size:11px; font-weight:700; color:var(--text-muted);">
              <span style="width:52px;">현재 비중</span>
              <div style="flex:1; height:10px; border-radius:999px; overflow:hidden; display:flex; background:var(--surface-2);">${buildBarHtml('cur')}</div>
            </div>
            <div style="display:flex; align-items:center; gap:8px; font-size:11px; font-weight:700; color:var(--text-muted);">
              <span style="width:52px;">목표 비중</span>
              <div style="flex:1; height:10px; border-radius:999px; overflow:hidden; display:flex; background:var(--surface-2);">${buildBarHtml('tgt')}</div>
            </div>
          </div>
        </div>
      </div>

      <!-- 리밸런싱 상세 테이블 -->
      <div class="tax-card">
        <div class="detail-table-wrap" style="border-radius:10px;">
          <table class="detail-table" style="min-width:580px;">
            <thead>
              <tr>
                <th style="text-align:left;">항목</th>
                <th style="text-align:right;">현재 평가액</th>
                <th style="text-align:right;">현재 비중</th>
                <th style="text-align:center;">목표 비중 (%)</th>
                <th style="text-align:right;">괴리</th>
                <th style="text-align:right;">권장 매수 / 매도</th>
                <th style="text-align:right;">실행 후 비중</th>
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>
        </div>
      </div>
    </div>
  `;

  // Event bindings
  container.querySelectorAll('[data-reb-mode]').forEach(btn => {
    btn.addEventListener('click', () => {
      cfg.mode = btn.dataset.rebMode;
      saveState();
      renderRebalanceTab();
    });
  });
  container.querySelectorAll('[data-reb-calc]').forEach(btn => {
    btn.addEventListener('click', () => {
      cfg.calcMode = btn.dataset.rebCalc;
      saveState();
      renderRebalanceTab();
    });
  });
  container.querySelectorAll('[data-reb-scope]').forEach(btn => {
    btn.addEventListener('click', () => {
      cfg.tagScope = btn.dataset.rebScope;
      saveState();
      renderRebalanceTab();
    });
  });
  container.querySelectorAll('[data-reb-cash-mode]').forEach(btn => {
    btn.addEventListener('click', () => {
      const nextM = btn.dataset.rebCashMode;
      if (cfg.cashTargetMode === nextM) return;
      cfg.cashTargetMode = nextM;
      if (cfg.activeAssetScenario) {
        applyAssetScenario(cfg.activeAssetScenario, items, cfg.assetTargets, cfg.cashTargetMode);
      } else {
        // Re-normalize editable targets to 100% smoothly
        const nextEditable = items.filter(it => !it.isLocked && !((nextM === 'fixed' || nextM === 'salary') && it.key === 'ast_cash'));
        const s = nextEditable.reduce((acc, it) => acc + Math.max(0, Number(cfg.assetTargets[it.key]) || 0), 0);
        if (s > 0) {
          let accSum = 0;
          nextEditable.forEach((it, idx) => {
            if (idx === nextEditable.length - 1) cfg.assetTargets[it.key] = Math.max(0, Number((100 - accSum).toFixed(1)));
            else {
              const np = Number(((Math.max(0, Number(cfg.assetTargets[it.key]) || 0) / s) * 100).toFixed(1));
              cfg.assetTargets[it.key] = np;
              accSum += np;
            }
          });
        } else {
          initTargetsFromCurrent(items, cfg.assetTargets, nextM);
        }
      }
      saveState();
      renderRebalanceTab();
    });
  });
  const cashFixedInp = document.getElementById('rebCashFixedInp');
  if (cashFixedInp) {
    cashFixedInp.addEventListener('input', () => {
      const fmt = formatCommaInputStr(cashFixedInp.value, false);
      if (cashFixedInp.value !== fmt) cashFixedInp.value = fmt;
    });
    cashFixedInp.addEventListener('change', () => {
      cfg.cashFixedAmount = Math.max(0, Math.round(parseNum(cashFixedInp.value) || 0));
      saveState();
      renderRebalanceTab();
    });
  }
  container.querySelectorAll('[data-reb-cash-fixed-set]').forEach(btn => {
    btn.addEventListener('click', () => {
      cfg.cashFixedAmount = Math.max(0, Number(btn.dataset.rebCashFixedSet) || 0);
      saveState();
      renderRebalanceTab();
    });
  });
  const cashSalInp = document.getElementById('rebCashSalPctInp');
  if (cashSalInp) {
    cashSalInp.addEventListener('change', () => {
      cfg.cashSalaryPct = Math.max(0, Math.min(1200, Math.round(Number(cashSalInp.value) || 0)));
      saveState();
      renderRebalanceTab();
    });
  }
  container.querySelectorAll('[data-reb-cash-sal-set]').forEach(btn => {
    btn.addEventListener('click', () => {
      cfg.cashSalaryPct = Math.max(0, Number(btn.dataset.rebCashSalSet) || 0);
      saveState();
      renderRebalanceTab();
    });
  });
  container.querySelectorAll('[data-reb-scenario]').forEach(btn => {
    btn.addEventListener('click', () => {
      const scId = btn.dataset.rebScenario;
      if (cfg.mode === 'tag') {
        applyTagScenario(scId, items, targetsMap);
        cfg.activeTagScenarioByScope[cfg.tagScope] = scId;
      } else {
        cfg.activeAssetScenario = scId;
        const freshItems = collectRebalanceAssetItems(cfg.includeRealEstate, scId);
        applyAssetScenario(scId, freshItems, targetsMap, cfg.cashTargetMode);
      }
      saveState();
      renderRebalanceTab();
      const scObj = scenarioList.find(s => s.id === scId);
      if (scObj) showToast(`'${scObj.label}' 목표 비중이 적용되었습니다.`);
    });
  });
  container.querySelectorAll('[data-reb-tag-toggle]').forEach(btn => {
    btn.addEventListener('click', () => {
      const tk = btn.dataset.rebTagToggle;
      const curList = (cfg.selectedTagsByScope[cfg.tagScope] || []).slice();
      const idx = curList.indexOf(tk);
      if (idx >= 0) {
        if (curList.length <= 1) {
          showToast('최소 1개 이상의 핵심 태그를 선택해 두세요.');
          return;
        }
        curList.splice(idx, 1);
        const movedPct = Number(targetsMap[tk]) || 0;
        if (movedPct > 0) {
          targetsMap[REB_OTHER_TAG_KEY] = Number(((Number(targetsMap[REB_OTHER_TAG_KEY]) || 0) + movedPct).toFixed(1));
        }
      } else {
        curList.push(tk);
        const tagItem = allTagItems.find(x => x.key === tk);
        const estPct = (tagItem && totalAllTagVal > 0) ? Number(((tagItem.currentValue / totalAllTagVal) * 100).toFixed(1)) : 0;
        const curOther = Number(targetsMap[REB_OTHER_TAG_KEY]) || 0;
        const take = Math.min(curOther, estPct);
        targetsMap[tk] = take > 0 ? take : (Number(targetsMap[tk]) || estPct);
        targetsMap[REB_OTHER_TAG_KEY] = Math.max(0, Number((curOther - take).toFixed(1)));
      }
      cfg.selectedTagsByScope[cfg.tagScope] = curList;
      cfg.activeTagScenarioByScope[cfg.tagScope] = '';
      saveState();
      renderRebalanceTab();
    });
  });
  container.querySelectorAll('[data-reb-tag-quick]').forEach(btn => {
    btn.addEventListener('click', () => {
      const q = btn.dataset.rebTagQuick;
      let nextKeys = [];
      if (q === 'all') {
        nextKeys = allTagItems.map(x => x.key);
      } else {
        const n = q === 'top6' ? 6 : 4;
        const realTags = allTagItems.filter(x => x.key !== '#미분류');
        const pickSrc = realTags.length >= n ? realTags : allTagItems;
        nextKeys = pickSrc.slice(0, n).map(x => x.key);
      }
      cfg.selectedTagsByScope[cfg.tagScope] = nextKeys;
      const nextItems = buildSelectedTagItems(tagHoldings, allTagItems, nextKeys).items;
      initTargetsFromCurrent(nextItems, targetsMap, 'pct');
      cfg.activeTagScenarioByScope[cfg.tagScope] = '';
      saveState();
      renderRebalanceTab();
    });
  });
  const incReChk = document.getElementById('rebIncludeReChk');
  if (incReChk) {
    incReChk.addEventListener('change', () => {
      cfg.includeRealEstate = !!incReChk.checked;
      if (cfg.activeAssetScenario) {
        const nextItems = collectRebalanceAssetItems(cfg.includeRealEstate, cfg.activeAssetScenario);
        applyAssetScenario(cfg.activeAssetScenario, nextItems, cfg.assetTargets, cfg.cashTargetMode);
      }
      saveState();
      renderRebalanceTab();
    });
  }
  const cashInp = document.getElementById('rebExtraCashInp');
  if (cashInp) {
    cashInp.addEventListener('input', () => {
      const fmt = formatCommaInputStr(cashInp.value, false);
      if (cashInp.value !== fmt) cashInp.value = fmt;
    });
    cashInp.addEventListener('change', () => {
      cfg.extraCash = Math.max(0, Math.round(parseNum(cashInp.value) || 0));
      saveState();
      renderRebalanceTab();
    });
  }
  container.querySelectorAll('[data-reb-add-cash]').forEach(btn => {
    btn.addEventListener('click', () => {
      cfg.extraCash = Math.max(0, (Number(cfg.extraCash) || 0) + (Number(btn.dataset.rebAddCash) || 0));
      saveState();
      renderRebalanceTab();
    });
  });
  const clrCashBtn = document.getElementById('rebClearCashBtn');
  if (clrCashBtn) {
    clrCashBtn.addEventListener('click', () => {
      cfg.extraCash = 0;
      saveState();
      renderRebalanceTab();
    });
  }
  container.querySelectorAll('[data-reb-target]').forEach(inp => {
    inp.addEventListener('change', () => {
      const k = inp.dataset.rebTarget;
      const v = Math.max(0, Math.min(100, Number(inp.value) || 0));
      targetsMap[k] = Number(v.toFixed(1));
      if (cfg.mode === 'tag') cfg.activeTagScenarioByScope[cfg.tagScope] = '';
      else cfg.activeAssetScenario = '';
      saveState();
      renderRebalanceTab();
    });
  });
  const resetCurBtn = document.getElementById('rebResetToCurBtn');
  if (resetCurBtn) {
    resetCurBtn.addEventListener('click', () => {
      initTargetsFromCurrent(items, targetsMap, effCashMode);
      if (cfg.mode === 'tag') cfg.activeTagScenarioByScope[cfg.tagScope] = '';
      else cfg.activeAssetScenario = '';
      saveState();
      renderRebalanceTab();
      showToast('현재 자산 비중으로 목표 비중이 초기화되었습니다.');
    });
  }
  const normBtn = document.getElementById('rebNormalize100Btn');
  if (normBtn) {
    normBtn.addEventListener('click', () => {
      const s = editableItems.reduce((acc, it) => acc + Math.max(0, Number(targetsMap[it.key]) || 0), 0);
      if (s <= 0) {
        initTargetsFromCurrent(items, targetsMap, effCashMode);
      } else {
        let accSum = 0;
        editableItems.forEach((it, idx) => {
          if (idx === editableItems.length - 1) {
            targetsMap[it.key] = Math.max(0, Number((100 - accSum).toFixed(1)));
          } else {
            const np = Number(((Math.max(0, Number(targetsMap[it.key]) || 0) / s) * 100).toFixed(1));
            targetsMap[it.key] = np;
            accSum += np;
          }
        });
      }
      saveState();
      renderRebalanceTab();
      showToast('목표 비중 합계를 100%로 자동 맞춤했습니다.');
    });
  }
}
