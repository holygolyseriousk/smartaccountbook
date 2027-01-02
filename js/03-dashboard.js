/* js/03-dashboard.js — 사용자 복수 필터, 대시보드 렌더링·상세 모달, 원UI 연월·날짜 휠 피커 */

/* ================= MULTI-USER FILTER ENGINE (v33: 대시보드 & 소비분석 복수선택) ================= */
let selectedUserFilter = new Set(); // empty = 전체 (모든 사용자)
function _escDash(s) {
  return typeof escapeHtml === 'function'
    ? escapeHtml(s)
    : String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function getAllKnownUserEntries() {
  ensureUsersList(state);
  const map = new Map();
  (state.users || []).forEach((u, idx) => {
    map.set(u.name, { name: u.name, color: u.color || USER_COLOR_PALETTE[idx % USER_COLOR_PALETTE.length] });
  });
  const scanName = nm => {
    if (!nm || map.has(nm)) return;
    map.set(nm, { name: nm, color: USER_COLOR_PALETTE[map.size % USER_COLOR_PALETTE.length] });
  };
  (state.expenseTransactions || []).forEach(t => scanName(t.user));
  (state.incomeTransactions || []).forEach(t => scanName(t.user));
  (state.debtTransactions || []).forEach(t => scanName(t.debtor));
  (state.assetTransactions || []).forEach(t => scanName(t.owner));
  (state.payrollRecords || []).forEach(p => scanName(p.user));
  (state.leaseContracts || []).forEach(l => scanName(l.user));
  (state.fxTransactions || []).forEach(f => scanName(f.user));
  return [...map.values()];
}

function isUserFilterActive() {
  return selectedUserFilter.size > 0;
}

function isUserSelected(userName) {
  if (!isUserFilterActive()) return true;
  const nm = userName || (state.users && state.users[0] && state.users[0].name) || '본인';
  return selectedUserFilter.has(nm);
}

function getSelectedUsersLabel() {
  if (!isUserFilterActive()) return '전체';
  return [...selectedUserFilter].join(' · ');
}

function toggleUserFilterSelection(userName) {
  const allUsers = getAllKnownUserEntries().map(u => u.name);
  if (userName === '__ALL__') {
    selectedUserFilter.clear();
  } else {
    if (selectedUserFilter.has(userName)) {
      selectedUserFilter.delete(userName);
    } else {
      selectedUserFilter.add(userName);
    }
    if (selectedUserFilter.size >= allUsers.length && allUsers.length > 0) {
      selectedUserFilter.clear();
    }
  }
  renderUserFilterBars();
  renderDashboard();
  renderExpenseAnalysis();
}

function renderUserFilterBarInto(elId) {
  const el = document.getElementById(elId);
  if (!el) return;
  const users = getAllKnownUserEntries();
  const isAll = !isUserFilterActive();

  const pillsHtml = users.map(u => {
    const isAct = !isAll && selectedUserFilter.has(u.name);
    return `
      <button type="button" class="uf-pill ${isAct ? 'active' : ''}" data-uf-user="${_escDash(u.name)}" style="--uf-col:${u.color};">
        <span class="user-dot" style="background:${u.color};"></span>
        <span>${_escDash(u.name)}</span>
      </button>
    `;
  }).join('');

  const statusHtml = !isAll
    ? `<span class="uf-status-note">${selectedUserFilter.size}명 선택</span>`
    : '';

  el.innerHTML = `
    <span class="uf-label">사용자</span>
    <button type="button" class="uf-pill ${isAll ? 'active' : ''}" data-uf-user="__ALL__" style="--uf-col: var(--col-slate);">전체</button>
    ${pillsHtml}
    ${statusHtml}
  `;

  el.querySelectorAll('[data-uf-user]').forEach(btn => {
    btn.addEventListener('click', () => toggleUserFilterSelection(btn.dataset.ufUser));
  });
}

function renderUserFilterBars() {
  renderUserFilterBarInto('dashUserFilterBar');
  renderUserFilterBarInto('expUserFilterBar');
}

function getFilteredCatValue(secKey, cat, y, m) {
  if (!isUserFilterActive()) return getCatValue(cat, y, m);
  const key = ymKey(y, m);
  const primaryUser = (state.users && state.users[0] && state.users[0].name) || '본인';

  const cutoffIso = typeof getActiveCutoffDateISO === 'function' ? getActiveCutoffDateISO() : `${y}-${pad2(m)}-31`;

  if (secKey === 'expense') {
    return (state.expenseTransactions || []).reduce((sum, tx) => {
      if (tx.isVoucherCharge) return sum;
      if (tx.cat1 !== cat.name) return sum;
      if (!isUserSelected(tx.user || primaryUser)) return sum;
      if (tx.date && tx.date > cutoffIso) return sum;
      let delta = 0;
      if ((tx.date || '').startsWith(key)) delta += (Number(tx.netAmount) || 0);
      if (tx.isCancelled && typeof getExpenseCancellationInfo === 'function') {
        const cInfo = getExpenseCancellationInfo(tx);
        if (cInfo.isCancelled && cInfo.cancelYM === key && (!cInfo.cancelDate || cInfo.cancelDate <= cutoffIso)) delta -= cInfo.cancelAmount;
      }
      return sum + delta;
    }, 0);
  }

  if (secKey === 'income') {
    const cashSum = (state.incomeTransactions || []).reduce((sum, tx) => {
      if (tx.cat1 !== cat.name) return sum;
      if (!(tx.date || '').startsWith(key) || (tx.date && tx.date > cutoffIso)) return sum;
      if (!isUserSelected(tx.user || primaryUser)) return sum;
      return sum + (Number(tx.amount) || 0);
    }, 0);
    const virtSum = (state.virtualIncomeTransactions || []).reduce((sum, tx) => {
      if (tx.cat1 !== cat.name) return sum;
      if (!(tx.date || '').startsWith(key) || (tx.date && tx.date > cutoffIso)) return sum;
      if (!isUserSelected(tx.user || primaryUser)) return sum;
      return sum + (Number(tx.amount) || 0);
    }, 0);
    const divSum = (cat.id === 'inc_2' || cat.name === '금융소득')
      ? (state.secTransactions || []).reduce((sum, tx) => {
          if (tx.txType !== 'dividend') return sum;
          if (!(tx.date || '').startsWith(key) || (tx.date && tx.date > cutoffIso)) return sum;
          if (!isUserSelected(tx.user || primaryUser)) return sum;
          return sum + (Number(tx.amount) || 0);
        }, 0)
      : 0;
    const depIntSum = (cat.id === 'inc_2' || cat.name === '금융소득')
      ? (state.autoDepositInterestTxs || []).reduce((sum, tx) => {
          if (!(tx.date || '').startsWith(key) || (tx.date && tx.date > cutoffIso)) return sum;
          if (!isUserSelected(tx.user || primaryUser)) return sum;
          return sum + (Number(tx.amount) || 0);
        }, 0)
      : 0;
    const capGainSum = (cat.id === 'inc_4' || cat.name === '양도·기타소득')
      ? Math.max(0, (state.secTransactions || []).reduce((sum, tx) => {
          if (tx.txType !== 'sell') return sum;
          const accInfo = (state.investAccounts || []).find(a => a.institution === tx.institution && a.account === tx.account);
          if (isTaxExemptInvestAccount(accInfo, tx)) return sum;
          if (!(tx.date || '').startsWith(key) || (tx.date && tx.date > cutoffIso)) return sum;
          if (!isUserSelected(tx.user || primaryUser)) return sum;
          return sum + (Number(tx._realizedGain) || 0);
        }, 0))
      : 0;
    const fxGainSum = (cat.id === 'inc_4' || cat.name === '양도·기타소득') && typeof getFxRealizedGainMapByYM === 'function'
      ? Math.max(0, Number(getFxRealizedGainMapByYM(isUserSelected)[key]) || 0)
      : 0;
    const penPayoutSum = (cat.id === 'inc_5' || cat.name === '연금소득')
      ? (state.secTransactions || []).reduce((sum, tx) => {
          if (!(typeof isPensionPayoutTx === 'function' && isPensionPayoutTx(tx))) return sum;
          if (!(tx.date || '').startsWith(key) || (tx.date && tx.date > cutoffIso)) return sum;
          if (!isUserSelected(tx.user || primaryUser)) return sum;
          return sum + (Number(tx.amount) || 0);
        }, 0)
      : 0;
    return cashSum + virtSum + divSum + depIntSum + capGainSum + fxGainSum + penPayoutSum;
  }

  if (secKey === 'asset') {
    // Securities & Pension accounts belong to primary user by default
    if (cat.id === 'ast_sec' || cat.id === 'ast_pen') {
      return isUserSelected(primaryUser) ? getCatValue(cat, y, m) : 0;
    }
    if ((cat.id === 'ast_dep' || cat.name === '예적금') && typeof computeDepositContractsAsOf === 'function') {
      const maxD = typeof daysInMonth === 'function' ? daysInMonth(y, m) : new Date(y, m, 0).getDate();
      const isCurMo = (y === state.currentYear && m === state.currentMonth);
      const cutoff = (isCurMo && typeof getActiveCutoffDateISO === 'function')
        ? getActiveCutoffDateISO()
        : `${y}-${pad2(m)}-${pad2(maxD)}`;
      const res = computeDepositContractsAsOf(cutoff, isUserSelected, { capInstallmentToCutoff: !isCurMo });
      return res.hasAny ? res.totalActiveBalance : 0;
    }
    if ((cat.id === 'ast_cash' || cat.name === '유동성 (입출금/CMA)') && typeof computeLinkedCashAccountsAsOf === 'function') {
      const maxD = typeof daysInMonth === 'function' ? daysInMonth(y, m) : new Date(y, m, 0).getDate();
      const cutoff = (y === state.currentYear && m === state.currentMonth && typeof getActiveCutoffDateISO === 'function')
        ? getActiveCutoffDateISO()
        : `${y}-${pad2(m)}-${pad2(maxD)}`;
      const res = computeLinkedCashAccountsAsOf(cutoff, isUserSelected);
      return res.hasAny ? res.total : 0;
    }
    if ((cat.id === 'ast_etc' || cat.name === '대체/기타자산') && typeof computePrepaidAssetAccountsAsOf === 'function') {
      const maxD = typeof daysInMonth === 'function' ? daysInMonth(y, m) : new Date(y, m, 0).getDate();
      const cutoff = (y === state.currentYear && m === state.currentMonth && typeof getActiveCutoffDateISO === 'function')
        ? getActiveCutoffDateISO()
        : `${y}-${pad2(m)}-${pad2(maxD)}`;
      const invBal = (state.assetTransactions || []).reduce((sum, tx) => {
        if (tx.category !== cat.name) return sum;
        if (typeof isPrepaidAssetTx === 'function' && isPrepaidAssetTx(tx)) return sum;
        if (typeof isMileageAssetTx === 'function' && isMileageAssetTx(tx)) return sum;
        if ((tx.date || '') > cutoff) return sum;
        if (!isUserSelected(tx.owner || primaryUser)) return sum;
        const dir = (tx.action || 'acquire') === 'dispose' ? -1 : 1;
        return sum + dir * (Number(tx.amount) || 0);
      }, 0);
      const ppRes = computePrepaidAssetAccountsAsOf(cutoff, isUserSelected);
      const fxRes = typeof computeFxWalletsAsOf === 'function' ? computeFxWalletsAsOf(cutoff, isUserSelected) : { totalEvalKrw: 0 };
      const milRes = typeof computeMileageWalletsAsOf === 'function' ? computeMileageWalletsAsOf(cutoff, isUserSelected) : { includedEvalKrw: 0 };
      const recRes = typeof computeLinkedCashAccountsAsOf === 'function' ? computeLinkedCashAccountsAsOf(cutoff, isUserSelected) : { receivableTotal: 0 };
      return Math.max(0, invBal) + ppRes.total + (Number(fxRes.totalEvalKrw) || 0) + (Number(milRes.includedEvalKrw) || 0) + (Number(recRes.receivableTotal) || 0);
    }
    const txBal = (state.assetTransactions || []).reduce((sum, tx) => {
      if (tx.category !== cat.name) return sum;
      if (((tx.date || '').slice(0, 7)) > key) return sum;
      if (!isUserSelected(tx.owner || primaryUser)) return sum;
      const dir = (tx.action || 'acquire') === 'dispose' ? -1 : 1;
      return sum + dir * (Number(tx.amount) || 0);
    }, 0);
    return Math.max(0, txBal);
  }

  if (secKey === 'debt') {
    if (cat.id === 'dbt_3' || cat.name === '카드할부') {
      let remTotal = 0;
      (state.expenseTransactions || []).forEach(tx => {
        if ((Number(tx.installment) || 1) <= 1 || !tx.date) return;
        if (!isUserSelected(tx.user || primaryUser)) return;
        if (typeof getCardInstallmentRemainingAsOf === 'function') {
          remTotal += getCardInstallmentRemainingAsOf(tx, y, m).remAmount;
        }
      });
      return remTotal;
    }
    if (typeof computeDebtCatBalancesAsOf === 'function') {
      const maxD = typeof daysInMonth === 'function' ? daysInMonth(y, m) : new Date(y, m, 0).getDate();
      const cutoff = (y === state.currentYear && m === state.currentMonth && typeof getActiveCutoffDateISO === 'function')
        ? getActiveCutoffDateISO()
        : `${y}-${pad2(m)}-${pad2(maxD)}`;
      const res = computeDebtCatBalancesAsOf(cutoff, isUserSelected);
      return res.catsWithTxs.has(cat.name) ? Math.max(0, Math.round(res.catBalanceSum[cat.name] || 0)) : 0;
    }
    const txBal = (state.debtTransactions || []).reduce((sum, tx) => {
      if (tx.category !== cat.name) return sum;
      if (((tx.startDate || '').slice(0, 7)) > key) return sum;
      if (!isUserSelected(tx.debtor || primaryUser)) return sum;
      const act = tx.action || 'start';
      if (act === 'adjust') return sum;
      const dir = act === 'repay' ? -1 : 1;
      return sum + dir * (Number(tx.amount) || 0);
    }, 0);
    return Math.max(0, txBal);
  }

  return getCatValue(cat, y, m);
}

function getFilteredSectionTotal(secKey, y, m) {
  if (!isUserFilterActive()) return getSectionTotal(secKey, y, m);
  return (state.categories[secKey] || []).reduce((sum, c) => sum + getFilteredCatValue(secKey, c, y, m), 0);
}

function getFilteredVirtualIncomeForMonth(y, m) {
  const key = ymKey(y, m);
  const primaryUser = (state.users && state.users[0] && state.users[0].name) || '본인';
  return (state.virtualIncomeTransactions || [])
    .filter(v => (v.date || '').startsWith(key) && isUserSelected(v.user || primaryUser))
    .reduce((s, v) => s + (Number(v.amount) || 0), 0);
}

/* ================= 1. DASHBOARD ================= */
let dragCardInfo = null;

function renderDashboard() {
  if (typeof recomputeNonSecAssetDetails === 'function') recomputeNonSecAssetDetails();
  renderUserFilterBarInto('dashUserFilterBar');
  const { currentYear: y, currentMonth: m } = state;
  const prev = getPrevYM(y, m, 1);
  const hdrIso = typeof getActiveCutoffDateISO === 'function' ? getActiveCutoffDateISO() : `${y}-${pad2(m)}-01`;
  const hdrDot = hdrIso.replace(/-/g, '.');
  const isCompactHdr = typeof window !== 'undefined' && window.innerWidth <= 640;
  document.getElementById('headerDateLabel').textContent = isCompactHdr ? hdrDot.slice(2) : hdrDot;
  const _hdrTitleEl = document.querySelector('.header-title');
  if (_hdrTitleEl) _hdrTitleEl.textContent = isCompactHdr ? '관리앱' : '가계자산관리앱';
  const ml = document.getElementById('inputMonthLabel');
  if (ml) ml.textContent = hdrDot;
  const _tBtn = document.getElementById('todayMonthBtn');
  const _meBtn = document.getElementById('monthEndBtn');
  const _realTodayIso = typeof getTodayISO === 'function' ? getTodayISO() : '';
  const _curMaxD = typeof daysInMonth === 'function' ? daysInMonth(y, m) : new Date(y, m, 0).getDate();
  const _curMonthEndIso = `${y}-${pad2(m)}-${pad2(_curMaxD)}`;
  if (_tBtn) _tBtn.classList.toggle('is-active', !!_realTodayIso && hdrIso === _realTodayIso);
  if (_meBtn) _meBtn.classList.toggle('is-active', hdrIso === _curMonthEndIso);

  const container = document.getElementById('dashboardContainer');
  container.innerHTML = '';

  ['income', 'expense', 'asset', 'debt'].forEach(secKey => {
    const meta = SECTION_META[secKey];
    const cats = state.categories[secKey] || [];
    const totalCur = getFilteredSectionTotal(secKey, y, m);
    const totalPrev = getFilteredSectionTotal(secKey, prev.y, prev.m);
    const totalRef = cats.reduce((s, c) => s + (Number(c.ref) || 0), 0);
    const totalDelta = formatDelta(totalCur, totalPrev);

    const row = document.createElement('div');
    row.className = 'section-row';
    row.style.setProperty('--sec-color', meta.colorVar);

    const divider = document.createElement('div');
    divider.className = 'section-divider';
    divider.innerHTML = `<div class="section-label-vertical">${meta.label}</div><div class="section-colorbar"></div>`;

    const scroller = document.createElement('div');
    scroller.className = 'cards-scroller';
    enableDragScroll(scroller);

    scroller.appendChild(createCardEl({
      name: `${meta.label.replace('현황', '')} 합계`,
      amount: totalCur,
      delta: totalDelta,
      pctText: totalCur > 0 ? '100.0%' : '0.0%',
      ref: totalRef,
      isTotal: true,
      secKey,
      idx: -1,
      totalCount: cats.length,
      onClick: () => { if (!scroller.dataset.justDragged && !reorderMode) openDetailModal(secKey, null); }
    }));

    cats.forEach((cat, idx) => {
      const curVal = getFilteredCatValue(secKey, cat, y, m);
      const prevVal = getFilteredCatValue(secKey, cat, prev.y, prev.m);
      const delta = formatDelta(curVal, prevVal);
      const sharePct = totalCur > 0 ? (curVal / totalCur) * 100 : 0;

      scroller.appendChild(createCardEl({
        name: cat.name,
        amount: curVal,
        delta,
        pctText: `${sharePct.toFixed(1)}%`,
        ref: Number(cat.ref) || 0,
        isTotal: false,
        secKey,
        idx,
        totalCount: cats.length,
        onClick: () => { if (!scroller.dataset.justDragged && !reorderMode) openDetailModal(secKey, cat.id); }
      }));
    });

    row.appendChild(divider);
    row.appendChild(scroller);
    container.appendChild(row);
  });

  if (typeof renderDashboardAnnualAnalysis === 'function') {
    renderDashboardAnnualAnalysis();
  }
}

/* ================= DASHBOARD ANNUAL GRAPHICAL ANALYSIS (v36.55 · v37.78 지출 2그룹 세부 항목 드릴다운) ================= */
let dashAnnualMode = 'cashflow'; // 'cashflow' | 'networth' | 'breakdown'
let dashAnnualBarStyle = 'grouped'; // 'grouped' (지출 2그룹 · 기본) | 'stacked' (대분류 전체) | 'total' (합계 2색)
let dashAnnualHighlightCat = null; // { sec: 'income' | 'expense', name: string } | null
let dashAnnualDrillView = 'split'; // 'split' (항목별 분리 그래프 · 기본) | 'stacked' (그룹 내 누적 그래프)
let dashAnnualDrillSubCat = null; // 그룹 내 누적 그래프에서 선택한 세부 대분류명
let dashAnnualNwIncludeValuation = false; // 자산·부채 ROI에 시세·평가변동 포함 여부
let dashAnnualYearOverride = null;
let dashAnnualSelectedMonth = null;

// 소득(한색 계열 5색) · 지출(난색/대비 계열 7색) 대분류 고정 팔레트 및 하단 기준선 정렬 순서
const DASH_ANNUAL_INC_COLOR_MAP = {
  '근로소득': '#10b981',
  '사업소득': '#14b8a6',
  '금융소득': '#0ea5e9',
  '연금소득': '#06b6d4',
  '양도·기타소득': '#3b82f6',
  '가상수익': '#f59e0b'
};
const DASH_ANNUAL_INC_FALLBACK = ['#22c55e', '#0284c7', '#0d9488', '#6366f1', '#38bdf8'];
const DASH_ANNUAL_INC_ORDER = ['근로소득', '사업소득', '금융소득', '연금소득', '양도·기타소득', '가상수익'];

const DASH_ANNUAL_EXP_COLOR_MAP = {
  '주거/통신': '#64748b',
  '식비': '#f43f5e',
  '교통/차량': '#f97316',
  '생활/의료': '#ec4899',
  '쇼핑': '#eab308',
  '여가/취미': '#8b5cf6',
  '세금/납부': '#dc2626'
};
const DASH_ANNUAL_EXP_FALLBACK = ['#fb7185', '#fb923c', '#a855f7', '#d97706', '#94a3b8'];
const DASH_ANNUAL_EXP_ORDER = ['주거/통신', '식비', '교통/차량', '생활/의료', '쇼핑', '여가/취미', '세금/납부'];

// v37.74: 지출 2그룹 묶음 — 하단 '필수·고정' (주거/통신 · 세금/납부 · 생활/의료) vs 상단 '변동·소비' (나머지 전체)
const DASH_ANNUAL_EXP_ESSENTIAL_SET = new Set(['주거/통신', '세금/납부', '생활/의료']);
const DASH_ANNUAL_EXP_GROUP_ORDER = ['필수·고정', '변동·소비'];
const DASH_ANNUAL_EXP_GROUP_META = {
  '필수·고정': { color: '#64748b', desc: '주거/통신 · 세금/납부 · 생활/의료' },
  '변동·소비': { color: '#f43f5e', desc: '식비 · 교통/차량 · 여가/취미 · 쇼핑 등' }
};

function getAnnualExpGroupName(catName) {
  return DASH_ANNUAL_EXP_ESSENTIAL_SET.has(catName) ? '필수·고정' : '변동·소비';
}

function getAnnualCatColor(secKey, catName, extraIdx = 0) {
  if (secKey === 'income') {
    if (DASH_ANNUAL_INC_COLOR_MAP[catName]) return DASH_ANNUAL_INC_COLOR_MAP[catName];
    return DASH_ANNUAL_INC_FALLBACK[Math.abs(extraIdx) % DASH_ANNUAL_INC_FALLBACK.length];
  }
  if (DASH_ANNUAL_EXP_GROUP_META[catName]) return DASH_ANNUAL_EXP_GROUP_META[catName].color;
  if (DASH_ANNUAL_EXP_COLOR_MAP[catName]) return DASH_ANNUAL_EXP_COLOR_MAP[catName];
  return DASH_ANNUAL_EXP_FALLBACK[Math.abs(extraIdx) % DASH_ANNUAL_EXP_FALLBACK.length];
}

function sortAnnualCatNames(secKey, names) {
  const orderRef = secKey === 'income' ? DASH_ANNUAL_INC_ORDER : DASH_ANNUAL_EXP_ORDER;
  return names.slice().sort((a, b) => {
    const ia = orderRef.indexOf(a);
    const ib = orderRef.indexOf(b);
    if (ia >= 0 && ib >= 0) return ia - ib;
    if (ia >= 0) return a === '가상수익' ? 1 : -1;
    if (ib >= 0) return b === '가상수익' ? -1 : 1;
    return a.localeCompare(b, 'ko');
  });
}

// v37.35: 연간 실제 저축액 월별 집계 (예적금 순납입 + 개인연금 순입금 · 회사 퇴직연금 DC 및 퇴직금 전용 IRP 제외)
function isEmployerRetirementAccount(accInfo, tx = null) {
  const pool = [
    accInfo && accInfo.productName,
    accInfo && accInfo.account,
    accInfo && Array.isArray(accInfo.hashtags) ? accInfo.hashtags.join(' ') : '',
    tx && tx.productName,
    tx && tx.account,
    tx && tx.memo
  ].filter(Boolean).join(' ');
  if (/(퇴직연금\s*\(?DC\)?|푸른씨앗|퇴직급여|\bDC\b)/i.test(pool)) return true;
  const acctPool = `${(accInfo && accInfo.account) || ''} ${(tx && tx.account) || ''}`;
  if (/퇴직금/.test(acctPool) && !(accInfo && accInfo.includeTaxCredit)) return true;
  return false;
}

function computeAnnualActualSavingsByMonth(targetYear) {
  const depByMo = {};
  const penByMo = {};
  for (let mo = 1; mo <= 12; mo++) {
    depByMo[mo] = 0;
    penByMo[mo] = 0;
  }

  const primaryUser = (state.users && state.users[0] && state.users[0].name) || '본인';
  const yearPrefix = `${targetYear}-`;

  // 1) 예적금 순납입 (정기예금 가입/해지 + 적금·청약 회차별 납입)
  (state.assetTransactions || []).forEach(tx => {
    if (!tx || tx.isBalanceSnapshot || tx.isPrepaidSnapshot || tx.isCardBillPayment || tx.isVoucherRedeem) return;
    const cat = String(tx.category || '').trim();
    if (!/예금|적금|예적금|청약/.test(cat)) return;
    if (!isUserSelected(tx.owner || primaryUser)) return;
    const act = tx.action || 'acquire';
    const dt = String(tx.date || '').trim();
    if (!dt) return;
    const textPool = `${tx.account || ''} ${tx.itemName || ''}`;
    const dType = tx.depositType || (/적금|청약/.test(textPool) ? 'installment' : 'deposit');

    if (act === 'acquire' && dType === 'installment' && Number(tx.monthlyAmount) > 0 && Array.isArray(tx.paidRounds)) {
      const [sy, sm] = dt.split('-').map(Number);
      const mAmt = Math.round(Number(tx.monthlyAmount) || 0);
      const rDates = (tx.roundDates && typeof tx.roundDates === 'object') ? tx.roundDates : {};
      tx.paidRounds.forEach(rNo => {
        const rn = Number(rNo);
        if (!(rn >= 1)) return;
        let ry = 0, rm = 0;
        const rIso = rDates[String(rn)] || rDates[rn];
        if (rIso && String(rIso).length >= 7) {
          ry = Number(String(rIso).slice(0, 4));
          rm = Number(String(rIso).slice(5, 7));
        } else if (sy && sm) {
          const moObj = shiftYM(sy, sm, rn - 1);
          ry = moObj.y;
          rm = moObj.m;
        }
        if (ry === targetYear && rm >= 1 && rm <= 12) {
          depByMo[rm] += mAmt;
        }
      });
    } else if (dt.startsWith(yearPrefix)) {
      const rm = Number(dt.slice(5, 7));
      const amt = Math.round(Number(tx.amount) || 0);
      if (rm >= 1 && rm <= 12) {
        depByMo[rm] += (act === 'acquire' ? amt : -amt);
      }
    }
  });

  // 2) 개인연금 순입금 (연금저축1·2 + 개인 세액공제 IRP · 회사 DC 및 퇴직금 전용 IRP 제외)
  (state.secTransactions || []).forEach(tx => {
    if (!tx || (tx.txType !== 'deposit' && tx.txType !== 'withdraw')) return;
    const dt = String(tx.date || '').trim();
    if (!dt.startsWith(yearPrefix)) return;
    if (!isUserSelected(tx.user || primaryUser)) return;
    const accInfo = (state.investAccounts || []).find(a => a.institution === tx.institution && a.account === tx.account);
    const grpId = tx.groupCatId || (accInfo ? accInfo.groupCatId : '');
    const isPen = grpId === 'ast_pen' || !!(accInfo && accInfo.isPension);
    if (!isPen) return;
    if (isEmployerRetirementAccount(accInfo, tx)) return;
    const rm = Number(dt.slice(5, 7));
    const amt = Math.round(Number(tx.amount) || 0);
    if (rm >= 1 && rm <= 12) {
      penByMo[rm] += (tx.txType === 'deposit' ? amt : -amt);
    }
  });

  return { depByMo, penByMo };
}

function computeAnnualDashboardData(targetYear) {
  const curY = Number(state.currentYear) || new Date().getFullYear();
  const curM = Number(state.currentMonth) || (new Date().getMonth() + 1);
  const ufActive = isUserFilterActive();

  const priceMap = new Map();
  if (state.secPriceCache && typeof state.secPriceCache === 'object') {
    Object.entries(state.secPriceCache).forEach(([k, v]) => {
      if (Number(v) > 0) priceMap.set(k, Number(v));
    });
  }
  (state.assetDetails || []).forEach(g => {
    if (g.catId !== 'ast_sec' && g.catId !== 'ast_pen') return;
    (g.items || []).forEach(it => {
      if (Number(it.curPrice) > 0) priceMap.set(`${it.institution}|${it.account}|${it.name}`, Number(it.curPrice));
    });
  });

  const maxStockMonth = targetYear < curY ? 12 : (targetYear === curY ? curM : 0);
  const { depByMo, penByMo } = computeAnnualActualSavingsByMonth(targetYear);
  const primaryUser = (state.users && state.users[0] && state.users[0].name) || '본인';
  const incCatList = state.categories.income || [];
  const expCatList = state.categories.expense || [];
  const incYearTotals = {};
  const expYearTotals = {};
  const expGroupYearTotals = { '필수·고정': 0, '변동·소비': 0 };
  const monthsData = [];

  for (let mo = 1; mo <= 12; mo++) {
    const ymStr = ymKey(targetYear, mo);
    const virtByCat = {};
    (state.virtualIncomeTransactions || []).forEach(v => {
      if (!v || !(v.date || '').startsWith(ymStr)) return;
      if (ufActive && !isUserSelected(v.user || primaryUser)) return;
      const cn = v.cat1 || '사업소득';
      virtByCat[cn] = (virtByCat[cn] || 0) + (Number(v.amount) || 0);
    });

    const incByCat = {};
    let cashIncFromCats = 0;
    incCatList.forEach(c => {
      const rawV = Math.max(0, getFilteredCatValue('income', c, targetYear, mo));
      const vSub = Math.max(0, virtByCat[c.name] || 0);
      const netCashV = Math.max(0, rawV - vSub);
      if (netCashV > 0) {
        incByCat[c.name] = netCashV;
        incYearTotals[c.name] = (incYearTotals[c.name] || 0) + netCashV;
        cashIncFromCats += netCashV;
      }
    });

    const expByCat = {};
    const expByGroup = { '필수·고정': 0, '변동·소비': 0 };
    let expFromCats = 0;
    expCatList.forEach(c => {
      const ev = Math.max(0, getFilteredCatValue('expense', c, targetYear, mo));
      if (ev > 0) {
        expByCat[c.name] = ev;
        expYearTotals[c.name] = (expYearTotals[c.name] || 0) + ev;
        const gName = getAnnualExpGroupName(c.name);
        expByGroup[gName] = (expByGroup[gName] || 0) + ev;
        expGroupYearTotals[gName] = (expGroupYearTotals[gName] || 0) + ev;
        expFromCats += ev;
      }
    });

    const inc = getFilteredSectionTotal('income', targetYear, mo);
    const virtInc = ufActive
      ? getFilteredVirtualIncomeForMonth(targetYear, mo)
      : (typeof getVirtualIncomeForMonth === 'function' ? getVirtualIncomeForMonth(targetYear, mo) : 0);
    if (virtInc > 0) {
      incByCat['가상수익'] = virtInc;
      incYearTotals['가상수익'] = (incYearTotals['가상수익'] || 0) + virtInc;
    }
    const cashInc = Math.max(0, inc - virtInc);
    const exp = getFilteredSectionTotal('expense', targetYear, mo);
    const netSave = inc - exp; // 수지차액 (수입 - 지출 산식 유지)
    const cashNetSave = cashInc - exp;
    const depSave = depByMo[mo] || 0;
    const penSave = penByMo[mo] || 0;
    const actualSave = depSave + penSave; // v37.35: 실제 저축액 (예적금 + 개인연금)

    let asset = null;
    let debt = null;
    let assetByCat = null;
    let debtSplit = null;
    if (mo <= maxStockMonth) {
      assetByCat = { ast_sec: 0, ast_pen: 0, ast_re: 0, ast_dep: 0, ast_cash: 0, ast_etc: 0 };
      debtSplit = { interestDebt: 0, zeroIntDebt: 0, rentDeposit: 0, cardInst: 0 };
      const isZeroIntDebtCat = (c) => (c.id === 'dbt_3' || c.name === '카드할부' || c.name === '임대보증금');
      const mapAssetKey = (c) => {
        if (c.id === 'ast_sec' || /증권/.test(c.name)) return 'ast_sec';
        if (c.id === 'ast_pen' || /연금/.test(c.name)) return 'ast_pen';
        if (c.id === 'ast_re' || c.name === '부동산') return 'ast_re';
        if (c.id === 'ast_dep' || /예적금|예금|적금/.test(c.name)) return 'ast_dep';
        if (c.id === 'ast_cash' || /유동성|입출금|CMA/.test(c.name)) return 'ast_cash';
        return 'ast_etc';
      };

      if (ufActive) {
        let aSum = 0;
        (state.categories.asset || []).forEach(c => {
          const v = Math.max(0, getFilteredCatValue('asset', c, targetYear, mo));
          aSum += v;
          assetByCat[mapAssetKey(c)] += v;
        });
        let dSum = 0;
        (state.categories.debt || []).forEach(c => {
          const v = Math.max(0, getFilteredCatValue('debt', c, targetYear, mo));
          dSum += v;
          if (c.name === '임대보증금') { debtSplit.zeroIntDebt += v; debtSplit.rentDeposit += v; }
          else if (c.id === 'dbt_3' || c.name === '카드할부') { debtSplit.zeroIntDebt += v; debtSplit.cardInst += v; }
          else { debtSplit.interestDebt += v; }
        });
        asset = Math.round(aSum);
        debt = Math.round(dSum);
      } else if (targetYear === curY && mo === curM) {
        let aSum = 0;
        (state.categories.asset || []).forEach(c => {
          const v = Math.max(0, getCatValue(c, targetYear, mo));
          aSum += v;
          assetByCat[mapAssetKey(c)] += v;
        });
        let dSum = 0;
        (state.categories.debt || []).forEach(c => {
          const v = Math.max(0, getCatValue(c, targetYear, mo));
          dSum += v;
          if (c.name === '임대보증금') { debtSplit.zeroIntDebt += v; debtSplit.rentDeposit += v; }
          else if (c.id === 'dbt_3' || c.name === '카드할부') { debtSplit.zeroIntDebt += v; debtSplit.cardInst += v; }
          else { debtSplit.interestDebt += v; }
        });
        asset = Math.round(aSum);
        debt = Math.round(dSum);
      } else if (typeof computeSecAndPenTotalsAsOf === 'function') {
        const maxD = typeof daysInMonth === 'function' ? daysInMonth(targetYear, mo) : new Date(targetYear, mo, 0).getDate();
        const moEndIso = `${targetYear}-${pad2(mo)}-${pad2(maxD)}`;
        const mk = ymKey(targetYear, mo);

        const sp = computeSecAndPenTotalsAsOf(moEndIso, priceMap);
        const npsVal = typeof computeNationalPensionTotalAsOf === 'function' ? computeNationalPensionTotalAsOf(mk) : 0;
        const reRes = typeof computeRealEstateTotalAsOf === 'function' ? computeRealEstateTotalAsOf(moEndIso) : { val: 0, has: false };
        const nonSec = typeof computeNonSecAssetTotalsAsOf === 'function'
          ? computeNonSecAssetTotalsAsOf(moEndIso)
          : { ast_dep: { val: 0, has: false }, ast_cash: { val: 0, has: false }, ast_etc: { val: 0, has: false } };

        const secCat = (state.categories.asset || []).find(c => c.id === 'ast_sec');
        const penCat = (state.categories.asset || []).find(c => c.id === 'ast_pen');
        const reCat  = (state.categories.asset || []).find(c => c.id === 'ast_re' || c.name === '부동산');
        const depCat = (state.categories.asset || []).find(c => c.id === 'ast_dep');
        const cashCat = (state.categories.asset || []).find(c => c.id === 'ast_cash');
        const etcCat = (state.categories.asset || []).find(c => c.id === 'ast_etc');

        const secV = Math.max(0, sp.hasSecTx ? sp.secTotal : (secCat ? getCatValue(secCat, targetYear, mo) : 0));
        const penV = Math.max(0, sp.hasPenTx ? (sp.penTotalExNps + npsVal) : Math.max(npsVal, penCat ? getCatValue(penCat, targetYear, mo) : 0));
        const reV  = Math.max(0, reRes.has ? reRes.val : (reCat ? getCatValue(reCat, targetYear, mo) : 0));
        const depV = Math.max(0, nonSec.ast_dep.has ? nonSec.ast_dep.val : (depCat ? getCatValue(depCat, targetYear, mo) : 0));
        const cashV = Math.max(0, nonSec.ast_cash.has ? nonSec.ast_cash.val : (cashCat ? getCatValue(cashCat, targetYear, mo) : 0));
        const etcV = Math.max(0, nonSec.ast_etc.has ? nonSec.ast_etc.val : (etcCat ? getCatValue(etcCat, targetYear, mo) : 0));
        assetByCat = { ast_sec: Math.round(secV), ast_pen: Math.round(penV), ast_re: Math.round(reV), ast_dep: Math.round(depV), ast_cash: Math.round(cashV), ast_etc: Math.round(etcV) };
        asset = Math.max(0, Math.round(secV + penV + reV + depV + cashV + etcV));

        const dbtRes = typeof computeDebtCatBalancesAsOf === 'function'
          ? computeDebtCatBalancesAsOf(moEndIso)
          : { catBalanceSum: {}, catsWithTxs: new Set() };
        let debtSum = 0;
        (state.categories.debt || []).forEach(c => {
          let dv = 0;
          if (c.id === 'dbt_3' || c.name === '카드할부') {
            dv = Math.max(0, getCatValue(c, targetYear, mo));
          } else if (dbtRes.catsWithTxs.has(c.name)) {
            dv = Math.max(0, Math.round(dbtRes.catBalanceSum[c.name] || 0));
          } else {
            dv = Math.max(0, getCatValue(c, targetYear, mo));
          }
          debtSum += dv;
          if (c.name === '임대보증금') { debtSplit.zeroIntDebt += dv; debtSplit.rentDeposit += dv; }
          else if (isZeroIntDebtCat(c)) { debtSplit.zeroIntDebt += dv; debtSplit.cardInst += dv; }
          else { debtSplit.interestDebt += dv; }
        });
        debt = Math.max(0, Math.round(debtSum));
      } else {
        asset = getSectionTotal('asset', targetYear, mo);
        debt = getSectionTotal('debt', targetYear, mo);
      }
    }

    const netWorth = (asset !== null && debt !== null) ? (asset - debt) : null;
    monthsData.push({
      month: mo,
      label: `${mo}월`,
      ym: ymKey(targetYear, mo),
      inc,
      virtInc,
      cashInc,
      exp,
      incByCat,
      expByCat,
      expByGroup,
      netSave,
      cashNetSave,
      depSave,
      penSave,
      actualSave,
      asset,
      debt,
      netWorth,
      assetByCat,
      debtSplit
    });
  }

  // Annual expense breakdown by category
  const expCats = (state.categories.expense || []).map(c => {
    let yrSum = 0;
    for (let mo = 1; mo <= 12; mo++) {
      yrSum += getFilteredCatValue('expense', c, targetYear, mo);
    }
    return { name: c.name, total: yrSum };
  }).filter(x => x.total > 0).sort((a, b) => b.total - a.total);

  // Active major-category metadata (ordered bottom-to-top, with fixed cool/warm palette)
  const incLegendNames = sortAnnualCatNames('income', Object.keys(incYearTotals).filter(k => incYearTotals[k] > 0));
  const expLegendNames = sortAnnualCatNames('expense', Object.keys(expYearTotals).filter(k => expYearTotals[k] > 0));
  let incExtraIdx = 0;
  const incLegend = incLegendNames.map(name => ({
    name,
    total: incYearTotals[name] || 0,
    isVirtual: name === '가상수익',
    color: getAnnualCatColor('income', name, DASH_ANNUAL_INC_COLOR_MAP[name] ? 0 : incExtraIdx++)
  }));
  let expExtraIdx = 0;
  const expLegend = expLegendNames.map(name => ({
    name,
    total: expYearTotals[name] || 0,
    color: getAnnualCatColor('expense', name, DASH_ANNUAL_EXP_COLOR_MAP[name] ? 0 : expExtraIdx++)
  }));

  const expGroupLegend = DASH_ANNUAL_EXP_GROUP_ORDER
    .filter(gn => (expGroupYearTotals[gn] || 0) > 0)
    .map(gn => ({
      name: gn,
      total: expGroupYearTotals[gn] || 0,
      color: DASH_ANNUAL_EXP_GROUP_META[gn].color,
      desc: DASH_ANNUAL_EXP_GROUP_META[gn].desc
    }));

  // Quarterly aggregation (수입·지출 비교 + 대분류별/2그룹 합계 + 실제 저축액)
  const quarters = [0, 1, 2, 3].map(qi => {
    const slice = monthsData.slice(qi * 3, qi * 3 + 3);
    const qInc = slice.reduce((s, d) => s + d.inc, 0);
    const qVirt = slice.reduce((s, d) => s + (Number(d.virtInc) || 0), 0);
    const qCashInc = slice.reduce((s, d) => s + (Number(d.cashInc) || 0), 0);
    const qExp = slice.reduce((s, d) => s + d.exp, 0);
    const qActualSave = slice.reduce((s, d) => s + (Number(d.actualSave) || 0), 0);
    const qIncByCat = {};
    const qExpByCat = {};
    const qExpByGroup = { '필수·고정': 0, '변동·소비': 0 };
    slice.forEach(d => {
      Object.entries(d.incByCat || {}).forEach(([cn, v]) => { qIncByCat[cn] = (qIncByCat[cn] || 0) + v; });
      Object.entries(d.expByCat || {}).forEach(([cn, v]) => { qExpByCat[cn] = (qExpByCat[cn] || 0) + v; });
      Object.entries(d.expByGroup || {}).forEach(([gn, v]) => { qExpByGroup[gn] = (qExpByGroup[gn] || 0) + v; });
    });
    return {
      label: `${qi + 1}분기`,
      inc: qInc,
      virtInc: qVirt,
      cashInc: qCashInc,
      exp: qExp,
      incByCat: qIncByCat,
      expByCat: qExpByCat,
      expByGroup: qExpByGroup,
      netSave: qInc - qExp,
      actualSave: qActualSave
    };
  });

  return { targetYear, maxStockMonth, monthsData, expCats, quarters, incLegend, expLegend, expGroupLegend };
}

function buildStackedBarSvgGroup({ clipId, barX, barW, baseY, maxV, plotH, segments, secKey, colLabel, totalVal, isSel, hlCat, rx = 3 }) {
  const posSegs = (segments || []).filter(s => s.val > 0);
  if (!posSegs.length || !(totalVal > 0)) return { defs: '', rects: '', topY: baseY };

  const totalH = Math.max(2, (totalVal / maxV) * plotH);
  const topY = baseY - totalH;
  const sumVals = posSegs.reduce((s, x) => s + x.val, 0) || totalVal;

  const defs = `<clipPath id="${clipId}"><rect x="${barX.toFixed(1)}" y="${topY.toFixed(1)}" width="${barW.toFixed(1)}" height="${totalH.toFixed(1)}" rx="${rx}"/></clipPath>`;

  let curBottom = baseY;
  const rectsArr = posSegs.map((seg, idx) => {
    const isLast = idx === posSegs.length - 1;
    const segH = isLast ? Math.max(0.8, curBottom - topY) : Math.max(0.8, (seg.val / sumVals) * totalH);
    const segY = isLast ? topY : (curBottom - segH);
    curBottom = segY;

    const isHlActive = !!hlCat;
    const isThisHl = isHlActive && hlCat.sec === secKey && (hlCat.name === seg.name || (seg.groupName && hlCat.name === seg.groupName));
    let op = isSel ? 0.96 : 0.84;
    if (seg.isVirtual) op = isSel ? 0.86 : 0.70;
    if (isHlActive) op = isThisHl ? 1.0 : 0.16;

    const pct = sumVals > 0 ? ((seg.val / sumVals) * 100).toFixed(1) : '0.0';
    const segTip = `${colLabel} · ${seg.name}: ${fmtNum(seg.val)}원 (${pct}%)${seg.detailNote ? ` [${seg.detailNote}]` : ''}`;
    return `<rect x="${barX.toFixed(1)}" y="${segY.toFixed(2)}" width="${barW.toFixed(1)}" height="${segH.toFixed(2)}" fill="${seg.color}" fill-opacity="${op}" stroke="var(--surface)" stroke-width="${isThisHl ? '1.1' : '0.55'}"><title>${_escDash(segTip)}</title></rect>`;
  });

  const rects = `<g clip-path="url(#${clipId})">${rectsArr.join('')}</g>`;
  return { defs, rects, topY };
}

function buildExpGroupDetailNote(expByCatMap, groupName) {
  const parts = Object.entries(expByCatMap || {})
    .filter(([cn, v]) => v > 0 && getAnnualExpGroupName(cn) === groupName)
    .sort((a, b) => b[1] - a[1])
    .map(([cn, v]) => `${cn} ${fmtCompact(v)}`);
  return parts.join(' · ');
}

function buildAnnualCashflowSvg(monthsData, selectedMo, opts = {}) {
  const barStyle = opts.barStyle || 'grouped';
  const isMultiSeg = barStyle === 'grouped' || barStyle === 'stacked';
  const incLegend = Array.isArray(opts.incLegend) ? opts.incLegend : [];
  const expLegend = Array.isArray(opts.expLegend) ? opts.expLegend : [];
  const expGroupLegend = Array.isArray(opts.expGroupLegend) ? opts.expGroupLegend : [];
  const hlCat = (isMultiSeg && opts.highlightCat) ? opts.highlightCat : null;

  const W = 1120, H = 218, padL = 18, padR = 18, padT = 32, padB = 28;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const colW = plotW / 12;

  const allVals = monthsData.flatMap(d => [(Number(d.cashInc) || 0) + (Number(d.virtInc) || 0), d.exp, Math.max(0, d.actualSave)]);
  const maxV = Math.max(...allVals, 10000);
  const yScale = v => padT + plotH - (Math.max(0, v) / maxV) * plotH;
  const baseY = padT + plotH;

  const gridLines = [0, 0.5, 1].map(r => {
    const gy = (padT + plotH * r).toFixed(1);
    return `<line x1="${padL}" y1="${gy}" x2="${W - padR}" y2="${gy}" stroke="var(--border)" stroke-dasharray="3 3" stroke-width="1"/>`;
  }).join('');

  const clipDefs = [];
  const savePts = [];
  const colsHtml = monthsData.map((d, i) => {
    const cx = padL + colW * i + colW / 2;
    const isSel = d.month === selectedMo;
    const barW = Math.min(20, colW * 0.30);

    const cashVal = Math.max(0, Number(d.cashInc) || 0);
    const virtVal = Math.max(0, Number(d.virtInc) || 0);
    const incTot = cashVal + virtVal;
    const incBarX = cx - barW - 1.5;
    const expBarX = cx + 1.5;

    let incTopY = baseY;
    let expTopY = baseY;
    let incBarsHtml = '';
    let expBarsHtml = '';

    if (isMultiSeg) {
      const incSegs = incLegend.map(item => ({
        name: item.name,
        color: item.color,
        isVirtual: !!item.isVirtual,
        val: Math.max(0, Number((d.incByCat || {})[item.name]) || 0)
      })).filter(s => s.val > 0);
      const expSegs = (() => {
        if (barStyle !== 'grouped') {
          return expLegend.map(item => ({
            name: item.name,
            color: item.color,
            val: Math.max(0, Number((d.expByCat || {})[item.name]) || 0)
          })).filter(s => s.val > 0);
        }
        const splitGroupName = (hlCat && hlCat.sec === 'expense' && DASH_ANNUAL_EXP_GROUP_META[hlCat.name]) ? hlCat.name : '';
        const out = [];
        expGroupLegend.forEach(item => {
          if (splitGroupName && item.name === splitGroupName) {
            expLegend
              .filter(catIt => getAnnualExpGroupName(catIt.name) === splitGroupName)
              .forEach(catIt => {
                const v = Math.max(0, Number((d.expByCat || {})[catIt.name]) || 0);
                if (v > 0) {
                  out.push({
                    name: catIt.name,
                    groupName: splitGroupName,
                    color: catIt.color,
                    val: v
                  });
                }
              });
          } else {
            const v = Math.max(0, Number((d.expByGroup || {})[item.name]) || 0);
            if (v > 0) {
              out.push({
                name: item.name,
                color: item.color,
                val: v,
                detailNote: buildExpGroupDetailNote(d.expByCat, item.name)
              });
            }
          }
        });
        return out;
      })();

      const incBuilt = buildStackedBarSvgGroup({
        clipId: `cfIncClip_${i}`,
        barX: incBarX,
        barW,
        baseY,
        maxV,
        plotH,
        segments: incSegs,
        secKey: 'income',
        colLabel: d.label,
        totalVal: incTot,
        isSel,
        hlCat,
        rx: 3
      });
      const expBuilt = buildStackedBarSvgGroup({
        clipId: `cfExpClip_${i}`,
        barX: expBarX,
        barW,
        baseY,
        maxV,
        plotH,
        segments: expSegs,
        secKey: 'expense',
        colLabel: d.label,
        totalVal: d.exp,
        isSel,
        hlCat,
        rx: 3
      });
      if (incBuilt.defs) clipDefs.push(incBuilt.defs);
      if (expBuilt.defs) clipDefs.push(expBuilt.defs);
      incBarsHtml = incBuilt.rects;
      expBarsHtml = expBuilt.rects;
      incTopY = incBuilt.topY;
      expTopY = expBuilt.topY;
    } else {
      const cashH = cashVal > 0 ? Math.max(2, (cashVal / maxV) * plotH) : 0;
      const virtH = virtVal > 0 ? Math.max(2, (virtVal / maxV) * plotH) : 0;
      const expH = d.exp > 0 ? Math.max(2, (d.exp / maxV) * plotH) : 0;
      const cashY = baseY - cashH;
      const virtY = cashY - virtH;
      incTopY = virtH > 0 ? virtY : cashY;
      expTopY = baseY - expH;

      const cashRect = cashH > 0
        ? `<rect x="${incBarX.toFixed(1)}" y="${cashY.toFixed(1)}" width="${barW.toFixed(1)}" height="${cashH.toFixed(1)}" rx="${virtH > 0 ? '1.5' : '3'}" fill="var(--col-income)" fill-opacity="${isSel ? '0.95' : '0.80'}"/>`
        : '';
      const virtRect = virtH > 0
        ? `<rect x="${incBarX.toFixed(1)}" y="${virtY.toFixed(1)}" width="${barW.toFixed(1)}" height="${virtH.toFixed(1)}" rx="3" fill="var(--col-debt)" fill-opacity="${isSel ? '0.88' : '0.68'}"/>`
        : '';
      incBarsHtml = `${cashRect}${virtRect}`;
      expBarsHtml = expH > 0
        ? `<rect x="${expBarX.toFixed(1)}" y="${expTopY.toFixed(1)}" width="${barW.toFixed(1)}" height="${expH.toFixed(1)}" rx="3" fill="var(--col-expense)" fill-opacity="${isSel ? '0.95' : '0.78'}"/>`
        : '';
    }

    const saveY = yScale(Math.max(0, d.actualSave));
    savePts.push({ x: cx, y: saveY, d });

    const selBg = isSel
      ? `<rect x="${(padL + colW * i + 2).toFixed(1)}" y="${padT - 6}" width="${(colW - 4).toFixed(1)}" height="${plotH + 10}" rx="8" fill="var(--col-asset)" fill-opacity="0.09" stroke="var(--col-asset)" stroke-opacity="0.35" stroke-width="1"/>`
      : '';

    let topLabel = '';
    if (hlCat) {
      const expSrcMap = barStyle === 'grouped' ? (d.expByGroup || {}) : (d.expByCat || {});
      const hlVal = hlCat.sec === 'income'
        ? Math.max(0, Number((d.incByCat || {})[hlCat.name]) || 0)
        : Math.max(0, Number(expSrcMap[hlCat.name]) || 0);
      if (hlVal > 0) {
        const hlCol = getAnnualCatColor(hlCat.sec, hlCat.name);
        const topAnchorY = Math.min(incTopY, expTopY);
        topLabel = `<text x="${cx.toFixed(1)}" y="${Math.max(12, topAnchorY - 5).toFixed(1)}" text-anchor="middle" font-size="9.5" font-weight="800" fill="${hlCol}">${fmtCompact(hlVal)}</text>`;
      }
    } else if (incTot > 0 || d.exp > 0) {
      if (incTot >= d.exp) {
        const mainY = Math.max(19, incTopY - 4);
        const virtLbl = virtVal > 0
          ? `<text x="${cx.toFixed(1)}" y="${Math.max(9, mainY - 10).toFixed(1)}" text-anchor="middle" font-size="8.5" font-weight="700" fill="var(--col-debt)">+${fmtCompact(virtVal)}</text>`
          : '';
        topLabel = `${virtLbl}<text x="${cx.toFixed(1)}" y="${mainY.toFixed(1)}" text-anchor="middle" font-size="9.5" font-weight="${isSel ? '800' : '600'}" fill="${isSel ? 'var(--text)' : 'var(--text-muted)'}">${fmtCompact(cashVal)}</text>`;
      } else {
        topLabel = `<text x="${cx.toFixed(1)}" y="${Math.max(12, expTopY - 5).toFixed(1)}" text-anchor="middle" font-size="9.5" font-weight="${isSel ? '800' : '600'}" fill="${isSel ? 'var(--text)' : 'var(--text-muted)'}">${fmtCompact(d.exp)}</text>`;
      }
    }

    const diffTxt = `${d.cashNetSave >= 0 ? '+' : '-'}${fmtNum(Math.abs(d.cashNetSave))}원`;
    const actTxt = `${d.actualSave >= 0 ? '+' : '-'}${fmtNum(Math.abs(d.actualSave))}원`;
    const tipTxt = `${d.label} · 실수입 ${fmtNum(cashVal)}원${virtVal > 0 ? ` (+가상 ${fmtNum(virtVal)}원)` : ''} · 지출 ${fmtNum(d.exp)}원 · 수지차액 ${diffTxt} · 실제저축 ${actTxt} (예적금 ${fmtCompact(d.depSave)} + 개인연금 ${fmtCompact(d.penSave)})`;

    return `
      <g class="dash-ann-col-hit" data-ann-mo="${d.month}" style="cursor:pointer;">
        <title>${_escDash(tipTxt)}</title>
        ${selBg}
        ${incBarsHtml}
        ${expBarsHtml}
        ${topLabel}
        <text x="${cx.toFixed(1)}" y="${H - 8}" text-anchor="middle" font-size="11" font-weight="${isSel ? '800' : '600'}" fill="${isSel ? 'var(--col-asset)' : 'var(--text-muted)'}">${d.label}</text>
      </g>
    `;
  }).join('');

  const lineOpacity = hlCat ? 0.28 : 1;
  const activeSavePts = savePts.filter(p => p.d.inc > 0 || p.d.exp > 0 || p.d.actualSave !== 0);
  const netLinePath = activeSavePts.length >= 2
    ? `<path d="${activeSavePts.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ')}" fill="none" stroke="var(--col-purple)" stroke-opacity="${lineOpacity}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="pointer-events:none;"/>`
    : '';
  const netDots = activeSavePts.map(p => `
    <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${p.d.month === selectedMo ? 4.5 : 3.2}" fill="var(--surface)" stroke="${p.d.actualSave < 0 ? 'var(--col-expense)' : 'var(--col-purple)'}" stroke-opacity="${lineOpacity}" stroke-width="2.2" style="pointer-events:none;"/>
  `).join('');

  return `
    <svg viewBox="0 0 ${W} ${H}" width="100%" height="auto" style="display:block; overflow:visible;">
      ${clipDefs.length ? `<defs>${clipDefs.join('')}</defs>` : ''}
      ${gridLines}
      ${colsHtml}
      ${netLinePath}
      ${netDots}
    </svg>
  `;
}

function buildAnnualSingleCatMiniSvg(monthsData, catName, catColor, selectedMo, avgVal) {
  const W = 400, H = 122, padL = 10, padR = 10, padT = 22, padB = 22;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const colW = plotW / 12;
  const baseY = padT + plotH;

  const vals = monthsData.map(d => Math.max(0, Number((d.expByCat || {})[catName]) || 0));
  const maxV = Math.max(...vals, 10000);
  const peakIdx = vals.reduce((best, v, idx) => (v > vals[best] ? idx : best), 0);
  const yScale = v => baseY - (Math.max(0, v) / maxV) * plotH;

  const gridLines = [0, 0.5, 1].map(r => {
    const gy = (padT + plotH * r).toFixed(1);
    return `<line x1="${padL}" y1="${gy}" x2="${W - padR}" y2="${gy}" stroke="var(--border)" stroke-dasharray="2.5 2.5" stroke-width="0.9"/>`;
  }).join('');

  const avgLineHtml = avgVal > 0
    ? `<line x1="${padL}" y1="${yScale(avgVal).toFixed(1)}" x2="${W - padR}" y2="${yScale(avgVal).toFixed(1)}" stroke="${catColor}" stroke-opacity="0.45" stroke-dasharray="4 3" stroke-width="1.2"/>`
    : '';

  const barW = Math.min(18, colW * 0.58);
  const colsHtml = monthsData.map((d, i) => {
    const v = vals[i];
    const cx = padL + colW * i + colW / 2;
    const isSel = d.month === selectedMo;
    const isPeak = v > 0 && i === peakIdx;
    const bh = v > 0 ? Math.max(2.5, (v / maxV) * plotH) : 0;
    const by = baseY - bh;
    const selBg = isSel
      ? `<rect x="${(padL + colW * i + 1).toFixed(1)}" y="${padT - 4}" width="${(colW - 2).toFixed(1)}" height="${plotH + 7}" rx="5" fill="${catColor}" fill-opacity="0.12" stroke="${catColor}" stroke-opacity="0.4" stroke-width="0.9"/>`
      : '';
    const rectHtml = bh > 0
      ? `<rect x="${(cx - barW / 2).toFixed(1)}" y="${by.toFixed(1)}" width="${barW.toFixed(1)}" height="${bh.toFixed(1)}" rx="2.5" fill="${catColor}" fill-opacity="${isSel || isPeak ? '0.98' : '0.78'}"/>`
      : `<rect x="${(cx - barW / 2).toFixed(1)}" y="${(baseY - 1.5).toFixed(1)}" width="${barW.toFixed(1)}" height="1.5" rx="0.8" fill="var(--border)"/>`;
    const valLbl = v > 0
      ? `<text x="${cx.toFixed(1)}" y="${Math.max(10, by - 4).toFixed(1)}" text-anchor="middle" font-size="${isSel || isPeak ? '8.5' : '7.8'}" font-weight="${isSel || isPeak ? '800' : '600'}" fill="${isSel || isPeak ? catColor : 'var(--text-muted)'}">${fmtCompact(v)}</text>`
      : '';
    const tip = `${d.label} · ${catName}: ${fmtNum(v)}원`;
    return `
      <g class="dash-ann-col-hit" data-ann-mo="${d.month}" style="cursor:pointer;">
        <title>${_escDash(tip)}</title>
        ${selBg}
        ${rectHtml}
        ${valLbl}
        <text x="${cx.toFixed(1)}" y="${H - 6}" text-anchor="middle" font-size="9.5" font-weight="${isSel ? '800' : '600'}" fill="${isSel ? catColor : 'var(--text-muted)'}">${d.month}월</text>
      </g>
    `;
  }).join('');

  return `
    <svg viewBox="0 0 ${W} ${H}" width="100%" height="auto" style="display:block; overflow:visible;">
      ${gridLines}
      ${avgLineHtml}
      ${colsHtml}
    </svg>
  `;
}

function buildAnnualExpGroupStackedSvg(monthsData, memberCats, groupName, selectedMo, activeSubCat) {
  const W = 1120, H = 186, padL = 18, padR = 18, padT = 26, padB = 26;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const colW = plotW / 12;
  const baseY = padT + plotH;

  const groupVals = monthsData.map(d => Math.max(0, Number((d.expByGroup || {})[groupName]) || 0));
  const maxV = Math.max(...groupVals, 10000);
  const avgVal = groupVals.reduce((s, v) => s + v, 0) / 12;
  const yScale = v => baseY - (Math.max(0, v) / maxV) * plotH;

  const gridLines = [0, 0.5, 1].map(r => {
    const gy = (padT + plotH * r).toFixed(1);
    return `<line x1="${padL}" y1="${gy}" x2="${W - padR}" y2="${gy}" stroke="var(--border)" stroke-dasharray="3 3" stroke-width="1"/>`;
  }).join('');

  const avgLineHtml = avgVal > 0
    ? `<line x1="${padL}" y1="${yScale(avgVal).toFixed(1)}" x2="${W - padR}" y2="${yScale(avgVal).toFixed(1)}" stroke="var(--text-muted)" stroke-opacity="0.45" stroke-dasharray="5 4" stroke-width="1.2"/>`
    : '';

  const hlObj = activeSubCat ? { sec: 'expense', name: activeSubCat } : null;
  const clipDefs = [];
  const barW = Math.min(34, colW * 0.44);

  const colsHtml = monthsData.map((d, i) => {
    const cx = padL + colW * i + colW / 2;
    const isSel = d.month === selectedMo;
    const gTot = groupVals[i];
    const segs = memberCats.map(catIt => ({
      name: catIt.name,
      color: catIt.color,
      val: Math.max(0, Number((d.expByCat || {})[catIt.name]) || 0)
    })).filter(s => s.val > 0);

    const built = buildStackedBarSvgGroup({
      clipId: `drillExpClip_${i}`,
      barX: cx - barW / 2,
      barW,
      baseY,
      maxV,
      plotH,
      segments: segs,
      secKey: 'expense',
      colLabel: d.label,
      totalVal: gTot,
      isSel,
      hlCat: hlObj,
      rx: 3.5
    });
    if (built.defs) clipDefs.push(built.defs);

    const selBg = isSel
      ? `<rect x="${(padL + colW * i + 2).toFixed(1)}" y="${padT - 5}" width="${(colW - 4).toFixed(1)}" height="${plotH + 9}" rx="8" fill="var(--col-expense)" fill-opacity="0.08" stroke="var(--col-expense)" stroke-opacity="0.32" stroke-width="1"/>`
      : '';

    let topLbl = '';
    if (activeSubCat) {
      const sv = Math.max(0, Number((d.expByCat || {})[activeSubCat]) || 0);
      if (sv > 0) {
        const sc = getAnnualCatColor('expense', activeSubCat);
        topLbl = `<text x="${cx.toFixed(1)}" y="${Math.max(12, built.topY - 5).toFixed(1)}" text-anchor="middle" font-size="9.5" font-weight="800" fill="${sc}">${fmtCompact(sv)}</text>`;
      }
    } else if (gTot > 0) {
      topLbl = `<text x="${cx.toFixed(1)}" y="${Math.max(12, built.topY - 5).toFixed(1)}" text-anchor="middle" font-size="9.5" font-weight="${isSel ? '800' : '700'}" fill="${isSel ? 'var(--text)' : 'var(--text-muted)'}">${fmtCompact(gTot)}</text>`;
    }

    const detailTxt = buildExpGroupDetailNote(d.expByCat, groupName);
    const tip = `${d.label} · ${groupName} 합계 ${fmtNum(gTot)}원${detailTxt ? ` (${detailTxt})` : ''}`;

    return `
      <g class="dash-ann-col-hit" data-ann-mo="${d.month}" style="cursor:pointer;">
        <title>${_escDash(tip)}</title>
        ${selBg}
        ${built.rects}
        ${topLbl}
        <text x="${cx.toFixed(1)}" y="${H - 7}" text-anchor="middle" font-size="11" font-weight="${isSel ? '800' : '600'}" fill="${isSel ? 'var(--col-expense)' : 'var(--text-muted)'}">${d.label}</text>
      </g>
    `;
  }).join('');

  return `
    <svg viewBox="0 0 ${W} ${H}" width="100%" height="auto" style="display:block; overflow:visible;">
      ${clipDefs.length ? `<defs>${clipDefs.join('')}</defs>` : ''}
      ${gridLines}
      ${avgLineHtml}
      ${colsHtml}
    </svg>
  `;
}

function buildAnnualExpGroupDrilldownHtml({ groupName, monthsData, expLegend, totExp, selectedMo, drillView, activeSubCat }) {
  const meta = DASH_ANNUAL_EXP_GROUP_META[groupName];
  if (!meta) return '';

  const memberCats = (expLegend || [])
    .filter(item => getAnnualExpGroupName(item.name) === groupName && item.total > 0);
  if (!memberCats.length) return '';

  const groupTotal = memberCats.reduce((s, c) => s + (Number(c.total) || 0), 0);
  const groupShare = totExp > 0 ? ((groupTotal / totExp) * 100).toFixed(1) : '0.0';
  const groupMoAvg = Math.round(groupTotal / 12);
  const viewMode = drillView === 'stacked' ? 'stacked' : 'split';
  const safeSubCat = (activeSubCat && memberCats.some(c => c.name === activeSubCat)) ? activeSubCat : null;

  let contentHtml = '';
  if (viewMode === 'split') {
    const orderedCards = memberCats.slice().sort((a, b) => b.total - a.total);
    const gridCls = orderedCards.length === 3 ? 'cols-3' : (orderedCards.length === 2 || orderedCards.length === 4 ? 'cols-2' : '');
    const cardsHtml = orderedCards.map(catIt => {
      const catShareInGroup = groupTotal > 0 ? ((catIt.total / groupTotal) * 100).toFixed(1) : '0.0';
      const catAvg = Math.round(catIt.total / 12);
      let peakMo = 0, peakVal = 0;
      monthsData.forEach(d => {
        const v = Math.max(0, Number((d.expByCat || {})[catIt.name]) || 0);
        if (v > peakVal) { peakVal = v; peakMo = d.month; }
      });
      const selMoVal = Math.max(0, Number(((monthsData[selectedMo - 1] || {}).expByCat || {})[catIt.name]) || 0);
      return `
        <div class="dash-ann-mini-card" style="--mini-col:${catIt.color};">
          <div class="dash-ann-mini-head">
            <span class="dash-ann-mini-name">
              <span class="dash-ann-leg-dot" style="background:${catIt.color};"></span>
              <span>${_escDash(catIt.name)}</span>
              <span style="font-size:10px; font-weight:700; color:var(--text-muted);">(${catShareInGroup}%)</span>
            </span>
            <span class="dash-ann-mini-total">${fmtNum(catIt.total)}원</span>
          </div>
          <div class="dash-ann-mini-meta">
            <span>월평균 ${fmtCompact(catAvg)} · ${selectedMo}월 <strong style="color:${selMoVal > 0 ? catIt.color : 'var(--text-muted)'};">${fmtCompact(selMoVal)}</strong></span>
            <span>${peakMo > 0 ? `최대 ${peakMo}월 ${fmtCompact(peakVal)}` : ''}</span>
          </div>
          ${buildAnnualSingleCatMiniSvg(monthsData, catIt.name, catIt.color, selectedMo, catAvg)}
        </div>
      `;
    }).join('');
    contentHtml = `<div class="dash-ann-drill-grid ${gridCls}">${cardsHtml}</div>`;
  } else {
    const subChipsHtml = memberCats.map(catIt => {
      const isAct = safeSubCat === catIt.name;
      const isDim = !!safeSubCat && !isAct;
      const pct = groupTotal > 0 ? ((catIt.total / groupTotal) * 100).toFixed(1) : '0.0';
      return `<button type="button" class="dash-ann-leg-chip ${isAct ? 'is-active' : (isDim ? 'is-dim' : '')}" data-ann-drill-sub="${_escDash(catIt.name)}" style="--chip-col:${catIt.color};" title="클릭하여 ${_escDash(catIt.name)} 강조"><span class="dash-ann-leg-dot" style="background:${catIt.color};"></span><span>${_escDash(catIt.name)} <span style="font-size:9.5px; color:var(--text-muted);">${fmtCompact(catIt.total)} · ${pct}%</span></span></button>`;
    }).join('');

    contentHtml = `
      <div class="dash-ann-drill-stacked-box">
        <div class="dash-ann-drill-subchips">
          <span style="font-size:10.5px; font-weight:800; color:var(--text-muted); margin-right:2px;">세부 항목</span>
          ${subChipsHtml}
          ${safeSubCat ? `<button type="button" class="btn-mini" id="dashAnnClearDrillSubBtn" style="margin-left:auto; padding:1px 6px; font-size:10px;">항목강조 해제</button>` : `<span style="margin-left:auto; font-size:10.5px; color:var(--text-muted); font-weight:600;">점선: 월평균 ${fmtCompact(groupMoAvg)}</span>`}
        </div>
        ${buildAnnualExpGroupStackedSvg(monthsData, memberCats, groupName, selectedMo, safeSubCat)}
      </div>
    `;
  }

  return `
    <div class="dash-ann-drill-panel" id="dashAnnualDrillPanel" style="--drill-col:${meta.color};">
      <div class="dash-ann-drill-head">
        <div class="dash-ann-drill-title">
          <span class="dash-ann-leg-dot" style="background:${meta.color};"></span>
          <span>📂 ${_escDash(groupName)} 세부 항목별 연간 그래프 (${memberCats.length}개 항목)</span>
          <span class="dash-ann-drill-sub">연간 ${fmtNum(groupTotal)}원 (지출 비중 ${groupShare}% · 월평균 ${fmtNum(groupMoAvg)}원)</span>
        </div>
        <div class="dash-ann-drill-actions">
          <div class="dash-ann-style-seg" title="세부 항목 표시 방식 전환">
            <button type="button" class="dash-ann-style-btn ${viewMode === 'split' ? 'active' : ''}" data-ann-drill-view="split">항목별 분리</button>
            <button type="button" class="dash-ann-style-btn ${viewMode === 'stacked' ? 'active' : ''}" data-ann-drill-view="stacked">그룹 누적</button>
          </div>
          <button type="button" class="btn-mini" id="dashAnnCloseDrillBtn">닫기 ✕</button>
        </div>
      </div>
      ${contentHtml}
    </div>
  `;
}

/* ================= ANNUAL ASSET·DEBT ROI & LEVERAGE ANALYTICS ENGINE (v37.79) ================= */
function computeAnnualRoiAndLeverageModel(targetYear, monthsData, opts = {}) {
  const includeVirtual = !!opts.includeVirtual;
  const includeValuation = !!opts.includeValuation;
  const ufActive = isUserFilterActive();
  const uFn = ufActive ? isUserSelected : null;
  const primaryUser = (state.users && state.users[0] && state.users[0].name) || '본인';
  const yearPrefix = `${targetYear}-`;

  const accGroupMap = new Map();
  (state.investAccounts || []).forEach(a => {
    if (a) accGroupMap.set(`${a.institution}|${a.account}`, a.groupCatId === 'ast_pen' || a.isPension ? 'ast_pen' : 'ast_sec');
  });

  const roiMonths = Array.from({ length: 12 }, (_, idx) => ({
    month: idx + 1,
    label: `${idx + 1}월`,
    ym: ymKey(targetYear, idx + 1),
    dividend: 0,
    interest: 0,
    realized: 0,
    rentCash: 0,
    rentVirtual: 0,
    debtInterest: 0,
    debtRepaid: 0,
    assetReturn: 0,
    netCarry: 0
  }));

  const retByAssetCat = { ast_sec: 0, ast_pen: 0, ast_re: 0, ast_dep: 0, ast_cash: 0, ast_etc: 0 };

  // 1) Securities & Pension: dividends, bond/RP/deposit interest, and ALL realized gains (incl. ISA & Pension)
  (state.secTransactions || []).forEach(tx => {
    if (!tx || !tx.date || !tx.date.startsWith(yearPrefix)) return;
    if (ufActive && !isUserSelected(tx.user || primaryUser)) return;
    const moIdx = Number(tx.date.slice(5, 7)) - 1;
    if (moIdx < 0 || moIdx > 11) return;
    const gId = tx.groupCatId || accGroupMap.get(`${tx.institution}|${tx.account}`) || 'ast_sec';
    const targetCat = gId === 'ast_pen' ? 'ast_pen' : 'ast_sec';

    if (tx.txType === 'dividend') {
      const amt = Number(tx.amount) || 0;
      if (!(amt > 0)) return;
      const isPureDiv = typeof isPureStockDividendTx === 'function' ? isPureStockDividendTx(tx) : true;
      if (isPureDiv) {
        roiMonths[moIdx].dividend += amt;
      } else {
        roiMonths[moIdx].interest += amt;
      }
      retByAssetCat[targetCat] += amt;
    } else if (tx.txType === 'sell') {
      const gain = Math.round(Number(tx._realizedGain) || 0);
      if (gain !== 0) {
        roiMonths[moIdx].realized += gain;
        retByAssetCat[targetCat] += gain;
      }
    }
  });

  // 2) Auto Deposit Maturity / Early-Cancel Interest
  (state.autoDepositInterestTxs || []).forEach(tx => {
    if (!tx || !tx.date || !tx.date.startsWith(yearPrefix)) return;
    if (ufActive && !isUserSelected(tx.user || primaryUser)) return;
    const moIdx = Number(tx.date.slice(5, 7)) - 1;
    if (moIdx < 0 || moIdx > 11) return;
    const amt = Number(tx.amount) || 0;
    if (amt > 0) {
      roiMonths[moIdx].interest += amt;
      retByAssetCat.ast_dep += amt;
    }
  });

  // 3) Manual Income Transactions (금융소득 배당/이자 + 사업소득 임대월세/관리비정산)
  (state.incomeTransactions || []).forEach(tx => {
    if (!tx || !tx.date || !tx.date.startsWith(yearPrefix)) return;
    if (ufActive && !isUserSelected(tx.user || primaryUser)) return;
    const moIdx = Number(tx.date.slice(5, 7)) - 1;
    if (moIdx < 0 || moIdx > 11) return;
    const amt = Number(tx.amount) || 0;
    if (!(amt > 0)) return;
    if (tx.cat1 === '금융소득') {
      if (tx.cat2 === '배당금') {
        roiMonths[moIdx].dividend += amt;
        retByAssetCat.ast_sec += amt;
      } else {
        roiMonths[moIdx].interest += amt;
        if (tx.cat2 === '예적금 이자') retByAssetCat.ast_dep += amt;
        else if (tx.cat2 === '채권이자') retByAssetCat.ast_sec += amt;
        else retByAssetCat.ast_cash += amt;
      }
    } else if (tx.cat1 === '사업소득' && (tx.cat2 === '임대월세' || tx.cat2 === '관리비정산')) {
      roiMonths[moIdx].rentCash += amt;
      retByAssetCat.ast_re += amt;
    }
  });

  // 4) Virtual Jeonse Rental Income
  (state.virtualIncomeTransactions || []).forEach(tx => {
    if (!tx || !tx.date || !tx.date.startsWith(yearPrefix)) return;
    if (ufActive && !isUserSelected(tx.user || primaryUser)) return;
    const moIdx = Number(tx.date.slice(5, 7)) - 1;
    if (moIdx < 0 || moIdx > 11) return;
    const amt = Number(tx.amount) || 0;
    if (amt > 0) {
      roiMonths[moIdx].rentVirtual += amt;
      if (includeVirtual) retByAssetCat.ast_re += amt;
    }
  });

  // 5) FX Realized Gains
  if (typeof getFxRealizedGainMapByYM === 'function') {
    const fxMap = getFxRealizedGainMapByYM(uFn);
    Object.entries(fxMap || {}).forEach(([mk, gain]) => {
      if (!mk.startsWith(yearPrefix)) return;
      const moIdx = Number(mk.slice(5, 7)) - 1;
      const g = Math.round(Number(gain) || 0);
      if (moIdx >= 0 && moIdx <= 11 && g !== 0) {
        roiMonths[moIdx].realized += g;
        retByAssetCat.ast_etc += g;
      }
    });
  }

  // 6) Monthly Debt Interest Cost & Principal Repayments
  const debtCostByLoan = new Map();
  for (let mo = 1; mo <= 12; mo++) {
    const fc = typeof getMonthlyFinanceCostBreakdown === 'function'
      ? getMonthlyFinanceCostBreakdown(targetYear, mo, uFn)
      : { total: 0, rows: [] };
    roiMonths[mo - 1].debtInterest = Math.round(Number(fc.total) || 0);
    (fc.rows || []).forEach(r => {
      const k = r.id || r.name;
      if (!debtCostByLoan.has(k)) {
        debtCostByLoan.set(k, { id: r.id || '', name: r.name, category: r.category, rate: Number(r.rate) || 0, annualInterest: 0, latestBalance: 0 });
      }
      const entry = debtCostByLoan.get(k);
      entry.annualInterest += Math.round(Number(r.interest) || 0);
      if (Number(r.rate) > 0) entry.rate = Number(r.rate);
      if (Number(r.balance) > 0) entry.latestBalance = Number(r.balance);
    });
  }

  (state.debtTransactions || []).forEach(tx => {
    if (!tx || (tx.action || 'start') !== 'repay' || !tx.startDate || !tx.startDate.startsWith(yearPrefix)) return;
    if (ufActive && !isUserSelected(tx.debtor || primaryUser)) return;
    const moIdx = Number(tx.startDate.slice(5, 7)) - 1;
    if (moIdx >= 0 && moIdx <= 11) {
      roiMonths[moIdx].debtRepaid += Math.max(0, Math.round(Number(tx.amount) || 0));
    }
  });

  // Finalize monthly sums
  let totDividend = 0, totInterest = 0, totRealized = 0, totRentCash = 0, totRentVirtual = 0;
  let totDebtInterest = 0, totDebtRepaid = 0;
  roiMonths.forEach(m => {
    m.dividend = Math.round(m.dividend);
    m.interest = Math.round(m.interest);
    m.realized = Math.round(m.realized);
    m.rentCash = Math.round(m.rentCash);
    m.rentVirtual = Math.round(m.rentVirtual);
    m.assetReturn = m.dividend + m.interest + m.realized + m.rentCash + (includeVirtual ? m.rentVirtual : 0);
    m.netCarry = m.assetReturn - m.debtInterest;

    totDividend += m.dividend;
    totInterest += m.interest;
    totRealized += m.realized;
    totRentCash += m.rentCash;
    totRentVirtual += m.rentVirtual;
    totDebtInterest += m.debtInterest;
    totDebtRepaid += m.debtRepaid;
  });

  const totConfirmedReturn = totDividend + totInterest + totRealized + totRentCash + (includeVirtual ? totRentVirtual : 0);
  const totNetCarry = totConfirmedReturn - totDebtInterest;

  // Average Asset / Debt / NetWorth across active stock months
  const validMonths = (monthsData || []).filter(d => d.asset !== null && d.debt !== null);
  const mCnt = validMonths.length;
  const avgOf = (fn) => mCnt > 0 ? Math.round(validMonths.reduce((s, d) => s + (Number(fn(d)) || 0), 0) / mCnt) : 0;

  const avgAsset = avgOf(d => d.asset);
  const avgDebt = avgOf(d => d.debt);
  const avgNetWorth = avgOf(d => d.netWorth);
  const avgInterestDebt = avgOf(d => (d.debtSplit && d.debtSplit.interestDebt) || 0);
  const avgZeroIntDebt = avgOf(d => (d.debtSplit && d.debtSplit.zeroIntDebt) || 0);
  const avgRentDeposit = avgOf(d => (d.debtSplit && d.debtSplit.rentDeposit) || 0);

  const firstNw = mCnt ? validMonths[0] : null;
  const lastNw = mCnt ? validMonths[mCnt - 1] : null;
  const nwDiff = (firstNw && lastNw) ? (lastNw.netWorth - firstNw.netWorth) : 0;
  const debtDiff = (firstNw && lastNw) ? (lastNw.debt - firstNw.debt) : 0;

  // Net Worth Bridge (순자산 증감 요인 분해 — 100% 합계 일치)
  const totCashInc = (monthsData || []).reduce((s, d) => s + (Number(d.cashInc) || 0), 0);
  const totExp = (monthsData || []).reduce((s, d) => s + (Number(d.exp) || 0), 0);
  const cashAssetInIncome = totDividend + totInterest + totRentCash;
  const earnedSurplus = Math.round((totCashInc - cashAssetInIncome) - totExp);
  const bridgeConfirmedReturn = totDividend + totInterest + totRealized + totRentCash;
  const bridgeValuationAndOther = Math.round(nwDiff - (earnedSurplus + bridgeConfirmedReturn - totDebtInterest));

  const annualizeFactor = (mCnt > 0 && mCnt < 12) ? (12 / mCnt) : 1;
  const effectiveAssetReturn = includeValuation ? (totConfirmedReturn + bridgeValuationAndOther) : totConfirmedReturn;
  const effectiveNetReturn = effectiveAssetReturn - totDebtInterest;

  const roaPct = avgAsset > 0 ? (effectiveAssetReturn / avgAsset) * 100 * annualizeFactor : 0;
  const roePct = avgNetWorth > 0 ? (effectiveNetReturn / avgNetWorth) * 100 * annualizeFactor : null;
  const leverageRatio = avgNetWorth > 0 ? (avgAsset / avgNetWorth) : null;
  const leverageEffectPct = (roePct !== null) ? (roePct - roaPct) : null;
  const effectiveDebtRatePct = avgDebt > 0 ? (totDebtInterest / avgDebt) * 100 * annualizeFactor : 0;
  const interestDebtRatePct = avgInterestDebt > 0 ? (totDebtInterest / avgInterestDebt) * 100 * annualizeFactor : 0;
  const spreadPct = avgDebt > 0 ? (roaPct - effectiveDebtRatePct) : null;
  const interestDebtSpreadPct = avgInterestDebt > 0 ? (roaPct - interestDebtRatePct) : null;
  // v37.82: 무이자 절감효과 기준금리를 실제 임대보증금 계약 전환율(가중평균)에 자동 연동
  let depRateWeightedNum = 0;
  let depRateWeightedDen = 0;
  const yrStartIso = `${targetYear}-01-01`;
  const yrEndIso = `${targetYear}-12-31`;
  const allDebtForConv = state.debtTransactions || [];
  allDebtForConv.forEach(tx => {
    if (!tx || (tx.action || 'start') !== 'start' || tx.category !== '임대보증금') return;
    if (ufActive && !isUserSelected(tx.debtor || primaryUser)) return;
    const sDate = tx.startDate || '';
    const terms = typeof resolveLoanEffectiveTermsAsOf === 'function'
      ? resolveLoanEffectiveTermsAsOf(tx, allDebtForConv, yrEndIso)
      : { endDate: tx.endDate || '', rate: Number(tx.rate) || 0 };
    const eDate = terms.endDate || tx.endDate || '9999-12-31';
    if (sDate && sDate > yrEndIso) return;
    if (eDate && eDate < yrStartIso) return;
    const rVal = Number(terms.rate) > 0 ? Number(terms.rate) : (Number(tx.rate) || 0);
    const amtVal = Math.max(0, Number(tx.amount) || 0);
    if (rVal > 0 && amtVal > 0) {
      depRateWeightedNum += amtVal * rVal;
      depRateWeightedDen += amtVal;
    }
  });
  if (depRateWeightedDen <= 0) {
    (state.leaseContracts || []).forEach(lc => {
      if (!lc || lc.status === 'ended') return;
      const rVal = Number(lc.conversionRate) || 0;
      const amtVal = Math.max(0, Number(lc.deposit) || 0);
      if (rVal > 0 && amtVal > 0) {
        depRateWeightedNum += amtVal * rVal;
        depRateWeightedDen += amtVal;
      }
    });
  }
  const depositConvRatePct = depRateWeightedDen > 0
    ? (depRateWeightedNum / depRateWeightedDen)
    : (Number(state.rentConversionRate) > 0 ? Number(state.rentConversionRate) : 4.5);
  const otherZeroIntDebt = Math.max(0, avgZeroIntDebt - avgRentDeposit);
  const otherZeroRefRatePct = interestDebtRatePct > 0 ? interestDebtRatePct : depositConvRatePct;
  const zeroIntInterestSaved = Math.round(
    avgRentDeposit * (depositConvRatePct / 100) + otherZeroIntDebt * (otherZeroRefRatePct / 100)
  );
  const zeroIntRefRatePct = avgZeroIntDebt > 0
    ? (zeroIntInterestSaved / avgZeroIntDebt) * 100
    : depositConvRatePct;

  // Per-Asset-Class ROI
  const catMetaList = [
    { key: 'ast_sec', name: '증권 (주식/ETF)', color: '#2563eb' },
    { key: 'ast_pen', name: '연금 (연금저축/IRP)', color: '#7c3aed' },
    { key: 'ast_dep', name: '예적금', color: '#0ea5e9' },
    { key: 'ast_re', name: '부동산', color: '#0d9488' },
    { key: 'ast_cash', name: '유동성 (입출금/CMA)', color: '#64748b' },
    { key: 'ast_etc', name: '대체/기타자산', color: '#f59e0b' }
  ];
  const assetClassRoi = catMetaList.map(cm => {
    const avgBal = avgOf(d => (d.assetByCat && d.assetByCat[cm.key]) || 0);
    const latestBal = lastNw && lastNw.assetByCat ? (lastNw.assetByCat[cm.key] || 0) : 0;
    const ret = Math.round(retByAssetCat[cm.key] || 0);
    const roi = avgBal > 0 ? (ret / avgBal) * 100 * annualizeFactor : 0;
    return {
      key: cm.key,
      name: cm.name,
      color: cm.color,
      avgBal,
      latestBal,
      confirmedReturn: ret,
      roiPct: roi
    };
  }).filter(x => x.avgBal > 0 || x.latestBal > 0 || x.confirmedReturn !== 0);

  // Real Estate Equity ROE (실투자금 = 시세 − 보증금 − 주담대)
  let reEquityInfo = null;
  const reGrp = (state.assetDetails || []).find(g => g.type === 'realestate' || g.catId === 'ast_re');
  const activeReItems = ((reGrp && reGrp.items) || []).filter(it => !it.isDisposed);
  if (activeReItems.length > 0) {
    const reVal = activeReItems.reduce((s, it) => s + (Number(it.currentValue) || 0), 0);
    const reBuy = activeReItems.reduce((s, it) => s + (Number(it.buyPrice) || 0), 0);
    const reDep = activeReItems.reduce((s, it) => s + (Number(it.deposit) || 0), 0) || avgRentDeposit;
    const reNames = new Set(activeReItems.map(it => it.name));
    let reMortBal = 0;
    let reMortInt = 0;
    (state.debtTransactions || []).forEach(tx => {
      if (!tx || (tx.action || 'start') !== 'start' || tx.category === '임대보증금' || tx._isFullyRepaid || tx._isClosed) return;
      const isReLoan = (tx.loanKind === 'collateral' && tx.collateralType === '부동산')
        || /주택담보|주담대|모기지|오피스텔/.test(`${tx.category || ''} ${tx.account || ''} ${tx.collateralAsset || ''}`)
        || (tx.propertyName && reNames.has(tx.propertyName));
      if (!isReLoan) return;
      reMortBal += Math.max(0, tx._remainingBalance !== undefined ? Number(tx._remainingBalance) : (Number(tx.amount) || 0));
      const lc = debtCostByLoan.get(tx.id);
      if (lc) reMortInt += lc.annualInterest;
    });
    const reEquity = Math.max(0, reVal - reDep - reMortBal);
    const reAnnualRent = totRentCash + (includeVirtual ? totRentVirtual : 0);
    const reNetCarry = reAnnualRent - reMortInt;
    const reEquityRoePct = reEquity > 0 ? (reNetCarry / reEquity) * 100 * annualizeFactor : 0;
    const reLeverageMult = reEquity > 0 ? (reVal / reEquity) : 0;
    const reUnrealizedGain = reVal - reBuy;
    const reTotalEquityRoi = reEquity > 0 ? ((reUnrealizedGain + reNetCarry) / reEquity) * 100 : 0;
    reEquityInfo = {
      count: activeReItems.length,
      totalValue: Math.round(reVal),
      totalBuy: Math.round(reBuy),
      deposit: Math.round(reDep),
      mortgage: Math.round(reMortBal),
      equity: Math.round(reEquity),
      leverageMult: reLeverageMult,
      annualRent: Math.round(reAnnualRent),
      annualMortgageInt: Math.round(reMortInt),
      netCarry: Math.round(reNetCarry),
      equityRoePct: reEquityRoePct,
      unrealizedGain: Math.round(reUnrealizedGain),
      totalEquityRoi: reTotalEquityRoi
    };
  }

  const loanBreakdown = [...debtCostByLoan.values()]
    .filter(l => l.annualInterest > 0 || l.latestBalance > 0)
    .sort((a, b) => b.annualInterest - a.annualInterest);

  return {
    targetYear,
    includeVirtual,
    includeValuation,
    activeMonthCount: mCnt,
    annualizeFactor,
    roiMonths,
    totDividend,
    totInterest,
    totRealized,
    totRentCash,
    totRentVirtual,
    totConfirmedReturn,
    totDebtInterest,
    totDebtRepaid,
    totNetCarry,
    effectiveAssetReturn,
    effectiveNetReturn,
    avgAsset,
    avgDebt,
    avgNetWorth,
    avgInterestDebt,
    avgZeroIntDebt,
    avgRentDeposit,
    nwDiff,
    debtDiff,
    roaPct,
    roePct,
    leverageRatio,
    leverageEffectPct,
    effectiveDebtRatePct,
    interestDebtRatePct,
    spreadPct,
    interestDebtSpreadPct,
    depositConvRatePct,
    zeroIntRefRatePct,
    zeroIntInterestSaved,
    bridge: {
      nwDiff,
      earnedSurplus,
      confirmedReturn: bridgeConfirmedReturn,
      debtInterest: -totDebtInterest,
      valuationAndOther: bridgeValuationAndOther
    },
    assetClassRoi,
    reEquityInfo,
    loanBreakdown
  };
}

function buildAnnualAssetRoiBarSvg(roiModel, selectedMo) {
  const roiMonths = roiModel.roiMonths || [];
  const W = 1120, H = 216, padL = 18, padR = 18, padT = 30, padB = 28;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const colW = plotW / 12;
  const baseY = padT + plotH;

  const segDefs = [
    { key: 'dividend', name: '배당금', color: '#7c3aed' },
    { key: 'interest', name: '이자소득', color: '#0ea5e9' },
    { key: 'realized', name: '매매·환차익', color: '#10b981' },
    { key: 'rentCash', name: '임대월세', color: '#14b8a6' }
  ];
  if (roiModel.includeVirtual && roiModel.totRentVirtual > 0) {
    segDefs.push({ key: 'rentVirtual', name: '가상임대', color: '#f59e0b' });
  }

  const posTotals = roiMonths.map(m => segDefs.reduce((s, sd) => s + Math.max(0, Number(m[sd.key]) || 0), 0));
  const maxV = Math.max(...posTotals, ...roiMonths.map(m => m.debtInterest), ...roiMonths.map(m => Math.max(0, m.netCarry)), 10000);
  const yScale = v => baseY - (Math.max(0, v) / maxV) * plotH;

  const gridLines = [0, 0.5, 1].map(r => {
    const gy = (padT + plotH * r).toFixed(1);
    return `<line x1="${padL}" y1="${gy}" x2="${W - padR}" y2="${gy}" stroke="var(--border)" stroke-dasharray="3 3" stroke-width="1"/>`;
  }).join('');

  const clipDefs = [];
  const carryPts = [];
  const colsHtml = roiMonths.map((m, i) => {
    const cx = padL + colW * i + colW / 2;
    const isSel = m.month === selectedMo;
    const barW = Math.min(20, colW * 0.30);
    const retBarX = cx - barW - 1.5;
    const costBarX = cx + 1.5;

    const segs = segDefs.map(sd => ({
      name: sd.name,
      color: sd.color,
      val: Math.max(0, Number(m[sd.key]) || 0)
    })).filter(s => s.val > 0);
    const posRetTot = posTotals[i];

    const retBuilt = buildStackedBarSvgGroup({
      clipId: `roiRetClip_${i}`,
      barX: retBarX,
      barW,
      baseY,
      maxV,
      plotH,
      segments: segs,
      secKey: 'income',
      colLabel: m.label,
      totalVal: posRetTot,
      isSel,
      hlCat: null,
      rx: 3
    });
    if (retBuilt.defs) clipDefs.push(retBuilt.defs);

    const costH = m.debtInterest > 0 ? Math.max(2, (m.debtInterest / maxV) * plotH) : 0;
    const costY = baseY - costH;
    const costRect = costH > 0
      ? `<rect x="${costBarX.toFixed(1)}" y="${costY.toFixed(1)}" width="${barW.toFixed(1)}" height="${costH.toFixed(1)}" rx="3" fill="#f43f5e" fill-opacity="${isSel ? '0.95' : '0.80'}"><title>${m.label} · 부채 이자비용: -${fmtNum(m.debtInterest)}원</title></rect>`
      : '';

    const carryY = yScale(Math.max(0, m.netCarry));
    carryPts.push({ x: cx, y: carryY, m, hasActivity: posRetTot > 0 || m.debtInterest > 0 || m.realized !== 0 });

    const selBg = isSel
      ? `<rect x="${(padL + colW * i + 2).toFixed(1)}" y="${padT - 5}" width="${(colW - 4).toFixed(1)}" height="${plotH + 9}" rx="8" fill="var(--col-teal)" fill-opacity="0.09" stroke="var(--col-teal)" stroke-opacity="0.35" stroke-width="1"/>`
      : '';

    let topLbl = '';
    if (posRetTot > 0 || m.debtInterest > 0) {
      if (posRetTot >= m.debtInterest) {
        topLbl = `<text x="${cx.toFixed(1)}" y="${Math.max(12, retBuilt.topY - 5).toFixed(1)}" text-anchor="middle" font-size="9.5" font-weight="${isSel ? '800' : '600'}" fill="${isSel ? 'var(--text)' : 'var(--text-muted)'}">+${fmtCompact(posRetTot)}</text>`;
      } else {
        topLbl = `<text x="${cx.toFixed(1)}" y="${Math.max(12, costY - 5).toFixed(1)}" text-anchor="middle" font-size="9.5" font-weight="${isSel ? '800' : '600'}" fill="#f43f5e">-${fmtCompact(m.debtInterest)}</text>`;
      }
    }

    const parts = [];
    if (m.dividend > 0) parts.push(`배당 +${fmtCompact(m.dividend)}`);
    if (m.interest > 0) parts.push(`이자 +${fmtCompact(m.interest)}`);
    if (m.realized !== 0) parts.push(`매매 ${m.realized > 0 ? '+' : '-'}${fmtCompact(Math.abs(m.realized))}`);
    if (m.rentCash > 0) parts.push(`월세 +${fmtCompact(m.rentCash)}`);
    if (roiModel.includeVirtual && m.rentVirtual > 0) parts.push(`가상 +${fmtCompact(m.rentVirtual)}`);
    const tip = `${m.label} · 자산수익 ${m.assetReturn >= 0 ? '+' : '-'}${fmtNum(Math.abs(m.assetReturn))}원${parts.length ? ` (${parts.join(' · ')})` : ''} · 부채이자 -${fmtNum(m.debtInterest)}원 · 순금융수익 ${m.netCarry >= 0 ? '+' : '-'}${fmtNum(Math.abs(m.netCarry))}원`;

    return `
      <g class="dash-ann-col-hit" data-ann-mo="${m.month}" style="cursor:pointer;">
        <title>${_escDash(tip)}</title>
        ${selBg}
        ${retBuilt.rects}
        ${costRect}
        ${topLbl}
        <text x="${cx.toFixed(1)}" y="${H - 7}" text-anchor="middle" font-size="11" font-weight="${isSel ? '800' : '600'}" fill="${isSel ? 'var(--col-teal)' : 'var(--text-muted)'}">${m.label}</text>
      </g>
    `;
  }).join('');

  const activeCarry = carryPts.filter(p => p.hasActivity);
  const carryPath = activeCarry.length >= 2
    ? `<path d="${activeCarry.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ')}" fill="none" stroke="var(--col-teal)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="pointer-events:none;"/>`
    : '';
  const carryDots = activeCarry.map(p => `
    <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${p.m.month === selectedMo ? 4.5 : 3.1}" fill="var(--surface)" stroke="${p.m.netCarry < 0 ? 'var(--col-expense)' : 'var(--col-teal)'}" stroke-width="2.2" style="pointer-events:none;"/>
  `).join('');

  return `
    <svg viewBox="0 0 ${W} ${H}" width="100%" height="auto" style="display:block; overflow:visible;">
      ${clipDefs.length ? `<defs>${clipDefs.join('')}</defs>` : ''}
      ${gridLines}
      ${colsHtml}
      ${carryPath}
      ${carryDots}
    </svg>
  `;
}

function buildAnnualRoiLeveragePanelsHtml(roiModel) {
  const m = roiModel;
  const hasDebt = m.avgDebt > 0;
  const levEff = m.leverageEffectPct;
  let levBadgeCls = 'neutral';
  let levBadgeTxt = '무부채 (1.00배)';
  if (hasDebt && levEff !== null) {
    if (levEff > 0.05) {
      levBadgeCls = 'pos';
      levBadgeTxt = `정(+)의 레버리지 +${levEff.toFixed(2)}%p`;
    } else if (levEff < -0.05) {
      levBadgeCls = 'neg';
      levBadgeTxt = `역(-)의 레버리지 ${levEff.toFixed(2)}%p`;
    } else {
      levBadgeCls = 'neutral';
      levBadgeTxt = `중립 레버리지 (${levEff >= 0 ? '+' : ''}${levEff.toFixed(2)}%p)`;
    }
  }

  const roaCol = m.roaPct >= 0 ? 'var(--col-asset)' : 'var(--col-expense)';
  const roeCol = m.roePct === null ? 'var(--text-muted)' : (m.roePct >= 0 ? 'var(--col-income)' : 'var(--col-expense)');
  const intDebtShare = m.avgDebt > 0 ? Math.min(100, (m.avgInterestDebt / m.avgDebt) * 100) : 0;
  const zeroDebtShare = m.avgDebt > 0 ? Math.max(0, 100 - intDebtShare) : 0;

  let reEquityHtml = '';
  if (m.reEquityInfo) {
    const re = m.reEquityInfo;
    reEquityHtml = `
      <div class="dash-re-equity-box">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; flex-wrap:wrap; margin-bottom:2px;">
          <strong style="color:var(--col-teal);">🏠 부동산 실투자금(Equity) 레버리지 (${re.count}건)</strong>
          <strong>${re.leverageMult > 0 ? `${re.leverageMult.toFixed(2)}배` : '-'}</strong>
        </div>
        <div>
          시세 <strong>${fmtCompact(re.totalValue)}</strong> − 보증금 ${fmtCompact(re.deposit)}${re.mortgage > 0 ? ` − 대출 ${fmtCompact(re.mortgage)}` : ''} = 실투자금 <strong style="color:var(--text);">${fmtCompact(re.equity)}</strong>
        </div>
        <div>
          연 임대순수익 <strong style="color:${re.netCarry >= 0 ? 'var(--col-income)' : 'var(--col-expense)'};">${re.netCarry >= 0 ? '+' : '-'}${fmtCompact(Math.abs(re.netCarry))}</strong> (실투자금 ROE <strong>${re.equityRoePct.toFixed(2)}%</strong>)
          · 매입대비 시세차익 <strong style="color:${re.unrealizedGain >= 0 ? 'var(--col-income)' : 'var(--col-expense)'};">${re.unrealizedGain >= 0 ? '+' : '-'}${fmtCompact(Math.abs(re.unrealizedGain))}</strong>
        </div>
      </div>
    `;
  }

  // Net Worth Bridge rows
  const b = m.bridge;
  const bridgeItems = [
    { lbl: '근로·기타 저축잉여', val: b.earnedSurplus, col: b.earnedSurplus >= 0 ? '#10b981' : '#f43f5e' },
    { lbl: '자산 확정수익', val: b.confirmedReturn, col: '#0ea5e9' },
    { lbl: '부채 이자비용', val: b.debtInterest, col: '#f43f5e' },
    { lbl: '시세변동·평가조정', val: b.valuationAndOther, col: b.valuationAndOther >= 0 ? '#8b5cf6' : '#f97316' }
  ];
  const bridgeMaxAbs = Math.max(...bridgeItems.map(x => Math.abs(x.val)), 10000);
  const bridgeHtml = bridgeItems.map(it => {
    const wPct = Math.min(100, (Math.abs(it.val) / bridgeMaxAbs) * 100);
    const valCol = it.val > 0 ? 'var(--col-income)' : (it.val < 0 ? 'var(--col-expense)' : 'var(--text-muted)');
    const sgn = it.val > 0 ? '+' : (it.val < 0 ? '-' : '');
    return `
      <div class="dash-bridge-row">
        <span class="dash-bridge-lbl">${it.lbl}</span>
        <div class="dash-bridge-track"><div class="dash-bridge-fill" style="width:${wPct.toFixed(1)}%; background:${it.col};"></div></div>
        <span class="dash-bridge-val" style="color:${valCol};">${sgn}${fmtCompact(Math.abs(it.val))}</span>
      </div>
    `;
  }).join('');

  // Asset Class ROI horizontal bars
  const maxAbsRoi = Math.max(...m.assetClassRoi.map(x => Math.abs(x.roiPct)), 5);
  const assetRoiRowsHtml = m.assetClassRoi.length
    ? m.assetClassRoi.slice().sort((a, bItem) => bItem.roiPct - a.roiPct).map(ac => {
        const wPct = Math.min(100, (Math.abs(ac.roiPct) / maxAbsRoi) * 100);
        const rCol = ac.roiPct > 0 ? ac.color : (ac.roiPct < 0 ? 'var(--col-expense)' : 'var(--text-muted)');
        const sgn = ac.confirmedReturn > 0 ? '+' : (ac.confirmedReturn < 0 ? '-' : '');
        return `
          <div class="dash-roi-cat-row">
            <div class="dash-roi-cat-top">
              <span style="font-weight:700; color:var(--text); display:inline-flex; align-items:center; gap:5px;">
                <span class="dash-ann-leg-dot" style="background:${ac.color};"></span>
                <span>${_escDash(ac.name)}</span>
                <span style="font-size:10px; color:var(--text-muted); font-weight:600;">(평균 ${fmtCompact(ac.avgBal)})</span>
              </span>
              <span style="font-weight:800; color:${rCol};">
                ${ac.roiPct >= 0 ? '+' : ''}${ac.roiPct.toFixed(2)}%
                <span style="font-size:10px; color:var(--text-muted); font-weight:600;">(${sgn}${fmtCompact(Math.abs(ac.confirmedReturn))})</span>
              </span>
            </div>
            <div class="dash-bridge-track" style="height:6px;"><div class="dash-bridge-fill" style="width:${wPct.toFixed(1)}%; background:${rCol};"></div></div>
          </div>
        `;
      }).join('')
    : `<div style="font-size:11.5px; color:var(--text-muted); text-align:center; padding:8px 0;">자산군별 수익 데이터가 없습니다.</div>`;

  const basisTag = m.includeValuation ? '시세변동 포함 총수익' : '확정 현금흐름 수익';

  return `
    <div class="dash-nw-analytics-grid">
      <div class="dash-nw-card">
        <div class="dash-nw-card-head">
          <span class="dash-nw-card-title">⚖️ 레버리지 효과 & 부채비용 (${basisTag})</span>
          <span class="dash-lev-badge ${levBadgeCls}">${levBadgeTxt}</span>
        </div>

        <div class="dash-lev-compare-box">
          <div class="dash-lev-rate-box">
            <div class="dash-lev-rate-lbl">총자산 수익률 (ROA)</div>
            <div class="dash-lev-rate-val" style="color:${roaCol};">${m.roaPct >= 0 ? '+' : ''}${m.roaPct.toFixed(2)}%</div>
            <div class="dash-lev-rate-sub">수익 ${m.effectiveAssetReturn >= 0 ? '+' : '-'}${fmtCompact(Math.abs(m.effectiveAssetReturn))} / 평균자산 ${fmtCompact(m.avgAsset)}</div>
          </div>
          <div class="dash-lev-rate-box">
            <div class="dash-lev-rate-lbl">자기자본 수익률 (ROE)</div>
            <div class="dash-lev-rate-val" style="color:${roeCol};">${m.roePct !== null ? `${m.roePct >= 0 ? '+' : ''}${m.roePct.toFixed(2)}%` : '-'}</div>
            <div class="dash-lev-rate-sub">순수익 ${m.effectiveNetReturn >= 0 ? '+' : '-'}${fmtCompact(Math.abs(m.effectiveNetReturn))} / 순자산 ${fmtCompact(m.avgNetWorth)}</div>
          </div>
        </div>

        <div class="dash-lev-mini-grid">
          <div class="dash-lev-mini-item">
            <span class="lbl">레버리지 배수</span>
            <span class="val">${m.leverageRatio !== null ? `${m.leverageRatio.toFixed(2)}배` : '-'}</span>
          </div>
          <div class="dash-lev-mini-item">
            <span class="lbl">ROA−부채실효금리</span>
            <span class="val" style="color:${m.spreadPct !== null ? (m.spreadPct >= 0 ? 'var(--col-income)' : 'var(--col-expense)') : 'var(--text-muted)'};">${m.spreadPct !== null ? `${m.spreadPct >= 0 ? '+' : ''}${m.spreadPct.toFixed(2)}%p` : '-'}</span>
          </div>
          <div class="dash-lev-mini-item">
            <span class="lbl">유이자 부채 금리</span>
            <span class="val" style="color:${m.avgInterestDebt > 0 ? 'var(--col-expense)' : 'var(--text-muted)'};">${m.avgInterestDebt > 0 ? `연 ${m.interestDebtRatePct.toFixed(2)}%` : '유이자 없음'}</span>
          </div>
          <div class="dash-lev-mini-item">
            <span class="lbl">전체 부채 실효금리</span>
            <span class="val">${hasDebt ? `연 ${m.effectiveDebtRatePct.toFixed(2)}%` : '0.00%'}</span>
          </div>
        </div>

        ${hasDebt ? `
          <div>
            <div style="display:flex; justify-content:space-between; font-size:10.5px; font-weight:700; color:var(--text-muted); margin-bottom:4px;">
              <span>유이자 대출 <strong style="color:var(--col-expense);">${fmtCompact(m.avgInterestDebt)}</strong> (${intDebtShare.toFixed(0)}%)</span>
              <span>무이자·보증금 <strong style="color:var(--col-teal);">${fmtCompact(m.avgZeroIntDebt)}</strong> (${zeroDebtShare.toFixed(0)}%)</span>
            </div>
            <div class="dash-debt-split-bar">
              <div style="width:${intDebtShare.toFixed(1)}%; background:#f43f5e;"></div>
              <div style="width:${zeroDebtShare.toFixed(1)}%; background:#14b8a6;"></div>
            </div>
            <div style="font-size:10.5px; color:var(--text-muted); margin-top:4px; display:flex; justify-content:space-between; flex-wrap:wrap; gap:4px;">
              <span>연 원금상환 <strong>${fmtCompact(m.totDebtRepaid)}</strong> · 이자 <strong>${fmtCompact(m.totDebtInterest)}</strong></span>
              ${m.zeroIntInterestSaved > 0 ? `<span style="color:var(--col-teal); font-weight:700;" title="보증금·무이자 부채 ${fmtCompact(m.avgZeroIntDebt)} × 계약 전환율 연 ${m.zeroIntRefRatePct.toFixed(2)}% 기준 (가상임대수익 이중계상 없이 레버리지 효과로 단일 반영)">무이자 절감효과 연 약 +${fmtCompact(m.zeroIntInterestSaved)} (연 ${m.zeroIntRefRatePct.toFixed(1)}% 기준)</span>` : ''}
            </div>
          </div>
        ` : `<div style="font-size:11px; color:var(--text-muted);">해당 연도에 보유한 부채가 없어 100% 자기자본(1.00배)으로 운용 중입니다.</div>`}

        ${reEquityHtml}
      </div>

      <div class="dash-nw-card">
        <div class="dash-nw-card-head">
          <span class="dash-nw-card-title">📈 순자산 증감 분해 & 자산군별 ROI</span>
          <span style="font-size:11px; font-weight:800; color:${m.nwDiff >= 0 ? 'var(--col-income)' : 'var(--col-expense)'};">연간 순자산 ${m.nwDiff >= 0 ? '+' : '-'}${fmtCompact(Math.abs(m.nwDiff))}</span>
        </div>

        <div class="dash-bridge-list">
          ${bridgeHtml}
        </div>

        <div class="dash-roi-cat-list">
          <div style="font-size:11px; font-weight:800; color:var(--text-sub); margin-bottom:2px;">■ 자산군별 연간 확정 ROI (배당·이자·매매·임대)</div>
          ${assetRoiRowsHtml}
        </div>
      </div>
    </div>
  `;
}

function buildAnnualNetWorthComboSvg(monthsData, roiModel, selectedMo) {
  const roiMonths = (roiModel && roiModel.roiMonths) ? roiModel.roiMonths : [];
  const W = 1120, H = 264, padL = 62, padR = 62, padT = 32, padB = 28;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const colW = plotW / 12;
  const baseY = padT + plotH;

  // Left Y-Axis: Asset · Debt · NetWorth balances
  const valid = (monthsData || []).filter(d => d.asset !== null && d.debt !== null);
  const balVals = valid.flatMap(d => [d.asset, d.debt, Math.max(0, d.netWorth)]);
  const minBal = balVals.length ? Math.min(...balVals) : 0;
  const maxBal = balVals.length ? Math.max(...balVals, 10000) : 10000;
  const balSpan = (maxBal - minBal) || Math.max(maxBal * 0.2, 1);
  const yBalMin = Math.max(0, minBal - balSpan * 0.22);
  const yBalMax = maxBal + balSpan * 0.16;
  const yBal = v => baseY - ((v - yBalMin) / (yBalMax - yBalMin || 1)) * plotH;

  // Right Y-Axis: Monthly Asset Return (+) & Debt Interest Cost (−) bars
  const segDefs = [
    { key: 'dividend', name: '배당금', color: '#7c3aed' },
    { key: 'interest', name: '이자소득', color: '#0ea5e9' },
    { key: 'realized', name: '매매·환차익', color: '#10b981' },
    { key: 'rentCash', name: '임대월세', color: '#14b8a6' }
  ];
  if (roiModel && roiModel.includeVirtual && roiModel.totRentVirtual > 0) {
    segDefs.push({ key: 'rentVirtual', name: '가상임대', color: '#f59e0b' });
  }
  const posTotals = roiMonths.map(m => segDefs.reduce((s, sd) => s + Math.max(0, Number(m[sd.key]) || 0), 0));
  const rawMaxCf = Math.max(...posTotals, ...roiMonths.map(m => Number(m.debtInterest) || 0), 10000);
  // Give headroom so bars stay cleanly proportioned on right axis while balance curves stay crisp above
  const yCfMax = rawMaxCf * 1.45;

  // Horizontal grid + Left/Right dual Y-Axis ticks
  const gridTicksHtml = [0, 1 / 3, 2 / 3, 1].map(frac => {
    const gy = baseY - plotH * frac;
    const leftVal = yBalMin + (yBalMax - yBalMin) * frac;
    const rightVal = yCfMax * frac;
    return `
      <line x1="${padL}" y1="${gy.toFixed(1)}" x2="${W - padR}" y2="${gy.toFixed(1)}" stroke="var(--border)" stroke-dasharray="${frac === 0 ? '' : '3 3'}" stroke-width="${frac === 0 ? '1.1' : '0.9'}"/>
      <text x="${padL - 8}" y="${(gy + 3.5).toFixed(1)}" text-anchor="end" font-size="9.5" font-weight="700" fill="var(--col-asset)">${fmtCompact(Math.round(leftVal))}</text>
      <text x="${W - padR + 8}" y="${(gy + 3.5).toFixed(1)}" text-anchor="start" font-size="9.5" font-weight="700" fill="#7c3aed">${frac === 0 ? '0' : fmtCompact(Math.round(rightVal))}</text>
    `;
  }).join('');

  const axisTitlesHtml = `
    <text x="${padL - 8}" y="${padT - 13}" text-anchor="end" font-size="9.5" font-weight="800" fill="var(--col-asset)">자산·부채(좌)</text>
    <text x="${W - padR + 8}" y="${padT - 13}" text-anchor="start" font-size="9.5" font-weight="800" fill="#7c3aed">수익·이자(우)</text>
  `;

  const clipDefs = [];
  const assetPts = [], debtPts = [], nwPts = [];
  const barW = Math.min(18, colW * 0.28);

  const colsHtml = (monthsData || []).map((d, i) => {
    const cx = padL + colW * i + colW / 2;
    const isSel = d.month === selectedMo;
    const m = roiMonths[i] || { month: d.month, label: d.label, dividend: 0, interest: 0, realized: 0, rentCash: 0, rentVirtual: 0, debtInterest: 0, assetReturn: 0, netCarry: 0 };

    if (d.asset !== null && d.debt !== null) {
      assetPts.push({ x: cx, y: yBal(d.asset), d });
      debtPts.push({ x: cx, y: yBal(d.debt), d });
      nwPts.push({ x: cx, y: yBal(Math.max(0, d.netWorth)), d });
    }

    const selBg = isSel
      ? `<rect x="${(padL + colW * i + 2).toFixed(1)}" y="${padT - 5}" width="${(colW - 4).toFixed(1)}" height="${plotH + 9}" rx="8" fill="var(--col-teal)" fill-opacity="0.09" stroke="var(--col-teal)" stroke-opacity="0.36" stroke-width="1"/>`
      : '';

    const retBarX = cx - barW - 1.5;
    const costBarX = cx + 1.5;
    const segs = segDefs.map(sd => ({
      name: sd.name,
      color: sd.color,
      val: Math.max(0, Number(m[sd.key]) || 0)
    })).filter(s => s.val > 0);
    const posRetTot = posTotals[i] || 0;

    const retBuilt = buildStackedBarSvgGroup({
      clipId: `nwComboRetClip_${i}`,
      barX: retBarX,
      barW,
      baseY,
      maxV: yCfMax,
      plotH,
      segments: segs,
      secKey: 'income',
      colLabel: d.label,
      totalVal: posRetTot,
      isSel,
      hlCat: null,
      rx: 2.5
    });
    if (retBuilt.defs) clipDefs.push(retBuilt.defs);

    const costH = m.debtInterest > 0 ? Math.max(2, (m.debtInterest / yCfMax) * plotH) : 0;
    const costY = baseY - costH;
    const costRect = costH > 0
      ? `<rect x="${costBarX.toFixed(1)}" y="${costY.toFixed(1)}" width="${barW.toFixed(1)}" height="${costH.toFixed(1)}" rx="2.5" fill="#f43f5e" fill-opacity="${isSel ? '0.88' : '0.68'}"><title>${d.label} · 부채 이자비용: -${fmtNum(m.debtInterest)}원</title></rect>`
      : '';

    // Compact bar top label on selected month or notable peak
    let barTopLbl = '';
    if (isSel && (posRetTot > 0 || m.debtInterest > 0)) {
      if (posRetTot > 0) {
        barTopLbl += `<text x="${(retBarX + barW / 2).toFixed(1)}" y="${Math.max(padT + 10, retBuilt.topY - 4).toFixed(1)}" text-anchor="middle" font-size="8.5" font-weight="800" fill="#7c3aed">+${fmtCompact(posRetTot)}</text>`;
      }
      if (m.debtInterest > 0) {
        barTopLbl += `<text x="${(costBarX + barW / 2).toFixed(1)}" y="${Math.max(padT + 10, costY - 4).toFixed(1)}" text-anchor="middle" font-size="8.5" font-weight="800" fill="#f43f5e">-${fmtCompact(m.debtInterest)}</text>`;
      }
    }

    const balTip = (d.asset !== null && d.debt !== null)
      ? `순자산 ${fmtCompact(d.netWorth)} (총자산 ${fmtCompact(d.asset)} · 부채 ${fmtCompact(d.debt)})`
      : '잔액 미기록';
    const cfParts = [];
    if (m.dividend > 0) cfParts.push(`배당 +${fmtCompact(m.dividend)}`);
    if (m.interest > 0) cfParts.push(`이자 +${fmtCompact(m.interest)}`);
    if (m.realized !== 0) cfParts.push(`매매 ${m.realized > 0 ? '+' : '-'}${fmtCompact(Math.abs(m.realized))}`);
    if (m.rentCash > 0) cfParts.push(`월세 +${fmtCompact(m.rentCash)}`);
    if (roiModel && roiModel.includeVirtual && m.rentVirtual > 0) cfParts.push(`가상 +${fmtCompact(m.rentVirtual)}`);
    const fullTip = `${d.label} · ${balTip} | 자산수익 ${m.assetReturn >= 0 ? '+' : '-'}${fmtNum(Math.abs(m.assetReturn))}원${cfParts.length ? ` (${cfParts.join('·')})` : ''} · 부채이자 -${fmtNum(m.debtInterest)}원 · 순금융수익 ${m.netCarry >= 0 ? '+' : '-'}${fmtNum(Math.abs(m.netCarry))}원`;

    return `
      <g class="dash-ann-col-hit" data-ann-mo="${d.month}" style="cursor:pointer;">
        <title>${_escDash(fullTip)}</title>
        ${selBg}
        <g opacity="${isSel ? '0.94' : '0.68'}">${retBuilt.rects}</g>
        ${costRect}
        ${barTopLbl}
        <text x="${cx.toFixed(1)}" y="${H - 7}" text-anchor="middle" font-size="11" font-weight="${isSel ? '800' : '600'}" fill="${isSel ? 'var(--col-teal)' : 'var(--text-muted)'}">${d.label}</text>
      </g>
    `;
  }).join('');

  const mkPath = pts => pts.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
  const nwLine = nwPts.length >= 2 ? mkPath(nwPts) : '';
  const nwArea = nwPts.length >= 2
    ? `${nwLine} L ${nwPts[nwPts.length - 1].x.toFixed(1)} ${baseY.toFixed(1)} L ${nwPts[0].x.toFixed(1)} ${baseY.toFixed(1)} Z`
    : '';
  const assetLine = assetPts.length >= 2 ? mkPath(assetPts) : '';
  const debtLine = debtPts.length >= 2 ? mkPath(debtPts) : '';

  const dotsHtml = nwPts.map((p, idx) => {
    const aPt = assetPts[idx];
    const dPt = debtPts[idx];
    const isSel = p.d.month === selectedMo;
    const isLast = idx === nwPts.length - 1;
    const lbl = (isSel || isLast || idx === 0)
      ? `<text x="${p.x.toFixed(1)}" y="${Math.max(12, p.y - 9).toFixed(1)}" text-anchor="middle" font-size="10" font-weight="800" fill="var(--col-teal)" stroke="var(--surface)" stroke-width="2.6" paint-order="stroke">${fmtCompact(p.d.netWorth)}</text>`
      : '';
    return `
      ${aPt ? `<circle cx="${aPt.x.toFixed(1)}" cy="${aPt.y.toFixed(1)}" r="${isSel ? 4.2 : 2.8}" fill="var(--surface)" stroke="var(--col-asset)" stroke-width="2" style="pointer-events:none;"/>` : ''}
      ${dPt && isSel ? `<circle cx="${dPt.x.toFixed(1)}" cy="${dPt.y.toFixed(1)}" r="3.6" fill="var(--surface)" stroke="var(--col-debt)" stroke-width="2" style="pointer-events:none;"/>` : ''}
      <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${isSel ? 5.2 : 3.5}" fill="var(--surface)" stroke="var(--col-teal)" stroke-width="2.6" style="pointer-events:none;"/>
      ${lbl}
    `;
  }).join('');

  return `
    <svg viewBox="0 0 ${W} ${H}" width="100%" height="auto" style="display:block; overflow:visible;">
      <defs>
        ${clipDefs.join('')}
        <linearGradient id="dashNwComboAreaGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="var(--col-teal)" stop-opacity="0.14"/>
          <stop offset="100%" stop-color="var(--col-teal)" stop-opacity="0.01"/>
        </linearGradient>
      </defs>
      ${gridTicksHtml}
      ${axisTitlesHtml}
      ${colsHtml}
      ${nwArea ? `<path d="${nwArea}" fill="url(#dashNwComboAreaGrad)" style="pointer-events:none;"/>` : ''}
      ${assetLine ? `<path d="${assetLine}" fill="none" stroke="var(--col-asset)" stroke-width="2.2" style="pointer-events:none;"/>` : ''}
      ${debtLine ? `<path d="${debtLine}" fill="none" stroke="var(--col-debt)" stroke-width="2" stroke-dasharray="4 3" style="pointer-events:none;"/>` : ''}
      ${nwLine ? `<path d="${nwLine}" fill="none" stroke="var(--col-teal)" stroke-width="2.8" style="pointer-events:none;"/>` : ''}
      ${dotsHtml}
    </svg>
  `;
}

function buildAnnualNetWorthSvg(monthsData, selectedMo) {
  const W = 1120, H = 205, padL = 18, padR = 18, padT = 26, padB = 28;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const colW = plotW / 12;

  const valid = monthsData.filter(d => d.asset !== null && d.debt !== null);
  const allVals = valid.flatMap(d => [d.asset, d.debt, Math.max(0, d.netWorth)]);
  const minV = allVals.length ? Math.min(...allVals) : 0;
  const maxV = allVals.length ? Math.max(...allVals, 10000) : 10000;
  const span = (maxV - minV) || Math.max(maxV * 0.2, 1);
  const yMin = Math.max(0, minV - span * 0.15);
  const yMax = maxV + span * 0.16;
  const yScale = v => padT + plotH - ((v - yMin) / (yMax - yMin || 1)) * plotH;

  const gridLines = [0, 0.5, 1].map(r => {
    const gy = (padT + plotH * r).toFixed(1);
    return `<line x1="${padL}" y1="${gy}" x2="${W - padR}" y2="${gy}" stroke="var(--border)" stroke-dasharray="3 3" stroke-width="1"/>`;
  }).join('');

  const assetPts = [], debtPts = [], nwPts = [];
  const colsHtml = monthsData.map((d, i) => {
    const cx = padL + colW * i + colW / 2;
    const isSel = d.month === selectedMo;
    if (d.asset !== null && d.debt !== null) {
      assetPts.push({ x: cx, y: yScale(d.asset), d });
      debtPts.push({ x: cx, y: yScale(d.debt), d });
      nwPts.push({ x: cx, y: yScale(Math.max(0, d.netWorth)), d });
    }
    const selBg = isSel
      ? `<rect x="${(padL + colW * i + 2).toFixed(1)}" y="${padT - 6}" width="${(colW - 4).toFixed(1)}" height="${plotH + 10}" rx="8" fill="var(--col-teal)" fill-opacity="0.09" stroke="var(--col-teal)" stroke-opacity="0.35" stroke-width="1"/>`
      : '';
    return `
      <g class="dash-ann-col-hit" data-ann-mo="${d.month}" style="cursor:pointer;">
        ${selBg}
        <text x="${cx.toFixed(1)}" y="${H - 8}" text-anchor="middle" font-size="11" font-weight="${isSel ? '800' : '600'}" fill="${isSel ? 'var(--col-teal)' : 'var(--text-muted)'}">${d.label}</text>
      </g>
    `;
  }).join('');

  const mkPath = pts => pts.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
  const nwLine = nwPts.length >= 2 ? mkPath(nwPts) : '';
  const nwArea = nwPts.length >= 2
    ? `${nwLine} L ${nwPts[nwPts.length - 1].x.toFixed(1)} ${(padT + plotH).toFixed(1)} L ${nwPts[0].x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`
    : '';
  const assetLine = assetPts.length >= 2 ? mkPath(assetPts) : '';
  const debtLine = debtPts.length >= 2 ? mkPath(debtPts) : '';

  const dotsHtml = nwPts.map((p, idx) => {
    const aPt = assetPts[idx];
    const isSel = p.d.month === selectedMo;
    const isLast = idx === nwPts.length - 1;
    const lbl = (isSel || isLast || idx === 0)
      ? `<text x="${p.x.toFixed(1)}" y="${Math.max(12, p.y - 8).toFixed(1)}" text-anchor="middle" font-size="10" font-weight="800" fill="var(--col-teal)">${fmtCompact(p.d.netWorth)}</text>`
      : '';
    return `
      ${aPt ? `<circle cx="${aPt.x.toFixed(1)}" cy="${aPt.y.toFixed(1)}" r="${isSel ? 4 : 2.8}" fill="var(--surface)" stroke="var(--col-asset)" stroke-width="2" style="pointer-events:none;"/>` : ''}
      <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${isSel ? 5 : 3.5}" fill="var(--surface)" stroke="var(--col-teal)" stroke-width="2.5" style="pointer-events:none;"/>
      ${lbl}
    `;
  }).join('');

  return `
    <svg viewBox="0 0 ${W} ${H}" width="100%" height="auto" style="display:block; overflow:visible;">
      <defs>
        <linearGradient id="dashNwAreaGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="var(--col-teal)" stop-opacity="0.24"/>
          <stop offset="100%" stop-color="var(--col-teal)" stop-opacity="0.02"/>
        </linearGradient>
      </defs>
      ${gridLines}
      ${colsHtml}
      ${nwArea ? `<path d="${nwArea}" fill="url(#dashNwAreaGrad)" style="pointer-events:none;"/>` : ''}
      ${assetLine ? `<path d="${assetLine}" fill="none" stroke="var(--col-asset)" stroke-width="2.2" style="pointer-events:none;"/>` : ''}
      ${debtLine ? `<path d="${debtLine}" fill="none" stroke="var(--col-debt)" stroke-width="2" stroke-dasharray="4 3" style="pointer-events:none;"/>` : ''}
      ${nwLine ? `<path d="${nwLine}" fill="none" stroke="var(--col-teal)" stroke-width="2.8" style="pointer-events:none;"/>` : ''}
      ${dotsHtml}
    </svg>
  `;
}

function buildAnnualBreakdownHtml(expCats, quarters, totalYearExp, hasVirtual = false, opts = {}) {
  const barStyle = opts.barStyle || 'grouped';
  const isMultiSeg = barStyle === 'grouped' || barStyle === 'stacked';
  const incLegend = Array.isArray(opts.incLegend) ? opts.incLegend : [];
  const expLegend = Array.isArray(opts.expLegend) ? opts.expLegend : [];
  const expGroupLegend = Array.isArray(opts.expGroupLegend) ? opts.expGroupLegend : [];
  const hlCat = (isMultiSeg && opts.highlightCat) ? opts.highlightCat : null;

  const top5 = expCats.slice(0, 5);
  const top5Html = top5.length
    ? top5.map((item, idx) => {
        const pct = totalYearExp > 0 ? (item.total / totalYearExp) * 100 : 0;
        const catCol = getAnnualCatColor('expense', item.name, idx);
        return `
          <div class="dash-top5-row">
            <div class="dash-top5-head">
              <span style="display:inline-flex; align-items:center; gap:5px;"><span class="dash-ann-leg-dot" style="background:${catCol};"></span>${idx + 1}. ${_escDash(item.name)}</span>
              <span><strong>${fmtNum(item.total)}원</strong> <span style="color:var(--text-muted);">(${pct.toFixed(1)}%)</span></span>
            </div>
            <div class="dash-top5-track">
              <div class="dash-top5-fill" style="width:${Math.min(100, pct).toFixed(1)}%; background:${catCol};"></div>
            </div>
          </div>
        `;
      }).join('')
    : `<div style="font-size:12px; color:var(--text-muted); padding:18px 0; text-align:center;">해당 연도의 소비 데이터가 없습니다.</div>`;

  const qMax = Math.max(...quarters.flatMap(q => [(Number(q.cashInc) || 0) + (Number(q.virtInc) || 0), q.exp]), 10000);
  const W = 400, H = 205, padL = 14, padR = 14, padT = 32, padB = 26;
  const plotW = W - padL - padR, plotH = H - padT - padB;
  const colW = plotW / 4;
  const baseY = padT + plotH;

  const qClipDefs = [];
  const qCols = quarters.map((q, i) => {
    const cx = padL + colW * i + colW / 2;
    const bw = 22;
    const qCash = Math.max(0, Number(q.cashInc) || 0);
    const qVirt = Math.max(0, Number(q.virtInc) || 0);
    const qIncTot = qCash + qVirt;
    const qBarX = cx - bw - 2;
    const qExpX = cx + 2;
    const qLblX = (cx - bw / 2 - 2).toFixed(1);

    let qIncBars = '', qExpBars = '';
    let qIncTopY = baseY, qExpTopY = baseY;

    if (isMultiSeg) {
      const qIncSegs = incLegend.map(item => ({
        name: item.name,
        color: item.color,
        isVirtual: !!item.isVirtual,
        val: Math.max(0, Number((q.incByCat || {})[item.name]) || 0)
      })).filter(s => s.val > 0);
      const qExpSegs = (() => {
        if (barStyle !== 'grouped') {
          return expLegend.map(item => ({
            name: item.name,
            color: item.color,
            val: Math.max(0, Number((q.expByCat || {})[item.name]) || 0)
          })).filter(s => s.val > 0);
        }
        const splitG = (hlCat && hlCat.sec === 'expense' && DASH_ANNUAL_EXP_GROUP_META[hlCat.name]) ? hlCat.name : '';
        const out = [];
        expGroupLegend.forEach(item => {
          if (splitG && item.name === splitG) {
            expLegend
              .filter(catIt => getAnnualExpGroupName(catIt.name) === splitG)
              .forEach(catIt => {
                const v = Math.max(0, Number((q.expByCat || {})[catIt.name]) || 0);
                if (v > 0) out.push({ name: catIt.name, groupName: splitG, color: catIt.color, val: v });
              });
          } else {
            const v = Math.max(0, Number((q.expByGroup || {})[item.name]) || 0);
            if (v > 0) out.push({ name: item.name, color: item.color, val: v, detailNote: buildExpGroupDetailNote(q.expByCat, item.name) });
          }
        });
        return out;
      })();

      const qiBuilt = buildStackedBarSvgGroup({
        clipId: `qIncClip_${i}`,
        barX: qBarX,
        barW: bw,
        baseY,
        maxV: qMax,
        plotH,
        segments: qIncSegs,
        secKey: 'income',
        colLabel: q.label,
        totalVal: qIncTot,
        isSel: true,
        hlCat,
        rx: 4
      });
      const qeBuilt = buildStackedBarSvgGroup({
        clipId: `qExpClip_${i}`,
        barX: qExpX,
        barW: bw,
        baseY,
        maxV: qMax,
        plotH,
        segments: qExpSegs,
        secKey: 'expense',
        colLabel: q.label,
        totalVal: q.exp,
        isSel: true,
        hlCat,
        rx: 4
      });
      if (qiBuilt.defs) qClipDefs.push(qiBuilt.defs);
      if (qeBuilt.defs) qClipDefs.push(qeBuilt.defs);
      qIncBars = qiBuilt.rects;
      qExpBars = qeBuilt.rects;
      qIncTopY = qiBuilt.topY;
      qExpTopY = qeBuilt.topY;
    } else {
      const qCashH = qCash > 0 ? Math.max(2, (qCash / qMax) * plotH) : 0;
      const qVirtH = qVirt > 0 ? Math.max(2, (qVirt / qMax) * plotH) : 0;
      const qCashY = baseY - qCashH;
      const qVirtY = qCashY - qVirtH;
      qIncTopY = qVirtH > 0 ? qVirtY : qCashY;
      const eh = q.exp > 0 ? Math.max(2, (q.exp / qMax) * plotH) : 0;
      qExpTopY = baseY - eh;
      qIncBars = `
        ${qCashH > 0 ? `<rect x="${qBarX.toFixed(1)}" y="${qCashY.toFixed(1)}" width="${bw}" height="${qCashH.toFixed(1)}" rx="${qVirtH > 0 ? '2' : '4'}" fill="var(--col-income)" fill-opacity="0.85"/>` : ''}
        ${qVirtH > 0 ? `<rect x="${qBarX.toFixed(1)}" y="${qVirtY.toFixed(1)}" width="${bw}" height="${qVirtH.toFixed(1)}" rx="4" fill="var(--col-debt)" fill-opacity="0.72"/>` : ''}
      `;
      qExpBars = eh > 0 ? `<rect x="${qExpX.toFixed(1)}" y="${qExpTopY.toFixed(1)}" width="${bw}" height="${eh.toFixed(1)}" rx="4" fill="var(--col-expense)" fill-opacity="0.85"/>` : '';
    }

    const qMainY = Math.max(19, qIncTopY - 4);
    return `
      ${qIncBars}
      ${qExpBars}
      ${qVirt > 0 ? `<text x="${qLblX}" y="${Math.max(9, qMainY - 10).toFixed(1)}" text-anchor="middle" font-size="8.5" font-weight="700" fill="var(--col-debt)">+${fmtCompact(qVirt)}</text>` : ''}
      ${(qCash > 0 || qVirt > 0) ? `<text x="${qLblX}" y="${qMainY.toFixed(1)}" text-anchor="middle" font-size="9.5" font-weight="700" fill="var(--col-income)">${fmtCompact(qCash)}</text>` : ''}
      ${q.exp > 0 ? `<text x="${(cx + bw / 2 + 2).toFixed(1)}" y="${Math.max(12, qExpTopY - 4).toFixed(1)}" text-anchor="middle" font-size="9.5" font-weight="700" fill="var(--col-expense)">${fmtCompact(q.exp)}</text>` : ''}
      <text x="${cx.toFixed(1)}" y="${H - 7}" text-anchor="middle" font-size="11" font-weight="800" fill="var(--text-sub)">${q.label}</text>
    `;
  }).join('');

  const qSvg = `
    <svg viewBox="0 0 ${W} ${H}" width="100%" height="auto" style="display:block; overflow:visible;">
      ${qClipDefs.length ? `<defs>${qClipDefs.join('')}</defs>` : ''}
      <line x1="${padL}" y1="${baseY}" x2="${W - padR}" y2="${baseY}" stroke="var(--border)" stroke-width="1"/>
      ${qCols}
    </svg>
  `;

  const styleToggleHtml = `
    <div class="dash-ann-style-seg" title="분기 막대그래프 표시 방식 전환">
      <button type="button" class="dash-ann-style-btn ${barStyle === 'grouped' ? 'active' : ''}" data-ann-barstyle="grouped">지출 2그룹</button>
      <button type="button" class="dash-ann-style-btn ${barStyle === 'stacked' ? 'active' : ''}" data-ann-barstyle="stacked">대분류 전체</button>
      <button type="button" class="dash-ann-style-btn ${barStyle === 'total' ? 'active' : ''}" data-ann-barstyle="total">합계 2색</button>
    </div>
  `;

  return `
    <div class="dash-breakdown-grid">
      <div class="dash-annual-chart-box">
        <div class="dash-annual-legend">
          <span style="font-weight:800; color:var(--text);">■ 연간 소비 카테고리 TOP 5</span>
          <span>총 ${fmtCompact(totalYearExp)}원</span>
        </div>
        ${top5Html}
      </div>
      <div class="dash-annual-chart-box">
        <div class="dash-annual-legend">
          <span style="font-weight:800; color:var(--text);">■ 분기별 수입 · 지출 비교</span>
          ${styleToggleHtml}
        </div>
        ${qSvg}
      </div>
    </div>
  `;
}

function buildAnnualSelectedMonthDetailHtml(targetYear, selRow, mode) {
  if (!selRow) return '';
  const mo = selRow.month;
  const ym = ymKey(targetYear, mo);
  const primaryUser = (state.users && state.users[0] && state.users[0].name) || '본인';
  const nwNote = (selRow.netWorth !== null)
    ? ` · 순자산 <strong style="color:var(--col-teal);">${fmtCompact(selRow.netWorth)}원</strong>`
    : '';

  const actSaveParts = [];
  if (selRow.depSave) actSaveParts.push(`예적금 ${fmtCompact(selRow.depSave)}`);
  if (selRow.penSave) actSaveParts.push(`개인연금 ${fmtCompact(selRow.penSave)}`);
  const actSaveBreakdown = actSaveParts.length ? ` <span style="font-size:0.9em; color:var(--text-muted);">(${actSaveParts.join(' + ')})</span>` : '';
  const virtTag = selRow.virtInc > 0
    ? ` <span style="font-size:0.9em; color:var(--col-debt); font-weight:700;">(+가상 ${fmtCompact(selRow.virtInc)} 별도)</span>`
    : '';
  const headerHtml = `
    <div class="dash-ann-insp-head">
      <span>
        <strong style="font-size:1.05em;">📌 ${targetYear}년 ${mo}월 상세 내역:</strong>
        수입 <strong style="color:var(--col-income);">${fmtNum(selRow.cashInc)}원</strong>${virtTag} ·
        지출 <strong style="color:var(--col-expense);">${fmtNum(selRow.exp)}원</strong> ·
        수지차액 <strong style="color:${selRow.cashNetSave >= 0 ? 'var(--col-asset)' : 'var(--col-expense)'};">${selRow.cashNetSave >= 0 ? '+' : '-'}${fmtNum(Math.abs(selRow.cashNetSave))}원</strong> ·
        실제저축 <strong style="color:${selRow.actualSave >= 0 ? 'var(--col-purple)' : 'var(--col-expense)'};">${selRow.actualSave >= 0 ? '+' : '-'}${fmtNum(Math.abs(selRow.actualSave))}원</strong>${actSaveBreakdown}${nwNote}
      </span>
      <button type="button" class="btn-mini accent" id="dashAnnJumpMonthBtn">${targetYear}.${pad2(mo)} 대시보드 이동</button>
    </div>
  `;

  if (mode === 'networth') {
    const curY = Number(state.currentYear) || new Date().getFullYear();
    const curM = Number(state.currentMonth) || (new Date().getMonth() + 1);
    const maxD = typeof daysInMonth === 'function' ? daysInMonth(targetYear, mo) : new Date(targetYear, mo, 0).getDate();
    const moEndIso = `${targetYear}-${pad2(mo)}-${pad2(maxD)}`;
    const ufActive = isUserFilterActive();

    const priceMap = new Map();
    if (state.secPriceCache && typeof state.secPriceCache === 'object') {
      Object.entries(state.secPriceCache).forEach(([k, v]) => { if (Number(v) > 0) priceMap.set(k, Number(v)); });
    }
    (state.assetDetails || []).forEach(g => {
      if (g.catId !== 'ast_sec' && g.catId !== 'ast_pen') return;
      (g.items || []).forEach(it => { if (Number(it.curPrice) > 0) priceMap.set(`${it.institution}|${it.account}|${it.name}`, Number(it.curPrice)); });
    });

    const assetRows = [];
    if (ufActive || (targetYear === curY && mo === curM)) {
      (state.categories.asset || []).forEach(c => {
        const v = getFilteredCatValue('asset', c, targetYear, mo);
        if (v > 0) assetRows.push({ name: c.name, amount: v });
      });
    } else if (typeof computeSecAndPenTotalsAsOf === 'function') {
      const sp = computeSecAndPenTotalsAsOf(moEndIso, priceMap);
      const npsVal = typeof computeNationalPensionTotalAsOf === 'function' ? computeNationalPensionTotalAsOf(ym) : 0;
      const reRes = typeof computeRealEstateTotalAsOf === 'function' ? computeRealEstateTotalAsOf(moEndIso) : { val: 0, has: false };
      const nonSec = typeof computeNonSecAssetTotalsAsOf === 'function'
        ? computeNonSecAssetTotalsAsOf(moEndIso)
        : { ast_dep: { val: 0, has: false }, ast_cash: { val: 0, has: false }, ast_etc: { val: 0, has: false } };
      (state.categories.asset || []).forEach(c => {
        let v = 0;
        if (c.id === 'ast_sec') v = sp.hasSecTx ? sp.secTotal : getCatValue(c, targetYear, mo);
        else if (c.id === 'ast_pen') v = sp.hasPenTx ? (sp.penTotalExNps + npsVal) : Math.max(npsVal, getCatValue(c, targetYear, mo));
        else if (c.id === 'ast_re' || c.name === '부동산') v = reRes.has ? reRes.val : getCatValue(c, targetYear, mo);
        else if (c.id === 'ast_dep') v = nonSec.ast_dep.has ? nonSec.ast_dep.val : getCatValue(c, targetYear, mo);
        else if (c.id === 'ast_cash') v = nonSec.ast_cash.has ? nonSec.ast_cash.val : getCatValue(c, targetYear, mo);
        else if (c.id === 'ast_etc') v = nonSec.ast_etc.has ? nonSec.ast_etc.val : getCatValue(c, targetYear, mo);
        else v = getCatValue(c, targetYear, mo);
        if (v > 0) assetRows.push({ name: c.name, amount: Math.round(v) });
      });
    }

    const debtRows = [];
    if (ufActive || (targetYear === curY && mo === curM)) {
      (state.categories.debt || []).forEach(c => {
        const v = getFilteredCatValue('debt', c, targetYear, mo);
        if (v > 0) debtRows.push({ name: c.name, amount: v });
      });
    } else if (typeof computeDebtCatBalancesAsOf === 'function') {
      const dbtRes = computeDebtCatBalancesAsOf(moEndIso);
      (state.categories.debt || []).forEach(c => {
        let v = 0;
        if (c.id === 'dbt_3' || c.name === '카드할부') v = getCatValue(c, targetYear, mo);
        else if (dbtRes.catsWithTxs.has(c.name)) v = Math.max(0, Math.round(dbtRes.catBalanceSum[c.name] || 0));
        else v = getCatValue(c, targetYear, mo);
        if (v > 0) debtRows.push({ name: c.name, amount: v });
      });
    }

    const aTotal = selRow.asset || 0;
    const dTotal = selRow.debt || 0;
    const aListHtml = assetRows.length
      ? assetRows.sort((a, b) => b.amount - a.amount).map(r => `
          <div class="dash-ann-tx-row">
            <span class="dash-ann-tx-left"><strong>${_escDash(r.name)}</strong> <span class="dash-ann-tx-meta">(${aTotal > 0 ? ((r.amount / aTotal) * 100).toFixed(1) : '0.0'}%)</span></span>
            <span class="dash-ann-tx-amt" style="color:var(--col-asset);">${fmtNum(r.amount)}원</span>
          </div>
        `).join('')
      : `<div style="color:var(--text-muted); font-size:11.5px; padding:6px 0;">해당 월 자산 데이터 없음</div>`;

    const dListHtml = debtRows.length
      ? debtRows.sort((a, b) => b.amount - a.amount).map(r => `
          <div class="dash-ann-tx-row">
            <span class="dash-ann-tx-left"><strong>${_escDash(r.name)}</strong> <span class="dash-ann-tx-meta">(${dTotal > 0 ? ((r.amount / dTotal) * 100).toFixed(1) : '0.0'}%)</span></span>
            <span class="dash-ann-tx-amt" style="color:var(--col-debt);">${fmtNum(r.amount)}원</span>
          </div>
        `).join('')
      : `<div style="color:var(--text-muted); font-size:11.5px; padding:6px 0;">해당 월 부채 잔액 없음</div>`;

    let moCarryStripHtml = '';
    if (typeof computeAnnualRoiAndLeverageModel === 'function') {
      const mRoi = computeAnnualRoiAndLeverageModel(targetYear, [selRow], {
        includeVirtual: false,
        includeValuation: false
      }).roiMonths[mo - 1];
      if (mRoi && (mRoi.assetReturn !== 0 || mRoi.debtInterest > 0)) {
        const carryCol = mRoi.netCarry >= 0 ? 'var(--col-income)' : 'var(--col-expense)';
        moCarryStripHtml = `
          <div style="font-size:11px; font-weight:700; color:var(--text-sub); margin:-2px 0 8px; padding:5px 9px; border-radius:8px; background:var(--surface-2); border:1px solid var(--border); display:flex; gap:10px; flex-wrap:wrap;">
            <span>${mo}월 자산수익 <strong style="color:var(--col-asset);">${mRoi.assetReturn >= 0 ? '+' : '-'}${fmtNum(Math.abs(mRoi.assetReturn))}원</strong></span>
            <span>부채이자 <strong style="color:var(--col-expense);">-${fmtNum(mRoi.debtInterest)}원</strong></span>
            <span>순금융수익 <strong style="color:${carryCol};">${mRoi.netCarry >= 0 ? '+' : '-'}${fmtNum(Math.abs(mRoi.netCarry))}원</strong></span>
            ${mRoi.debtRepaid > 0 ? `<span>원금상환 <strong>${fmtNum(mRoi.debtRepaid)}원</strong></span>` : ''}
          </div>
        `;
      }
    }

    return `
      <div class="dash-annual-inspector" id="dashAnnualInspectorBox">
        ${headerHtml}
        ${moCarryStripHtml}
        <div class="dash-ann-insp-grid">
          <div class="dash-ann-detail-card">
            <div class="dash-ann-detail-title">
              <span style="color:var(--col-asset);">■ ${mo}월말 자산 구성</span>
              <span style="color:var(--col-asset);">${fmtNum(aTotal)}원</span>
            </div>
            <div class="dash-ann-tx-list">${aListHtml}</div>
          </div>
          <div class="dash-ann-detail-card">
            <div class="dash-ann-detail-title">
              <span style="color:var(--col-debt);">■ ${mo}월말 부채 구성</span>
              <span style="color:var(--col-debt);">${fmtNum(dTotal)}원</span>
            </div>
            <div class="dash-ann-tx-list">${dListHtml}</div>
          </div>
        </div>
      </div>
    `;
  }

  // Cashflow / Breakdown mode: collect actual income & expense items for the selected month
  const incItems = [];
  (state.incomeTransactions || []).forEach(tx => {
    if (!(tx.date || '').startsWith(ym) || !isUserSelected(tx.user || primaryUser)) return;
    incItems.push({
      date: (tx.date || '').slice(5),
      cat: tx.cat1 || '수입',
      title: (tx.memo || '').trim() || tx.cat2 || tx.cat1 || '수입',
      amount: Number(tx.amount) || 0
    });
  });
  (state.virtualIncomeTransactions || []).forEach(tx => {
    if (!(tx.date || '').startsWith(ym) || !isUserSelected(tx.user || primaryUser)) return;
    incItems.push({
      date: (tx.date || '').slice(5),
      cat: tx.cat1 || '사업소득',
      title: tx.propertyName ? `${tx.propertyName} 가상수익` : (tx.cat2 || '가상수익'),
      amount: Number(tx.amount) || 0,
      isVirtual: true
    });
  });
  (state.secTransactions || []).forEach(tx => {
    if (!(tx.date || '').startsWith(ym) || !isUserSelected(tx.user || primaryUser)) return;
    if (tx.txType === 'dividend') {
      const kMeta = typeof getSecIncomeKindMeta === 'function' ? getSecIncomeKindMeta(tx) : { label: '주식배당', badge: '배당', dashCat2: '배당금', isDividend: true };
      const dTitle = kMeta.isDividend
        ? `${tx.itemName || tx.account || '증권'} 배당`
        : (tx.itemName ? `${tx.itemName} ${kMeta.badge}` : ((tx.memo || '').trim() || kMeta.label));
      incItems.push({
        date: (tx.date || '').slice(5),
        cat: '금융소득',
        title: dTitle,
        amount: Number(tx.amount) || 0
      });
    } else if (tx.txType === 'sell' && (Number(tx._realizedGain) || 0) > 0) {
      const accInfo = (state.investAccounts || []).find(a => a.institution === tx.institution && a.account === tx.account);
      if (!(typeof isTaxExemptInvestAccount === 'function' && isTaxExemptInvestAccount(accInfo, tx))) {
        incItems.push({
          date: (tx.date || '').slice(5),
          cat: '양도·기타소득',
          title: `${tx.itemName || '증권'} 양도차익`,
          amount: Number(tx._realizedGain) || 0
        });
      }
    } else if (typeof isPensionPayoutTx === 'function' && isPensionPayoutTx(tx)) {
      const pMeta = typeof getPensionPayoutSourceMeta === 'function' ? getPensionPayoutSourceMeta(tx) : { label: '연금수령' };
      incItems.push({
        date: (tx.date || '').slice(5),
        cat: '연금소득',
        title: `${tx.account || tx.productName || '연금'} ${pMeta.label}`,
        amount: Number(tx.amount) || 0
      });
    }
  });
  (state.autoDepositInterestTxs || []).forEach(tx => {
    if (!(tx.date || '').startsWith(ym) || !isUserSelected(tx.user || primaryUser)) return;
    incItems.push({
      date: (tx.date || '').slice(5),
      cat: '금융소득',
      title: (tx.memo || '').trim() || '예적금 이자',
      amount: Number(tx.amount) || 0
    });
  });
  if (typeof getFxRealizedGainEvents === 'function') {
    getFxRealizedGainEvents(isUserSelected).forEach(ev => {
      if (ev.ym !== ym) return;
      incItems.push({
        date: (ev.date || '').slice(5),
        cat: '양도·기타소득',
        title: `${ev.currency || '외화'} 환차익 (${ev.bank || ''} ${ev.account || ''})`.trim(),
        amount: Number(ev.realizedGain) || 0
      });
    });
  }
  incItems.sort((a, b) => b.amount - a.amount);

  const expItems = [];
  (state.expenseTransactions || []).forEach(tx => {
    if (tx.isVoucherCharge) return;
    if (!isUserSelected(tx.user || primaryUser)) return;
    let effAmt = 0;
    let suffix = '';
    if ((tx.date || '').startsWith(ym)) effAmt += Number(tx.netAmount) || 0;
    if (tx.isCancelled && typeof getExpenseCancellationInfo === 'function') {
      const cInfo = getExpenseCancellationInfo(tx);
      if (cInfo.isCancelled && cInfo.cancelYM === ym) {
        effAmt -= cInfo.cancelAmount;
        if (!(tx.date || '').startsWith(ym)) suffix = ' [취소환급]';
        else if (cInfo.isPartialCancel) suffix = ' [부분취소]';
      }
    }
    if (effAmt === 0) return;
    expItems.push({
      date: (tx.date || '').slice(5),
      cat: tx.cat1 || '지출',
      sub: tx.cat3 || tx.cat2 || '',
      title: ((tx.memo || '').trim() || tx.cat3 || tx.cat2 || tx.cat1) + suffix,
      amount: effAmt
    });
  });
  expItems.sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount));

  const virtByCat = {};
  (state.virtualIncomeTransactions || []).forEach(v => {
    if (!(v.date || '').startsWith(ym) || !isUserSelected(v.user || primaryUser)) return;
    const cn = v.cat1 || '사업소득';
    virtByCat[cn] = (virtByCat[cn] || 0) + (Number(v.amount) || 0);
  });
  const incCatChips = (state.categories.income || [])
    .map(c => ({ name: c.name, val: Math.max(0, getFilteredCatValue('income', c, targetYear, mo) - (virtByCat[c.name] || 0)) }))
    .filter(x => x.val > 0)
    .sort((a, b) => b.val - a.val)
    .map((x, idx) => `<span class="dash-ann-cat-chip"><span class="dash-ann-leg-dot" style="background:${getAnnualCatColor('income', x.name, idx)}; display:inline-block; margin-right:3px; vertical-align:middle;"></span>${_escDash(x.name)} <strong style="color:var(--col-income);">${fmtCompact(x.val)}</strong></span>`)
    .join('')
    + (selRow.virtInc > 0 ? `<span class="dash-ann-cat-chip"><span class="dash-ann-leg-dot" style="background:${getAnnualCatColor('income', '가상수익')}; display:inline-block; margin-right:3px; vertical-align:middle;"></span>가상수익 <strong style="color:var(--col-debt);">+${fmtCompact(selRow.virtInc)}</strong></span>` : '');

  const expCatChips = (state.categories.expense || [])
    .map(c => ({ name: c.name, val: getFilteredCatValue('expense', c, targetYear, mo) }))
    .filter(x => x.val > 0)
    .sort((a, b) => b.val - a.val)
    .map((x, idx) => `<span class="dash-ann-cat-chip"><span class="dash-ann-leg-dot" style="background:${getAnnualCatColor('expense', x.name, idx)}; display:inline-block; margin-right:3px; vertical-align:middle;"></span>${_escDash(x.name)} <strong style="color:var(--col-expense);">${fmtCompact(x.val)}</strong></span>`)
    .join('');

  const incListHtml = incItems.length
    ? incItems.slice(0, 6).map(it => `
        <div class="dash-ann-tx-row">
          <span class="dash-ann-tx-left"><span class="dash-ann-tx-meta">${_escDash(it.date)} · ${_escDash(it.cat)}</span>${_escDash(it.title)}${it.isVirtual ? ` <span class="virtual-pill">장부상 가상</span>` : ''}</span>
          <span class="dash-ann-tx-amt" style="color:${it.isVirtual ? 'var(--col-debt)' : 'var(--col-income)'};">+${fmtNum(it.amount)}원</span>
        </div>
      `).join('') + (incItems.length > 6 ? `<div style="font-size:11px; color:var(--text-muted); text-align:right;">외 ${incItems.length - 6}건</div>` : '')
    : `<div style="color:var(--text-muted); font-size:11.5px; padding:6px 0;">${mo}월 수입 상세 내역이 없습니다.</div>`;

  const expListHtml = expItems.length
    ? expItems.slice(0, 6).map(it => `
        <div class="dash-ann-tx-row">
          <span class="dash-ann-tx-left"><span class="dash-ann-tx-meta">${_escDash(it.date)} · ${_escDash(it.cat)}</span>${_escDash(it.title)}</span>
          <span class="dash-ann-tx-amt" style="color:${it.amount < 0 ? 'var(--col-income)' : 'var(--col-expense)'};">${it.amount < 0 ? `+${fmtNum(Math.abs(it.amount))}` : `-${fmtNum(it.amount)}`}원</span>
        </div>
      `).join('') + (expItems.length > 6 ? `<div style="font-size:11px; color:var(--text-muted); text-align:right;">외 ${expItems.length - 6}건</div>` : '')
    : `<div style="color:var(--text-muted); font-size:11.5px; padding:6px 0;">${mo}월 지출 상세 내역이 없습니다.</div>`;

  return `
    <div class="dash-annual-inspector" id="dashAnnualInspectorBox">
      ${headerHtml}
      <div class="dash-ann-insp-grid">
        <div class="dash-ann-detail-card">
          <div class="dash-ann-detail-title">
            <span style="color:var(--col-income);">■ ${mo}월 수입 상세 (${incItems.length}건)${selRow.virtInc > 0 ? ` <span style="font-size:10.5px; color:var(--col-debt); font-weight:700;">(가상 ${fmtCompact(selRow.virtInc)} 별도)</span>` : ''}</span>
            <span style="color:var(--col-income);">+${fmtNum(selRow.cashInc)}원</span>
          </div>
          ${incCatChips ? `<div class="dash-ann-cat-chips">${incCatChips}</div>` : ''}
          <div class="dash-ann-tx-list">${incListHtml}</div>
        </div>
        <div class="dash-ann-detail-card">
          <div class="dash-ann-detail-title">
            <span style="color:var(--col-expense);">■ ${mo}월 지출 상세 (${expItems.length}건)${selRow.exp > 0 && selRow.expByGroup ? ` <span style="font-size:10.5px; color:var(--text-muted); font-weight:700;">(필수 ${fmtCompact(selRow.expByGroup['필수·고정'] || 0)} · 소비 ${fmtCompact(selRow.expByGroup['변동·소비'] || 0)})</span>` : ''}</span>
            <span style="color:var(--col-expense);">-${fmtNum(selRow.exp)}원</span>
          </div>
          ${expCatChips ? `<div class="dash-ann-cat-chips">${expCatChips}</div>` : ''}
          <div class="dash-ann-tx-list">${expListHtml}</div>
        </div>
      </div>
    </div>
  `;
}

