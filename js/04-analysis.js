/* js/04-analysis.js — 수지분석 3단 서브탭 (지출 분석 / 수입 분석 / 연말정산 진행률) */

/* ================= 2. EXPENSE ANALYSIS ================= */
let dragInstIdx = null;

let userSettleMonthMode = 'prev'; // 'prev' (전월 정산 기본) | 'cur' (당월)
let userSettlePanelCollapsed = false;

function computeFilteredPaymentStats(y, m, prev, next) {
  const prevKey = ymKey(prev.y, prev.m);
  const curKey = ymKey(y, m);
  const nextKey = ymKey(next.y, next.m);
  const yearPrefix = `${y}-`;
  const cutoffIso = typeof getActiveCutoffDateISO === 'function' ? getActiveCutoffDateISO() : `${y}-${pad2(m)}-31`;
  const primaryUser = (state.users && state.users[0] && state.users[0].name) || '본인';
  const prodStats = new Map();

  const getEntry = (instName, payType, prodName) => {
    const k = `${instName}|${payType}|${prodName}`;
    if (!prodStats.has(k)) {
      prodStats.set(k, { prev: 0, cur: 0, next: 0, ytd: 0, unpaidFuture: 0, curUsage: 0, prevPerf: 0, curPerf: 0, prevBillPerf: 0, curBillPerf: 0, benByKey: new Map(), unmatchedBen: 0, unmatchedCnt: 0 });
    }
    return prodStats.get(k);
  };

  (state.expenseTransactions || []).forEach(tx => {
    if (!isUserSelected(tx.user || primaryUser)) return;
    if (!tx.date || !tx.payInst || !tx.payType || !tx.payProd) return;
    if (tx.date > cutoffIso) return;
    const entry = getEntry(tx.payInst, tx.payType, tx.payProd);
    const eff = typeof getExpenseMonthlyEffects === 'function'
      ? getExpenseMonthlyEffects(tx, cutoffIso)
      : { catByYM: {}, billByYM: {}, perfByYM: {}, benByYM: {} };

    if (eff.billByYM[prevKey]) entry.prev += eff.billByYM[prevKey];
    if (eff.billByYM[curKey])  entry.cur  += eff.billByYM[curKey];
    if (eff.billByYM[nextKey]) entry.next += eff.billByYM[nextKey];
    Object.entries(eff.billByYM || {}).forEach(([mk, amt]) => {
      if (!amt) return;
      if (mk.startsWith(yearPrefix) && mk <= curKey) entry.ytd += amt;
      if (mk > curKey) entry.unpaidFuture += amt;
    });

    if (eff.catByYM && eff.catByYM[curKey]) {
      entry.curUsage += eff.catByYM[curKey];
    } else if (tx.isVoucherCharge) {
      const cInfo = typeof getExpenseCancellationInfo === 'function' ? getExpenseCancellationInfo(tx) : { isCancelled: false, cancelYM: '', cancelAmount: 0 };
      if ((tx.date || '').slice(0, 7) === curKey) entry.curUsage += Math.max(0, Number(tx.netAmount) || 0);
      if (cInfo.isCancelled && cInfo.cancelYM === curKey && (!cInfo.cancelDate || cInfo.cancelDate <= cutoffIso)) entry.curUsage -= cInfo.cancelAmount;
    }
    if (eff.perfByYM[prevKey]) entry.prevPerf += eff.perfByYM[prevKey];
    if (eff.perfByYM[curKey])  entry.curPerf  += eff.perfByYM[curKey];
    if (eff.billPerfByYM && eff.billPerfByYM[prevKey]) entry.prevBillPerf += eff.billPerfByYM[prevKey];
    if (eff.billPerfByYM && eff.billPerfByYM[curKey])  entry.curBillPerf  += eff.billPerfByYM[curKey];

    const curBenDelta = Number(eff.benByYM[curKey]) || 0;
    if (curBenDelta !== 0) {
      const matched = findMatchingCardService(tx.payType, tx.payInst, tx.payProd, tx.cat1, tx.cat2, tx.cat3, tx.date, null, !!tx.isOverseas);
      const cntDelta = curBenDelta > 0 ? 1 : -1;
      if (matched && matched.bc) {
        const bKey = `${matched.bc.name}|${matched.matchedArea}`;
        const prevB = entry.benByKey.get(bKey) || { amount: 0, count: 0 };
        prevB.amount += curBenDelta;
        prevB.count = Math.max(0, prevB.count + cntDelta);
        entry.benByKey.set(bKey, prevB);
      } else {
        entry.unmatchedBen += curBenDelta;
        entry.unmatchedCnt = Math.max(0, entry.unmatchedCnt + cntDelta);
      }
    }
  });

  return prodStats;
}

let activeAnalysisSubTab = 'expense'; // 'expense' | 'income' | 'tax'

function setAnalysisSubTab(subKey) {
  activeAnalysisSubTab = subKey;
  document.querySelectorAll('#analysisSubTabs .analysis-sub-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.asub === subKey);
  });
  renderExpenseAnalysis();
}

document.querySelectorAll('#analysisSubTabs .analysis-sub-btn').forEach(btn => {
  btn.addEventListener('click', () => setAnalysisSubTab(btn.dataset.asub));
});

function renderExpenseAnalysis() {
  renderUserFilterBarInto('expUserFilterBar');
  if (activeAnalysisSubTab === 'income') {
    renderIncomeSubAnalysis();
    return;
  }
  if (activeAnalysisSubTab === 'tax') {
    renderTaxProgressSubAnalysis();
    return;
  }
  renderExpenseSubAnalysis();
}

function renderIncomeSubAnalysis() {
  const { currentYear: y, currentMonth: m } = state;
  const prev = getPrevYM(y, m, 1);
  const ufActive = isUserFilterActive();
  const ufSuffix = ufActive ? ` · ${getSelectedUsersLabel()}` : '';
  const primaryUser = (state.users && state.users[0] && state.users[0].name) || '본인';

  const prevKey = ymKey(prev.y, prev.m);
  const curKey = ymKey(y, m);
  const yearPrefix = `${y}-`;

  // Pre-aggregate income transactions (cash + virtual + securities dividends) by cat1 -> cat2
  const secDivIncTxs = (state.secTransactions || [])
    .filter(tx => tx.txType === 'dividend' && (Number(tx.amount) || 0) > 0 && tx.date)
    .map(tx => {
      const kMeta = typeof getSecIncomeKindMeta === 'function' ? getSecIncomeKindMeta(tx) : { dashCat2: '배당금' };
      return {
        id: `sdiv_${tx.id}`,
        date: tx.date,
        user: tx.user || primaryUser,
        cat1: '금융소득',
        cat2: kMeta.dashCat2 || '배당금',
        amount: Number(tx.amount) || 0,
        isVirtual: false,
        isSecDiv: true
      };
    });

  const secCapGainIncTxs = (state.secTransactions || [])
    .filter(tx => {
      if (tx.txType !== 'sell' || !tx.date) return false;
      const accInfo = (state.investAccounts || []).find(a => a.institution === tx.institution && a.account === tx.account);
      if (isTaxExemptInvestAccount(accInfo, tx)) return false;
      return (Number(tx._realizedGain) || 0) > 0;
    })
    .map(tx => ({
      id: `scap_${tx.id}`,
      date: tx.date,
      user: tx.user || primaryUser,
      cat1: '양도·기타소득',
      cat2: '증권 매매차익',
      amount: Number(tx._realizedGain) || 0,
      isVirtual: false,
      isSecCapGain: true
    }));

  const depIntIncTxs = (state.autoDepositInterestTxs || []).map(tx => ({
    id: tx.id,
    date: tx.date,
    user: tx.user || primaryUser,
    cat1: '금융소득',
    cat2: '예적금 이자',
    amount: Number(tx.amount) || 0,
    isVirtual: false,
    isDepInt: true
  }));

  const secPenPayoutIncTxs = (state.secTransactions || [])
    .filter(tx => (typeof isPensionPayoutTx === 'function' && isPensionPayoutTx(tx)) && (Number(tx.amount) || 0) > 0 && tx.date)
    .map(tx => ({
      id: `spen_${tx.id}`,
      date: tx.date,
      user: tx.user || primaryUser,
      cat1: '연금소득',
      cat2: typeof resolvePensionPayoutCat2 === 'function' ? resolvePensionPayoutCat2(tx) : '연금저축',
      amount: Number(tx.amount) || 0,
      isVirtual: false,
      isSecPensionPayout: true
    }));

  const fxCapGainIncTxs = (typeof getFxRealizedGainEvents === 'function' ? getFxRealizedGainEvents(null) : [])
    .map(ev => ({
      id: `fxcap_${ev.id}`,
      date: ev.date,
      user: ev.user || primaryUser,
      cat1: '양도·기타소득',
      cat2: '외화 환차익',
      amount: Number(ev.realizedGain) || 0,
      isVirtual: false,
      isFxCapGain: true
    }));

  const incCutoffIso = typeof getActiveCutoffDateISO === 'function' ? getActiveCutoffDateISO() : `${y}-${pad2(m)}-31`;
  const allIncTxs = [
    ...(state.incomeTransactions || []).map(t => ({ ...t, isVirtual: false })),
    ...(state.virtualIncomeTransactions || []).map(t => ({ ...t, isVirtual: true })),
    ...secDivIncTxs,
    ...depIntIncTxs,
    ...secCapGainIncTxs,
    ...fxCapGainIncTxs,
    ...secPenPayoutIncTxs
  ].filter(t => isUserSelected(t.user || primaryUser) && (!t.date || t.date <= incCutoffIso));

  const totalIncCur = getFilteredSectionTotal('income', y, m);
  const totalIncPrev = getFilteredSectionTotal('income', prev.y, prev.m);
  const virtCur = ufActive ? getFilteredVirtualIncomeForMonth(y, m) : getVirtualIncomeForMonth(y, m);
  const cashCur = Math.max(0, totalIncCur - virtCur);
  const incDelta = formatDelta(totalIncCur, totalIncPrev);

  // YTD (1월 ~ m월)
  let ytdTotal = 0;
  let ytdVirt = 0;
  for (let mo = 1; mo <= m; mo++) {
    ytdTotal += getFilteredSectionTotal('income', y, mo);
    ytdVirt += ufActive ? getFilteredVirtualIncomeForMonth(y, mo) : getVirtualIncomeForMonth(y, mo);
  }
  let reconciledYtd = 0;
  (state.categories.income || []).forEach(cat => {
    let catY = 0;
    for (let mo = 1; mo <= m; mo++) catY += getFilteredCatValue('income', cat, y, mo);
    const catTxY = allIncTxs
      .filter(t => t.cat1 === cat.name && (t.date || '').slice(0, 7).startsWith(yearPrefix) && (t.date || '').slice(0, 7) <= curKey)
      .reduce((acc, t) => acc + (Number(t.amount) || 0), 0);
    reconciledYtd += (catTxY > 0 ? catTxY : catY);
  });
  if (reconciledYtd > 0) ytdTotal = reconciledYtd;
  const ytdCash = Math.max(0, ytdTotal - ytdVirt);
  const avgMonthlyInc = m > 0 ? Math.round(ytdTotal / m) : 0;

  const incCats = state.categories.income || [];
  let grandPrev = 0, grandCur = 0, grandYtd = 0;

  const catBlocksHtml = incCats.map(cat => {
    const cPrev = getFilteredCatValue('income', cat, prev.y, prev.m);
    const cCur = getFilteredCatValue('income', cat, y, m);
    let cYtd = 0;
    for (let mo = 1; mo <= m; mo++) cYtd += getFilteredCatValue('income', cat, y, mo);

    grandPrev += cPrev;
    grandCur += cCur;
    grandYtd += cYtd;

    const sharePct = totalIncCur > 0 ? (cCur / totalIncCur) * 100 : 0;

    // Subcategory breakdown from recorded transactions
    const subMap = new Map();
    (cat.subcategories || []).forEach(sub => {
      subMap.set(sub.name, { name: sub.name, prev: 0, cur: 0, ytd: 0, cntCur: 0, isVirtual: false });
    });

    allIncTxs.filter(t => t.cat1 === cat.name).forEach(tx => {
      const subName = tx.cat2 || '기타';
      if (!subMap.has(subName)) {
        subMap.set(subName, { name: subName, prev: 0, cur: 0, ytd: 0, cntCur: 0, isVirtual: !!tx.isVirtual });
      }
      const entry = subMap.get(subName);
      if (tx.isVirtual) entry.isVirtual = true;
      const tYM = (tx.date || '').slice(0, 7);
      const amt = Number(tx.amount) || 0;
      if (tYM === prevKey) entry.prev += amt;
      if (tYM === curKey) { entry.cur += amt; entry.cntCur += 1; }
      if (tYM.startsWith(yearPrefix) && tYM <= curKey) entry.ytd += amt;
    });

    const subRows = [...subMap.values()].filter(s => s.prev > 0 || s.cur > 0 || s.ytd > 0);
    const txYtdSum = subRows.reduce((acc, s) => acc + (Number(s.ytd) || 0), 0);
    if (txYtdSum > 0 && Math.abs(cYtd - txYtdSum) > 0) {
      grandYtd += (txYtdSum - cYtd);
      cYtd = txYtdSum;
    }
    const subRowsHtml = subRows.length
      ? subRows.map(s => `
          <div class="inc-sub-row">
            <div style="display:flex; align-items:center; gap:5px; flex-wrap:wrap; font-weight:700; color:var(--text-sub);">
              <span>${s.name}</span>
              ${s.cntCur > 0 ? `<span class="cat-mgr-count">${s.cntCur}건</span>` : ''}
              ${s.isVirtual ? `<span class="virtual-pill">장부상 가상</span>` : ''}
            </div>
            <div class="num-cell prev">${fmtNum(s.prev)}원</div>
            <div class="num-cell cur" style="color:${s.isVirtual ? 'var(--col-purple)' : 'var(--col-income)'};">${fmtNum(s.cur)}원</div>
            <div class="num-cell next">${fmtNum(s.ytd)}원</div>
          </div>
        `).join('')
      : `<div style="padding:8px 14px 8px 22px; font-size:11.5px; color:var(--text-muted);">세부 입력 내역이 없습니다. (대시보드 기준 합계 반영)</div>`;

    let payrollStripHtml = '';
    if (cat.name === '근로소득') {
      const curPayrolls = (state.payrollRecords || []).filter(p => p.payYM === curKey && isUserSelected(p.user || primaryUser));
      if (curPayrolls.length) {
        const pGross = curPayrolls.reduce((s, p) => s + (Number(p.grossPay) || 0), 0);
        const pTaxable = curPayrolls.reduce((s, p) => s + (Number(p.taxablePay) || 0), 0);
        const pDed = curPayrolls.reduce((s, p) => s + (Number(p.totalDeductions) || 0), 0);
        const pNet = curPayrolls.reduce((s, p) => s + (Number(p.netPay) || 0), 0);
        payrollStripHtml = `
          <div class="payroll-mini-strip">
            <span class="payroll-link-pill">당월 급여명세서 ${curPayrolls.length}건</span>
            <span>세전 <strong>${fmtNum(pGross)}원</strong> (과세 ${fmtNum(pTaxable)}원)</span>
            <span>공제 <strong style="color:var(--col-expense);">-${fmtNum(pDed)}원</strong></span>
            <span>실수령 <strong style="color:var(--col-income);">${fmtNum(pNet)}원</strong></span>
          </div>
        `;
      }
    }

    let finTaxStripHtml = '';
    if ((cat.id === 'inc_2' || cat.name === '금융소득') && typeof computeFinancialIncomeTaxSummary === 'function') {
      const finTax = computeFinancialIncomeTaxSummary(y, m, ufActive ? isUserSelected : null);
      if (finTax.totalAll > 0) {
        const toneCol = finTax.isGrossExceeded ? 'var(--col-expense)' : (finTax.grossPct >= 75 ? '#d97706' : 'var(--col-income)');
        finTaxStripHtml = `
          <div class="payroll-mini-strip">
            <span class="payroll-link-pill" style="background:${finTax.isGrossExceeded ? 'var(--col-expense)' : 'var(--col-asset)'};">금융소득종합과세 (1~${m}월)</span>
            <span>과세대상 <strong style="color:${toneCol};">${fmtNum(finTax.taxableTotal)}원</strong> / ${fmtCompact(finTax.limit)} (${finTax.pct.toFixed(1)}%)</span>
            <span>세전추정 <strong style="color:${toneCol};">${fmtNum(finTax.taxableGrossEst)}원</strong> (${finTax.grossPct.toFixed(1)}%)</span>
            <span>분리·비과세 제외 <strong>${fmtNum(finTax.exemptTotal)}원</strong>${finTax.isaTotal > 0 ? ` (ISA ${fmtCompact(finTax.isaTotal)})` : ''}</span>
          </div>
        `;
      }
    }

    let leaseStripHtml = '';
    if ((cat.id === 'inc_3' || cat.name === '사업소득') && typeof getAllPendingLeaseCollections === 'function') {
      const { pending, curMonthAll } = getAllPendingLeaseCollections(y, m, ufActive ? isUserSelected : null);
      const ytdVatSum = (state.incomeTransactions || [])
        .filter(t => t && t.sourceLeaseId && Number(t.leaseVatAmt) > 0 && (t.date || '').startsWith(yearPrefix) && (t.date || '') <= incCutoffIso && isUserSelected(t.user || primaryUser))
        .reduce((s, t) => s + (Number(t.leaseVatAmt) || 0), 0);
      if (pending.length || curMonthAll.length || ytdVatSum > 0) {
        const pendingChips = pending.slice(0, 4).map(it => {
          const vatNote = it.vat > 0 ? ` · VAT ${fmtCompact(it.vat)}` : '';
          return `<span class="lease-pending-chip"><span>${escapeHtml(it.propertyName)} ${escapeHtml(it.label)} <strong>${fmtNum(it.totalCollect)}원</strong>${vatNote}</span><button type="button" class="btn-mini accent" data-inc-lease-confirm="${escapeHtml(it.leaseId)}" data-inc-lease-key="${escapeHtml(it.targetKey)}" style="padding:2px 7px; font-size:10.5px;">수납확인</button></span>`;
        }).join('');
        leaseStripHtml = `
          <div class="payroll-mini-strip" style="flex-direction:column; align-items:stretch; gap:6px;">
            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
              <span class="payroll-link-pill" style="background:${pending.length ? 'var(--col-debt)' : 'var(--col-teal)'};">임대계약 수납 ${pending.length ? `대기 ${pending.length}건` : '당월 완료'}</span>
              ${ytdVatSum > 0 ? `<span>${y}년 부가세 예수금(1~${m}월) <strong style="color:var(--col-debt);">${fmtNum(ytdVatSum)}원</strong></span>` : ''}
              <button type="button" class="btn-mini" id="jumpReLeaseFromIncBtn" style="margin-left:auto;">부동산 계약관리 ▸</button>
            </div>
            ${pendingChips ? `<div class="lease-pending-chip-list">${pendingChips}${pending.length > 4 ? `<span style="font-size:11px; color:var(--text-muted);">외 ${pending.length - 4}건</span>` : ''}</div>` : ''}
          </div>
        `;
      }
    }

    let penTaxStripHtml = '';
    if ((cat.id === 'inc_5' || cat.name === '연금소득') && typeof computePensionIncomeTaxSummary === 'function') {
      const penIncTax = computePensionIncomeTaxSummary(y, m, ufActive ? isUserSelected : null);
      if (penIncTax.totalAll > 0) {
        const pTone = penIncTax.isExceeded ? 'var(--col-expense)' : (penIncTax.pct >= 75 ? '#d97706' : 'var(--col-income)');
        penTaxStripHtml = `
          <div class="payroll-mini-strip">
            <span class="payroll-link-pill" style="background:${penIncTax.isExceeded ? 'var(--col-expense)' : 'var(--col-purple)'};">사적연금 분리과세 (1~${m}월)</span>
            <span>사적과세 <strong style="color:${pTone};">${fmtNum(penIncTax.privateTaxable)}원</strong> / 1,500만 (${penIncTax.pct.toFixed(1)}%)</span>
            <span>비과세·퇴직원금 <strong>${fmtNum(penIncTax.exemptPrivateTotal)}원</strong></span>
            ${penIncTax.publicPension > 0 ? `<span>공적연금(합산) <strong>${fmtNum(penIncTax.publicPension)}원</strong></span>` : ''}
          </div>
        `;
      }
    }

    return `
      <div class="inst-block" data-inc-cat-block="${cat.id}">
        <div class="inc-inst-header">
          <div class="inst-title-cell">
            <span class="toggle-caret">▼</span>
            <span>${escapeHtml(cat.name)}</span>
            <span class="inst-badge" style="background:var(--col-income);">${sharePct.toFixed(1)}%</span>
          </div>
          <div class="num-cell prev">${fmtNum(cPrev)}원</div>
          <div class="num-cell cur" style="color:var(--col-income);">${fmtNum(cCur)}원</div>
          <div class="num-cell next">${fmtNum(cYtd)}원</div>
        </div>
        <div class="inst-body">
          ${payrollStripHtml}
          ${finTaxStripHtml}
          ${leaseStripHtml}
          ${penTaxStripHtml}
          ${subRowsHtml}
        </div>
      </div>
    `;
  }).join('');

  document.getElementById('expenseAnalysisContainer').innerHTML = `
    <div class="kpi-grid">
      <div class="kpi-card" style="--kpi-accent: var(--col-income);">
        <div class="kpi-label">당월 실수령 현금수입 (${y}.${pad2(m)}${ufSuffix})</div>
        <div class="kpi-val-row">
          <div class="kpi-val" style="color:var(--col-income);">${fmtNum(cashCur)}원</div>
          <div class="kpi-sub">${virtCur > 0 ? `장부상 가상 +${fmtNum(virtCur)}원` : '세후 실수령 기준'}</div>
        </div>
      </div>
      <div class="kpi-card" style="--kpi-accent: var(--col-asset);">
        <div class="kpi-label">전월 대비 수입증감 (${prev.m}월 → ${m}월)</div>
        <div class="kpi-val-row">
          <div class="kpi-val ${incDelta.cls}">${incDelta.amountText}원</div>
          <div class="kpi-sub ${incDelta.cls}">${incDelta.pctText}</div>
        </div>
      </div>
      <div class="kpi-card" style="--kpi-accent: var(--col-purple);">
        <div class="kpi-label">${y}년 누적(YTD) 수입 (1~${m}월)</div>
        <div class="kpi-val-row">
          <div class="kpi-val" style="color:var(--col-purple);">${fmtCompact(ytdTotal)}원</div>
          <div class="kpi-sub">월평균 ${fmtCompact(avgMonthlyInc)}원 · 현금 ${fmtCompact(ytdCash)}</div>
        </div>
      </div>
    </div>

    <div class="exp-toolbar">
      <div class="exp-toolbar-note">■ 수입 대분류 → 중분류별 <strong>전월 · 당월 · 올해 누적(YTD)</strong> 수입 분석</div>
      <div class="exp-toolbar-btns">
        <button type="button" class="btn-mini accent" id="jumpPayrollInputBtn">+ 급여명세서 입력</button>
        <button type="button" class="btn-mini" id="expandAllIncBtn">전체 펼치기</button>
        <button type="button" class="btn-mini" id="collapseAllIncBtn">전체 접기</button>
      </div>
    </div>

    <div class="inc-col-header">
      <div>수입 대분류 / 중분류</div>
      <div class="num-col prev">전월 (${prev.m}월)</div>
      <div class="num-col cur-col">당월 (${m}월)</div>
      <div class="num-col">누적 (1~${m}월)</div>
    </div>

    ${catBlocksHtml}

    <div class="grand-total-bar">
      <div style="font-size:13px; font-weight:800;">전체 수입 합계</div>
      <div class="num-cell prev">${fmtNum(grandPrev)}원</div>
      <div class="num-cell cur" style="color:var(--col-income);">${fmtNum(grandCur)}원</div>
      <div class="num-cell next">${fmtNum(grandYtd)}원</div>
    </div>
  `;

  document.querySelectorAll('#expenseAnalysisContainer .inc-inst-header').forEach(hdr => {
    hdr.addEventListener('click', () => hdr.parentElement.classList.toggle('collapsed'));
  });
  document.querySelectorAll('#expenseAnalysisContainer [data-inc-lease-confirm]').forEach(btn => {
    btn.addEventListener('click', () => {
      const res = confirmLeaseRentCollection(btn.dataset.incLeaseConfirm, btn.dataset.incLeaseKey);
      if (res && res.ok) {
        renderAll();
        showToast(`임대료 ${fmtNum(res.totalCollect)}원 수납이 수입에 반영되었습니다.${res.vat > 0 ? ` (VAT ${fmtNum(res.vat)}원 포함)` : ''}`);
      } else {
        showToast((res && res.error) || '수납 처리에 실패했습니다.');
      }
    });
  });
  const jumpLeaseBtn = document.getElementById('jumpReLeaseFromIncBtn');
  if (jumpLeaseBtn) {
    jumpLeaseBtn.addEventListener('click', () => {
      const invNav = document.querySelector('.nav-btn[data-tab="invest"]');
      if (invNav) invNav.click();
      if (typeof openAssetDetailModal === 'function') openAssetDetailModal('ast_re');
    });
  }

  const jumpBtn = document.getElementById('jumpPayrollInputBtn');
  if (jumpBtn) {
    jumpBtn.addEventListener('click', () => {
      const inputNav = document.querySelector('.nav-btn[data-tab="input"]');
      if (inputNav) inputNav.click();
      const incTypeBtn = document.querySelector('.input-type-btn[data-input-type="income"]');
      if (incTypeBtn) incTypeBtn.click();
      setIncomeInputSubMode('payroll');
    });
  }
  const expAll = document.getElementById('expandAllIncBtn'), colAll = document.getElementById('collapseAllIncBtn');
  if (expAll) expAll.addEventListener('click', () => document.querySelectorAll('#expenseAnalysisContainer .inst-block').forEach(b => b.classList.remove('collapsed')));
  if (colAll) colAll.addEventListener('click', () => document.querySelectorAll('#expenseAnalysisContainer .inst-block').forEach(b => b.classList.add('collapsed')));
}

const taxCardCollapsedSet = new Set();
let taxSettlementDetailOpen = false;
let taxSalaryHistoryOpen = false;
let taxSalaryEditYear = null;
let lastTaxSalaryBaseYear = null;

function getSalaryHistoryMap() {
  if (typeof ensureSalaryHistory === 'function') return ensureSalaryHistory(state);
  if (!state.salaryHistory || typeof state.salaryHistory !== 'object') state.salaryHistory = {};
  return state.salaryHistory;
}

function fmtSalPctClean(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return '';
  return String(Number(n.toFixed(2)));
}

function parseOptionalPctInput(raw) {
  const s = String(raw ?? '').trim().replace(/%/g, '');
  if (s === '' || s === '-' || s === '+') return null;
  const n = Number(s);
  if (!Number.isFinite(n)) return null;
  return Math.max(-99, Math.min(1000, Number(n.toFixed(2))));
}

function persistStateNow() {
  try {
    if (typeof flushSaveState === 'function') {
      flushSaveState({ forceToast: false });
    } else if (typeof saveState === 'function') {
      saveState();
    }
  } catch (e) {
    if (typeof saveState === 'function') saveState();
  }
}

function calcSalaryYearMetrics(entry, prevEntry = null) {
  let cs = Math.max(0, Math.round(Number(entry && entry.contractSalary) || 0));
  const rawN = Number(entry && entry.divN);
  const divN = (Number.isFinite(rawN) && rawN >= 1 && rawN <= 24) ? rawN : 12;
  const status = (entry && entry.status === 'pending') ? 'pending' : 'confirmed';
  const expectedRaisePct = parseOptionalPctInput(entry && entry.expectedRaisePct);
  const bonusPct = Math.max(0, Number(entry && entry.bonusPct) || 0);
  const manualBonus = Math.max(0, Math.round(Number(entry && entry.bonusAmount) || 0));
  const retroMonths = Math.max(0, Math.min(12, Math.round(Number(entry && entry.retroMonths) || 0)));

  const prevCs = Math.max(0, Math.round(Number(prevEntry && prevEntry.contractSalary) || 0));
  const prevRawN = Number(prevEntry && prevEntry.divN);
  const prevDivN = (Number.isFinite(prevRawN) && prevRawN >= 1 && prevRawN <= 24) ? prevRawN : 12;
  const prevBaseUnit = (prevCs > 0 && prevDivN > 0) ? Math.round(prevCs / prevDivN) : 0;

  // v37.66: 협상전 상태에서 계약연봉이 비어 있고 예상 상승률만 있으면 전년 계약연봉 기준 자동 예상
  const isSimulatedFromExp = (status === 'pending' && !(cs > 0) && prevCs > 0 && expectedRaisePct !== null);
  if (isSimulatedFromExp) {
    cs = Math.max(0, Math.round(prevCs * (1 + expectedRaisePct / 100)));
  }

  const baseUnit = (cs > 0 && divN > 0) ? Math.round(cs / divN) : 0;

  // v37.64: 4월 성과금 월 기본급 기준 = 전년도 계약연봉의 1/n 기본급 (전년 미입력 시 당해 기본급 임시 폴백)
  const bonusBaseSource = prevBaseUnit > 0 ? 'prev' : (baseUnit > 0 ? 'current_fallback' : 'none');
  const bonusBaseUnit = prevBaseUnit > 0 ? prevBaseUnit : baseUnit;
  const autoBonusAmt = (bonusBaseUnit > 0 && bonusPct > 0) ? Math.round(bonusBaseUnit * (bonusPct / 100)) : 0;
  const bonusAmt = manualBonus > 0 ? manualBonus : autoBonusAmt;
  const totalPlannedComp = cs + bonusAmt;

  const raiseAmt = (prevCs > 0 && cs > 0) ? (cs - prevCs) : null;
  const raisePct = (prevCs > 0 && cs > 0) ? ((cs - prevCs) / prevCs) * 100 : null;
  const monthlyDiff = (prevBaseUnit > 0 && baseUnit > 0) ? (baseUnit - prevBaseUnit) : null;
  const estRetroAmt = (monthlyDiff !== null && retroMonths > 0) ? (monthlyDiff * retroMonths) : 0;

  return {
    hasContract: cs > 0,
    isSimulatedFromExp,
    contractSalary: cs,
    divN,
    status,
    expectedRaisePct,
    bonusPct,
    manualBonus,
    bonusBaseSource,
    bonusBaseUnit,
    autoBonusAmt,
    bonusAmt,
    baseUnit,
    totalPlannedComp,
    retroMonths,
    memo: String((entry && entry.memo) || '').trim(),
    prevCs,
    prevDivN,
    prevBaseUnit,
    raiseAmt,
    raisePct,
    monthlyDiff,
    estRetroAmt
  };
}

function getPayrollStatsByYear(primaryUser) {
  const byY = {};
  (state.payrollRecords || []).forEach(p => {
    if (!p || !isUserSelected(p.user || primaryUser)) return;
    const yStr = String(p.payYM || p.payDate || '').slice(0, 4);
    if (!/^\d{4}$/.test(yStr)) return;
    if (!byY[yStr]) byY[yStr] = { gross: 0, taxable: 0, nonTaxable: 0, net: 0, months: new Set() };
    const b = byY[yStr];
    b.gross += Number(p.grossPay) || 0;
    b.taxable += Number(p.taxablePay) || 0;
    b.nonTaxable += Number(p.nonTaxablePay) || 0;
    b.net += Number(p.netPay) || 0;
    const mo = Number(String(p.payYM || p.payDate || '').slice(5, 7));
    if (mo >= 1 && mo <= 12) b.months.add(mo);
  });
  return byY;
}

// v37.93: 연말정산 항목별 전년 실적 기준 시뮬레이션 상태 (메모리 전용 · 실데이터 미변경)
const taxPrevYearSimState = {
  card: false,
  housing: false,
  other: false,
  special: false,
  pension: false,
  payroll: false
};

