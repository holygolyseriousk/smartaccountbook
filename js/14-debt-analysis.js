/* js/14-debt-analysis.js — 투자분석 [부채 분석 · DSR] 서브탭 (v37.28 · 대출 실계좌 연동 & 당월 납입확인) */

let activeInvestSubTab = 'asset'; // 'asset' | 'debt'

function getDsrAnnualIncomeEstimate() {
  if (Number(state.dsrSalaryOverride) > 0) {
    return { amount: Math.round(Number(state.dsrSalaryOverride)), source: '직접입력' };
  }
  if (Number(state.annualSalaryOverride) > 0) {
    return { amount: Math.round(Number(state.annualSalaryOverride)), source: '연말정산 기준연봉' };
  }
  const y = Number(state.currentYear) || new Date().getFullYear();
  const yearPrefix = `${y}-`;
  const curYearPay = (state.payrollRecords || []).filter(p => p && String(p.payYM || '').startsWith(yearPrefix));
  const usePay = curYearPay.length ? curYearPay : (state.payrollRecords || []).slice(-12);
  if (usePay.length > 0) {
    const months = new Set(usePay.map(p => p.payYM || (p.payDate || '').slice(0, 7)).filter(Boolean));
    const grossSum = usePay.reduce((s, p) => s + (Number(p.grossPay) || 0), 0);
    const cnt = Math.max(1, months.size);
    if (grossSum > 0) {
      return { amount: Math.round((grossSum / cnt) * 12), source: `급여명세서 ${cnt}개월 연환산` };
    }
  }
  const wageCat = (state.categories && state.categories.income || []).find(c => c.name === '근로소득');
  if (wageCat && typeof getCatValue === 'function') {
    const curW = getCatValue(wageCat, state.currentYear, state.currentMonth);
    if (curW > 0) return { amount: Math.round(curW * 12 * 1.15), source: '근로소득 추정' };
  }
  return { amount: 60000000, source: '기본값(6,000만)' };
}

function isDefaultDsrIncluded(tx) {
  if (!tx) return false;
  if (tx.dsrInclude === true) return true;
  if (tx.dsrInclude === false) return false;
  if (tx.category === '임대보증금') return false;
  if (tx.loanKind === 'collateral' && tx.collateralType === '예적금') return false;
  return true;
}

function calcAnnuityPrincipalFromAnnualPmt(annualPmt, annualRatePct, years) {
  if (!(annualPmt > 0) || !(years > 0)) return 0;
  const r = (Number(annualRatePct) || 0) / 100 / 12;
  const n = Math.round(years * 12);
  const mPmt = annualPmt / 12;
  if (r <= 0) return Math.round(mPmt * n);
  const pow = Math.pow(1 + r, n);
  return Math.round(mPmt * (pow - 1) / (r * pow));
}

