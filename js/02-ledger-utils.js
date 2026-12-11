/* js/02-ledger-utils.js — 증권·할부·가상임대 원장 재계산 엔진, 포맷·날짜·카드실적 유틸, 시세 동기화 */

/* ================= SECURITIES LEDGER REPLAY ENGINE =================
   Recomputes avgPrice (moving average, resets to fresh start if qty hits 0),
   qty, account cash (예수금), pension YTD deposits (연말정산 잔여한도),
   and syncs totals into Dashboard & Invest Analysis.
*/
function recomputeSecuritiesFromLedger() {
  const secGroup = (state.assetDetails || []).find(g => g.catId === 'ast_sec');
  const penGroup = (state.assetDetails || []).find(g => g.catId === 'ast_pen');
  if (!secGroup || !penGroup) return;

  // 1. Preserve any latest synced curPrice by key
  const lastCurPriceMap = new Map();
  [...secGroup.items, ...penGroup.items].forEach(it => {
    const k = `${it.institution}|${it.account}|${it.name}`;
    if (it.curPrice > 0) lastCurPriceMap.set(k, it.curPrice);
  });

  // 2. Initialize account metadata from investAccounts
  secGroup.accountMeta = {};
  penGroup.accountMeta = {};
  (state.investAccounts || []).forEach(acc => {
    const k = `${acc.institution}|${acc.account}`;
    const meta = {
      cash: Number(acc.baseCash) || 0,
      isPension: !!acc.isPension,
      taxLimit: Number(acc.taxLimit) || 0,
      ytdDeposit: Number(acc.baseYtdDeposit) || 0,
      taxType: acc.taxType || ''
    };
    if (acc.groupCatId === 'ast_pen') penGroup.accountMeta[k] = meta;
    else secGroup.accountMeta[k] = meta;
  });

  // 3. Clone base holdings into working map
  const holdingMap = new Map();
  const seedGroup = (grp) => {
    (grp.baseItems || []).forEach(b => {
      const k = `${b.institution}|${b.account}|${b.name}`;
      const clone = JSON.parse(JSON.stringify(b));
      clone._groupCatId = grp.catId;
      if (lastCurPriceMap.has(k)) clone.curPrice = lastCurPriceMap.get(k);
      holdingMap.set(k, clone);
    });
  };
  seedGroup(secGroup);
  seedGroup(penGroup);

  // 4. Replay secTransactions chronologically
  const sortedTxs = (state.secTransactions || []).slice().sort((a, b) => {
    if (a.date !== b.date) return a.date.localeCompare(b.date);
    return (a.createdAt || 0) - (b.createdAt || 0);
  });

  const curYear = Number(state.currentYear);
  const cutoffYM = ymKey(state.currentYear, state.currentMonth);

  sortedTxs.forEach(tx => {
    const txYM = (tx.date || '').slice(0, 7);
    if (txYM && txYM > cutoffYM) return; // 미래 예정 거래는 선택 월 기준에서 제외
    const acctKey = `${tx.institution}|${tx.account}`;
    const accInfo = (state.investAccounts || []).find(a => a.institution === tx.institution && a.account === tx.account);
    const groupCatId = tx.groupCatId || (accInfo ? accInfo.groupCatId : 'ast_sec');
    const targetGroup = groupCatId === 'ast_pen' ? penGroup : secGroup;

    if (!targetGroup.accountMeta[acctKey]) {
      targetGroup.accountMeta[acctKey] = {
        cash: 0,
        isPension: groupCatId === 'ast_pen',
        taxLimit: 0,
        ytdDeposit: 0,
        taxType: ''
      };
    }
    const acctMeta = targetGroup.accountMeta[acctKey];
    const txYear = Number((tx.date || '').slice(0, 4));

    if (tx.txType === 'deposit') {
      const amt = Number(tx.amount) || 0;
      acctMeta.cash += amt;
      if (acctMeta.isPension && txYear === curYear) {
        acctMeta.ytdDeposit += amt;
      }
      return;
    }

    if (tx.txType === 'withdraw') {
      const amt = Number(tx.amount) || 0;
      acctMeta.cash -= amt;
      if (acctMeta.isPension && txYear === curYear) {
        acctMeta.ytdDeposit = Math.max(0, acctMeta.ytdDeposit - amt);
      }
      return;
    }

    if (tx.txType === 'dividend') {
      const amt = Number(tx.amount) || 0;
      acctMeta.cash += amt;
      return;
    }

    // buy / sell (with fee & sell tax)
    const hKey = `${tx.institution}|${tx.account}|${tx.itemName}`;
    const qty = Number(tx.qty) || 0;
    const price = Number(tx.price) || 0;
    const tradeAmt = Number(tx.amount) || Math.round(qty * price);
    const feeKrw = Number(tx.fee) || 0;
    const taxKrw = Number(tx.tax) || 0;

    if (tx.txType === 'buy') {
      const buyCostTotal = tradeAmt + feeKrw;
      acctMeta.cash -= buyCostTotal;

      let h = holdingMap.get(hKey);
      if (!h) {
        h = {
          institution: tx.institution,
          account: tx.account,
          name: tx.itemName,
          ticker: tx.ticker || '',
          tags: Array.isArray(tx.tags) ? tx.tags : [],
          qty: 0,
          avgPrice: 0,
          curPrice: lastCurPriceMap.get(hKey) || price,
          _groupCatId: groupCatId
        };
        holdingMap.set(hKey, h);
      }

      // Fresh start if qty === 0 (brand new or previously sold out completely)
      if (h.qty <= 0) {
        h.qty = qty;
        h.avgPrice = qty > 0 ? (buyCostTotal / qty) : price;
      } else {
        const totalCost = h.qty * h.avgPrice + buyCostTotal;
        h.qty += qty;
        h.avgPrice = totalCost / h.qty;
      }

      if (tx.ticker) h.ticker = tx.ticker;
      if (tx.tags && tx.tags.length && (!h.tags || !h.tags.length)) h.tags = tx.tags;
      if (!h.curPrice || h.curPrice <= 0) h.curPrice = price;
      return;
    }

    if (tx.txType === 'sell') {
      const sellNetProceeds = Math.max(0, tradeAmt - feeKrw - taxKrw);
      acctMeta.cash += sellNetProceeds;

      const h = holdingMap.get(hKey);
      if (!h) return;
      h.qty = Math.max(0, h.qty - qty);
      // Sold out completely -> reset avgPrice to 0 so next buy starts fresh!
      if (h.qty <= 0) {
        h.qty = 0;
        h.avgPrice = 0;
      }
    }
  });

  // 5. Commit active holdings (qty > 0) back into secGroup.items and penGroup.items
  secGroup.items = [];
  penGroup.items = [];
  holdingMap.forEach(h => {
    if (h.qty > 0) {
      const clean = {
        institution: h.institution,
        account: h.account,
        name: h.name,
        ticker: h.ticker || '',
        tags: h.tags || [],
        qty: h.qty,
        avgPrice: Math.round(h.avgPrice),
        curPrice: Math.round(h.curPrice)
      };
      if (h._groupCatId === 'ast_pen') penGroup.items.push(clean);
      else secGroup.items.push(clean);
    }
  });

  // 6. Sync current month asset category history totals
  const curKey = ymKey(state.currentYear, state.currentMonth);
  [secGroup, penGroup].forEach(grp => {
    const cat = (state.categories.asset || []).find(c => c.id === grp.catId);
    if (cat) {
      cat.history = cat.history || {};
      cat.history[curKey] = calcAssetGroupTotal(grp);
    }
  });
}

