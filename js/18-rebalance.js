/* js/18-rebalance.js — 투자분석 › 리밸런싱 (자산군별 · 종목 다중태그 전체노출+1/N균등분할+기타통합 · 목표비중 시나리오 프리셋 · 여윳돈 추가투입 & 전체 매수/매도) (v37.98) */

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
    desc: '주식·연금 성장자산 80% 집중 (증권 55 · 연금 25 · 예적금 5 · 현금 10 · 대체 5)',
    weights: { ast_sec: 55, ast_pen: 25, ast_dep: 5, ast_cash: 10, ast_etc: 5 }
  },
  {
    id: 'age40_bal',
    label: '40대·균형형',
    desc: '성장과 안정의 균형 배분 (증권 40 · 연금 30 · 예적금 15 · 현금 10 · 대체 5)',
    weights: { ast_sec: 40, ast_pen: 30, ast_dep: 15, ast_cash: 10, ast_etc: 5 }
  },
  {
    id: 'age50_inc',
    label: '50대·안정형',
    desc: '은퇴 준비 · 연금·안전자산 강화 (증권 25 · 연금 35 · 예적금 25 · 현금 10 · 대체 5)',
    weights: { ast_sec: 25, ast_pen: 35, ast_dep: 25, ast_cash: 10, ast_etc: 5 }
  },
  {
    id: 'defensive',
    label: '방어형',
    desc: '하락장 대비 현금·예적금 55% 확보 (증권 20 · 연금 20 · 예적금 30 · 현금 25 · 대체 5)',
    weights: { ast_sec: 20, ast_pen: 20, ast_dep: 30, ast_cash: 25, ast_etc: 5 }
  },
  {
    id: 'allweather',
    label: '올웨더 분산',
    desc: '전 자산군 고른 분산 + 대체자산 10% (증권 35 · 연금 25 · 예적금 20 · 현금 10 · 대체 10)',
    weights: { ast_sec: 35, ast_pen: 25, ast_dep: 20, ast_cash: 10, ast_etc: 10 }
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

function classifyTagBucket(tagKey) {
  if (tagKey === REB_OTHER_TAG_KEY || tagKey === '#미분류') return 'etc';
  if (/채권|국채|회사채|현금|예수금|파킹|CMA|MMF|예금|단기|달러|금현물|안전자산/i.test(tagKey)) return 'safe';
  if (/배당|인컴|리츠|REIT|커버드콜|고배당|월배당|분배/i.test(tagKey)) return 'dividend';
  return 'growth';
}

function applyAssetScenario(scenarioId, items, targetsMap) {
  const sc = REB_ASSET_SCENARIOS.find(s => s.id === scenarioId);
  if (!sc || !items.length) return;

  const totalCur = items.reduce((s, it) => s + it.currentValue, 0);
  const reItem = items.find(it => it.key === 'ast_re');
  let reFixedPct = 0;
  if (reItem && totalCur > 0) {
    reFixedPct = Number(((reItem.currentValue / totalCur) * 100).toFixed(1));
  }
  const remPct = Math.max(0, 100 - reFixedPct);
  const finItems = items.filter(it => it.key !== 'ast_re');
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

  // Group visible items by semantic bucket
  const grouped = { growth: [], dividend: [], safe: [], etc: [] };
  items.forEach(it => {
    grouped[classifyTagBucket(it.key)].push(it);
  });

  // Preserve small 'etc' weight (5% or current share up to 10%) if etc row exists alongside core buckets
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

function collectRebalanceAssetItems(includeRealEstate) {
  const y = Number(state.currentYear) || new Date().getFullYear();
  const m = Number(state.currentMonth) || (new Date().getMonth() + 1);
  const defs = [
    { key: 'ast_sec', name: '증권 (주식/ETF)', color: '#2563eb' },
    { key: 'ast_pen', name: '연금 (연금저축/IRP)', color: '#7c3aed' },
    { key: 'ast_dep', name: '예적금', color: '#0ea5e9' },
    { key: 'ast_cash', name: '유동성 (입출금/CMA)', color: '#0d9488' },
    { key: 'ast_etc', name: '대체/기타자산', color: '#f59e0b' }
  ];
  if (includeRealEstate) {
    defs.push({ key: 'ast_re', name: '부동산', color: '#64748b' });
  }
  const cats = state.categories && Array.isArray(state.categories.asset) ? state.categories.asset : [];
  return defs.map(d => {
    const cat = cats.find(c => c && c.id === d.key);
    const val = cat && typeof getCatValue === 'function' ? Math.max(0, Math.round(Number(getCatValue(cat, y, m)) || 0)) : 0;
    return { key: d.key, name: d.name, color: d.color, currentValue: val };
  }).filter(x => x.currentValue > 0 || x.key === 'ast_sec' || x.key === 'ast_pen' || x.key === 'ast_cash');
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
    Object.values(meta).forEach(info => {
      if (!info) return;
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

function computeRebalancePlan(items, targetsMap, calcMode, extraCash) {
  const totalCur = items.reduce((s, it) => s + it.currentValue, 0);
  const addCash = Math.max(0, Math.round(Number(extraCash) || 0));
  const totalAfter = totalCur + addCash;
  const targetSum = items.reduce((s, it) => s + Math.max(0, Number(targetsMap[it.key]) || 0), 0);

  const rows = items.map(it => {
    const curPct = totalCur > 0 ? (it.currentValue / totalCur) * 100 : 0;
    const tgtPct = Math.max(0, Number(targetsMap[it.key]) || 0);
    const normW = targetSum > 0 ? (tgtPct / targetSum) : 0;
    const idealAfterAmt = Math.round(totalAfter * normW);
    const rawDiff = idealAfterAmt - it.currentValue;
    return {
      ...it,
      curPct,
      tgtPct,
      idealAfterAmt,
      rawDiff,
      actionAmt: 0,
      afterAmt: it.currentValue,
      afterPct: curPct
    };
  });

  if (calcMode === 'full') {
    rows.forEach(r => {
      r.actionAmt = r.rawDiff;
      r.afterAmt = Math.max(0, r.currentValue + r.actionAmt);
      r.afterPct = totalAfter > 0 ? (r.afterAmt / totalAfter) * 100 : 0;
    });
  } else {
    const posDeficits = rows.map(r => Math.max(0, r.rawDiff));
    const sumDef = posDeficits.reduce((s, v) => s + v, 0);
    let allocated = 0;
    rows.forEach((r, idx) => {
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
      r.afterAmt = r.currentValue + r.actionAmt;
      r.afterPct = totalAfter > 0 ? (r.afterAmt / totalAfter) * 100 : 0;
    });
  }

  return { rows, totalCur, totalAfter, addCash, targetSum };
}

function initTargetsFromCurrent(items, targetsMap) {
  const tot = items.reduce((s, it) => s + it.currentValue, 0);
  if (tot <= 0) return;
  let sum = 0;
  items.forEach((it, idx) => {
    if (idx === items.length - 1) {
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
    items = collectRebalanceAssetItems(cfg.includeRealEstate);
    targetsMap = cfg.assetTargets;
  }

  const hasAnyTarget = items.some(it => Number(targetsMap[it.key]) > 0);
  if (!hasAnyTarget && items.length) {
    initTargetsFromCurrent(items, targetsMap);
  }

  const plan = computeRebalancePlan(items, targetsMap, cfg.calcMode, cfg.extraCash);
  const sumDiff = Number((100 - plan.targetSum).toFixed(1));
  const isSumOk = Math.abs(sumDiff) < 0.11;
  const sumBadgeHtml = isSumOk
    ? `<span class="cat-level-pill" style="color:var(--col-income);">목표 합계 100% ✓</span>`
    : `<span class="cat-level-pill" style="color:var(--col-expense);">목표 합계 ${plan.targetSum.toFixed(1)}% (${sumDiff > 0 ? `${sumDiff}% 부족` : `${Math.abs(sumDiff)}% 초과`})</span>`;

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

  // Tag selector panel (only in tag mode — shows ALL tags including 2nd/3rd tags!)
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
        const gapPct = r.curPct - r.tgtPct;
        const gapTxt = `${gapPct >= 0 ? '+' : ''}${gapPct.toFixed(1)}%p`;
        const gapCol = Math.abs(gapPct) < 1 ? 'var(--text-muted)' : (gapPct > 0 ? 'var(--col-expense)' : 'var(--col-asset)');
        let actionBadge = `<span style="color:var(--text-muted); font-weight:700;">유지</span>`;
        if (r.actionAmt > 0) {
          actionBadge = `<strong style="color:var(--col-income);">+${fmtNum(r.actionAmt)}원 매수</strong>`;
        } else if (r.actionAmt < 0) {
          actionBadge = `<strong style="color:var(--col-expense);">-${fmtNum(Math.abs(r.actionAmt))}원 매도</strong>`;
        }
        return `
          <tr>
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
            <td style="text-align:center;">
              <div style="display:inline-flex; align-items:center; gap:3px;">
                <input type="number" step="0.5" min="0" max="100" data-reb-target="${rebEsc(r.key)}" value="${Number(r.tgtPct) || 0}" style="width:58px; padding:3px 5px; text-align:right; border:1px solid var(--border); border-radius:6px; background:var(--surface); color:var(--text); font-weight:700;" />
                <span style="font-size:11px; color:var(--text-muted);">%</span>
              </div>
            </td>
            <td style="text-align:right; color:${gapCol}; font-weight:700;">${gapTxt}</td>
            <td style="text-align:right; font-variant-numeric:tabular-nums;">${actionBadge}</td>
            <td style="text-align:right; font-weight:700; color:var(--col-teal);">${r.afterPct.toFixed(1)}%</td>
          </tr>
        `;
      }).join('')
    : `<tr><td colspan="7" style="text-align:center; padding:18px; color:var(--text-muted);">표시할 보유 자산 데이터가 없습니다.</td></tr>`;

  const buildBarHtml = (valKey) => plan.rows.map(r => {
    const w = valKey === 'cur' ? r.curPct : (plan.targetSum > 0 ? (r.tgtPct / plan.targetSum) * 100 : 0);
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
            <div class="kpi-sub">${plan.rows.length}개 항목</div>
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

          <!-- 목표비중 시나리오 프리셋 (v37.97) -->
          <div style="display:flex; flex-direction:column; gap:5px; padding-top:8px; border-top:1px dashed var(--border);">
            <div style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:6px;">
              <div style="display:inline-flex; align-items:center; gap:5px; flex-wrap:wrap;">
                <span style="font-size:11.5px; font-weight:800; color:var(--text-sub);">🎯 추천 시나리오</span>
                ${scenarioBtnsHtml}
              </div>
              ${activeScenarioObj ? `<span style="font-size:10.5px; color:var(--col-teal); font-weight:700;">${rebEsc(activeScenarioObj.desc)}</span>` : ''}
            </div>
          </div>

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
  container.querySelectorAll('[data-reb-scenario]').forEach(btn => {
    btn.addEventListener('click', () => {
      const scId = btn.dataset.rebScenario;
      if (cfg.mode === 'tag') {
        applyTagScenario(scId, items, targetsMap);
        cfg.activeTagScenarioByScope[cfg.tagScope] = scId;
      } else {
        applyAssetScenario(scId, items, targetsMap);
        cfg.activeAssetScenario = scId;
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
      initTargetsFromCurrent(nextItems, targetsMap);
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
        const nextItems = collectRebalanceAssetItems(cfg.includeRealEstate);
        applyAssetScenario(cfg.activeAssetScenario, nextItems, cfg.assetTargets);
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
      initTargetsFromCurrent(items, targetsMap);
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
      const s = items.reduce((acc, it) => acc + Math.max(0, Number(targetsMap[it.key]) || 0), 0);
      if (s <= 0) {
        initTargetsFromCurrent(items, targetsMap);
      } else {
        let accSum = 0;
        items.forEach((it, idx) => {
          if (idx === items.length - 1) {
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
