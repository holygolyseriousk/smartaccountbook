/* js/15-fire-insights.js — #2 순자산 목표·은퇴·연금/ISA 인출 시뮬레이터 & #3 대시보드 고정비·이상지출 인사이트 (v37.07) */

/* ================= #2. 순자산 목표 & 은퇴·연금 시뮬레이터 (투자분석 › 목표·은퇴) ================= */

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

function getActualUserFinanceSnapshot() {
  const { currentYear: y, currentMonth: m } = state;
  // 1) 최근 최대 12개월 실제 현금수입 / 지출 중앙값(Median · 일시적 고액지출 왜곡 방지) (v37.09)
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

  // 2) 연금 · ISA 계좌별 실제 평가수익률 (보유 종목 매입가 대비 현재가)
  const penGrp = (state.assetDetails || []).find(g => g.catId === 'ast_pen' || g.type === 'pension');
  const secGrp = (state.assetDetails || []).find(g => g.catId === 'ast_sec' || g.type === 'securities');
  const bCost = { sevIrp: 0, dcSeed: 0, genIrp: 0, penSav: 0, isa: 0 };
  const bEval = { sevIrp: 0, dcSeed: 0, genIrp: 0, penSav: 0, isa: 0 };

  const classifyKey = (k, isSecOnlyIsa) => {
    if (/ISA/i.test(k)) return 'isa';
    if (isSecOnlyIsa) return null;
    if (/푸른씨앗|DC/i.test(k)) return 'dcSeed';
    if (/퇴직금/.test(k)) return 'sevIrp';
    if (/IRP|퇴직연금/i.test(k)) return 'genIrp';
    return 'penSav';
  };

  const scanGrp = (grp, isSecOnlyIsa) => {
    if (!grp || !Array.isArray(grp.items)) return;
    grp.items.forEach(it => {
      const k = `${it.institution || ''}|${it.account || ''}`;
      const bk = classifyKey(k, isSecOnlyIsa);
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
  return {
    curAge: Math.max(20, Math.min(80, Number(cfg.curAge) || 43)),
    retireAge: Math.max(30, Math.min(85, Number(cfg.retireAge) || 55)),
    lifeExpectancy: Math.max(65, Math.min(105, Number(cfg.lifeExpectancy) || 90)),
    monthlySave: cfg.monthlySave !== undefined ? Math.max(0, Number(cfg.monthlySave) || 0) : 2500000,
    targetNetWorth: Number(cfg.targetNetWorth) > 0 ? Number(cfg.targetNetWorth) : 2000000000,
    retireMonthlySpend: Number(cfg.retireMonthlySpend) > 0 ? Number(cfg.retireMonthlySpend) : 4000000,
    postRetireRate: Number(cfg.postRetireRate) > 0 ? Number(cfg.postRetireRate) : 4.5,
    lumpYear: Math.max(0, Number(cfg.lumpYear) || 0),
    lumpAmount: Number(cfg.lumpAmount) || 0,
    // 기타 월 현금흐름 (임대 월세 자동연동 + 배당/기타 직접입력)
    useAutoRent: cfg.useAutoRent !== false,
    extraMonthlyRent: cfg.extraMonthlyRent !== undefined ? Math.max(0, Number(cfg.extraMonthlyRent) || 0) : autoRent,
    extraMonthlyDiv: Math.max(0, Number(cfg.extraMonthlyDiv) || 0),
    // 국민연금
    npsStartAge: Math.max(60, Math.min(70, Number(cfg.npsStartAge) || 65)),
    npsMonthly: cfg.npsMonthly !== undefined ? Math.max(0, Number(cfg.npsMonthly) || 0) : 1300000,
    // 전략 프리셋
    preset: cfg.preset || 'min_tax', // 'min_tax' | 'div_50m' | 'bridge_focus' | 'custom'
    // 계좌별 운용수익률(%) & 은퇴 후 연 인출률(%)
    buckets: (() => {
      const defaults = {
        sevIrp: { rate: 4.5, annualAdd: 0,       drawRate: 8.0,  startAge: 55 },
        dcSeed: { rate: 5.0, annualAdd: 5000000, drawRate: 5.0,  startAge: 55 },
        genIrp: { rate: 5.0, annualAdd: 3000000, drawRate: 4.0,  startAge: 55 },
        penSav: { rate: 5.5, annualAdd: 6000000, drawRate: 4.0,  startAge: 55 },
        isa:    { rate: 6.0, annualAdd: 0,       drawRate: 10.0, startAge: 55 }
      };
      const out = {};
      Object.keys(defaults).forEach(k => {
        out[k] = Object.assign({}, defaults[k], (cfg.buckets && cfg.buckets[k]) || {});
      });
      return out;
    })()
  };
}

function applyFirePreset(presetKey) {
  const cfg = getFireConfig();
  cfg.preset = presetKey;
  const keepAdd = (k, fallback) => (cfg.buckets && cfg.buckets[k] && cfg.buckets[k].annualAdd !== undefined) ? Number(cfg.buckets[k].annualAdd) : fallback;
  if (presetKey === 'min_tax') {
    cfg.retireMonthlySpend = 3800000;
    cfg.buckets = {
      sevIrp: { rate: 4.5, annualAdd: keepAdd('sevIrp', 0),       drawRate: 10.0, startAge: cfg.retireAge },
      dcSeed: { rate: 5.0, annualAdd: keepAdd('dcSeed', 5000000), drawRate: 3.5,  startAge: cfg.retireAge },
      genIrp: { rate: 5.0, annualAdd: keepAdd('genIrp', 3000000), drawRate: 3.5,  startAge: cfg.retireAge },
      penSav: { rate: 5.5, annualAdd: keepAdd('penSav', 6000000), drawRate: 3.5,  startAge: cfg.retireAge },
      isa:    { rate: 6.0, annualAdd: keepAdd('isa', 0),          drawRate: 10.0, startAge: cfg.retireAge }
    };
  } else if (presetKey === 'div_50m') {
    cfg.retireMonthlySpend = 4170000;
    cfg.extraMonthlyDiv = Math.max(cfg.extraMonthlyDiv, 1500000);
    cfg.buckets = {
      sevIrp: { rate: 5.0, annualAdd: keepAdd('sevIrp', 0),       drawRate: 7.0, startAge: cfg.retireAge },
      dcSeed: { rate: 5.5, annualAdd: keepAdd('dcSeed', 5000000), drawRate: 5.0, startAge: cfg.retireAge },
      genIrp: { rate: 5.5, annualAdd: keepAdd('genIrp', 3000000), drawRate: 5.0, startAge: cfg.retireAge },
      penSav: { rate: 6.0, annualAdd: keepAdd('penSav', 6000000), drawRate: 5.0, startAge: cfg.retireAge },
      isa:    { rate: 6.5, annualAdd: keepAdd('isa', 5000000),    drawRate: 6.0, startAge: cfg.retireAge }
    };
  } else if (presetKey === 'bridge_focus') {
    cfg.retireMonthlySpend = 4000000;
    cfg.buckets = {
      sevIrp: { rate: 4.5, annualAdd: keepAdd('sevIrp', 0),       drawRate: 12.0, startAge: cfg.retireAge },
      dcSeed: { rate: 5.0, annualAdd: keepAdd('dcSeed', 5000000), drawRate: 4.0,  startAge: cfg.npsStartAge },
      genIrp: { rate: 5.0, annualAdd: keepAdd('genIrp', 3000000), drawRate: 4.0,  startAge: cfg.npsStartAge },
      penSav: { rate: 5.5, annualAdd: keepAdd('penSav', 6000000), drawRate: 4.5,  startAge: cfg.npsStartAge },
      isa:    { rate: 6.0, annualAdd: keepAdd('isa', 5000000),    drawRate: 12.0, startAge: cfg.retireAge }
    };
  } else if (presetKey === 'my_actual') {
    const snap = getActualUserFinanceSnapshot();
    if (snap.avgSave > 0) cfg.monthlySave = snap.avgSave;
    if (snap.avgExp >= 500000) cfg.retireMonthlySpend = snap.avgExp;
    cfg.postRetireRate = Number(Math.max(3.0, Math.min(6.5, snap.overallSimRate * 0.8)).toFixed(1));
    cfg.buckets = {
      sevIrp: { rate: snap.bucketRates.sevIrp.sim, annualAdd: keepAdd('sevIrp', 0),       drawRate: 8.0, startAge: cfg.retireAge },
      dcSeed: { rate: snap.bucketRates.dcSeed.sim, annualAdd: keepAdd('dcSeed', 5000000), drawRate: 4.5, startAge: cfg.retireAge },
      genIrp: { rate: snap.bucketRates.genIrp.sim, annualAdd: keepAdd('genIrp', 3000000), drawRate: 4.0, startAge: cfg.retireAge },
      penSav: { rate: snap.bucketRates.penSav.sim, annualAdd: keepAdd('penSav', 6000000), drawRate: 4.0, startAge: cfg.retireAge },
      isa:    { rate: snap.bucketRates.isa.sim,    annualAdd: keepAdd('isa', 0),          drawRate: 8.0, startAge: cfg.retireAge }
    };
    if (typeof showToast === 'function') {
      showToast(`내 현황 반영 완료 (월저축 ${fmtCompact(cfg.monthlySave)} · 기대수익률 ${snap.overallSimRate}%)`);
    }
  }
  state.fireSimConfig = cfg;
  if (typeof saveState === 'function') saveState();
  renderGoalRetirementTab();
}

function runFullRetirementSimulation(curNetWorth, cfg, autoBuckets, accumRatePct) {
  const yearsToRetire = Math.max(0, cfg.retireAge - cfg.curAge);
  const totalYears = Math.max(1, cfg.lifeExpectancy - cfg.curAge);
  const effRent = cfg.useAutoRent ? getActiveLeaseMonthlyRentTotal() : cfg.extraMonthlyRent;
  const effOtherMonthly = effRent + cfg.extraMonthlyDiv;

  // Project each pension/ISA bucket to retireAge (with annualAdd compound contributions) (v37.09)
  const projAtRetire = {};
  let totalAnnualBucketAdd = 0;
  ['sevIrp', 'dcSeed', 'genIrp', 'penSav', 'isa'].forEach(k => {
    const bCfg = cfg.buckets[k] || { rate: 5, annualAdd: 0, drawRate: 4, startAge: cfg.retireAge };
    const startVal = autoBuckets[k] || 0;
    const annAdd = Math.max(0, Number(bCfg.annualAdd) || 0);
    totalAnnualBucketAdd += annAdd;
    const r = (Number(bCfg.rate) || 0) / 100;
    const fvStart = startVal * Math.pow(1 + r, yearsToRetire);
    const fvAdd = yearsToRetire > 0
      ? (r > 0 ? annAdd * ((Math.pow(1 + r, yearsToRetire) - 1) / r) : annAdd * yearsToRetire)
      : 0;
    projAtRetire[k] = Math.round(fvStart + fvAdd);
  });

  // Annual draw estimates at retireAge
  const drawAtRetire = {};
  ['sevIrp', 'dcSeed', 'genIrp', 'penSav', 'isa'].forEach(k => {
    const bCfg = cfg.buckets[k] || { rate: 5, drawRate: 4, startAge: cfg.retireAge };
    const dr = (Number(bCfg.drawRate) || 0) / 100;
    drawAtRetire[k] = Math.round((projAtRetire[k] || 0) * dr);
  });

  // Tax & Health Insurance check (사적연금 과세 = dcSeed + genIrp + penSav)
  const privateTaxableAnnual = (cfg.buckets.dcSeed.startAge <= cfg.retireAge ? drawAtRetire.dcSeed : 0)
    + (cfg.buckets.genIrp.startAge <= cfg.retireAge ? drawAtRetire.genIrp : 0)
    + (cfg.buckets.penSav.startAge <= cfg.retireAge ? drawAtRetire.penSav : 0);
  const taxFreeOrReducedAnnual = (cfg.buckets.sevIrp.startAge <= cfg.retireAge ? drawAtRetire.sevIrp : 0)
    + (cfg.buckets.isa.startAge <= cfg.retireAge ? drawAtRetire.isa : 0);

  // If preset === 'min_tax', cap privateTaxableAnnual display note at 15M
  const bridgeMonthlyIn = Math.round((privateTaxableAnnual + taxFreeOrReducedAnnual) / 12) + effOtherMonthly;
  const post65PrivateAnnual = drawAtRetire.dcSeed + drawAtRetire.genIrp + drawAtRetire.penSav;
  const post65MonthlyIn = Math.round((post65PrivateAnnual + drawAtRetire.sevIrp + drawAtRetire.isa) / 12) + effOtherMonthly + cfg.npsMonthly;

  // Full life-cycle net worth curve (curAge -> lifeExpectancy)
  const pts = [{ age: cfg.curAge, val: Math.round(curNetWorth) }];
  let cur = curNetWorth;
  let retireNetWorth = Math.round(curNetWorth);
  let depletedAge = null;
  const rAccM = (accumRatePct / 100) / 12;
  const rPostM = (cfg.postRetireRate / 100) / 12;

  for (let yr = 1; yr <= totalYears; yr++) {
    const age = cfg.curAge + yr;
    if (age <= cfg.retireAge) {
      for (let mo = 0; mo < 12; mo++) {
        cur = cur * (1 + rAccM) + cfg.monthlySave;
      }
      if (cfg.lumpYear === yr && cfg.lumpAmount !== 0) cur += cfg.lumpAmount;
      if (age === cfg.retireAge) retireNetWorth = Math.round(cur);
    } else {
      const monthlyIn = age >= cfg.npsStartAge ? (effOtherMonthly + cfg.npsMonthly) : effOtherMonthly;
      const netDrawM = cfg.retireMonthlySpend - monthlyIn; // net withdrawal from portfolio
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
    effOtherMonthly,
    projAtRetire,
    totalAnnualBucketAdd,
    drawAtRetire,
    privateTaxableAnnual,
    taxFreeOrReducedAnnual,
    bridgeMonthlyIn,
    post65MonthlyIn,
    isPrivateOver15M: privateTaxableAnnual > 15000000,
    isDivOver20M: (cfg.extraMonthlyDiv * 12) > 20000000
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
  const simLow  = runFullRetirementSimulation(curNetWorth, cfg, autoBuckets, 3);
  const simBase = runFullRetirementSimulation(curNetWorth, cfg, autoBuckets, cfg.preset === 'my_actual' ? snap.overallSimRate : 5);
  const simHigh = runFullRetirementSimulation(curNetWorth, cfg, autoBuckets, 7);
  const baseRateLabel = cfg.preset === 'my_actual' ? `내 현황 ${snap.overallSimRate}%` : '기본 5%';

  const bridgeGap = simBase.bridgeMonthlyIn - cfg.retireMonthlySpend;
  const post65Gap = simBase.post65MonthlyIn - cfg.retireMonthlySpend;

  // Build life-cycle SVG (curAge -> lifeExpectancy) with retireAge vertical marker
  const allVals = [...simLow.pts, ...simBase.pts, ...simHigh.pts].map(p => p.val).concat([cfg.targetNetWorth]);
  const maxV = Math.max(...allVals, 1);
  const hi = maxV * 1.08, lo = 0;
  const w = 640, h = 215, lx = 50, rx = 615, ty = 18, by = 182;
  const spanAge = Math.max(1, cfg.lifeExpectancy - cfg.curAge);
  const mapX = (age) => lx + ((age - cfg.curAge) / spanAge) * (rx - lx);
  const mapY = (v) => by - ((v - lo) / Math.max(1, hi - lo)) * (by - ty);
  const toPoly = (arr) => arr.map(p => `${mapX(p.age).toFixed(1)},${mapY(p.val).toFixed(1)}`).join(' ');
  const tgtY = mapY(cfg.targetNetWorth);
  const retX = mapX(cfg.retireAge);
  const npsX = mapX(cfg.npsStartAge);

  const xLabels = [];
  for (let a = cfg.curAge; a <= cfg.lifeExpectancy; a += 5) {
    xLabels.push(`<text x="${mapX(a).toFixed(1)}" y="${h - 8}" text-anchor="middle" font-size="10" font-weight="700" fill="var(--text-muted)">${a}세</text>`);
  }

  const bucketMeta = [
    { key: 'sevIrp', name: '퇴직금 IRP', tag: '퇴직세 감면 · 한도제외 · 건보료제외', col: '#0d9488' },
    { key: 'dcSeed', name: '퇴직연금 DC (푸른씨앗)', tag: '사적연금 1,500만 한도 포함', col: '#2563eb' },
    { key: 'genIrp', name: '일반 퇴직연금 / IRP', tag: '사적연금 1,500만 한도 포함', col: '#4f46e5' },
    { key: 'penSav', name: '연금저축 1 · 2', tag: '사적연금 1,500만 한도 포함', col: '#7c3aed' },
    { key: 'isa',    name: 'ISA 계좌', tag: '비과세·9.9% 분리 · 건보료제외', col: '#16a34a' }
  ];
  const totalBucketCur = bucketMeta.reduce((s, b) => s + (autoBuckets[b.key] || 0), 0);

  const bucketRowsHtml = bucketMeta.map(b => {
    const curV = autoBuckets[b.key] || 0;
    const share = totalBucketCur > 0 ? (curV / totalBucketCur) * 100 : 0;
    const bCfg = cfg.buckets[b.key] || { rate: 5, drawRate: 4, startAge: cfg.retireAge };
    const retV = simBase.projAtRetire[b.key] || 0;
    const annDraw = simBase.drawAtRetire[b.key] || 0;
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
        <td style="text-align:center;">
          <input type="number" step="50" min="0" data-fb-add="${b.key}" value="${Math.round((Number(bCfg.annualAdd) || 0) / 10000)}" style="width:58px; padding:2px 4px; font-size:11.5px; text-align:right; border:1px solid var(--border); border-radius:5px; background:var(--surface); color:var(--text);" />만
        </td>
        <td style="text-align:center;">
          <input type="number" step="0.5" data-fb-rate="${b.key}" value="${bCfg.rate}" style="width:50px; padding:2px 4px; font-size:11.5px; text-align:right; border:1px solid var(--border); border-radius:5px; background:var(--surface); color:var(--text);" />%
        </td>
        <td style="text-align:right; font-weight:800; color:${b.col}; font-variant-numeric:tabular-nums;">${fmtCompact(retV)}</td>
        <td style="text-align:center;">
          <input type="number" step="0.5" data-fb-draw="${b.key}" value="${bCfg.drawRate}" style="width:52px; padding:2px 4px; font-size:11.5px; text-align:right; border:1px solid var(--border); border-radius:5px; background:var(--surface); color:var(--text);" />%
        </td>
        <td style="text-align:center;">
          <input type="number" min="55" max="75" data-fb-age="${b.key}" value="${bCfg.startAge}" style="width:48px; padding:2px 4px; font-size:11.5px; text-align:right; border:1px solid var(--border); border-radius:5px; background:var(--surface); color:var(--text);" />세
        </td>
        <td style="text-align:right; font-weight:800; font-variant-numeric:tabular-nums;">
          <div>월 ${fmtCompact(Math.round(annDraw / 12))}</div>
          <div style="font-size:10px; color:var(--text-muted);">연 ${fmtCompact(annDraw)}</div>
        </td>
      </tr>
    `;
  }).join('');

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
        <span>📊 <strong>내 실적 참고(${snap.validMonths}개월 중앙값 · 일시지출 제외):</strong> 월 저축 <strong style="color:var(--col-income);">${fmtCompact(snap.avgSave)}</strong> (저축률 ${snap.saveRatePct}%)</span>
        <span>· 월 지출 <strong>${fmtCompact(snap.avgExp)}</strong></span>
        <span>· 연금/ISA 평가수익률 <strong style="color:var(--col-asset);">${snap.rawOverallRet >= 0 ? '+' : ''}${snap.rawOverallRet}%</strong>${snap.rawOverallRet !== snap.overallSimRate ? ` (시뮬 반영 ${snap.overallSimRate}%)` : ''}</span>
      </div>
    </div>

    <!-- 상단 KPI 4칸 -->
    <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(215px, 1fr)); gap:10px; margin-bottom:12px;">
      <div class="kpi-card" style="--kpi-accent: var(--col-asset);">
        <div class="kpi-label">${cfg.retireAge}세 은퇴 시점 예상 순자산 (${baseRateLabel})</div>
        <div class="kpi-val-row">
          <div class="kpi-val" style="color:var(--col-asset);">${fmtCompact(simBase.retireNetWorth)}원</div>
          <div class="kpi-sub">현재 ${fmtCompact(curNetWorth)} · ${Math.max(0, cfg.retireAge - cfg.curAge)}년 후</div>
        </div>
      </div>

      <div class="kpi-card" style="--kpi-accent: ${bridgeGap >= 0 ? 'var(--col-income)' : '#d97706'};">
        <div class="kpi-label">${cfg.retireAge}~${cfg.npsStartAge - 1}세 크레바스 월 현금흐름</div>
        <div class="kpi-val-row">
          <div class="kpi-val" style="color:${bridgeGap >= 0 ? 'var(--col-income)' : '#d97706'};">${fmtCompact(simBase.bridgeMonthlyIn)}원/월</div>
          <div class="kpi-sub">목표 대비 ${bridgeGap >= 0 ? '+' : '-'}${fmtCompact(Math.abs(bridgeGap))} (연금+ISA+기타)</div>
        </div>
      </div>

      <div class="kpi-card" style="--kpi-accent: ${post65Gap >= 0 ? 'var(--col-income)' : 'var(--col-expense)'};">
        <div class="kpi-label">${cfg.npsStartAge}세+ 국민연금 개시 후 월 흐름</div>
        <div class="kpi-val-row">
          <div class="kpi-val" style="color:${post65Gap >= 0 ? 'var(--col-income)' : 'var(--col-expense)'};">${fmtCompact(simBase.post65MonthlyIn)}원/월</div>
          <div class="kpi-sub">국민연금 ${fmtCompact(cfg.npsMonthly)} 포함</div>
        </div>
      </div>

      <div class="kpi-card" style="--kpi-accent: ${simBase.depletedAge ? 'var(--col-expense)' : 'var(--col-purple)'};">
        <div class="kpi-label">${cfg.lifeExpectancy}세 시점 자산 유지 여부</div>
        <div class="kpi-val-row">
          <div class="kpi-val" style="color:${simBase.depletedAge ? 'var(--col-expense)' : 'var(--col-purple)'};">${simBase.depletedAge ? `${simBase.depletedAge}세 고갈` : `${fmtCompact(simBase.endNetWorth)}원 잔여`}</div>
          <div class="kpi-sub">은퇴 후 연 ${cfg.postRetireRate}% 운용 · 월 ${fmtCompact(cfg.retireMonthlySpend)} 지출</div>
        </div>
      </div>
    </div>

    <!-- 세금 · 건보료 리스크 체크 바 -->
    <div style="display:flex; gap:8px; flex-wrap:wrap; margin-bottom:12px;">
      <span class="cat-mgr-count" style="padding:4px 10px; font-size:11.5px; color:${simBase.isPrivateOver15M ? 'var(--col-expense)' : 'var(--col-income)'}; border-color:${simBase.isPrivateOver15M ? 'var(--col-expense)' : 'var(--col-income)'};">
        ${simBase.isPrivateOver15M ? '⚠ 사적연금 과세 인출 연 1,500만 초과' : '✓ 사적연금 저율분리과세(3.3~5.5%) 구간'} (연 ${fmtCompact(simBase.privateTaxableAnnual)})
      </span>
      <span class="cat-mgr-count" style="padding:4px 10px; font-size:11.5px; color:${simBase.isDivOver20M ? 'var(--col-expense)' : 'var(--col-teal)'}; border-color:${simBase.isDivOver20M ? 'var(--col-expense)' : 'var(--col-teal)'};">
        ${simBase.isDivOver20M ? '⚠ 금융소득(배당) 연 2,000만 초과 (건보료·종소세 주의)' : '✓ 배당 금융소득종합과세 2,000만 이하'} (연 ${fmtCompact(cfg.extraMonthlyDiv * 12)})
      </span>
      <span class="cat-mgr-count" style="padding:4px 10px; font-size:11.5px; color:var(--col-asset); border-color:var(--col-asset);">
        비과세·감면 인출(ISA+퇴직금IRP): 연 ${fmtCompact(simBase.taxFreeOrReducedAnnual)} (건보료 제외)
      </span>
    </div>

    <!-- 은퇴 시점 · 생활비 · 기타 월 현금흐름 설정 패널 -->
    <div class="tax-salary-bar" style="margin-bottom:12px; flex-direction:column; align-items:stretch; gap:8px;">
      <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap; font-size:12px;">
        <label>현재 <input type="number" id="fireCurAge" min="20" max="80" value="${cfg.curAge}" style="width:48px; padding:3px 5px; border:1px solid var(--border); border-radius:6px; background:var(--surface); color:var(--text);" />세</label>
        <label>은퇴 <input type="number" id="fireRetAge" min="30" max="85" value="${cfg.retireAge}" style="width:48px; padding:3px 5px; border:1px solid var(--border); border-radius:6px; background:var(--surface); color:var(--text);" />세</label>
        <label>수명 <input type="number" id="fireLifeAge" min="65" max="105" value="${cfg.lifeExpectancy}" style="width:48px; padding:3px 5px; border:1px solid var(--border); border-radius:6px; background:var(--surface); color:var(--text);" />세</label>
        <label>월 저축 <input type="text" inputmode="numeric" id="fireSaveInp" value="${fmtNum(cfg.monthlySave)}" style="width:98px; padding:3px 6px; text-align:right; border:1px solid var(--border); border-radius:6px; background:var(--surface); color:var(--text);" />원</label>
        <label>은퇴 월생활비 <input type="text" inputmode="numeric" id="fireSpendInp" value="${fmtNum(cfg.retireMonthlySpend)}" style="width:98px; padding:3px 6px; text-align:right; border:1px solid var(--border); border-radius:6px; background:var(--surface); color:var(--text);" />원</label>
        <label>은퇴후 수익률 <input type="number" step="0.5" id="firePostRate" value="${cfg.postRetireRate}" style="width:48px; padding:3px 5px; border:1px solid var(--border); border-radius:6px; background:var(--surface); color:var(--text);" />%</label>
      </div>
      <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap; font-size:12px; padding-top:6px; border-top:1px dashed var(--border);">
        <label style="display:inline-flex; align-items:center; gap:4px; font-weight:700; color:var(--col-teal);">
          <input type="checkbox" id="fireAutoRentChk" ${cfg.useAutoRent ? 'checked' : ''} /> 부동산 월세 자동연동 (${fmtNum(autoRent)}원)
        </label>
        <label>월세 직접 <input type="text" inputmode="numeric" id="fireRentInp" value="${fmtNum(cfg.useAutoRent ? autoRent : cfg.extraMonthlyRent)}" ${cfg.useAutoRent ? 'disabled' : ''} style="width:92px; padding:3px 6px; text-align:right; border:1px solid var(--border); border-radius:6px; background:var(--surface); color:var(--text);" />원</label>
        <label>배당·기타 월흐름 <input type="text" inputmode="numeric" id="fireDivInp" value="${fmtNum(cfg.extraMonthlyDiv)}" style="width:92px; padding:3px 6px; text-align:right; border:1px solid var(--border); border-radius:6px; background:var(--surface); color:var(--text);" />원</label>
        <label>국민연금(${cfg.npsStartAge}세) <input type="text" inputmode="numeric" id="fireNpsInp" value="${fmtNum(cfg.npsMonthly)}" style="width:92px; padding:3px 6px; text-align:right; border:1px solid var(--border); border-radius:6px; background:var(--surface); color:var(--text);" />원</label>
        <button type="button" class="btn-mini accent" id="fireApplyBtn" style="margin-left:auto;">시뮬레이션 적용</button>
      </div>
    </div>

    <!-- 은퇴 전·후 통합 순자산 곡선 -->
    <div style="background:var(--surface); border:1px solid var(--border); border-radius:12px; padding:14px 16px; margin-bottom:12px;">
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:6px;">
        <span style="font-size:13px; font-weight:800; color:var(--text);">■ 생애 순자산 축적 · 인출 곡선 (${cfg.curAge}세 → ${cfg.retireAge}세 은퇴 → ${cfg.lifeExpectancy}세)</span>
        <span style="font-size:11px; font-weight:700; display:flex; gap:10px; flex-wrap:wrap;">
          <span style="color:var(--col-teal);">● 보수 3%</span>
          <span style="color:var(--col-income);">● ${baseRateLabel}</span>
          <span style="color:var(--col-purple);">● 적극 7%</span>
          <span style="color:var(--col-debt);">┆ ${cfg.retireAge}세 은퇴</span>
          <span style="color:var(--col-asset);">┆ ${cfg.npsStartAge}세 국민연금</span>
        </span>
      </div>
      <svg viewBox="0 0 ${w} ${h}" style="width:100%; height:220px; display:block;">
        <line x1="${retX.toFixed(1)}" y1="${ty}" x2="${retX.toFixed(1)}" y2="${by}" stroke="var(--col-debt)" stroke-width="1.5" stroke-dasharray="4 3" />
        <line x1="${npsX.toFixed(1)}" y1="${ty}" x2="${npsX.toFixed(1)}" y2="${by}" stroke="var(--col-asset)" stroke-width="1.2" stroke-dasharray="3 3" />
        <line x1="${lx}" y1="${tgtY.toFixed(1)}" x2="${rx}" y2="${tgtY.toFixed(1)}" stroke="var(--col-expense)" stroke-width="1.1" stroke-dasharray="5 4" opacity="0.7" />
        <polyline fill="none" stroke="var(--col-teal)" stroke-width="2" points="${toPoly(simLow.pts)}" />
        <polyline fill="none" stroke="var(--col-income)" stroke-width="2.8" points="${toPoly(simBase.pts)}" />
        <polyline fill="none" stroke="var(--col-purple)" stroke-width="2" points="${toPoly(simHigh.pts)}" />
        <text x="${lx - 4}" y="${ty + 6}" text-anchor="end" font-size="9.5" fill="var(--text-muted)">${fmtCompact(hi)}</text>
        <text x="${lx - 4}" y="${by}" text-anchor="end" font-size="9.5" fill="var(--text-muted)">0원</text>
        ${xLabels.join('')}
      </svg>
    </div>

    <!-- 세분화 연금 · ISA 계좌별 운용 & 인출 시뮬레이터 -->
    <div style="background:var(--surface); border:1px solid var(--border); border-radius:12px; padding:12px 14px;">
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:8px;">
        <span style="font-size:13px; font-weight:800; color:var(--text);">■ 세분화 연금 · ISA 계좌별 운용 및 출금 시뮬레이션</span>
        <span style="font-size:11px; color:var(--text-muted);">현재 합계 ${fmtCompact(totalBucketCur)} · 연 추가납입 합계 ${fmtCompact(simBase.totalAnnualBucketAdd)} · 국민연금 ${fmtCompact(autoBuckets.npsTotal)}</span>
      </div>
      <div style="overflow-x:auto;">
        <table class="detail-table" style="width:100%; min-width:560px;">
          <thead>
            <tr>
              <th>계좌 구분</th>
              <th style="text-align:right;">현재 잔액</th>
              <th style="text-align:center;">연 추가납입</th>
              <th style="text-align:center;">운용수익률</th>
              <th style="text-align:right;">${cfg.retireAge}세 예상</th>
              <th style="text-align:center;">연 출금률</th>
              <th style="text-align:center;">개시 나이</th>
              <th style="text-align:right;">예상 수령액</th>
            </tr>
          </thead>
          <tbody>${bucketRowsHtml}</tbody>
        </table>
      </div>
    </div>
  `;

  // Bind preset buttons
  container.querySelectorAll('[data-fire-preset]').forEach(btn => {
    btn.addEventListener('click', () => applyFirePreset(btn.dataset.firePreset));
  });

  // Comma formatting
  ['fireSaveInp', 'fireSpendInp', 'fireRentInp', 'fireDivInp', 'fireNpsInp'].forEach(id => {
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

  const applyBtn = document.getElementById('fireApplyBtn');
  if (applyBtn) {
    applyBtn.addEventListener('click', () => {
      const nextBuckets = {};
      ['sevIrp', 'dcSeed', 'genIrp', 'penSav', 'isa'].forEach(k => {
        const addEl = container.querySelector(`[data-fb-add="${k}"]`);
        const rEl = container.querySelector(`[data-fb-rate="${k}"]`);
        const dEl = container.querySelector(`[data-fb-draw="${k}"]`);
        const aEl = container.querySelector(`[data-fb-age="${k}"]`);
        nextBuckets[k] = {
          annualAdd: Math.max(0, Math.round((Number(addEl && addEl.value) || 0) * 10000)),
          rate: Math.max(0, Math.min(20, Number(rEl && rEl.value) || 0)),
          drawRate: Math.max(0, Math.min(30, Number(dEl && dEl.value) || 0)),
          startAge: Math.max(55, Math.min(75, Number(aEl && aEl.value) || 55))
        };
      });
      state.fireSimConfig = {
        ...cfg,
        preset: 'custom',
        curAge: Math.max(20, Math.min(80, Number(document.getElementById('fireCurAge').value) || 43)),
        retireAge: Math.max(30, Math.min(85, Number(document.getElementById('fireRetAge').value) || 55)),
        lifeExpectancy: Math.max(65, Math.min(105, Number(document.getElementById('fireLifeAge').value) || 90)),
        monthlySave: Math.max(0, parseNum(document.getElementById('fireSaveInp').value)),
        retireMonthlySpend: Math.max(500000, parseNum(document.getElementById('fireSpendInp').value)),
        postRetireRate: Math.max(0, Math.min(15, Number(document.getElementById('firePostRate').value) || 4.5)),
        useAutoRent: !!(autoRentChk && autoRentChk.checked),
        extraMonthlyRent: Math.max(0, parseNum(rentInp ? rentInp.value : 0)),
        extraMonthlyDiv: Math.max(0, parseNum(document.getElementById('fireDivInp').value)),
        npsMonthly: Math.max(0, parseNum(document.getElementById('fireNpsInp').value)),
        buckets: nextBuckets
      };
      if (typeof saveState === 'function') saveState();
      renderGoalRetirementTab();
      if (typeof showToast === 'function') showToast('은퇴 · 연금 인출 시뮬레이션이 반영되었습니다.');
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