function computeDebtDsrModel() {
  const { currentYear: y, currentMonth: m } = state;
  const cutoffIso = typeof getActiveCutoffDateISO === 'function' ? getActiveCutoffDateISO() : getTodayISO();
  const stressAdd = Number(state.dsrStressAdd) || 0;
  const mortRate = Number(state.dsrMortRate) > 0 ? Number(state.dsrMortRate) : 4.5;
  const credRate = Number(state.dsrCredRate) > 0 ? Number(state.dsrCredRate) : 5.5;
  const incInfo = getDsrAnnualIncomeEstimate();
  const annualIncome = Math.max(1, incInfo.amount);

  const allTxs = state.debtTransactions || [];
  const items = [];
  const maturedItems = [];
  let totalDebtBal = 0;
  let totalMonthlyInt = 0;
  let totalDsrAnnualPmt = 0;

  allTxs.forEach(tx => {
    if (!tx || (tx.action || 'start') !== 'start') return;
    if (tx.startDate && tx.startDate > cutoffIso) return;
    const isCL = tx.repayType === 'credit_line';
    const remBal = tx._remainingBalance !== undefined ? Math.max(0, Number(tx._remainingBalance) || 0) : Math.max(0, Number(tx.amount) || 0);
    const effRate = tx._effectiveRate !== undefined ? Number(tx._effectiveRate) : (Number(tx.rate) || 0);
    const effLim = tx._effectiveCreditLimit !== undefined ? Number(tx._effectiveCreditLimit) : (Number(tx.creditLimit) || 0);
    const effEnd = tx._effectiveEndDate || tx.endDate || '';
    const isDone = !!tx._isFullyRepaid || !!tx._isClosed;

    // Fully repaid non-credit-line loans or closed credit lines -> store separately in maturedItems (excluded from DSR & active total)
    if (isDone || (!isCL && remBal <= 0)) {
      maturedItems.push({
        id: tx.id,
        category: tx.category || '일반대출',
        groupKey: isCL ? '한도대출(마통)' : (tx.category || '일반대출'),
        title: `${tx.bank || ''} ${tx.account || tx.propertyName || tx.category || '대출'}`.trim(),
        balance: 0,
        origAmount: Math.max(0, Number(tx.amount) || 0),
        creditLimit: effLim,
        rate: effRate,
        endDate: effEnd,
        repayType: tx.repayType || 'bullet',
        isCL,
        isMatured: true,
        statusLabel: tx._repayModeLabel || (tx._isClosed ? '약정해지' : '상환완료'),
        monthlyInt: 0,
        dsrOn: false,
        dsrAnnualPmt: 0,
        dsrNote: tx._repayModeLabel || (tx._isClosed ? '약정해지 (종료)' : '상환완료 (종료)')
      });
      return;
    }

    const dsrOn = isDefaultDsrIncluded(tx);
    const applyRate = Math.max(0, effRate + (dsrOn ? stressAdd : 0));

    const curYM = ymKey(y, m);
    const sched = (tx.category !== '임대보증금' && typeof getLoanScheduledPaymentForMonth === 'function')
      ? getLoanScheduledPaymentForMonth(tx, y, m, allTxs)
      : { hasPayment: false };
    let monthlyInt = 0;
    if (sched.hasPayment && sched.interest > 0) {
      monthlyInt = sched.interest;
    } else if (tx.category !== '임대보증금' && remBal > 0 && effRate > 0) {
      monthlyInt = Math.round(remBal * (effRate / 100) / 12);
    }

    // Annual DSR recognized payment (원리금)
    let dsrAnnualPmt = 0;
    let dsrNote = '';
    if (dsrOn) {
      if (isCL) {
        // 마통: 사용잔액과 무관하게 약정한도 전액을 5년 분할상환 + 연 이자로 산정
        const baseLim = effLim > 0 ? effLim : remBal;
        const annualPrin = baseLim / 5;
        const annualInt = baseLim * (applyRate / 100);
        dsrAnnualPmt = Math.round(annualPrin + annualInt);
        dsrNote = `한도 ${fmtCompact(baseLim)} ÷ 5년 + 연 ${applyRate.toFixed(2)}%`;
      } else if (tx.repayType === 'equal' || tx.repayType === 'principal') {
        let totalM = 12;
        if (tx.startDate && effEnd && effEnd > tx.startDate) {
          const [sy, sm] = tx.startDate.split('-').map(Number);
          const [ey, em] = effEnd.split('-').map(Number);
          if (sy && sm && ey && em) totalM = Math.max(1, (ey - sy) * 12 + (em - sm));
        }
        const mRate = (applyRate / 100) / 12;
        const origAmt = Number(tx.amount) || remBal;
        if (tx.repayType === 'equal') {
          const mPmt = mRate > 0
            ? origAmt * (mRate * Math.pow(1 + mRate, totalM)) / (Math.pow(1 + mRate, totalM) - 1)
            : (origAmt / totalM);
          dsrAnnualPmt = Math.round(mPmt * 12);
          dsrNote = `원리금균등 ${totalM}개월 · 연 ${applyRate.toFixed(2)}%`;
        } else {
          const annualPrin = (origAmt / totalM) * 12;
          const annualInt = remBal * (applyRate / 100);
          dsrAnnualPmt = Math.round(annualPrin + annualInt);
          dsrNote = `원금균등 ${totalM}개월 · 연 ${applyRate.toFixed(2)}%`;
        }
      } else {
        // 일반 만기일시 신용/기타대출: 5년 가상분할 + 연 이자
        const annualPrin = remBal / 5;
        const annualInt = remBal * (applyRate / 100);
        dsrAnnualPmt = Math.round(annualPrin + annualInt);
        dsrNote = `5년 분할환산 + 연 ${applyRate.toFixed(2)}%`;
      }
      totalDsrAnnualPmt += dsrAnnualPmt;
    } else {
      dsrNote = tx.category === '임대보증금'
        ? '임대보증금 (DSR 제외)'
        : ((tx.loanKind === 'collateral' && tx.collateralType === '예적금') ? '예적금 담보 (DSR 제외)' : '사용자 제외 설정');
    }

    totalDebtBal += remBal;
    totalMonthlyInt += monthlyInt;

    items.push({
      id: tx.id,
      category: tx.category || '일반대출',
      groupKey: isCL ? '한도대출(마통)' : (tx.category || '일반대출'),
      title: `${tx.bank || ''} ${tx.account || tx.propertyName || tx.category || '대출'}`.trim(),
      balance: remBal,
      creditLimit: effLim,
      rate: effRate,
      endDate: effEnd,
      repayType: tx.repayType || 'bullet',
      isCL,
      monthlyInt,
      payBank: tx.payBank || '',
      payAccount: tx.payAccount || '',
      payDay: Number(tx.repayType === 'credit_line' ? tx.interestDay : tx.payDay) || 0,
      autoSyncCash: !!tx.autoSyncCash,
      curYM,
      sched,
      dsrOn,
      dsrAnnualPmt,
      dsrNote
    });
  });

  // Add 카드할부 from Dashboard debt category
  const cardCat = (state.categories && state.categories.debt || []).find(c => c.id === 'dbt_3' || c.name === '카드할부');
  const cardBal = cardCat && typeof getCatValue === 'function' ? Math.max(0, Number(getCatValue(cardCat, y, m)) || 0) : 0;
  if (cardBal > 0) {
    totalDebtBal += cardBal;
    items.push({
      id: '__card_inst__',
      category: '카드할부',
      groupKey: '카드할부',
      title: '신용카드 할부 잔여원금',
      balance: cardBal,
      creditLimit: 0,
      rate: 0,
      endDate: '',
      repayType: 'card',
      isCL: false,
      monthlyInt: 0,
      dsrOn: false,
      dsrAnnualPmt: 0,
      dsrNote: '카드할부 (DSR 미포함)'
    });
  }

  const dsrPct = (totalDsrAnnualPmt / annualIncome) * 100;
  const maxAnnual40 = Math.round(annualIncome * 0.40);
  const remAnnualCap = Math.max(0, maxAnnual40 - totalDsrAnnualPmt);
  const overAnnual = Math.max(0, totalDsrAnnualPmt - maxAnnual40);

  const mortCap = calcAnnuityPrincipalFromAnnualPmt(remAnnualCap, mortRate + stressAdd, 30);
  const credCap = calcAnnuityPrincipalFromAnnualPmt(remAnnualCap, credRate + stressAdd, 5);

  return {
    annualIncome,
    incomeSource: incInfo.source,
    stressAdd,
    mortRate,
    credRate,
    totalDebtBal: Math.round(totalDebtBal),
    totalMonthlyInt: Math.round(totalMonthlyInt),
    totalDsrAnnualPmt: Math.round(totalDsrAnnualPmt),
    dsrPct,
    maxAnnual40,
    remAnnualCap,
    overAnnual,
    mortCap,
    credCap,
    items,
    maturedItems
  };
}