/* ================= CARD INSTALLMENT DEBT AUTO-ENGINE (v18) =================
   Computes remaining unpaid installment principal for each month from expenseTransactions
   where installment > 1, and syncs directly to Dashboard Debt '카드할부' (dbt_3).
*/
function recomputeCardInstallmentDebt() {
  const cardDebtCat = (state.categories.debt || []).find(c => c.id === 'dbt_3' || c.name === '카드할부');
  if (!cardDebtCat) return;

  const instTxs = (state.expenseTransactions || []).filter(tx => (Number(tx.installment) || 1) > 1);
  const months = getLastNMonths(state.currentYear, state.currentMonth, 6);
  cardDebtCat.history = cardDebtCat.history || {};

  months.forEach(mo => {
    let remTotal = 0;
    instTxs.forEach(tx => {
      if (!tx.date) return;
      const [sy, sm] = tx.date.split('-').map(Number);
      const totalM = Number(tx.installment) || 1;
      const elapsed = (mo.y - sy) * 12 + (mo.m - sm);
      // 당월 1회차 결제분 제외 후 남은 미청구 할부 원금
      const remMonths = totalM - 1 - elapsed;
      if (elapsed >= 0 && remMonths > 0) {
        remTotal += Math.round((Number(tx.netAmount) || 0) * (remMonths / totalM));
      }
    });
    cardDebtCat.history[mo.key] = remTotal;
  });

  const curKey = ymKey(state.currentYear, state.currentMonth);
  const curVal = cardDebtCat.history[curKey] || 0;
  cardDebtCat.reason = curVal > 0
    ? `카드 할부 사용내역에서 잔여 할부 원금(${fmtNum(curVal)}원)이 자동 계산되었습니다.`
    : '현재 남은 카드 할부 잔액이 없습니다.';
}