function collectYearEndTaxExpenseBuckets(targetYear, maxMonth, refAnnualSalary, primaryUser) {
  const yPrefix = `${targetYear}-`;
  const cutoffYM = ymKey(targetYear, maxMonth);
  let creditSpend = 0, debitSpend = 0, cashSpend = 0;
  let cultureSpend = 0, transitSpend = 0, marketSpend = 0, taxExcludedSpend = 0;
  let insuranceSpend = 0, medicalSpend = 0, educationSpend = 0, donationSpend = 0, rentSpend = 0;

  const applyTaxDelta = (cls, delta) => {
    if (!delta) return;
    if (cls.cardBucket === 'credit') creditSpend += delta;
    else if (cls.cardBucket === 'debit') debitSpend += delta;
    else if (cls.cardBucket === 'cash') cashSpend += delta;
    else if (cls.cardBucket === 'culture') cultureSpend += delta;
    else if (cls.cardBucket === 'transit') transitSpend += delta;
    else if (cls.cardBucket === 'market') marketSpend += delta;
    else taxExcludedSpend += delta;

    (cls.specialCredits || []).forEach(sk => {
      if (sk === 'insurance') insuranceSpend += delta;
      else if (sk === 'medical') medicalSpend += delta;
      else if (sk === 'education') educationSpend += delta;
      else if (sk === 'donation') donationSpend += delta;
      else if (sk === 'rent') rentSpend += delta;
    });
  };

  const taxCutoffIso = (typeof getActiveCutoffDateISO === 'function' && Number(targetYear) === Number(state.currentYear) && Number(maxMonth) === Number(state.currentMonth))
    ? getActiveCutoffDateISO()
    : `${targetYear}-${pad2(maxMonth)}-31`;
  (state.expenseTransactions || []).forEach(tx => {
    if (tx.isVoucherCharge) return;
    if (!isUserSelected(tx.user || primaryUser)) return;
    const tDate = tx.date || '';
    const inPayWindow = tDate.startsWith(yPrefix) && tDate <= taxCutoffIso;
    const cInfo = typeof getExpenseCancellationInfo === 'function' ? getExpenseCancellationInfo(tx) : { isCancelled: false };
    const cDate = cInfo.cancelDate || (cInfo.cancelYM ? `${cInfo.cancelYM}-01` : '');
    const inCancelWindow = cInfo.isCancelled && cDate && cDate.startsWith(yPrefix) && cDate <= taxCutoffIso;
    if (!inPayWindow && !inCancelWindow) return;

    const amt = Number(tx.netAmount) || 0;
    const cls = typeof classifyExpenseForYearEndTax === 'function'
      ? classifyExpenseForYearEndTax(tx, refAnnualSalary)
      : { cardBucket: tx.includeTax === false ? 'excluded' : (tx.payType === '신용카드' ? 'credit' : 'debit'), specialCredits: [] };

    if (inPayWindow && amt > 0) applyTaxDelta(cls, amt);
    if (inCancelWindow && cInfo.cancelAmount > 0) applyTaxDelta(cls, -cInfo.cancelAmount);
  });

  return {
    creditSpend: Math.max(0, creditSpend),
    debitSpend: Math.max(0, debitSpend),
    cashSpend: Math.max(0, cashSpend),
    cultureSpend: Math.max(0, cultureSpend),
    transitSpend: Math.max(0, transitSpend),
    marketSpend: Math.max(0, marketSpend),
    taxExcludedSpend: Math.max(0, taxExcludedSpend),
    insuranceSpend: Math.max(0, insuranceSpend),
    medicalSpend: Math.max(0, medicalSpend),
    educationSpend: Math.max(0, educationSpend),
    donationSpend: Math.max(0, donationSpend),
    rentSpend: Math.max(0, rentSpend)
  };
}

function calcPensionTaxSummaryForYear(penGroup, targetYear) {
  if (Number(targetYear) === Number(state.currentYear)) {
    return calcPensionTaxSummary(penGroup);
  }
  const yNum = Number(targetYear);
  const metaMap = (penGroup && penGroup.accountMeta) || {};
  const excludedKeys = new Set();
  const pensionKeys = new Set();
  Object.entries(metaMap).forEach(([k, info]) => {
    pensionKeys.add(k);
    if (info && info.includeTaxCredit === false) excludedKeys.add(k);
  });
  (state.accountHierarchy || []).forEach(inst => {
    if (!inst || inst.isCardCompany) return;
    (inst.products || []).forEach(prod => {
      const pTags = (prod.hashtags || []).join(' ');
      const isPenProd = /연금|IRP/i.test(`${prod.name || ''} ${pTags}`);
      (prod.accounts || []).forEach(acc => {
        const k = `${inst.name}|${acc.name}`;
        if (isPenProd || /연금|IRP/i.test(acc.name || '')) {
          pensionKeys.add(k);
          if (acc.includeTaxCredit === false) excludedKeys.add(k);
        }
      });
    });
  });

  const ytdByAcct = {};
  (state.secTransactions || []).forEach(tx => {
    if (!tx || !tx.date) return;
    if (Number(tx.date.slice(0, 4)) !== yNum) return;
    const k = `${(tx.institution || '').trim()}|${(tx.account || '').trim()}`;
    const isPen = pensionKeys.has(k) || /연금저축|IRP/i.test(k);
    if (!isPen || excludedKeys.has(k)) return;
    const amt = Number(tx.amount) || 0;
    if (!(amt > 0)) return;
    if (tx.txType === 'deposit') {
      ytdByAcct[k] = (ytdByAcct[k] || 0) + amt;
    } else if (tx.txType === 'withdraw' && !(typeof isPensionPayoutTx === 'function' && isPensionPayoutTx(tx))) {
      ytdByAcct[k] = Math.max(0, (ytdByAcct[k] || 0) - amt);
    }
  });

  let totalYtd = 0, savYtd = 0, irpYtd = 0;
  Object.entries(ytdByAcct).forEach(([k, val]) => {
    const v = Math.max(0, Math.round(val));
    totalYtd += v;
    if (k.includes('연금저축')) savYtd += v;
    else if (/IRP/i.test(k)) irpYtd += v;
  });
  const totalTaxLimit = 9000000;
  return {
    totalTaxLimit,
    totalYtd,
    savYtd,
    irpYtd,
    savRem: Math.max(0, 6000000 - savYtd),
    totalRem: Math.max(0, totalTaxLimit - totalYtd)
  };
}

function aggregatePayrollForTaxYear(targetYear, maxMonth, primaryUser) {
  const yPrefix = `${targetYear}-`;
  const cutoffYM = ymKey(targetYear, maxMonth);
  const payCutoffIso = (typeof getActiveCutoffDateISO === 'function' && Number(targetYear) === Number(state.currentYear) && Number(maxMonth) === Number(state.currentMonth))
    ? getActiveCutoffDateISO()
    : `${targetYear}-${pad2(maxMonth)}-31`;
  const recs = (state.payrollRecords || []).filter(p =>
    (p.payYM || '').startsWith(yPrefix) && (p.payYM || '') <= cutoffYM && (!p.payDate || p.payDate <= payCutoffIso) && isUserSelected(p.user || primaryUser)
  );
  let ytdTaxablePay = 0, ytdNonTaxablePay = 0, ytdGrossPay = 0;
  const ytdDed = { incomeTax: 0, localIncomeTax: 0, nationalPension: 0, healthInsurance: 0, longTermCare: 0, employmentInsurance: 0, other: 0 };
  const filledMonths = new Set();
  recs.forEach(p => {
    filledMonths.add(Number((p.payYM || '').slice(5, 7)));
    ytdTaxablePay += Number(p.taxablePay) || 0;
    ytdNonTaxablePay += Number(p.nonTaxablePay) || 0;
    ytdGrossPay += Number(p.grossPay) || 0;
    const d = p.deductions || {};
    const oth = (p.otherDeductions || []).reduce((s, o) => s + (Number(o.amount) || 0), 0);
    ytdDed.incomeTax += Number(d.incomeTax) || 0;
    ytdDed.localIncomeTax += Number(d.localIncomeTax) || 0;
    ytdDed.nationalPension += Number(d.nationalPension) || 0;
    ytdDed.healthInsurance += Number(d.healthInsurance) || 0;
    ytdDed.longTermCare += Number(d.longTermCare) || 0;
    ytdDed.employmentInsurance += Number(d.employmentInsurance) || 0;
    ytdDed.other += oth;
  });
  const ytdPayrollNps = ytdDed.nationalPension;
  let ytdVolNps = 0, volNpsCount = 0;
  (state.nationalPensionVoluntary || []).forEach(v => {
    if (!v) return;
    const amt = Math.round(Number(v.amount) || 0);
    if (!(amt > 0)) return;
    const vDate = String(v.date || '');
    if (!vDate.startsWith(yPrefix) || vDate > payCutoffIso) return;
    if (!isUserSelected(v.user || primaryUser)) return;
    ytdVolNps += amt;
    volNpsCount += 1;
  });
  ytdDed.nationalPension += ytdVolNps;
  const ytdPrepaidTax = ytdDed.incomeTax + ytdDed.localIncomeTax;
  const ytdSocialIns = ytdDed.nationalPension + ytdDed.healthInsurance + ytdDed.longTermCare + ytdDed.employmentInsurance;
  return { recs, ytdTaxablePay, ytdNonTaxablePay, ytdGrossPay, ytdDed, filledMonths, ytdPayrollNps, ytdVolNps, volNpsCount, ytdPrepaidTax, ytdSocialIns };
}

// v37.92: 인적공제 (기본공제 · 추가공제 · 자녀세액공제) 연도별 계산기
function computePersonalDeductionForYear(year) {
  const yKey = String(year || state.currentYear || new Date().getFullYear());
  const allMap = (state.taxExtraInputs && typeof state.taxExtraInputs === 'object') ? state.taxExtraInputs : {};
  let src = allMap[yKey];
  if (!src || !src.personalConfigured) {
    // 직전 설정된 연도의 인적공제를 자동 승계 (매년 반복 입력 방지)
    const prevKeys = Object.keys(allMap)
      .filter(k => k < yKey && allMap[k] && allMap[k].personalConfigured)
      .sort()
      .reverse();
    if (prevKeys.length) src = allMap[prevKeys[0]];
  }
  const d = src || {};
  const spouse = !!d.personalSpouse;
  const parents = Math.max(0, Math.min(10, Math.floor(Number(d.personalParents) || 0)));
  const children = Math.max(0, Math.min(10, Math.floor(Number(d.personalChildren) || 0)));
  const others = Math.max(0, Math.min(10, Math.floor(Number(d.personalOthers) || 0)));
  const senior = Math.max(0, Math.min(10, Math.floor(Number(d.personalSenior) || 0)));
  const disabled = Math.max(0, Math.min(10, Math.floor(Number(d.personalDisabled) || 0)));
  const singleParent = !!d.personalSingleParent;
  const woman = !singleParent && !!d.personalWoman;
  const childCreditCount = Math.max(0, Math.min(10, Math.floor(Number(d.childCreditCount) || 0)));

  const totalPersons = 1 + (spouse ? 1 : 0) + parents + children + others;
  const basicDed = totalPersons * 1500000;
  const seniorDed = senior * 1000000;
  const disabledDed = disabled * 2000000;
  const statusDed = singleParent ? 1000000 : (woman ? 500000 : 0);
  const addDed = seniorDed + disabledDed + statusDed;
  const totalIncomeDed = basicDed + addDed;

  // 자녀 세액공제 (2025년 개정 세법 기준: 1명 25만, 2명 55만, 3명 이상 55만 + 초과 1인당 40만)
  let childCredit = 0;
  if (childCreditCount === 1) childCredit = 250000;
  else if (childCreditCount === 2) childCredit = 550000;
  else if (childCreditCount >= 3) childCredit = 550000 + (childCreditCount - 2) * 400000;

  return {
    spouse, parents, children, others, senior, disabled, singleParent, woman, childCreditCount,
    totalPersons, basicDed, seniorDed, disabledDed, statusDed, addDed, totalIncomeDed, childCredit
  };
}

// v37.32: 현상황 기준 연말정산 결정세액 및 예상 추가납부(+)/환급(-) 모의계산 엔진 (2024~2027 소득세법 기준)
function estimateYearEndSettlement({
  salary = 0,
  monthCnt = 0,
  personalDed = 1500000,
  childCredit = 0,
  natPen = 0,
  natPenVol = 0,
  healthEmp = 0,
  housingDed = 0,
  cardDed = 0,
  addDed = 0,
  otherDed = 0,
  specialCredit = 0,
  penYtd = 0,
  prepaidTax = 0
}) {
  const S = Math.max(0, Math.round(Number(salary) || 0));
  const mCnt = Math.max(0, Math.min(12, Math.round(Number(monthCnt) || 0)));
  const isAnnualized = mCnt > 0 && mCnt < 12;
  const scale = isAnnualized ? (12 / mCnt) : 1;

  // 1) 근로소득공제 (소득세법 제47조, 상한 2,000만원)
  let rawEarnedDed = 0;
  if (S <= 5000000) rawEarnedDed = S * 0.70;
  else if (S <= 15000000) rawEarnedDed = 3500000 + (S - 5000000) * 0.40;
  else if (S <= 45000000) rawEarnedDed = 7500000 + (S - 15000000) * 0.15;
  else if (S <= 100000000) rawEarnedDed = 12000000 + (S - 45000000) * 0.05;
  else rawEarnedDed = 14750000 + (S - 100000000) * 0.02;
  const earnedIncomeDed = Math.min(20000000, Math.floor(rawEarnedDed));
  const earnedIncomeAmt = Math.max(0, S - earnedIncomeDed);

  // 2) 소득공제 (인적공제(기본+추가) + 4대보험(미달월 연환산) + 주택 + 카드 + 기타)
  const personalDedAmt = Math.max(1500000, Math.round(Number(personalDed) || 1500000));
  const childCreditAmt = Math.max(0, Math.round(Number(childCredit) || 0));
  const simNatPen = Math.round((Number(natPen) || 0) * scale) + Math.max(0, Math.round(Number(natPenVol) || 0));
  const simHealthEmp = Math.round((Number(healthEmp) || 0) * scale);
  const simPrepaidTax = Math.round((Number(prepaidTax) || 0) * scale);
  const cardTotalDed = Math.max(0, Math.round((Number(cardDed) || 0) + (Number(addDed) || 0)));
  const houseTotalDed = Math.max(0, Math.round(Number(housingDed) || 0));
  const otherTotalDed = Math.max(0, Math.round(Number(otherDed) || 0));

  // 종합소득세율표 (2023~2026 현행)
  const calcProgressiveTax = (tb) => {
    if (tb <= 0) return { tax: 0, ratePct: 6 };
    if (tb <= 14000000) return { tax: Math.round(tb * 0.06), ratePct: 6 };
    if (tb <= 50000000) return { tax: Math.round(tb * 0.15 - 1260000), ratePct: 15 };
    if (tb <= 88000000) return { tax: Math.round(tb * 0.24 - 5760000), ratePct: 24 };
    if (tb <= 150000000) return { tax: Math.round(tb * 0.35 - 15440000), ratePct: 35 };
    if (tb <= 300000000) return { tax: Math.round(tb * 0.38 - 19940000), ratePct: 38 };
    if (tb <= 500000000) return { tax: Math.round(tb * 0.40 - 25940000), ratePct: 40 };
    if (tb <= 1000000000) return { tax: Math.round(tb * 0.42 - 35940000), ratePct: 42 };
    return { tax: Math.round(tb * 0.45 - 65940000), ratePct: 45 };
  };

  // 근로소득세액공제 (소득세법 제59조)
  const calcEarnedTaxCredit = (calcTax) => {
    const raw = calcTax <= 1300000 ? calcTax * 0.55 : (715000 + (calcTax - 1300000) * 0.30);
    let lim = 740000;
    if (S <= 33000000) lim = 740000;
    else if (S <= 70000000) lim = Math.max(660000, 740000 - (S - 33000000) * 0.008);
    else if (S <= 120000000) lim = Math.max(500000, 660000 - (S - 70000000) * 0.5);
    else lim = Math.max(200000, 500000 - (S - 120000000) * 0.5);
    return Math.round(Math.min(raw, lim));
  };

  // 연금계좌 세액공제 (국세 기준 15% / 12% — 지방소득세 10%는 결정세액 단계에서 일괄 가산해 이중차감 방지)
  const penNatRate = S <= 55000000 ? 0.15 : 0.12;
  const penNatCredit = Math.round(Math.min(Math.max(0, Number(penYtd) || 0), 9000000) * penNatRate);
  const specCreditAmt = Math.max(0, Math.round(Number(specialCredit) || 0));

  // Option A: 특별소득공제(건보·고용·주택자금) + 특별세액공제/월세 적용
  const incDedA = personalDedAmt + simNatPen + simHealthEmp + houseTotalDed + cardTotalDed + otherTotalDed;
  const taxBaseA = Math.max(0, earnedIncomeAmt - incDedA);
  const progA = calcProgressiveTax(taxBaseA);
  const etcA = calcEarnedTaxCredit(progA.tax);
  const totalCreditA = etcA + childCreditAmt + specCreditAmt + penNatCredit;
  const decidedNatA = Math.max(0, Math.floor((progA.tax - totalCreditA) / 10) * 10);

  // Option B: 표준세액공제 13만원 적용 (특별소득공제·특별세액공제·월세 미적용 · 자녀세액공제는 적용)
  const incDedB = personalDedAmt + simNatPen + cardTotalDed + otherTotalDed;
  const taxBaseB = Math.max(0, earnedIncomeAmt - incDedB);
  const progB = calcProgressiveTax(taxBaseB);
  const etcB = calcEarnedTaxCredit(progB.tax);
  const totalCreditB = etcB + childCreditAmt + 130000 + penNatCredit;
  const decidedNatB = Math.max(0, Math.floor((progB.tax - totalCreditB) / 10) * 10);

  const usedStandardCredit = decidedNatB < decidedNatA;
  const incomeDedTotal = usedStandardCredit ? incDedB : incDedA;
  const taxBase = usedStandardCredit ? taxBaseB : taxBaseA;
  const calcTax = usedStandardCredit ? progB.tax : progA.tax;
  const marginalRatePct = usedStandardCredit ? progB.ratePct : progA.ratePct;
  const earnedTaxCredit = usedStandardCredit ? etcB : etcA;
  const totalTaxCredit = usedStandardCredit ? totalCreditB : totalCreditA;
  const decidedNatTax = usedStandardCredit ? decidedNatB : decidedNatA;
  const decidedLocalTax = Math.floor((decidedNatTax * 0.1) / 10) * 10;
  const decidedTotalTax = decidedNatTax + decidedLocalTax;
  const settlementDiff = decidedTotalTax - simPrepaidTax; // + 추가납부, - 환급

  return {
    salary: S,
    monthCnt: mCnt,
    isAnnualized,
    earnedIncomeDed,
    earnedIncomeAmt,
    personalDed: personalDedAmt,
    childCreditAmt,
    simNatPen,
    simHealthEmp: usedStandardCredit ? 0 : simHealthEmp,
    houseTotalDed: usedStandardCredit ? 0 : houseTotalDed,
    cardTotalDed,
    otherTotalDed,
    incomeDedTotal,
    taxBase,
    calcTax,
    marginalRatePct,
    earnedTaxCredit,
    specialCreditApplied: usedStandardCredit ? 130000 : specCreditAmt,
    usedStandardCredit,
    penNatRatePct: Math.round(penNatRate * 100),
    penNatCredit,
    totalTaxCredit,
    decidedNatTax,
    decidedLocalTax,
    decidedTotalTax,
    simPrepaidTax,
    settlementDiff
  };
}

