/* js/03-dashboard.js — 사용자 복수 필터, 대시보드 렌더링·상세 모달, 원UI 연월·날짜 휠 피커 */

/* ================= MULTI-USER FILTER ENGINE (v33: 대시보드 & 소비분석 복수선택) ================= */
let selectedUserFilter = new Set(); // empty = 전체 (모든 사용자)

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
      <button type="button" class="uf-pill ${isAct ? 'active' : ''}" data-uf-user="${u.name}" style="--uf-col:${u.color};">
        <span class="user-dot" style="background:${u.color};"></span>
        <span>${u.name}</span>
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

  if (secKey === 'expense') {
    return (state.expenseTransactions || []).reduce((sum, tx) => {
      if (tx.cat1 !== cat.name) return sum;
      if (!isUserSelected(tx.user || primaryUser)) return sum;
      let delta = 0;
      if ((tx.date || '').startsWith(key)) delta += (Number(tx.netAmount) || 0);
      if (tx.isCancelled && typeof getExpenseCancellationInfo === 'function') {
        const cInfo = getExpenseCancellationInfo(tx);
        if (cInfo.isCancelled && cInfo.cancelYM === key) delta -= cInfo.cancelAmount;
      }
      return sum + delta;
    }, 0);
  }

  if (secKey === 'income') {
    const cashSum = (state.incomeTransactions || []).reduce((sum, tx) => {
      if (tx.cat1 !== cat.name) return sum;
      if (!(tx.date || '').startsWith(key)) return sum;
      if (!isUserSelected(tx.user || primaryUser)) return sum;
      return sum + (Number(tx.amount) || 0);
    }, 0);
    const virtSum = (state.virtualIncomeTransactions || []).reduce((sum, tx) => {
      if (tx.cat1 !== cat.name) return sum;
      if (!(tx.date || '').startsWith(key)) return sum;
      if (!isUserSelected(tx.user || primaryUser)) return sum;
      return sum + (Number(tx.amount) || 0);
    }, 0);
    const divSum = (cat.id === 'inc_2' || cat.name === '금융소득')
      ? (state.secTransactions || []).reduce((sum, tx) => {
          if (tx.txType !== 'dividend') return sum;
          if (!(tx.date || '').startsWith(key)) return sum;
          if (!isUserSelected(tx.user || primaryUser)) return sum;
          return sum + (Number(tx.amount) || 0);
        }, 0)
      : 0;
    const depIntSum = (cat.id === 'inc_2' || cat.name === '금융소득')
      ? (state.autoDepositInterestTxs || []).reduce((sum, tx) => {
          if (!(tx.date || '').startsWith(key)) return sum;
          if (!isUserSelected(tx.user || primaryUser)) return sum;
          return sum + (Number(tx.amount) || 0);
        }, 0)
      : 0;
    const capGainSum = (cat.id === 'inc_4' || cat.name === '양도·기타소득')
      ? Math.max(0, (state.secTransactions || []).reduce((sum, tx) => {
          if (tx.txType !== 'sell') return sum;
          const accInfo = (state.investAccounts || []).find(a => a.institution === tx.institution && a.account === tx.account);
          if (isTaxExemptInvestAccount(accInfo, tx)) return sum;
          if (!(tx.date || '').startsWith(key)) return sum;
          if (!isUserSelected(tx.user || primaryUser)) return sum;
          return sum + (Number(tx._realizedGain) || 0);
        }, 0))
      : 0;
    return cashSum + virtSum + divSum + depIntSum + capGainSum;
  }

  if (secKey === 'asset') {
    // Securities & Pension accounts belong to primary user by default
    if (cat.id === 'ast_sec' || cat.id === 'ast_pen') {
      return isUserSelected(primaryUser) ? getCatValue(cat, y, m) : 0;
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
        const totalM = Number(tx.installment) || 1;
        if (totalM <= 1 || !tx.date) return;
        if (!isUserSelected(tx.user || primaryUser)) return;
        const [sy, sm] = tx.date.split('-').map(Number);
        const elapsed = (y - sy) * 12 + (m - sm);
        const remMonths = totalM - 1 - elapsed;
        if (elapsed >= 0 && remMonths > 0) {
          remTotal += Math.round((Number(tx.netAmount) || 0) * (remMonths / totalM));
        }
      });
      return remTotal;
    }
    const txBal = (state.debtTransactions || []).reduce((sum, tx) => {
      if (tx.category !== cat.name) return sum;
      if (((tx.startDate || '').slice(0, 7)) > key) return sum;
      if (!isUserSelected(tx.debtor || primaryUser)) return sum;
      const dir = (tx.action || 'start') === 'repay' ? -1 : 1;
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
  renderUserFilterBarInto('dashUserFilterBar');
  const { currentYear: y, currentMonth: m } = state;
  const prev = getPrevYM(y, m, 1);
  const hdrIso = typeof getActiveCutoffDateISO === 'function' ? getActiveCutoffDateISO() : `${y}-${pad2(m)}-01`;
  document.getElementById('headerDateLabel').textContent = (typeof isTabletDateMode === 'function' && isTabletDateMode()) ? hdrIso.replace(/-/g, '.') : `${y}.${pad2(m)}`;
  const ml = document.getElementById('inputMonthLabel');
  if (ml) ml.textContent = `${y}.${pad2(m)}`;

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
}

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
      <div class="card-name" title="${name}">${name}</div>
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
  document.getElementById('detailMonthTitle').textContent = `${y}.${pad2(m)} 금액`;
  document.getElementById('detailCurrentVal').textContent = `${fmtNum(curVal)}원`;

  const deltaEl = document.getElementById('detailDeltaVal');
  deltaEl.className = `detail-stat-val ${delta.cls}`;
  deltaEl.textContent = `${delta.amountText}원 ${delta.pctText}`;

  document.getElementById('detailPctVal').textContent = `${sharePct.toFixed(1)}%`;
  document.getElementById('detailChartRange').textContent = `${series[0].full} ~ ${series[5].full}`;
  document.getElementById('detailChartContainer').innerHTML = buildLineChartSVG(series, meta.colorVar);

  const analysis = buildMoMAnalysis(secKey, cat, series, delta);
  document.getElementById('detailAnalysisText').textContent = analysis.summary;
  document.getElementById('detailAnalysisBullets').innerHTML = analysis.bullets.map(b => `<li>${b}</li>`).join('');

  document.getElementById('detailModal').classList.add('open');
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
        pushInc(tx.date, '배당금', `${tx.itemName || tx.account || '증권'} 배당`, Number(tx.amount) || 0);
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
        bullets.push(`당월 주요 거래: ${curAstTxs.slice(0, 3).map(t => `${t.itemName || t.account || t.category}(${t.action === 'dispose' ? '처분 -' : '취득 +'}${fmtNum(t.amount)}원)`).join(', ')}`);
      }
    }
  } else {
    summary = delta.diff === 0
      ? `${cat.name} 잔액이 전월(${fmtNum(prevVal)}원)과 동일하게 유지되었습니다.`
      : `${cat.name} 잔액이 전월 대비 ${fmtNum(Math.abs(delta.diff))}원(${Math.abs(delta.pct).toFixed(1)}%) ${delta.diff > 0 ? '증가' : '감소'}했습니다.`;

    if (cat.id === 'dbt_3' || cat.name === '카드할부') {
      const activeInsts = [];
      (state.expenseTransactions || []).forEach(tx => {
        const totalM = Number(tx.installment) || 1;
        if (totalM <= 1 || !tx.date || !isUserSelected(tx.user || primaryUser)) return;
        const [sy, sm] = tx.date.split('-').map(Number);
        const elapsed = (y - sy) * 12 + (m - sm);
        const remMonths = totalM - 1 - elapsed;
        if (elapsed >= 0 && remMonths > 0) {
          const cInfo = typeof getExpenseCancellationInfo === 'function' ? getExpenseCancellationInfo(tx) : { isCancelled: false };
          if (cInfo.isCancelled && cInfo.isFullCancel && cInfo.cancelYM <= curKey) return;
          activeInsts.push({
            title: (tx.memo || '').trim() || tx.cat3 || tx.payProd,
            rem: Math.round((Number(tx.netAmount) || 0) * (remMonths / totalM)),
            remM: remMonths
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
        bullets.push(`당월 주요 변동: ${curDebtTxs.slice(0, 3).map(t => `${t.propertyName || t.creditor || t.bank}(${t.action === 'repay' ? '상환 -' : '실행 +'}${fmtNum(t.amount)}원)`).join(', ')}`);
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
const YEARS = Array.from({ length: 11 }, (_, i) => 2020 + i);
const MONTHS = Array.from({ length: 12 }, (_, i) => i + 1);
const ITEM_H = 52;
let tempYear = state.currentYear, tempMonth = state.currentMonth;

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
  if (typeof isTabletDateMode === 'function' && isTabletDateMode()) {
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
    return;
  }
  tempYear = state.currentYear; tempMonth = state.currentMonth;
  updatePickerPreview();
  document.getElementById('dialModal').classList.add('open');
  requestAnimationFrame(() => {
    buildWheel(document.getElementById('yearDialList'), YEARS, v => `${v}`, tempYear, v => { tempYear = v; });
    buildWheel(document.getElementById('monthDialList'), MONTHS, v => pad2(v), tempMonth, v => { tempMonth = v; });
  });
});

function closeDial() { document.getElementById('dialModal').classList.remove('open'); }
document.getElementById('cancelDialBtn').addEventListener('click', closeDial);
document.getElementById('dialModal').addEventListener('click', e => { if (e.target.id === 'dialModal') closeDial(); });
document.getElementById('confirmDialBtn').addEventListener('click', () => {
  state.currentYear = tempYear; state.currentMonth = tempMonth;
  recomputeAllDerivedLedgers();
  saveState();
  renderAll();
  closeDial();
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
  fdTempY = YEARS.includes(y) ? y : YEARS[YEARS.length - 1];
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