/* ================= VIRTUAL RENT INCOME AUTO-ENGINE (v18) =================
   Generates monthly virtual (book-only, no-cashflow) rental income on each contract day
   from 임대보증금 debts using 전월세전환율, and reflects book income in '임대소득'.
*/
function recomputeVirtualRentIncome() {
  const virtualList = [];
  const monthlyVirtualMap = {};

  const depositDebts = (state.debtTransactions || []).filter(tx =>
    tx.category === '임대보증금' && (tx.action || 'start') === 'start' && (Number(tx.amount) || 0) > 0 && (Number(tx.rate) || 0) > 0 && tx.startDate && tx.endDate
  );

  depositDebts.forEach(tx => {
    const [sy, sm, sd] = tx.startDate.split('-').map(Number);
    const [ey, em, ed] = tx.endDate.split('-').map(Number);
    const monthlyAmt = Math.round((Number(tx.amount) || 0) * ((Number(tx.rate) || 0) / 100) / 12);
    if (monthlyAmt <= 0) return;

    let cy = sy, cm = sm;
    let guard = 0;
    while ((cy < ey || (cy === ey && cm <= em)) && guard < 240) {
      const day = Math.min(sd, daysInMonth(cy, cm));
      const iso = `${cy}-${pad2(cm)}-${pad2(day)}`;
      if (iso >= tx.startDate && iso <= tx.endDate) {
        const ym = ymKey(cy, cm);
        monthlyVirtualMap[ym] = (monthlyVirtualMap[ym] || 0) + monthlyAmt;
        virtualList.push({
          id: `vinc_${tx.id}_${ym}`,
          sourceDebtId: tx.id,
          isVirtual: true,
          noCashflow: true,
          date: iso,
          user: tx.debtor || '본인',
          cat1: '사업소득',
          cat2: '전월세전환 가상수익',
          propertyName: tx.propertyName || '임대 물건',
          bank: '장부상 수익',
          account: '현금흐름 없음',
          amount: monthlyAmt,
          rate: Number(tx.rate) || 0,
          depositAmount: Number(tx.amount) || 0,
          includeTax: false,
          memo: `${tx.propertyName || '임대보증금'} 보증금 ${fmtCompact(tx.amount)} × 연 ${Number(tx.rate).toFixed(2)}% ÷ 12`,
          createdAt: 0
        });
      }
      cm += 1;
      if (cm > 12) { cm = 1; cy += 1; }
      guard += 1;
    }
  });

  state.virtualIncomeTransactions = virtualList;

  // Sync active 임대보증금 totals onto matching realestate items in assetDetails
  const reGrp = (state.assetDetails || []).find(g => g.type === 'realestate');
  const activeCutoffYM = ymKey(state.currentYear, state.currentMonth);
  if (reGrp && Array.isArray(reGrp.items)) {
    const depByProp = {};
    depositDebts.forEach(tx => {
      const sYM = (tx.startDate || '').slice(0, 7);
      const eYM = (tx.endDate || '').slice(0, 7);
      if (sYM && sYM > activeCutoffYM) return;
      if (eYM && eYM < activeCutoffYM) return;
      const nm = (tx.propertyName || '').trim();
      if (nm) depByProp[nm] = (depByProp[nm] || 0) + (Number(tx.amount) || 0);
    });
    reGrp.items.forEach(it => {
      if (depByProp[it.name] !== undefined) {
        it.deposit = depByProp[it.name];
      } else if (it.sourceAssetTxId) {
        it.deposit = 0;
      }
    });
  }

  // Sync virtual book income into Dashboard '사업소득' (inc_3) without altering baseHistory cash rent
  const rentCat = (state.categories.income || []).find(c => c.id === 'inc_3' || c.name === '사업소득' || c.name === '임대소득');
  if (rentCat) {
    if (!rentCat.baseHistory) {
      rentCat.baseHistory = JSON.parse(JSON.stringify(rentCat.history || {}));
    }
    const allKeys = new Set([...Object.keys(rentCat.baseHistory), ...Object.keys(monthlyVirtualMap), ymKey(state.currentYear, state.currentMonth)]);
    const nextHistory = {};
    allKeys.forEach(k => {
      const [ky, km] = k.split('-').map(Number);
      const baseVal = getMapValue(rentCat.baseHistory, ky, km);
      const vVal = monthlyVirtualMap[k] || 0;
      nextHistory[k] = baseVal + vVal;
    });
    rentCat.history = nextHistory;

    const curKey = ymKey(state.currentYear, state.currentMonth);
    const curVirt = monthlyVirtualMap[curKey] || 0;
    if (curVirt > 0) {
      rentCat.reason = `임대 월세 등 사업소득에 임대보증금 전월세전환 가상수익(+${fmtNum(curVirt)}원, 장부상 수익)이 합산되었습니다.`;
    }
  }
}