function renderTaxProgressSubAnalysis() {
  const { currentYear: y, currentMonth: m } = state;
  if (lastTaxSalaryBaseYear !== y) {
    lastTaxSalaryBaseYear = y;
    taxSalaryEditYear = y;
  }
  const curKey = ymKey(y, m);
  const yearPrefix = `${y}-`;
  const primaryUser = (state.users && state.users[0] && state.users[0].name) || '본인';
  const ufActive = isUserFilterActive();
  const ufSuffix = ufActive ? ` · ${getSelectedUsersLabel()}` : '';

  // 1) Payroll records in currentYear up to selected month
  const yearPayrolls = (state.payrollRecords || []).filter(p =>
    (p.payYM || '').startsWith(yearPrefix) && (p.payYM || '') <= curKey && isUserSelected(p.user || primaryUser)
  );
  const curMonthPayrolls = yearPayrolls.filter(p => p.payYM === curKey);

  let ytdTaxablePay = 0, ytdNonTaxablePay = 0, ytdGrossPay = 0;
  const ytdDed = { incomeTax: 0, localIncomeTax: 0, nationalPension: 0, healthInsurance: 0, longTermCare: 0, employmentInsurance: 0, other: 0 };
  const curDed = { incomeTax: 0, localIncomeTax: 0, nationalPension: 0, healthInsurance: 0, longTermCare: 0, employmentInsurance: 0, other: 0 };
  const filledMonths = new Set();

  yearPayrolls.forEach(p => {
    filledMonths.add(Number((p.payYM || '').slice(5, 7)));
    ytdTaxablePay += Number(p.taxablePay) || 0;
    ytdNonTaxablePay += Number(p.nonTaxablePay) || 0;
    ytdGrossPay += Number(p.grossPay) || 0;
    const d = p.deductions || {};
    const oth = (p.otherDeductions || []).reduce((s, o) => s + (Number(o.amount) || 0), 0);
    ytdDed.incomeTax += Number(d.incomeTax) || 0;
    ytdDed.localIncomeTax += Number(d.localIncomeTax) || 0;
    ytdDed.nationalPension += Number(d.nationalPension) || 0;
    ytdDed.healthInsurance += Number(d.healthInsurance) || 0;
    ytdDed.longTermCare += Number(d.longTermCare) || 0;
    ytdDed.employmentInsurance += Number(d.employmentInsurance) || 0;
    ytdDed.other += oth;
  });

  curMonthPayrolls.forEach(p => {
    const d = p.deductions || {};
    const oth = (p.otherDeductions || []).reduce((s, o) => s + (Number(o.amount) || 0), 0);
    curDed.incomeTax += Number(d.incomeTax) || 0;
    curDed.localIncomeTax += Number(d.localIncomeTax) || 0;
    curDed.nationalPension += Number(d.nationalPension) || 0;
    curDed.healthInsurance += Number(d.healthInsurance) || 0;
    curDed.longTermCare += Number(d.longTermCare) || 0;
    curDed.employmentInsurance += Number(d.employmentInsurance) || 0;
    curDed.other += oth;
  });

  // v37.50: 국민연금 임의·추납·지역가입 납입액 -> 납입연도 연금보험료 공제 100% 반영
  const ytdPayrollNps = ytdDed.nationalPension;
  let ytdVolNps = 0;
  let curVolNps = 0;
  let volNpsCount = 0;
  (state.nationalPensionVoluntary || []).forEach(v => {
    if (!v) return;
    const amt = Math.round(Number(v.amount) || 0);
    if (!(amt > 0)) return;
    const vYM = String(v.date || '').slice(0, 7);
    if (!vYM.startsWith(yearPrefix) || vYM > curKey) return;
    if (!isUserSelected(v.user || primaryUser)) return;
    ytdVolNps += amt;
    volNpsCount += 1;
    if (vYM === curKey) curVolNps += amt;
  });
  ytdDed.nationalPension += ytdVolNps;
  curDed.nationalPension += curVolNps;

  const ytdPrepaidTax = ytdDed.incomeTax + ytdDed.localIncomeTax;
  const ytdSocialIns = ytdDed.nationalPension + ytdDed.healthInsurance + ytdDed.longTermCare + ytdDed.employmentInsurance;

  // 1-B) Contract Salary & Bonus History for current year (v37.63)
  const salHistMap = getSalaryHistoryMap();
  const yStr = String(y);
  const prevYStr = String(y - 1);
  const curContractEntry = salHistMap[yStr] || null;
  const prevContractEntry = salHistMap[prevYStr] || null;
  const curContractM = calcSalaryYearMetrics(curContractEntry, prevContractEntry);
  const payrollByYear = getPayrollStatsByYear(primaryUser);

  // Estimate annual taxable salary for 25% card threshold & pension credit rate
  const monthCnt = filledMonths.size;
  let autoSalSource = 'estimate';
  let autoAnnualSalary = 60000000;
  if (monthCnt >= 12) {
    autoAnnualSalary = Math.round(ytdTaxablePay);
    autoSalSource = 'payroll12';
  } else if (curContractM.hasContract) {
    const estAnnualNonTax = monthCnt > 0 ? Math.round((ytdNonTaxablePay / monthCnt) * 12) : 0;
    const contractEstTaxable = Math.max(0, curContractM.totalPlannedComp - estAnnualNonTax);
    autoAnnualSalary = Math.max(Math.round(ytdTaxablePay), contractEstTaxable);
    autoSalSource = curContractM.bonusAmt > 0 ? 'contract_bonus' : 'contract';
  } else if (monthCnt > 0) {
    autoAnnualSalary = Math.round((ytdTaxablePay / monthCnt) * 12);
    autoSalSource = 'payroll_ann';
  } else {
    const wageCat = (state.categories.income || []).find(c => c.name === '근로소득');
    if (wageCat) {
      const curW = getFilteredCatValue('income', wageCat, y, m);
      if (curW > 0) autoAnnualSalary = Math.round(curW * 12 * 1.15);
    }
  }
  const refAnnualSalary = Number(state.annualSalaryOverride) > 0 ? Number(state.annualSalaryOverride) : autoAnnualSalary;

  // v37.93: 전년 실적 기준 시뮬레이션 플래그
  const prevY = y - 1;
  const simCard = !!taxPrevYearSimState.card;
  const simHousing = !!taxPrevYearSimState.housing;
  const simOther = !!taxPrevYearSimState.other;
  const simSpecial = !!taxPrevYearSimState.special;
  const simPension = !!taxPrevYearSimState.pension;
  const simPayroll = !!taxPrevYearSimState.payroll;
  const anyPrevSimOn = simCard || simHousing || simOther || simSpecial || simPension || simPayroll;
  const allPrevSimOn = simCard && simHousing && simOther && simSpecial && simPension && simPayroll;
  const simToggleBtnHtml = (simKey, isOn) => `<button type="button" class="btn-mini ${isOn ? 'accent' : ''}" data-tax-prev-sim="${simKey}" style="padding:2px 7px; font-size:10.5px;" title="${prevY}년(1~12월) 실적 기준으로 시뮬레이션">${isOn ? `${prevY} 예상 ON` : '전년예상'}</button>`;

  // 2) 2-Track Year-End Tax Classification (Track A: Card/Cash Income Deduction, Track B: Special Tax Credits)
  const curExpBuckets = collectYearEndTaxExpenseBuckets(y, m, refAnnualSalary, primaryUser);
  const prevExpBuckets = (simCard || simSpecial)
    ? collectYearEndTaxExpenseBuckets(prevY, 12, refAnnualSalary, primaryUser)
    : null;
  const cardB = simCard ? prevExpBuckets : curExpBuckets;
  const specB = simSpecial ? prevExpBuckets : curExpBuckets;

  const creditSpend = cardB.creditSpend;
  const debitSpend = cardB.debitSpend;
  const cashSpend = cardB.cashSpend;
  const cultureSpend = cardB.cultureSpend;
  const transitSpend = cardB.transitSpend;
  const marketSpend = cardB.marketSpend;
  const taxExcludedSpend = cardB.taxExcludedSpend;
  const insuranceSpend = specB.insuranceSpend;
  const medicalSpend = specB.medicalSpend;
  const educationSpend = specB.educationSpend;
  const donationSpend = specB.donationSpend;
  const rentSpend = specB.rentSpend;

  const checkCashSpend = debitSpend + cashSpend;
  const totalTaxSpend = creditSpend + checkCashSpend + cultureSpend + transitSpend + marketSpend;
  const threshold25 = Math.round(refAnnualSalary * 0.25);
  const thresholdPct = threshold25 > 0 ? Math.min(100, (totalTaxSpend / threshold25) * 100) : 0;

  // Legal 25% threshold consumption order (lowest rate first: credit 15% -> debit/cash 30% -> culture 30% -> transit 40% -> market 40%)
  let remT = threshold25;
  const consumeThresh = (v) => { const used = Math.min(v, remT); remT = Math.max(0, remT - used); return Math.max(0, v - used); };
  const creditExcess  = consumeThresh(creditSpend);
  const checkExcess   = consumeThresh(checkCashSpend);
  const cultureExcess = consumeThresh(cultureSpend);
  const transitExcess = consumeThresh(transitSpend);
  const marketExcess  = consumeThresh(marketSpend);

  const rawCardDed = Math.round(creditExcess * 0.15 + checkExcess * 0.30);
  const cardDedLimit = refAnnualSalary <= 70000000 ? 3000000 : 2500000;
  const estCardDed = Math.min(rawCardDed, cardDedLimit);
  const cardDedPct = cardDedLimit > 0 ? Math.min(100, (estCardDed / cardDedLimit) * 100) : 0;

  const rawAddDed = Math.round(cultureExcess * 0.30 + transitExcess * 0.40 + marketExcess * 0.40);
  const addDedLimit = refAnnualSalary <= 70000000 ? 3000000 : 2000000;
  const estAddDed = Math.min(rawAddDed, addDedLimit);
  const addDedPct = addDedLimit > 0 ? Math.min(100, (estAddDed / addDedLimit) * 100) : 0;

  // Track B: Special Tax Credits (보험료 · 의료비 · 교육비 · 기부금 · 월세)
  const insLimit = 1000000;
  const insPct = Math.min(100, (insuranceSpend / insLimit) * 100);
  const estInsCredit = Math.round(Math.min(insuranceSpend, insLimit) * 0.12);

  const medThresh3 = Math.round(refAnnualSalary * 0.03);
  const medPct = medThresh3 > 0 ? Math.min(100, (medicalSpend / medThresh3) * 100) : 0;
  const medExcess = Math.max(0, medicalSpend - medThresh3);
  const estMedCredit = Math.round(medExcess * 0.15);
  const estEduCredit = Math.round(educationSpend * 0.15);
  const estDonCredit = donationSpend > 10000000
    ? Math.round(10000000 * 0.15 + (donationSpend - 10000000) * 0.30)
    : Math.round(donationSpend * 0.15);
  const rentRate = refAnnualSalary <= 55000000 ? 0.17 : (refAnnualSalary <= 80000000 ? 0.15 : 0);
  const estRentCredit = Math.round(Math.min(rentSpend, 10000000) * rentRate);
  const totalSpecialCredit = estInsCredit + estMedCredit + estEduCredit + estDonCredit + estRentCredit;

  // 2-B) Housing & Other Income Deductions (주택자금 소득공제 · 그 밖의 소득공제)
  const extraDed = typeof computeHousingAndOtherDeductions === 'function'
    ? computeHousingAndOtherDeductions(y, m, refAnnualSalary, ufActive ? isUserSelected : null)
    : {
        housing: { autoHousingSaving: 0, autoJeonseRepay: 0, autoMortgageInterest: 0, isManualSaving: false, isManualJeonse: false, isManualMortgage: false, housingSavingPaid: 0, housingSavingBaseCap: 3000000, isHousingSavingEligible: true, housingSavingDed: 0, jeonseRepayPaid: 0, jeonseDed: 0, savingAndJeonseCap: 4000000, combinedSavingJeonseDed: 0, mortgageInterestPaid: 0, mortgageLimit: 20000000, mortgageDed: 0, totalDed: 0 },
        other: { yellowPaid: 0, yellowLimit: 4000000, yellowDed: 0, longTermFundPaid: 0, longTermFundCap: 6000000, longTermFundDed: 0, venturePaid: 0, ventureCap: 30000000, ventureDed: 0, otherPaid: 0, otherDed: 0, totalDed: 0 }
      };
  const prevExtraDed = (simHousing || simOther) && typeof computeHousingAndOtherDeductions === 'function'
    ? computeHousingAndOtherDeductions(prevY, 12, refAnnualSalary, ufActive ? isUserSelected : null)
    : null;
  const hDed = (simHousing && prevExtraDed) ? prevExtraDed.housing : extraDed.housing;
  const oDed = (simOther && prevExtraDed) ? prevExtraDed.other : extraDed.other;
  const hSavingPct = hDed.housingSavingBaseCap > 0 ? Math.min(100, (hDed.housingSavingPaid / hDed.housingSavingBaseCap) * 100) : 0;
  const hCombPct = hDed.savingAndJeonseCap > 0 ? Math.min(100, (hDed.combinedSavingJeonseDed / hDed.savingAndJeonseCap) * 100) : 0;
  const hMortPct = hDed.mortgageLimit > 0 ? Math.min(100, (hDed.mortgageInterestPaid / hDed.mortgageLimit) * 100) : 0;

  // 3) Pension Tax Credit (from ast_pen)
  const penGroup = (state.assetDetails || []).find(g => g.catId === 'ast_pen');
  const penTax = simPension ? calcPensionTaxSummaryForYear(penGroup, prevY) : calcPensionTaxSummary(penGroup);
  const creditRate = refAnnualSalary <= 55000000 ? 0.165 : 0.132;
  const creditRateLabel = refAnnualSalary <= 55000000 ? '16.5% (총급여 5,500만 이하)' : '13.2% (총급여 5,500만 초과)';
  const penSavPct = Math.min(100, (penTax.savYtd / 6000000) * 100);
  const penTotPct = Math.min(100, (penTax.totalYtd / 9000000) * 100);
  const estPenCredit = Math.round(Math.min(penTax.totalYtd, 9000000) * creditRate);

  // 3-B) Financial Income Comprehensive Taxation (금융소득종합과세 2,000만원 기준)
  const finTax = typeof computeFinancialIncomeTaxSummary === 'function'
    ? computeFinancialIncomeTaxSummary(y, m, ufActive ? isUserSelected : null)
    : { limit: 20000000, taxableTotal: 0, taxableGrossEst: 0, taxableSecDiv: 0, taxableSecInt: 0, taxableBankInt: 0, exemptTotal: 0, isaTotal: 0, pensionAcctTotal: 0, taxFreeDepTotal: 0, totalAll: 0, pct: 0, grossPct: 0, remaining: 20000000, grossRemaining: 20000000, isExceeded: false, isGrossExceeded: false };
  const finTaxBarPct = Math.min(100, finTax.grossPct);
  const finTaxTone = finTax.isGrossExceeded ? 'var(--col-expense)' : (finTax.grossPct >= 75 ? '#d97706' : 'var(--col-income)');
  const finTaxStatusPill = finTax.isGrossExceeded
    ? `기준 초과 (+${fmtCompact(finTax.taxableGrossEst - finTax.limit)}원)`
    : (finTax.grossPct >= 75 ? `주의 (${finTax.grossPct.toFixed(1)}%)` : `여유 (${finTax.grossPct.toFixed(1)}%)`);

  // 3-C) Private Pension Separate Taxation Tracker (사적연금 연 1,500만원 저율 분리과세 기준)
  const penIncTax = typeof computePensionIncomeTaxSummary === 'function'
    ? computePensionIncomeTaxSummary(y, m, ufActive ? isUserSelected : null)
    : { limit: 15000000, privateTaxable: 0, privateNonTaxable: 0, severancePrincipal: 0, exemptPrivateTotal: 0, publicPension: 0, totalAll: 0, pct: 0, remaining: 15000000, isExceeded: false };
  const penIncBarPct = Math.min(100, penIncTax.pct);
  const penIncTone = penIncTax.isExceeded ? 'var(--col-expense)' : (penIncTax.pct >= 75 ? '#d97706' : 'var(--col-income)');
  const penIncStatusPill = penIncTax.isExceeded
    ? `1,500만 초과 (+${fmtCompact(penIncTax.privateTaxable - penIncTax.limit)}원)`
    : (penIncTax.pct >= 75 ? `주의 (${penIncTax.pct.toFixed(1)}%)` : (penIncTax.totalAll > 0 ? `저율구간 (${penIncTax.pct.toFixed(1)}%)` : '수령 전 (0.0%)'));

  const monthCellsHtml = Array.from({ length: 12 }, (_, i) => {
    const mo = i + 1;
    const isFilled = filledMonths.has(mo);
    return `<div class="tax-month-cell ${isFilled ? 'filled' : ''}">${mo}월${isFilled ? ' ✓' : ''}</div>`;
  }).join('');

  // 3-C2) 인적공제 (기본·추가·자녀세액공제) 집계 (v37.92)
  const pDed = computePersonalDeductionForYear(y);

  // 3-C3) 급여 4대보험 · 기납부세액 전년 시뮬레이션 분기 (v37.93)
  const prevPayrollAgg = simPayroll ? aggregatePayrollForTaxYear(prevY, 12, primaryUser) : null;
  const effMonthCnt = simPayroll ? prevPayrollAgg.filledMonths.size : monthCnt;
  const effYtdDed = simPayroll ? prevPayrollAgg.ytdDed : ytdDed;
  const effYtdPayrollNps = simPayroll ? prevPayrollAgg.ytdPayrollNps : ytdPayrollNps;
  const effYtdVolNps = simPayroll ? prevPayrollAgg.ytdVolNps : ytdVolNps;
  const effVolNpsCount = simPayroll ? prevPayrollAgg.volNpsCount : volNpsCount;
  const effYtdPrepaidTax = simPayroll ? prevPayrollAgg.ytdPrepaidTax : ytdPrepaidTax;
  const effYtdSocialIns = simPayroll ? prevPayrollAgg.ytdSocialIns : ytdSocialIns;
  const effFilledMonths = simPayroll ? prevPayrollAgg.filledMonths : filledMonths;

  // 3-D) 현상황 기준 예상 추가납부(+) / 환급(-) 세액 실시간 계산 (v37.32)
  const settle = estimateYearEndSettlement({
    salary: refAnnualSalary,
    monthCnt: effMonthCnt,
    personalDed: pDed.totalIncomeDed,
    childCredit: pDed.childCredit,
    natPen: effYtdPayrollNps,
    natPenVol: effYtdVolNps,
    healthEmp: effYtdDed.healthInsurance + effYtdDed.longTermCare + effYtdDed.employmentInsurance,
    housingDed: hDed.totalDed,
    cardDed: estCardDed,
    addDed: estAddDed,
    otherDed: oDed.totalDed,
    specialCredit: totalSpecialCredit,
    penYtd: penTax.totalYtd,
    prepaidTax: effYtdPrepaidTax
  });
  const hasPayrollForSettle = effMonthCnt > 0;
  const settleAccent = !hasPayrollForSettle
    ? 'var(--text-muted)'
    : (settle.settlementDiff > 0 ? 'var(--col-expense)' : (settle.settlementDiff < 0 ? 'var(--col-income)' : 'var(--col-asset)'));
  const settleBadgeCls = !hasPayrollForSettle
    ? 'neutral'
    : (settle.settlementDiff > 0 ? 'pay' : (settle.settlementDiff < 0 ? 'refund' : 'neutral'));
  const settleBadgeTxt = !hasPayrollForSettle
    ? '급여 미등록'
    : (settle.settlementDiff > 0 ? '추가납부' : (settle.settlementDiff < 0 ? '환급 예상' : '차액 0원'));
  const settleMainText = !hasPayrollForSettle
    ? `결정세액 ${fmtNum(settle.decidedTotalTax)}원`
    : (settle.settlementDiff > 0
      ? `+${fmtNum(settle.settlementDiff)}원`
      : (settle.settlementDiff < 0 ? `-${fmtNum(Math.abs(settle.settlementDiff))}원` : '0원'));
  const settleModeTag = !hasPayrollForSettle
    ? (simPayroll ? `${prevY}년 급여 없음` : '급여명세서 등록 시 계산')
    : (simPayroll
      ? `${prevY}년 급여(${effMonthCnt}개월) 예상`
      : (effMonthCnt >= 12 ? '12개월 기준' : `${effMonthCnt}개월 연환산`));
  const salaryBasisLabel = Number(state.annualSalaryOverride) > 0
    ? '직접입력 적용중'
    : (autoSalSource === 'payroll12'
      ? '급여명세서 12개월 합계'
      : (autoSalSource === 'contract_bonus'
        ? `계약연봉+성과금(${curContractM.bonusPct > 0 ? `${curContractM.bonusPct}%` : '보정'}) 기준`
        : (autoSalSource === 'contract'
          ? '계약연봉 기준 (비과세 제외)'
          : (monthCnt > 0 ? `급여명세서 ${monthCnt}개월 연환산` : '근로소득 추정치'))));

  // Build Contract Salary Card & Expandable History Drawer HTML (v37.63)
  const editYearNum = (taxSalaryEditYear && /^\d{4}$/.test(String(taxSalaryEditYear))) ? Number(taxSalaryEditYear) : y;
  const editYStr = String(editYearNum);
  const editEntry = salHistMap[editYStr] || null;
  const editPrevEntry = salHistMap[String(editYearNum - 1)] || null;
  const editM = calcSalaryYearMetrics(editEntry, editPrevEntry);
  const editDivN = editEntry ? editM.divN : ((editPrevEntry && editPrevEntry.divN) || 12);
  const editStatus = editEntry ? editM.status : 'pending';

  const curExpTxt = curContractM.expectedRaisePct !== null
    ? `${curContractM.expectedRaisePct >= 0 ? '+' : ''}${fmtSalPctClean(curContractM.expectedRaisePct)}%`
    : '';
  const curStatusLabel = curContractM.status === 'confirmed'
    ? '확정'
    : (curExpTxt ? `협상전 · ${curExpTxt} 예상` : '협상전');
  const curStatusPillHtml = curContractM.hasContract
    ? `<button type="button" class="tax-contract-status-pill ${curContractM.status}" id="toggleCurContractStatusBtn" title="클릭하여 협상전(임시) / 확정 전환">${curStatusLabel}</button>`
    : '';
  let contractSubLeft = '';
  let contractSubRight = '';
  if (curContractM.hasContract) {
    const parts = [`1/${curContractM.divN} 기본급 ${fmtCompact(curContractM.baseUnit)}`];
    if (curContractM.bonusAmt > 0) {
      parts.push(`성과${curContractM.bonusPct > 0 ? ` ${curContractM.bonusPct}%` : ''} ${fmtCompact(curContractM.bonusAmt)}`);
    }
    if (curContractM.status === 'pending' && curContractM.retroMonths > 0 && curContractM.monthlyDiff !== null) {
      const mSgn = curContractM.estRetroAmt >= 0 ? '+' : '-';
      parts.push(`소급예상(${curContractM.retroMonths}개월) ${mSgn}${fmtCompact(Math.abs(curContractM.estRetroAmt))}`);
    }
    contractSubLeft = parts.join(' · ');
    if (curContractM.raisePct !== null) {
      const rSgn = curContractM.raiseAmt >= 0 ? '+' : '-';
      const rCol = curContractM.status === 'pending'
        ? '#d97706'
        : (curContractM.raiseAmt >= 0 ? 'var(--col-income)' : 'var(--col-expense)');
      if (curContractM.status === 'confirmed' && curContractM.expectedRaisePct !== null) {
        contractSubRight = `<span style="color:${rCol}; font-weight:800;" title="예상 상승률 ${curExpTxt} → 확정 ${rSgn}${Math.abs(curContractM.raisePct).toFixed(2)}%">예상 ${curExpTxt} → 확정 ${rSgn}${Math.abs(curContractM.raisePct).toFixed(1)}%</span>`;
      } else if (curContractM.status === 'pending') {
        contractSubRight = `<span style="color:${rCol}; font-weight:800;">예상 ${rSgn}${Math.abs(curContractM.raisePct).toFixed(1)}% (${rSgn}${fmtCompact(Math.abs(curContractM.raiseAmt))})</span>`;
      } else {
        contractSubRight = `<span style="color:${rCol}; font-weight:800;">전년비 ${rSgn}${Math.abs(curContractM.raisePct).toFixed(1)}% (${rSgn}${fmtCompact(Math.abs(curContractM.raiseAmt))})</span>`;
      }
    } else if (ytdGrossPay > 0) {
      const vsDiff = Math.round(ytdGrossPay - curContractM.contractSalary);
      const vSgn = vsDiff >= 0 ? '+' : '-';
      contractSubRight = `<span>명세서 ${vSgn}${fmtCompact(Math.abs(vsDiff))}</span>`;
    } else {
      contractSubRight = `<span>총보상 ${fmtCompact(curContractM.totalPlannedComp)}</span>`;
    }
  } else if (prevContractEntry && prevContractEntry.contractSalary > 0) {
    contractSubLeft = `전년(${y - 1}) ${fmtCompact(prevContractEntry.contractSalary)}원`;
    contractSubRight = `<button type="button" class="btn-mini" id="carryForwardContractBtn" style="padding:1.5px 6px; font-size:10px; color:var(--col-teal); border-color:var(--col-teal);">전년 이월(임시)</button>`;
  } else {
    contractSubLeft = '1/n 기본급 · 4월 성과금(x%) · 인상률 관리';
    contractSubRight = '';
  }

  // History table rows across all years in salaryHistory + payrollRecords
  const allHistYears = [...new Set([
    ...Object.keys(salHistMap),
    ...Object.keys(payrollByYear),
    yStr
  ])].filter(yk => /^\d{4}$/.test(yk)).sort((a, b) => b.localeCompare(a));

  const confirmedYearsAsc = Object.keys(salHistMap)
    .filter(yk => salHistMap[yk] && salHistMap[yk].contractSalary > 0)
    .sort((a, b) => a.localeCompare(b));
  let multiYearGrowthHtml = '';
  if (confirmedYearsAsc.length >= 2) {
    const fy = confirmedYearsAsc[0];
    const ly = confirmedYearsAsc[confirmedYearsAsc.length - 1];
    const fAmt = salHistMap[fy].contractSalary;
    const lAmt = salHistMap[ly].contractSalary;
    const span = Number(ly) - Number(fy);
    if (fAmt > 0 && lAmt > 0 && span > 0) {
      const totDiff = lAmt - fAmt;
      const totPct = (totDiff / fAmt) * 100;
      const cagr = (Math.pow(lAmt / fAmt, 1 / span) - 1) * 100;
      const gSgn = totDiff >= 0 ? '+' : '-';
      const gCol = totDiff >= 0 ? 'var(--col-income)' : 'var(--col-expense)';
      multiYearGrowthHtml = `<span style="font-size:11px; font-weight:800; color:${gCol};">${fy}→${ly}년 누적 ${gSgn}${Math.abs(totPct).toFixed(1)}% (${gSgn}${fmtCompact(Math.abs(totDiff))}) · 연평균 ${cagr >= 0 ? '+' : ''}${cagr.toFixed(1)}%</span>`;
    }
  }

  const histRowsHtml = allHistYears.map(yk => {
    const e = salHistMap[yk] || null;
    const pe = salHistMap[String(Number(yk) - 1)] || null;
    const hm = calcSalaryYearMetrics(e, pe);
    const pr = payrollByYear[yk] || null;
    const prMonths = pr ? pr.months.size : 0;
    const isCurRow = yk === yStr;
    const isEditRow = yk === editYStr && taxSalaryHistoryOpen;
    const hmExpTxt = hm.expectedRaisePct !== null ? `${hm.expectedRaisePct >= 0 ? '+' : ''}${fmtSalPctClean(hm.expectedRaisePct)}%` : '';
    const statusBadge = hm.hasContract
      ? `<span class="tax-contract-status-pill ${hm.status}" style="cursor:default; margin-left:3px;">${hm.status === 'confirmed' ? '확정' : (hmExpTxt ? `예상` : '임시')}</span>`
      : '';
    const contractCell = hm.hasContract
      ? `<div class="td-main">${fmtNum(hm.contractSalary)}원${statusBadge}</div><div style="font-size:10px; color:var(--text-muted);">1/${hm.divN} · ${fmtCompact(hm.baseUnit)}원</div>`
      : `<span style="color:var(--text-muted);">미입력</span>`;
    let raiseCell = `<span style="color:var(--text-muted);">-</span>`;
    if (hm.raisePct !== null) {
      const rCol = hm.status === 'pending'
        ? '#d97706'
        : (hm.raiseAmt >= 0 ? 'var(--col-income)' : 'var(--col-expense)');
      const rPref = hm.status === 'pending' ? '예상 ' : '';
      const cmpLine = (hm.status === 'confirmed' && hmExpTxt)
        ? `<div style="font-size:9.5px; color:var(--text-muted);">예상 ${hmExpTxt}</div>`
        : '';
      raiseCell = `<span style="font-weight:800; color:${rCol};">${rPref}${hm.raiseAmt >= 0 ? '+' : '-'}${Math.abs(hm.raisePct).toFixed(1)}%</span><div style="font-size:10px; color:var(--text-muted);">${hm.raiseAmt >= 0 ? '+' : '-'}${fmtCompact(Math.abs(hm.raiseAmt))}</div>${cmpLine}`;
    } else if (hmExpTxt) {
      raiseCell = `<span style="font-weight:800; color:#d97706;">예상 ${hmExpTxt}</span>`;
    }
    const bonusBaseTag = hm.bonusBaseSource === 'prev'
      ? `${Number(yk) - 1}년 기본급 ${hm.bonusPct}%`
      : `당해 기본급 ${hm.bonusPct}% (전년미입력)`;
    const bonusTip = (hm.bonusPct > 0 && hm.bonusBaseUnit > 0)
      ? ` title="${hm.bonusBaseSource === 'prev' ? `${Number(yk) - 1}년` : `${yk}년(임시)`} 기본급 ${fmtNum(hm.bonusBaseUnit)}원 × ${hm.bonusPct}% = ${fmtNum(hm.autoBonusAmt)}원"`
      : '';
    const bonusCell = hm.bonusAmt > 0
      ? `<div style="font-weight:700; color:var(--col-asset);"${bonusTip}>${fmtNum(hm.bonusAmt)}원</div><div style="font-size:10px; color:var(--text-muted);">${hm.bonusPct > 0 ? bonusBaseTag : '직접입력'}${hm.manualBonus > 0 && hm.bonusPct > 0 ? ' (보정)' : ''}</div>`
      : `<span style="color:var(--text-muted);">-</span>`;
    const plannedCell = hm.hasContract
      ? `<span class="td-main">${fmtNum(hm.totalPlannedComp)}원</span>`
      : `<span style="color:var(--text-muted);">-</span>`;
    const actualCell = pr && pr.gross > 0
      ? `<div class="td-main" style="color:var(--col-purple);">${fmtNum(pr.gross)}원</div><div style="font-size:10px; color:var(--text-muted);">과세 ${fmtCompact(pr.taxable)} · ${prMonths}개월</div>`
      : `<span style="color:var(--text-muted);">-</span>`;
    const netCell = pr && pr.net > 0
      ? `<span style="font-weight:700; color:var(--col-income);">${fmtNum(pr.net)}원</span>`
      : `<span style="color:var(--text-muted);">-</span>`;
    return `
      <tr class="is-clickable-row${isEditRow ? ' is-editing-row' : ''}" data-edit-sal-row="${yk}" title="클릭하여 ${yk}년 상세 설정 불러오기" style="${!isEditRow && isCurRow ? 'background:rgba(13, 148, 136, 0.06);' : ''}">
        <td class="td-main">${yk}년${isCurRow ? ' <span style="font-size:9.5px; color:var(--col-teal);">(기준)</span>' : ''}${isEditRow ? '<span class="tax-sal-editing-pill">편집중</span>' : ''}${hm.memo ? `<div style="font-size:9.5px; color:var(--text-muted); font-weight:600;">${escapeHtml(hm.memo)}</div>` : ''}</td>
        <td>${contractCell}</td>
        <td>${raiseCell}</td>
        <td>${bonusCell}</td>
        <td>${plannedCell}</td>
        <td>${actualCell}</td>
        <td>${netCell}</td>
        <td>
          <div class="tax-sal-hist-actions">
            <button type="button" class="btn-mini" data-edit-sal-year="${yk}" style="padding:2px 6px; font-size:10.5px;">수정</button>
            ${e ? `<button type="button" class="btn-mini" data-del-sal-year="${yk}" style="padding:2px 6px; font-size:10.5px; color:var(--col-expense);">삭제</button>` : ''}
          </div>
        </td>
      </tr>
    `;
  }).join('');

  const isCardCollapsed = (cid) => taxCardCollapsedSet.has(cid) ? 'collapsed' : '';

  document.getElementById('expenseAnalysisContainer').innerHTML = `
    <div class="kpi-grid">
      <div class="kpi-card" style="--kpi-accent: var(--col-purple);">
        <div class="kpi-label">${simPayroll ? `${prevY}년 예상 기납부세액 (1~12월${ufSuffix})` : `${y}년 누적 기납부세액 (1~${m}월${ufSuffix})`}</div>
        <div class="kpi-val-row">
          <div class="kpi-val" style="color:var(--col-purple);">${fmtNum(effYtdPrepaidTax)}원</div>
          <div class="kpi-sub">소득세 ${fmtCompact(effYtdDed.incomeTax)} · 지방 ${fmtCompact(effYtdDed.localIncomeTax)}</div>
        </div>
      </div>
      <div class="kpi-card" style="--kpi-accent: var(--col-asset);">
        <div class="kpi-label">${y}년 누적 과세 총급여 (${monthCnt}개월 등록)</div>
        <div class="kpi-val-row">
          <div class="kpi-val" style="color:var(--col-asset);">${fmtNum(ytdTaxablePay)}원</div>
          <div class="kpi-sub">비과세 ${fmtCompact(ytdNonTaxablePay)}원 제외</div>
        </div>
      </div>
      <div class="kpi-card" style="--kpi-accent: var(--col-income);">
        <div class="kpi-label">예상 세액공제 합계 (연금+특별)</div>
        <div class="kpi-val-row">
          <div class="kpi-val" style="color:var(--col-income);">+${fmtNum(estPenCredit + totalSpecialCredit)}원</div>
          <div class="kpi-sub">연금 ${fmtCompact(estPenCredit)} · 특별 ${fmtCompact(totalSpecialCredit)}</div>
        </div>
      </div>
    </div>

    <!-- 계약연봉 + 기준 예상 연간 총급여 + 예상 납부/환급 세액 3분할 (v37.63) -->
    <div class="tax-summary-split">
      <div class="tax-contract-bar">
        <div class="tax-salary-head">
          <span style="display:inline-flex; align-items:center; gap:5px; flex-wrap:wrap;">
            <span>💼 ${y}년 계약연봉</span>
            ${curStatusPillHtml}
          </span>
          <button type="button" class="btn-mini ${taxSalaryHistoryOpen ? 'accent' : ''}" id="toggleTaxSalaryHistBtn" style="padding:2px 7px; font-size:10.5px;">${taxSalaryHistoryOpen ? '히스토리 ▴' : '히스토리 ▾'}</button>
        </div>
        <div class="tax-salary-input-group">
          <input type="text" inputmode="numeric" id="taxContractSalaryInput" value="${curContractM.hasContract ? fmtNum(curContractM.contractSalary) : ''}" placeholder="${prevContractEntry && prevContractEntry.contractSalary > 0 ? `전년 ${fmtNum(prevContractEntry.contractSalary)}` : '계약연봉 입력'}" />
          <span style="font-size:11.5px;">원</span>
          <button type="button" class="btn-mini accent" id="saveTaxContractSalaryBtn">저장</button>
        </div>
        <div class="tax-contract-sub">
          <span>${contractSubLeft}</span>
          <span>${contractSubRight}</span>
        </div>
      </div>

      <div class="tax-salary-bar">
        <div class="tax-salary-head">
          <span>📌 예상 연간 총급여 (과세)</span>
          <span style="font-size:10.5px; color:var(--text-muted);">${salaryBasisLabel}</span>
        </div>
        <div class="tax-salary-input-group">
          <input type="text" inputmode="numeric" id="taxRefSalaryInput" value="${fmtNum(refAnnualSalary)}" />
          <span style="font-size:11.5px;">원</span>
          <button type="button" class="btn-mini accent" id="saveTaxRefSalaryBtn">적용</button>
          ${Number(state.annualSalaryOverride) > 0 ? `<button type="button" class="btn-mini" id="resetTaxRefSalaryBtn">자동</button>` : ''}
        </div>
        <div class="tax-contract-sub">
          <span>카드 문턱(25%) ${fmtCompact(threshold25)}원</span>
          <span>${refAnnualSalary <= 70000000 ? '7천만 이하 구간' : '7천만 초과 구간'}</span>
        </div>
      </div>

      <div class="tax-settlement-bar" id="taxSettlementBar" style="--settle-accent:${settleAccent};" title="클릭하여 결정세액 산출내역 펼치기/접기">
        <div class="tax-settlement-head">
          <span>🧾 예상 납부 / 환급 세액 <span style="font-size:10.5px; color:var(--text-muted); font-weight:700;">(+납부 / -환급)</span>${anyPrevSimOn ? ` <span class="cat-mgr-count" style="color:var(--col-purple); border-color:var(--col-purple); margin-left:3px;">${prevY} 예상 반영</span>` : ''}</span>
          <div style="display:inline-flex; align-items:center; gap:5px;">
            <span class="cat-mgr-count">${settleModeTag}</span>
            <button type="button" class="btn-mini" id="toggleTaxSettleDetailBtn" style="padding:2px 6px; font-size:10.5px;">${taxSettlementDetailOpen ? '내역 ▴' : '내역 ▾'}</button>
          </div>
        </div>
        <div class="tax-settlement-main">
          <span class="tax-settlement-val" style="color:${settleAccent};">${settleMainText}</span>
          <span class="tax-settlement-badge ${settleBadgeCls}">${settleBadgeTxt}</span>
        </div>
        <div class="tax-settlement-sub">
          <span>결정세액 ${fmtNum(settle.decidedTotalTax)}원 (세율 ${settle.marginalRatePct}%)</span>
          <span>${hasPayrollForSettle ? `기납부 ${fmtNum(settle.simPrepaidTax)}원${settle.isAnnualized ? ' (연환산)' : ''}` : '급여 등록 시 차감액 표시'}</span>
        </div>
      </div>
    </div>

    <div class="tax-salary-history-box" id="taxSalaryHistoryBox" style="display:${taxSalaryHistoryOpen ? '' : 'none'};">
      <div class="tax-sal-hist-head">
        <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
          <strong style="font-size:13px; color:var(--text);">📈 연도별 계약연봉 · 1/n · 4월 성과금 · 소급 히스토리</strong>
          ${multiYearGrowthHtml}
        </div>
        <div style="display:flex; gap:5px; align-items:center;">
          <button type="button" class="btn-mini" id="salHistAddPrevYearBtn">+ 과거연도 입력</button>
          <button type="button" class="btn-mini" id="closeTaxSalaryHistBtn">닫기 ✕</button>
        </div>
      </div>

      <div class="tax-sal-hist-form">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; flex-wrap:wrap; margin-bottom:7px;">
          <span id="salHistFormTitle" style="font-size:11.5px; font-weight:800; color:var(--col-teal);">✏️ ${editYStr}년 연봉·성과금·소급 상세 설정</span>
          ${editYearNum !== y ? `<button type="button" class="btn-mini" id="salHistBackToCurYearBtn" style="padding:1.5px 7px; font-size:10.5px;">${y}년으로 돌아가기</button>` : ''}
        </div>
        <div class="tax-sal-hist-grid">
          <div class="tax-sal-hist-field">
            <label class="tax-sal-year-lbl-row">
              <span>적용 연도</span>
              <button type="button" class="tax-sal-load-btn" id="salHistLoadYearBtn" style="display:none;">불러오기</button>
            </label>
            <input type="number" min="2000" max="2100" id="salHistYearInp" value="${editYearNum}" style="text-align:center;" />
          </div>
          <div class="tax-sal-hist-field">
            <label>계약연봉 (원)</label>
            <input type="text" inputmode="numeric" id="salHistContractInp" value="${editM.hasContract ? fmtNum(editM.contractSalary) : ''}" placeholder="예: 70,000,000" style="text-align:right;" />
          </div>
          <div class="tax-sal-hist-field">
            <label style="display:flex; align-items:center; justify-content:space-between;">
              <span>지급 분할 (1/n)</span>
              <span class="tax-sal-div-pills">
                ${[12, 13, 14, 16].map(n => `<button type="button" class="tax-sal-div-pill ${editDivN === n ? 'active' : ''}" data-sal-div-n="${n}">${n}</button>`).join('')}
              </span>
            </label>
            <input type="number" step="1" min="1" max="24" id="salHistDivNInp" value="${editDivN}" style="text-align:right;" />
          </div>
          <div class="tax-sal-hist-field">
            <label>연봉 협상 상태</label>
            <select id="salHistStatusSel">
              <option value="pending" ${editStatus === 'pending' ? 'selected' : ''}>협상전 (임시 · 예상상승률)</option>
              <option value="confirmed" ${editStatus === 'confirmed' ? 'selected' : ''}>확정 (연봉타결 완료)</option>
            </select>
          </div>
          <div class="tax-sal-hist-field">
            <label id="salHistExpRaiseLbl">${editStatus === 'pending' ? `예상 상승률 (% · ${editM.prevCs > 0 ? '전년대비' : '전년필요'})` : '예상 상승률 (협상전 기록)'}</label>
            <input type="number" step="0.1" min="-99" max="1000" id="salHistExpRaiseInp" value="${editM.expectedRaisePct !== null ? fmtSalPctClean(editM.expectedRaisePct) : ''}" placeholder="${editM.prevCs > 0 ? '예: 4.5' : '전년 입력 필요'}" style="text-align:right;" ${editStatus === 'pending' ? '' : 'disabled'} />
          </div>
          <div class="tax-sal-hist-field">
            <label>4월 성과금 지급률 (전년 1/n의 %)</label>
            <input type="number" step="0.1" min="0" max="2000" id="salHistBonusPctInp" value="${editM.bonusPct > 0 ? editM.bonusPct : ''}" placeholder="예: 150 (150%)" style="text-align:right;" />
          </div>
          <div class="tax-sal-hist-field">
            <label>성과금 실지급액 (비움=자동)</label>
            <input type="text" inputmode="numeric" id="salHistBonusAmtInp" value="${editM.manualBonus > 0 ? fmtNum(editM.manualBonus) : ''}" placeholder="${editM.autoBonusAmt > 0 ? `자동 ${fmtNum(editM.autoBonusAmt)}원` : '자동 계산'}" style="text-align:right;" />
          </div>
          <div class="tax-sal-hist-field">
            <label>소급 개월수 (검산용 · 0~12)</label>
            <input type="number" step="1" min="0" max="12" id="salHistRetroMoInp" value="${editM.retroMonths > 0 ? editM.retroMonths : ''}" placeholder="예: 5 (1~5월 소급)" style="text-align:right;" />
          </div>
          <div class="tax-sal-hist-field span-full">
            <label>메모 (선택)</label>
            <input type="text" id="salHistMemoInp" value="${escapeHtml(editM.memo)}" placeholder="예: 6월 소급지급, 승진, 협상 시나리오 등" />
          </div>
        </div>

        <div class="tax-sal-preview-strip" id="salHistPreviewStrip"></div>

        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-top:8px; flex-wrap:wrap;">
          <span style="font-size:10.5px; color:var(--text-muted); font-weight:600;"><strong>협상전</strong> 상태에서 예상 상승률(%)을 넣으면 전년 연봉 기준 예상 연봉·기본급·소급액이 즉시 계산되며, 아래 표의 연도 행을 눌러 바로 전환할 수 있습니다.</span>
          <div style="display:flex; gap:6px;">
            <button type="button" class="btn-mini" id="salHistDelCurBtn" style="color:var(--col-expense);${editEntry ? '' : ' display:none;'}">삭제</button>
            <button type="button" class="btn-mini accent" id="salHistSaveDetailBtn" style="padding:5px 13px;">${editYStr}년 상세 저장</button>
          </div>
        </div>
      </div>

      <div class="detail-table-wrap" style="border:1px solid var(--border); border-radius:10px;">
        <table class="detail-table tax-sal-hist-table">
          <thead>
            <tr>
              <th>연도</th>
              <th>계약연봉 (1/n)</th>
              <th>인상률</th>
              <th>4월 성과금</th>
              <th>계약+성과</th>
              <th>실총급여 (명세서)</th>
              <th>실수령 (세후)</th>
              <th>관리</th>
            </tr>
          </thead>
          <tbody>${histRowsHtml}</tbody>
        </table>
      </div>
    </div>

    <div class="tax-settlement-detail" id="taxSettlementDetailBox" style="display:${taxSettlementDetailOpen ? '' : 'none'};">
      <div class="tax-settlement-detail-grid">
        <div class="tax-settle-step">
          <div class="ts-lbl">① 근로소득금액</div>
          <div class="ts-val">${fmtNum(settle.earnedIncomeAmt)}원</div>
          <div class="ts-sub">총급여 ${fmtCompact(settle.salary)} − 근로공제 ${fmtCompact(settle.earnedIncomeDed)}</div>
        </div>
        <div class="tax-settle-step">
          <div class="ts-lbl">② 과세표준 (${settle.marginalRatePct}% 구간)</div>
          <div class="ts-val">${fmtNum(settle.taxBase)}원</div>
          <div class="ts-sub">소득공제 ${fmtCompact(settle.incomeDedTotal)} (인적 ${fmtCompact(settle.personalDed)}·4대보험 ${fmtCompact(settle.simNatPen + settle.simHealthEmp)}·카드 ${fmtCompact(settle.cardTotalDed)}${settle.houseTotalDed > 0 ? `·주택 ${fmtCompact(settle.houseTotalDed)}` : ''}${settle.otherTotalDed > 0 ? `·기타 ${fmtCompact(settle.otherTotalDed)}` : ''})</div>
        </div>
        <div class="tax-settle-step">
          <div class="ts-lbl">③ 산출세액 → 세액공제</div>
          <div class="ts-val">${fmtNum(settle.calcTax)}원</div>
          <div class="ts-sub">공제 −${fmtCompact(settle.totalTaxCredit)} (근로 ${fmtCompact(settle.earnedTaxCredit)}${settle.childCreditAmt > 0 ? `·자녀 ${fmtCompact(settle.childCreditAmt)}` : ''}·${settle.usedStandardCredit ? '표준13만' : `특별 ${fmtCompact(settle.specialCreditApplied)}`}·연금${settle.penNatRatePct}% ${fmtCompact(settle.penNatCredit)})</div>
        </div>
        <div class="tax-settle-step">
          <div class="ts-lbl">④ 결정세액 (지방세 포함)</div>
          <div class="ts-val" style="color:${settleAccent};">${fmtNum(settle.decidedTotalTax)}원</div>
          <div class="ts-sub">소득세 ${fmtNum(settle.decidedNatTax)} + 지방 ${fmtNum(settle.decidedLocalTax)}원</div>
        </div>
      </div>
      <div style="font-size:10.5px; color:var(--text-muted); font-weight:600; display:flex; justify-content:space-between; flex-wrap:wrap; gap:6px;">
        <span>※ 인적공제 ${pDed.totalPersons}인(${fmtCompact(settle.personalDed)})${pDed.childCredit > 0 ? ` · 자녀세액공제 ${fmtCompact(pDed.childCredit)}` : ''} 반영 · 중소기업 취업감면 등은 미반영${settle.isAnnualized ? ` · 4대보험·기납부세액은 ${monthCnt}개월 실적을 연환산` : ''}</span>
        <span style="color:${settleAccent}; font-weight:800;">${hasPayrollForSettle ? `차감징수세액: ${settleMainText} (${settleBadgeTxt})` : '급여 등록 필요'}</span>
      </div>
    </div>

    <!-- 카드별 접기/펼치기 툴바 -->
    <div class="exp-toolbar" style="margin-bottom:8px;">
      <div class="exp-toolbar-note">■ 연말정산 항목별 진행률 <span style="font-size:11px; color:var(--text-muted); font-weight:600;">(9개 카드 · 각 카드 제목 클릭 시 접기/펼치기)</span></div>
      <div class="exp-toolbar-btns">
        <button type="button" class="btn-mini ${allPrevSimOn ? 'accent' : ''}" id="toggleAllTaxPrevSimBtn" title="${prevY}년 실적 기준으로 전체 공제·급여 항목을 한 번에 시뮬레이션">${allPrevSimOn ? `✦ ${prevY}년 전체예상 ON` : `✦ ${prevY}년 전체예상`}</button>
        <button type="button" class="btn-mini" id="expandAllTaxCardsBtn">전체 펼치기</button>
        <button type="button" class="btn-mini" id="collapseAllTaxCardsBtn">전체 접기</button>
      </div>
    </div>

    <!-- 0. 인적공제 (기본·추가·자녀세액공제) (v37.92) -->
    <div class="tax-card ${isCardCollapsed('tax_card_personal')}" data-tax-card-id="tax_card_personal">
      <div class="tax-card-head" data-tax-card-toggle="tax_card_personal">
        <span class="tax-card-head-left"><span class="tax-card-caret">▼</span><span>■ 인적공제 <span style="font-size:11px; color:var(--text-muted); font-weight:600;">(기본공제 1인 150만 · 경로우대·장애인·한부모 추가 · 자녀세액공제)</span></span></span>
        <div style="display:flex; gap:5px; align-items:center; flex-wrap:wrap;">
          <span class="cat-level-pill" style="color:var(--col-asset);">소득공제 ${fmtCompact(pDed.totalIncomeDed)}원${pDed.childCredit > 0 ? ` · 자녀세액 ${fmtCompact(pDed.childCredit)}원` : ''}</span>
        </div>
      </div>
      <div class="tax-card-body">
        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(150px, 1fr)); gap:8px; margin-bottom:10px;">
          <div style="padding:8px 10px; border-radius:8px; background:var(--surface-2); border:1px solid var(--border); font-size:11.5px;">
            <div style="font-weight:800; color:var(--text-sub); margin-bottom:4px;">본인 (고정)</div>
            <div style="font-weight:800; color:var(--col-asset);">1명 · 150만원</div>
          </div>
          <label style="padding:8px 10px; border-radius:8px; background:var(--surface-2); border:1px solid var(--border); font-size:11.5px; display:flex; align-items:center; justify-content:space-between; gap:6px; cursor:pointer;">
            <span style="font-weight:700;">배우자 (150만)</span>
            <input type="checkbox" id="taxPersSpouseChk" ${pDed.spouse ? 'checked' : ''} style="width:16px; height:16px;" />
          </label>
          <div style="padding:8px 10px; border-radius:8px; background:var(--surface-2); border:1px solid var(--border); font-size:11.5px; display:flex; align-items:center; justify-content:space-between; gap:6px;">
            <span style="font-weight:700;">부모·직계존속</span>
            <span style="display:inline-flex; align-items:center; gap:4px;"><input type="number" id="taxPersParentsInp" min="0" max="10" value="${pDed.parents}" style="width:48px; padding:3px 5px; text-align:right; border:1px solid var(--border); border-radius:6px; background:var(--surface); color:var(--text);" />명</span>
          </div>
          <div style="padding:8px 10px; border-radius:8px; background:var(--surface-2); border:1px solid var(--border); font-size:11.5px; display:flex; align-items:center; justify-content:space-between; gap:6px;">
            <span style="font-weight:700;">자녀·직계비속</span>
            <span style="display:inline-flex; align-items:center; gap:4px;"><input type="number" id="taxPersChildrenInp" min="0" max="10" value="${pDed.children}" style="width:48px; padding:3px 5px; text-align:right; border:1px solid var(--border); border-radius:6px; background:var(--surface); color:var(--text);" />명</span>
          </div>
          <div style="padding:8px 10px; border-radius:8px; background:var(--surface-2); border:1px solid var(--border); font-size:11.5px; display:flex; align-items:center; justify-content:space-between; gap:6px;">
            <span style="font-weight:700;">형제자매·기타</span>
            <span style="display:inline-flex; align-items:center; gap:4px;"><input type="number" id="taxPersOthersInp" min="0" max="10" value="${pDed.others}" style="width:48px; padding:3px 5px; text-align:right; border:1px solid var(--border); border-radius:6px; background:var(--surface); color:var(--text);" />명</span>
          </div>
        </div>
        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(150px, 1fr)); gap:8px; margin-bottom:10px;">
          <div style="padding:8px 10px; border-radius:8px; background:var(--surface-2); border:1px solid var(--border); font-size:11.5px; display:flex; align-items:center; justify-content:space-between; gap:6px;">
            <span style="font-weight:700;">경로우대 (70세↑·100만)</span>
            <span style="display:inline-flex; align-items:center; gap:4px;"><input type="number" id="taxPersSeniorInp" min="0" max="10" value="${pDed.senior}" style="width:48px; padding:3px 5px; text-align:right; border:1px solid var(--border); border-radius:6px; background:var(--surface); color:var(--text);" />명</span>
          </div>
          <div style="padding:8px 10px; border-radius:8px; background:var(--surface-2); border:1px solid var(--border); font-size:11.5px; display:flex; align-items:center; justify-content:space-between; gap:6px;">
            <span style="font-weight:700;">장애인 (200만)</span>
            <span style="display:inline-flex; align-items:center; gap:4px;"><input type="number" id="taxPersDisabledInp" min="0" max="10" value="${pDed.disabled}" style="width:48px; padding:3px 5px; text-align:right; border:1px solid var(--border); border-radius:6px; background:var(--surface); color:var(--text);" />명</span>
          </div>
          <label style="padding:8px 10px; border-radius:8px; background:var(--surface-2); border:1px solid var(--border); font-size:11.5px; display:flex; align-items:center; justify-content:space-between; gap:6px; cursor:pointer;">
            <span style="font-weight:700;">부녀자 (50만)</span>
            <input type="checkbox" id="taxPersWomanChk" ${pDed.woman ? 'checked' : ''} style="width:16px; height:16px;" />
          </label>
          <label style="padding:8px 10px; border-radius:8px; background:var(--surface-2); border:1px solid var(--border); font-size:11.5px; display:flex; align-items:center; justify-content:space-between; gap:6px; cursor:pointer;">
            <span style="font-weight:700;">한부모 (100만)</span>
            <input type="checkbox" id="taxPersSingleParentChk" ${pDed.singleParent ? 'checked' : ''} style="width:16px; height:16px;" />
          </label>
          <div style="padding:8px 10px; border-radius:8px; background:var(--surface-2); border:1px solid var(--border); font-size:11.5px; display:flex; align-items:center; justify-content:space-between; gap:6px;">
            <span style="font-weight:700; color:var(--col-purple);">자녀세액공제 (8세↑)</span>
            <span style="display:inline-flex; align-items:center; gap:4px;"><input type="number" id="taxPersChildCreditInp" min="0" max="10" value="${pDed.childCreditCount}" style="width:48px; padding:3px 5px; text-align:right; border:1px solid var(--border); border-radius:6px; background:var(--surface); color:var(--text);" />명</span>
          </div>
        </div>
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; font-size:11.5px; color:var(--text-muted);">
          <span>기본공제 ${pDed.totalPersons}인(${fmtNum(pDed.basicDed)}원)${pDed.addDed > 0 ? ` + 추가공제 ${fmtNum(pDed.addDed)}원` : ''}${pDed.childCredit > 0 ? ` · 자녀세액공제 ${fmtNum(pDed.childCredit)}원 (1명 25만·2명 55만·3명↑ +40만)` : ''}</span>
          <button type="button" class="btn-mini accent" id="saveTaxPersonalDedBtn" style="padding:4px 12px;">인적공제 적용 · 저장</button>
        </div>
      </div>
    </div>

    <!-- 1. 신용·체크카드 소득공제 진행률 -->
    <div class="tax-card ${isCardCollapsed('tax_card_card')}" data-tax-card-id="tax_card_card">
      <div class="tax-card-head" data-tax-card-toggle="tax_card_card">
        <span class="tax-card-head-left"><span class="tax-card-caret">▼</span><span>■ 신용·체크카드 소득공제 진행률 <span style="font-size:11px; color:var(--text-muted); font-weight:600;">(분류 매핑 + '연말정산 포함' 기준)</span></span></span>
        <div style="display:flex; gap:5px; align-items:center; flex-wrap:wrap;">
          ${simToggleBtnHtml('card', simCard)}
          <button type="button" class="btn-mini accent" id="taxOpenMapSettingsBtn">연말정산 분류 설정</button>
          <span class="cat-level-pill" style="color:var(--col-asset);">예상 공제 ${fmtCompact(estCardDed + estAddDed)}원</span>
        </div>
      </div>
      <div class="tax-card-body">
        <div class="tax-gauge-block">
          <div class="tax-gauge-top">
            <span>① 최저사용금액 (총급여 25%) 달성률</span>
            <span style="color:${thresholdPct >= 100 ? 'var(--col-income)' : 'var(--col-expense)'};">${thresholdPct.toFixed(1)}% (${fmtNum(totalTaxSpend)} / ${fmtNum(threshold25)}원)</span>
          </div>
          <div class="tax-bar-track">
            <div class="tax-bar-fill" style="width:${thresholdPct.toFixed(1)}%; background:${thresholdPct >= 100 ? 'var(--col-income)' : 'var(--col-expense)'};"></div>
          </div>
          <div class="tax-gauge-sub">
            <span>신용 ${fmtCompact(creditSpend)} · 체크 ${fmtCompact(debitSpend)} · 현금 ${fmtCompact(cashSpend)} · 추가(${fmtCompact(transitSpend + marketSpend + cultureSpend)})${taxExcludedSpend > 0 ? ` · 제외 ${fmtCompact(taxExcludedSpend)}` : ''}</span>
            <span>${totalTaxSpend >= threshold25 ? `문턱 초과 +${fmtNum(totalTaxSpend - threshold25)}원 (공제 구간 진입)` : `문턱까지 ${fmtNum(threshold25 - totalTaxSpend)}원 남음`}</span>
          </div>
        </div>

        <div class="tax-gauge-block">
          <div class="tax-gauge-top">
            <span>② 기본한도 채움률 (${refAnnualSalary <= 70000000 ? '300만원' : '250만원'} 한도)</span>
            <span style="color:var(--col-asset);">${cardDedPct.toFixed(1)}% (${fmtNum(estCardDed)} / ${fmtNum(cardDedLimit)}원)</span>
          </div>
          <div class="tax-bar-track">
            <div class="tax-bar-fill" style="width:${cardDedPct.toFixed(1)}%; background:var(--col-asset);"></div>
          </div>
          <div class="tax-gauge-sub">
            <span>초과분 공제: 신용(15%) ${fmtNum(Math.round(creditExcess * 0.15))}원 + 직불·현금(30%) ${fmtNum(Math.round(checkExcess * 0.30))}원</span>
            <span>잔여 기본한도 ${fmtNum(Math.max(0, cardDedLimit - estCardDed))}원</span>
          </div>
        </div>

        <div class="tax-gauge-block">
          <div class="tax-gauge-top">
            <span>③ 추가한도 통합 채움률 (대중교통·전통시장·도서공연 · ${refAnnualSalary <= 70000000 ? '300만원' : '200만원'} 한도)</span>
            <span style="color:#d97706;">${addDedPct.toFixed(1)}% (${fmtNum(estAddDed)} / ${fmtNum(addDedLimit)}원)</span>
          </div>
          <div class="tax-bar-track">
            <div class="tax-bar-fill" style="width:${addDedPct.toFixed(1)}%; background:#d97706;"></div>
          </div>
          <div class="tax-gauge-sub">
            <span>대중교통(40%) ${fmtCompact(transitSpend)} · 전통시장(40%) ${fmtCompact(marketSpend)} · 도서공연(30%) ${fmtCompact(cultureSpend)}${refAnnualSalary > 70000000 ? ' (7천만 초과 문화비 일반분)' : ''}</span>
            <span>잔여 추가한도 ${fmtNum(Math.max(0, addDedLimit - estAddDed))}원</span>
          </div>
        </div>
      </div>
    </div>

    <!-- 1-A. 주택자금 소득공제 진행률 (청약저축 · 전세대출 · 주담대) -->
    <div class="tax-card ${isCardCollapsed('tax_card_housing')}" data-tax-card-id="tax_card_housing">
      <div class="tax-card-head" data-tax-card-toggle="tax_card_housing">
        <span class="tax-card-head-left"><span class="tax-card-caret">▼</span><span>■ 주택자금 소득공제 진행률 <span style="font-size:11px; color:var(--text-muted); font-weight:600;">(청약저축 · 전세대출 · 주담대 이자 · 자산/부채 자동연동 + 보정)</span></span></span>
        <div style="display:flex; gap:5px; align-items:center; flex-wrap:wrap;">
          ${simToggleBtnHtml('housing', simHousing)}
          <span class="cat-level-pill" style="color:var(--col-teal);">예상 소득공제 ${fmtNum(hDed.totalDed)}원</span>
        </div>
      </div>
      <div class="tax-card-body">
        <div class="tax-gauge-block">
          <div class="tax-gauge-top">
            <span>① 주택청약저축 (연 300만원 한도 × 40% · 총급여 7천만 이하 무주택 세대주)</span>
            <span style="color:${hDed.isHousingSavingEligible ? 'var(--col-teal)' : 'var(--text-muted)'};">${hSavingPct.toFixed(1)}% (${fmtNum(hDed.housingSavingPaid)} / 3,000,000원)</span>
          </div>
          <div class="tax-bar-track">
            <div class="tax-bar-fill" style="width:${hSavingPct.toFixed(1)}%; background:${hDed.isHousingSavingEligible ? 'var(--col-teal)' : '#94a3b8'};"></div>
          </div>
          <div class="tax-gauge-sub">
            <span>${hDed.isManualSaving ? '수기 보정 적용' : `자산 원장 자동집계 ${fmtNum(hDed.autoHousingSaving)}원`}${!hDed.isHousingSavingEligible ? ' · 총급여 7천만 초과 대상외' : ''}</span>
            <span>공제액 ${fmtNum(hDed.housingSavingDed)}원 (청약+전세 통합 400만 중 ${hCombPct.toFixed(1)}%)</span>
          </div>
        </div>

        <div class="tax-gauge-block">
          <div class="tax-gauge-top">
            <span>② 주택담보대출 이자 상환액 (장기주택저당차입금 · 연 ${fmtCompact(hDed.mortgageLimit)} 한도 100%)</span>
            <span style="color:var(--col-asset);">${hMortPct.toFixed(1)}% (${fmtNum(hDed.mortgageInterestPaid)} / ${fmtNum(hDed.mortgageLimit)}원)</span>
          </div>
          <div class="tax-bar-track">
            <div class="tax-bar-fill" style="width:${hMortPct.toFixed(1)}%; background:var(--col-asset);"></div>
          </div>
          <div class="tax-gauge-sub">
            <span>${hDed.isManualMortgage ? '수기 보정 적용' : `부채 원장 자동집계 ${fmtNum(hDed.autoMortgageInterest)}원`}</span>
            <span>예상 공제액 ${fmtNum(hDed.mortgageDed)}원</span>
          </div>
        </div>

        <div class="detail-table-wrap" style="border:1px solid var(--border); border-radius:10px; margin-top:6px;">
          <table class="detail-table" style="min-width:440px;">
            <thead>
              <tr>
                <th>주택자금 항목</th>
                <th>공제율 · 한도</th>
                <th>${y}년 납입/상환액</th>
                <th>예상 소득공제</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td class="td-main">주택마련저축 (청약저축)</td>
                <td><span class="cat-mgr-count">40% · 연 300만 한도</span></td>
                <td>${fmtNum(hDed.housingSavingPaid)}원</td>
                <td class="td-main" style="color:var(--col-teal);">${fmtNum(hDed.housingSavingDed)}원</td>
              </tr>
              <tr>
                <td class="td-main">전세자금대출 원리금상환</td>
                <td><span class="cat-mgr-count">40% · 청약합산 400만</span></td>
                <td>${fmtNum(hDed.jeonseRepayPaid)}원</td>
                <td class="td-main" style="color:var(--col-teal);">${fmtNum(hDed.jeonseDed)}원</td>
              </tr>
              <tr>
                <td class="td-main">주담대 이자상환 (장기저당)</td>
                <td><span class="cat-mgr-count">100% · 연 ${fmtCompact(hDed.mortgageLimit)} 한도</span></td>
                <td>${fmtNum(hDed.mortgageInterestPaid)}원</td>
                <td class="td-main" style="color:var(--col-asset);">${fmtNum(hDed.mortgageDed)}원</td>
              </tr>
              <tr style="background:var(--surface-2); font-weight:800;">
                <td class="td-main">주택자금 소득공제 합계</td>
                <td><span class="cat-mgr-count">한도 통합 반영</span></td>
                <td>${fmtNum(hDed.housingSavingPaid + hDed.jeonseRepayPaid + hDed.mortgageInterestPaid)}원</td>
                <td class="td-main" style="color:var(--col-teal);">${fmtNum(hDed.totalDed)}원</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div class="tax-extra-editor">
          <div class="tax-extra-editor-grid cols-4">
            <div class="tax-extra-field">
              <label>청약저축 연간 납입액 (비움=자동)</label>
              <input type="text" inputmode="numeric" id="taxHousingSavingInp" value="${hDed.isManualSaving ? fmtNum(hDed.housingSavingPaid) : ''}" placeholder="자동 ${fmtNum(hDed.autoHousingSaving)}" />
            </div>
            <div class="tax-extra-field">
              <label>전세대출 원리금 상환액 (비움=자동)</label>
              <input type="text" inputmode="numeric" id="taxJeonseRepayInp" value="${hDed.isManualJeonse ? fmtNum(hDed.jeonseRepayPaid) : ''}" placeholder="자동 ${fmtNum(hDed.autoJeonseRepay)}" />
            </div>
            <div class="tax-extra-field">
              <label>주담대 이자 상환액 (비움=자동)</label>
              <input type="text" inputmode="numeric" id="taxMortgageIntInp" value="${hDed.isManualMortgage ? fmtNum(hDed.mortgageInterestPaid) : ''}" placeholder="자동 ${fmtNum(hDed.autoMortgageInterest)}" />
            </div>
            <div class="tax-extra-field">
              <label>주담대 공제한도 (상환요건별)</label>
              <select id="taxMortgageLimitSel">
                <option value="6000000" ${hDed.mortgageLimit === 6000000 ? 'selected' : ''}>600만원 (10년↑)</option>
                <option value="8000000" ${hDed.mortgageLimit === 8000000 ? 'selected' : ''}>800만원 (15년↑ 기타)</option>
                <option value="15000000" ${hDed.mortgageLimit === 15000000 ? 'selected' : ''}>1,500만원 (15년↑ 고정/비거치)</option>
                <option value="18000000" ${hDed.mortgageLimit === 18000000 ? 'selected' : ''}>1,800만원 (15년↑ 고정+비거치)</option>
                <option value="20000000" ${hDed.mortgageLimit === 20000000 ? 'selected' : ''}>2,000만원 (15년↑ 고정+비거치 신한도)</option>
              </select>
            </div>
          </div>
          <div class="tax-extra-actions">
            <span style="font-size:10.5px; color:var(--text-muted); font-weight:600;">입력칸을 비워두면 자산(청약)·부채(전세/주담대) 원장에서 자동 계산됩니다.</span>
            <div style="display:flex; gap:5px;">
              <button type="button" class="btn-mini" id="resetTaxHousingBtn">자동복원</button>
              <button type="button" class="btn-mini accent" id="saveTaxHousingBtn">주택자금 저장</button>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- 1-B. 그 밖의 소득공제 (노란우산 · 장기펀드 · 벤처투자 · 우리사주/기타) -->
    <div class="tax-card ${isCardCollapsed('tax_card_other_ded')}" data-tax-card-id="tax_card_other_ded">
      <div class="tax-card-head" data-tax-card-toggle="tax_card_other_ded">
        <span class="tax-card-head-left"><span class="tax-card-caret">▼</span><span>■ 그 밖의 소득공제 <span style="font-size:11px; color:var(--text-muted); font-weight:600;">(노란우산 · 청년장기펀드 · 벤처투자 · 우리사주 등)</span></span></span>
        <div style="display:flex; gap:5px; align-items:center; flex-wrap:wrap;">
          ${simToggleBtnHtml('other', simOther)}
          <span class="cat-level-pill" style="color:var(--col-purple);">예상 소득공제 ${fmtNum(oDed.totalDed)}원</span>
        </div>
      </div>
      <div class="tax-card-body">
        <div class="detail-table-wrap" style="border:1px solid var(--border); border-radius:10px;">
          <table class="detail-table" style="min-width:440px;">
            <thead>
              <tr>
                <th>소득공제 항목</th>
                <th>공제율 · 한도</th>
                <th>${y}년 납입/출자액</th>
                <th>예상 소득공제</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td class="td-main">소기업·소상공인 (노란우산)</td>
                <td><span class="cat-mgr-count">100% · 연 ${fmtCompact(oDed.yellowLimit)} 한도</span></td>
                <td>${fmtNum(oDed.yellowPaid)}원</td>
                <td class="td-main" style="color:var(--col-purple);">${fmtNum(oDed.yellowDed)}원</td>
              </tr>
              <tr>
                <td class="td-main">장기집합투자증권 / 청년장기펀드</td>
                <td><span class="cat-mgr-count">40% · 연 600만 한도(최대 240만)</span></td>
                <td>${fmtNum(oDed.longTermFundPaid)}원</td>
                <td class="td-main" style="color:var(--col-purple);">${fmtNum(oDed.longTermFundDed)}원</td>
              </tr>
              <tr>
                <td class="td-main">투자조합출자 · 벤처투자</td>
                <td><span class="cat-mgr-count">100/70/30% · 소득 50% 한도</span></td>
                <td>${fmtNum(oDed.venturePaid)}원</td>
                <td class="td-main" style="color:var(--col-purple);">${fmtNum(oDed.ventureDed)}원</td>
              </tr>
              <tr>
                <td class="td-main">우리사주조합 출연 · 기타</td>
                <td><span class="cat-mgr-count">우리사주 연 400만 등</span></td>
                <td>${fmtNum(oDed.otherPaid)}원</td>
                <td class="td-main" style="color:var(--col-purple);">${fmtNum(oDed.otherDed)}원</td>
              </tr>
              <tr style="background:var(--surface-2); font-weight:800;">
                <td class="td-main">그 밖의 소득공제 합계</td>
                <td><span class="cat-mgr-count">${y}년 입력 기준</span></td>
                <td>${fmtNum(oDed.yellowPaid + oDed.longTermFundPaid + oDed.venturePaid + oDed.otherPaid)}원</td>
                <td class="td-main" style="color:var(--col-purple);">${fmtNum(oDed.totalDed)}원</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div class="tax-extra-editor">
          <div class="tax-extra-editor-grid cols-4">
            <div class="tax-extra-field">
              <label>노란우산공제 납입액</label>
              <input type="text" inputmode="numeric" id="taxYellowUmbrellaInp" value="${oDed.yellowPaid > 0 ? fmtNum(oDed.yellowPaid) : ''}" placeholder="0" />
            </div>
            <div class="tax-extra-field">
              <label>장기펀드 납입액 (최대 600만)</label>
              <input type="text" inputmode="numeric" id="taxLongTermFundInp" value="${oDed.longTermFundPaid > 0 ? fmtNum(oDed.longTermFundPaid) : ''}" placeholder="0" />
            </div>
            <div class="tax-extra-field">
              <label>벤처·투자조합 출자액</label>
              <input type="text" inputmode="numeric" id="taxVentureInvestInp" value="${oDed.venturePaid > 0 ? fmtNum(oDed.venturePaid) : ''}" placeholder="0" />
            </div>
            <div class="tax-extra-field">
              <label>우리사주 · 기타 소득공제</label>
              <input type="text" inputmode="numeric" id="taxOtherIncomeDedInp" value="${oDed.otherPaid > 0 ? fmtNum(oDed.otherPaid) : ''}" placeholder="0" />
            </div>
          </div>
          <div class="tax-extra-actions">
            <span style="font-size:10.5px; color:var(--text-muted); font-weight:600;">연도별(${y}년)로 저장되며 소득공제 한도에 맞춰 자동 계산됩니다.</span>
            <button type="button" class="btn-mini accent" id="saveTaxOtherDedBtn">그 밖의 공제 저장</button>
          </div>
        </div>
      </div>
    </div>

    <!-- 2. 특별 세액공제 진행률 (보험료·의료비·교육비·기부금·월세) -->
    <div class="tax-card ${isCardCollapsed('tax_card_special')}" data-tax-card-id="tax_card_special">
      <div class="tax-card-head" data-tax-card-toggle="tax_card_special">
        <span class="tax-card-head-left"><span class="tax-card-caret">▼</span><span>■ 특별 세액공제 진행률 <span style="font-size:11px; color:var(--text-muted); font-weight:600;">(보험료·의료비·교육비·기부금·월세 · 분류 매핑 기준)</span></span></span>
        <div style="display:flex; gap:5px; align-items:center; flex-wrap:wrap;">
          ${simToggleBtnHtml('special', simSpecial)}
          <span class="cat-level-pill" style="color:var(--col-expense);">예상 세액공제 +${fmtNum(totalSpecialCredit)}원</span>
        </div>
      </div>
      <div class="tax-card-body">
        <div class="tax-gauge-block">
          <div class="tax-gauge-top">
            <span>① 보장성 보험료 세액공제 (연 100만원 한도 × 12% · 최대 12만원 · 카드 제외)</span>
            <span style="color:#0369a1;">${insPct.toFixed(1)}% (${fmtNum(insuranceSpend)} / 1,000,000원)</span>
          </div>
          <div class="tax-bar-track">
            <div class="tax-bar-fill" style="width:${insPct.toFixed(1)}%; background:#0369a1;"></div>
          </div>
          <div class="tax-gauge-sub">
            <span>예상 세액공제 +${fmtNum(estInsCredit)}원 · 잔여 한도 ${fmtNum(Math.max(0, insLimit - insuranceSpend))}원</span>
            <span>자동차보험 등 추가 시 '연말정산 분류 설정'에서 매핑</span>
          </div>
        </div>

        <div class="tax-gauge-block">
          <div class="tax-gauge-top">
            <span>② 의료비 세액공제 (총급여 3% 문턱 ${fmtCompact(medThresh3)}원 초과분 × 15% · 카드 중복)</span>
            <span style="color:${medicalSpend > medThresh3 ? 'var(--col-income)' : 'var(--col-expense)'};">${medPct.toFixed(1)}% (${fmtNum(medicalSpend)} / ${fmtNum(medThresh3)}원)</span>
          </div>
          <div class="tax-bar-track">
            <div class="tax-bar-fill" style="width:${medPct.toFixed(1)}%; background:${medicalSpend > medThresh3 ? 'var(--col-income)' : '#e11d48'};"></div>
          </div>
          <div class="tax-gauge-sub">
            <span>${medicalSpend > medThresh3 ? `문턱 초과 +${fmtNum(medExcess)}원 → 예상 세액공제 +${fmtNum(estMedCredit)}원` : `문턱까지 ${fmtNum(Math.max(0, medThresh3 - medicalSpend))}원 남음`}</span>
            <span>카드·현금 소득공제에도 중복 합산됨</span>
          </div>
        </div>

        <div class="detail-table-wrap" style="border:1px solid var(--border); border-radius:10px; margin-top:6px;">
          <table class="detail-table" style="min-width:420px;">
            <thead>
              <tr>
                <th>세액공제 항목</th>
                <th>카드소득공제 중복</th>
                <th>${y}년 지출 누적</th>
                <th>예상 세액공제</th>
              </tr>
            </thead>
            <tbody>
              <tr><td class="td-main">보장성 보험료 (12%)</td><td><span class="cat-mgr-count">카드 제외</span></td><td>${fmtNum(insuranceSpend)}원</td><td class="td-main" style="color:var(--col-income);">+${fmtNum(estInsCredit)}원</td></tr>
              <tr><td class="td-main">의료비 (15%)</td><td><span class="cat-mgr-count" style="color:var(--col-income); border-color:var(--col-income);">중복 가능</span></td><td>${fmtNum(medicalSpend)}원</td><td class="td-main" style="color:var(--col-income);">+${fmtNum(estMedCredit)}원</td></tr>
              <tr><td class="td-main">교육비 (15%)</td><td><span class="cat-mgr-count">선택(미취학·교복)</span></td><td>${fmtNum(educationSpend)}원</td><td class="td-main" style="color:var(--col-income);">+${fmtNum(estEduCredit)}원</td></tr>
              <tr><td class="td-main">기부금 (15~30%)</td><td><span class="cat-mgr-count">카드 제외</span></td><td>${fmtNum(donationSpend)}원</td><td class="td-main" style="color:var(--col-income);">+${fmtNum(estDonCredit)}원</td></tr>
              <tr><td class="td-main">월세 (${rentRate > 0 ? `${Math.round(rentRate * 100)}%` : '대상외'})</td><td><span class="cat-mgr-count">카드 제외</span></td><td>${fmtNum(rentSpend)}원</td><td class="td-main" style="color:var(--col-income);">+${fmtNum(estRentCredit)}원</td></tr>
              <tr style="background:var(--surface-2); font-weight:800;">
                <td class="td-main">특별 세액공제 합계</td>
                <td></td>
                <td>${fmtNum(insuranceSpend + medicalSpend + educationSpend + donationSpend + rentSpend)}원</td>
                <td class="td-main" style="color:var(--col-income);">+${fmtNum(totalSpecialCredit)}원</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>

    <!-- 3. 연금계좌 세액공제 납입 진행률 (연금저축 / IRP) -->
    <div class="tax-card ${isCardCollapsed('tax_card_pension_credit')}" data-tax-card-id="tax_card_pension_credit">
      <div class="tax-card-head" data-tax-card-toggle="tax_card_pension_credit">
        <span class="tax-card-head-left"><span class="tax-card-caret">▼</span><span>■ 연금계좌 세액공제 납입 진행률 <span style="font-size:11px; color:var(--text-muted); font-weight:600;">(증권·연금 탭 입금액 연동 · ${creditRateLabel})</span></span></span>
        <div style="display:flex; gap:5px; align-items:center; flex-wrap:wrap;">
          ${simToggleBtnHtml('pension', simPension)}
          <span class="cat-level-pill" style="color:var(--col-purple);">예상 세액공제 +${fmtNum(estPenCredit)}원</span>
        </div>
      </div>
      <div class="tax-card-body">
        <div class="tax-gauge-block">
          <div class="tax-gauge-top">
            <span>① 연금저축 (단독 600만원 한도)</span>
            <span style="color:var(--col-purple);">${penSavPct.toFixed(1)}% (${fmtNum(penTax.savYtd)} / 6,000,000원)</span>
          </div>
          <div class="tax-bar-track">
            <div class="tax-bar-fill" style="width:${penSavPct.toFixed(1)}%; background:var(--col-purple);"></div>
          </div>
          <div class="tax-gauge-sub">
            <span>연금저축 단독 잔여한도: ${fmtNum(penTax.savRem)}원</span>
            <span>만도 시 추가 환급 가능액: +${fmtNum(Math.round(penTax.savRem * creditRate))}원</span>
          </div>
        </div>

        <div class="tax-gauge-block">
          <div class="tax-gauge-top">
            <span>② 연금저축 + IRP 통합 (900만원 한도)</span>
            <span style="color:var(--col-income);">${penTotPct.toFixed(1)}% (${fmtNum(penTax.totalYtd)} / 9,000,000원)</span>
          </div>
          <div class="tax-bar-track">
            <div class="tax-bar-fill" style="width:${penTotPct.toFixed(1)}%; background:var(--col-income);"></div>
          </div>
          <div class="tax-gauge-sub">
            <span>연금저축 ${fmtNum(penTax.savYtd)}원 + IRP ${fmtNum(penTax.irpYtd)}원</span>
            <span>통합 잔여한도 ${fmtNum(penTax.totalRem)}원 (추가 환급 +${fmtNum(Math.round(penTax.totalRem * creditRate))}원)</span>
          </div>
        </div>
      </div>
    </div>

    <!-- 4. 금융소득종합과세 진행률 (설정 기준금액 · ISA/연금 분리과세 자동 제외) -->
    <div class="tax-card ${isCardCollapsed('tax_card_fin_tax')}" data-tax-card-id="tax_card_fin_tax">
      <div class="tax-card-head" data-tax-card-toggle="tax_card_fin_tax">
        <span class="tax-card-head-left"><span class="tax-card-caret">▼</span><span>■ 금융소득종합과세 진행률 <span style="font-size:11px; color:var(--text-muted); font-weight:600;">(연 ${fmtCompact(finTax.limit)}원 기준 · ISA·연금·비과세 자동 제외)</span></span></span>
        <span class="cat-level-pill" style="color:${finTaxTone};">${finTaxStatusPill}</span>
      </div>
      <div class="tax-card-body">
        <div class="tax-gauge-block">
          <div class="tax-gauge-top">
            <span>종합과세 대상 금융소득 (세전 환산 / ${fmtCompact(finTax.limit)}원)</span>
            <span style="color:${finTaxTone};">${finTax.grossPct.toFixed(1)}% (${fmtNum(finTax.taxableGrossEst)} / ${fmtNum(finTax.limit)}원)</span>
          </div>
          <div class="tax-bar-track">
            <div class="tax-bar-fill" style="width:${finTaxBarPct.toFixed(1)}%; background:${finTaxTone};"></div>
          </div>
          <div class="tax-gauge-sub">
            <span>세후 실수령 과세소득: ${fmtNum(finTax.taxableTotal)}원 (${finTax.pct.toFixed(1)}%) · 국내 ${finTax.domTaxRatePct ?? 15.4}% / 해외 ${finTax.forTaxRatePct ?? 15}% 기준</span>
            <span>${finTax.isGrossExceeded ? `${fmtCompact(finTax.limit)}원 초과분 +${fmtNum(finTax.taxableGrossEst - finTax.limit)}원 (종소세 합산 대상)` : `기준까지 약 ${fmtNum(finTax.grossRemaining)}원 여유`}</span>
          </div>
        </div>

        <div class="detail-table-wrap" style="border:1px solid var(--border); border-radius:10px; margin-top:6px;">
          <table class="detail-table" style="min-width:440px;">
            <thead>
              <tr>
                <th>금융소득 구분</th>
                <th>과세 방식</th>
                <th>세부 내역 (${y}.01~${pad2(m)})</th>
                <th>실수령 누적</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td class="td-main">일반계좌 · 은행 이자/배당</td>
                <td><span class="cat-mgr-count" style="color:var(--col-expense); border-color:var(--col-expense);">종합과세 포함</span></td>
                <td style="text-align:left; font-size:11px; color:var(--text-muted);">증권배당 ${fmtCompact(finTax.taxableSecDiv)} · 증권이자 ${fmtCompact(finTax.taxableSecInt)} · 예적금/은행 ${fmtCompact(finTax.taxableBankInt)}</td>
                <td class="td-main" style="color:${finTaxTone};">${fmtNum(finTax.taxableTotal)}원</td>
              </tr>
              <tr>
                <td class="td-main">ISA · 연금 · 비과세 예적금</td>
                <td><span class="cat-mgr-count" style="color:var(--col-income); border-color:var(--col-income);">분리·비과세 제외</span></td>
                <td style="text-align:left; font-size:11px; color:var(--text-muted);">ISA ${fmtCompact(finTax.isaTotal)} · 연금/IRP ${fmtCompact(finTax.pensionAcctTotal)} · 비과세/저율예적금 ${fmtCompact(finTax.taxFreeDepTotal)}</td>
                <td class="td-main" style="color:var(--col-income);">${fmtNum(finTax.exemptTotal)}원</td>
              </tr>
              <tr style="background:var(--surface-2); font-weight:800;">
                <td class="td-main">전체 금융소득 합계</td>
                <td><span class="cat-mgr-count">대시보드 일치</span></td>
                <td style="text-align:left; font-size:11px; color:var(--text-muted);">과세 ${finTax.totalAll > 0 ? ((finTax.taxableTotal / finTax.totalAll) * 100).toFixed(1) : '0.0'}% · 분리/비과세 ${finTax.totalAll > 0 ? ((finTax.exemptTotal / finTax.totalAll) * 100).toFixed(1) : '0.0'}%</td>
                <td class="td-main">${fmtNum(finTax.totalAll)}원</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>

    <!-- 5. 사적연금 저율 분리과세 진행률 (연 1,500만원 기준) -->
    <div class="tax-card ${isCardCollapsed('tax_card_pen_tax')}" data-tax-card-id="tax_card_pen_tax">
      <div class="tax-card-head" data-tax-card-toggle="tax_card_pen_tax">
        <span class="tax-card-head-left"><span class="tax-card-caret">▼</span><span>■ 사적연금 저율 분리과세 진행률 <span style="font-size:11px; color:var(--text-muted); font-weight:600;">(연 1,500만원 기준 · 3.3~5.5% 저율과세 구간 관리)</span></span></span>
        <span class="cat-level-pill" style="color:${penIncTone};">${penIncStatusPill}</span>
      </div>
      <div class="tax-card-body">
        <div class="tax-gauge-block">
          <div class="tax-gauge-top">
            <span>사적연금 과세 수령액 (세액공제분·운용수익 / 1,500만원)</span>
            <span style="color:${penIncTone};">${penIncTax.pct.toFixed(1)}% (${fmtNum(penIncTax.privateTaxable)} / 15,000,000원)</span>
          </div>
          <div class="tax-bar-track">
            <div class="tax-bar-fill" style="width:${penIncBarPct.toFixed(1)}%; background:${penIncTone};"></div>
          </div>
          <div class="tax-gauge-sub">
            <span>1,500만원 이하: 3.3~5.5% 저율 분리과세 · 초과 시 16.5% 분리과세 또는 종합소득 합산 선택</span>
            <span>${penIncTax.isExceeded ? `저율한도 초과 +${fmtNum(penIncTax.privateTaxable - penIncTax.limit)}원 (16.5% 분리과세 선택 유리 검토)` : `저율한도까지 ${fmtNum(penIncTax.remaining)}원 여유`}</span>
          </div>
        </div>

        <div class="detail-table-wrap" style="border:1px solid var(--border); border-radius:10px; margin-top:6px;">
          <table class="detail-table" style="min-width:440px;">
            <thead>
              <tr>
                <th>연금소득 구분</th>
                <th>과세 · 한도 적용</th>
                <th>세부 내역 (${y}.01~${pad2(m)})</th>
                <th>수령 누적</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td class="td-main">사적연금 과세 (세액공제분·운용수익)</td>
                <td><span class="cat-mgr-count" style="color:var(--col-purple); border-color:var(--col-purple);">1,500만 한도 포함</span></td>
                <td style="text-align:left; font-size:11px; color:var(--text-muted);">연금저축·IRP 과세 재원 (연 1,500만 이하 3.3~5.5% · 건보료 제외)</td>
                <td class="td-main" style="color:${penIncTone};">${fmtNum(penIncTax.privateTaxable)}원</td>
              </tr>
              <tr>
                <td class="td-main">비과세 · 퇴직금 원금</td>
                <td><span class="cat-mgr-count" style="color:var(--col-income); border-color:var(--col-income);">한도 제외 (비과세/감면)</span></td>
                <td style="text-align:left; font-size:11px; color:var(--text-muted);">비과세 원금 ${fmtCompact(penIncTax.privateNonTaxable)} · 퇴직금 원금 ${fmtCompact(penIncTax.severancePrincipal)} (퇴직소득세 30~40% 감면)</td>
                <td class="td-main" style="color:var(--col-income);">${fmtNum(penIncTax.exemptPrivateTotal)}원</td>
              </tr>
              <tr>
                <td class="td-main">공적연금 (국민연금 등)</td>
                <td><span class="cat-mgr-count" style="color:var(--col-expense); border-color:var(--col-expense);">종소세 합산 (한도 제외)</span></td>
                <td style="text-align:left; font-size:11px; color:var(--text-muted);">2002년 이후 납입분 종합과세 · 건강보험료 소득월액 반영</td>
                <td class="td-main">${fmtNum(penIncTax.publicPension)}원</td>
              </tr>
              <tr style="background:var(--surface-2); font-weight:800;">
                <td class="td-main">전체 연금소득 합계</td>
                <td><span class="cat-mgr-count">대시보드 일치</span></td>
                <td style="text-align:left; font-size:11px; color:var(--text-muted);">연금계좌 출금 [연금수령] 연동 + 수입 탭 연금소득 자동 합산</td>
                <td class="td-main">${fmtNum(penIncTax.totalAll)}원</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>

    <!-- 6. 급여 공제항목 연간 누적표 -->
    <div class="tax-card ${isCardCollapsed('tax_card_payroll')}" data-tax-card-id="tax_card_payroll">
      <div class="tax-card-head" data-tax-card-toggle="tax_card_payroll">
        <span class="tax-card-head-left"><span class="tax-card-caret">▼</span><span>■ ${simPayroll ? `${prevY}년 급여 공제항목 (예상 시뮬)` : `${y}년 급여 공제항목 누적 현황`} <span style="font-size:11px; color:var(--text-muted); font-weight:600;">(4대보험 전액 소득공제 · 기납부세액)</span></span></span>
        <div style="display:flex; gap:5px; align-items:center; flex-wrap:wrap;">
          ${simToggleBtnHtml('payroll', simPayroll)}
          <button type="button" class="btn-mini accent" id="taxJumpPayrollBtn">+ 급여명세서 등록</button>
        </div>
      </div>
      <div class="tax-card-body">
        <div class="detail-table-wrap" style="border:1px solid var(--border); border-radius:10px;">
          <table class="detail-table" style="min-width:440px;">
            <thead>
              <tr>
                <th>공제 항목</th>
                <th>연말정산 구분</th>
                <th>당월 (${m}월)</th>
                <th>${simPayroll ? `${prevY}년 전체 (예상)` : `${y}년 누적 (1~${m}월)`}</th>
              </tr>
            </thead>
            <tbody>
              <tr><td class="td-main">소득세</td><td><span class="payroll-link-pill">기납부세액</span></td><td>${fmtNum(curDed.incomeTax)}원</td><td class="td-main" style="color:var(--col-purple);">${fmtNum(effYtdDed.incomeTax)}원</td></tr>
              <tr><td class="td-main">지방소득세</td><td><span class="payroll-link-pill">기납부세액</span></td><td>${fmtNum(curDed.localIncomeTax)}원</td><td class="td-main" style="color:var(--col-purple);">${fmtNum(effYtdDed.localIncomeTax)}원</td></tr>
              <tr><td class="td-main">국민연금${effYtdVolNps > 0 ? `<div style="font-size:10px; font-weight:600; color:var(--col-purple); margin-top:2px;">급여 ${fmtCompact(effYtdPayrollNps)} + 임의·추납 ${fmtCompact(effYtdVolNps)} (${effVolNpsCount}건)</div>` : ''}</td><td><span class="cat-mgr-count">연금보험료 공제 100%</span></td><td>${fmtNum(curDed.nationalPension)}원</td><td class="td-main">${fmtNum(effYtdDed.nationalPension)}원</td></tr>
              <tr><td class="td-main">건강보험</td><td><span class="cat-mgr-count">특별소득공제 100%</span></td><td>${fmtNum(curDed.healthInsurance)}원</td><td class="td-main">${fmtNum(effYtdDed.healthInsurance)}원</td></tr>
              <tr><td class="td-main">장기요양보험</td><td><span class="cat-mgr-count">특별소득공제 100%</span></td><td>${fmtNum(curDed.longTermCare)}원</td><td class="td-main">${fmtNum(effYtdDed.longTermCare)}원</td></tr>
              <tr><td class="td-main">고용보험</td><td><span class="cat-mgr-count">특별소득공제 100%</span></td><td>${fmtNum(curDed.employmentInsurance)}원</td><td class="td-main">${fmtNum(effYtdDed.employmentInsurance)}원</td></tr>
              ${effYtdDed.other > 0 ? `<tr><td class="td-main">기타공제</td><td><span class="cat-mgr-count">비공제/기타</span></td><td>${fmtNum(curDed.other)}원</td><td>${fmtNum(effYtdDed.other)}원</td></tr>` : ''}
              <tr style="background:var(--surface-2); font-weight:800;">
                <td class="td-main">합계 (세금 ${fmtCompact(effYtdPrepaidTax)} · 4대보험 ${fmtCompact(effYtdSocialIns)})</td>
                <td></td>
                <td class="td-main">${fmtNum(curDed.incomeTax + curDed.localIncomeTax + curDed.nationalPension + curDed.healthInsurance + curDed.longTermCare + curDed.employmentInsurance + curDed.other)}원</td>
                <td class="td-main" style="color:var(--col-expense);">${fmtNum(effYtdPrepaidTax + effYtdSocialIns + effYtdDed.other)}원</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div style="font-size:11px; font-weight:700; color:var(--text-muted); margin-top:9px;">${y}년 월별 급여명세서 등록 현황 (${monthCnt}/12개월)</div>
        <div class="tax-month-grid">${monthCellsHtml}</div>
      </div>
    </div>
  `;

  // v37.66: Contract Salary Card & History Drawer Event Bindings (defensive + auto-load + expectedRaisePct + immediate save)
  const cSalInp = document.getElementById('taxContractSalaryInput');
  if (cSalInp) {
    cSalInp.addEventListener('input', () => {
      const fmt = formatCommaInputStr(cSalInp.value, false);
      if (cSalInp.value !== fmt) cSalInp.value = fmt;
    });
    cSalInp.addEventListener('keydown', e => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const btn = document.getElementById('saveTaxContractSalaryBtn');
        if (btn) btn.click();
      }
    });
  }
  const saveCSalBtn = document.getElementById('saveTaxContractSalaryBtn');
  if (saveCSalBtn) {
    saveCSalBtn.addEventListener('click', () => {
      const v = Math.round(parseNum(cSalInp && cSalInp.value) || 0);
      if (!(v > 0)) { showToast('올바른 계약연봉을 입력하세요.'); return; }
      const hMap = getSalaryHistoryMap();
      const prevCur = hMap[yStr] || {};
      const prevY = hMap[prevYStr] || null;
      const curSt = prevCur.status || 'confirmed';
      let nextExpPct = parseOptionalPctInput(prevCur.expectedRaisePct);
      if (curSt === 'pending' && prevY && Number(prevY.contractSalary) > 0) {
        nextExpPct = Number((((v - Number(prevY.contractSalary)) / Number(prevY.contractSalary)) * 100).toFixed(2));
      }
      hMap[yStr] = {
        contractSalary: v,
        divN: Number(prevCur.divN) || (prevY && Number(prevY.divN)) || 12,
        status: curSt,
        expectedRaisePct: nextExpPct,
        bonusPct: Number(prevCur.bonusPct) || 0,
        bonusAmount: Number(prevCur.bonusAmount) || 0,
        retroMonths: Number(prevCur.retroMonths) || 0,
        memo: String(prevCur.memo || ''),
        updatedAt: Date.now()
      };
      if (typeof ensureSalaryHistory === 'function') ensureSalaryHistory(state);
      taxSalaryEditYear = y;
      persistStateNow();
      renderTaxProgressSubAnalysis();
      showToast(`${y}년 계약연봉 ${fmtNum(v)}원이 저장되었습니다.`);
    });
  }
  const toggleCurStatusBtn = document.getElementById('toggleCurContractStatusBtn');
  if (toggleCurStatusBtn) {
    toggleCurStatusBtn.addEventListener('click', () => {
      const hMap = getSalaryHistoryMap();
      if (!hMap[yStr]) return;
      const nextStatus = hMap[yStr].status === 'pending' ? 'confirmed' : 'pending';
      hMap[yStr].status = nextStatus;
      if (nextStatus === 'pending' && parseOptionalPctInput(hMap[yStr].expectedRaisePct) === null && prevContractEntry && Number(prevContractEntry.contractSalary) > 0) {
        const pCs = Number(prevContractEntry.contractSalary);
        hMap[yStr].expectedRaisePct = Number((((Number(hMap[yStr].contractSalary) - pCs) / pCs) * 100).toFixed(2));
      }
      hMap[yStr].updatedAt = Date.now();
      persistStateNow();
      renderTaxProgressSubAnalysis();
      showToast(`${y}년 계약연봉 상태가 '${nextStatus === 'confirmed' ? '확정' : '협상전(임시)'}'으로 변경되었습니다.`);
    });
  }
  const carryBtn = document.getElementById('carryForwardContractBtn');
  if (carryBtn && prevContractEntry && prevContractEntry.contractSalary > 0) {
    carryBtn.addEventListener('click', () => {
      const hMap = getSalaryHistoryMap();
      hMap[yStr] = {
        contractSalary: prevContractEntry.contractSalary,
        divN: prevContractEntry.divN || 12,
        status: 'pending',
        expectedRaisePct: 0,
        bonusPct: 0,
        bonusAmount: 0,
        retroMonths: 0,
        memo: `${y - 1}년 연봉 이월 (협상전)`,
        updatedAt: Date.now()
      };
      if (typeof ensureSalaryHistory === 'function') ensureSalaryHistory(state);
      taxSalaryEditYear = y;
      persistStateNow();
      renderTaxProgressSubAnalysis();
      showToast(`${y - 1}년 계약연봉을 협상전으로 이월했습니다. 히스토리에서 예상 상승률(%)을 입력해 보세요.`);
    });
  }
  const toggleHistBtn = document.getElementById('toggleTaxSalaryHistBtn');
  if (toggleHistBtn) {
    toggleHistBtn.addEventListener('click', () => {
      taxSalaryHistoryOpen = !taxSalaryHistoryOpen;
      if (taxSalaryHistoryOpen) taxSalaryEditYear = y;
      renderTaxProgressSubAnalysis();
    });
  }
  const closeHistBtn = document.getElementById('closeTaxSalaryHistBtn');
  if (closeHistBtn) {
    closeHistBtn.addEventListener('click', () => {
      taxSalaryHistoryOpen = false;
      renderTaxProgressSubAnalysis();
    });
  }
  const addPrevYrBtn = document.getElementById('salHistAddPrevYearBtn');
  if (addPrevYrBtn) {
    addPrevYrBtn.addEventListener('click', () => {
      const existingYrs = Object.keys(getSalaryHistoryMap()).map(Number).filter(n => n > 2000);
      const minY = existingYrs.length ? Math.min(...existingYrs) : y;
      taxSalaryEditYear = minY - 1;
      taxSalaryHistoryOpen = true;
      renderTaxProgressSubAnalysis();
      const ci = document.getElementById('salHistContractInp');
      if (ci) ci.focus();
    });
  }
  const backCurYrBtn = document.getElementById('salHistBackToCurYearBtn');
  if (backCurYrBtn) {
    backCurYrBtn.addEventListener('click', () => {
      taxSalaryEditYear = y;
      renderTaxProgressSubAnalysis();
    });
  }

  // History form elements & helpers
  const shYearEl = document.getElementById('salHistYearInp');
  const shContractEl = document.getElementById('salHistContractInp');
  const shDivNEl = document.getElementById('salHistDivNInp');
  const shStatusEl = document.getElementById('salHistStatusSel');
  const shExpRaiseEl = document.getElementById('salHistExpRaiseInp');
  const shExpRaiseLbl = document.getElementById('salHistExpRaiseLbl');
  const shBonusPctEl = document.getElementById('salHistBonusPctInp');
  const shBonusAmtEl = document.getElementById('salHistBonusAmtInp');
  const shRetroMoEl = document.getElementById('salHistRetroMoInp');
  const shPrevEl = document.getElementById('salHistPreviewStrip');
  const shLoadYrBtn = document.getElementById('salHistLoadYearBtn');
  const shTitleEl = document.getElementById('salHistFormTitle');
  const shDelBtnDyn = document.getElementById('salHistDelCurBtn');

  const getValidTypedSalYear = () => {
    const raw = Math.round(Number(shYearEl && shYearEl.value));
    return (Number.isFinite(raw) && raw >= 2000 && raw <= 2100) ? raw : editYearNum;
  };

  const syncExpRaiseFieldState = (yr, prevE) => {
    if (!shExpRaiseEl) return;
    const isPend = (shStatusEl && shStatusEl.value === 'pending');
    shExpRaiseEl.disabled = !isPend;
    const prevCsVal = Math.max(0, Math.round(Number(prevE && prevE.contractSalary) || 0));
    if (shExpRaiseLbl) {
      shExpRaiseLbl.textContent = isPend
        ? `예상 상승률 (% · ${prevCsVal > 0 ? '전년대비' : '전년필요'})`
        : '예상 상승률 (협상전 기록)';
    }
    shExpRaiseEl.placeholder = prevCsVal > 0 ? '예: 4.5' : '전년 입력 필요';
  };

  const updateSalHistPreview = () => {
    if (!shPrevEl) return;
    try {
      const hMapCur = getSalaryHistoryMap();
      const yr = getValidTypedSalYear();
      const cs = parseNum(shContractEl && shContractEl.value) || 0;
      const divN = Math.max(1, Math.min(24, Number(shDivNEl && shDivNEl.value) || 12));
      const curSt = (shStatusEl && shStatusEl.value === 'pending') ? 'pending' : 'confirmed';
      const expPct = parseOptionalPctInput(shExpRaiseEl && shExpRaiseEl.value);
      const bPct = Math.max(0, Number(shBonusPctEl && shBonusPctEl.value) || 0);
      const bMan = Math.max(0, parseNum(shBonusAmtEl && shBonusAmtEl.value) || 0);
      const rMo = Math.max(0, Math.min(12, Math.round(Number(shRetroMoEl && shRetroMoEl.value) || 0)));
      const prevE = hMapCur[String(yr - 1)] || null;
      const targetSaved = hMapCur[String(yr)] || null;

      syncExpRaiseFieldState(yr, prevE);

      const mCalc = calcSalaryYearMetrics({
        contractSalary: cs, divN, status: curSt,
        expectedRaisePct: expPct,
        bonusPct: bPct, bonusAmount: bMan, retroMonths: rMo
      }, prevE);

      if (shBonusAmtEl) {
        shBonusAmtEl.placeholder = mCalc.autoBonusAmt > 0
          ? `자동 ${fmtNum(mCalc.autoBonusAmt)}원`
          : '자동 계산';
      }
      if (shTitleEl) shTitleEl.textContent = `✏️ ${yr}년 연봉·성과금·소급 상세 설정`;
      const dynSaveBtn = document.getElementById('salHistSaveDetailBtn');
      if (dynSaveBtn) dynSaveBtn.textContent = `${yr}년 상세 저장`;
      if (shDelBtnDyn) shDelBtnDyn.style.display = targetSaved ? '' : 'none';
      if (shLoadYrBtn) {
        const yrDiff = yr !== editYearNum;
        shLoadYrBtn.style.display = yrDiff ? '' : 'none';
        if (yrDiff) shLoadYrBtn.textContent = targetSaved ? '불러오기' : '빈칸 전환';
      }
      document.querySelectorAll('#taxSalaryHistoryBox [data-sal-div-n]').forEach(b => {
        b.classList.toggle('active', Number(b.dataset.salDivN) === Number(shDivNEl && shDivNEl.value));
      });

      const diffWarnHtml = (yr !== editYearNum)
        ? `<span style="width:100%; font-size:10.5px; color:#d97706; font-weight:800;">※ 현재 입력값은 ${editYearNum}년 기준입니다. ${targetSaved ? `(${yr}년 기존 기록 있음 — 상단 [불러오기]로 확인)` : `(그대로 저장 시 ${yr}년 신규 생성)`}</span>`
        : '';
      const noPrevWarn = (curSt === 'pending' && expPct !== null && !(mCalc.prevCs > 0))
        ? `<span style="width:100%; font-size:10.5px; color:var(--text-muted); font-weight:700;">※ ${yr - 1}년 계약연봉이 아직 없어 예상 연봉 자동 계산이 대기 중입니다.</span>`
        : '';

      if (!(mCalc.hasContract)) {
        shPrevEl.innerHTML = `<span style="color:var(--text-muted);">${yr}년 계약연봉${curSt === 'pending' ? ' 또는 예상 상승률(%)' : ''}을 입력하면 1/${divN} 기본급, 성과금(x%), 전년 대비 인상률 및 소급 차액이 자동 계산됩니다.</span>${noPrevWarn}${diffWarnHtml}`;
        return;
      }
      const bonusPrevLabel = mCalc.manualBonus > 0
        ? `성과금(직접보정) <strong style="color:var(--col-asset);">${fmtNum(mCalc.bonusAmt)}원</strong>`
        : (mCalc.bonusAmt > 0
          ? (mCalc.bonusBaseSource === 'prev'
            ? `성과금(${yr - 1}년 기본급 ${fmtCompact(mCalc.prevBaseUnit)} × ${mCalc.bonusPct}%) <strong style="color:var(--col-asset);">${fmtNum(mCalc.bonusAmt)}원</strong>`
            : `성과금(당해임시 ${mCalc.bonusPct}% · ${yr - 1}년 미입력) <strong style="color:var(--col-asset);">${fmtNum(mCalc.bonusAmt)}원</strong>`)
          : '성과금 0원');
      const simTag = mCalc.status === 'pending' ? ' (협상전 예상)' : '';
      const leftParts = [
        `1/${mCalc.divN} 기본급 <strong style="color:var(--col-teal);">${fmtNum(mCalc.baseUnit)}원</strong>${simTag}`,
        bonusPrevLabel,
        `연간 총보상 <strong style="color:var(--text);">${fmtNum(mCalc.totalPlannedComp)}원</strong>`
      ];
      const rightParts = [];
      if (mCalc.raisePct !== null) {
        const rSgn = mCalc.raiseAmt >= 0 ? '+' : '-';
        const rCol = mCalc.status === 'pending'
          ? '#d97706'
          : (mCalc.raiseAmt >= 0 ? 'var(--col-income)' : 'var(--col-expense)');
        if (mCalc.status === 'confirmed' && mCalc.expectedRaisePct !== null) {
          const eSgn = mCalc.expectedRaisePct >= 0 ? '+' : '';
          rightParts.push(`예상 ${eSgn}${fmtSalPctClean(mCalc.expectedRaisePct)}% → 확정 <strong style="color:${rCol};">${rSgn}${Math.abs(mCalc.raisePct).toFixed(2)}% (${rSgn}${fmtNum(Math.abs(mCalc.raiseAmt))}원)</strong>`);
        } else {
          const pref = mCalc.status === 'pending' ? '예상 ' : '전년비 ';
          rightParts.push(`${pref}<strong style="color:${rCol};">${rSgn}${Math.abs(mCalc.raisePct).toFixed(2)}% (${rSgn}${fmtNum(Math.abs(mCalc.raiseAmt))}원)</strong>`);
        }
      }
      if (mCalc.monthlyDiff !== null && mCalc.retroMonths > 0) {
        const mSgn = mCalc.monthlyDiff >= 0 ? '+' : '-';
        const rLbl = mCalc.status === 'pending' ? '예상 소급' : '소급';
        rightParts.push(`${rLbl}(${mCalc.retroMonths}개월) <strong style="color:var(--col-purple);">${mSgn}${fmtNum(Math.abs(mCalc.estRetroAmt))}원</strong> (월 ${mSgn}${fmtNum(Math.abs(mCalc.monthlyDiff))}원)`);
      }
      shPrevEl.innerHTML = `<span>${leftParts.join(' · ')}</span>${rightParts.length ? `<span>${rightParts.join(' · ')}</span>` : ''}${noPrevWarn}${diffWarnHtml}`;
    } catch (err) {
      if (typeof console !== 'undefined' && console.warn) console.warn('[salHistPreview]', err);
    }
  };

  const switchSalHistEditYear = (yr, focusTargetId = 'salHistContractInp') => {
    taxSalaryEditYear = yr;
    taxSalaryHistoryOpen = true;
    renderTaxProgressSubAnalysis();
    const targetEl = focusTargetId ? document.getElementById(focusTargetId) : null;
    if (targetEl) {
      targetEl.focus();
      if (focusTargetId === 'salHistYearInp' && typeof targetEl.select === 'function') {
        try { targetEl.select(); } catch (e) {}
      }
    }
  };

  if (shLoadYrBtn) {
    shLoadYrBtn.addEventListener('click', () => switchSalHistEditYear(getValidTypedSalYear(), 'salHistContractInp'));
  }
  if (shYearEl) {
    const handleYearAutoSwitch = () => {
      const rawStr = String(shYearEl.value || '').trim();
      if (/^\d{4}$/.test(rawStr)) {
        const yr = Number(rawStr);
        if (yr >= 2000 && yr <= 2100 && yr !== editYearNum) {
          switchSalHistEditYear(yr, 'salHistYearInp');
          return;
        }
      }
      updateSalHistPreview();
    };
    shYearEl.addEventListener('input', handleYearAutoSwitch);
    shYearEl.addEventListener('change', handleYearAutoSwitch);
    shYearEl.addEventListener('keydown', e => {
      if (e.key === 'Enter') {
        e.preventDefault();
        switchSalHistEditYear(getValidTypedSalYear(), 'salHistContractInp');
      }
    });
  }

  // Bidirectional Expected Raise % <-> Contract Salary (pending mode)
  if (shExpRaiseEl) {
    const handleExpRaiseChange = () => {
      if ((shStatusEl && shStatusEl.value) !== 'pending') { updateSalHistPreview(); return; }
      const yr = getValidTypedSalYear();
      const prevE = getSalaryHistoryMap()[String(yr - 1)] || null;
      const prevCs = Math.max(0, Math.round(Number(prevE && prevE.contractSalary) || 0));
      const pct = parseOptionalPctInput(shExpRaiseEl.value);
      if (prevCs > 0 && pct !== null && shContractEl) {
        const estCs = Math.max(0, Math.round(prevCs * (1 + pct / 100)));
        shContractEl.value = estCs > 0 ? fmtNum(estCs) : '';
      }
      updateSalHistPreview();
    };
    shExpRaiseEl.addEventListener('input', handleExpRaiseChange);
    shExpRaiseEl.addEventListener('change', handleExpRaiseChange);
  }
  if (shContractEl) {
    shContractEl.addEventListener('input', () => {
      const fmt = formatCommaInputStr(shContractEl.value, false);
      if (shContractEl.value !== fmt) shContractEl.value = fmt;
      if ((shStatusEl && shStatusEl.value) === 'pending' && shExpRaiseEl) {
        const yr = getValidTypedSalYear();
        const prevE = getSalaryHistoryMap()[String(yr - 1)] || null;
        const prevCs = Math.max(0, Math.round(Number(prevE && prevE.contractSalary) || 0));
        const cs = Math.max(0, Math.round(parseNum(shContractEl.value) || 0));
        if (prevCs > 0) {
          shExpRaiseEl.value = cs > 0 ? fmtSalPctClean(((cs - prevCs) / prevCs) * 100) : '';
        }
      }
      updateSalHistPreview();
    });
  }
  if (shBonusAmtEl) {
    shBonusAmtEl.addEventListener('input', () => {
      const fmt = formatCommaInputStr(shBonusAmtEl.value, false);
      if (shBonusAmtEl.value !== fmt) shBonusAmtEl.value = fmt;
      updateSalHistPreview();
    });
  }
  if (shStatusEl) {
    shStatusEl.addEventListener('change', () => {
      const yr = getValidTypedSalYear();
      const prevE = getSalaryHistoryMap()[String(yr - 1)] || null;
      const prevCs = Math.max(0, Math.round(Number(prevE && prevE.contractSalary) || 0));
      if (shStatusEl.value === 'pending' && shExpRaiseEl && String(shExpRaiseEl.value || '').trim() === '' && prevCs > 0) {
        const cs = Math.max(0, Math.round(parseNum(shContractEl && shContractEl.value) || 0));
        if (cs > 0) {
          shExpRaiseEl.value = fmtSalPctClean(((cs - prevCs) / prevCs) * 100);
        }
      }
      updateSalHistPreview();
    });
  }
  [shDivNEl, shBonusPctEl, shRetroMoEl].forEach(el => {
    if (!el) return;
    el.addEventListener('input', updateSalHistPreview);
    el.addEventListener('change', updateSalHistPreview);
  });
  document.querySelectorAll('#taxSalaryHistoryBox [data-sal-div-n]').forEach(btn => {
    btn.addEventListener('click', () => {
      if (shDivNEl) shDivNEl.value = btn.dataset.salDivN;
      document.querySelectorAll('#taxSalaryHistoryBox [data-sal-div-n]').forEach(b => b.classList.toggle('active', b === btn));
      updateSalHistPreview();
    });
  });

  if (taxSalaryHistoryOpen) {
    updateSalHistPreview();
  }

  // Save & Delete bindings (always registered independently of preview)
  const shSaveBtn = document.getElementById('salHistSaveDetailBtn');
  if (shSaveBtn) {
    shSaveBtn.addEventListener('click', () => {
      try {
        const yrNum = Math.round(Number(shYearEl && shYearEl.value) || editYearNum);
        if (yrNum < 2000 || yrNum > 2100) { showToast('올바른 연도(2000~2100)를 입력하세요.'); return; }
        const hMap = getSalaryHistoryMap();
        const prevE = hMap[String(yrNum - 1)] || null;
        const prevCs = Math.max(0, Math.round(Number(prevE && prevE.contractSalary) || 0));
        const status = (shStatusEl && shStatusEl.value === 'pending') ? 'pending' : 'confirmed';
        const expectedRaisePct = parseOptionalPctInput(shExpRaiseEl && shExpRaiseEl.value);
        let cs = Math.max(0, Math.round(parseNum(shContractEl && shContractEl.value) || 0));
        if (!(cs > 0) && status === 'pending' && prevCs > 0 && expectedRaisePct !== null) {
          cs = Math.max(0, Math.round(prevCs * (1 + expectedRaisePct / 100)));
        }
        if (!(cs > 0)) {
          showToast(status === 'pending' ? '계약연봉 또는 예상 상승률(% · 전년연봉 필요)을 입력하세요.' : '계약연봉을 입력하세요.');
          return;
        }
        const divN = Math.max(1, Math.min(24, Number(shDivNEl && shDivNEl.value) || 12));
        const bonusPct = Math.max(0, Number(shBonusPctEl && shBonusPctEl.value) || 0);
        const bonusAmount = Math.max(0, Math.round(parseNum(shBonusAmtEl && shBonusAmtEl.value) || 0));
        const retroMonths = Math.max(0, Math.min(12, Math.round(Number(shRetroMoEl && shRetroMoEl.value) || 0)));
        const memo = String((document.getElementById('salHistMemoInp') && document.getElementById('salHistMemoInp').value) || '').trim();

        hMap[String(yrNum)] = {
          contractSalary: cs,
          divN,
          status,
          expectedRaisePct,
          bonusPct,
          bonusAmount,
          retroMonths,
          memo,
          updatedAt: Date.now()
        };
        if (typeof ensureSalaryHistory === 'function') ensureSalaryHistory(state);
        taxSalaryEditYear = yrNum;
        persistStateNow();
        renderTaxProgressSubAnalysis();
        const stTxt = status === 'pending' && expectedRaisePct !== null
          ? ` · 예상 ${expectedRaisePct >= 0 ? '+' : ''}${fmtSalPctClean(expectedRaisePct)}%`
          : (status === 'pending' ? ' · 협상전' : '');
        showToast(`${yrNum}년 계약연봉(${fmtNum(cs)}원 · 1/${divN}${stTxt}${bonusPct > 0 ? ` · 성과 ${bonusPct}%` : ''})이 저장되었습니다.`);
      } catch (err) {
        showToast(`저장 중 오류: ${err && err.message ? err.message : err}`, { type: 'error' });
      }
    });
  }

  const deleteSalYearEntry = (targetYStr) => {
    const hMap = getSalaryHistoryMap();
    if (!hMap[targetYStr]) return;
    if (!confirm(`${targetYStr}년 계약연봉 기록을 삭제하시겠습니까? (급여명세서 내역은 유지됩니다)`)) return;
    delete hMap[targetYStr];
    if (String(taxSalaryEditYear) === targetYStr) taxSalaryEditYear = y;
    persistStateNow();
    renderTaxProgressSubAnalysis();
    showToast(`${targetYStr}년 계약연봉 기록이 삭제되었습니다.`);
  };
  const shDelCurBtn = document.getElementById('salHistDelCurBtn');
  if (shDelCurBtn) shDelCurBtn.addEventListener('click', () => deleteSalYearEntry(String(getValidTypedSalYear())));

  document.querySelectorAll('#taxSalaryHistoryBox [data-edit-sal-row]').forEach(row => {
    row.addEventListener('click', e => {
      if (e.target && e.target.closest && e.target.closest('[data-del-sal-year]')) return;
      const targetYr = Number(row.dataset.editSalRow) || y;
      switchSalHistEditYear(targetYr, 'salHistContractInp');
    });
  });
  document.querySelectorAll('#taxSalaryHistoryBox [data-edit-sal-year]').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      const targetYr = Number(btn.dataset.editSalYear) || y;
      switchSalHistEditYear(targetYr, 'salHistContractInp');
    });
  });
  document.querySelectorAll('#taxSalaryHistoryBox [data-del-sal-year]').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      deleteSalYearEntry(btn.dataset.delSalYear);
    });
  });

  const salInp = document.getElementById('taxRefSalaryInput');
  if (salInp) {
    salInp.addEventListener('input', () => {
      const fmt = formatCommaInputStr(salInp.value, false);
      if (salInp.value !== fmt) salInp.value = fmt;
    });
  }
  const saveSalBtn = document.getElementById('saveTaxRefSalaryBtn');
  if (saveSalBtn) {
    saveSalBtn.addEventListener('click', () => {
      const v = parseNum(document.getElementById('taxRefSalaryInput').value);
      if (!(v > 0)) { showToast('올바른 예상 연간 총급여를 입력하세요.'); return; }
      state.annualSalaryOverride = v;
      saveState();
      renderTaxProgressSubAnalysis();
      showToast(`기준 연간 총급여가 ${fmtNum(v)}원으로 적용되었습니다.`);
    });
  }
  const resetSalBtn = document.getElementById('resetTaxRefSalaryBtn');
  if (resetSalBtn) {
    resetSalBtn.addEventListener('click', () => {
      state.annualSalaryOverride = 0;
      saveState();
      renderTaxProgressSubAnalysis();
      showToast('기준 연간 총급여를 자동 추정 모드로 전환했습니다.');
    });
  }
  const toggleSettleDetail = () => {
    taxSettlementDetailOpen = !taxSettlementDetailOpen;
    const box = document.getElementById('taxSettlementDetailBox');
    const btn = document.getElementById('toggleTaxSettleDetailBtn');
    if (box) box.style.display = taxSettlementDetailOpen ? '' : 'none';
    if (btn) btn.textContent = taxSettlementDetailOpen ? '내역 ▴' : '내역 ▾';
  };
  const settleBarEl = document.getElementById('taxSettlementBar');
  if (settleBarEl) settleBarEl.addEventListener('click', toggleSettleDetail);
  const settleToggleBtn = document.getElementById('toggleTaxSettleDetailBtn');
  if (settleToggleBtn) {
    settleToggleBtn.addEventListener('click', e => {
      e.stopPropagation();
      toggleSettleDetail();
    });
  }
  const openTaxMapBtn = document.getElementById('taxOpenMapSettingsBtn');
  if (openTaxMapBtn) {
    openTaxMapBtn.addEventListener('click', e => {
      e.stopPropagation();
      if (typeof openTaxMappingModal === 'function') openTaxMappingModal();
    });
  }
  const jumpBtn2 = document.getElementById('taxJumpPayrollBtn');
  if (jumpBtn2) {
    jumpBtn2.addEventListener('click', e => {
      e.stopPropagation();
      const inputNav = document.querySelector('.nav-btn[data-tab="input"]');
      if (inputNav) inputNav.click();
      const incTypeBtn = document.querySelector('.input-type-btn[data-input-type="income"]');
      if (incTypeBtn) incTypeBtn.click();
      setIncomeInputSubMode('payroll');
    });
  }

  // v37.93: 전년 실적 기준 시뮬레이션 토글 (항목별 / 전체)
  document.querySelectorAll('#expenseAnalysisContainer [data-tax-prev-sim]').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      const k = btn.dataset.taxPrevSim;
      if (Object.prototype.hasOwnProperty.call(taxPrevYearSimState, k)) {
        taxPrevYearSimState[k] = !taxPrevYearSimState[k];
        renderTaxProgressSubAnalysis();
      }
    });
  });
  const toggleAllSimBtn = document.getElementById('toggleAllTaxPrevSimBtn');
  if (toggleAllSimBtn) {
    toggleAllSimBtn.addEventListener('click', () => {
      const nextVal = !allPrevSimOn;
      Object.keys(taxPrevYearSimState).forEach(k => { taxPrevYearSimState[k] = nextVal; });
      renderTaxProgressSubAnalysis();
    });
  }

  // Card-by-card collapse/expand toggles
  document.querySelectorAll('#expenseAnalysisContainer [data-tax-card-toggle]').forEach(hdr => {
    hdr.addEventListener('click', e => {
      if (e.target && e.target.closest('[data-tax-prev-sim]')) return;
      const cid = hdr.dataset.taxCardToggle;
      const card = hdr.closest('.tax-card');
      if (!card) return;
      const nowCollapsed = card.classList.toggle('collapsed');
      if (nowCollapsed) taxCardCollapsedSet.add(cid);
      else taxCardCollapsedSet.delete(cid);
    });
  });
  const expAllTaxBtn = document.getElementById('expandAllTaxCardsBtn');
  if (expAllTaxBtn) {
    expAllTaxBtn.addEventListener('click', () => {
      taxCardCollapsedSet.clear();
      document.querySelectorAll('#expenseAnalysisContainer .tax-card').forEach(c => c.classList.remove('collapsed'));
    });
  }
  const colAllTaxBtn = document.getElementById('collapseAllTaxCardsBtn');
  if (colAllTaxBtn) {
    colAllTaxBtn.addEventListener('click', () => {
      document.querySelectorAll('#expenseAnalysisContainer .tax-card[data-tax-card-id]').forEach(c => {
        c.classList.add('collapsed');
        taxCardCollapsedSet.add(c.dataset.taxCardId);
      });
    });
  }

  // Comma formatting for housing & other deduction inputs
  ['taxHousingSavingInp', 'taxJeonseRepayInp', 'taxMortgageIntInp', 'taxYellowUmbrellaInp', 'taxLongTermFundInp', 'taxVentureInvestInp', 'taxOtherIncomeDedInp'].forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('input', () => {
      const fmt = formatCommaInputStr(el.value, false);
      if (el.value !== fmt) el.value = fmt;
    });
  });

  const yKey = String(y);
  const saveHousingBtn = document.getElementById('saveTaxHousingBtn');
  if (saveHousingBtn) {
    saveHousingBtn.addEventListener('click', () => {
      ensureTaxCategoryRules(state);
      const cur = Object.assign({}, state.taxExtraInputs[yKey] || {});
      const parseOpt = (id) => {
        const raw = String((document.getElementById(id) && document.getElementById(id).value) || '').trim();
        return raw === '' ? null : Math.max(0, parseNum(raw));
      };
      cur.housingSaving = parseOpt('taxHousingSavingInp');
      cur.jeonseRepay = parseOpt('taxJeonseRepayInp');
      cur.mortgageInterest = parseOpt('taxMortgageIntInp');
      const mLimEl = document.getElementById('taxMortgageLimitSel');
      cur.mortgageLimit = mLimEl ? (Number(mLimEl.value) || 20000000) : 20000000;
      state.taxExtraInputs[yKey] = cur;
      saveState();
      renderTaxProgressSubAnalysis();
      showToast(`${y}년 주택자금 소득공제 내역이 저장되었습니다.`);
    });
  }
  const resetHousingBtn = document.getElementById('resetTaxHousingBtn');
  if (resetHousingBtn) {
    resetHousingBtn.addEventListener('click', () => {
      ensureTaxCategoryRules(state);
      const cur = Object.assign({}, state.taxExtraInputs[yKey] || {});
      cur.housingSaving = null;
      cur.jeonseRepay = null;
      cur.mortgageInterest = null;
      state.taxExtraInputs[yKey] = cur;
      saveState();
      renderTaxProgressSubAnalysis();
      showToast(`${y}년 주택자금 항목을 자산·부채 원장 자동집계로 복원했습니다.`);
    });
  }
  const savePersonalDedBtn = document.getElementById('saveTaxPersonalDedBtn');
  if (savePersonalDedBtn) {
    savePersonalDedBtn.addEventListener('click', () => {
      ensureTaxCategoryRules(state);
      const cur = Object.assign({}, state.taxExtraInputs[yKey] || {});
      cur.personalConfigured = true;
      cur.personalSpouse = !!(document.getElementById('taxPersSpouseChk') && document.getElementById('taxPersSpouseChk').checked);
      cur.personalParents = Math.max(0, Math.min(10, Math.floor(Number(document.getElementById('taxPersParentsInp') && document.getElementById('taxPersParentsInp').value) || 0)));
      cur.personalChildren = Math.max(0, Math.min(10, Math.floor(Number(document.getElementById('taxPersChildrenInp') && document.getElementById('taxPersChildrenInp').value) || 0)));
      cur.personalOthers = Math.max(0, Math.min(10, Math.floor(Number(document.getElementById('taxPersOthersInp') && document.getElementById('taxPersOthersInp').value) || 0)));
      cur.personalSenior = Math.max(0, Math.min(10, Math.floor(Number(document.getElementById('taxPersSeniorInp') && document.getElementById('taxPersSeniorInp').value) || 0)));
      cur.personalDisabled = Math.max(0, Math.min(10, Math.floor(Number(document.getElementById('taxPersDisabledInp') && document.getElementById('taxPersDisabledInp').value) || 0)));
      cur.personalSingleParent = !!(document.getElementById('taxPersSingleParentChk') && document.getElementById('taxPersSingleParentChk').checked);
      cur.personalWoman = !cur.personalSingleParent && !!(document.getElementById('taxPersWomanChk') && document.getElementById('taxPersWomanChk').checked);
      cur.childCreditCount = Math.max(0, Math.min(10, Math.floor(Number(document.getElementById('taxPersChildCreditInp') && document.getElementById('taxPersChildCreditInp').value) || 0)));
      state.taxExtraInputs[yKey] = cur;
      saveState();
      renderTaxProgressSubAnalysis();
      showToast(`${y}년 인적공제가 반영되었습니다.`);
    });
  }
  const saveOtherDedBtn = document.getElementById('saveTaxOtherDedBtn');
  if (saveOtherDedBtn) {
    saveOtherDedBtn.addEventListener('click', () => {
      ensureTaxCategoryRules(state);
      const cur = Object.assign({}, state.taxExtraInputs[yKey] || {});
      cur.yellowUmbrella = Math.max(0, parseNum(document.getElementById('taxYellowUmbrellaInp') && document.getElementById('taxYellowUmbrellaInp').value));
      cur.longTermFund = Math.max(0, parseNum(document.getElementById('taxLongTermFundInp') && document.getElementById('taxLongTermFundInp').value));
      cur.ventureInvest = Math.max(0, parseNum(document.getElementById('taxVentureInvestInp') && document.getElementById('taxVentureInvestInp').value));
      cur.otherIncomeDed = Math.max(0, parseNum(document.getElementById('taxOtherIncomeDedInp') && document.getElementById('taxOtherIncomeDedInp').value));
      state.taxExtraInputs[yKey] = cur;
      saveState();
      renderTaxProgressSubAnalysis();
      showToast(`${y}년 그 밖의 소득공제 내역이 저장되었습니다.`);
    });
  }
}