function buildDebtDonutSvg(groups, totalBal) {
  const palette = ['#f59e0b', '#ef4444', '#8b5cf6', '#0ea5e9', '#10b981', '#64748b'];
  const r = 56, cx = 74, cy = 74, circ = 2 * Math.PI * r;
  let offset = 0;
  const slices = groups.filter(g => g.balance > 0).map((g, idx) => {
    const pct = totalBal > 0 ? g.balance / totalBal : 0;
    const len = pct * circ;
    const col = palette[idx % palette.length];
    const el = `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${col}" stroke-width="22" stroke-dasharray="${len.toFixed(2)} ${(circ - len).toFixed(2)}" stroke-dashoffset="${(-offset).toFixed(2)}" transform="rotate(-90 ${cx} ${cy})" />`;
    offset += len;
    return { el, col, name: g.name, balance: g.balance, pct: pct * 100 };
  });

  const svg = `
    <svg viewBox="0 0 148 148" width="136" height="136" style="flex-shrink:0;">
      <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="var(--surface-2)" stroke-width="22" />
      ${slices.map(s => s.el).join('')}
      <text x="${cx}" y="${cy - 4}" text-anchor="middle" font-size="10.5" fill="var(--text-muted)" font-weight="700">총부채</text>
      <text x="${cx}" y="${cy + 13}" text-anchor="middle" font-size="13.5" fill="var(--text)" font-weight="800">${fmtCompact(totalBal)}</text>
    </svg>
  `;
  const legend = slices.length
    ? slices.map(s => `
        <div style="display:flex; align-items:center; justify-content:space-between; gap:10px; font-size:12px; padding:3px 0;">
          <span style="display:flex; align-items:center; gap:6px; font-weight:700; color:var(--text);">
            <span style="width:9px; height:9px; border-radius:2px; background:${s.col}; display:inline-block;"></span>
            <span>${escapeHtml(s.name)}</span>
          </span>
          <span style="font-variant-numeric:tabular-nums; font-weight:800; color:var(--text);">
            ${s.pct.toFixed(1)}% <span style="color:var(--text-muted); font-weight:600;">${fmtCompact(s.balance)}</span>
          </span>
        </div>
      `).join('')
    : `<div style="font-size:12px; color:var(--text-muted);">보유 중인 부채가 없습니다.</div>`;

  return `<div style="display:flex; align-items:center; gap:16px; flex-wrap:wrap;">${svg}<div style="flex:1; min-width:150px;">${legend}</div></div>`;
}

function buildDebt6mTrendSvg() {
  const { currentYear: y, currentMonth: m } = state;
  const months = typeof getLastNMonths === 'function' ? getLastNMonths(y, m, 6) : [];
  if (!months.length) return '';
  const vals = months.map(mo => (typeof getSectionTotal === 'function' ? getSectionTotal('debt', mo.y, mo.m) : 0));
  const maxV = Math.max(...vals, 1);
  const minV = Math.min(...vals);
  const pad = Math.max((maxV - minV) * 0.18, maxV * 0.08, 1);
  const hi = maxV + pad, lo = Math.max(0, minV - pad);
  const w = 340, h = 128, lx = 26, rx = 318, ty = 22, by = 98;

  const pts = vals.map((v, i) => {
    const px = lx + (i * (rx - lx)) / Math.max(1, vals.length - 1);
    const py = by - ((v - lo) / Math.max(1, hi - lo)) * (by - ty);
    return { px, py, v, label: months[i].short };
  });
  const poly = pts.map(p => `${p.px.toFixed(1)},${p.py.toFixed(1)}`).join(' ');
  const diff6m = vals[vals.length - 1] - vals[0];
  const diffTxt = `${diff6m > 0 ? '+' : (diff6m < 0 ? '-' : '')}${fmtCompact(Math.abs(diff6m))}`;

  return `
    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px;">
      <span style="font-size:12.5px; font-weight:800; color:var(--text);">최근 6개월 부채 변화</span>
      <span style="font-size:11px; font-weight:800; color:${diff6m <= 0 ? 'var(--col-income)' : 'var(--col-expense)'};">6M ${diffTxt}</span>
    </div>
    <svg viewBox="0 0 ${w} ${h}" style="width:100%; height:132px; display:block;">
      <polyline fill="none" stroke="var(--col-debt)" stroke-width="2.5" points="${poly}" />
      ${pts.map(p => `
        <circle cx="${p.px.toFixed(1)}" cy="${p.py.toFixed(1)}" r="4" fill="var(--surface)" stroke="var(--col-debt)" stroke-width="2.5" />
        <text x="${p.px.toFixed(1)}" y="${(p.py - 8).toFixed(1)}" text-anchor="middle" font-size="9.5" font-weight="800" fill="var(--col-debt)">${fmtCompact(p.v)}</text>
        <text x="${p.px.toFixed(1)}" y="${(h - 6).toFixed(1)}" text-anchor="middle" font-size="10" font-weight="700" fill="var(--text-muted)">${p.label}</text>
      `).join('')}
    </svg>
  `;
}