function getVirtualIncomeForMonth(y, m) {
  const key = ymKey(y, m);
  return (state.virtualIncomeTransactions || [])
    .filter(v => (v.date || '').startsWith(key))
    .reduce((s, v) => s + (Number(v.amount) || 0), 0);
}

function recomputeAllDerivedLedgers() {
  recomputeSecuritiesFromLedger();
  recomputeCardInstallmentDebt();
  recomputeVirtualRentIncome();
}

/* Helpers */
function pad2(n) { return String(n).padStart(2, '0'); }
function ymKey(y, m) { return `${y}-${pad2(m)}`; }
function fmtNum(n) { return Math.round(n).toLocaleString('ko-KR'); }

function parseNum(val) {
  const cleaned = String(val ?? '').replace(/,/g, '').trim();
  if (!cleaned) return 0;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

function formatCommaInputStr(raw, allowDecimal = false) {
  let s = String(raw ?? '').replace(/,/g, '');
  if (allowDecimal) {
    s = s.replace(/[^0-9.]/g, '');
    const parts = s.split('.');
    const intPart = parts[0].replace(/^0+(?=\d)/, '');
    const formattedInt = intPart ? Number(intPart).toLocaleString('ko-KR') : (parts.length > 1 ? '0' : '');
    if (parts.length > 1) {
      return `${formattedInt}.${parts.slice(1).join('')}`;
    }
    return formattedInt;
  } else {
    s = s.replace(/[^0-9]/g, '');
    if (!s) return '';
    return Number(s).toLocaleString('ko-KR');
  }
}

function setCommaVal(elOrId, val, allowDecimal = false) {
  const el = typeof elOrId === 'string' ? document.getElementById(elOrId) : elOrId;
  if (!el) return;
  if (val === '' || val === null || val === undefined) { el.value = ''; return; }
  el.value = formatCommaInputStr(val, allowDecimal);
}

function bindCommaInputs() {
  document.querySelectorAll('[data-comma-input]').forEach(inp => {
    const allowDec = inp.dataset.commaInput === 'dec';
    inp.addEventListener('input', () => {
      const raw = inp.value;
      const start = inp.selectionStart ?? raw.length;
      const digitsBeforeCursor = raw.slice(0, start).replace(/[^0-9.]/g, '').length;
      const formatted = formatCommaInputStr(raw, allowDec);
      if (inp.value !== formatted) {
        inp.value = formatted;
        let pos = 0, seen = 0;
        while (pos < formatted.length && seen < digitsBeforeCursor) {
          if (/[0-9.]/.test(formatted[pos])) seen++;
          pos++;
        }
        try { inp.setSelectionRange(pos, pos); } catch (e) {}
      }
    });
  });
}
function fmtCompact(v) {
  const abs = Math.abs(v);
  const sign = v < 0 ? '-' : '';
  if (abs >= 100000000) return `${sign}${(abs / 100000000).toFixed(2)}억`;
  if (abs >= 10000) return `${sign}${Math.round(abs / 10000).toLocaleString('ko-KR')}만`;
  return `${sign}${fmtNum(abs)}`;
}
function profitClass(val) { return val > 0 ? 'delta-up' : (val < 0 ? 'delta-down' : 'delta-flat'); }
function profitSign(val) { return val > 0 ? '+' : (val < 0 ? '-' : ''); }

function getTodayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function shiftYM(y, m, offset) {
  let total = y * 12 + (m - 1) + offset;
  return { y: Math.floor(total / 12), m: (total % 12) + 1 };
}
function getPrevYM(y, m, offset = 1) { return shiftYM(y, m, -offset); }
function getNextYM(y, m, offset = 1) { return shiftYM(y, m, offset); }

function getLastNMonths(y, m, count) {
  const arr = [];
  for (let i = count - 1; i >= 0; i--) {
    const p = getPrevYM(y, m, i);
    arr.push({ y: p.y, m: p.m, key: ymKey(p.y, p.m), short: `${p.m}월` });
  }
  return arr;
}

function getMapValue(map, y, m) {
  const key = ymKey(y, m);
  if (map && map[key] !== undefined) return map[key];
  const keys = Object.keys(map || {}).sort();
  if (!keys.length) return 0;
  let fallback = 0;
  let found = false;
  for (const k of keys) {
    if (k <= key) { fallback = map[k]; found = true; }
  }
  return found ? fallback : 0;
}

function getHistoryValue(obj, y, m) { return getMapValue(obj.history, y, m); }
function getPerfValue(prod, y, m) { return prod.perfHistory ? getMapValue(prod.perfHistory, y, m) : getHistoryValue(prod, y, m); }
function getCatValue(cat, y, m) { return getHistoryValue(cat, y, m); }
function getSectionTotal(secKey, y, m) { return (state.categories[secKey] || []).reduce((sum, c) => sum + getCatValue(c, y, m), 0); }

function formatDelta(cur, prev) {
  const diff = cur - prev;
  const pct = prev === 0 ? (cur === 0 ? 0 : 100) : (diff / Math.abs(prev)) * 100;
  let cls = 'delta-flat', arrow = '─';
  if (diff > 0) { cls = 'delta-up'; arrow = '▲'; }
  else if (diff < 0) { cls = 'delta-down'; arrow = '▼'; }
  return { diff, pct, cls, amountText: diff === 0 ? '0' : `${arrow}${fmtNum(Math.abs(diff))}`, pctText: `(${Math.abs(pct).toFixed(1)}%)` };
}

function evalPerfTiers(amount, tiers) {
  const sorted = (tiers || []).slice().sort((a, b) => (Number(a.amount) || 0) - (Number(b.amount) || 0));
  if (!sorted.length) {
    return { hasTiers: false, isNoPerf: true, passedStep: 0, totalSteps: 0, activeTier: null, minTierAmount: 0, pct: 100, tagCls: 'none', shortTag: '무실적 (실적무관)' };
  }
  let passedIdx = -1;
  sorted.forEach((t, i) => { if (amount >= (Number(t.amount) || 0)) passedIdx = i; });
  const passedStep = passedIdx + 1;
  const totalSteps = sorted.length;
  const activeTier = passedIdx >= 0 ? sorted[passedIdx] : null;
  const minTierAmount = Number(sorted[0].amount) || 0;
  const nextTier = passedIdx + 1 < totalSteps ? sorted[passedIdx + 1] : null;
  const refTarget = nextTier ? (Number(nextTier.amount) || 0) : (Number(sorted[totalSteps - 1].amount) || 0);
  const pct = refTarget > 0 ? (amount / refTarget) * 100 : 100;
  if (passedStep === 0) {
    return { hasTiers: true, isNoPerf: false, passedStep: 0, totalSteps, activeTier: null, minTierAmount, pct, tagCls: 'warn', shortTag: `미달 ${pct.toFixed(0)}%` };
  }
  const stepStr = passedStep === totalSteps ? `${passedStep}/${totalSteps}단계 최고` : `${passedStep}/${totalSteps}단계`;
  return { hasTiers: true, isNoPerf: false, passedStep, totalSteps, activeTier, minTierAmount, pct, tagCls: 'ok', shortTag: `${stepStr} (${pct.toFixed(0)}%)` };
}

function resolveCardTierStatus(prod, targetYear, targetMonth, overridePerfAmt = null) {
  if (!prod) {
    return { isNoPerf: true, missed: false, passedStep: 0, totalSteps: 0, perfBasis: 'prev_perf', basisLabel: '전월실적', evalPerfAmt: 0, prevPerfAmt: 0, minTierAmount: 0, activeTier: null, cardTotalLimit: 0, label: '실적무관' };
  }
  const perfBasis = prod.perfBasis === 'cur_bill' ? 'cur_bill' : 'prev_perf';
  const isCurBill = perfBasis === 'cur_bill';
  const basisLabel = isCurBill ? '금월 회수금액' : '전월실적';
  const prevYM = getPrevYM(targetYear, targetMonth, 1);
  const evalPerfAmt = overridePerfAmt !== null
    ? Number(overridePerfAmt)
    : (isCurBill ? getPerfValue(prod, targetYear, targetMonth) : getPerfValue(prod, prevYM.y, prevYM.m));
  const tiers = Array.isArray(prod.perfTiers) ? prod.perfTiers : [];
  const ev = evalPerfTiers(evalPerfAmt, tiers);

  if (!ev.hasTiers) {
    return {
      isNoPerf: true,
      missed: false,
      passedStep: 0,
      totalSteps: 0,
      perfBasis,
      basisLabel,
      evalPerfAmt,
      prevPerfAmt: evalPerfAmt,
      minTierAmount: 0,
      activeTier: null,
      cardTotalLimit: Number(prod.noPerfTotalLimit) || 0,
      label: '무실적 카드'
    };
  }

  if (ev.passedStep === 0) {
    return {
      isNoPerf: false,
      missed: true,
      passedStep: 0,
      totalSteps: ev.totalSteps,
      perfBasis,
      basisLabel,
      evalPerfAmt,
      prevPerfAmt: evalPerfAmt,
      minTierAmount: ev.minTierAmount,
      activeTier: null,
      cardTotalLimit: 0,
      label: `${basisLabel} 미달 (${fmtCompact(evalPerfAmt)} / ${fmtCompact(ev.minTierAmount)})`
    };
  }

  const activeTier = ev.activeTier;
  const tierAmtLabel = (Number(activeTier.amount) || 0) === 0 ? '무실적' : `${Math.round(activeTier.amount / 10000)}만↑`;
  return {
    isNoPerf: false,
    missed: false,
    passedStep: ev.passedStep,
    totalSteps: ev.totalSteps,
    perfBasis,
    basisLabel,
    evalPerfAmt,
    prevPerfAmt: evalPerfAmt,
    minTierAmount: ev.minTierAmount,
    activeTier,
    cardTotalLimit: Number(activeTier.totalLimit) || 0,
    label: `${isCurBill ? '금월회수 ' : ''}${ev.passedStep}단계 (${tierAmtLabel})`
  };
}

function resolveServiceEffectiveRule(bc, tierStatus) {
  const calcMode = bc && bc.calcMode === 'fixed' ? 'fixed' : 'rate';
  if (!bc) return { limit: 0, rate: 0, fixedAmount: 0, calcMode, fromTier: false };
  if (tierStatus && tierStatus.missed) {
    return { limit: 0, rate: 0, fixedAmount: 0, calcMode, fromTier: true, missed: true };
  }
  if (bc.useTierDiff && tierStatus && !tierStatus.isNoPerf && tierStatus.passedStep > 0 && Array.isArray(bc.tierRules) && bc.tierRules.length) {
    const rule = bc.tierRules.find(r => Number(r.step) === tierStatus.passedStep)
      || bc.tierRules[Math.min(tierStatus.passedStep - 1, bc.tierRules.length - 1)];
    if (rule) {
      return {
        limit: Number(rule.limit) || 0,
        rate: Number(rule.rate) || 0,
        fixedAmount: Number(rule.fixedAmount) || 0,
        calcMode,
        fromTier: true,
        missed: false
      };
    }
  }
  return {
    limit: Number(bc.limit) || 0,
    rate: Number(bc.discountRate) || 0,
    fixedAmount: Number(bc.fixedAmount) || 0,
    calcMode,
    fromTier: false,
    missed: false
  };
}

function moveArrayItem(arr, fromIdx, toIdx) {
  if (fromIdx < 0 || toIdx < 0 || fromIdx >= arr.length || toIdx >= arr.length || fromIdx === toIdx) return false;
  const [moved] = arr.splice(fromIdx, 1);
  arr.splice(toIdx, 0, moved);
  return true;
}

function showToast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.remove('show'), 2200);
}