function renderExpenseSubAnalysis() {
  renderUserFilterBarInto('expUserFilterBar');
  const { currentYear: y, currentMonth: m } = state;
  const prev = getPrevYM(y, m, 1), next = getNextYM(y, m, 1);
  const ufActive = isUserFilterActive();
  const ufSuffix = ufActive ? ` · ${getSelectedUsersLabel()}` : '';

  const totalExpCur = getFilteredSectionTotal('expense', y, m);
  const totalExpPrev = getFilteredSectionTotal('expense', prev.y, prev.m);
  const expDelta = formatDelta(totalExpCur, totalExpPrev);

  const totalIncCur = getFilteredSectionTotal('income', y, m);
  const virtualIncCur = ufActive ? getFilteredVirtualIncomeForMonth(y, m) : getVirtualIncomeForMonth(y, m);
  const cashIncCur = Math.max(0, totalIncCur - virtualIncCur);
  const savingAmt = cashIncCur - totalExpCur;
  const savingRate = cashIncCur > 0 ? (savingAmt / cashIncCur) * 100 : 0;

  // Always compute installment-split actual monthly billing amounts (실결제 금액)
  const filteredPayStats = computeFilteredPaymentStats(y, m, prev, next);
  const hasRecordedExpTxs = (state.expenseTransactions || []).length > 0;

  const hierarchy = state.paymentHierarchy || [];
  let grandPrev = 0, grandCur = 0, grandNext = 0, grandYtd = 0, grandBenefit = 0;
  let cardPrevSum = 0, cardCurSum = 0, cardNextSum = 0, cardYtdSum = 0, cardBlockCount = 0;
  let cashPrevSum = 0, cashCurSum = 0, cashNextSum = 0, cashYtdSum = 0, cashBlockCount = 0;
  const cardBlocksArr = [];
  const cashBlocksArr = [];

  hierarchy.forEach((inst, instIdx) => {
    let instPrev = 0, instCur = 0, instNext = 0, instYtd = 0, instCreditCur = 0;
    let instHasActivity = false;
    const isCardInst = !!inst.isCardCompany || (inst.methods || []).some(mm => mm.name === '신용카드' || mm.name === '체크카드');
    const hasCreditMethod = (inst.methods || []).some(mm => mm.name === '신용카드');

    const methodsHtml = (inst.methods || []).map(method => {
      let mPrev = 0, mCur = 0, mNext = 0, mYtd = 0, mUnpaidFuture = 0;
      let methodHasActivity = false;

      const productsHtml = (method.products || []).map(prod => {
        const fStat = filteredPayStats.get(`${inst.name}|${method.name}|${prod.name}`) || null;
        const useSplitBilling = ufActive || hasRecordedExpTxs;
        const pPrev = useSplitBilling ? (fStat ? fStat.prev : 0) : getHistoryValue(prod, prev.y, prev.m);
        const pCur  = useSplitBilling ? (fStat ? fStat.cur  : 0) : getHistoryValue(prod, y, m);
        const pNext = useSplitBilling ? (fStat ? fStat.next : 0) : getHistoryValue(prod, next.y, next.m);
        let pYtd = 0;
        if (useSplitBilling) {
          pYtd = fStat ? fStat.ytd : 0;
        } else {
          for (let mo = 1; mo <= m; mo++) pYtd += getHistoryValue(prod, y, mo);
        }
        const isBillBasis = typeof isPrevBillPerfBasis === 'function'
          ? isPrevBillPerfBasis(prod)
          : (prod.perfBasis === 'cur_bill' || prod.perfBasis === 'prev_bill');
        const prevPerfAmt = useSplitBilling
          ? Math.max(0, fStat ? (isBillBasis ? fStat.prevBillPerf : fStat.prevPerf) : 0)
          : getPerfValue(prod, prev.y, prev.m);
        const curPerfAmt  = useSplitBilling
          ? Math.max(0, fStat ? (isBillBasis ? fStat.curBillPerf : fStat.curPerf) : 0)
          : getPerfValue(prod, y, m);

        if (ufActive && pPrev === 0 && pCur === 0 && pNext === 0 && pYtd === 0 && prevPerfAmt === 0 && curPerfAmt === 0) {
          return '';
        }
        methodHasActivity = true;
        instHasActivity = true;

        mPrev += pPrev; mCur += pCur; mNext += pNext; mYtd += pYtd;
        if (useSplitBilling && fStat && fStat.unpaidFuture > 0) mUnpaidFuture += fStat.unpaidFuture;

        const prevEval = evalPerfTiers(prevPerfAmt, prod.perfTiers);
        const curEval  = evalPerfTiers(curPerfAmt, prod.perfTiers);
        const tierStatus = resolveCardTierStatus(prod, y, m, prevPerfAmt);

        const cardTotalLimit = Number(tierStatus.cardTotalLimit) || 0;
        let rateTotalBenefit = 0;
        let fixedTotalBenefit = 0;
        let rateDiscountBenefit = 0;
        let fixedDiscountBenefit = 0;
        const serviceCatsHtml = (prod.benefitCategories || []).map((cat, catIdx) => {
          const rawAreas = cat.areas || [];
          const areas = useSplitBilling
            ? rawAreas.map((a, aIdx) => {
                const hit = fStat ? fStat.benByKey.get(`${cat.name}|${a.name}`) : null;
                const extraAmt = (catIdx === 0 && aIdx === 0 && fStat) ? fStat.unmatchedBen : 0;
                const extraCnt = (catIdx === 0 && aIdx === 0 && fStat) ? fStat.unmatchedCnt : 0;
                return {
                  ...a,
                  amount: Math.max(0, (hit ? hit.amount : 0) + extraAmt),
                  count: Math.max(0, (hit ? hit.count : 0) + extraCnt)
                };
              })
            : rawAreas;
          const effRule = resolveServiceEffectiveRule(cat, tierStatus);
          const isFixedSvc = effRule.calcMode === 'fixed';
          const catSum = tierStatus.missed ? 0 : areas.reduce((s, a) => s + (Number(a.amount) || 0), 0);
          const effLimit = Number(effRule.limit) || 0;
          const hasLimit = effLimit > 0;
          const cappedSum = tierStatus.missed ? 0 : (hasLimit ? Math.min(catSum, effLimit) : catSum);
          const svcIsDiscount = (cat.benefitType === 'point' ? 'point' : (cat.benefitType === 'discount' ? 'discount' : (prod.benefitType === 'point' ? 'point' : 'discount'))) !== 'point';
          if (isFixedSvc) {
            fixedTotalBenefit += cappedSum;
            if (svcIsDiscount) fixedDiscountBenefit += cappedSum;
          } else {
            rateTotalBenefit += cappedSum;
            if (svcIsDiscount) rateDiscountBenefit += cappedSum;
          }
          const isMaxed = !tierStatus.missed && hasLimit && catSum >= effLimit;
          const rateTag = (!tierStatus.missed && effRule.fromTier)
            ? (isFixedSvc
              ? (effRule.fixedAmount > 0 ? ` · ${fmtNum(effRule.fixedAmount)}원` : '')
              : (effRule.rate > 0 ? ` · ${effRule.rate}%` : ''))
            : '';
          const fixedExclTag = (!tierStatus.missed && isFixedSvc && cardTotalLimit > 0) ? ' · 통합제외' : '';
          const limitText = tierStatus.missed
            ? '실적미달 0원'
            : (hasLimit ? `${fmtNum(cappedSum)} / ${fmtNum(effLimit)}원${rateTag}${fixedExclTag}` : `${fmtNum(cappedSum)}원${rateTag}${fixedExclTag}`);

          return `
            <div class="service-cat-row" style="${tierStatus.missed ? 'opacity:0.62;' : ''}">
              <div class="scat-head"><span class="scat-type-badge ${cat.benefitType === 'point' ? 'point' : 'discount'}">${cat.benefitType === 'point' ? '적립' : '할인'}</span><span class="scat-name">${escapeHtml(cat.name)}</span><span class="scat-limit ${isMaxed ? 'maxed' : ''}" style="${tierStatus.missed ? 'color:var(--col-expense);' : ''}">(${limitText})</span></div>
              <div class="scat-areas">
                ${areas.map(a => {
                  const capParts = [];
                  const mLim = Number(a.monthlyCountLimit) || 0;
                  const usedCnt = Number(a.count) || 0;
                  if (Number(a.perTxLimit) > 0) capParts.push(`1회 ${fmtNum(a.perTxLimit)}`);
                  if (Number(a.dailyCountLimit) > 0) capParts.push(`일 ${Number(a.dailyCountLimit)}회`);
                  if (mLim > 0) capParts.push(`월 ${mLim}회`);
                  const dispAmt = tierStatus.missed ? 0 : (Number(a.amount) || 0);
                  const isMonthCntMaxed = !tierStatus.missed && mLim > 0 && usedCnt >= mLim;
                  const cntLabel = mLim > 0 ? `${usedCnt}/${mLim}회` : `${usedCnt}회`;
                  return `<span class="area-chip"><span class="a-name">${a.name}</span><span class="a-amt">${fmtNum(dispAmt)}원</span><span class="a-cnt${isMonthCntMaxed ? ' maxed' : ''}">${cntLabel}</span>${capParts.length ? `<span class="a-cap" title="혜택 제한 조건">${capParts.join(' · ')}</span>` : ''}</span>`;
                }).join('')}
              </div>
            </div>
          `;
        }).join('');

        const cappedRateBenefit = cardTotalLimit > 0 ? Math.min(rateTotalBenefit, cardTotalLimit) : rateTotalBenefit;
        const totalBenefit = tierStatus.missed
          ? 0
          : (cappedRateBenefit + fixedTotalBenefit);
        grandBenefit += totalBenefit;
        const benBaseAmt = useSplitBilling ? Math.max(0, fStat ? fStat.curUsage : 0) : pCur;
        const benefitRate = benBaseAmt > 0 ? (totalBenefit / benBaseAmt) * 100 : 0;

        const prodTierPillHtml = tierStatus.isNoPerf
          ? `<span class="prod-tier-pill noperf">무실적${cardTotalLimit > 0 ? ` · 통합 ${fmtCompact(cardTotalLimit)}` : ''}</span>`
          : (tierStatus.missed
            ? `<span class="prod-tier-pill missed">${isBillBasis ? '전월 회수실적 미달' : '전월실적 미달'} · 혜택 0원</span>`
            : `<span class="prod-tier-pill active-tier">${tierStatus.label}${cardTotalLimit > 0 ? ` · 통합 ${fmtCompact(cardTotalLimit)}` : ''}</span>`);

        const benMetricValHtml = tierStatus.missed
          ? `<span class="im-num" style="color:var(--col-expense);">0원</span><span class="im-tag warn">(실적미달)</span>`
          : (cardTotalLimit > 0 && fixedTotalBenefit > 0
            ? `<span class="im-num" style="color:var(--col-asset);">${fmtNum(totalBenefit)}원</span><span class="im-tag benefit">(${benefitRate.toFixed(2)}% · 통합 ${fmtCompact(cappedRateBenefit)}/${fmtCompact(cardTotalLimit)}+정액 ${fmtCompact(fixedTotalBenefit)})</span>`
            : (cardTotalLimit > 0
              ? `<span class="im-num" style="color:var(--col-asset);">${fmtNum(totalBenefit)} / ${fmtNum(cardTotalLimit)}원</span><span class="im-tag benefit">(${benefitRate.toFixed(2)}%)</span>`
              : `<span class="im-num" style="color:var(--col-asset);">${fmtNum(totalBenefit)}원</span><span class="im-tag benefit">(${benefitRate.toFixed(2)}%)</span>`));

        if (!isCardInst && !(prod.benefitCategories && prod.benefitCategories.length)) {
          return `
            <div class="product-block">
              <div class="product-top-row exp-ytd-grid" style="margin-bottom:0;">
                <div class="product-name"><span class="product-dot" style="background:var(--col-teal);"></span><span>${prod.name}</span></div>
                <div class="num-cell prev">${fmtNum(pPrev)}원</div>
                <div class="num-cell cur">${fmtNum(pCur)}원</div>
                <div class="num-cell next">${fmtNum(pNext)}원</div>
                <div class="num-cell ytd ytd-landscape-col">${fmtNum(pYtd)}원</div>
              </div>
            </div>
          `;
        }

        let checkCashbackBtnHtml = '';
        if (method.name === '체크카드') {
          const curUsageYM = ymKey(y, m);
          const cappedRateDisc = cardTotalLimit > 0 ? Math.min(rateDiscountBenefit, cardTotalLimit) : rateDiscountBenefit;
          const cbDiscountTotal = tierStatus.missed ? 0 : Math.round(cappedRateDisc + fixedDiscountBenefit);
          const cbStat = typeof getCheckCardCashbackStatusForMonth === 'function'
            ? getCheckCardCashbackStatusForMonth(inst.name, prod.name, curUsageYM)
            : { monthlyTx: null, perTxTotal: 0, monthlyTotal: 0, totalReceived: 0 };
          if (cbDiscountTotal > 0 || cbStat.totalReceived > 0) {
            const remCb = Math.max(0, cbDiscountTotal - cbStat.totalReceived);
            const isFullySettled = cbStat.monthlyTx !== null || (cbDiscountTotal > 0 && cbStat.totalReceived >= cbDiscountTotal);
            const cbBtnLabel = cbStat.monthlyTx
              ? `✓ 캐시백완료 (${cbStat.monthlyTx.bank || '입금'} +${fmtCompact(cbStat.totalReceived)})`
              : (isFullySettled
                ? `✓ 건별캐시백 (+${fmtCompact(cbStat.totalReceived)})`
                : (cbStat.perTxTotal > 0
                  ? `캐시백 잔여 +${fmtCompact(remCb)}`
                  : `캐시백 입금 (+${fmtCompact(cbDiscountTotal)})`));
            const cbBtnTitle = cbStat.monthlyTx
              ? `${cbStat.monthlyTx.date} · ${cbStat.monthlyTx.bank || '계좌미지정'} ${cbStat.monthlyTx.account || ''} (+${fmtNum(cbStat.monthlyTx.amount)}원) · 클릭하여 수정/취소`
              : `${m}월 체크카드 할인혜택(${fmtNum(cbDiscountTotal)}원)을 실제 계좌 입금으로 반영`;
            checkCashbackBtnHtml = `<button type="button" class="card-bill-pay-btn ${isFullySettled ? 'paid' : ''}" data-check-cb-inst="${escapeHtml(inst.name)}" data-check-cb-prod="${escapeHtml(prod.name)}" data-check-cb-ben="${cbDiscountTotal}" onclick="event.stopPropagation()" title="${escapeHtml(cbBtnTitle)}">${escapeHtml(cbBtnLabel)}</button>`;
          }
        }

        return `
          <div class="product-block">
            <div class="product-top-row exp-ytd-grid" data-prod-toggle title="클릭하여 카드별 실적·혜택 접기/펼치기">
              <div class="product-name"><span class="prod-caret">▼</span><span class="product-dot"></span><span>${prod.name}</span>${prodTierPillHtml}${checkCashbackBtnHtml}</div>
              <div class="num-cell prev">${fmtNum(pPrev)}원</div>
              <div class="num-cell cur">${fmtNum(pCur)}원</div>
              <div class="num-cell next">${fmtNum(pNext)}원</div>
              <div class="num-cell ytd ytd-landscape-col">${fmtNum(pYtd)}원</div>
            </div>
            <div class="product-detail-body">
              <div class="product-inline-metrics">
                <div class="inline-metric-cell"><span class="im-label">${isBillBasis ? '전월회수' : '전월실적'}${!tierStatus.isNoPerf ? ` <strong style="color:${isBillBasis ? 'var(--col-teal)' : 'var(--col-asset)'};">[기준]</strong>` : ''}</span><span class="im-val-group"><span class="im-num">${fmtNum(prevPerfAmt)}원</span><span class="im-tag ${prevEval.tagCls}">${prevEval.shortTag}</span></span></div>
                <div class="inline-metric-cell"><span class="im-label">${isBillBasis ? '금월회수' : '금월실적'}</span><span class="im-val-group"><span class="im-num">${fmtNum(curPerfAmt)}원</span><span class="im-tag ${curEval.tagCls}">${curEval.shortTag}</span></span></div>
                <div class="inline-metric-cell"><span class="im-label">혜택</span><span class="im-val-group">${benMetricValHtml}</span></div>
              </div>
              ${(Array.isArray(prod.perfExcludedCats) && prod.perfExcludedCats.length) ? `<div class="prod-perf-excl-note" title="실적제외 전체: ${prod.perfExcludedCats.join(', ')}"><span class="prod-perf-excl-tag">실적제외</span><span>${prod.perfExcludedCats.slice(0, 6).join(' · ')}${prod.perfExcludedCats.length > 6 ? ` 외 ${prod.perfExcludedCats.length - 6}건` : ''}</span></div>` : ''}
              ${serviceCatsHtml ? `<div class="service-cat-list">${serviceCatsHtml}</div>` : ''}
            </div>
          </div>
        `;
      }).join('');

      if (ufActive && !methodHasActivity) return '';

      instPrev += mPrev; instCur += mCur; instNext += mNext; instYtd += mYtd;
      if (method.name === '신용카드') instCreditCur += mCur;

      let creditLimitHtml = '';
      if (method.isCredit && Number(method.creditLimit) > 0) {
        const totalLimit = Number(method.creditLimit);
        const useSplitBillingM = ufActive || hasRecordedExpTxs;
        const usedLimit = useSplitBillingM
          ? Math.max(0, Math.round(mUnpaidFuture))
          : (method.creditUsed !== undefined ? Number(method.creditUsed) : (mCur + mNext));
        const useRate = (usedLimit / totalLimit) * 100;
        creditLimitHtml = `<span class="credit-limit-inline">(<span class="lim-used">${fmtNum(usedLimit)}</span> / ${fmtNum(totalLimit)}원 · <span class="lim-pct ${useRate >= 70 ? 'high' : ''}">${useRate.toFixed(1)}%</span>)</span>`;
      }

      return `
        <div class="method-block">
          <div class="method-row exp-ytd-grid">
            <div class="method-label"><span class="method-pill">결제수단 소계</span><span>${method.name}</span>${creditLimitHtml}</div>
            <div class="num-cell prev">${fmtNum(mPrev)}원</div>
            <div class="num-cell cur">${fmtNum(mCur)}원</div>
            <div class="num-cell next">${fmtNum(mNext)}원</div>
            <div class="num-cell ytd ytd-landscape-col">${fmtNum(mYtd)}원</div>
          </div>
          ${productsHtml}
        </div>
      `;
    }).join('');

    if (ufActive && !instHasActivity) return '';

    grandPrev += instPrev; grandCur += instCur; grandNext += instNext; grandYtd += instYtd;
    const instOrdBtns = reorderMode ? `
      <span class="order-controls" onclick="event.stopPropagation()">
        <button type="button" class="ord-btn" data-inst-move="-1" data-inst-idx="${instIdx}" ${instIdx === 0 ? 'disabled' : ''}>▲</button>
        <button type="button" class="ord-btn" data-inst-move="1" data-inst-idx="${instIdx}" ${instIdx === hierarchy.length - 1 ? 'disabled' : ''}>▼</button>
      </span>
    ` : '';

    const curBillYM = ymKey(y, m);
    const existingBillPay = (isCardInst && typeof findCardBillPaymentTx === 'function')
      ? findCardBillPaymentTx(inst.name, curBillYM)
      : null;
    const billBtnDefaultAmt = (hasCreditMethod && instCreditCur > 0) ? instCreditCur : instCur;
    const showBillBtn = isCardInst && (hasCreditMethod ? (instCreditCur > 0 || !!existingBillPay) : (instCur > 0 || !!existingBillPay));
    const cardBillBtnHtml = showBillBtn
      ? `<button type="button" class="card-bill-pay-btn ${existingBillPay ? 'paid' : ''}" data-card-bill-pay="${inst.name}" data-card-bill-amt="${Math.round(billBtnDefaultAmt)}" onclick="event.stopPropagation()" title="${existingBillPay ? `${existingBillPay.date} · ${existingBillPay.bank} ${existingBillPay.account} (-${fmtNum(existingBillPay.amount)}원) · 클릭하여 수정/취소` : `${m}월 청구금액(할인 차감 후)을 통장 잔고에서 출금 처리`}">${existingBillPay ? `✓ 출금완료 (${existingBillPay.bank}${Number(existingBillPay.earnedPoints) > 0 ? ` · +${fmtNum(existingBillPay.earnedPoints)}P` : ''})` : '대금출금'}</button>`
      : '';

    const blockHtml = `
      <div class="inst-block collapsed" data-inst-id="${inst.id}" data-inst-idx="${instIdx}" ${reorderMode ? 'draggable="true"' : ''}>
        <div class="inst-header exp-ytd-grid">
          <div class="inst-title-cell"><span class="toggle-caret">▼</span><span>${inst.name}</span><span class="inst-badge" style="${isCardInst ? '' : ((inst.methods || []).some(mm => mm.name === '포인트') ? 'background:var(--col-purple);' : 'background:var(--col-teal);')}">${isCardInst ? '청구금액' : ((inst.methods || []).some(mm => mm.name === '포인트') ? '포인트' : ((inst.methods || []).some(mm => mm.name === '상품권/선불') ? '상품권/선불' : '즉시결제'))}</span>${cardBillBtnHtml}${instOrdBtns}</div>
          <div class="num-cell prev">${fmtNum(instPrev)}원</div>
          <div class="num-cell cur">${fmtNum(instCur)}원</div>
          <div class="num-cell next">${fmtNum(instNext)}원</div>
          <div class="num-cell ytd ytd-landscape-col">${fmtNum(instYtd)}원</div>
        </div>
        <div class="inst-body">${methodsHtml}</div>
      </div>
    `;
    if (isCardInst) {
      cardPrevSum += instPrev; cardCurSum += instCur; cardNextSum += instNext; cardYtdSum += instYtd; cardBlockCount++;
      cardBlocksArr.push(blockHtml);
    } else {
      cashPrevSum += instPrev; cashCurSum += instCur; cashNextSum += instNext; cashYtdSum += instYtd; cashBlockCount++;
      cashBlocksArr.push(blockHtml);
    }
  });

  // Financial Cost (대출 이자 상환분) block for 전월 / 당월 / 익월 / 연간누계
  let finCostBlockHtml = '';
  let fcPrevTot = 0, fcCurTot = 0, fcNextTot = 0, fcYtdTot = 0, fcLoanCnt = 0;
  if (typeof getMonthlyFinanceCostBreakdown === 'function') {
    const uFn = ufActive ? isUserSelected : null;
    const fcPrev = getMonthlyFinanceCostBreakdown(prev.y, prev.m, uFn);
    const fcCur  = getMonthlyFinanceCostBreakdown(y, m, uFn);
    const fcNext = getMonthlyFinanceCostBreakdown(next.y, next.m, uFn);
    const loanMap = new Map();
    const ensureLoan = (r) => {
      if (!loanMap.has(r.id)) {
        loanMap.set(r.id, { name: r.name, category: r.category, repayType: r.repayType || 'bullet', rate: r.rate, creditLimit: Number(r.creditLimit) || 0, balance: Number(r.balance) || 0, prev: 0, cur: 0, next: 0, ytd: 0, payDay: Number(r.payDay) || 0, infoRow: null });
      }
      return loanMap.get(r.id);
    };
    for (let mo = 1; mo <= m; mo++) {
      const fcMo = (mo === m) ? fcCur : getMonthlyFinanceCostBreakdown(y, mo, uFn);
      fcYtdTot += fcMo.total || 0;
      (fcMo.rows || []).forEach(r => {
        ensureLoan(r).ytd += Number(r.interest) || 0;
      });
    }
    if (fcPrev.total > 0 || fcCur.total > 0 || fcNext.total > 0 || fcYtdTot > 0) {
      grandPrev += fcPrev.total;
      grandCur  += fcCur.total;
      grandNext += fcNext.total;
      grandYtd  += fcYtdTot;

      (fcPrev.rows || []).forEach(r => { ensureLoan(r).prev = r.interest; });
      (fcCur.rows || []).forEach(r => {
        const e = ensureLoan(r);
        e.cur = r.interest;
        e.rate = r.rate;
        e.balance = Number(r.balance) || 0;
        e.infoRow = r;
        if (Number(r.creditLimit) > 0) e.creditLimit = Number(r.creditLimit);
      });
      (fcNext.rows || []).forEach(r => {
        const e = ensureLoan(r);
        e.next = r.interest;
        if (!e.infoRow) e.infoRow = r;
      });

      const fcRowsHtml = [...loanMap.values()].map(lr => {
        const isCL = lr.repayType === 'credit_line';
        const inf = lr.infoRow || {};
        const bulletTipParts = [];
        if (Number(inf.regularInterest) > 0) bulletTipParts.push(`${inf.regularDate.slice(5)} 정기 ${fmtNum(inf.regularInterest)}원(${inf.regularDays}일)`);
        if (Number(inf.stubInterest) > 0) bulletTipParts.push(`${inf.stubDate.slice(5)} 만기 ${fmtNum(inf.stubInterest)}원(${inf.stubDays}일)`);
        const bulletTip = bulletTipParts.length ? ` title="${bulletTipParts.join(' + ')}"` : '';
        const bulletBadge = (!isCL && lr.repayType === 'bullet' && Number(inf.days) > 0)
          ? `<span class="cat-mgr-count" style="color:var(--col-teal); border-color:var(--col-teal);"${bulletTip}>${Number(inf.stubDays) > 0 && Number(inf.regularDays) > 0 ? `일할 ${inf.regularDays}+${inf.stubDays}일` : `일할 ${inf.days}일`}</span>`
          : '';
        const clBadge = isCL
          ? `<span class="cat-mgr-count" style="color:var(--col-teal); border-color:var(--col-teal);">일할</span>${lr.creditLimit > 0 ? `<span class="cat-mgr-count">사용 ${((lr.balance / lr.creditLimit) * 100).toFixed(0)}% (${fmtCompact(lr.balance)}/${fmtCompact(lr.creditLimit)})</span>` : ''}`
          : bulletBadge;
        return `
        <div class="product-block">
          <div class="product-top-row exp-ytd-grid" style="margin-bottom:0;"${bulletTip}>
            <div class="product-name"><span class="product-dot" style="background:var(--col-debt);"></span><span>${lr.name}</span><span class="cat-mgr-count">연 ${lr.rate.toFixed(2)}%</span>${clBadge}</div>
            <div class="num-cell prev">${fmtNum(lr.prev)}원</div>
            <div class="num-cell cur">${fmtNum(lr.cur)}원</div>
            <div class="num-cell next">${fmtNum(lr.next)}원</div>
            <div class="num-cell ytd ytd-landscape-col">${fmtNum(lr.ytd)}원</div>
          </div>
        </div>
      `;
      }).join('');

      fcPrevTot = fcPrev.total; fcCurTot = fcCur.total; fcNextTot = fcNext.total; fcLoanCnt = loanMap.size;
      finCostBlockHtml = `<div class="inst-block" style="margin-bottom:6px;">${fcRowsHtml}</div>`;
    }
  }

  const buildExpGroupAcc = (title, accent, countTxt, pSum, cSum, nSum, ySum, innerHtml, emptyMsg) => `
    <div class="exp-group-accordion collapsed" style="--grp-accent:${accent};">
      <div class="exp-group-header exp-ytd-grid">
        <div class="inst-title-cell">
          <span class="exp-group-caret">▼</span>
          <span>${title}</span>
          <span class="inst-badge" style="background:${accent};">${countTxt}</span>
        </div>
        <div class="num-cell prev">${fmtNum(pSum)}원</div>
        <div class="num-cell cur" style="color:${accent};">${fmtNum(cSum)}원</div>
        <div class="num-cell next">${fmtNum(nSum)}원</div>
        <div class="num-cell ytd ytd-landscape-col">${fmtNum(ySum)}원</div>
      </div>
      <div class="exp-group-body">
        ${innerHtml || `<div style="padding:10px 8px; font-size:12px; color:var(--text-muted); text-align:center;">${emptyMsg}</div>`}
      </div>
    </div>
  `;

  const finalInstBlocksHtml = [
    buildExpGroupAcc('카드사용액', 'var(--col-expense)', `${cardBlockCount}개사`, cardPrevSum, cardCurSum, cardNextSum, cardYtdSum, cardBlocksArr.join(''), '카드 결제 내역이 없습니다.'),
    buildExpGroupAcc('현금·상품권·포인트', 'var(--col-teal)', `${cashBlockCount}개`, cashPrevSum, cashCurSum, cashNextSum, cashYtdSum, cashBlocksArr.join(''), '현금·계좌이체·상품권·포인트 결제 내역이 없습니다.'),
    buildExpGroupAcc('금융비용 (대출 이자)', 'var(--col-debt)', `${fcLoanCnt}건`, fcPrevTot, fcCurTot, fcNextTot, fcYtdTot, finCostBlockHtml, '해당 월 발생한 대출 이자가 없습니다.')
  ].join('');

  // Build Tablet/Landscape-only User Expense Analysis (with Landscape-only YTD)
  ensureUsersList(state);
  const curYMKey = ymKey(y, m);
  const prevYMKey = ymKey(prev.y, prev.m);
  const userYearPrefix = `${y}-`;
  const userMap = new Map();
  const userColorByName = new Map();

  (state.users || []).forEach((u, idx) => {
    const col = u.color || USER_COLOR_PALETTE[idx % USER_COLOR_PALETTE.length];
    userColorByName.set(u.name, col);
    userMap.set(u.name, { name: u.name, color: col, note: u.note || '', prevAmt: 0, curAmt: 0, ytdAmt: 0, curCount: 0, ytdCount: 0, curBenefit: 0, catSums: {} });
  });

  const expUserCutoffIso = typeof getActiveCutoffDateISO === 'function' ? getActiveCutoffDateISO() : `${y}-${pad2(m)}-31`;
  (state.expenseTransactions || []).forEach(tx => {
    if (!tx || !tx.date || tx.date > expUserCutoffIso) return;
    const uName = tx.user || '본인';
    const txYM = (tx.date || '').slice(0, 7);
    const eff = typeof getExpenseMonthlyEffects === 'function'
      ? getExpenseMonthlyEffects(tx, expUserCutoffIso)
      : { catByYM: { [txYM]: Number(tx.netAmount) || 0 } };
    const catMap = eff.catByYM || {};
    const prevDelta = Number(catMap[prevYMKey]) || 0;
    const curDelta = Number(catMap[curYMKey]) || 0;
    let ytdDelta = 0;
    Object.entries(catMap).forEach(([mk, amt]) => {
      if (mk.startsWith(userYearPrefix) && mk <= curYMKey && amt) ytdDelta += amt;
    });
    const isCurTx = txYM === curYMKey;
    const isYtdTx = txYM.startsWith(userYearPrefix) && txYM <= curYMKey;
    if (!prevDelta && !curDelta && !ytdDelta && !isCurTx && !isYtdTx) return;

    if (!userMap.has(uName)) {
      const col = USER_COLOR_PALETTE[userMap.size % USER_COLOR_PALETTE.length];
      userMap.set(uName, { name: uName, color: col, note: '', prevAmt: 0, curAmt: 0, ytdAmt: 0, curCount: 0, ytdCount: 0, curBenefit: 0, catSums: {} });
    }
    const uObj = userMap.get(uName);
    uObj.prevAmt += prevDelta;
    uObj.curAmt += curDelta;
    uObj.ytdAmt += ytdDelta;
    if (isCurTx) {
      if (!tx.isVoucherCharge) uObj.curCount += 1;
      uObj.curBenefit += Number(tx.benefit) || 0;
    }
    if (curDelta !== 0) {
      const c1 = tx.cat1 || '기타';
      uObj.catSums[c1] = (uObj.catSums[c1] || 0) + curDelta;
    }
    if (isYtdTx) {
      uObj.ytdCount += 1;
    }
  });

  const userRows = [...userMap.values()].filter(u => isUserSelected(u.name));
  const totalUserCurAmt = userRows.reduce((s, u) => s + u.curAmt, 0);
  const totalUserPrevAmt = userRows.reduce((s, u) => s + u.prevAmt, 0);
  const totalUserYtdAmt = userRows.reduce((s, u) => s + u.ytdAmt, 0);
  const totalUserCurCnt = userRows.reduce((s, u) => s + u.curCount, 0);

  const barSegsHtml = totalUserCurAmt > 0
    ? userRows.filter(u => u.curAmt > 0).map(u => {
        const pct = (u.curAmt / totalUserCurAmt) * 100;
        return `<div class="user-exp-bar-seg" style="width:${pct.toFixed(2)}%; background:${u.color};" title="${escapeHtml(u.name)}: ${fmtNum(u.curAmt)}원 (${pct.toFixed(1)}%)"></div>`;
      }).join('')
    : '';

  const userTableRowsHtml = userRows.map(u => {
    const sharePct = totalUserCurAmt > 0 ? (u.curAmt / totalUserCurAmt) * 100 : 0;
    const ytdSharePct = totalUserYtdAmt > 0 ? (u.ytdAmt / totalUserYtdAmt) * 100 : 0;
    const uDelta = formatDelta(u.curAmt, u.prevAmt);
    const topCats = Object.entries(u.catSums)
      .filter(([, cv]) => cv > 0)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([cn, cv]) => `<span class="user-cat-chip">${cn} ${fmtCompact(cv)}</span>`)
      .join('');
    return `
      <tr>
        <td>
          <span class="user-name-cell">
            <span class="user-dot" style="background:${u.color};"></span>
            <span>${escapeHtml(u.name)}</span>
          </span>
        </td>
        <td>${u.curCount}건</td>
        <td style="font-weight:800; color:var(--pct-highlight);">${sharePct.toFixed(1)}%</td>
        <td class="u-cats-col"><div class="user-cat-chips">${topCats || '<span style="color:var(--text-muted); font-size:11px;">내역 없음</span>'}</div></td>
        <td style="color:var(--text-muted);">${fmtNum(u.prevAmt)}원</td>
        <td style="font-weight:800; color:var(--text);">${fmtNum(u.curAmt)}원</td>
        <td class="${uDelta.cls}" style="font-weight:800;">${uDelta.amountText}원 ${uDelta.pctText}</td>
        <td class="ytd-landscape-col" style="font-weight:800; color:var(--col-purple);" title="${y}년 1~${m}월 누적 (${u.ytdCount}건 · 비중 ${ytdSharePct.toFixed(1)}%)">${fmtNum(u.ytdAmt)}원 <span style="font-size:10.5px; color:var(--text-muted); font-weight:700;">(${ytdSharePct.toFixed(1)}%)</span></td>
      </tr>
    `;
  }).join('');

  const totalUserDelta = formatDelta(totalUserCurAmt, totalUserPrevAmt);
  const userExpensePanelHtml = `
    <div class="user-expense-panel" id="userExpensePanel">
      <div class="user-exp-head">
        <div class="user-exp-title">
          <span>■ 사용자별 소비분석 (${y}.${pad2(m)})</span>
          <span class="tablet-only-pill">태블릿·가로모드</span>
        </div>
        <div style="display:flex; align-items:center; gap:8px;">
          <span style="font-size:11.5px; font-weight:700; color:var(--text-muted);">당월 입력내역 ${totalUserCurCnt}건 · 합계 <strong style="color:var(--col-expense);">${fmtNum(totalUserCurAmt)}원</strong><span class="ytd-landscape-inline"> · ${y} 누계 <strong style="color:var(--col-purple);">${fmtNum(totalUserYtdAmt)}원</strong></span></span>
          <button type="button" class="btn-mini" id="toggleUserExpPanelBtn">접기</button>
        </div>
      </div>
      <div class="user-exp-body">
        ${barSegsHtml ? `<div class="user-exp-bar">${barSegsHtml}</div>` : ''}
        <div class="user-exp-table-wrap">
          <table class="user-exp-table">
            <thead>
              <tr>
                <th>사용자</th>
                <th>건수</th>
                <th>비중</th>
                <th class="u-cats-col">주요 지출 카테고리</th>
                <th>전월 (${prev.m}월)</th>
                <th style="color:var(--col-expense);">당월 (${m}월)</th>
                <th>전월 대비</th>
                <th class="ytd-landscape-col" style="color:var(--col-purple);">연간 누계 (1~${m}월)</th>
              </tr>
            </thead>
            <tbody>
              ${userTableRowsHtml}
              <tr style="background:var(--surface-2); font-weight:800;">
                <td style="font-weight:800;">전체 합계</td>
                <td style="font-weight:800;">${totalUserCurCnt}건</td>
                <td style="font-weight:800;">${totalUserCurAmt > 0 ? '100.0%' : '0.0%'}</td>
                <td class="u-cats-col" style="font-size:11px; color:var(--text-muted); font-weight:600;">입력 탭 지출 내역 기준 자동 집계</td>
                <td style="color:var(--text-muted); font-weight:800;">${fmtNum(totalUserPrevAmt)}원</td>
                <td style="color:var(--col-expense); font-weight:800;">${fmtNum(totalUserCurAmt)}원</td>
                <td class="${totalUserDelta.cls}" style="font-weight:800;">${totalUserDelta.amountText}원 ${totalUserDelta.pctText}</td>
                <td class="ytd-landscape-col" style="color:var(--col-purple); font-weight:800;">${fmtNum(totalUserYtdAmt)}원</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  `;


  // v38.19: 사용자별 월 정산 패널 (원금 기준 · 사용자별 비율 선택 · 통장/CMA 입금 연동)
  const primaryUserName = (state.users && state.users[0] && state.users[0].name) || '본인';
  const settleTarget = userSettleMonthMode === 'cur'
    ? { y, m, ym: curYMKey, label: `${y}.${pad2(m)} 당월` }
    : { y: prev.y, m: prev.m, ym: prevYMKey, label: `${prev.y}.${pad2(prev.m)} 전월` };

  const settleBaseMap = new Map();
  (state.users || []).forEach((u, idx) => {
    if (!u || !u.name || u.name === primaryUserName) return;
    const col = u.color || USER_COLOR_PALETTE[idx % USER_COLOR_PALETTE.length];
    settleBaseMap.set(u.name, { name: u.name, color: col, baseAmt: 0, txCount: 0 });
  });

  (state.expenseTransactions || []).forEach(tx => {
    if (!tx || !tx.date || tx.date > expUserCutoffIso) return;
    if (tx.isVoucherCharge) return;
    const uName = tx.user || primaryUserName;
    if (uName === primaryUserName) return;
    const eff = typeof getExpenseMonthlyEffects === 'function'
      ? getExpenseMonthlyEffects(tx, expUserCutoffIso)
      : { catByYM: { [(tx.date || '').slice(0, 7)]: Number(tx.netAmount) || 0 } };
    const delta = Number((eff.catByYM || {})[settleTarget.ym]) || 0;
    const isTargetTx = (tx.date || '').slice(0, 7) === settleTarget.ym;
    if (!delta && !isTargetTx) return;
    if (!settleBaseMap.has(uName)) {
      const col = USER_COLOR_PALETTE[(settleBaseMap.size + 1) % USER_COLOR_PALETTE.length];
      settleBaseMap.set(uName, { name: uName, color: col, baseAmt: 0, txCount: 0 });
    }
    const row = settleBaseMap.get(uName);
    row.baseAmt += delta;
    if (isTargetTx) row.txCount += 1;
  });

  const settleRows = [...settleBaseMap.values()].filter(r => {
    const settledTx = typeof findUserSettlementTx === 'function' ? findUserSettlementTx(r.name, settleTarget.ym) : null;
    return r.baseAmt > 0 || r.txCount > 0 || !!settledTx;
  });

  let totalSettleBase = 0;
  let totalSettleDue = 0;
  let totalSettledPaid = 0;
  let unsettledCount = 0;

  const settleRowsHtml = settleRows.length
    ? settleRows.map(r => {
        const ratio = typeof getUserSettlementRatio === 'function' ? getUserSettlementRatio(r.name) : 100;
        const baseAmt = Math.max(0, Math.round(r.baseAmt));
        const dueAmt = Math.round(baseAmt * ratio / 100);
        const existingTx = typeof findUserSettlementTx === 'function' ? findUserSettlementTx(r.name, settleTarget.ym) : null;
        totalSettleBase += baseAmt;
        totalSettleDue += dueAmt;
        if (existingTx) {
          totalSettledPaid += Math.round(Number(existingTx.amount) || 0);
        } else if (dueAmt > 0) {
          unsettledCount += 1;
        }

        const presets = [100, 50, 33.3];
        const presetBtns = presets.map(p => {
          const isAct = Math.abs(ratio - p) < 0.2;
          const lbl = p === 33.3 ? '1/3' : `${p}%`;
          return `<button type="button" class="settle-ratio-pill ${isAct ? 'active' : ''}" data-settle-ratio-user="${escapeHtml(r.name)}" data-settle-ratio-val="${p}">${lbl}</button>`;
        }).join('');

        const btnHtml = existingTx
          ? `<button type="button" class="card-bill-pay-btn paid" data-user-settle-open="${escapeHtml(r.name)}" data-user-settle-base="${baseAmt}" data-user-settle-due="${dueAmt}" data-user-settle-ratio="${ratio}" title="${escapeHtml(existingTx.date)} · ${escapeHtml(existingTx.bank)} ${escapeHtml(existingTx.account)} (+${fmtNum(existingTx.amount)}원) · 클릭하여 수정/취소">✓ 정산완료 (${escapeHtml(existingTx.bank)} +${fmtCompact(existingTx.amount)})</button>`
          : `<button type="button" class="card-bill-pay-btn" data-user-settle-open="${escapeHtml(r.name)}" data-user-settle-base="${baseAmt}" data-user-settle-due="${dueAmt}" data-user-settle-ratio="${ratio}" ${dueAmt <= 0 ? 'disabled style="opacity:0.45;"' : ''}>정산 입금 (+${fmtCompact(dueAmt)})</button>`;

        return `
          <tr>
            <td>
              <span class="user-name-cell">
                <span class="user-dot" style="background:${r.color};"></span>
                <span>${escapeHtml(r.name)}</span>
                <span style="font-size:10.5px; color:var(--text-muted); font-weight:600;">(${r.txCount}건)</span>
              </span>
            </td>
            <td style="text-align:right; font-weight:700; color:var(--text-sub);">${fmtNum(baseAmt)}원</td>
            <td>
              <div class="settle-ratio-group">
                ${presetBtns}
                <div class="settle-ratio-input-wrap">
                  <input type="number" min="0" max="100" step="1" class="settle-ratio-input" data-settle-ratio-input="${escapeHtml(r.name)}" value="${ratio}" aria-label="${escapeHtml(r.name)} 정산비율(%)" />
                  <span>%</span>
                </div>
              </div>
            </td>
            <td style="text-align:right; font-weight:900; color:var(--col-asset);">${fmtNum(dueAmt)}원</td>
            <td style="text-align:right;">${btnHtml}</td>
          </tr>
        `;
      }).join('')
    : `<tr><td colspan="5" style="text-align:center; padding:14px; color:var(--text-muted); font-size:12px;">${settleTarget.label} 기준 본인(${escapeHtml(primaryUserName)}) 외 정산 대상 지출 내역이 없습니다.</td></tr>`;

  const settleStatusSummaryHtml = settleRows.length
    ? (unsettledCount === 0 && totalSettleDue > 0
      ? `<span class="cat-mgr-count" style="color:var(--col-income); border-color:var(--col-income);">✓ 전원 정산완료 (+${fmtNum(totalSettledPaid)}원)</span>`
      : `<span style="font-size:11.5px; font-weight:700; color:var(--text-muted);">정산 예정 <strong style="color:var(--col-asset);">${fmtNum(totalSettleDue)}원</strong>${totalSettledPaid > 0 ? ` · 완료 <strong style="color:var(--col-income);">${fmtNum(totalSettledPaid)}원</strong>` : ''}${unsettledCount > 0 ? ` · 미정산 <strong style="color:var(--col-debt);">${unsettledCount}명</strong>` : ''}</span>`)
    : '';

  const userSettlementPanelHtml = `
    <div class="user-settle-panel ${userSettlePanelCollapsed ? 'collapsed' : ''}" id="userSettlementPanel">
      <div class="user-settle-head">
        <div class="user-settle-title">
          <span>🤝 사용자별 월 정산</span>
          <div class="user-settle-month-tabs">
            <button type="button" class="settle-mo-btn ${userSettleMonthMode === 'prev' ? 'active' : ''}" data-settle-mo="prev">전월 (${prev.y}.${pad2(prev.m)})</button>
            <button type="button" class="settle-mo-btn ${userSettleMonthMode === 'cur' ? 'active' : ''}" data-settle-mo="cur">당월 (${y}.${pad2(m)})</button>
          </div>
          <span style="font-size:11px; color:var(--text-muted); font-weight:600;">원금 기준 · 소득 미포함(계좌 입금)</span>
        </div>
        <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
          ${settleStatusSummaryHtml}
          <button type="button" class="btn-mini" id="toggleUserSettlePanelBtn">${userSettlePanelCollapsed ? '펼치기' : '접기'}</button>
        </div>
      </div>
      <div class="user-settle-body">
        <div id="userSettleDrawerSlot"></div>
        <div class="user-settle-table-wrap">
          <table class="user-settle-table">
            <thead>
              <tr>
                <th>정산 대상</th>
                <th style="text-align:right;">결제 원금</th>
                <th>정산 비율</th>
                <th style="text-align:right; color:var(--col-asset);">정산 예정액</th>
                <th style="text-align:right;">정산 처리</th>
              </tr>
            </thead>
            <tbody>
              ${settleRowsHtml}
              ${settleRows.length ? `
                <tr style="background:var(--surface-2); font-weight:800;">
                  <td>합계 (${settleRows.length}명)</td>
                  <td style="text-align:right; color:var(--text-sub);">${fmtNum(totalSettleBase)}원</td>
                  <td style="font-size:11px; color:var(--text-muted); font-weight:600;">비율은 사용자별 자동 저장</td>
                  <td style="text-align:right; color:var(--col-asset); font-weight:900;">${fmtNum(totalSettleDue)}원</td>
                  <td style="text-align:right; font-size:11.5px; color:var(--col-income); font-weight:800;">입금완료 ${fmtNum(totalSettledPaid)}원</td>
                </tr>
              ` : ''}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  `;

  const grandBenefitRate = totalExpCur > 0 ? (grandBenefit / totalExpCur) * 100 : 0;

  document.getElementById('expenseAnalysisContainer').innerHTML = `
    <div class="kpi-grid">
      <div class="kpi-card" style="--kpi-accent: var(--col-expense);">
        <div class="kpi-label">당월 총 소비 (${y}.${pad2(m)}${ufSuffix})</div>
        <div class="kpi-val-row"><div class="kpi-val" style="color:var(--col-expense);">${fmtNum(totalExpCur)}원</div><div class="kpi-sub">혜택 ${fmtNum(grandBenefit)}원 (${grandBenefitRate.toFixed(2)}%)</div></div>
      </div>
      <div class="kpi-card" style="--kpi-accent: var(--col-debt);">
        <div class="kpi-label">전월 대비 소비증감 (${prev.m}월 → ${m}월)</div>
        <div class="kpi-val-row"><div class="kpi-val ${expDelta.cls}">${expDelta.amountText}원</div><div class="kpi-sub ${expDelta.cls}">${expDelta.pctText}</div></div>
      </div>
      <div class="kpi-card" style="--kpi-accent: var(--col-income);">
        <div class="kpi-label">당월 저축률 · 저축금액</div>
        <div class="kpi-val-row"><div class="kpi-val" style="color:var(--col-income);">${savingRate.toFixed(1)}%</div><div class="kpi-sub">${savingAmt >= 0 ? '' : '-'}${fmtNum(Math.abs(savingAmt))}원</div></div>
      </div>
    </div>

    ${userExpensePanelHtml}

    ${userSettlementPanelHtml}

    <div class="exp-toolbar">
      <div class="exp-toolbar-note">■ 금융사 → 결제수단 → 상품별 <strong>월별 청구금액</strong> <span style="font-size:11px; color:var(--text-muted); font-weight:600;">(신용카드: 1일~말일 사용분 익월 청구)</span> · 실적/혜택</div>
      <div class="exp-toolbar-btns">
        <button type="button" class="btn-mini" id="expandAllInstBtn">전체 펼치기</button>
        <button type="button" class="btn-mini" id="collapseAllInstBtn">전체 접기</button>
      </div>
    </div>

    <div id="cardBillPayDrawerSlot"></div>

    <div class="exp-col-header exp-ytd-grid">
      <div>금융사 / 결제수단 / 상품 (월별 청구금액)</div>
      <div class="num-col prev">전월 청구 (${prev.m}월)</div>
      <div class="num-col cur-col">당월 청구 (${m}월)</div>
      <div class="num-col">익월 청구 (${next.m}월)</div>
      <div class="num-col ytd-landscape-col">연간 누계 (1~${m}월)</div>
    </div>

    ${finalInstBlocksHtml}

    <div class="grand-total-bar exp-ytd-grid">
      <div style="font-size:13px; font-weight:800;">전체 금융사 월별 청구 합계</div>
      <div class="num-cell prev">${fmtNum(grandPrev)}원</div>
      <div class="num-cell cur" style="color:var(--col-expense);">${fmtNum(grandCur)}원</div>
      <div class="num-cell next">${fmtNum(grandNext)}원</div>
      <div class="num-cell ytd ytd-landscape-col">${fmtNum(grandYtd)}원</div>
    </div>
  `;

  document.querySelectorAll('#expenseAnalysisContainer .exp-group-header').forEach(hdr => {
    hdr.addEventListener('click', () => hdr.parentElement.classList.toggle('collapsed'));
  });
  document.querySelectorAll('#expenseAnalysisContainer .inst-header').forEach(hdr => {
    hdr.addEventListener('click', () => hdr.parentElement.classList.toggle('collapsed'));
  });
  document.querySelectorAll('#expenseAnalysisContainer [data-prod-toggle]').forEach(row => {
    row.addEventListener('click', () => row.parentElement.classList.toggle('collapsed'));
  });
  document.querySelectorAll('#expenseAnalysisContainer [data-inst-move]').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      if (moveArrayItem(state.paymentHierarchy, Number(btn.dataset.instIdx), Number(btn.dataset.instIdx) + Number(btn.dataset.instMove))) {
        saveState(); renderExpenseAnalysis();
      }
    });
  });
  if (reorderMode) {
    document.querySelectorAll('#expenseAnalysisContainer .inst-block').forEach(blk => {
      const idx = Number(blk.dataset.instIdx);
      blk.addEventListener('dragstart', e => { dragInstIdx = idx; blk.classList.add('dragging-item'); e.dataTransfer.effectAllowed = 'move'; });
      blk.addEventListener('dragend', () => { blk.classList.remove('dragging-item'); dragInstIdx = null; });
      blk.addEventListener('dragover', e => { if (dragInstIdx !== null && dragInstIdx !== idx) { e.preventDefault(); blk.classList.add('drag-over-target'); } });
      blk.addEventListener('dragleave', () => blk.classList.remove('drag-over-target'));
      blk.addEventListener('drop', e => {
        e.preventDefault(); blk.classList.remove('drag-over-target');
        if (dragInstIdx !== null && moveArrayItem(state.paymentHierarchy, dragInstIdx, idx)) { saveState(); renderExpenseAnalysis(); }
      });
    });
  }
  const uToggleBtn = document.getElementById('toggleUserExpPanelBtn');
  const uPanel = document.getElementById('userExpensePanel');
  if (uToggleBtn && uPanel) {
    uToggleBtn.addEventListener('click', () => {
      const collapsed = uPanel.classList.toggle('collapsed');
      uToggleBtn.textContent = collapsed ? '펼치기' : '접기';
    });
  }
  const expBtn = document.getElementById('expandAllInstBtn'), colBtn = document.getElementById('collapseAllInstBtn');
  if (expBtn) expBtn.addEventListener('click', () => document.querySelectorAll('#expenseAnalysisContainer .exp-group-accordion, #expenseAnalysisContainer .inst-block, #expenseAnalysisContainer .product-block').forEach(b => b.classList.remove('collapsed')));
  if (colBtn) colBtn.addEventListener('click', () => document.querySelectorAll('#expenseAnalysisContainer .exp-group-accordion, #expenseAnalysisContainer .inst-block, #expenseAnalysisContainer .product-block').forEach(b => b.classList.add('collapsed')));


  // v38.19: 사용자별 월 정산 이벤트 바인딩 (월 전환 · 접기 · 비율 변경 · 정산 입금 드로어)
  const usToggleBtn = document.getElementById('toggleUserSettlePanelBtn');
  const usPanel = document.getElementById('userSettlementPanel');
  if (usToggleBtn && usPanel) {
    usToggleBtn.addEventListener('click', () => {
      userSettlePanelCollapsed = usPanel.classList.toggle('collapsed');
      usToggleBtn.textContent = userSettlePanelCollapsed ? '펼치기' : '접기';
    });
  }
  document.querySelectorAll('#userSettlementPanel [data-settle-mo]').forEach(btn => {
    btn.addEventListener('click', () => {
      const nextMode = btn.dataset.settleMo === 'cur' ? 'cur' : 'prev';
      if (userSettleMonthMode !== nextMode) {
        userSettleMonthMode = nextMode;
        renderExpenseSubAnalysis();
      }
    });
  });
  document.querySelectorAll('#userSettlementPanel [data-settle-ratio-user]').forEach(btn => {
    btn.addEventListener('click', () => {
      const uName = btn.dataset.settleRatioUser;
      const val = Number(btn.dataset.settleRatioVal);
      if (typeof setUserSettlementRatio === 'function') setUserSettlementRatio(uName, val);
      renderExpenseSubAnalysis();
    });
  });
  document.querySelectorAll('#userSettlementPanel [data-settle-ratio-input]').forEach(inp => {
    inp.addEventListener('change', () => {
      const uName = inp.dataset.settleRatioInput;
      const val = Number(inp.value);
      if (typeof setUserSettlementRatio === 'function') setUserSettlementRatio(uName, Number.isFinite(val) ? val : 100);
      renderExpenseSubAnalysis();
    });
  });
  document.querySelectorAll('#userSettlementPanel [data-user-settle-open]').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      const targetUser = btn.dataset.userSettleOpen;
      const baseAmt = Math.max(0, Number(btn.dataset.userSettleBase) || 0);
      const dueAmt = Math.max(0, Number(btn.dataset.userSettleDue) || 0);
      const ratio = Number(btn.dataset.userSettleRatio) || 0;
      const targetYM = settleTarget.ym;
      const slot = document.getElementById('userSettleDrawerSlot');
      if (!slot || typeof getRegisteredLiquidAccounts !== 'function') return;

      const existing = typeof findUserSettlementTx === 'function' ? findUserSettlementTx(targetUser, targetYM) : null;
      const defAcct = existing
        ? { bank: existing.bank || '', account: existing.account || '' }
        : (typeof getDefaultUserSettlementAccount === 'function' ? getDefaultUserSettlementAccount(targetUser) : { bank: '', account: '' });
      const accts = getRegisteredLiquidAccounts(true);
      if (!accts.length) {
        showToast('등록된 입출금/CMA 계좌가 없습니다. [설정 › 계좌 관리]에서 먼저 등록하세요.', { type: 'warn' });
        return;
      }
      const todayIso = getTodayISO();
      const defDate = existing ? existing.date : todayIso;
      const initAmt = existing ? existing.amount : dueAmt;
      const initMemo = existing ? (existing.memo || '') : `${targetUser} ${targetYM} 지출 정산 입금 (${ratio}%)`;

      const acctOptsHtml = accts.map(a => {
        const val = `${a.bank}|${a.account}`;
        const sel = (a.bank === defAcct.bank && a.account === defAcct.account) ? 'selected' : '';
        const live = typeof getLiveCashBalanceForAccount === 'function' ? getLiveCashBalanceForAccount(a.bank, a.account) : null;
        const balHint = live ? ` (잔고 ${fmtNum(live.balance)}원)` : ' (잔고 미설정)';
        return `<option value="${escapeHtml(val)}" ${sel}>${escapeHtml(a.bank)} · ${escapeHtml(a.account)}${a.isSecurities ? ' [CMA]' : ''}${balHint}</option>`;
      }).join('');

      slot.innerHTML = `
        <div class="card-bill-pay-drawer" style="border-left:4px solid var(--col-income); margin-bottom:10px;">
          <div class="card-bill-pay-drawer-head">
            <span>🤝 ${escapeHtml(targetUser)} · ${escapeHtml(targetYM)} 지출 정산 입금 (원금 ${fmtNum(baseAmt)}원 × ${ratio}%) ${existing ? '<span class="cat-mgr-count" style="color:var(--col-income); border-color:var(--col-income); margin-left:4px;">정산완료 수정</span>' : ''}</span>
            <button type="button" class="btn-mini" id="closeUserSettleDrawerBtn">닫기 ✕</button>
          </div>
          <div class="tax-extra-editor-grid cols-4">
            <div class="tax-extra-field">
              <label>정산 입금일</label>
              <input type="date" id="ustDateInput" value="${escapeHtml(defDate)}" style="text-align:left;" />
            </div>
            <div class="tax-extra-field" style="grid-column: span 2;">
              <label>입금 통장 / CMA 계좌 (잔고 + 반영)</label>
              <select id="ustAcctSelect">${acctOptsHtml}</select>
            </div>
            <div class="tax-extra-field">
              <label>실입금 금액 (원)</label>
              <input type="text" inputmode="numeric" id="ustAmtInput" value="${fmtNum(initAmt)}" />
            </div>
            <div class="tax-extra-field" style="grid-column: span 4;">
              <label>메모</label>
              <input type="text" id="ustMemoInput" value="${escapeHtml(initMemo)}" style="text-align:left;" />
            </div>
          </div>
          <div class="tax-extra-actions">
            <span style="font-size:11px; color:var(--text-muted); font-weight:600;">선택한 통장/CMA 잔고에 +입금 반영되고 현금흐름에 표시됩니다. (소득·저축률·연말정산 미포함)</span>
            <div style="display:flex; gap:6px;">
              ${existing ? `<button type="button" class="btn-danger" id="delUserSettleBtn" style="padding:4px 10px; font-size:11.5px;">정산 취소</button>` : ''}
              <button type="button" class="btn-mini accent" id="saveUserSettleBtn" style="padding:5px 12px;">${existing ? '정산 수정' : '정산 입금 반영'}</button>
            </div>
          </div>
        </div>
      `;

      const amtInp = document.getElementById('ustAmtInput');
      if (amtInp) {
        amtInp.addEventListener('input', () => {
          const fmt = formatCommaInputStr(amtInp.value, false);
          if (amtInp.value !== fmt) amtInp.value = fmt;
        });
      }
      const closeBtn = document.getElementById('closeUserSettleDrawerBtn');
      if (closeBtn) closeBtn.addEventListener('click', () => { slot.innerHTML = ''; });
      const saveBtn = document.getElementById('saveUserSettleBtn');
      if (saveBtn) {
        saveBtn.addEventListener('click', () => {
          const dt = (document.getElementById('ustDateInput') && document.getElementById('ustDateInput').value) || defDate;
          const acctVal = (document.getElementById('ustAcctSelect') && document.getElementById('ustAcctSelect').value) || '';
          const [bName, aName] = acctVal.split('|');
          const amt = parseNum(document.getElementById('ustAmtInput') && document.getElementById('ustAmtInput').value);
          const memo = (document.getElementById('ustMemoInput') && document.getElementById('ustMemoInput').value) || '';
          if (!bName || !aName || !(amt > 0)) { showToast('입금 계좌와 금액을 확인하세요.'); return; }
          saveUserSettlementPayment({
            settlementUser: targetUser,
            settlementYM: targetYM,
            date: dt,
            bank: bName,
            account: aName,
            amount: amt,
            ratio,
            baseAmt,
            memo
          });
          renderAll();
          showToast(`${targetUser} ${targetYM} 정산 +${fmtNum(amt)}원이 ${bName} ${aName} 계좌에 반영되었습니다.`);
        });
      }
      const delBtn = document.getElementById('delUserSettleBtn');
      if (delBtn) {
        delBtn.addEventListener('click', () => {
          if (deleteUserSettlementPayment(targetUser, targetYM)) {
            renderAll();
            showToast(`${targetUser} ${targetYM} 정산 입금이 취소되고 계좌 잔고가 복원되었습니다.`);
          }
        });
      }
      slot.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  });

  // v36.70: 신용카드 원클릭 대금출금 드로어 바인딩
  document.querySelectorAll('#expenseAnalysisContainer [data-card-bill-pay]').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      const cardInst = btn.dataset.cardBillPay;
      const defaultAmt = Number(btn.dataset.cardBillAmt) || 0;
      const billYM = ymKey(y, m);
      const slot = document.getElementById('cardBillPayDrawerSlot');
      if (!slot || typeof getRegisteredLiquidAccounts !== 'function') return;

      const existing = typeof findCardBillPaymentTx === 'function' ? findCardBillPaymentTx(cardInst, billYM) : null;
      const defAcct = existing
        ? { bank: existing.bank, account: existing.account }
        : (typeof getDefaultCardBillAccount === 'function' ? getDefaultCardBillAccount(cardInst) : { bank: '현금', account: '현금' });
      const accts = getRegisteredLiquidAccounts(true);
      const todayIso = getTodayISO();
      const defDate = existing
        ? existing.date
        : (todayIso.startsWith(billYM) ? todayIso : `${billYM}-25`);
      const initAmt = existing ? existing.amount : defaultAmt;
      const autoPtsInfo = typeof computeCardBillEarnedPoints === 'function'
        ? computeCardBillEarnedPoints(cardInst, billYM)
        : { totalPoints: 0, byProd: {}, usageYM: '' };
      const initPts = (existing && existing.hasEarnedPointsField)
        ? (Number(existing.earnedPoints) || 0)
        : (existing && Number(existing.earnedPoints) > 0 ? Number(existing.earnedPoints) : autoPtsInfo.totalPoints);
      const ptsProdHint = Object.keys(autoPtsInfo.byProd || {}).length
        ? Object.entries(autoPtsInfo.byProd).map(([pn, pv]) => `${pn} ${fmtNum(pv)}P`).join(' · ')
        : '적립형 카드 혜택 없음 (직접 입력 가능)';

      const acctOptsHtml = accts.map(a => {
        const val = `${a.bank}|${a.account}`;
        const sel = (a.bank === defAcct.bank && a.account === defAcct.account) ? 'selected' : '';
        const live = typeof getLiveCashBalanceForAccount === 'function' ? getLiveCashBalanceForAccount(a.bank, a.account) : null;
        const balHint = live ? ` (잔고 ${fmtNum(live.balance)}원)` : ' (잔고 미설정)';
        return `<option value="${val.replace(/"/g, '&quot;')}" ${sel}>${a.bank} · ${a.account}${a.isSecurities ? ' [CMA]' : ''}${balHint}</option>`;
      }).join('');

      slot.innerHTML = `
        <div class="card-bill-pay-drawer">
          <div class="card-bill-pay-drawer-head">
            <span>💳 ${cardInst} ${y}년 ${m}월 청구대금 통장 출금 ${existing ? '<span class="cat-mgr-count" style="color:var(--col-income); border-color:var(--col-income); margin-left:4px;">출금완료 수정</span>' : ''}</span>
            <button type="button" class="btn-mini" id="closeCardBillDrawerBtn">닫기 ✕</button>
          </div>
          <div class="tax-extra-editor-grid cols-4">
            <div class="tax-extra-field">
              <label>출금일</label>
              <input type="date" id="cbpDateInput" value="${defDate}" style="text-align:left;" />
            </div>
            <div class="tax-extra-field" style="grid-column: span 2;">
              <label>출금 통장 / CMA 계좌</label>
              <select id="cbpAcctSelect">${acctOptsHtml}</select>
            </div>
            <div class="tax-extra-field">
              <label>실출금 금액 (원)</label>
              <input type="text" inputmode="numeric" id="cbpAmtInput" value="${fmtNum(initAmt)}" />
            </div>
            <div class="tax-extra-field" style="grid-column: span 2;">
              <label style="color:var(--col-purple);">포인트 적립 (P · 대체/기타자산 › 포인트 › ${cardInst})</label>
              <input type="text" inputmode="numeric" id="cbpPointsInput" value="${initPts > 0 ? fmtNum(initPts) : ''}" placeholder="0 (자동 ${fmtNum(autoPtsInfo.totalPoints)}P)" />
            </div>
            <div class="tax-extra-field" style="grid-column: span 2; display:flex; align-items:flex-end; padding-bottom:6px;">
              <span style="font-size:11px; color:var(--text-muted); font-weight:600;">자동집계: ${ptsProdHint}</span>
            </div>
          </div>
          <div class="tax-extra-actions">
            <span style="font-size:11px; color:var(--text-muted); font-weight:600;">출금 통장 잔액에서 차감되고, 적립 포인트는 출금일 기준으로 포인트 잔고에 자동 누적됩니다.</span>
            <div style="display:flex; gap:6px;">
              ${existing ? `<button type="button" class="btn-danger" id="delCardBillPayBtn" style="padding:4px 10px; font-size:11.5px;">출금 취소</button>` : ''}
              <button type="button" class="btn-mini accent" id="saveCardBillPayBtn" style="padding:5px 12px;">${existing ? '출금 수정' : '출금 반영'}</button>
            </div>
          </div>
        </div>
      `;

      ['cbpAmtInput', 'cbpPointsInput'].forEach(fid => {
        const el = document.getElementById(fid);
        if (!el) return;
        el.addEventListener('input', () => {
          const fmt = formatCommaInputStr(el.value, false);
          if (el.value !== fmt) el.value = fmt;
        });
      });
      const closeBtn = document.getElementById('closeCardBillDrawerBtn');
      if (closeBtn) closeBtn.addEventListener('click', () => { slot.innerHTML = ''; });
      const saveBtn = document.getElementById('saveCardBillPayBtn');
      if (saveBtn) {
        saveBtn.addEventListener('click', () => {
          const dt = (document.getElementById('cbpDateInput') && document.getElementById('cbpDateInput').value) || defDate;
          const acctVal = (document.getElementById('cbpAcctSelect') && document.getElementById('cbpAcctSelect').value) || '';
          const [bName, aName] = acctVal.split('|');
          const amt = parseNum(document.getElementById('cbpAmtInput') && document.getElementById('cbpAmtInput').value);
          const pts = Math.max(0, parseNum(document.getElementById('cbpPointsInput') && document.getElementById('cbpPointsInput').value));
          if (!bName || !aName || !(amt > 0)) { showToast('출금 계좌와 금액을 확인하세요.'); return; }
          saveCardBillPayment({ cardInst, billYM, date: dt, bank: bName, account: aName, amount: amt, earnedPoints: pts });
          renderAll();
          showToast(`${cardInst} ${m}월 대금 ${fmtNum(amt)}원 출금${pts > 0 ? ` · 포인트 +${fmtNum(pts)}P 적립` : ''} 반영 완료`);
        });
      }
      const delBtn = document.getElementById('delCardBillPayBtn');
      if (delBtn) {
        delBtn.addEventListener('click', () => {
          if (deleteCardBillPayment(cardInst, billYM)) {
            renderAll();
            showToast(`${cardInst} ${m}월 대금 출금이 취소되고 통장 잔고가 복원되었습니다.`);
          }
        });
      }
      slot.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  });

  // v37.69: 체크카드 월별 캐시백 입금 드로어 바인딩
  document.querySelectorAll('#expenseAnalysisContainer [data-check-cb-inst]').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      const cardInst = btn.dataset.checkCbInst;
      const cardProd = btn.dataset.checkCbProd;
      const totalDiscBen = Math.max(0, Number(btn.dataset.checkCbBen) || 0);
      const usageYM = ymKey(y, m);
      const slot = document.getElementById('cardBillPayDrawerSlot');
      if (!slot || typeof getRegisteredLiquidAccounts !== 'function') return;

      const cbStat = typeof getCheckCardCashbackStatusForMonth === 'function'
        ? getCheckCardCashbackStatusForMonth(cardInst, cardProd, usageYM)
        : { monthlyTx: null, perTxList: [], perTxTotal: 0, monthlyTotal: 0, totalReceived: 0 };
      const existing = cbStat.monthlyTx;
      const defAcct = existing
        ? { bank: existing.bank || '', account: existing.account || '' }
        : (typeof getDefaultCheckCashbackAccount === 'function' ? getDefaultCheckCashbackAccount(cardInst, cardProd) : { bank: '', account: '' });
      const accts = getRegisteredLiquidAccounts(true);
      const todayIso = getTodayISO();
      const nextMo = getNextYM(y, m, 1);
      const defDate = existing
        ? existing.date
        : (todayIso.slice(0, 7) >= usageYM ? todayIso : `${ymKey(nextMo.y, nextMo.m)}-15`);
      const suggestedAmt = existing
        ? existing.amount
        : Math.max(0, totalDiscBen - cbStat.perTxTotal);

      const acctOptsHtml = `<option value="">입금 계좌 미지정 (수입만 기록)</option>` + accts.map(a => {
        const val = `${a.bank}|${a.account}`;
        const sel = (a.bank === defAcct.bank && a.account === defAcct.account) ? 'selected' : '';
        const live = typeof getLiveCashBalanceForAccount === 'function' ? getLiveCashBalanceForAccount(a.bank, a.account) : null;
        const balHint = live ? ` (잔고 ${fmtNum(live.balance)}원)` : ' (잔고 미설정)';
        return `<option value="${escapeHtml(val)}" ${sel}>${escapeHtml(a.bank)} · ${escapeHtml(a.account)}${a.isSecurities ? ' [CMA]' : ''}${balHint}</option>`;
      }).join('');

      const perTxNoteHtml = cbStat.perTxList.length
        ? `<div style="margin-bottom:8px; padding:6px 9px; border-radius:8px; background:var(--surface-2); border:1px solid var(--border); font-size:11px; color:var(--text-sub);">
            <strong style="color:var(--col-asset);">✓ 기등록 건별 캐시백 ${cbStat.perTxList.length}건 (합계 +${fmtNum(cbStat.perTxTotal)}원)</strong>
            · ${m}월 총 할인혜택 ${fmtNum(totalDiscBen)}원 중 잔여 <strong>${fmtNum(Math.max(0, totalDiscBen - cbStat.perTxTotal))}원</strong>
          </div>`
        : '';

      slot.innerHTML = `
        <div class="card-bill-pay-drawer" style="border-left:4px solid var(--col-asset);">
          <div class="card-bill-pay-drawer-head">
            <span>💰 ${escapeHtml(cardInst)} ${escapeHtml(cardProd)} (${y}년 ${m}월 사용분) 체크카드 캐시백 입금 ${existing ? '<span class="cat-mgr-count" style="color:var(--col-income); border-color:var(--col-income); margin-left:4px;">입금완료 수정</span>' : ''}</span>
            <button type="button" class="btn-mini" id="closeCheckCbDrawerBtn">닫기 ✕</button>
          </div>
          ${perTxNoteHtml}
          <div class="tax-extra-editor-grid cols-4">
            <div class="tax-extra-field">
              <label>캐시백 입금일</label>
              <input type="date" id="chkCbDateInput" value="${escapeHtml(defDate)}" style="text-align:left;" />
            </div>
            <div class="tax-extra-field" style="grid-column: span 2;">
              <label>입금 계좌 (통장 / CMA 잔고 + 연동)</label>
              <select id="chkCbAcctSelect">${acctOptsHtml}</select>
            </div>
            <div class="tax-extra-field">
              <label>캐시백 실입금액 (원)</label>
              <input type="text" inputmode="numeric" id="chkCbAmtInput" value="${suggestedAmt > 0 ? fmtNum(suggestedAmt) : ''}" placeholder="0" />
            </div>
            <div class="tax-extra-field" style="grid-column: span 4;">
              <label>입금 메모 (선택)</label>
              <input type="text" id="chkCbMemoInput" value="${existing ? escapeHtml(existing.memo || '') : ''}" placeholder="[체크카드 캐시백] ${escapeHtml(cardInst)} ${escapeHtml(cardProd)} (${usageYM} 사용분)" style="text-align:left;" />
            </div>
          </div>
          <div class="tax-extra-actions">
            <span style="font-size:11px; color:var(--text-muted); font-weight:600;">수입 [양도·기타소득 › 카드캐시백]으로 자동 등록되며, 선택한 통장·CMA 잔고에 입금일 기준으로 가산됩니다.</span>
            <div style="display:flex; gap:6px;">
              ${existing ? `<button type="button" class="btn-danger" id="delCheckCbBtn" style="padding:4px 10px; font-size:11.5px;">캐시백 취소</button>` : ''}
              <button type="button" class="btn-mini accent" id="saveCheckCbBtn" style="padding:5px 12px;">${existing ? '캐시백 수정' : '캐시백 입금 반영'}</button>
            </div>
          </div>
        </div>
      `;

      const amtEl = document.getElementById('chkCbAmtInput');
      if (amtEl) {
        amtEl.addEventListener('input', () => {
          const fmt = formatCommaInputStr(amtEl.value, false);
          if (amtEl.value !== fmt) amtEl.value = fmt;
        });
      }
      const closeBtn = document.getElementById('closeCheckCbDrawerBtn');
      if (closeBtn) closeBtn.addEventListener('click', () => { slot.innerHTML = ''; });
      const saveBtn = document.getElementById('saveCheckCbBtn');
      if (saveBtn) {
        saveBtn.addEventListener('click', () => {
          const dt = (document.getElementById('chkCbDateInput') && document.getElementById('chkCbDateInput').value) || defDate;
          const acctVal = (document.getElementById('chkCbAcctSelect') && document.getElementById('chkCbAcctSelect').value) || '';
          const [bName, aName] = acctVal ? acctVal.split('|') : ['', ''];
          const amt = Math.round(parseNum(document.getElementById('chkCbAmtInput') && document.getElementById('chkCbAmtInput').value) || 0);
          const memoVal = String((document.getElementById('chkCbMemoInput') && document.getElementById('chkCbMemoInput').value) || '').trim();
          if (!(amt > 0)) { showToast('캐시백 실입금액을 1원 이상 입력하세요.'); return; }
          saveMonthlyCheckCardCashback({ cardInst, cardProd, usageYM, date: dt, bank: bName, account: aName, amount: amt, memo: memoVal });
          renderAll();
          const acctMsg = bName ? ` → ${bName} ${aName}` : '';
          showToast(`${cardInst} ${cardProd} 캐시백 +${fmtNum(amt)}원 입금${acctMsg} 반영 완료`);
        });
      }
      const delBtn = document.getElementById('delCheckCbBtn');
      if (delBtn) {
        delBtn.addEventListener('click', () => {
          if (deleteMonthlyCheckCardCashback(cardInst, cardProd, usageYM)) {
            renderAll();
            showToast(`${cardInst} ${cardProd} ${m}월 캐시백 입금이 취소되고 계좌 잔고가 복원되었습니다.`);
          }
        });
      }
      slot.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  });
}