function renderDebtAnalysisTab() {
  const container = document.getElementById('debtAnalysisContainer');
  if (!container) return;

  const { currentYear: y, currentMonth: m } = state;
  const prev = getPrevYM(y, m, 1);
  const prevDebtTot = typeof getSectionTotal === 'function' ? getSectionTotal('debt', prev.y, prev.m) : 0;
  const model = computeDebtDsrModel();
  const debtDelta = formatDelta(model.totalDebtBal, prevDebtTot);

  const dsrTone = model.dsrPct > 40 ? 'var(--col-expense)' : (model.dsrPct >= 30 ? '#d97706' : 'var(--col-income)');
  const dsrBarW = Math.min(100, (model.dsrPct / 40) * 100);

  const hideMaturedDebts = typeof uiSessionState !== 'undefined' ? !!uiSessionState.hideMaturedDebts : true;
  const maturedList = Array.isArray(model.maturedItems) ? model.maturedItems : [];
  const maturedCount = maturedList.length;

  // Active groups (used for donut chart & active stats)
  const activeGrpMap = new Map();
  model.items.forEach(it => {
    if (!activeGrpMap.has(it.groupKey)) {
      activeGrpMap.set(it.groupKey, { name: it.groupKey, balance: 0, monthlyInt: 0, dsrAnnualPmt: 0, items: [] });
    }
    const g = activeGrpMap.get(it.groupKey);
    g.balance += it.balance;
    g.monthlyInt += it.monthlyInt;
    g.dsrAnnualPmt += it.dsrAnnualPmt;
    g.items.push(it);
  });
  const activeGroups = [...activeGrpMap.values()].sort((a, b) => b.balance - a.balance);

  // Display groups (optionally include matured/repaid loans when toggle is OFF)
  const dispGrpMap = new Map();
  activeGroups.forEach(g => {
    dispGrpMap.set(g.name, { name: g.name, balance: g.balance, monthlyInt: g.monthlyInt, dsrAnnualPmt: g.dsrAnnualPmt, activeCount: g.items.length, maturedCount: 0, items: g.items.slice() });
  });
  if (!hideMaturedDebts) {
    maturedList.forEach(it => {
      if (!dispGrpMap.has(it.groupKey)) {
        dispGrpMap.set(it.groupKey, { name: it.groupKey, balance: 0, monthlyInt: 0, dsrAnnualPmt: 0, activeCount: 0, maturedCount: 0, items: [] });
      }
      const g = dispGrpMap.get(it.groupKey);
      g.maturedCount += 1;
      g.items.push(it);
    });
  }
  const displayGroups = [...dispGrpMap.values()].sort((a, b) => (b.balance - a.balance) || (b.activeCount - a.activeCount));

  const groupCardsHtml = displayGroups.length
    ? displayGroups.map(g => {
        const share = model.totalDebtBal > 0 ? (g.balance / model.totalDebtBal) * 100 : 0;
        const grpStateKey = `debt_tab|grp|${g.name}`;
        const isGrpExp = typeof isUiPanelExpanded === 'function' ? isUiPanelExpanded(grpStateKey) : false;
        const cntLabel = g.maturedCount > 0
          ? `${g.activeCount}건${g.maturedCount > 0 ? ` · 종료 ${g.maturedCount}` : ''}`
          : `${g.activeCount}건`;

        const rowsHtml = g.items.map(it => {
          if (it.isMatured) {
            const endHint = it.endDate ? ` · 만기 ${it.endDate}` : '';
            return `
              <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; padding:7px 0; border-top:1px dashed var(--border); flex-wrap:wrap; opacity:0.6;">
                <div style="min-width:160px; flex:1;">
                  <div style="font-size:12.5px; font-weight:800; color:var(--text);">${escapeHtml(it.title)} <span class="disposed-pill matured">${escapeHtml(it.statusLabel || '상환완료')}</span></div>
                  <div style="font-size:11px; color:var(--text-muted); margin-top:2px;">
                    ${it.rate > 0 ? `연 ${it.rate.toFixed(2)}%` : '무이자'}${endHint} · 기존 원금 ${fmtCompact(it.origAmount)}원
                  </div>
                </div>
                <div style="text-align:right; font-variant-numeric:tabular-nums;">
                  <div style="font-size:13px; font-weight:800; color:var(--text-muted);">0원</div>
                  <div style="font-size:10.5px; color:var(--text-muted);">DSR 미포함</div>
                </div>
              </div>
            `;
          }
          const canToggle = it.id !== '__card_inst__';
          const toggleBtn = canToggle
            ? `<button type="button" class="btn-mini ${it.dsrOn ? 'accent' : ''}" data-dsr-toggle="${it.id}" style="padding:2px 8px; font-size:10.5px; ${it.dsrOn ? 'background:var(--col-debt); border-color:var(--col-debt); color:#fff;' : ''}">${it.dsrOn ? 'DSR 포함' : 'DSR 제외'}</button>`
            : `<span class="cat-mgr-count">DSR 제외</span>`;
          const limHint = it.isCL && it.creditLimit > 0 ? ` · 한도 ${fmtCompact(it.creditLimit)}` : '';
          const endHint = it.endDate ? ` · 만기 ${it.endDate}` : '';
          const acctBadge = (canToggle && it.category !== '임대보증금')
            ? (it.payBank && it.payAccount
                ? ` · <span style="color:var(--col-teal); font-weight:700;">출금 ${escapeHtml(it.payBank)} ${escapeHtml(it.payAccount)}${it.payDay ? `(${it.payDay}일)` : ''}${it.autoSyncCash ? '·자동' : ''}</span>`
                : ` · <span style="color:var(--text-muted);">출금통장 미연동</span>`)
            : '';
          let schedBtnHtml = '';
          if (canToggle && it.sched && it.sched.hasPayment && it.sched.total > 0) {
            if (it.sched.isPaid) {
              schedBtnHtml = `<button type="button" class="btn-mini" data-loan-pay-undo="${it.id}" data-loan-ym="${it.curYM}" style="padding:2px 7px; font-size:10px; color:var(--col-income); border-color:var(--col-income);">✓ 당월납입취소</button>`;
            } else if (it.sched.autoSyncCash) {
              schedBtnHtml = `<span class="cat-mgr-count" style="color:var(--col-teal); border-color:var(--col-teal);">자동차감(${it.sched.payDay}일)</span>`;
            } else {
              schedBtnHtml = `<button type="button" class="btn-mini accent" data-loan-pay-now="${it.id}" data-loan-ym="${it.curYM}" style="padding:2px 7px; font-size:10px;" title="원금 ${fmtNum(it.sched.principal)} + 이자 ${fmtNum(it.sched.interest)}원 납입 확인">당월납입(${fmtCompact(it.sched.total)})</button>`;
            }
          }
          return `
            <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; padding:7px 0; border-top:1px dashed var(--border); flex-wrap:wrap;">
              <div style="min-width:160px; flex:1;">
                <div style="font-size:12.5px; font-weight:800; color:var(--text);">${escapeHtml(it.title)}</div>
                <div style="font-size:11px; color:var(--text-muted); margin-top:2px;">
                  ${it.rate > 0 ? `연 ${it.rate.toFixed(2)}%` : '무이자'}${limHint}${endHint} · ${it.dsrNote}${acctBadge}
                </div>
              </div>
              <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap; justify-content:flex-end;">
                <div style="text-align:right; font-variant-numeric:tabular-nums;">
                  <div style="font-size:13px; font-weight:800; color:var(--text);">${fmtNum(it.balance)}원</div>
                  <div style="font-size:10.5px; color:var(--text-muted);">${it.dsrOn ? `DSR 연 ${fmtCompact(it.dsrAnnualPmt)}` : (it.monthlyInt > 0 ? `월 이자 ${fmtNum(it.monthlyInt)}원` : '이자 없음')}</div>
                </div>
                ${schedBtnHtml}
                ${toggleBtn}
              </div>
            </div>
          `;
        }).join('');

        return `
          <div class="debt-grp-card ${isGrpExp ? '' : 'collapsed'}" data-debt-card-key="${escapeHtml(grpStateKey)}">
            <div class="debt-grp-head" title="클릭하여 부채군 상세 접기/펼치기">
              <div style="display:flex; justify-content:space-between; align-items:baseline; gap:8px; margin-bottom:4px;">
                <div style="font-size:13.5px; font-weight:800; color:var(--text);"><span class="inst-collapse-caret">▼</span>${escapeHtml(g.name)} <span style="font-size:11px; font-weight:700; color:var(--text-muted);">${cntLabel}</span></div>
                <div style="font-size:11.5px; font-weight:800; color:var(--col-debt);">비중 ${share.toFixed(1)}%</div>
              </div>
              <div style="display:flex; justify-content:space-between; align-items:baseline;">
                <div style="font-size:18px; font-weight:900; color:var(--text); font-variant-numeric:tabular-nums;">${fmtNum(g.balance)}원</div>
                <div style="font-size:11px; color:var(--text-muted); font-weight:700;">${g.monthlyInt > 0 ? `월 이자 약 ${fmtNum(g.monthlyInt)}원` : (g.dsrAnnualPmt > 0 ? `DSR 연 ${fmtCompact(g.dsrAnnualPmt)}` : 'DSR 미반영')}</div>
              </div>
            </div>
            <div class="debt-grp-body" style="margin-top:8px;">${rowsHtml}</div>
          </div>
        `;
      }).join('')
    : `<div style="background:var(--surface); border:1px solid var(--border); border-radius:12px; padding:20px; text-align:center; color:var(--text-muted); font-size:13px;">${(hideMaturedDebts && maturedCount > 0) ? `현재 보유 중인 부채가 없습니다. (종료 부채 ${maturedCount}건 숨김 중)` : '현재 보유 중인 부채가 없습니다.'}</div>`;

  const simCardKey = 'debt_tab|sim';
  const isSimExp = typeof isUiPanelExpanded === 'function' ? isUiPanelExpanded(simCardKey) : false;

  container.innerHTML = `
    <!-- 상단 핵심 KPI 4칸 -->
    <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(220px, 1fr)); gap:10px; margin-bottom:12px;">
      <div class="kpi-card" style="--kpi-accent: var(--col-debt);">
        <div class="kpi-label">총부채 (${y}.${pad2(m)})</div>
        <div class="kpi-val-row">
          <div class="kpi-val" style="color:var(--col-debt);">${fmtNum(model.totalDebtBal)}원</div>
          <div class="kpi-sub ${debtDelta.cls}">${debtDelta.amountText}원 · 월 이자 ${fmtCompact(model.totalMonthlyInt)}</div>
        </div>
      </div>

      <div class="kpi-card" style="--kpi-accent: ${dsrTone};">
        <div class="kpi-label">현재 DSR (40% 한도 기준${model.stressAdd > 0 ? ` · 스트레스 +${model.stressAdd}%` : ''})</div>
        <div class="kpi-val-row">
          <div class="kpi-val" style="color:${dsrTone};">${model.dsrPct.toFixed(1)}%</div>
          <div class="kpi-sub">연 원리금 ${fmtCompact(model.totalDsrAnnualPmt)} / 연소득 ${fmtCompact(model.annualIncome)}</div>
        </div>
        <div class="tax-bar-track" style="margin-top:6px; height:6px;">
          <div class="tax-bar-fill" style="width:${dsrBarW.toFixed(1)}%; background:${dsrTone};"></div>
        </div>
      </div>

      <div class="kpi-card" style="--kpi-accent: var(--col-teal);">
        <div class="kpi-label">연 상환여력 (DSR 40%까지)</div>
        <div class="kpi-val-row">
          <div class="kpi-val" style="color:${model.overAnnual > 0 ? 'var(--col-expense)' : 'var(--col-teal)'};">${model.overAnnual > 0 ? `초과 -${fmtCompact(model.overAnnual)}` : `${fmtNum(model.remAnnualCap)}원`}</div>
          <div class="kpi-sub">40% 상한 ${fmtCompact(model.maxAnnual40)}/년</div>
        </div>
      </div>

      <div class="kpi-card" style="--kpi-accent: var(--col-asset);">
        <div class="kpi-label">추가 대출 가능 여력 (추정 원금)</div>
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-top:4px;">
          <div style="background:var(--surface-2); border-radius:8px; padding:6px 8px;">
            <div style="font-size:10.5px; color:var(--text-muted); font-weight:700;">주담대 (30년 · ${(model.mortRate + model.stressAdd).toFixed(2)}%)</div>
            <div style="font-size:15px; font-weight:900; color:var(--col-asset); font-variant-numeric:tabular-nums;">${fmtCompact(model.mortCap)}원</div>
          </div>
          <div style="background:var(--surface-2); border-radius:8px; padding:6px 8px;">
            <div style="font-size:10.5px; color:var(--text-muted); font-weight:700;">신용대출 (5년 · ${(model.credRate + model.stressAdd).toFixed(2)}%)</div>
            <div style="font-size:15px; font-weight:900; color:var(--col-purple); font-variant-numeric:tabular-nums;">${fmtCompact(model.credCap)}원</div>
          </div>
        </div>
      </div>
    </div>

    <!-- DSR 시뮬레이션 기준 설정 바 -->
    <div class="tax-salary-bar" style="margin-bottom:12px; flex-wrap:wrap; gap:8px;">
      <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
        <span>📌 DSR 기준 연소득(세전)</span>
        <span style="font-size:11px; color:var(--text-muted);">(${model.incomeSource})</span>
        <input type="text" inputmode="numeric" id="dsrSalaryInput" value="${fmtNum(model.annualIncome)}" style="width:115px; padding:3px 7px; font-size:12px; text-align:right; border:1px solid var(--border); border-radius:6px; background:var(--surface); color:var(--text);" />
        <button type="button" class="btn-mini accent" id="dsrSaveSalaryBtn">적용</button>
        ${Number(state.dsrSalaryOverride) > 0 ? `<button type="button" class="btn-mini" id="dsrResetSalaryBtn">자동</button>` : ''}
      </div>
      <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap; font-size:11.5px;">
        <span style="color:var(--text-muted); font-weight:700;">스트레스 가산:</span>
        ${[0, 0.75, 1.5].map(st => `<button type="button" class="btn-mini ${model.stressAdd === st ? 'accent' : ''}" data-dsr-stress="${st}">+${st}%</button>`).join('')}
        <span style="color:var(--text-muted); font-weight:700; margin-left:4px;">주담대</span>
        <input type="number" step="0.1" id="dsrMortRateInp" value="${model.mortRate}" style="width:52px; padding:2px 5px; font-size:11.5px; border:1px solid var(--border); border-radius:6px; background:var(--surface); color:var(--text);" />%
        <span style="color:var(--text-muted); font-weight:700;">신용</span>
        <input type="number" step="0.1" id="dsrCredRateInp" value="${model.credRate}" style="width:52px; padding:2px 5px; font-size:11.5px; border:1px solid var(--border); border-radius:6px; background:var(--surface); color:var(--text);" />%
      </div>
    </div>

    <!-- 중단 시각화: 부채 포트폴리오 도넛 + 최근 6개월 부채 변화 -->
    <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(290px, 1fr)); gap:10px; margin-bottom:14px;">
      <div style="background:var(--surface); border:1px solid var(--border); border-radius:12px; padding:12px 14px;">
        <div style="font-size:12.5px; font-weight:800; color:var(--text); margin-bottom:8px;">부채 포트폴리오</div>
        ${buildDebtDonutSvg(activeGroups, model.totalDebtBal)}
      </div>
      <div style="background:var(--surface); border:1px solid var(--border); border-radius:12px; padding:12px 14px;">
        ${buildDebt6mTrendSvg()}
      </div>
    </div>

    <!-- 하단: 부채 종류별 총괄 요약 -->
    <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:8px;">
      <div style="font-size:13px; font-weight:800; color:var(--text);">■ 부채 종류별 총괄 요약 (${displayGroups.length}개 부채군 · 클릭해 접기/펼치기)</div>
      <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
        <label class="filter-matured-toggle" title="상환완료·약정해지된 부채 숨기기">
          <input type="checkbox" id="debtTabHideMaturedChk" ${hideMaturedDebts ? 'checked' : ''} />
          <span>만기·상환완료 숨기기${maturedCount > 0 ? ` (${maturedCount}건)` : ''}</span>
        </label>
        <button type="button" class="btn-mini" id="debtExpandAllBtn">전체 펼치기</button>
        <button type="button" class="btn-mini" id="debtCollapseAllBtn">전체 접기</button>
      </div>
    </div>
    <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(310px, 1fr)); gap:10px; margin-bottom:14px;">
      ${groupCardsHtml}
    </div>

    <!-- #1: 부채 상환 우선순위 & 갈아타기(대환) 시뮬레이터 (v37.05 · v37.76 기본 접힘) -->
    <div class="debt-grp-card is-sim-card ${isSimExp ? '' : 'collapsed'}" data-debt-card-key="${simCardKey}">
      <div class="debt-grp-head" style="display:flex; justify-content:space-between; align-items:center; gap:8px;" title="클릭하여 시뮬레이터 접기/펼치기">
        <span style="font-size:13px; font-weight:800; color:var(--text);"><span class="inst-collapse-caret">▼</span>■ 부채 상환 우선순위 & 갈아타기(대환) 시뮬레이터</span>
        <span style="font-size:11px; color:var(--text-muted); font-weight:600;">여유자금 절감 · 대환 손익분기</span>
      </div>
      <div class="debt-grp-body" style="margin-top:10px;">
        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(290px, 1fr)); gap:12px;">
          <!-- (A) 여유자금 상환 우선순위 -->
          <div style="background:var(--surface-2); border-radius:10px; padding:12px;">
            <div style="font-size:12px; font-weight:800; color:var(--text); margin-bottom:6px;">① 여유자금 상환 시 이자·DSR 절감 효과</div>
            <div style="display:flex; align-items:center; gap:6px; margin-bottom:8px;">
              <span style="font-size:11.5px; color:var(--text-muted); font-weight:700;">여유 상환액</span>
              <input type="text" inputmode="numeric" id="debtSimExtraAmt" value="${fmtNum(Number(state.debtSimExtraAmt) || 10000000)}" style="width:120px; padding:4px 8px; font-size:12px; text-align:right; border:1px solid var(--border); border-radius:6px; background:var(--surface); color:var(--text);" />
              <span style="font-size:11.5px;">원</span>
            </div>
            <div id="debtSimPayoffResult" style="font-size:12px; line-height:1.55;"></div>
          </div>

          <!-- (B) 갈아타기(대환) 손익분기 -->
          <div style="background:var(--surface-2); border-radius:10px; padding:12px;">
            <div style="font-size:12px; font-weight:800; color:var(--text); margin-bottom:6px;">② 갈아타기(대환) 손익분기 계산기</div>
            <div style="display:grid; grid-template-columns:1fr 1fr; gap:6px; margin-bottom:8px; font-size:11.5px;">
              <div style="grid-column:span 2;">
                <select id="debtRefiTargetSel" style="width:100%; padding:4px 8px; font-size:12px; border:1px solid var(--border); border-radius:6px; background:var(--surface); color:var(--text);"></select>
              </div>
              <label style="display:flex; align-items:center; justify-content:space-between; gap:4px;">
                <span style="color:var(--text-muted); font-weight:700;">새 금리(%)</span>
                <input type="number" step="0.05" id="debtRefiNewRate" value="3.5" style="width:64px; padding:3px 6px; font-size:12px; border:1px solid var(--border); border-radius:6px; background:var(--surface); color:var(--text);" />
              </label>
              <label style="display:flex; align-items:center; justify-content:space-between; gap:4px;">
                <span style="color:var(--text-muted); font-weight:700;">중도수수료(%)</span>
                <input type="number" step="0.1" id="debtRefiFeeRate" value="0.7" style="width:64px; padding:3px 6px; font-size:12px; border:1px solid var(--border); border-radius:6px; background:var(--surface); color:var(--text);" />
              </label>
            </div>
            <div id="debtRefiResult" style="font-size:12px; line-height:1.55;"></div>
          </div>
        </div>
      </div>
    </div>
  `;

  // Bind collapsible debt cards + expand/collapse all + hide matured toggle
  container.querySelectorAll('.debt-grp-card > .debt-grp-head').forEach(hdr => {
    hdr.addEventListener('click', e => {
      if (e.target && e.target.closest('button, a, input, select, label')) return;
      const card = hdr.parentElement;
      if (!card) return;
      const nowCollapsed = card.classList.toggle('collapsed');
      const k = card.dataset.debtCardKey;
      if (k && typeof setUiPanelExpanded === 'function') setUiPanelExpanded(k, !nowCollapsed);
    });
  });
  const dExpAll = container.querySelector('#debtExpandAllBtn');
  if (dExpAll) {
    dExpAll.addEventListener('click', () => {
      container.querySelectorAll('.debt-grp-card').forEach(c => {
        c.classList.remove('collapsed');
        if (c.dataset.debtCardKey && typeof setUiPanelExpanded === 'function') setUiPanelExpanded(c.dataset.debtCardKey, true);
      });
    });
  }
  const dColAll = container.querySelector('#debtCollapseAllBtn');
  if (dColAll) {
    dColAll.addEventListener('click', () => {
      container.querySelectorAll('.debt-grp-card').forEach(c => {
        c.classList.add('collapsed');
        if (c.dataset.debtCardKey && typeof setUiPanelExpanded === 'function') setUiPanelExpanded(c.dataset.debtCardKey, false);
      });
    });
  }
  const dHideChk = container.querySelector('#debtTabHideMaturedChk');
  if (dHideChk) {
    dHideChk.addEventListener('change', () => {
      if (typeof uiSessionState !== 'undefined') uiSessionState.hideMaturedDebts = !!dHideChk.checked;
      renderDebtAnalysisTab();
      if (typeof renderDebtRecentLogs === 'function') renderDebtRecentLogs();
    });
  }

  // Bind controls
  const salInp = document.getElementById('dsrSalaryInput');
  if (salInp) {
    salInp.addEventListener('input', () => {
      const fmt = formatCommaInputStr(salInp.value, false);
      if (salInp.value !== fmt) salInp.value = fmt;
    });
  }
  const saveSalBtn = document.getElementById('dsrSaveSalaryBtn');
  if (saveSalBtn) {
    saveSalBtn.addEventListener('click', () => {
      const v = parseNum(document.getElementById('dsrSalaryInput').value);
      if (!(v > 0)) { showToast('올바른 연소득을 입력하세요.'); return; }
      state.dsrSalaryOverride = v;
      saveState();
      renderDebtAnalysisTab();
      showToast(`DSR 기준 연소득이 ${fmtNum(v)}원으로 적용되었습니다.`);
    });
  }
  const resetSalBtn = document.getElementById('dsrResetSalaryBtn');
  if (resetSalBtn) {
    resetSalBtn.addEventListener('click', () => {
      state.dsrSalaryOverride = 0;
      saveState();
      renderDebtAnalysisTab();
      showToast('DSR 기준 연소득을 자동 연동으로 복원했습니다.');
    });
  }
  container.querySelectorAll('[data-dsr-stress]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.dsrStressAdd = Number(btn.dataset.dsrStress) || 0;
      saveState();
      renderDebtAnalysisTab();
    });
  });
  const mortInp = document.getElementById('dsrMortRateInp');
  if (mortInp) {
    mortInp.addEventListener('change', () => {
      const v = Number(mortInp.value);
      if (v > 0 && v < 30) { state.dsrMortRate = v; saveState(); renderDebtAnalysisTab(); }
    });
  }
  const credInp = document.getElementById('dsrCredRateInp');
  if (credInp) {
    credInp.addEventListener('change', () => {
      const v = Number(credInp.value);
      if (v > 0 && v < 30) { state.dsrCredRate = v; saveState(); renderDebtAnalysisTab(); }
    });
  }
  container.querySelectorAll('[data-dsr-toggle]').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.dsrToggle;
      const tx = (state.debtTransactions || []).find(t => t && t.id === id);
      if (!tx) return;
      const cur = isDefaultDsrIncluded(tx);
      tx.dsrInclude = !cur;
      saveState();
      renderDebtAnalysisTab();
      showToast(`'${tx.account || tx.category}' DSR ${tx.dsrInclude ? '포함' : '제외'}으로 변경되었습니다.`);
    });
  });

  // Bind 당월 대출 납입확인 / 취소 (v37.28)
  container.querySelectorAll('[data-loan-pay-now]').forEach(btn => {
    btn.addEventListener('click', () => {
      if (typeof confirmLoanScheduledPayment !== 'function') return;
      const res = confirmLoanScheduledPayment(btn.dataset.loanPayNow, btn.dataset.loanYm);
      if (!res || !res.ok) {
        showToast((res && res.error) || '납입 처리 실패', { type: 'error' });
        return;
      }
      if (typeof renderAll === 'function') renderAll();
      else renderDebtAnalysisTab();
      const acctNote = res.payBank ? ` (${res.payBank} ${res.payAccount} -${fmtNum(res.total)}원)` : ' (출금통장 미지정 · 부채입력에서 연결 가능)';
      showToast(`당월 납입 완료: 원금 ${fmtNum(res.principal)} + 이자 ${fmtNum(res.interest)}원${acctNote}`);
    });
  });
  container.querySelectorAll('[data-loan-pay-undo]').forEach(btn => {
    btn.addEventListener('click', () => {
      if (typeof undoLoanScheduledPayment !== 'function') return;
      if (!undoLoanScheduledPayment(btn.dataset.loanPayUndo, btn.dataset.loanYm)) return;
      if (typeof renderAll === 'function') renderAll();
      else renderDebtAnalysisTab();
      showToast('당월 정기납입을 취소하고 예정으로 복구했습니다.');
    });
  });

  // Bind #1: 상환 우선순위 & 갈아타기 시뮬레이터 (v37.05)
  const rateLoans = model.items.filter(it => it.category !== '임대보증금' && it.id !== '__card_inst__' && (it.balance > 0 || (it.isCL && it.creditLimit > 0)));
  const extraInp = document.getElementById('debtSimExtraAmt');
  const payoffResEl = document.getElementById('debtSimPayoffResult');
  const updatePayoffSim = () => {
    if (!payoffResEl) return;
    const extra = Math.max(0, parseNum(extraInp ? extraInp.value : 0));
    if (!rateLoans.length || extra <= 0) {
      payoffResEl.innerHTML = '<span style="color:var(--text-muted);">이자 발생 대출이 없거나 여유 상환액이 0원입니다.</span>';
      return;
    }
    const byHighRate = rateLoans.slice().sort((a, b) => (b.rate || 0) - (a.rate || 0));
    let rem = extra, savedInt = 0, savedDsrAnnual = 0;
    const steps = [];
    byHighRate.forEach(l => {
      if (rem <= 0) return;
      const targetAmt = l.balance > 0 ? l.balance : (l.isCL ? l.creditLimit : 0);
      if (!(targetAmt > 0)) return;
      const pay = Math.min(rem, targetAmt);
      rem -= pay;
      const annualIntSave = Math.round(pay * ((l.rate || 0) / 100));
      savedInt += annualIntSave;
      if (l.dsrOn) {
        savedDsrAnnual += Math.round((pay / 5) + annualIntSave);
      }
      steps.push(`<strong>${escapeHtml(l.title)}</strong> (${l.rate.toFixed(2)}%) ${fmtCompact(pay)} 상환 → 연 이자 <strong>-${fmtNum(annualIntSave)}원</strong>`);
    });
    const dsrDropPct = (savedDsrAnnual / Math.max(1, model.annualIncome)) * 100;
    payoffResEl.innerHTML = `
      <div style="margin-bottom:4px;">${steps.join('<br/>')}</div>
      <div style="padding-top:5px; border-top:1px dashed var(--border); font-weight:800; color:var(--col-income);">
        합계: 연 이자 절감 +${fmtNum(savedInt)}원${dsrDropPct > 0 ? ` · DSR -${dsrDropPct.toFixed(2)}%p` : ''}
      </div>
    `;
  };
  if (extraInp) {
    extraInp.addEventListener('input', () => {
      const fmt = formatCommaInputStr(extraInp.value, false);
      if (extraInp.value !== fmt) extraInp.value = fmt;
      state.debtSimExtraAmt = parseNum(extraInp.value);
      updatePayoffSim();
    });
  }
  updatePayoffSim();

  const refiSel = document.getElementById('debtRefiTargetSel');
  const refiNewRate = document.getElementById('debtRefiNewRate');
  const refiFeeRate = document.getElementById('debtRefiFeeRate');
  const refiResEl = document.getElementById('debtRefiResult');
  if (refiSel) {
    if (rateLoans.length) {
      refiSel.innerHTML = rateLoans.map(l => {
        const amt = l.balance > 0 ? l.balance : l.creditLimit;
        return `<option value="${escapeHtml(l.id)}" data-amt="${amt}" data-rate="${l.rate}">${escapeHtml(l.title)} (${fmtCompact(amt)} · 연 ${l.rate.toFixed(2)}%)</option>`;
      }).join('');
    } else {
      refiSel.innerHTML = '<option value="">대상 대출 없음</option>';
    }
  }
  const updateRefiSim = () => {
    if (!refiResEl || !refiSel) return;
    const opt = refiSel.options[refiSel.selectedIndex];
    const amt = Number(opt && opt.dataset.amt) || 0;
    const oldR = Number(opt && opt.dataset.rate) || 0;
    const newR = Number(refiNewRate && refiNewRate.value) || 0;
    const feeR = Number(refiFeeRate && refiFeeRate.value) || 0;
    if (!(amt > 0)) {
      refiResEl.innerHTML = '<span style="color:var(--text-muted);">갈아타기 비교할 대출이 없습니다.</span>';
      return;
    }
    const diffR = oldR - newR;
    if (diffR <= 0) {
      refiResEl.innerHTML = `<span style="color:var(--col-expense); font-weight:700;">새 금리(${newR.toFixed(2)}%)가 현재 금리(${oldR.toFixed(2)}%)보다 낮지 않아 실익이 없습니다.</span>`;
      return;
    }
    const monthlySave = Math.round(amt * (diffR / 100) / 12);
    const feeAmt = Math.round(amt * (feeR / 100));
    const breakEvenM = monthlySave > 0 ? Math.ceil(feeAmt / monthlySave) : 0;
    refiResEl.innerHTML = `
      <div>월 이자 절감: <strong style="color:var(--col-income);">+${fmtNum(monthlySave)}원/월</strong> (연 +${fmtNum(monthlySave * 12)}원)</div>
      <div>중도상환수수료: <strong>${fmtNum(feeAmt)}원</strong> → 손익분기 <strong style="color:var(--col-asset);">${breakEvenM}개월</strong></div>
    `;
  };
  [refiSel, refiNewRate, refiFeeRate].forEach(el => { if (el) el.addEventListener('change', updateRefiSim); if (el) el.addEventListener('input', updateRefiSim); });
  updateRefiSim();
}