/* Header Buttons: Reorder & Today Month (당월) */
const globalReorderBtn = document.getElementById('globalReorderBtn');
globalReorderBtn.addEventListener('click', () => {
  reorderMode = !reorderMode;
  globalReorderBtn.classList.toggle('active', reorderMode);
  globalReorderBtn.textContent = reorderMode ? '순서완료' : '순서편집';
  renderAll();
  if (reorderMode) showToast('순서편집 모드: 버튼(◀▶/▲▼) 또는 드래그로 순서를 변경하세요.');
});

document.getElementById('todayMonthBtn').addEventListener('click', () => {
  const now = new Date();
  state.currentYear = now.getFullYear();
  state.currentMonth = now.getMonth() + 1;
  recomputeAllDerivedLedgers();
  saveState();
  renderAll();
  showToast(`오늘 기준 당월(${state.currentYear}.${pad2(state.currentMonth)})로 이동했습니다.`);
});

function enableDragScroll(el) {
  let isDown = false, startX = 0, scrollStart = 0, moved = false;
  el.addEventListener('mousedown', e => {
    if (reorderMode) return;
    isDown = true; moved = false;
    startX = e.pageX - el.offsetLeft;
    scrollStart = el.scrollLeft;
    el.classList.add('dragging');
  });
  const stop = () => {
    if (!isDown) return;
    isDown = false;
    el.classList.remove('dragging');
    if (moved) {
      el.dataset.justDragged = '1';
      setTimeout(() => { delete el.dataset.justDragged; }, 60);
    }
  };
  el.addEventListener('mouseleave', stop);
  el.addEventListener('mouseup', stop);
  el.addEventListener('mousemove', e => {
    if (!isDown) return;
    const x = e.pageX - el.offsetLeft;
    const walk = x - startX;
    if (Math.abs(walk) > 6) moved = true;
    el.scrollLeft = scrollStart - walk;
  });
}