function renderDashboardAnnualAnalysis() {
  const host = document.getElementById('dashboardAnnualAnalysis');
  if (!host) return;

  // v37.34: PC 데스크톱 또는 태블릿 가로모드에서만 표시·렌더링 (모바일·태블릿 세로는 DOM 비우고 스킵)
  if (typeof isAnnualAnalysisViewport === 'function' && !isAnnualAnalysisViewport()) {
    host.innerHTML = '';
    host.dataset.rendered = '0';
    return;
  }
  host.dataset.rendered = '1';

  const targetYear = dashAnnualYearOverride || Number(state.currentYear) || new Date().getFullYear();
  const data = computeAnnualDashboardData(targetYear);
  const { monthsData, expCats, quarters, incLegend, expLegend, expGroupLegend } = data;
  const activeExpLegend = dashAnnualBarStyle === 'grouped' ? expGroupLegend : expLegend;
  // Clear highlight if selected category has no data in the current targetYear/style
  if (dashAnnualHighlightCat) {
    const legPool = dashAnnualHighlightCat.sec === 'income' ? incLegend : activeExpLegend;
    if (!legPool.some(item => item.name === dashAnnualHighlightCat.name)) {
      dashAnnualHighlightCat = null;
    }
  }

  const defaultSelMo = (targetYear === Number(state.currentYear)) ? Number(state.currentMonth) : 12;
  const selMo = (dashAnnualSelectedMonth >= 1 && dashAnnualSelectedMonth <= 12) ? dashAnnualSelectedMonth : defaultSelMo;
  const selRow = monthsData[selMo - 1] || monthsData[0];

  const totInc = monthsData.reduce((s, d) => s + d.inc, 0);
  const totVirt = monthsData.reduce((s, d) => s + (Number(d.virtInc) || 0), 0);
  const totCashInc = monthsData.reduce((s, d) => s + (Number(d.cashInc) || 0), 0);
  const totExp = monthsData.reduce((s, d) => s + d.exp, 0);
  const totNetSave = totCashInc - totExp; // v37.36: 총수입(가상수익 제외) 기준 수지차액
  const netSaveRate = totCashInc > 0 ? (totNetSave / totCashInc) * 100 : 0;
  const totDepSave = monthsData.reduce((s, d) => s + (Number(d.depSave) || 0), 0);
  const totPenSave = monthsData.reduce((s, d) => s + (Number(d.penSave) || 0), 0);
  const totActualSave = totDepSave + totPenSave; // 연간 실제 저축액 (예적금 + 개인연금)
  const rateBaseInc = totCashInc > 0 ? totCashInc : totInc;
  const actualSaveRate = rateBaseInc > 0 ? (totActualSave / rateBaseInc) * 100 : 0;
  const hasVirtual = totVirt > 0;

  const validNw = monthsData.filter(d => d.netWorth !== null);
  const firstNw = validNw.length ? validNw[0] : null;
  const lastNw = validNw.length ? validNw[validNw.length - 1] : null;
  const nwDiff = (firstNw && lastNw) ? (lastNw.netWorth - firstNw.netWorth) : 0;
  const debtRatio = (lastNw && lastNw.asset > 0) ? (lastNw.debt / lastNw.asset) * 100 : 0;

  const ufTag = isUserFilterActive() ? ` · ${getSelectedUsersLabel()}` : '';

  let kpisHtml = '';
  let chartBodyHtml = '';

  let nwRoiModel = null;
  if (dashAnnualMode === 'networth') {
    nwRoiModel = computeAnnualRoiAndLeverageModel(targetYear, monthsData, {
      includeVirtual: false,
      includeValuation: dashAnnualNwIncludeValuation
    });
    const rm = nwRoiModel;
    const nwAiOpen = typeof isAnnualAssetAiPanelOpen === 'function' && isAnnualAssetAiPanelOpen();
    const roiSubParts = [];
    if (rm.totDividend > 0) roiSubParts.push(`배당 ${fmtCompact(rm.totDividend)}`);
    if (rm.totInterest > 0) roiSubParts.push(`이자 ${fmtCompact(rm.totInterest)}`);
    if (rm.totRealized !== 0) roiSubParts.push(`매매 ${rm.totRealized > 0 ? '+' : '-'}${fmtCompact(Math.abs(rm.totRealized))}`);
    if (rm.totRentCash > 0) roiSubParts.push(`월세 ${fmtCompact(rm.totRentCash)}`);
    if (rm.includeVirtual && rm.totRentVirtual > 0) roiSubParts.push(`가상 ${fmtCompact(rm.totRentVirtual)}`);

    kpisHtml = `
      <div class="dash-ann-kpi" style="--ak-col: var(--col-teal);">
        <div class="dash-ann-kpi-lbl">${lastNw ? `${lastNw.month}월 기준` : '현재'} 순자산 (자산−부채)</div>
        <div class="dash-ann-kpi-val" style="color:var(--col-teal);">${lastNw ? `${fmtNum(lastNw.netWorth)}원` : '0원'}</div>
        <div class="dash-ann-kpi-sub">연초대비 <strong style="color:${nwDiff >= 0 ? 'var(--col-income)' : 'var(--col-expense)'};">${nwDiff >= 0 ? '+' : '-'}${fmtCompact(Math.abs(nwDiff))}</strong> · 부채비율 ${debtRatio.toFixed(1)}%</div>
      </div>
      <div class="dash-ann-kpi" style="--ak-col: var(--col-asset);">
        <div class="dash-ann-kpi-lbl">${targetYear}년 자산수익 · ROA (${rm.includeValuation ? '평가포함' : '확정'})</div>
        <div class="dash-ann-kpi-val" style="color:${rm.effectiveAssetReturn >= 0 ? 'var(--col-asset)' : 'var(--col-expense)'};">${rm.effectiveAssetReturn >= 0 ? '+' : '-'}${fmtNum(Math.abs(rm.effectiveAssetReturn))}원</div>
        <div class="dash-ann-kpi-sub">ROA <strong>${rm.roaPct >= 0 ? '+' : ''}${rm.roaPct.toFixed(2)}%</strong>${roiSubParts.length ? ` · ${roiSubParts.slice(0, 3).join('·')}` : ''}</div>
      </div>
      <div class="dash-ann-kpi" style="--ak-col: var(--col-expense);">
        <div class="dash-ann-kpi-lbl">${targetYear}년 부채 이자비용</div>
        <div class="dash-ann-kpi-val" style="color:${rm.totDebtInterest > 0 ? 'var(--col-expense)' : 'var(--text-muted)'};">${rm.totDebtInterest > 0 ? `-${fmtNum(rm.totDebtInterest)}원` : '0원'}</div>
        <div class="dash-ann-kpi-sub">${rm.avgInterestDebt > 0 ? `유이자 연 ${rm.interestDebtRatePct.toFixed(2)}%` : '유이자 부채 없음'} · 실효 ${rm.effectiveDebtRatePct.toFixed(2)}%</div>
      </div>
      <div class="dash-ann-kpi" style="--ak-col: ${rm.effectiveNetReturn >= 0 ? 'var(--col-income)' : 'var(--col-expense)'};">
        <div class="dash-ann-kpi-lbl">순금융수익 · ROE · 레버리지</div>
        <div class="dash-ann-kpi-val" style="color:${rm.effectiveNetReturn >= 0 ? 'var(--col-income)' : 'var(--col-expense)'};">${rm.roePct !== null ? `ROE ${rm.roePct >= 0 ? '+' : ''}${rm.roePct.toFixed(2)}%` : `${rm.effectiveNetReturn >= 0 ? '+' : '-'}${fmtCompact(Math.abs(rm.effectiveNetReturn))}`}</div>
        <div class="dash-ann-kpi-sub">순수익 ${rm.effectiveNetReturn >= 0 ? '+' : '-'}${fmtCompact(Math.abs(rm.effectiveNetReturn))}${rm.leverageEffectPct !== null && rm.avgDebt > 0 ? ` · 레버리지 ${rm.leverageEffectPct >= 0 ? '+' : ''}${rm.leverageEffectPct.toFixed(2)}%p` : ''}</div>
      </div>
    `;

    chartBodyHtml = `
      <div class="dash-annual-chart-box" style="margin-bottom:10px;">
        <div class="dash-nw-controls-row">
          <div class="dash-nw-legend-dual">
            <span style="color:var(--col-asset);">[좌축 추이]</span>
            <span><span class="dash-nw-line-swatch" style="background:var(--col-teal);"></span>순자산</span>
            <span><span class="dash-nw-line-swatch" style="background:var(--col-asset);"></span>총자산</span>
            <span><span class="dash-nw-line-swatch dashed"></span>총부채</span>
            <span class="dash-nw-legend-sep">|</span>
            <span style="color:#7c3aed;">[우축 막대]</span>
            <span><span class="dash-legend-dot" style="background:#7c3aed;"></span>배당</span>
            <span><span class="dash-legend-dot" style="background:#0ea5e9;"></span>이자</span>
            <span><span class="dash-legend-dot" style="background:#10b981;"></span>매매·환차익</span>
            <span><span class="dash-legend-dot" style="background:#14b8a6;"></span>임대월세</span>
            <span><span class="dash-legend-dot" style="background:#f43f5e;"></span>부채이자</span>
          </div>
          <div class="dash-nw-toggle-group">
            <label class="filter-matured-toggle" title="시세·평가변동까지 합산한 총수익 기준 ROA·ROE·레버리지 계산"><input type="checkbox" id="dashAnnNwValChk" ${rm.includeValuation ? 'checked' : ''} /><span>시세변동 포함 ROI</span></label>
            <button type="button" class="btn-mini exp-rec-ai-trigger-btn ${nwAiOpen ? 'is-open' : ''}" id="dashAnnAssetAiBtn" title="ROA·ROE·레버리지·부채금리·자산군별 수익률을 Gemini AI로 심층 진단">✦ AI 연간 자산·부채 진단</button>
          </div>
        </div>
        ${buildAnnualNetWorthComboSvg(monthsData, rm, selMo)}
        <div id="dashAnnAssetAiSlot"></div>
      </div>

      ${buildAnnualRoiLeveragePanelsHtml(rm)}
    `;
  } else if (dashAnnualMode === 'breakdown') {
    kpisHtml = `
      <div class="dash-ann-kpi" style="--ak-col: var(--col-expense);">
        <div class="dash-ann-kpi-lbl">${targetYear}년 연간 총지출</div>
        <div class="dash-ann-kpi-val" style="color:var(--col-expense);">${fmtNum(totExp)}원</div>
        <div class="dash-ann-kpi-sub">월평균 ${fmtNum(Math.round(totExp / 12))}원</div>
      </div>
      <div class="dash-ann-kpi" style="--ak-col: var(--col-debt);">
        <div class="dash-ann-kpi-lbl">최다 지출 카테고리</div>
        <div class="dash-ann-kpi-val">${expCats[0] ? expCats[0].name : '-'}</div>
        <div class="dash-ann-kpi-sub">${expCats[0] ? `${fmtNum(expCats[0].total)}원 (${totExp > 0 ? ((expCats[0].total / totExp) * 100).toFixed(1) : '0.0'}%)` : '내역 없음'}</div>
      </div>
      <div class="dash-ann-kpi" style="--ak-col: var(--col-income);">
        <div class="dash-ann-kpi-lbl">${targetYear}년 연간 총수입</div>
        <div class="dash-ann-kpi-val" style="color:var(--col-income);">${fmtNum(totCashInc)}원</div>
        <div class="dash-ann-kpi-sub">월평균 ${fmtNum(Math.round(totCashInc / 12))}원${hasVirtual ? ` · 가상 ${fmtCompact(totVirt)} 제외` : ''}</div>
      </div>
      <div class="dash-ann-kpi" style="--ak-col: ${totActualSave >= 0 ? 'var(--col-purple)' : 'var(--col-expense)'};">
        <div class="dash-ann-kpi-lbl">연간 실제 저축 (예적금+개인연금)</div>
        <div class="dash-ann-kpi-val" style="color:${totActualSave >= 0 ? 'var(--col-purple)' : 'var(--col-expense)'};">${totActualSave >= 0 ? '+' : '-'}${fmtNum(Math.abs(totActualSave))}원</div>
        <div class="dash-ann-kpi-sub">실저축률 ${actualSaveRate.toFixed(1)}% · 수지차액 ${totNetSave >= 0 ? '+' : '-'}${fmtCompact(Math.abs(totNetSave))}</div>
      </div>
    `;
    chartBodyHtml = buildAnnualBreakdownHtml(expCats, quarters, totExp, hasVirtual, {
      barStyle: dashAnnualBarStyle,
      incLegend,
      expLegend,
      expGroupLegend,
      highlightCat: dashAnnualHighlightCat
    });
  } else {
    kpisHtml = `
      <div class="dash-ann-kpi" style="--ak-col: var(--col-income);">
        <div class="dash-ann-kpi-lbl">${targetYear}년 연간 총수입</div>
        <div class="dash-ann-kpi-val" style="color:var(--col-income);">${fmtNum(totCashInc)}원</div>
        <div class="dash-ann-kpi-sub">월평균 ${fmtNum(Math.round(totCashInc / 12))}원${hasVirtual ? ` · 가상 ${fmtCompact(totVirt)} 제외` : ''}</div>
      </div>
      <div class="dash-ann-kpi" style="--ak-col: var(--col-expense);">
        <div class="dash-ann-kpi-lbl">${targetYear}년 연간 총지출</div>
        <div class="dash-ann-kpi-val" style="color:var(--col-expense);">${fmtNum(totExp)}원</div>
        <div class="dash-ann-kpi-sub">월평균 ${fmtNum(Math.round(totExp / 12))}원</div>
      </div>
      <div class="dash-ann-kpi" style="--ak-col: ${totActualSave >= 0 ? 'var(--col-purple)' : 'var(--col-expense)'};">
        <div class="dash-ann-kpi-lbl">연간 실제 저축 (예적금+개인연금)</div>
        <div class="dash-ann-kpi-val" style="color:${totActualSave >= 0 ? 'var(--col-purple)' : 'var(--col-expense)'};">${totActualSave >= 0 ? '+' : '-'}${fmtNum(Math.abs(totActualSave))}원</div>
        <div class="dash-ann-kpi-sub">예적금 ${fmtCompact(totDepSave)} · 개인연금 ${fmtCompact(totPenSave)} · 수지차액 ${totNetSave >= 0 ? '+' : '-'}${fmtCompact(Math.abs(totNetSave))}</div>
      </div>
      <div class="dash-ann-kpi" style="--ak-col: ${actualSaveRate >= 0 ? 'var(--col-asset)' : 'var(--col-expense)'};">
        <div class="dash-ann-kpi-lbl">연간 실제 저축률</div>
        <div class="dash-ann-kpi-val" style="color:${actualSaveRate >= 0 ? 'var(--col-asset)' : 'var(--col-expense)'};">${actualSaveRate.toFixed(1)}%</div>
        <div class="dash-ann-kpi-sub">총수입 대비 · 수지차액 ${netSaveRate.toFixed(1)}%</div>
      </div>
    `;
    const isMultiSegBar = dashAnnualBarStyle === 'grouped' || dashAnnualBarStyle === 'stacked';
    const hlCat = isMultiSegBar ? dashAnnualHighlightCat : null;
    let stackedLegendHtml = '';
    if (isMultiSegBar) {
      const isExpGroupDrill = !!(dashAnnualBarStyle === 'grouped' && hlCat && hlCat.sec === 'expense' && DASH_ANNUAL_EXP_GROUP_META[hlCat.name]);

      const renderChips = (secKey, list, showDesc = false) => list.map(item => {
        const isAct = hlCat && hlCat.sec === secKey && hlCat.name === item.name;
        const isDim = hlCat && !isAct;
        const subDesc = (showDesc && item.desc) ? ` <span style="font-size:9.5px; color:var(--text-muted); font-weight:600;">(${_escDash(item.desc)})</span>` : '';
        const drillArrow = (showDesc && secKey === 'expense' && DASH_ANNUAL_EXP_GROUP_META[item.name])
          ? ` <span style="font-size:9.5px; color:${isAct ? 'var(--text)' : 'var(--text-muted)'};">${isAct ? '▴' : '▾'}</span>`
          : '';
        const chipTip = (showDesc && secKey === 'expense' && DASH_ANNUAL_EXP_GROUP_META[item.name])
          ? `${item.name} (${item.desc}) · 연간 ${fmtNum(item.total)}원 · 클릭하면 세부 항목별 그래프를 나눠서 표시합니다`
          : `${item.name}${item.desc ? ` (${item.desc})` : ''} · 연간 ${fmtNum(item.total)}원 · 클릭하여 강조`;
        return `<button type="button" class="dash-ann-leg-chip ${isAct ? 'is-active' : (isDim ? 'is-dim' : '')}" data-ann-hl-sec="${secKey}" data-ann-hl-name="${_escDash(item.name)}" style="--chip-col:${item.color};" title="${_escDash(chipTip)}"><span class="dash-ann-leg-dot" style="background:${item.color};"></span><span>${_escDash(item.name)}${subDesc}${drillArrow}</span></button>`;
      }).join('');

      let hlBannerHtml = '';
      if (hlCat && !isExpGroupDrill) {
        const legArr = hlCat.sec === 'income' ? incLegend : activeExpLegend;
        const matchedItem = legArr.find(x => x.name === hlCat.name);
        const hlCol = matchedItem ? matchedItem.color : getAnnualCatColor(hlCat.sec, hlCat.name);
        const hlYrSum = matchedItem ? matchedItem.total : 0;
        const hlMoAvg = Math.round(hlYrSum / 12);
        const baseTot = hlCat.sec === 'income' ? (totCashInc + totVirt) : totExp;
        const hlShare = baseTot > 0 ? ((hlYrSum / baseTot) * 100).toFixed(1) : '0.0';
        const hlDesc = (matchedItem && matchedItem.desc) ? ` <span style="font-size:10px; color:var(--text-muted); font-weight:600;">(${_escDash(matchedItem.desc)})</span>` : '';
        hlBannerHtml = `
          <div class="dash-ann-hl-banner" style="--hl-col:${hlCol};">
            <span>
              <span class="dash-ann-leg-dot" style="background:${hlCol}; display:inline-block; margin-right:5px; vertical-align:middle;"></span>
              <strong>${hlCat.sec === 'income' ? '수입' : '지출'} › ${_escDash(hlCat.name)}</strong>${hlDesc} 집중 보기 ·
              연간 <strong>${fmtNum(hlYrSum)}원</strong> (비중 ${hlShare}% · 월평균 ${fmtNum(hlMoAvg)}원)
            </span>
            <button type="button" class="btn-mini" id="dashAnnClearHlBtn">강조 해제 ✕</button>
          </div>
        `;
      }

      stackedLegendHtml = `
        <div class="dash-ann-cat-legend-wrap">
          ${incLegend.length ? `<div class="dash-ann-cat-legend-row"><span class="dash-ann-cat-legend-lbl" style="color:var(--col-income);">수입</span>${renderChips('income', incLegend, false)}<span style="margin-left:auto; display:inline-flex; align-items:center; gap:4px; font-size:10.5px; font-weight:700; color:var(--col-purple);"><span class="dash-legend-dot" style="background:var(--col-purple); border-radius:999px;"></span>실제 저축</span></div>` : ''}
          ${activeExpLegend.length ? `<div class="dash-ann-cat-legend-row"><span class="dash-ann-cat-legend-lbl" style="color:var(--col-expense);">지출</span>${renderChips('expense', activeExpLegend, dashAnnualBarStyle === 'grouped')}</div>` : ''}
        </div>
        ${hlBannerHtml}
      `;
    }

    const styleToggleHtml = `
      <div class="dash-ann-style-seg" title="지출 2그룹(필수·변동) / 대분류 전체 / 합계 2색 전환">
        <button type="button" class="dash-ann-style-btn ${dashAnnualBarStyle === 'grouped' ? 'active' : ''}" data-ann-barstyle="grouped">지출 2그룹</button>
        <button type="button" class="dash-ann-style-btn ${dashAnnualBarStyle === 'stacked' ? 'active' : ''}" data-ann-barstyle="stacked">대분류 전체</button>
        <button type="button" class="dash-ann-style-btn ${dashAnnualBarStyle === 'total' ? 'active' : ''}" data-ann-barstyle="total">합계 2색</button>
      </div>
    `;

    chartBodyHtml = `
      <div class="dash-annual-chart-box">
        <div class="dash-annual-legend">
          ${isMultiSegBar
            ? `<span style="font-size:11px; color:var(--text-muted); font-weight:600;">${dashAnnualBarStyle === 'grouped' ? '필수·고정 / 변동·소비 칩 클릭 시 세부 항목별 그래프가 펼쳐집니다' : '수입·지출 대분류 전체 · 칩 클릭 시 강조'}</span>`
            : `<div class="dash-legend-items">
                <span><span class="dash-legend-dot" style="background:var(--col-income);"></span>월 수입</span>
                ${hasVirtual ? `<span><span class="dash-legend-dot" style="background:var(--col-debt); opacity:0.82;"></span>가상수익 (장부)</span>` : ''}
                <span><span class="dash-legend-dot" style="background:var(--col-expense);"></span>월 지출</span>
                <span><span class="dash-legend-dot" style="background:var(--col-purple); border-radius:999px;"></span>실제 저축 (예적금+개인연금)</span>
              </div>`
          }
          ${styleToggleHtml}
        </div>
        ${stackedLegendHtml}
        ${buildAnnualCashflowSvg(monthsData, selMo, { barStyle: dashAnnualBarStyle, incLegend, expLegend, expGroupLegend, highlightCat: hlCat })}
        ${(dashAnnualBarStyle === 'grouped' && hlCat && hlCat.sec === 'expense' && DASH_ANNUAL_EXP_GROUP_META[hlCat.name])
          ? buildAnnualExpGroupDrilldownHtml({
              groupName: hlCat.name,
              monthsData,
              expLegend,
              totExp,
              selectedMo: selMo,
              drillView: dashAnnualDrillView,
              activeSubCat: dashAnnualDrillSubCat
            })
          : ''}
      </div>
    `;
  }

  const inspectorHtml = buildAnnualSelectedMonthDetailHtml(targetYear, selRow, dashAnnualMode);

  host.innerHTML = `
    <div class="dash-annual-head">
      <div class="dash-annual-title-group">
        <span class="dash-annual-title">📊 연간 그래픽 분석${ufTag}</span>
        <div class="dash-annual-year-nav">
          <button type="button" class="dash-year-btn" id="dashAnnPrevYearBtn" title="이전 연도">◀</button>
          <span class="dash-year-label">${targetYear}년</span>
          <button type="button" class="dash-year-btn" id="dashAnnNextYearBtn" title="다음 연도">▶</button>
          ${dashAnnualYearOverride ? `<button type="button" class="dash-year-btn" id="dashAnnResetYearBtn" title="기준 연도로 복귀">기준연도</button>` : ''}
        </div>
      </div>
      <div class="dash-annual-tabs">
        <button type="button" class="dash-annual-tab ${dashAnnualMode === 'cashflow' ? 'active' : ''}" data-ann-mode="cashflow">월별 수지 · 저축</button>
        <button type="button" class="dash-annual-tab ${dashAnnualMode === 'networth' ? 'active' : ''}" data-ann-mode="networth">자산 · 부채 · 순자산</button>
        <button type="button" class="dash-annual-tab ${dashAnnualMode === 'breakdown' ? 'active' : ''}" data-ann-mode="breakdown">소비 TOP 5 · 분기비교</button>
      </div>
    </div>
    <div class="dash-annual-kpis">${kpisHtml}</div>
    ${chartBodyHtml}
    ${inspectorHtml}
  `;

  host.querySelectorAll('[data-ann-mode]').forEach(btn => {
    btn.addEventListener('click', () => {
      dashAnnualMode = btn.dataset.annMode;
      renderDashboardAnnualAnalysis();
    });
  });

  host.querySelectorAll('[data-ann-barstyle]').forEach(btn => {
    btn.addEventListener('click', () => {
      const raw = btn.dataset.annBarstyle;
      const nextStyle = (raw === 'total' || raw === 'stacked' || raw === 'grouped') ? raw : 'grouped';
      if (dashAnnualBarStyle !== nextStyle) {
        dashAnnualBarStyle = nextStyle;
        if (nextStyle === 'total') dashAnnualHighlightCat = null;
        renderDashboardAnnualAnalysis();
      }
    });
  });

  host.querySelectorAll('[data-ann-hl-sec]').forEach(btn => {
    btn.addEventListener('click', () => {
      const sec = btn.dataset.annHlSec;
      const name = btn.dataset.annHlName;
      if (dashAnnualHighlightCat && dashAnnualHighlightCat.sec === sec && dashAnnualHighlightCat.name === name) {
        dashAnnualHighlightCat = null;
        dashAnnualDrillSubCat = null;
      } else {
        dashAnnualHighlightCat = { sec, name };
        dashAnnualDrillSubCat = null;
      }
      renderDashboardAnnualAnalysis();
      if (dashAnnualHighlightCat && dashAnnualBarStyle === 'grouped' && sec === 'expense' && DASH_ANNUAL_EXP_GROUP_META[name]) {
        const drillEl = document.getElementById('dashAnnualDrillPanel');
        if (drillEl && typeof drillEl.scrollIntoView === 'function') {
          drillEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
      }
    });
  });

  const clearHlBtn = document.getElementById('dashAnnClearHlBtn');
  if (clearHlBtn) {
    clearHlBtn.addEventListener('click', () => {
      dashAnnualHighlightCat = null;
      dashAnnualDrillSubCat = null;
      renderDashboardAnnualAnalysis();
    });
  }

  const closeDrillBtn = document.getElementById('dashAnnCloseDrillBtn');
  if (closeDrillBtn) {
    closeDrillBtn.addEventListener('click', () => {
      dashAnnualHighlightCat = null;
      dashAnnualDrillSubCat = null;
      renderDashboardAnnualAnalysis();
    });
  }

  host.querySelectorAll('[data-ann-drill-view]').forEach(btn => {
    btn.addEventListener('click', () => {
      const nextV = btn.dataset.annDrillView === 'stacked' ? 'stacked' : 'split';
      if (dashAnnualDrillView !== nextV) {
        dashAnnualDrillView = nextV;
        if (nextV === 'split') dashAnnualDrillSubCat = null;
        renderDashboardAnnualAnalysis();
      }
    });
  });

  host.querySelectorAll('[data-ann-drill-sub]').forEach(btn => {
    btn.addEventListener('click', () => {
      const nm = btn.dataset.annDrillSub;
      dashAnnualDrillSubCat = (dashAnnualDrillSubCat === nm) ? null : nm;
      renderDashboardAnnualAnalysis();
    });
  });

  const clearDrillSubBtn = document.getElementById('dashAnnClearDrillSubBtn');
  if (clearDrillSubBtn) {
    clearDrillSubBtn.addEventListener('click', () => {
      dashAnnualDrillSubCat = null;
      renderDashboardAnnualAnalysis();
    });
  }

  const prevYBtn = document.getElementById('dashAnnPrevYearBtn');
  if (prevYBtn) prevYBtn.addEventListener('click', () => { dashAnnualYearOverride = targetYear - 1; renderDashboardAnnualAnalysis(); });
  const nextYBtn = document.getElementById('dashAnnNextYearBtn');
  if (nextYBtn) nextYBtn.addEventListener('click', () => { dashAnnualYearOverride = targetYear + 1; renderDashboardAnnualAnalysis(); });
  const resetYBtn = document.getElementById('dashAnnResetYearBtn');
  if (resetYBtn) resetYBtn.addEventListener('click', () => { dashAnnualYearOverride = null; renderDashboardAnnualAnalysis(); });

  host.querySelectorAll('[data-ann-mo]').forEach(g => {
    g.addEventListener('click', () => {
      dashAnnualSelectedMonth = Number(g.dataset.annMo);
      renderDashboardAnnualAnalysis();
      const inspEl = document.getElementById('dashAnnualInspectorBox');
      if (inspEl && typeof inspEl.scrollIntoView === 'function') {
        inspEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    });
  });

  const nwValChk = document.getElementById('dashAnnNwValChk');
  if (nwValChk) {
    nwValChk.addEventListener('change', () => {
      dashAnnualNwIncludeValuation = !!nwValChk.checked;
      renderDashboardAnnualAnalysis();
    });
  }
  const nwAiBtn = document.getElementById('dashAnnAssetAiBtn');
  const nwAiSlot = document.getElementById('dashAnnAssetAiSlot');
  if (nwAiSlot && nwRoiModel && typeof renderAnnualAssetAiPanelInto === 'function') {
    renderAnnualAssetAiPanelInto(nwAiSlot, data, nwRoiModel);
  }
  if (nwAiBtn && nwRoiModel) {
    nwAiBtn.addEventListener('click', () => {
      if (typeof triggerAnnualAssetAiAnalysis === 'function') {
        triggerAnnualAssetAiAnalysis(data, nwRoiModel);
      } else {
        showToast('AI 진단 모듈을 불러오는 중입니다. 새로고침 후 다시 시도하세요.');
      }
    });
  }

  const jumpMoBtn = document.getElementById('dashAnnJumpMonthBtn');
  if (jumpMoBtn && selRow) {
    jumpMoBtn.addEventListener('click', () => {
      state.currentYear = targetYear;
      state.currentMonth = selRow.month;
      const maxD = typeof daysInMonth === 'function' ? daysInMonth(targetYear, selRow.month) : 28;
      state.currentDay = Math.min(Number(state.currentDay) || maxD, maxD);
      dashAnnualYearOverride = null;
      recomputeAllDerivedLedgers();
      saveState();
      renderAll();
      showToast(`${targetYear}.${pad2(selRow.month)} 기준으로 이동했습니다.`);
    });
  }
}

// v37.34: PC/태블릿 가로↔세로 전환 시 연간 그래픽 분석 표시·렌더링 자동 동기화
let _lastAnnVisState = null;
let _annResizeTimer = null;
function bindAnnualAnalysisViewportSync() {
  if (typeof window === 'undefined' || window._dashAnnualResizeBound) return;
  window._dashAnnualResizeBound = true;
  const onVpChange = () => {
    if (_annResizeTimer) clearTimeout(_annResizeTimer);
    _annResizeTimer = setTimeout(() => {
      if (typeof storageRuntime !== 'undefined' && !storageRuntime.ready) return;
      if (typeof syncDeviceViewportClasses === 'function') syncDeviceViewportClasses();
      const host = document.getElementById('dashboardAnnualAnalysis');
      if (!host) return;
      const vis = typeof isAnnualAnalysisViewport === 'function' ? isAnnualAnalysisViewport() : true;
      if (_lastAnnVisState !== vis || (vis && host.dataset.rendered !== '1')) {
        _lastAnnVisState = vis;
        renderDashboardAnnualAnalysis();
      }
    }, 120);
  };
  window.addEventListener('resize', onVpChange);
  window.addEventListener('orientationchange', onVpChange);
}
bindAnnualAnalysisViewportSync();

function createCardEl({ name, amount, delta, pctText, ref, isTotal, secKey, idx, totalCount, onClick }) {
  const card = document.createElement('div');
  card.className = `finance-card${isTotal ? ' is-total' : ''}`;

  const reorderBarHtml = (!isTotal && reorderMode) ? `
    <div class="card-reorder-bar">
      <button type="button" class="ord-btn" data-move="-1" ${idx === 0 ? 'disabled' : ''}>◀</button>
      <button type="button" class="ord-btn" data-move="1" ${idx === totalCount - 1 ? 'disabled' : ''}>▶</button>
    </div>
  ` : '';

  card.innerHTML = `
    ${reorderBarHtml}
    <div class="card-row-1" style="${(!isTotal && reorderMode) ? 'padding-top:14px;' : ''}">
      <div class="card-name" title="${_escDash(name)}">${_escDash(name)}</div>
      <div class="card-delta-group ${delta.cls}">
        <span>${delta.amountText}</span>
        <span>${delta.pctText}</span>
      </div>
    </div>
    <div class="card-row-2">${fmtNum(amount)}<span class="unit">원</span></div>
    <div class="card-row-3">
      <div class="card-pct">${pctText}</div>
      <div class="card-ref">${ref > 0 ? fmtNum(ref) : ''}</div>
    </div>
  `;

  if (!isTotal && reorderMode) {
    card.setAttribute('draggable', 'true');
    card.addEventListener('dragstart', e => { dragCardInfo = { secKey, idx }; card.classList.add('dragging-item'); e.dataTransfer.effectAllowed = 'move'; });
    card.addEventListener('dragend', () => { card.classList.remove('dragging-item'); dragCardInfo = null; });
    card.addEventListener('dragover', e => { if (dragCardInfo && dragCardInfo.secKey === secKey && dragCardInfo.idx !== idx) { e.preventDefault(); card.classList.add('drag-over-target'); } });
    card.addEventListener('dragleave', () => card.classList.remove('drag-over-target'));
    card.addEventListener('drop', e => {
      e.preventDefault();
      card.classList.remove('drag-over-target');
      if (dragCardInfo && dragCardInfo.secKey === secKey && moveArrayItem(state.categories[secKey], dragCardInfo.idx, idx)) { saveState(); renderAll(); }
    });
    card.querySelectorAll('.ord-btn').forEach(btn => {
      btn.addEventListener('click', e => {
        e.stopPropagation();
        if (moveArrayItem(state.categories[secKey], idx, idx + Number(btn.dataset.move))) { saveState(); renderAll(); }
      });
    });
  }

  card.addEventListener('click', onClick);
  return card;
}

/* ================= DASHBOARD DETAIL MODAL ================= */
function openDetailModal(secKey, catId) {
  const meta = SECTION_META[secKey];
  const { currentYear: y, currentMonth: m } = state;
  const months = getLastNMonths(y, m, 6);
  const isTotal = !catId;
  const cat = isTotal ? null : (state.categories[secKey] || []).find(c => c.id === catId);
  const ufTag = isUserFilterActive() ? ` (${getSelectedUsersLabel()})` : '';
  const title = (isTotal ? `${meta.label} 전체 합계` : cat.name) + ufTag;

  const series = months.map(mo => ({
    label: mo.short,
    full: `${mo.y}.${pad2(mo.m)}`,
    value: isTotal ? getFilteredSectionTotal(secKey, mo.y, mo.m) : getFilteredCatValue(secKey, cat, mo.y, mo.m)
  }));

  const curVal = series[5].value;
  const prevVal = series[4].value;
  const totalCur = getFilteredSectionTotal(secKey, y, m);
  const sharePct = isTotal ? (totalCur > 0 ? 100 : 0) : (totalCur > 0 ? (curVal / totalCur) * 100 : 0);
  const delta = formatDelta(curVal, prevVal);

  const modalWin = document.getElementById('detailModalWindow');
  modalWin.style.setProperty('--modal-accent', meta.colorVar);
  document.getElementById('detailSectionTag').textContent = isUserFilterActive() ? `${meta.label} · 필터` : meta.label;
  document.getElementById('detailTitle').textContent = title;
  document.getElementById('detailMonthTitle').textContent = `${(typeof getActiveCutoffDateISO === 'function' ? getActiveCutoffDateISO().replace(/-/g, '.') : `${y}.${pad2(m)}`)} 기준`;
  document.getElementById('detailCurrentVal').textContent = `${fmtNum(curVal)}원`;

  const deltaEl = document.getElementById('detailDeltaVal');
  deltaEl.className = `detail-stat-val ${delta.cls}`;
  deltaEl.textContent = `${delta.amountText}원 ${delta.pctText}`;

  document.getElementById('detailPctVal').textContent = `${sharePct.toFixed(1)}%`;
  document.getElementById('detailChartRange').textContent = `${series[0].full} ~ ${series[5].full}`;
  document.getElementById('detailChartContainer').innerHTML = buildLineChartSVG(series, meta.colorVar);

  const analysis = buildMoMAnalysis(secKey, cat, series, delta);
  document.getElementById('detailAnalysisText').textContent = analysis.summary;
  document.getElementById('detailAnalysisBullets').innerHTML = analysis.bullets.map(b => `<li>${_escDash(b)}</li>`).join('');

  if (secKey === 'asset' && cat && (cat.id === 'ast_etc' || cat.name === '대체/기타자산')) {
    renderEtcAssetDetailSection(cat, catId);
  } else {
    renderCreditLineDetailSection(secKey, cat, catId);
  }

  document.getElementById('detailModal').classList.add('open');
}

function renderCreditLineDetailSection(secKey, cat, catId) {
  const extraEl = document.getElementById('detailExtraSection');
  if (!extraEl) return;
  if (secKey !== 'debt') {
    extraEl.innerHTML = '';
    return;
  }
  const primaryUser = (state.users && state.users[0] && state.users[0].name) || '본인';
  const cutoffIso = typeof getActiveCutoffDateISO === 'function' ? getActiveCutoffDateISO() : getTodayISO();
  const curKey = ymKey(state.currentYear, state.currentMonth);
  const curMoEndIso = `${state.currentYear}-${pad2(state.currentMonth)}-${pad2(daysInMonth(state.currentYear, state.currentMonth))}`;

  const allDebtStarts = (state.debtTransactions || []).filter(tx => {
    if ((tx.action || 'start') !== 'start') return false;
    if (cat && tx.category !== cat.name) return false;
    if (!isUserSelected(tx.debtor || primaryUser)) return false;
    return true;
  });

  const hideMaturedDebts = typeof uiSessionState !== 'undefined' ? !!uiSessionState.hideMaturedDebts : true;
  const allClLoans = allDebtStarts.filter(tx => tx.repayType === 'credit_line');
  const allRegLoans = allDebtStarts.filter(tx => tx.repayType !== 'credit_line' && tx.category !== '카드할부');
  const maturedDashCnt = allClLoans.filter(tx => !!tx._isClosed).length + allRegLoans.filter(tx => !!tx._isFullyRepaid).length;

  const clLoans = hideMaturedDebts ? allClLoans.filter(tx => !tx._isClosed) : allClLoans;
  const regularLoans = hideMaturedDebts ? allRegLoans.filter(tx => !tx._isFullyRepaid) : allRegLoans;

  if (!allClLoans.length && !allRegLoans.length) {
    extraEl.innerHTML = '';
    return;
  }

  const evKindBadge = {
    start: ['시작', 'var(--col-debt)'],
    draw: ['인출', 'var(--col-expense)'],
    repay: ['상환', 'var(--col-income)'],
    snapshot: ['기준점', 'var(--col-teal)'],
    rate_change: ['금리', 'var(--col-purple)'],
    extend: ['연장', 'var(--col-asset)'],
    close: ['해지', 'var(--col-slate)'],
    interest_cap: ['이자', '#d97706']
  };

  const clCardsHtml = clLoans.map(loan => {
    const sim = typeof simulateCreditLine === 'function'
      ? simulateCreditLine(loan, state.debtTransactions || [], cutoffIso)
      : { balance: Number(loan.amount) || 0, rate: Number(loan.rate) || 0, creditLimit: Number(loan.creditLimit) || 0, endDate: loan.endDate || '', isClosed: false, closedDate: '', dailyInterest: 0, interestByYM: {}, cumulativeInterest: 0, interestDay: 25, interestMode: 'capitalize', eventsLog: [] };
    const simMo = typeof simulateCreditLine === 'function'
      ? simulateCreditLine(loan, state.debtTransactions || [], curMoEndIso)
      : sim;
    const lim = sim.creditLimit;
    const used = sim.balance;
    const remLim = lim > 0 ? Math.max(0, lim - used) : 0;
    const pct = lim > 0 ? Math.min(100, (used / lim) * 100) : 0;
    const pctReal = lim > 0 ? (used / lim) * 100 : 0;
    const barCol = pctReal >= 90 ? 'var(--col-expense)' : (pctReal >= 70 ? '#d97706' : 'var(--col-teal)');
    const modeLabel = sim.interestMode === 'separate' ? `별도납부 (${sim.interestDay}일)` : `원금가산 (${sim.interestDay}일)`;
    const curMoInt = simMo.interestByYM[curKey] || 0;
    const isClosed = !!sim.isClosed;
    const isOverdue = !isClosed && !!sim.endDate && cutoffIso > sim.endDate;
    const recentEvs = (sim.eventsLog || []).slice().reverse().slice(0, 12);

    const evsHtml = recentEvs.length
      ? recentEvs.map(ev => {
          const [bTxt, bCol] = evKindBadge[ev.kind] || ['변동', 'var(--col-slate)'];
          const dStr = ev.kind === 'rate_change'
            ? `연 ${Number(ev.rate || 0).toFixed(2)}%`
            : (ev.kind === 'extend'
                ? '만기연장'
                : (ev.kind === 'snapshot'
                    ? `→ ${fmtNum(ev.balanceAfter)}원`
                    : `${ev.delta >= 0 ? '+' : '-'}${fmtNum(Math.abs(ev.delta))}원`));
          const dCol = (ev.kind === 'repay' || ev.kind === 'close') ? 'var(--col-income)' : ((ev.kind === 'rate_change' || ev.kind === 'snapshot' || ev.kind === 'extend') ? 'var(--col-teal)' : 'var(--col-expense)');
          return `
            <div class="cash-flow-row">
              <span><span class="tx-badge" style="background:${bCol}; margin-right:5px; font-size:9.5px; padding:1px 5px;">${bTxt}</span><strong style="color:var(--text-muted); margin-right:5px;">${ev.date}</strong>${ev.label}</span>
              <span style="white-space:nowrap;"><strong style="color:${dCol};">${dStr}</strong> <span style="color:var(--text-muted); font-size:10px;">(잔액 ${fmtCompact(ev.balanceAfter)})</span></span>
            </div>
          `;
        }).join('')
      : `<div style="color:var(--text-muted); text-align:center; padding:6px 0;">변동 내역이 없습니다.</div>`;

    const clCardKey = `dash_debt|cl|${loan.id}`;
    const isClExp = typeof isUiPanelExpanded === 'function' ? isUiPanelExpanded(clCardKey) : false;
    return `
      <div class="cl-card is-collapsible ${isClExp ? '' : 'collapsed'} ${isClosed ? 'closed-cl' : (isOverdue ? 'overdue-loan' : '')}" data-cl-card-id="${loan.id}" data-dash-debt-card-key="${clCardKey}">
        <div class="cl-card-top" title="클릭하여 한도대출 상세 접기/펼치기">
          <div class="cl-card-title">
            <span><span class="inst-collapse-caret">▼</span>💳 ${loan.bank || ''} ${loan.account || '한도대출'}</span>
            <span class="cat-mgr-count" style="color:var(--col-debt); border-color:var(--col-debt);">연 ${sim.rate.toFixed(2)}%</span>
            <span class="cat-mgr-count">${modeLabel}</span>
            ${sim.endDate && !isClosed ? `<span class="cat-mgr-count">만기 ${sim.endDate}</span>` : ''}
            ${isOverdue ? `<span class="overdue-pill">만기경과 · 연장/해지 필요</span>` : ''}
            ${isClosed ? `<span class="disposed-pill matured">약정해지 (${sim.closedDate})</span>` : ''}
          </div>
          <div class="cl-card-bal" style="${isClosed ? 'color:var(--text-muted);' : ''}">${fmtNum(used)}원</div>
        </div>
        <div class="cl-card-body">
        ${!isClosed && lim > 0 ? `
          <div class="cl-gauge-wrap">
            <div class="cl-gauge-top">
              <span>한도 사용률 <strong style="color:${barCol};">${pctReal.toFixed(1)}%</strong> (${fmtNum(used)} / ${fmtNum(lim)}원)</span>
              <span>잔여한도 <strong style="color:var(--col-income);">${fmtNum(remLim)}원</strong></span>
            </div>
            <div class="cl-gauge-track">
              <div class="cl-gauge-fill" style="width:${pct.toFixed(1)}%; background:${barCol};"></div>
            </div>
          </div>
        ` : ''}
        <div class="cl-metrics-row">
          <div class="cl-metric-box">
            <div class="cl-metric-lbl">일 평균 이자 (연 ${sim.rate.toFixed(2)}% 일할)</div>
            <div class="cl-metric-val" style="color:var(--col-debt);">일 약 ${fmtNum(sim.dailyInterest)}원</div>
          </div>
          <div class="cl-metric-box">
            <div class="cl-metric-lbl">${state.currentMonth}월 예상 이자 (일할 적수)</div>
            <div class="cl-metric-val" style="color:var(--col-expense);">${fmtNum(curMoInt)}원</div>
          </div>
          <div class="cl-metric-box">
            <div class="cl-metric-lbl">누적 발생 이자${sim.lastSnapshotDate ? ` · 기준 ${sim.lastSnapshotDate.slice(2).replace(/-/g, '.')}` : ''}</div>
            <div class="cl-metric-val">${fmtNum(sim.cumulativeInterest)}원</div>
          </div>
        </div>
        <div class="cl-actions-row">
          <div class="cl-quick-btns">
            ${!isClosed ? `
              <button type="button" class="btn-mini" style="color:var(--col-expense); border-color:var(--col-expense);" data-cl-quick="draw" data-cl-id="${loan.id}">+ 인출</button>
              <button type="button" class="btn-mini" style="color:var(--col-income); border-color:var(--col-income);" data-cl-quick="repay" data-cl-id="${loan.id}">− 상환</button>
              <button type="button" class="btn-mini accent" data-cl-quick="snapshot" data-cl-id="${loan.id}">잔고 갱신</button>
              <button type="button" class="btn-mini" style="color:var(--col-purple); border-color:var(--col-purple);" data-cl-quick="rate_change" data-cl-id="${loan.id}">금리·한도</button>
              <button type="button" class="btn-mini" style="color:var(--col-asset); border-color:var(--col-asset);" data-cl-quick="extend" data-cl-id="${loan.id}">만기 연장</button>
              <button type="button" class="btn-mini" style="color:var(--col-slate); border-color:var(--col-slate);" data-cl-quick="close" data-cl-id="${loan.id}">약정 해지</button>
            ` : `<span style="font-size:11px; color:var(--text-muted); font-weight:700;">해지 완료된 계좌입니다 (해지 취소는 부채 최근 목록에서 해당 해지 건 삭제)</span>`}
          </div>
          <button type="button" class="btn-mini" data-cl-toggle-evs="${loan.id}">변동내역 ${recentEvs.length}건 ▾</button>
        </div>
        <div class="cl-inline-slot" data-cl-slot="${loan.id}"></div>
        <div class="cl-events-box" data-cl-evs="${loan.id}" style="display:none;">
          <div style="font-weight:800; color:var(--text-sub); margin-bottom:4px;">최근 한도대출 변동·이자 내역 (최대 12건)</div>
          ${evsHtml}
        </div>
        </div>
      </div>
    `;
  }).join('');

  const repayTypeLbl = { bullet: '만기일시', equal: '원리금균등', principal: '원금균등' };
  const regCardsHtml = regularLoans.map(loan => {
    const remBal = loan._remainingBalance !== undefined ? Number(loan._remainingBalance) : (Number(loan.amount) || 0);
    const effRate = loan._effectiveRate !== undefined ? Number(loan._effectiveRate) : (Number(loan.rate) || 0);
    const effEnd = loan._effectiveEndDate || loan.endDate || '';
    const isRepaid = !!loan._isFullyRepaid;
    const isOverdue = !isRepaid && !!loan._isOverdue;
    const isRent = loan.category === '임대보증금';
    const titleStr = loan.propertyName ? `${loan.propertyName} (${loan.category})` : `${loan.bank || ''} ${loan.account || loan.category}`.trim();
    const regCardKey = `dash_debt|reg|${loan.id}`;
    const isRegExp = typeof isUiPanelExpanded === 'function' ? isUiPanelExpanded(regCardKey) : false;
    return `
      <div class="cl-card is-collapsible ${isRegExp ? '' : 'collapsed'} ${isRepaid ? 'closed-cl' : (isOverdue ? 'overdue-loan' : '')}" data-reg-loan-id="${loan.id}" data-dash-debt-card-key="${regCardKey}">
        <div class="cl-card-top" style="margin-bottom:6px;" title="클릭하여 대출 관리 접기/펼치기">
          <div class="cl-card-title">
            <span><span class="inst-collapse-caret">▼</span>📄 ${titleStr}</span>
            <span class="cat-mgr-count">${isRent ? `전환율 연 ${effRate.toFixed(2)}%` : `${repayTypeLbl[loan.repayType] || '만기일시'} · 연 ${effRate.toFixed(2)}%`}</span>
            ${effEnd && !isRepaid ? `<span class="cat-mgr-count">만기 ${effEnd}</span>` : ''}
            ${isOverdue ? `<span class="overdue-pill">만기경과 · 연장/상환 필요</span>` : ''}
            ${isRepaid ? `<span class="disposed-pill matured">${loan._repayModeLabel || '상환완료'}</span>` : ''}
          </div>
          <div class="cl-card-bal" style="${isRepaid ? 'color:var(--text-muted);' : ''}">${fmtNum(remBal)}원</div>
        </div>
        <div class="cl-card-body">
          <div class="cl-actions-row">
            <div class="cl-quick-btns">
              ${!isRepaid ? `
                <button type="button" class="btn-mini" style="color:var(--col-asset); border-color:var(--col-asset);" data-reg-quick="extend" data-reg-id="${loan.id}">만기 연장</button>
                <button type="button" class="btn-mini" style="color:var(--col-income); border-color:var(--col-income);" data-reg-quick="repay" data-reg-id="${loan.id}">− 상환 (통장연동)</button>
              ` : `<span style="font-size:11px; color:var(--text-muted); font-weight:700;">상환 완료된 대출입니다 (원금 ${fmtNum(loan.amount)}원)</span>`}
            </div>
            <span style="font-size:11px; color:var(--text-muted); font-weight:600;">${loan.startDate || ''} ~ ${effEnd || '미지정'}${!isRent && (Number(loan._cumulativeInterest) || 0) > 0 ? ` · 누적이자 ${fmtCompact(loan._cumulativeInterest)}` : ''}</span>
          </div>
          <div class="cl-inline-slot" data-reg-slot="${loan.id}"></div>
        </div>
      </div>
    `;
  }).join('');

  const dashDebtToolbarHtml = maturedDashCnt > 0 ? `
    <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:8px;">
      <label class="filter-matured-toggle" title="상환완료·약정해지된 부채 숨기기">
        <input type="checkbox" id="dashDebtHideMaturedChk" ${hideMaturedDebts ? 'checked' : ''} />
        <span>만기·상환완료 숨기기 (${maturedDashCnt}건)</span>
      </label>
      <div style="display:flex; gap:5px;">
        <button type="button" class="btn-mini" id="dashDebtExpandAllBtn">전체 펼치기</button>
        <button type="button" class="btn-mini" id="dashDebtCollapseAllBtn">전체 접기</button>
      </div>
    </div>
  ` : `
    <div style="display:flex; justify-content:flex-end; gap:5px; margin-bottom:6px;">
      <button type="button" class="btn-mini" id="dashDebtExpandAllBtn">전체 펼치기</button>
      <button type="button" class="btn-mini" id="dashDebtCollapseAllBtn">전체 접기</button>
    </div>
  `;

  extraEl.innerHTML = `
    ${dashDebtToolbarHtml}
    ${clLoans.length ? `
      <div class="cl-dash-section">
        <div class="cl-dash-head">
          <span>■ 한도대출 (단독 마이너스통장) 실시간 현황 · 일할 이자 관리</span>
          <span style="font-size:11px; color:var(--text-muted); font-weight:600;">기준일 ${cutoffIso}</span>
        </div>
        ${clCardsHtml}
      </div>
    ` : ''}
    ${regularLoans.length ? `
      <div class="cl-dash-section">
        <div class="cl-dash-head">
          <span>■ 보유 대출 · 보증금 만기 관리 (연장 · 통장 연동 상환)</span>
          <span style="font-size:11px; color:var(--text-muted); font-weight:600;">${regularLoans.length}건 표시</span>
        </div>
        ${regCardsHtml}
      </div>
    ` : ''}
    ${(!clLoans.length && !regularLoans.length && hideMaturedDebts && maturedDashCnt > 0) ? `<div style="font-size:12px; color:var(--text-muted); text-align:center; padding:10px 0;">활성 부채가 없습니다. (만기·상환완료 ${maturedDashCnt}건 숨김 중)</div>` : ''}
  `;

  extraEl.querySelectorAll('.cl-card.is-collapsible > .cl-card-top').forEach(hdr => {
    hdr.addEventListener('click', e => {
      if (e.target && e.target.closest('button, a, input, label')) return;
      const card = hdr.parentElement;
      if (!card) return;
      const nowCollapsed = card.classList.toggle('collapsed');
      const k = card.dataset.dashDebtCardKey;
      if (k && typeof setUiPanelExpanded === 'function') setUiPanelExpanded(k, !nowCollapsed);
    });
  });
  const ddHideChk = extraEl.querySelector('#dashDebtHideMaturedChk');
  if (ddHideChk) {
    ddHideChk.addEventListener('change', () => {
      if (typeof uiSessionState !== 'undefined') uiSessionState.hideMaturedDebts = !!ddHideChk.checked;
      renderCreditLineDetailSection(secKey, cat, catId);
    });
  }
  const ddExpAll = extraEl.querySelector('#dashDebtExpandAllBtn');
  if (ddExpAll) {
    ddExpAll.addEventListener('click', () => {
      extraEl.querySelectorAll('.cl-card.is-collapsible').forEach(c => {
        c.classList.remove('collapsed');
        if (c.dataset.dashDebtCardKey && typeof setUiPanelExpanded === 'function') setUiPanelExpanded(c.dataset.dashDebtCardKey, true);
      });
    });
  }
  const ddColAll = extraEl.querySelector('#dashDebtCollapseAllBtn');
  if (ddColAll) {
    ddColAll.addEventListener('click', () => {
      extraEl.querySelectorAll('.cl-card.is-collapsible').forEach(c => {
        c.classList.add('collapsed');
        if (c.dataset.dashDebtCardKey && typeof setUiPanelExpanded === 'function') setUiPanelExpanded(c.dataset.dashDebtCardKey, false);
      });
    });
  }

  extraEl.querySelectorAll('[data-cl-toggle-evs]').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.clToggleEvs;
      const box = extraEl.querySelector(`[data-cl-evs="${id}"]`);
      if (box) box.style.display = box.style.display === 'none' ? '' : 'none';
    });
  });

  const buildCashAcctOptionsHtml = () => {
    const accts = typeof getRegisteredLiquidAccounts === 'function' ? getRegisteredLiquidAccounts(true) : [];
    return `<option value="">선택 안함 (잔고 미연동)</option>` + accts.map(a => {
      const val = `${a.bank}|${a.account}`;
      const live = typeof getLiveCashBalanceForAccount === 'function' ? getLiveCashBalanceForAccount(a.bank, a.account) : null;
      const balHint = live ? ` (잔고 ${fmtNum(live.balance)}원)` : '';
      return `<option value="${val.replace(/"/g, '&quot;')}">${a.bank} · ${a.account}${a.isSecurities ? ' [CMA]' : ''}${balHint}</option>`;
    }).join('');
  };

  // Credit-line quick drawers
  extraEl.querySelectorAll('[data-cl-quick]').forEach(btn => {
    btn.addEventListener('click', () => {
      const mode = btn.dataset.clQuick;
      const id = btn.dataset.clId;
      const loan = clLoans.find(l => l.id === id);
      const slot = extraEl.querySelector(`[data-cl-slot="${id}"]`);
      if (!loan || !slot) return;

      const sim = typeof simulateCreditLine === 'function'
        ? simulateCreditLine(loan, state.debtTransactions || [], cutoffIso)
        : { balance: Number(loan.amount) || 0, rate: Number(loan.rate) || 0, creditLimit: Number(loan.creditLimit) || 0, endDate: loan.endDate || '' };

      const modeTitleMap = {
        draw: '+ 한도대출 추가인출',
        repay: '− 한도대출 수시상환',
        snapshot: '🏦 잔고 기준점 갱신 (현재 실제 마이너스 잔액)',
        rate_change: '📈 금리 · 약정한도 변경',
        extend: '📅 한도대출 만기 연장',
        close: '🔒 한도대출 약정 해지 (종료)'
      };
      const next1Y = typeof getOneYearLaterISO === 'function' ? getOneYearLaterISO(sim.endDate || getTodayISO()) : getTodayISO();

      let fieldsHtml = '';
      if (mode === 'draw' || mode === 'repay' || mode === 'snapshot') {
        const isSnap = mode === 'snapshot';
        fieldsHtml = `
          <div class="tax-extra-editor-grid cols-4">
            <div class="tax-extra-field">
              <label>적용일</label>
              <input type="date" id="clQuickDate" value="${getTodayISO()}" style="text-align:left;" />
            </div>
            <div class="tax-extra-field">
              <label>${isSnap ? '현재 실제 사용잔액 (원)' : (mode === 'draw' ? '인출 금액 (원)' : '상환 금액 (원)')}</label>
              <input type="text" inputmode="numeric" id="clQuickAmt" value="${isSnap ? fmtNum(sim.balance) : ''}" placeholder="0" />
            </div>
            <div class="tax-extra-field" style="grid-column: span 2;">
              <label>메모 (선택)</label>
              <input type="text" id="clQuickMemo" placeholder="${isSnap ? '예: 은행 앱 잔액 기준 보정' : '예: 생활비 인출, 급여 상환'}" style="text-align:left;" />
            </div>
          </div>
        `;
      } else if (mode === 'rate_change') {
        fieldsHtml = `
          <div class="tax-extra-editor-grid cols-4">
            <div class="tax-extra-field">
              <label>적용일</label>
              <input type="date" id="clQuickDate" value="${getTodayISO()}" style="text-align:left;" />
            </div>
            <div class="tax-extra-field">
              <label>변경 연이율 (%)</label>
              <input type="text" inputmode="decimal" id="clQuickRate" value="${sim.rate.toFixed(2)}" placeholder="예: 4.5" />
            </div>
            <div class="tax-extra-field">
              <label>변경 약정한도 (원 · 선택)</label>
              <input type="text" inputmode="numeric" id="clQuickLimit" value="${sim.creditLimit > 0 ? fmtNum(sim.creditLimit) : ''}" placeholder="유지 시 그대로" />
            </div>
            <div class="tax-extra-field">
              <label>메모 (선택)</label>
              <input type="text" id="clQuickMemo" placeholder="예: 변동금리 조정" style="text-align:left;" />
            </div>
          </div>
        `;
      } else if (mode === 'extend') {
        fieldsHtml = `
          <div class="tax-extra-editor-grid cols-4">
            <div class="tax-extra-field">
              <label>연장 적용일</label>
              <input type="date" id="clQuickDate" value="${getTodayISO()}" style="text-align:left;" />
            </div>
            <div class="tax-extra-field">
              <label>새 만기일</label>
              <input type="date" id="clQuickNewEnd" value="${next1Y}" style="text-align:left;" />
            </div>
            <div class="tax-extra-field">
              <label>연장 이율 (% · 선택)</label>
              <input type="text" inputmode="decimal" id="clQuickRate" value="${sim.rate.toFixed(2)}" />
            </div>
            <div class="tax-extra-field">
              <label>변경 한도 (원 · 선택)</label>
              <input type="text" inputmode="numeric" id="clQuickLimit" value="${sim.creditLimit > 0 ? fmtNum(sim.creditLimit) : ''}" />
            </div>
          </div>
        `;
      } else if (mode === 'close') {
        fieldsHtml = `
          <div class="tax-extra-editor-grid">
            <div class="tax-extra-field">
              <label>약정 해지일</label>
              <input type="date" id="clQuickDate" value="${getTodayISO()}" style="text-align:left;" />
            </div>
            <div class="tax-extra-field">
              <label>메모 (선택)</label>
              <input type="text" id="clQuickMemo" placeholder="예: 한도대출 전액상환 및 약정 해지" style="text-align:left;" />
            </div>
          </div>
        `;
      }

      slot.innerHTML = `
        <div class="cl-inline-drawer">
          <div class="card-bill-pay-drawer-head" style="margin-bottom:7px;">
            <span>${modeTitleMap[mode] || mode}</span>
            <button type="button" class="btn-mini" data-cl-close-drawer>닫기 ✕</button>
          </div>
          ${fieldsHtml}
          <div class="tax-extra-actions">
            <span style="font-size:10.5px; color:var(--text-muted); font-weight:600;">${mode === 'close' ? `해지일 기준 잔액(${fmtNum(sim.balance)}원)이 0원으로 정산되고 이자 계산이 종료됩니다.` : '저장 즉시 대시보드 부채 잔액과 일할 금융비용이 재계산됩니다.'}</span>
            <button type="button" class="btn-mini accent" id="clQuickSaveBtn" style="padding:5px 12px;${mode === 'close' ? ' background:var(--col-expense); border-color:var(--col-expense); color:#fff;' : ''}">${mode === 'close' ? '약정 해지 확정' : '저장 반영'}</button>
          </div>
        </div>
      `;

      ['clQuickAmt', 'clQuickLimit'].forEach(fid => {
        const el = slot.querySelector(`#${fid}`);
        if (!el) return;
        el.addEventListener('input', () => {
          const fmt = formatCommaInputStr(el.value, false);
          if (el.value !== fmt) el.value = fmt;
        });
      });

      const closeBtn = slot.querySelector('[data-cl-close-drawer]');
      if (closeBtn) closeBtn.addEventListener('click', () => { slot.innerHTML = ''; });
      const saveBtn = slot.querySelector('#clQuickSaveBtn');
      if (saveBtn) {
        saveBtn.addEventListener('click', () => {
          const dt = (slot.querySelector('#clQuickDate') && slot.querySelector('#clQuickDate').value) || getTodayISO();
          const memo = (slot.querySelector('#clQuickMemo') && slot.querySelector('#clQuickMemo').value.trim()) || '';
          const isAdj = ['snapshot', 'rate_change', 'extend', 'close'].includes(mode);
          const newTx = {
            id: `dtx_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
            action: isAdj ? 'adjust' : mode,
            adjustMode: isAdj ? mode : '',
            startDate: dt,
            endDate: mode === 'extend' ? ((slot.querySelector('#clQuickNewEnd') && slot.querySelector('#clQuickNewEnd').value) || '') : '',
            debtor: loan.debtor || primaryUser,
            creditor: loan.creditor || loan.bank || '',
            category: loan.category,
            propertyName: '',
            bank: loan.bank || '',
            account: loan.account || '',
            amount: 0,
            rate: 0,
            repayType: '',
            creditLimit: 0,
            targetDebtId: loan.id,
            repayMode: mode === 'repay' ? 'early' : '',
            memo,
            createdAt: Date.now()
          };

          if (mode === 'draw' || mode === 'repay') {
            const v = parseNum(slot.querySelector('#clQuickAmt') && slot.querySelector('#clQuickAmt').value);
            if (!(v > 0)) { showToast('금액을 입력하세요.'); return; }
            newTx.amount = v;
          } else if (mode === 'snapshot') {
            const rawStr = String((slot.querySelector('#clQuickAmt') && slot.querySelector('#clQuickAmt').value) || '').trim();
            const v = rawStr === '' ? 0 : parseNum(rawStr);
            if (v < 0 || !Number.isFinite(v)) { showToast('올바른 잔액을 입력하세요.'); return; }
            newTx.amount = v;
          } else if (mode === 'rate_change') {
            const r = parseNum(slot.querySelector('#clQuickRate') && slot.querySelector('#clQuickRate').value);
            const l = parseNum(slot.querySelector('#clQuickLimit') && slot.querySelector('#clQuickLimit').value);
            if (!(r > 0) && !(l > 0)) { showToast('변경할 금리 또는 한도를 입력하세요.'); return; }
            newTx.rate = r;
            newTx.creditLimit = l;
          } else if (mode === 'extend') {
            if (!newTx.endDate) { showToast('새 만기일을 선택하세요.'); return; }
            newTx.rate = parseNum(slot.querySelector('#clQuickRate') && slot.querySelector('#clQuickRate').value) || 0;
            newTx.creditLimit = parseNum(slot.querySelector('#clQuickLimit') && slot.querySelector('#clQuickLimit').value) || 0;
          }

          state.debtTransactions.push(newTx);
          recomputeAllDerivedLedgers();
          saveState();
          renderAll();
          openDetailModal(secKey, catId);
          showToast(mode === 'close' ? '한도대출 약정 해지가 반영되었습니다.' : (mode === 'extend' ? `만기일이 ${newTx.endDate}로 연장되었습니다.` : '한도대출 변동 내역이 반영되었습니다.'));
        });
      }
    });
  });

  // Regular loan (bullet/equal/principal/임대보증금) quick drawers
  extraEl.querySelectorAll('[data-reg-quick]').forEach(btn => {
    btn.addEventListener('click', () => {
      const mode = btn.dataset.regQuick;
      const id = btn.dataset.regId;
      const loan = regularLoans.find(l => l.id === id);
      const slot = extraEl.querySelector(`[data-reg-slot="${id}"]`);
      if (!loan || !slot) return;

      const remBal = loan._remainingBalance !== undefined ? Number(loan._remainingBalance) : (Number(loan.amount) || 0);
      const effRate = loan._effectiveRate !== undefined ? Number(loan._effectiveRate) : (Number(loan.rate) || 0);
      const effEnd = loan._effectiveEndDate || loan.endDate || '';
      const next1Y = typeof getOneYearLaterISO === 'function' ? getOneYearLaterISO(effEnd || getTodayISO()) : getTodayISO();

      if (mode === 'extend') {
        slot.innerHTML = `
          <div class="cl-inline-drawer">
            <div class="card-bill-pay-drawer-head" style="margin-bottom:7px;">
              <span>📅 만기 연장 (${_escDash(loan.propertyName || `${loan.bank || ''} ${loan.account || loan.category}`.trim())})</span>
              <button type="button" class="btn-mini" data-reg-close>닫기 ✕</button>
            </div>
            <div class="tax-extra-editor-grid cols-4">
              <div class="tax-extra-field">
                <label>연장 적용일</label>
                <input type="date" id="regQuickDate" value="${getTodayISO()}" style="text-align:left;" />
              </div>
              <div class="tax-extra-field">
                <label>새 만기일</label>
                <input type="date" id="regQuickNewEnd" value="${next1Y}" style="text-align:left;" />
              </div>
              <div class="tax-extra-field">
                <label>${loan.category === '임대보증금' ? '전환율 (%)' : '연장 이율 (%)'}</label>
                <input type="text" inputmode="decimal" id="regQuickRate" value="${effRate.toFixed(2)}" />
              </div>
              <div class="tax-extra-field">
                <label>메모 (선택)</label>
                <input type="text" id="regQuickMemo" placeholder="예: 1년 만기 연장" style="text-align:left;" />
              </div>
            </div>
            <div class="tax-extra-actions">
              <span style="font-size:10.5px; color:var(--text-muted); font-weight:600;">연장된 만기일과 금리가 이자·무이자 절감효과 계산에 즉시 반영됩니다.</span>
              <button type="button" class="btn-mini accent" id="regQuickSaveBtn" style="padding:5px 12px;">만기 연장 저장</button>
            </div>
          </div>
        `;
      } else {
        slot.innerHTML = `
          <div class="cl-inline-drawer">
            <div class="card-bill-pay-drawer-head" style="margin-bottom:7px;">
              <span>− 상환 (${_escDash(loan.propertyName || `${loan.bank || ''} ${loan.account || loan.category}`.trim())})</span>
              <button type="button" class="btn-mini" data-reg-close>닫기 ✕</button>
            </div>
            <div class="tax-extra-editor-grid cols-4">
              <div class="tax-extra-field">
                <label>상환일</label>
                <input type="date" id="regQuickDate" value="${getTodayISO()}" style="text-align:left;" />
              </div>
              <div class="tax-extra-field">
                <label>상환 금액 (원)</label>
                <input type="text" inputmode="numeric" id="regQuickAmt" value="${fmtNum(remBal)}" />
              </div>
              <div class="tax-extra-field" style="grid-column: span 2;">
                <label>상환 출금통장 (잔고 연동 · 선택)</label>
                <select id="regQuickCashAcct">${buildCashAcctOptionsHtml()}</select>
              </div>
            </div>
            <div class="tax-extra-actions">
              <span style="font-size:10.5px; color:var(--text-muted); font-weight:600;">출금통장 선택 시 해당 통장 잔고(기준일 이후)에서 상환액이 자동 차감됩니다.</span>
              <button type="button" class="btn-mini accent" id="regQuickSaveBtn" style="padding:5px 12px;">상환 반영</button>
            </div>
          </div>
        `;
        const aEl = slot.querySelector('#regQuickAmt');
        if (aEl) {
          aEl.addEventListener('input', () => {
            const fmt = formatCommaInputStr(aEl.value, false);
            if (aEl.value !== fmt) aEl.value = fmt;
          });
        }
      }

      const cBtn = slot.querySelector('[data-reg-close]');
      if (cBtn) cBtn.addEventListener('click', () => { slot.innerHTML = ''; });
      const sBtn = slot.querySelector('#regQuickSaveBtn');
      if (sBtn) {
        sBtn.addEventListener('click', () => {
          const dt = (slot.querySelector('#regQuickDate') && slot.querySelector('#regQuickDate').value) || getTodayISO();
          if (mode === 'extend') {
            const newEnd = (slot.querySelector('#regQuickNewEnd') && slot.querySelector('#regQuickNewEnd').value) || '';
            if (!newEnd) { showToast('새 만기일을 선택하세요.'); return; }
            const newRate = parseNum(slot.querySelector('#regQuickRate') && slot.querySelector('#regQuickRate').value) || 0;
            const memo = (slot.querySelector('#regQuickMemo') && slot.querySelector('#regQuickMemo').value.trim()) || '';
            state.debtTransactions.push({
              id: `dtx_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
              action: 'adjust',
              adjustMode: 'extend',
              startDate: dt,
              endDate: newEnd,
              debtor: loan.debtor || primaryUser,
              creditor: loan.creditor || loan.bank || '',
              category: loan.category,
              propertyName: loan.propertyName || '',
              bank: loan.bank || '',
              account: loan.account || '',
              amount: 0,
              rate: newRate,
              repayType: '',
              creditLimit: 0,
              targetDebtId: loan.id,
              memo,
              createdAt: Date.now()
            });
            recomputeAllDerivedLedgers();
            saveState();
            renderAll();
            openDetailModal(secKey, catId);
            showToast(`만기일이 ${newEnd}로 연장되었습니다.`);
          } else {
            const amt = parseNum(slot.querySelector('#regQuickAmt') && slot.querySelector('#regQuickAmt').value);
            if (!(amt > 0)) { showToast('상환 금액을 입력하세요.'); return; }
            const acctVal = (slot.querySelector('#regQuickCashAcct') && slot.querySelector('#regQuickCashAcct').value) || '';
            const [payBank, payAccount] = acctVal ? acctVal.split('|') : ['', ''];
            state.debtTransactions.push({
              id: `dtx_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
              action: 'repay',
              startDate: dt,
              endDate: '',
              debtor: loan.debtor || primaryUser,
              creditor: loan.creditor || loan.bank || '',
              category: loan.category,
              propertyName: loan.propertyName || '',
              bank: loan.bank || '',
              account: loan.account || '',
              amount: amt,
              rate: 0,
              repayType: '',
              creditLimit: 0,
              targetDebtId: loan.id,
              repayMode: (effEnd && dt < effEnd) ? 'early' : 'maturity',
              payBank: payBank || '',
              payAccount: payAccount || '',
              memo: payBank ? `${payBank} ${payAccount} 출금 상환` : '',
              createdAt: Date.now()
            });
            recomputeAllDerivedLedgers();
            saveState();
            renderAll();
            openDetailModal(secKey, catId);
            showToast(payBank ? `상환 ${fmtNum(amt)}원이 반영되고 ${payBank} ${payAccount} 잔고에서 차감되었습니다.` : `상환 ${fmtNum(amt)}원이 반영되었습니다.`);
          }
        });
      }
    });
  });
}

function buildLineChartSVG(series, colorVar) {
  const W = 420, H = 190, padL = 18, padR = 18, padT = 28, padB = 30;
  const plotW = W - padL - padR, plotH = H - padT - padB;
  const vals = series.map(s => s.value);
  const minV = Math.min(...vals), maxV = Math.max(...vals);
  const span = maxV - minV || Math.max(maxV * 0.2, 1);
  const yMin = Math.max(0, minV - span * 0.22), yMax = maxV + span * 0.18;

  const pts = series.map((s, i) => ({
    x: padL + (plotW / (series.length - 1)) * i,
    y: padT + plotH - ((s.value - yMin) / (yMax - yMin || 1)) * plotH,
    ...s
  }));

  const linePath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
  const areaPath = `${linePath} L ${pts[pts.length - 1].x.toFixed(1)} ${(padT + plotH).toFixed(1)} L ${pts[0].x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`;

  const gridLines = [0, 0.5, 1].map(r => `<line x1="${padL}" y1="${(padT + plotH * r).toFixed(1)}" x2="${W - padR}" y2="${(padT + plotH * r).toFixed(1)}" stroke="var(--border)" stroke-dasharray="3 3" stroke-width="1"/>`).join('');
  const dotsAndLabels = pts.map((p, i) => {
    const isLast = i === pts.length - 1;
    return `
      <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${isLast ? 5 : 3.5}" fill="var(--surface)" stroke="${colorVar}" stroke-width="${isLast ? 3 : 2}"/>
      <text x="${p.x.toFixed(1)}" y="${(p.y - 9).toFixed(1)}" text-anchor="middle" font-size="10.5" font-weight="${isLast ? '800' : '600'}" fill="${isLast ? 'var(--text)' : 'var(--text-muted)'}">${fmtCompact(p.value)}</text>
      <text x="${p.x.toFixed(1)}" y="${H - 8}" text-anchor="middle" font-size="11" font-weight="${isLast ? '800' : '600'}" fill="${isLast ? 'var(--text)' : 'var(--text-muted)'}">${p.label}</text>
    `;
  }).join('');

  return `
    <svg viewBox="0 0 ${W} ${H}" width="100%" height="auto" style="display:block; overflow:visible;">
      <defs><linearGradient id="chartAreaGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${colorVar}" stop-opacity="0.26"/><stop offset="100%" stop-color="${colorVar}" stop-opacity="0.02"/></linearGradient></defs>
      ${gridLines}
      <path d="${areaPath}" fill="url(#chartAreaGrad)"/>
      <path d="${linePath}" fill="none" stroke="${colorVar}" stroke-width="2.5"/>
      ${dotsAndLabels}
    </svg>
  `;
}

function buildMoMAnalysis(secKey, cat, series, delta) {
  const { currentYear: y, currentMonth: m } = state;
  const prev = getPrevYM(y, m, 1);
  const curKey = ymKey(y, m);
  const prevKey = ymKey(prev.y, prev.m);
  const primaryUser = (state.users && state.users[0] && state.users[0].name) || '본인';
  const curVal = series[5].value, prevVal = series[4].value;
  const avg6 = series.reduce((s, p) => s + p.value, 0) / series.length;
  const vsAvg = curVal - avg6;
  const bullets = [];
  let summary = '';

  const pickMainMover = (moversList, totalDiff) => {
    if (!moversList.length) return null;
    if (totalDiff > 0) {
      const sameDir = moversList.find(mv => mv.diff > 0);
      if (sameDir) return sameDir;
    } else if (totalDiff < 0) {
      const sameDir = moversList.find(mv => mv.diff < 0);
      if (sameDir) return sameDir;
    }
    return moversList[0];
  };

  if (!cat) {
    const movers = (state.categories[secKey] || []).map(c => ({
      name: c.name,
      cur: getFilteredCatValue(secKey, c, y, m),
      prev: getFilteredCatValue(secKey, c, prev.y, prev.m),
      diff: getFilteredCatValue(secKey, c, y, m) - getFilteredCatValue(secKey, c, prev.y, prev.m)
    })).sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff));
    const top = pickMainMover(movers, delta.diff);
    summary = delta.diff === 0
      ? `${SECTION_META[secKey].label} 전체 금액이 전월(${fmtNum(prevVal)}원)과 동일하게 유지되었습니다.`
      : `전월 대비 ${fmtNum(Math.abs(delta.diff))}원(${Math.abs(delta.pct).toFixed(1)}%) ${delta.diff > 0 ? '증가' : '감소'}했으며, '${top ? top.name : '-'}' 항목의 변동이 가장 큰 영향을 미쳤습니다.`;
    movers.slice(0, 3).forEach(mv => {
      if (mv.diff !== 0) bullets.push(`주요 변동: ${mv.name} (${mv.diff > 0 ? '+' : '-'}${fmtNum(Math.abs(mv.diff))}원)`);
    });
  } else if (secKey === 'expense') {
    const subCur = new Map();
    const subPrev = new Map();
    const curItems = [];
    const prevItems = [];

    (state.expenseTransactions || []).forEach(tx => {
      if (tx.isVoucherCharge) return;
      if (tx.cat1 !== cat.name) return;
      if (!isUserSelected(tx.user || primaryUser)) return;
      let effCur = 0, effPrev = 0;
      if ((tx.date || '').startsWith(curKey)) effCur += Number(tx.netAmount) || 0;
      if ((tx.date || '').startsWith(prevKey)) effPrev += Number(tx.netAmount) || 0;
      if (tx.isCancelled && typeof getExpenseCancellationInfo === 'function') {
        const cInfo = getExpenseCancellationInfo(tx);
        if (cInfo.isCancelled && cInfo.cancelYM === curKey) effCur -= cInfo.cancelAmount;
        if (cInfo.isCancelled && cInfo.cancelYM === prevKey) effPrev -= cInfo.cancelAmount;
      }
      const subName = [tx.cat2, tx.cat3].filter(Boolean).join(' › ') || cat.name;
      const itemTitle = (tx.memo || '').trim() || tx.cat3 || tx.cat2 || cat.name;
      if (effCur !== 0) {
        subCur.set(subName, (subCur.get(subName) || 0) + effCur);
        curItems.push({ title: effCur < 0 ? `${itemTitle}(취소)` : itemTitle, amount: effCur });
      }
      if (effPrev !== 0) {
        subPrev.set(subName, (subPrev.get(subName) || 0) + effPrev);
        prevItems.push({ title: effPrev < 0 ? `${itemTitle}(취소)` : itemTitle, amount: effPrev });
      }
    });

    const allSubs = new Set([...subCur.keys(), ...subPrev.keys()]);
    const subMovers = [...allSubs].map(name => {
      const cAmt = subCur.get(name) || 0;
      const pAmt = subPrev.get(name) || 0;
      return { name, cur: cAmt, prev: pAmt, diff: cAmt - pAmt };
    }).sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff));

    const topSub = pickMainMover(subMovers, delta.diff);
    if (delta.diff === 0) {
      summary = `${cat.name} 항목은 전월(${fmtNum(prevVal)}원)과 동일한 수준을 유지했습니다.`;
    } else if (topSub && topSub.diff !== 0) {
      summary = `${cat.name} 항목이 전월 대비 ${fmtNum(Math.abs(delta.diff))}원(${Math.abs(delta.pct).toFixed(1)}%) ${delta.diff > 0 ? '증가' : '감소'}했으며, '${topSub.name}'(${topSub.diff > 0 ? '+' : '-'}${fmtNum(Math.abs(topSub.diff))}원)의 변동이 가장 큰 영향을 미쳤습니다.`;
    } else {
      summary = `${cat.name} 항목이 전월 대비 ${fmtNum(Math.abs(delta.diff))}원(${Math.abs(delta.pct).toFixed(1)}%) ${delta.diff > 0 ? '증가' : '감소'}했습니다.`;
    }

    subMovers.filter(mv => mv.diff !== 0).slice(0, 3).forEach(mv => {
      bullets.push(`주요 변동: ${mv.name} (${mv.diff > 0 ? '+' : '-'}${fmtNum(Math.abs(mv.diff))}원 · 당월 ${fmtNum(mv.cur)}원)`);
    });

    if (delta.diff >= 0 && curItems.length) {
      const topTxs = curItems.slice().sort((a, b) => b.amount - a.amount).slice(0, 3);
      bullets.push(`당월 주요 지출: ${topTxs.map(t => `${t.title}(${fmtNum(t.amount)}원)`).join(', ')}`);
    } else if (delta.diff < 0 && prevItems.length) {
      const topPrev = prevItems.slice().sort((a, b) => b.amount - a.amount).slice(0, 3);
      bullets.push(`전월 주요 지출: ${topPrev.map(t => `${t.title}(${fmtNum(t.amount)}원)`).join(', ')}`);
    }
  } else if (secKey === 'income') {
    const subCur = new Map();
    const subPrev = new Map();
    const curItems = [];
    const prevItems = [];

    const pushInc = (dStr, label, title, amt) => {
      if (!dStr || !amt) return;
      if (dStr.startsWith(curKey)) {
        subCur.set(label, (subCur.get(label) || 0) + amt);
        curItems.push({ title, amount: amt });
      } else if (dStr.startsWith(prevKey)) {
        subPrev.set(label, (subPrev.get(label) || 0) + amt);
        prevItems.push({ title, amount: amt });
      }
    };

    (state.incomeTransactions || []).forEach(tx => {
      if (tx.cat1 !== cat.name || !isUserSelected(tx.user || primaryUser)) return;
      const lbl = tx.cat2 || cat.name;
      pushInc(tx.date, lbl, (tx.memo || '').trim() || lbl, Number(tx.amount) || 0);
    });
    (state.virtualIncomeTransactions || []).forEach(tx => {
      if (tx.cat1 !== cat.name || !isUserSelected(tx.user || primaryUser)) return;
      const lbl = tx.cat2 || '전월세전환 가상수익';
      pushInc(tx.date, lbl, tx.propertyName ? `${tx.propertyName} 가상수익` : lbl, Number(tx.amount) || 0);
    });
    if (cat.id === 'inc_2' || cat.name === '금융소득') {
      (state.secTransactions || []).forEach(tx => {
        if (tx.txType !== 'dividend' || !isUserSelected(tx.user || primaryUser)) return;
        const kMeta = typeof getSecIncomeKindMeta === 'function' ? getSecIncomeKindMeta(tx) : { label: '주식배당', badge: '배당', dashCat2: '배당금', isDividend: true };
        const dTitle = kMeta.isDividend
          ? `${tx.itemName || tx.account || '증권'} 배당`
          : (tx.itemName ? `${tx.itemName} ${kMeta.badge}` : ((tx.memo || '').trim() || kMeta.label));
        pushInc(tx.date, kMeta.dashCat2, dTitle, Number(tx.amount) || 0);
      });
      (state.autoDepositInterestTxs || []).forEach(tx => {
        if (!isUserSelected(tx.user || primaryUser)) return;
        pushInc(tx.date, '예적금 이자', (tx.memo || '').trim() || '예적금 이자', Number(tx.amount) || 0);
      });
    }
    if (cat.id === 'inc_4' || cat.name === '양도·기타소득') {
      (state.secTransactions || []).forEach(tx => {
        if (tx.txType !== 'sell' || !isUserSelected(tx.user || primaryUser)) return;
        const accInfo = (state.investAccounts || []).find(a => a.institution === tx.institution && a.account === tx.account);
        if (typeof isTaxExemptInvestAccount === 'function' && isTaxExemptInvestAccount(accInfo, tx)) return;
        const gain = Number(tx._realizedGain) || 0;
        if (gain !== 0) pushInc(tx.date, '증권 매매차익', `${tx.itemName || '증권'} 매도`, gain);
      });
      if (typeof getFxRealizedGainEvents === 'function') {
        getFxRealizedGainEvents(isUserSelected).forEach(ev => {
          pushInc(ev.date, '외화 환차익', `${ev.currency || '외화'} 매도 환차익`, Number(ev.realizedGain) || 0);
        });
      }
    }
    if (cat.id === 'inc_5' || cat.name === '연금소득') {
      (state.secTransactions || []).forEach(tx => {
        if (!(typeof isPensionPayoutTx === 'function' && isPensionPayoutTx(tx))) return;
        if (!isUserSelected(tx.user || primaryUser)) return;
        const pSub = typeof resolvePensionPayoutCat2 === 'function' ? resolvePensionPayoutCat2(tx) : '연금저축';
        const pMeta = typeof getPensionPayoutSourceMeta === 'function' ? getPensionPayoutSourceMeta(tx) : { label: '연금수령' };
        pushInc(tx.date, pSub, `${tx.account || pSub} ${pMeta.label}`, Number(tx.amount) || 0);
      });
    }

    const allSubs = new Set([...subCur.keys(), ...subPrev.keys()]);
    const subMovers = [...allSubs].map(name => {
      const cAmt = subCur.get(name) || 0;
      const pAmt = subPrev.get(name) || 0;
      return { name, cur: cAmt, prev: pAmt, diff: cAmt - pAmt };
    }).sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff));

    const topSub = pickMainMover(subMovers, delta.diff);
    if (delta.diff === 0) {
      summary = `${cat.name} 항목은 전월(${fmtNum(prevVal)}원)과 동일한 수준을 유지했습니다.`;
    } else if (topSub && topSub.diff !== 0) {
      summary = `${cat.name} 항목이 전월 대비 ${fmtNum(Math.abs(delta.diff))}원(${Math.abs(delta.pct).toFixed(1)}%) ${delta.diff > 0 ? '증가' : '감소'}했으며, '${topSub.name}'(${topSub.diff > 0 ? '+' : '-'}${fmtNum(Math.abs(topSub.diff))}원)의 변동이 가장 큰 영향을 미쳤습니다.`;
    } else {
      summary = `${cat.name} 항목이 전월 대비 ${fmtNum(Math.abs(delta.diff))}원(${Math.abs(delta.pct).toFixed(1)}%) ${delta.diff > 0 ? '증가' : '감소'}했습니다.`;
    }

    subMovers.filter(mv => mv.diff !== 0).slice(0, 3).forEach(mv => {
      bullets.push(`주요 변동: ${mv.name} (${mv.diff > 0 ? '+' : '-'}${fmtNum(Math.abs(mv.diff))}원 · 당월 ${fmtNum(mv.cur)}원)`);
    });
    if (delta.diff >= 0 && curItems.length) {
      const topTxs = curItems.slice().sort((a, b) => b.amount - a.amount).slice(0, 3);
      bullets.push(`당월 주요 수입: ${topTxs.map(t => `${t.title}(${fmtNum(t.amount)}원)`).join(', ')}`);
    } else if (delta.diff < 0 && prevItems.length) {
      const topPrev = prevItems.slice().sort((a, b) => b.amount - a.amount).slice(0, 3);
      bullets.push(`전월 주요 수입: ${topPrev.map(t => `${t.title}(${fmtNum(t.amount)}원)`).join(', ')}`);
    }
  } else if (secKey === 'asset') {
    summary = delta.diff === 0
      ? `${cat.name} 잔액이 전월(${fmtNum(prevVal)}원)과 동일하게 유지되었습니다.`
      : `${cat.name} 항목이 전월 대비 ${fmtNum(Math.abs(delta.diff))}원(${Math.abs(delta.pct).toFixed(1)}%) ${delta.diff > 0 ? '증가' : '감소'}했습니다.`;

    if (cat.id === 'ast_sec' || cat.id === 'ast_pen') {
      const secTypeLbl = { buy: '매수', sell: '매도', deposit: '입금', withdraw: '출금', dividend: '배당' };
      const curSecTxs = (state.secTransactions || []).filter(tx => {
        if (!(tx.date || '').startsWith(curKey)) return false;
        const acc = (state.investAccounts || []).find(a => a.institution === tx.institution && a.account === tx.account);
        const gId = acc ? acc.groupCatId : ((tx.account || '').includes('연금') || (tx.account || '').includes('IRP') ? 'ast_pen' : 'ast_sec');
        return gId === cat.id;
      }).sort((a, b) => (Number(b.amount) || 0) - (Number(a.amount) || 0));

      if (curSecTxs.length) {
        bullets.push(`당월 주요 거래: ${curSecTxs.slice(0, 3).map(t => `${t.itemName || t.account} ${secTypeLbl[t.txType] || t.txType}(${fmtNum(t.amount)}원)`).join(', ')}`);
      } else if (delta.diff !== 0) {
        bullets.push('보유 종목 평가금액·시세 변동에 따른 변화입니다.');
      }
    } else {
      const curAstTxs = (state.assetTransactions || []).filter(tx =>
        tx.category === cat.name && (tx.date || '').startsWith(curKey) && isUserSelected(tx.owner || primaryUser)
      ).sort((a, b) => (Number(b.amount) || 0) - (Number(a.amount) || 0));

      if (curAstTxs.length) {
        const fmtAstTag = t => {
          if (t.isPrepaidSnapshot || t.isBalanceSnapshot) return `기준점 ${fmtNum(t.amount)}원`;
          if (t.isCardBillPayment) return `대금출금 -${fmtNum(t.amount)}원`;
          if (t.isVoucherRedeem) return `${(t.isPointCashback || /포인트/.test(t.bank || '')) ? '계좌캐시백' : '환매'} -${fmtNum(t.amount)}원`;
          return `${t.action === 'dispose' ? '처분 -' : '취득 +'}${fmtNum(t.amount)}원`;
        };
        bullets.push(`당월 주요 거래: ${curAstTxs.slice(0, 3).map(t => `${t.itemName || t.account || t.category}(${fmtAstTag(t)})`).join(', ')}`);
      }
      if (cat.id === 'ast_etc' || cat.name === '대체/기타자산') {
        const ufFn = isUserFilterActive() ? isUserSelected : null;
        const curCutoff = (y === state.currentYear && m === state.currentMonth && typeof getActiveCutoffDateISO === 'function')
          ? getActiveCutoffDateISO()
          : `${y}-${pad2(m)}-${pad2(typeof daysInMonth === 'function' ? daysInMonth(y, m) : new Date(y, m, 0).getDate())}`;
        const prevCutoff = `${prev.y}-${pad2(prev.m)}-${pad2(typeof daysInMonth === 'function' ? daysInMonth(prev.y, prev.m) : new Date(prev.y, prev.m, 0).getDate())}`;

        const curPp = typeof computePrepaidAssetAccountsAsOf === 'function' ? Math.round(Number(computePrepaidAssetAccountsAsOf(curCutoff, ufFn).total) || 0) : 0;
        const prevPp = typeof computePrepaidAssetAccountsAsOf === 'function' ? Math.round(Number(computePrepaidAssetAccountsAsOf(prevCutoff, ufFn).total) || 0) : 0;
        const curFx = typeof computeFxWalletsAsOf === 'function' ? Math.round(Number(computeFxWalletsAsOf(curCutoff, ufFn).totalEvalKrw) || 0) : 0;
        const prevFx = typeof computeFxWalletsAsOf === 'function' ? Math.round(Number(computeFxWalletsAsOf(prevCutoff, ufFn).totalEvalKrw) || 0) : 0;
        const curMil = typeof computeMileageWalletsAsOf === 'function' ? Math.round(Number(computeMileageWalletsAsOf(curCutoff, ufFn).includedEvalKrw) || 0) : 0;
        const prevMil = typeof computeMileageWalletsAsOf === 'function' ? Math.round(Number(computeMileageWalletsAsOf(prevCutoff, ufFn).includedEvalKrw) || 0) : 0;
        const curRec = typeof computeLinkedCashAccountsAsOf === 'function' ? Math.round(Number(computeLinkedCashAccountsAsOf(curCutoff, ufFn).receivableTotal) || 0) : 0;
        const prevRec = typeof computeLinkedCashAccountsAsOf === 'function' ? Math.round(Number(computeLinkedCashAccountsAsOf(prevCutoff, ufFn).receivableTotal) || 0) : 0;
        const curOther = Math.max(0, Math.round(curVal - curPp - curFx - curMil - curRec));
        const prevOther = Math.max(0, Math.round(prevVal - prevPp - prevFx - prevMil - prevRec));

        const etcMovers = [
          { name: '상품권·포인트', cur: curPp, diff: curPp - prevPp },
          { name: '미수금', cur: curRec, diff: curRec - prevRec },
          { name: '외화 지갑', cur: curFx, diff: curFx - prevFx },
          { name: '항공사 마일리지', cur: curMil, diff: curMil - prevMil },
          { name: '기타 실물/자산', cur: curOther, diff: curOther - prevOther }
        ].filter(x => x.diff !== 0).sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff));

        const topEtc = pickMainMover(etcMovers, delta.diff);
        if (delta.diff !== 0 && topEtc) {
          summary = `${cat.name} 항목이 전월 대비 ${fmtNum(Math.abs(delta.diff))}원(${Math.abs(delta.pct).toFixed(1)}%) ${delta.diff > 0 ? '증가' : '감소'}했으며, '${topEtc.name}'(${topEtc.diff > 0 ? '+' : '-'}${fmtNum(Math.abs(topEtc.diff))}원)의 변동이 가장 큰 영향을 미쳤습니다.`;
        }
        if (etcMovers.length) {
          bullets.push(`구성별 변동: ${etcMovers.slice(0, 3).map(x => `${x.name} (${x.diff > 0 ? '+' : '-'}${fmtNum(Math.abs(x.diff))}원 · 당월 ${fmtNum(x.cur)}원)`).join(', ')}`);
        }

        // 당월 상품권·포인트 충전 및 사용 내역 집계 (v37.96)
        const chargeByItem = new Map();
        const useByItem = new Map();
        (state.expenseTransactions || []).forEach(tx => {
          if (!tx || !(tx.date || '').startsWith(curKey) || !isUserSelected(tx.user || primaryUser)) return;
          if (tx.isVoucherCharge) {
            const lbl = String(tx.voucherItem || tx.voucherGroup || tx.memo || '상품권').trim();
            const face = Math.round(Number(tx.voucherFaceValue) || Number(tx.netAmount) || 0);
            if (face > 0) chargeByItem.set(lbl, (chargeByItem.get(lbl) || 0) + face);
          } else if (tx.isOnnuriPay || tx.payType === '상품권/선불' || tx.payType === '포인트') {
            const lbl = tx.isOnnuriPay
              ? String(tx.onnuriVoucherItem || tx.onnuriVoucherGroup || '온누리상품권').trim()
              : String(tx.payProd || tx.payInst || tx.payType || '상품권').trim();
            const amt = Math.round(Number(tx.netAmount) || 0);
            if (amt > 0) useByItem.set(lbl, (useByItem.get(lbl) || 0) + amt);
          }
        });
        if (chargeByItem.size) {
          const topChg = [...chargeByItem.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
          bullets.push(`당월 충전: ${topChg.map(([k, v]) => `${k}(+${fmtNum(v)}원)`).join(', ')}`);
        }
        if (useByItem.size) {
          const topUse = [...useByItem.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
          bullets.push(`당월 사용: ${topUse.map(([k, v]) => `${k}(-${fmtNum(v)}원)`).join(', ')}`);
        }

        const curFxTxs = (state.fxTransactions || []).filter(tx =>
          tx && (tx.date || '').startsWith(curKey) && isUserSelected(tx.user || primaryUser)
        ).sort((a, b) => (Number(b.krwAmt) || 0) - (Number(a.krwAmt) || 0));
        if (curFxTxs.length) {
          const fxActLbl = a => a === 'sell' ? '매도' : (a === 'snapshot' ? '기준점' : '매수');
          bullets.push(`당월 외화 환전: ${curFxTxs.slice(0, 3).map(t => `${t.bank} ${t.account} ${fxActLbl(t.action)}(${fmtNum(t.krwAmt || 0)}원)`).join(', ')}`);
        }
      }
    }
  } else {
    summary = delta.diff === 0
      ? `${cat.name} 잔액이 전월(${fmtNum(prevVal)}원)과 동일하게 유지되었습니다.`
      : `${cat.name} 잔액이 전월 대비 ${fmtNum(Math.abs(delta.diff))}원(${Math.abs(delta.pct).toFixed(1)}%) ${delta.diff > 0 ? '증가' : '감소'}했습니다.`;

    if (cat.id === 'dbt_3' || cat.name === '카드할부') {
      const activeInsts = [];
      (state.expenseTransactions || []).forEach(tx => {
        if ((Number(tx.installment) || 1) <= 1 || !tx.date || !isUserSelected(tx.user || primaryUser)) return;
        const rInfo = typeof getCardInstallmentRemainingAsOf === 'function'
          ? getCardInstallmentRemainingAsOf(tx, y, m)
          : { remAmount: 0, remMonths: 0 };
        if (rInfo.remAmount > 0 && rInfo.remMonths > 0) {
          activeInsts.push({
            title: (tx.memo || '').trim() || tx.cat3 || tx.payProd,
            rem: rInfo.remAmount,
            remM: rInfo.remMonths
          });
        }
      });
      if (activeInsts.length) {
        activeInsts.sort((a, b) => b.rem - a.rem);
        bullets.push(`잔여 할부 주요 내역: ${activeInsts.slice(0, 3).map(it => `${it.title}(잔여 ${it.remM}회 · ${fmtNum(it.rem)}원)`).join(', ')}`);
      }
    } else {
      const curDebtTxs = (state.debtTransactions || []).filter(tx =>
        tx.category === cat.name && (tx.startDate || '').startsWith(curKey) && isUserSelected(tx.debtor || primaryUser)
      ).sort((a, b) => (Number(b.amount) || 0) - (Number(a.amount) || 0));

      if (curDebtTxs.length) {
        const fmtDebtAct = t => {
          const nm = t.propertyName || t.creditor || t.bank || t.account;
          if (t.action === 'repay') return `${nm}(상환 -${fmtNum(t.amount)}원)`;
          if (t.action === 'draw') return `${nm}(인출 +${fmtNum(t.amount)}원)`;
          if (t.action === 'adjust') return t.adjustMode === 'rate_change' ? `${nm}(금리 연 ${Number(t.rate || 0).toFixed(2)}%)` : `${nm}(잔고기준 ${fmtNum(t.amount)}원)`;
          return `${nm}(실행 +${fmtNum(t.amount)}원)`;
        };
        bullets.push(`당월 주요 변동: ${curDebtTxs.slice(0, 3).map(fmtDebtAct).join(', ')}`);
      }
    }
  }

  if (cat) {
    const ymLabel = `${y}.${pad2(m)}`;
    (state.logs || []).filter(l => l.date === ymLabel && l.section === secKey && l.category === cat.name).slice(0, 2).forEach(l => bullets.push(`기록 메모: ${l.memo} (${fmtNum(l.amount)}원)`));
  }
  bullets.push(`최근 6개월 평균(${fmtNum(avg6)}원) 대비 ${vsAvg >= 0 ? '+' : '-'}${fmtNum(Math.abs(vsAvg))}원`);
  return { summary, bullets };
}

document.getElementById('closeDetailModal').addEventListener('click', () => document.getElementById('detailModal').classList.remove('open'));
document.getElementById('detailModal').addEventListener('click', e => { if (e.target.id === 'detailModal') e.target.classList.remove('open'); });

/* ================= ONE-UI WHEEL DATE PICKER ================= */
const YEARS = Array.from({ length: 23 }, (_, i) => 2018 + i);
const MONTHS = Array.from({ length: 12 }, (_, i) => i + 1);
const ITEM_H = 52;
let tempYear = state.currentYear, tempMonth = state.currentMonth;
let dialOnConfirm = null;

function shiftYMString(ymStr, deltaMonths) {
  const parts = String(ymStr || '').split('-').map(Number);
  const baseY = parts[0] || Number(state.currentYear) || new Date().getFullYear();
  const baseM = parts[1] || Number(state.currentMonth) || (new Date().getMonth() + 1);
  const total = (baseY * 12 + (baseM - 1)) + (Number(deltaMonths) || 0);
  const ny = Math.floor(total / 12);
  const nm = ((total % 12) + 12) % 12 + 1;
  return `${ny}-${pad2(nm)}`;
}

function formatYMDisplay(ymStr) {
  if (!ymStr || !/^\d{4}-\d{2}$/.test(ymStr)) return '월 선택';
  return ymStr.replace('-', '.');
}

function openYearMonthPicker(currentYM, onConfirm) {
  const fallbackYM = ymKey(state.currentYear, state.currentMonth);
  const [y, m] = String(currentYM || fallbackYM).split('-').map(Number);
  tempYear = YEARS.includes(y) ? y : (y && y < YEARS[0] ? YEARS[0] : YEARS[YEARS.length - 1]);
  tempMonth = (m >= 1 && m <= 12) ? m : state.currentMonth;
  dialOnConfirm = typeof onConfirm === 'function' ? onConfirm : null;
  updatePickerPreview();
  document.getElementById('dialModal').classList.add('open');
  requestAnimationFrame(() => {
    buildWheel(document.getElementById('yearDialList'), YEARS, v => `${v}`, tempYear, v => { tempYear = v; });
    buildWheel(document.getElementById('monthDialList'), MONTHS, v => pad2(v), tempMonth, v => { tempMonth = v; });
  });
}

function updatePickerPreview() { document.getElementById('pickerPreviewPill').textContent = `${tempYear}년 ${pad2(tempMonth)}월`; }

function buildWheel(listEl, values, formatter, selectedVal, onChange) {
  listEl.innerHTML = '';
  values.forEach((val, idx) => {
    const div = document.createElement('div');
    div.className = 'picker-item' + (val === selectedVal ? ' selected' : '');
    div.textContent = formatter(val);
    div.addEventListener('click', () => listEl.scrollTo({ top: idx * ITEM_H, behavior: 'smooth' }));
    listEl.appendChild(div);
  });
  listEl.scrollTop = Math.max(0, values.indexOf(selectedVal)) * ITEM_H;
  let scrollTimer = null;
  listEl.onscroll = () => {
    const idx = Math.max(0, Math.min(values.length - 1, Math.round(listEl.scrollTop / ITEM_H)));
    Array.from(listEl.children).forEach((el, i) => el.classList.toggle('selected', i === idx));
    onChange(values[idx]);
    updatePickerPreview();
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(() => listEl.scrollTo({ top: idx * ITEM_H, behavior: 'smooth' }), 95);
  };
}

document.getElementById('dateTriggerBtn').addEventListener('click', () => {
  openFullDatePicker(getActiveCutoffDateISO(), iso => {
    const [ny, nm, nd] = iso.split('-').map(Number);
    state.currentYear = ny;
    state.currentMonth = nm;
    state.currentDay = nd;
    recomputeAllDerivedLedgers();
    saveState();
    renderAll();
    showToast(`${ny}.${pad2(nm)}.${pad2(nd)} 기준으로 변경되었습니다.`);
  });
});

function closeDial() {
  dialOnConfirm = null;
  document.getElementById('dialModal').classList.remove('open');
}
document.getElementById('cancelDialBtn').addEventListener('click', closeDial);
document.getElementById('dialModal').addEventListener('click', e => { if (e.target.id === 'dialModal') closeDial(); });
document.getElementById('confirmDialBtn').addEventListener('click', () => {
  const cb = dialOnConfirm;
  const pickedYM = ymKey(tempYear, tempMonth);
  closeDial();
  if (typeof cb === 'function') {
    cb(pickedYM);
    return;
  }
  state.currentYear = tempYear; state.currentMonth = tempMonth;
  recomputeAllDerivedLedgers();
  saveState();
  renderAll();
  showToast(`${tempYear}년 ${tempMonth}월 기준으로 변경되었습니다.`);
});

/* ================= ONE-UI 3-WHEEL FULL DATE PICKER (YYYY.MM.DD) ================= */
const KO_DAYS = ['일', '월', '화', '수', '목', '금', '토'];
let fdTempY = 2026, fdTempM = 12, fdTempD = 10;
let fdOnConfirm = null;

function formatFullDateDisplay(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return `${y}. ${pad2(m)}. ${pad2(d)}. (${KO_DAYS[dt.getDay()]})`;
}

function daysInMonth(y, m) {
  return new Date(y, m, 0).getDate();
}

function updateFullDatePreview() {
  const maxD = daysInMonth(fdTempY, fdTempM);
  if (fdTempD > maxD) fdTempD = maxD;
  const iso = `${fdTempY}-${pad2(fdTempM)}-${pad2(fdTempD)}`;
  document.getElementById('fullDatePreviewPill').textContent = formatFullDateDisplay(iso);
}

function rebuildDayWheel() {
  const maxD = daysInMonth(fdTempY, fdTempM);
  if (fdTempD > maxD) fdTempD = maxD;
  const days = Array.from({ length: maxD }, (_, i) => i + 1);
  buildWheel(document.getElementById('fdDayList'), days, v => pad2(v), fdTempD, v => {
    fdTempD = v;
    updateFullDatePreview();
  });
}

function openFullDatePicker(currentIso, onConfirm) {
  const fallback = getTodayISO();
  const [y, m, d] = (currentIso || fallback).split('-').map(Number);
  fdTempY = YEARS.includes(y) ? y : (y && y < YEARS[0] ? YEARS[0] : YEARS[YEARS.length - 1]);
  fdTempM = m || 1;
  fdTempD = d || 1;
  fdOnConfirm = onConfirm;
  updateFullDatePreview();
  document.getElementById('fullDateModal').classList.add('open');

  requestAnimationFrame(() => {
    buildWheel(document.getElementById('fdYearList'), YEARS, v => `${v}`, fdTempY, v => {
      if (fdTempY !== v) { fdTempY = v; rebuildDayWheel(); updateFullDatePreview(); }
    });
    buildWheel(document.getElementById('fdMonthList'), MONTHS, v => pad2(v), fdTempM, v => {
      if (fdTempM !== v) { fdTempM = v; rebuildDayWheel(); updateFullDatePreview(); }
    });
    rebuildDayWheel();
  });
}

function closeFullDatePicker() {
  document.getElementById('fullDateModal').classList.remove('open');
}

document.getElementById('cancelFullDateBtn').addEventListener('click', closeFullDatePicker);
document.getElementById('fullDateModal').addEventListener('click', e => {
  if (e.target.id === 'fullDateModal') closeFullDatePicker();
});
document.getElementById('confirmFullDateBtn').addEventListener('click', () => {
  const iso = `${fdTempY}-${pad2(fdTempM)}-${pad2(fdTempD)}`;
  closeFullDatePicker();
  if (typeof fdOnConfirm === 'function') fdOnConfirm(iso);
});

function setSecDateValue(iso) {
  document.getElementById('secTxDate').value = iso;
  document.getElementById('secDateDisplay').textContent = formatFullDateDisplay(iso);
}

function setSecDivRecordDateValue(iso) {
  const clean = iso || getTodayISO();
  const valEl = document.getElementById('secDivRecordDate');
  const dispEl = document.getElementById('secDivRecordDateDisplay');
  if (valEl) valEl.value = clean;
  if (dispEl) dispEl.textContent = formatFullDateDisplay(clean);
}

function formatCompactDateDisplay(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return `${String(y).slice(2)}.${pad2(m)}.${pad2(d)}(${KO_DAYS[dt.getDay()]})`;
}

function setExpDateValue(iso) {
  document.getElementById('expDateVal').value = iso;
  document.getElementById('expDateDisplay').textContent = formatCompactDateDisplay(iso);
  const payEl = document.getElementById('expPayType');
  if (payEl && payEl.value && typeof updateExpBenefitAndPreview === 'function') {
    updateExpBenefitAndPreview();
  }
}

function setIncDateValue(iso) {
  document.getElementById('incDateVal').value = iso;
  document.getElementById('incDateDisplay').textContent = formatCompactDateDisplay(iso);
}

document.getElementById('secDateBtn').addEventListener('click', () => {
  openFullDatePicker(document.getElementById('secTxDate').value || getTodayISO(), iso => {
    setSecDateValue(iso);
  });
});
document.getElementById('secTodayBtn').addEventListener('click', () => {
  setSecDateValue(getTodayISO());
  showToast('거래날짜를 오늘로 설정했습니다.');
});

const secDivRecordDateBtnEl = document.getElementById('secDivRecordDateBtn');
if (secDivRecordDateBtnEl) {
  secDivRecordDateBtnEl.addEventListener('click', () => {
    const cur = (document.getElementById('secDivRecordDate') && document.getElementById('secDivRecordDate').value)
      || (document.getElementById('secTxDate') && document.getElementById('secTxDate').value)
      || getTodayISO();
    openFullDatePicker(cur, iso => {
      setSecDivRecordDateValue(iso);
      if (typeof syncSecDividendQtyFromRecordDate === 'function') {
        syncSecDividendQtyFromRecordDate(true);
      }
    });
  });
}

document.getElementById('expDateBtn').addEventListener('click', () => {
  openFullDatePicker(document.getElementById('expDateVal').value || getTodayISO(), iso => {
    setExpDateValue(iso);
  });
});
document.getElementById('expTodayBtn').addEventListener('click', () => {
  setExpDateValue(getTodayISO());
  showToast('날짜를 오늘로 설정했습니다.');
});

document.getElementById('incDateBtn').addEventListener('click', () => {
  openFullDatePicker(document.getElementById('incDateVal').value || getTodayISO(), iso => {
    setIncDateValue(iso);
  });
});
document.getElementById('incTodayBtn').addEventListener('click', () => {
  setIncDateValue(getTodayISO());
  showToast('수입 날짜를 오늘로 설정했습니다.');
});

function getOneYearLaterISO(baseIso) {
  const [y, m, d] = (baseIso || getTodayISO()).split('-').map(Number);
  const maxD = daysInMonth(y + 1, m);
  return `${y + 1}-${pad2(m)}-${pad2(Math.min(d, maxD))}`;
}

function setDebtStartDateValue(iso) {
  document.getElementById('debtStartDateVal').value = iso;
  document.getElementById('debtStartDateDisplay').textContent = formatCompactDateDisplay(iso);
  updateDebtPreview();
}

function setDebtEndDateValue(iso) {
  document.getElementById('debtEndDateVal').value = iso;
  document.getElementById('debtEndDateDisplay').textContent = formatCompactDateDisplay(iso);
  updateDebtPreview();
}

document.getElementById('debtStartDateBtn').addEventListener('click', () => {
  openFullDatePicker(document.getElementById('debtStartDateVal').value || getTodayISO(), iso => {
    setDebtStartDateValue(iso);
  });
});
document.getElementById('debtStartTodayBtn').addEventListener('click', () => {
  setDebtStartDateValue(getTodayISO());
  showToast('시작날짜를 오늘로 설정했습니다.');
});
document.getElementById('debtEndDateBtn').addEventListener('click', () => {
  openFullDatePicker(document.getElementById('debtEndDateVal').value || getOneYearLaterISO(getTodayISO()), iso => {
    setDebtEndDateValue(iso);
  });
});

function renderEtcAssetDetailSection(cat, catId) {
  const extraEl = document.getElementById('detailExtraSection');
  if (!extraEl || typeof computePrepaidAssetAccountsAsOf !== 'function') return;
  const cutoffIso = typeof getActiveCutoffDateISO === 'function' ? getActiveCutoffDateISO() : getTodayISO();
  const ufFn = isUserFilterActive() ? isUserSelected : null;
  const pp = computePrepaidAssetAccountsAsOf(cutoffIso, ufFn);
  const ts = pp.totalStats || {};
  const stats = (pp.statsByGroup || []).slice();

  // Foreign currency wallets summary for Dashboard 대체/기타자산 modal (v36.88)
  const fxData = typeof computeFxWalletsAsOf === 'function'
    ? computeFxWalletsAsOf(cutoffIso, ufFn)
    : { rowsMap: new Map(), totalEvalKrw: 0, totalCostKrw: 0, totalUnrealizedGain: 0, totalRealizedGain: 0 };
  const fxWallets = [...(fxData.rowsMap ? fxData.rowsMap.values() : [])];
  const escHtml = s => String(s ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const fxEvalSum = Math.round(Number(fxData.totalEvalKrw) || 0);
  const fxCostSum = Math.round(Number(fxData.totalCostKrw) || 0);
  const fxUnSum = Math.round(Number(fxData.totalUnrealizedGain) || 0);
  const fxRealSum = Math.round(Number(fxData.totalRealizedGain) || 0);
  const fxUnRate = fxCostSum > 0 ? (fxUnSum / fxCostSum) * 100 : 0;

  const fxRowsHtml = fxWallets.map(w => {
    const fDisp = typeof formatFxAmount === 'function' ? formatFxAmount(w.currency, w.foreignQty) : `${fmtNum(w.foreignQty)} ${w.currency}`;
    const avgDisp = typeof formatFxRateDisplay === 'function' ? formatFxRateDisplay(w.currency, w.avgRatePerUnit) : fmtNum(w.avgRatePerUnit);
    const curDisp = typeof formatFxRateDisplay === 'function' ? formatFxRateDisplay(w.currency, w.curRatePerUnit) : fmtNum(w.curRatePerUnit);
    const unCol = w.unrealizedGain > 0 ? 'var(--col-income)' : (w.unrealizedGain < 0 ? 'var(--col-expense)' : 'var(--text-muted)');
    const unSgn = w.unrealizedGain > 0 ? '+' : (w.unrealizedGain < 0 ? '-' : '');
    const rlCol = w.realizedGain > 0 ? 'var(--col-income)' : (w.realizedGain < 0 ? 'var(--col-expense)' : 'var(--text-muted)');
    const rlSgn = w.realizedGain > 0 ? '+' : (w.realizedGain < 0 ? '-' : '');
    return `
      <tr>
        <td class="td-main"><span class="fx-cur-badge" style="margin-right:4px;">${escHtml(w.currency)}</span>${escHtml(w.bank)} · ${escHtml(w.account)}</td>
        <td style="color:#0891b2; font-weight:800;">${escHtml(fDisp)}</td>
        <td style="font-size:11px; color:var(--text-sub);">${escHtml(avgDisp)}<div style="font-size:10px; color:var(--text-muted);">현재 ${escHtml(curDisp)}</div></td>
        <td class="td-main">${fmtNum(w.evalKrw)}원</td>
        <td style="color:${unCol}; font-weight:800;">${unSgn}${fmtNum(Math.abs(w.unrealizedGain))}원${w.costKrw > 0 ? `<div style="font-size:10px;">(${unSgn}${Math.abs(w.unrealizedRate).toFixed(2)}%)</div>` : ''}</td>
        <td style="color:${rlCol}; font-weight:700;">${w.realizedGain !== 0 ? `${rlSgn}${fmtNum(Math.abs(w.realizedGain))}원` : '-'}</td>
      </tr>
    `;
  }).join('');

  const fxSectionHtml = fxWallets.length ? `
    <div class="cl-dash-section" style="margin-bottom:12px;">
      <div class="cl-dash-head">
        <span>■ 보유 외화 지갑 현황 <span style="font-size:11px; color:var(--text-muted); font-weight:600;">(${state.fxRatesSyncedAt ? `환율 ${state.fxRatesSyncedAt}` : '매도 환차익 → 양도·기타소득 반영'})</span></span>
        <button type="button" class="btn-mini accent" id="jumpFxInvestModalBtn">외화 매수·매도 관리 ▸</button>
      </div>
      <div class="detail-table-wrap" style="border:1px solid var(--border); border-radius:10px;">
        <table class="detail-table" style="min-width:520px;">
          <thead>
            <tr>
              <th>외화 계좌</th>
              <th>보유 외화</th>
              <th>평균 / 현재환율</th>
              <th>원화 평가액</th>
              <th>평가손익</th>
              <th>실현 환차손익</th>
            </tr>
          </thead>
          <tbody>
            ${fxRowsHtml}
            <tr style="background:var(--surface-2); font-weight:800;">
              <td class="td-main">외화 합계 (${fxWallets.length}개 계좌)</td>
              <td style="color:var(--text-muted); font-size:11px;">원가 ${fmtNum(fxCostSum)}원</td>
              <td style="color:var(--text-muted);">-</td>
              <td class="td-main" style="color:#0891b2;">${fmtNum(fxEvalSum)}원</td>
              <td style="color:${fxUnSum > 0 ? 'var(--col-income)' : (fxUnSum < 0 ? 'var(--col-expense)' : 'var(--text-muted)')}; font-weight:800;">${fxUnSum >= 0 ? '+' : '-'}${fmtNum(Math.abs(fxUnSum))}원 (${fxUnSum >= 0 ? '+' : '-'}${Math.abs(fxUnRate).toFixed(2)}%)</td>
              <td style="color:${fxRealSum > 0 ? 'var(--col-income)' : (fxRealSum < 0 ? 'var(--col-expense)' : 'var(--text-muted)')}; font-weight:800;">${fxRealSum !== 0 ? `${fxRealSum >= 0 ? '+' : '-'}${fmtNum(Math.abs(fxRealSum))}원` : '-'}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  ` : '';

  // Airline mileage wallets summary for Dashboard 대체/기타자산 modal (v37.95)
  const milData = typeof computeMileageWalletsAsOf === 'function'
    ? computeMileageWalletsAsOf(cutoffIso, ufFn)
    : { rowsMap: new Map(), totalMiles: 0, totalEvalKrw: 0, includedEvalKrw: 0, unitKrw: 15, includeInNetWorth: false };
  const milWallets = [...(milData.rowsMap ? milData.rowsMap.values() : [])].filter(mw => (Number(mw.validMiles) || 0) > 0 || (mw.events && mw.events.length > 0));
  const milRowsHtml = milWallets.map(mw => {
    const expNote = (Number(mw.expiringSoonMiles) || 0) > 0
      ? `<span style="color:var(--col-expense); font-weight:700;">임박 ${fmtNum(mw.expiringSoonMiles)}M</span>`
      : (mw.nearestExpiry ? `<span style="color:var(--text-muted);">${escHtml(mw.nearestExpiry)}</span>` : `<span style="color:var(--text-muted);">-</span>`);
    return `
      <tr>
        <td class="td-main">✈️ ${escHtml(mw.airline)}</td>
        <td style="color:var(--col-purple); font-weight:800;">${fmtNum(mw.validMiles)}M</td>
        <td style="font-size:11px;">${expNote}</td>
        <td class="td-main">${fmtNum(mw.evalKrw)}원</td>
      </tr>
    `;
  }).join('');
  const milSectionHtml = milWallets.length ? `
    <div class="cl-dash-section" style="margin-bottom:12px;">
      <div class="cl-dash-head">
        <span>■ 항공사 마일리지 현황 <span style="font-size:11px; color:${milData.includeInNetWorth ? 'var(--col-income)' : 'var(--text-muted)'}; font-weight:700;">(${milData.unitKrw}원/M · ${milData.includeInNetWorth ? '자산합산 ON' : '참고용 · 자산합산 OFF'})</span></span>
        <button type="button" class="btn-mini accent" id="jumpMilInvestModalBtn">마일리지 관리 ▸</button>
      </div>
      <div class="detail-table-wrap" style="border:1px solid var(--border); border-radius:10px;">
        <table class="detail-table" style="min-width:420px;">
          <thead>
            <tr>
              <th>항공사</th>
              <th>유효 마일리지</th>
              <th>최근 만료 / 임박</th>
              <th>원화 환산가치</th>
            </tr>
          </thead>
          <tbody>
            ${milRowsHtml}
            <tr style="background:var(--surface-2); font-weight:800;">
              <td class="td-main">마일리지 합계 (${milWallets.length}개)</td>
              <td style="color:var(--col-purple);">${fmtNum(milData.totalMiles)}M</td>
              <td style="font-size:11px; color:${milData.includeInNetWorth ? 'var(--col-income)' : 'var(--text-muted)'};">${milData.includeInNetWorth ? '총자산 합산' : '합산 제외'}</td>
              <td class="td-main" style="color:${milData.includeInNetWorth ? 'var(--col-teal)' : 'var(--text-muted)'};">${fmtNum(milData.totalEvalKrw)}원</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  ` : '';

  const cardsHtml = stats.map(gs => {
    if (gs.isPoint) {
      return `
        <div class="etc-discount-card point-card">
          <div class="etc-discount-card-title">
            <span>${gs.group}</span>
            <span class="cat-mgr-count" style="color:var(--col-purple); border-color:var(--col-purple);">포인트</span>
          </div>
          <div class="etc-discount-card-main" style="color:var(--col-purple);">적립 +${fmtNum(gs.earnedPoints)}P</div>
          <div class="etc-discount-card-sub">잔액 ${fmtNum(gs.balance)}P · 사용 ${fmtCompact(gs.usedAmt)}${(gs.cashbackAmt || 0) > 0 ? ` · 캐시백 ${fmtCompact(gs.cashbackAmt)}` : ''}</div>
        </div>
      `;
    }
    const netCol = gs.netGain > 0 ? 'var(--col-income)' : (gs.netGain < 0 ? 'var(--col-expense)' : 'var(--text-muted)');
    const netSign = gs.netGain > 0 ? '+' : (gs.netGain < 0 ? '-' : '');
    return `
      <div class="etc-discount-card">
        <div class="etc-discount-card-title">
          <span>${gs.group}</span>
          <span class="cat-mgr-count">잔액 ${fmtCompact(gs.balance)}</span>
        </div>
        <div class="etc-discount-card-main" style="color:${netCol};">순차익 ${netSign}${fmtNum(Math.abs(gs.netGain))}원</div>
        <div class="etc-discount-card-sub">할인 +${fmtCompact(gs.discountGain)} · 환매 ${gs.redeemGain >= 0 ? '+' : '-'}${fmtCompact(Math.abs(gs.redeemGain))} · 사용 ${fmtCompact(gs.usedAmt)}</div>
      </div>
    `;
  }).join('');

  const rowsHtml = stats.map(gs => {
    if (gs.isPoint) {
      return `
        <tr>
          <td class="td-main">${gs.group} <span class="cat-mgr-count" style="color:var(--col-purple);">적립</span></td>
          <td>${fmtNum(gs.balance)}P</td>
          <td style="color:var(--text-muted);">-</td>
          <td style="color:${(gs.cashbackAmt || 0) > 0 ? 'var(--col-purple)' : 'var(--text-muted)'}; font-weight:${(gs.cashbackAmt || 0) > 0 ? '700' : '400'};">${(gs.cashbackAmt || 0) > 0 ? `캐시백 ${fmtNum(gs.cashbackAmt)}원` : '-'}</td>
          <td class="td-main" style="color:var(--col-purple);">+${fmtNum(gs.earnedPoints)}P</td>
        </tr>
      `;
    }
    const netCol = gs.netGain > 0 ? 'var(--col-income)' : (gs.netGain < 0 ? 'var(--col-expense)' : 'var(--text-muted)');
    const rCol = gs.redeemGain > 0 ? 'var(--col-income)' : (gs.redeemGain < 0 ? 'var(--col-expense)' : 'var(--text-muted)');
    return `
      <tr>
        <td class="td-main">${gs.group}</td>
        <td>${fmtNum(gs.balance)}원</td>
        <td style="color:var(--col-teal); font-weight:700;">+${fmtNum(gs.discountGain)}원</td>
        <td style="color:${rCol}; font-weight:700;">${gs.redeemGain >= 0 ? '+' : '-'}${fmtNum(Math.abs(gs.redeemGain))}원</td>
        <td class="td-main" style="color:${netCol};">${gs.netGain >= 0 ? '+' : '-'}${fmtNum(Math.abs(gs.netGain))}원</td>
      </tr>
    `;
  }).join('');

  // Receivable accounts summary for Dashboard 대체/기타자산 modal (v38.20.3)
  const recCashData = typeof computeLinkedCashAccountsAsOf === 'function'
    ? computeLinkedCashAccountsAsOf(cutoffIso, ufFn)
    : { receivableRowsMap: new Map(), receivableTotal: 0 };
  const recRowsList = [...(recCashData.receivableRowsMap ? recCashData.receivableRowsMap.values() : [])]
    .filter(r => (Number(r.balance) || 0) > 0 || (r.recentFlows && r.recentFlows.length > 0));
  const recTotalAmt = Math.round(Number(recCashData.receivableTotal) || 0);
  const recSectionHtml = recRowsList.length ? `
    <div class="cl-dash-section" style="margin-bottom:12px;">
      <div class="cl-dash-head">
        <span>■ 미수금 현황 <span style="font-size:11px; color:#d97706; font-weight:700;">(유동성 제외 · 대체/기타자산 합산)</span></span>
        <button type="button" class="btn-mini accent" id="jumpRecInvestModalBtn">미수금 관리 ▸</button>
      </div>
      <div class="detail-table-wrap" style="border:1px solid var(--border); border-radius:10px;">
        <table class="detail-table" style="min-width:400px;">
          <thead>
            <tr>
              <th>금융사 · 계좌</th>
              <th>상태 / 기준</th>
              <th>미수금 잔액</th>
            </tr>
          </thead>
          <tbody>
            ${recRowsList.map(r => `
              <tr>
                <td class="td-main">${escHtml(r.bank)} · ${escHtml(r.account)}</td>
                <td style="font-size:11px; color:var(--text-muted);">${escHtml(r.period || '미수금')}</td>
                <td class="td-main" style="color:${r.balance > 0 ? '#d97706' : 'var(--text-muted)'};">${fmtNum(r.balance)}원</td>
              </tr>
            `).join('')}
            <tr style="background:var(--surface-2); font-weight:800;">
              <td class="td-main" colspan="2">미수금 합계 (${recRowsList.length}개 계좌)</td>
              <td class="td-main" style="color:#d97706;">${fmtNum(recTotalAmt)}원</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  ` : '';

  extraEl.innerHTML = `
    ${recSectionHtml}
    ${fxSectionHtml}
    ${milSectionHtml}
    <div class="cl-dash-section">
      <div class="cl-dash-head">
        <span>■ 상품권 · 선불 · 포인트 누적 할인/차익 현황 <span style="font-size:11px; color:var(--text-muted); font-weight:600;">(소득 미포함 · 별도 누적)</span></span>
        <button type="button" class="btn-mini accent" id="jumpEtcInvestModalBtn">잔고·환매 관리 열기 ▸</button>
      </div>
      <div class="etc-discount-grid">${cardsHtml || '<div style="font-size:12px; color:var(--text-muted);">등록된 상품권·포인트 항목이 없습니다.</div>'}</div>
      ${stats.length ? `
        <div class="detail-table-wrap" style="border:1px solid var(--border); border-radius:10px;">
          <table class="detail-table" style="min-width:440px;">
            <thead>
              <tr>
                <th>중분류</th>
                <th>현재 잔액</th>
                <th>구매 할인차익</th>
                <th>환매 차액 / 캐시백</th>
                <th>누적 순차익 / 적립</th>
              </tr>
            </thead>
            <tbody>
              ${rowsHtml}
              <tr style="background:var(--surface-2); font-weight:800;">
                <td class="td-main">합계 (상품권 순차익 · 포인트)</td>
                <td class="td-main">${fmtNum(ts.balance || 0)}원</td>
                <td style="color:var(--col-teal); font-weight:800;">+${fmtNum(ts.discountGain || 0)}원</td>
                <td style="color:${(ts.redeemGain || 0) >= 0 ? 'var(--col-income)' : 'var(--col-expense)'}; font-weight:800;">${(ts.redeemGain || 0) >= 0 ? '+' : '-'}${fmtNum(Math.abs(ts.redeemGain || 0))}원</td>
                <td class="td-main" style="color:${(ts.netVoucherGain || 0) >= 0 ? 'var(--col-income)' : 'var(--col-expense)'};">${(ts.netVoucherGain || 0) >= 0 ? '+' : '-'}${fmtNum(Math.abs(ts.netVoucherGain || 0))}원${(ts.earnedPoints || 0) > 0 ? ` / +${fmtCompact(ts.earnedPoints)}P` : ''}</td>
              </tr>
            </tbody>
          </table>
        </div>
      ` : ''}
    </div>
  `;

  ['jumpRecInvestModalBtn', 'jumpFxInvestModalBtn', 'jumpMilInvestModalBtn', 'jumpEtcInvestModalBtn'].forEach(btnId => {
    const jBtn = document.getElementById(btnId);
    if (jBtn) {
      jBtn.addEventListener('click', () => {
        document.getElementById('detailModal').classList.remove('open');
        if (typeof openAssetDetailModal === 'function') openAssetDetailModal(catId || 'ast_etc');
      });
    }
  });
}