function setInvestSubTab(subKey) {
  activeInvestSubTab = (subKey === 'debt' || subKey === 'goal' || subKey === 'rebalance') ? subKey : 'asset';
  document.querySelectorAll('#investSubTabs .analysis-sub-btn').forEach(b => {
    b.classList.toggle('active', b.dataset.isub === activeInvestSubTab);
  });
  const astEl = document.getElementById('investAnalysisContainer');
  const dbtEl = document.getElementById('debtAnalysisContainer');
  const goalEl = document.getElementById('goalAnalysisContainer');
  const rebEl = document.getElementById('rebalanceAnalysisContainer');
  if (astEl) astEl.style.display = activeInvestSubTab === 'asset' ? '' : 'none';
  if (dbtEl) dbtEl.style.display = activeInvestSubTab === 'debt' ? '' : 'none';
  if (goalEl) goalEl.style.display = activeInvestSubTab === 'goal' ? '' : 'none';
  if (rebEl) rebEl.style.display = activeInvestSubTab === 'rebalance' ? '' : 'none';
  if (activeInvestSubTab === 'debt') {
    renderDebtAnalysisTab();
  } else if (activeInvestSubTab === 'goal' && typeof renderGoalRetirementTab === 'function') {
    renderGoalRetirementTab();
  } else if (activeInvestSubTab === 'rebalance' && typeof renderRebalanceTab === 'function') {
    renderRebalanceTab();
  } else if (typeof renderInvestAnalysis === 'function') {
    renderInvestAnalysis();
  }
}

(function initDebtAnalysisTabHook() {
  document.querySelectorAll('#investSubTabs .analysis-sub-btn').forEach(btn => {
    btn.addEventListener('click', () => setInvestSubTab(btn.dataset.isub));
  });
  if (typeof renderInvestAnalysis === 'function') {
    const _origRenderInvest = renderInvestAnalysis;
    renderInvestAnalysis = function() {
      const res = _origRenderInvest.apply(this, arguments);
      if (activeInvestSubTab === 'debt') {
        renderDebtAnalysisTab();
      } else if (activeInvestSubTab === 'rebalance' && typeof renderRebalanceTab === 'function') {
        renderRebalanceTab();
      }
      return res;
    };
  }
})();