/* ================= WEB TICKER PRICE SYNC ================= */
async function fetchYahooPrice(ticker) {
  const targetUrl = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}?interval=1d&range=5d`;
  const endpoints = [
    `https://corsproxy.io/?${encodeURIComponent(targetUrl)}`,
    `https://api.allorigins.win/raw?url=${encodeURIComponent(targetUrl)}`
  ];
  for (const url of endpoints) {
    try {
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) continue;
      const data = await res.json();
      const meta = data && data.chart && data.chart.result && data.chart.result[0] && data.chart.result[0].meta;
      if (meta && typeof meta.regularMarketPrice === 'number' && meta.regularMarketPrice > 0) {
        return Math.round(meta.regularMarketPrice);
      }
    } catch (e) {}
  }
  return null;
}

async function syncAllTickerPrices(targetCatId = null) {
  const groups = (state.assetDetails || []).filter(g =>
    (g.type === 'securities' || g.type === 'pension') && (!targetCatId || g.catId === targetCatId)
  );
  const itemsWithTicker = [];
  groups.forEach(g => {
    (g.items || []).forEach(it => { if (it.ticker && it.ticker.trim()) itemsWithTicker.push({ group: g, item: it }); });
  });
  if (!itemsWithTicker.length) { showToast('티커가 등록된 종목이 없습니다.'); return; }

  showToast(`웹 시세 동기화 중... (${itemsWithTicker.length}종목)`);
  let successCount = 0;
  await Promise.all(itemsWithTicker.map(async ({ item }) => {
    const price = await fetchYahooPrice(item.ticker.trim());
    if (price !== null) { item.curPrice = price; successCount++; }
  }));

  const key = ymKey(state.currentYear, state.currentMonth);
  groups.forEach(g => {
    const cat = (state.categories.asset || []).find(c => c.id === g.catId);
    if (cat) { cat.history = cat.history || {}; cat.history[key] = calcAssetGroupTotal(g); }
  });

  const now = new Date();
  const stamp = `${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
  if (successCount > 0) {
    state.lastPriceSync = `${state.currentYear}.${pad2(state.currentMonth)} ${stamp} (${successCount}/${itemsWithTicker.length} 성공)`;
    saveState();
    renderAll();
    if (document.getElementById('assetDetailModal').classList.contains('open')) renderAssetDetailModal();
    showToast(`시세 동기화 완료: ${successCount}/${itemsWithTicker.length}개 종목 반영`);
  } else {
    showToast('네트워크/CORS 제한으로 실시간 시세를 가져오지 못했습니다.');
  }
}
