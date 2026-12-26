/* js/07-input-income-payroll.js — 수입 입력, 급여명세서 입력기, Gemini API 이미지 스캔 */

/* ---- Dedicated Income Input Logic (v14) ---- */
function getIncomeCat1List() {
  const dashNames = (state.categories.income || []).map(c => c.name);
  return dashNames.length ? dashNames : Object.keys(INCOME_CAT_TREE);
}

function getIncomeAccountsMap() {
  const map = new Map();
  const addPair = (bank, acct) => {
    if (!bank || !acct) return;
    if (!map.has(bank)) map.set(bank, new Set());
    map.get(bank).add(acct);
  };
  (state.accountHierarchy || []).forEach(inst => {
    if (inst.isCardCompany) return;
    (inst.products || []).forEach(prod => {
      (prod.accounts || []).forEach(acc => {
        addPair(inst.name, acc.name);
      });
    });
  });
  if (!map.size) {
    const cashGroup = (state.assetDetails || []).find(g => g.catId === 'ast_cash');
    const depGroup = (state.assetDetails || []).find(g => g.catId === 'ast_dep');
    [...((cashGroup && cashGroup.items) || []), ...((depGroup && depGroup.items) || [])].forEach(it => {
      addPair(it.institution || it.bank, it.product || it.account);
    });
    (state.investAccounts || []).forEach(a => addPair(a.institution, a.account));
  }
  if (!map.size) addPair('신한은행', '급여 입출금통장');
  return map;
}

function refreshIncomeFormDropdowns(preset = null) {
  const c1Sel = document.getElementById('incCat1');
  const c1List = getIncomeCat1List();
  const targetC1 = (preset && preset.cat1) || c1Sel.value || c1List[0] || '';
  c1Sel.innerHTML = c1List.map(n => `<option value="${n}">${n}</option>`).join('');
  if (c1List.includes(targetC1)) c1Sel.value = targetC1;
  syncIncCat2(preset ? preset.cat2 : null);

  const bankSel = document.getElementById('incBankSelect');
  const acctMap = getIncomeAccountsMap();
  const banks = [...acctMap.keys()];
  const targetBank = (preset && preset.bank) || bankSel.value || banks[0] || '';
  bankSel.innerHTML = banks.map(b => `<option value="${b}">${b}</option>`).join('');
  if (banks.includes(targetBank)) bankSel.value = targetBank;
  syncIncAcctDropdown(preset ? preset.account : null);
}

function syncIncCat2(preserveC2 = null) {
  const c1 = document.getElementById('incCat1').value;
  const c2Sel = document.getElementById('incCat2');
  const catObj = (state.categories.income || []).find(c => c.name === c1);
  const subs = (catObj && Array.isArray(catObj.subcategories)) ? catObj.subcategories : [];
  const list = subs.length ? subs.map(m => m.name) : ['기타'];
  const target = preserveC2 || c2Sel.value || list[0];
  c2Sel.innerHTML = list.map(n => `<option value="${n}">${n}</option>`).join('');
  if (list.includes(target)) c2Sel.value = target;
  updateIncPreview();
}

function syncIncAcctDropdown(preserveAcct = null) {
  const bank = document.getElementById('incBankSelect').value;
  const acctSel = document.getElementById('incAcctSelect');
  const acctMap = getIncomeAccountsMap();
  const list = acctMap.has(bank) ? [...acctMap.get(bank)] : ['입출금통장'];
  const target = preserveAcct || acctSel.value || list[0];
  acctSel.innerHTML = list.map(a => `<option value="${a}">${a}</option>`).join('');
  if (list.includes(target)) acctSel.value = target;
  updateIncPreview();
}

function setIncTaxUI(isOn) {
  incIncludeTax = !!isOn;
  setColorToggleBtn(document.getElementById('incTaxBtn'), incIncludeTax);
  updateIncPreview();
}

function updateIncPreview() {
  const amt = parseNum(document.getElementById('incAmountInput').value) || 0;
  const bank = document.getElementById('incBankSelect').value || '';
  const acct = document.getElementById('incAcctSelect').value || '';
  const taxTxt = incIncludeTax ? '연말정산 포함' : '연말정산 제외';
  document.getElementById('incPreviewBox').innerHTML = `
    <span>입금 예정액: <strong style="color:var(--col-income);">+${fmtNum(amt)}원</strong></span>
    <span>${escapeHtml(bank)} · ${escapeHtml(acct)} · ${taxTxt}</span>
  `;
}

function applyIncomeTransactionDelta(tx, sign) {
  const key = (tx.date || '').slice(0, 7) || ymKey(state.currentYear, state.currentMonth);
  const amt = (Number(tx.amount) || 0) * sign;
  const yy = Number(key.slice(0, 4));
  const mm = Number(key.slice(5, 7));

  const cat = (state.categories.income || []).find(c => c.name === tx.cat1);
  if (cat) {
    if (cat.baseHistory) {
      const bVal = getMapValue(cat.baseHistory, yy, mm, false);
      cat.baseHistory[key] = Math.max(0, bVal + amt);
    } else {
      cat.history = cat.history || {};
      const base = getMapValue(cat.history, yy, mm, false);
      cat.history[key] = Math.max(0, base + amt);
    }
    if (sign > 0 && tx.memo) cat.reason = tx.memo;
  }
}

function resetIncEditMode() {
  editingIncTxId = null;
  document.getElementById('incEditBanner').style.display = 'none';
  document.getElementById('incCancelEditBtn').style.display = 'none';
  document.getElementById('incSubmitBtn').textContent = '수입 저장하기';
  setIncDateValue(getTodayISO());
  document.getElementById('incAmountInput').value = '';
  document.getElementById('incMemoInput').value = '';
  setIncTaxUI(true);
  updateIncPreview();
  renderIncRecentLogs();
}

function startEditIncTx(txId) {
  const tx = (state.incomeTransactions || []).find(t => t.id === txId);
  if (!tx) return;
  editingIncTxId = txId;
  document.getElementById('incEditBanner').style.display = 'flex';
  document.getElementById('incCancelEditBtn').style.display = '';
  document.getElementById('incSubmitBtn').textContent = '수정 저장';

  setIncDateValue(tx.date || getTodayISO());
  syncUserDropdowns({ incUser: tx.user || (state.users[0] && state.users[0].name) || '본인' });
  refreshIncomeFormDropdowns({ cat1: tx.cat1, cat2: tx.cat2, bank: tx.bank, account: tx.account });
  setCommaVal('incAmountInput', tx.amount || '', false);
  document.getElementById('incMemoInput').value = tx.memo || '';
  setIncTaxUI(tx.includeTax !== false);
  updateIncPreview();
  renderIncRecentLogs();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function syncIncFilterDropdowns() {
  const catSel = document.getElementById('incFilterCat');
  const acctSel = document.getElementById('incFilterAcct');
  if (!catSel || !acctSel) return;

  const prevCat = catSel.value || 'ALL';
  const prevAcct = acctSel.value || 'ALL';

  const cats = [...new Set([...getIncomeCat1List(), ...(state.incomeTransactions || []).map(t => t.cat1)])];
  catSel.innerHTML = `<option value="ALL">전체 카테고리</option>` + cats.map(c => `<option value="${c}">${c}</option>`).join('');
  if (cats.includes(prevCat)) catSel.value = prevCat;

  const acctSet = new Set();
  getIncomeAccountsMap().forEach((accts, bank) => accts.forEach(a => acctSet.add(`${bank} · ${a}`)));
  (state.incomeTransactions || []).forEach(t => { if (t.bank && t.account) acctSet.add(`${t.bank} · ${t.account}`); });
  const accts = [...acctSet];
  acctSel.innerHTML = `<option value="ALL">전체 입금계좌</option>` + accts.map(a => `<option value="${a}">${a}</option>`).join('');
  if (accts.includes(prevAcct)) acctSel.value = prevAcct;
}

function renderIncRecentLogs() {
  const el = document.getElementById('incRecentLogs');
  if (!el) return;
  if (typeof syncRecentLogBoxDOM === 'function' && !syncRecentLogBoxDOM('inc')) {
    const summaryEl = document.getElementById('incFilterSummary');
    if (summaryEl) summaryEl.textContent = `총 ${(state.incomeTransactions || []).length}건`;
    if (el.innerHTML) el.innerHTML = '';
    return;
  }
  syncIncFilterDropdowns();

  const fKind = (document.getElementById('incFilterKind') && document.getElementById('incFilterKind').value) || 'ALL';
  const fCat = document.getElementById('incFilterCat').value || 'ALL';
  const fAcct = document.getElementById('incFilterAcct').value || 'ALL';
  const fDateMode = document.getElementById('incFilterDateMode').value || 'all';
  const fMemoEl = document.getElementById('incFilterMemo');
  const fMemo = (fMemoEl && fMemoEl.value || '').trim();
  const fMemoClr = document.getElementById('incFilterMemoClear');
  if (fMemoClr) fMemoClr.style.display = (fMemoEl && fMemoEl.value) ? '' : 'none';

  const curYM = ymKey(state.currentYear, state.currentMonth);
  const prevYMObj = getPrevYM(state.currentYear, state.currentMonth, 1);
  const prevYM = ymKey(prevYMObj.y, prevYMObj.m);

  const pickBtn = document.getElementById('incFilterDatePickBtn');
  if (pickBtn) pickBtn.style.display = fDateMode === 'custom' ? '' : 'none';
  if (fDateMode === 'custom') {
    const dtTxt = document.getElementById('incFilterDateText');
    if (dtTxt) dtTxt.textContent = incFilterCustomDate ? formatCompactDateDisplay(incFilterCustomDate) : '날짜 선택';
  }
  const moWrap = document.getElementById('incFilterMonthWrap');
  if (moWrap) moWrap.style.display = fDateMode === 'custom_month' ? 'inline-flex' : 'none';
  if (fDateMode === 'custom_month') {
    if (!incFilterCustomMonth) incFilterCustomMonth = curYM;
    const moTxt = document.getElementById('incFilterMonthText');
    if (moTxt) moTxt.textContent = typeof formatYMDisplay === 'function' ? formatYMDisplay(incFilterCustomMonth) : incFilterCustomMonth;
  }

  const hasActiveFilter = fKind !== 'ALL' || fCat !== 'ALL' || fAcct !== 'ALL' || fDateMode !== 'all' || Boolean(fMemo);
  document.getElementById('incFilterResetBtn').style.display = hasActiveFilter ? '' : 'none';

  const curMonthEndIso = `${curYM}-31`;
  const virtEndIso = (fDateMode === 'custom_month' && incFilterCustomMonth && `${incFilterCustomMonth}-31` > curMonthEndIso)
    ? `${incFilterCustomMonth}-31`
    : curMonthEndIso;
  const today = new Date();
  const sevenDaysAgo = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 6);
  const sevenIso = `${sevenDaysAgo.getFullYear()}-${pad2(sevenDaysAgo.getMonth() + 1)}-${pad2(sevenDaysAgo.getDate())}`;

  const cashList = (state.incomeTransactions || []).slice();
  const virtList = (state.virtualIncomeTransactions || []).filter(v => (v.date || '') <= virtEndIso);

  let list = [];
  if (fKind === 'cash') list = cashList;
  else if (fKind === 'virtual') list = virtList;
  else list = [...cashList, ...virtList];

  if (fCat !== 'ALL') list = list.filter(tx => tx.cat1 === fCat);
  if (fAcct !== 'ALL') list = list.filter(tx => `${tx.bank} · ${tx.account}` === fAcct);
  if (fDateMode === 'month') list = list.filter(tx => (tx.date || '').startsWith(curYM));
  else if (fDateMode === 'prev_month') list = list.filter(tx => (tx.date || '').startsWith(prevYM));
  else if (fDateMode === 'custom_month' && incFilterCustomMonth) list = list.filter(tx => (tx.date || '').startsWith(incFilterCustomMonth));
  else if (fDateMode === '7d') list = list.filter(tx => (tx.date || '') >= sevenIso);
  else if (fDateMode === 'custom' && incFilterCustomDate) list = list.filter(tx => tx.date === incFilterCustomDate);
  if (fMemo) list = list.filter(tx => matchesMemoKeyword(fMemo, [tx.memo, tx.propertyName, tx.cat1, tx.cat2, tx.bank, tx.account]));

  list.sort((a, b) => (a.date !== b.date ? b.date.localeCompare(a.date) : (b.createdAt || 0) - (a.createdAt || 0)));

  const cashSum = list.filter(t => !t.isVirtual).reduce((s, t) => s + (Number(t.amount) || 0), 0);
  const virtSum = list.filter(t => t.isVirtual).reduce((s, t) => s + (Number(t.amount) || 0), 0);
  const summaryEl = document.getElementById('incFilterSummary');
  if (summaryEl) {
    summaryEl.textContent = virtSum > 0
      ? `${list.length}건 · 현금 ${fmtNum(cashSum)}원 / 가상 ${fmtNum(virtSum)}원`
      : `${list.length}건 · 합계 ${fmtNum(cashSum)}원`;
  }

  if (!list.length) {
    el.innerHTML = '<div style="color:var(--text-muted); font-size:12.5px; padding:12px 4px; text-align:center;">조건에 맞는 수입 내역이 없습니다.</div>';
    return;
  }

  const logSt = typeof getRecentLogPanelState === 'function' ? getRecentLogPanelState('inc') : { limit: 20 };
  const visibleList = list.slice(0, logSt.limit);
  el.innerHTML = visibleList.map(tx => {
    if (tx.isVirtual) {
      return `
        <div class="log-row-item virtual-row" data-jump-debt="${escapeHtml(tx.sourceDebtId)}" title="클릭 시 연결된 임대보증금 부채로 이동">
          <div class="log-left">
            <div class="log-top-line">
              <span class="tx-badge" style="background:var(--col-purple);">가상수익</span>
              <span style="font-size:11px; color:var(--text-muted); font-weight:700;">${escapeHtml(tx.date)}</span>
              <strong>${escapeHtml(tx.propertyName)} (${escapeHtml(tx.cat1)})</strong>
              <span class="virtual-pill">장부상 수익 · 현금흐름 없음</span>
            </div>
            <div class="log-sub-line">${escapeHtml(tx.memo)}</div>
          </div>
          <div class="log-right">
            <div class="log-amount" style="color:var(--col-purple);">+${fmtNum(tx.amount)}원</div>
          </div>
        </div>
      `;
    }
    const isFutureInc = (tx.date || '').slice(0, 7) > ymKey(state.currentYear, state.currentMonth);
    return `
      <div class="log-row-item ${editingIncTxId === tx.id ? 'editing-row' : ''}" data-edit-inctx="${tx.id}">
        <div class="log-left">
          <div class="log-top-line">
            <span class="tx-badge" style="background:var(--col-income);">${escapeHtml(tx.cat1)}</span>
            <span style="font-size:11px; color:var(--text-muted); font-weight:700;">${escapeHtml(tx.date)}</span>
            ${isFutureInc ? '<span class="future-pill">예정</span>' : ''}
            ${tx.linkedPayrollId ? '<span class="payroll-link-pill">급여명세서 연동</span>' : ''}
            <strong>${escapeHtml(tx.cat2)}</strong>
            <span style="font-size:11px; color:var(--text-muted);">(${escapeHtml(tx.user)})</span>
          </div>
          <div class="log-sub-line">${escapeHtml(tx.bank)} · ${escapeHtml(tx.account)}${tx.memo ? ` | ${escapeHtml(tx.memo)}` : ''}</div>
        </div>
        <div class="log-right">
          <div class="log-amount" style="color:var(--col-income);">+${fmtNum(tx.amount)}원</div>
          <button type="button" class="btn-copy" data-copy-inctx="${tx.id}">복사</button>
          <button type="button" class="btn-danger" data-del-inctx="${tx.id}">삭제</button>
        </div>
      </div>
    `;
  }).join('') + (typeof buildLoadMoreFooterHtml === 'function' ? buildLoadMoreFooterHtml('inc', visibleList.length, list.length) : '');

  if (typeof bindLoadMoreButton === 'function') bindLoadMoreButton(el, 'inc', renderIncRecentLogs);
  el.querySelectorAll('[data-jump-debt]').forEach(row => {
    row.addEventListener('click', () => {
      const debtBtn = document.querySelector('.input-type-btn[data-input-type="debt"]');
      if (debtBtn) debtBtn.click();
      const tx = (state.debtTransactions || []).find(t => t.id === row.dataset.jumpDebt);
      if (tx) populateDebtFormFromTx(tx, true);
      showToast('연결된 임대보증금 부채 내역으로 이동했습니다.');
    });
  });

  el.querySelectorAll('[data-edit-inctx]').forEach(row => {
    row.addEventListener('click', () => {
      const tx = (state.incomeTransactions || []).find(t => t.id === row.dataset.editInctx);
      if (tx && tx.linkedPayrollId) {
        setIncomeInputSubMode('payroll');
        startEditPayrollRecord(tx.linkedPayrollId);
        showToast('연동된 급여명세서 수정 화면으로 이동했습니다.');
        return;
      }
      startEditIncTx(row.dataset.editInctx);
    });
  });
  el.querySelectorAll('[data-copy-inctx]').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      const tx = (state.incomeTransactions || []).find(t => t.id === btn.dataset.copyInctx);
      if (!tx) return;
      editingIncTxId = null;
      document.getElementById('incEditBanner').style.display = 'none';
      document.getElementById('incCancelEditBtn').style.display = 'none';
      document.getElementById('incSubmitBtn').textContent = '수입 저장하기';
      setIncDateValue(getTodayISO());
      syncUserDropdowns({ incUser: tx.user || (state.users[0] && state.users[0].name) || '본인' });
      refreshIncomeFormDropdowns({ cat1: tx.cat1, cat2: tx.cat2, bank: tx.bank, account: tx.account });
      setCommaVal('incAmountInput', tx.amount || '', false);
      document.getElementById('incMemoInput').value = tx.memo || '';
      setIncTaxUI(tx.includeTax !== false);
      updateIncPreview();
      renderIncRecentLogs();
      window.scrollTo({ top: 0, behavior: 'smooth' });
      showToast('수입 내역이 입력폼에 복사되었습니다. 수정 후 저장하세요.');
    });
  });
  el.querySelectorAll('[data-del-inctx]').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      const id = btn.dataset.delInctx;
      const tx = (state.incomeTransactions || []).find(t => t.id === id);
      if (tx && tx.linkedPayrollId) {
        if (!confirm('급여명세서와 연동된 수입 내역입니다. 연결된 급여명세서도 함께 삭제할까요?')) return;
        state.payrollRecords = (state.payrollRecords || []).filter(p => p.id !== tx.linkedPayrollId);
        if (editingPayrollId === tx.linkedPayrollId) resetPayrollEditMode();
      }
      if (tx) applyIncomeTransactionDelta(tx, -1);
      state.incomeTransactions = state.incomeTransactions.filter(t => t.id !== id);
      if (editingIncTxId === id) resetIncEditMode();
      recomputeVirtualRentIncome();
      if (typeof recomputeNonSecAssetDetails === 'function') recomputeNonSecAssetDetails();
      if (typeof recomputeSecuritiesFromLedger === 'function') recomputeSecuritiesFromLedger();
      if (typeof syncPastMonthsAssetAndDebtHistory === 'function') syncPastMonthsAssetAndDebtHistory();
      saveState();
      renderAll();
      showToast('수입 내역이 삭제되었습니다.');
    });
  });
}

// Bind Income Events
document.getElementById('incCat1').addEventListener('change', () => syncIncCat2());
document.getElementById('incBankSelect').addEventListener('change', () => syncIncAcctDropdown());
document.getElementById('incAcctSelect').addEventListener('change', updateIncPreview);
document.getElementById('incAmountInput').addEventListener('input', updateIncPreview);
document.querySelectorAll('.inc-quick-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    const inp = document.getElementById('incAmountInput');
    setCommaVal(inp, parseNum(inp.value) + (Number(btn.dataset.incAdd) || 0), false);
    updateIncPreview();
  });
});
document.getElementById('incTaxBtn').addEventListener('click', () => setIncTaxUI(!incIncludeTax));
document.getElementById('incCancelEditBtn').addEventListener('click', resetIncEditMode);
document.getElementById('incCancelEditTopBtn').addEventListener('click', resetIncEditMode);

const rerenderIncFilter = () => { if (typeof resetRecentLogLimit === 'function') resetRecentLogLimit('inc'); renderIncRecentLogs(); };
document.getElementById('incFilterKind').addEventListener('change', rerenderIncFilter);
document.getElementById('incFilterCat').addEventListener('change', rerenderIncFilter);
document.getElementById('incFilterAcct').addEventListener('change', rerenderIncFilter);
document.getElementById('incFilterDateMode').addEventListener('change', e => {
  if (typeof resetRecentLogLimit === 'function') resetRecentLogLimit('inc');
  if (e.target.value === 'custom' && !incFilterCustomDate) {
    incFilterCustomDate = getTodayISO();
    renderIncRecentLogs();
    openFullDatePicker(incFilterCustomDate, iso => { incFilterCustomDate = iso; rerenderIncFilter(); });
  } else if (e.target.value === 'custom_month') {
    const needOpen = !incFilterCustomMonth;
    if (!incFilterCustomMonth) incFilterCustomMonth = ymKey(state.currentYear, state.currentMonth);
    renderIncRecentLogs();
    if (needOpen && typeof openYearMonthPicker === 'function') {
      openYearMonthPicker(incFilterCustomMonth, ym => { incFilterCustomMonth = ym; rerenderIncFilter(); });
    }
  } else {
    renderIncRecentLogs();
  }
});
document.getElementById('incFilterDatePickBtn').addEventListener('click', () => {
  openFullDatePicker(incFilterCustomDate || getTodayISO(), iso => { incFilterCustomDate = iso; rerenderIncFilter(); });
});
const incMoPickBtn = document.getElementById('incFilterMonthPickBtn');
if (incMoPickBtn) {
  incMoPickBtn.addEventListener('click', () => {
    if (typeof openYearMonthPicker === 'function') {
      openYearMonthPicker(incFilterCustomMonth || ymKey(state.currentYear, state.currentMonth), ym => { incFilterCustomMonth = ym; rerenderIncFilter(); });
    }
  });
}
const incMoPrevBtn = document.getElementById('incFilterMonthPrev');
if (incMoPrevBtn) {
  incMoPrevBtn.addEventListener('click', () => {
    incFilterCustomMonth = shiftYMString(incFilterCustomMonth || ymKey(state.currentYear, state.currentMonth), -1);
    rerenderIncFilter();
  });
}
const incMoNextBtn = document.getElementById('incFilterMonthNext');
if (incMoNextBtn) {
  incMoNextBtn.addEventListener('click', () => {
    incFilterCustomMonth = shiftYMString(incFilterCustomMonth || ymKey(state.currentYear, state.currentMonth), 1);
    rerenderIncFilter();
  });
}
if (typeof bindRecentMemoSearchInput === 'function') {
  bindRecentMemoSearchInput('incFilterMemo', 'incFilterMemoClear', 'inc', renderIncRecentLogs);
}
document.getElementById('incFilterResetBtn').addEventListener('click', () => {
  document.getElementById('incFilterKind').value = 'ALL';
  document.getElementById('incFilterCat').value = 'ALL';
  document.getElementById('incFilterAcct').value = 'ALL';
  document.getElementById('incFilterDateMode').value = 'all';
  if (document.getElementById('incFilterMemo')) document.getElementById('incFilterMemo').value = '';
  incFilterCustomDate = '';
  incFilterCustomMonth = '';
  if (typeof resetRecentLogLimit === 'function') resetRecentLogLimit('inc');
  renderIncRecentLogs();
});

document.getElementById('incEntryForm').addEventListener('submit', e => {
  e.preventDefault();
  const amt = parseNum(document.getElementById('incAmountInput').value);
  if (!(amt > 0)) { showToast('수입 금액을 입력하세요.'); return; }
  if (typeof isSafeKrwAmount === 'function' && !isSafeKrwAmount(amt)) { showToast('입력 가능한 최대 금액(999조 원 이하 · 15자리)을 초과했습니다.', { type: 'warn' }); return; }

  const txObj = {
    id: editingIncTxId || `itx_${Date.now()}`,
    date: document.getElementById('incDateVal').value || getTodayISO(),
    user: document.getElementById('incUserSelect').value,
    cat1: document.getElementById('incCat1').value,
    cat2: document.getElementById('incCat2').value,
    bank: document.getElementById('incBankSelect').value,
    account: document.getElementById('incAcctSelect').value,
    amount: amt,
    includeTax: incIncludeTax,
    memo: document.getElementById('incMemoInput').value.trim(),
    createdAt: Date.now()
  };

  if (editingIncTxId) {
    const idx = state.incomeTransactions.findIndex(t => t.id === editingIncTxId);
    if (idx >= 0) {
      applyIncomeTransactionDelta(state.incomeTransactions[idx], -1);
      txObj.createdAt = state.incomeTransactions[idx].createdAt || Date.now();
      state.incomeTransactions[idx] = txObj;
    }
    applyIncomeTransactionDelta(txObj, +1);
    showToast('수입 내역이 수정되었습니다.');
  } else {
    state.incomeTransactions.push(txObj);
    applyIncomeTransactionDelta(txObj, +1);
    showToast('수입 내역이 저장되었습니다.');
  }

  recomputeVirtualRentIncome();
  if (typeof recomputeNonSecAssetDetails === 'function') recomputeNonSecAssetDetails();
  if (typeof recomputeSecuritiesFromLedger === 'function') recomputeSecuritiesFromLedger();
  if (typeof syncPastMonthsAssetAndDebtHistory === 'function') syncPastMonthsAssetAndDebtHistory();
  saveState();
  resetIncEditMode();
  renderAll();
});


/* ================= 4-1B. PAYROLL INPUT & GEMINI API IMAGE SCANNER (v36) ================= */
let activeIncomeSubMode = 'general'; // 'general' | 'payroll'
let editingPayrollId = null;
let payDraftEarnings = [];
let payDraftOtherDeds = [];

const FALLBACK_GEMINI_MODELS = [
  'gemini-3-flash-preview',
  'gemini-3.1-flash-lite-preview',
  'gemini-2.5-flash-lite',
  'gemini-2.5-flash',
  'gemini-2.5-pro',
  'gemini-3-pro-preview',
  'gemini-2.0-flash'
];

function loadGeminiApiConfig() {
  try {
    const raw = localStorage.getItem(GEMINI_API_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        apiKey: String(parsed.apiKey || '').trim(),
        model: parsed.model || 'auto',
        resolvedModel: String(parsed.resolvedModel || '').trim()
      };
    }
  } catch (e) {}
  return { apiKey: '', model: 'auto', resolvedModel: '' };
}

function saveGeminiApiConfig(apiKey, model, resolvedModel = null) {
  const prev = loadGeminiApiConfig();
  const nextModel = model || 'auto';
  const nextResolved = resolvedModel !== null
    ? String(resolvedModel || '').trim()
    : (nextModel === 'auto' ? prev.resolvedModel : nextModel);
  try {
    localStorage.setItem(GEMINI_API_STORAGE_KEY, JSON.stringify({
      apiKey: String(apiKey || '').trim(),
      model: nextModel,
      resolvedModel: nextResolved
    }));
  } catch (e) {}
  refreshApiStatusBadges();
}

function scoreGeminiModelForScan(name) {
  const m = String(name || '').toLowerCase();
  if (!m.startsWith('gemini-')) return -999;
  if (/(embedding|imagen|veo|tts|audio|live|robotics|aqa|lyria|gemma|bisect|computer-use|deep-research|image-generation|image-preview|-image)/.test(m)) return -999;
  let score = 0;
  if (m.includes('gemini-3.5')) score += 600;
  else if (m.includes('gemini-3.1')) score += 520;
  else if (m.includes('gemini-3')) score += 500;
  else if (m.includes('gemini-2.5')) score += 400;
  else if (m.includes('gemini-2.0')) score += 250;
  else score += 100;

  if (m.includes('flash-lite')) score += 85;
  else if (m.includes('flash')) score += 95;
  else if (m.includes('pro')) score += 70;

  if (m.includes('-latest')) score += 15;
  if (m.includes('exp')) score -= 30;
  if (m.includes('thinking')) score -= 25;
  if (m.includes('001') || m.includes('002')) score -= 10;
  return score;
}

async function fetchAvailableGeminiModels(apiKey) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}&pageSize=100`;
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) {
    const errTxt = await res.text().catch(() => '');
    throw new Error(`모델 목록 조회 실패 (${res.status}): ${errTxt.slice(0, 120)}`);
  }
  const data = await res.json();
  const list = Array.isArray(data && data.models) ? data.models : [];
  const filtered = list
    .filter(item => Array.isArray(item.supportedGenerationMethods) && item.supportedGenerationMethods.includes('generateContent'))
    .map(item => String(item.name || '').replace(/^models\//, ''))
    .filter(nm => scoreGeminiModelForScan(nm) > 0);
  const uniq = [...new Set(filtered)];
  uniq.sort((a, b) => scoreGeminiModelForScan(b) - scoreGeminiModelForScan(a));
  return uniq;
}

function refreshApiStatusBadges() {
  const cfg = loadGeminiApiConfig();
  const hasKey = !!cfg.apiKey;
  const displayModel = cfg.model === 'auto'
    ? (cfg.resolvedModel ? `자동(${cfg.resolvedModel.replace('gemini-', '')})` : '자동 선택')
    : cfg.model;
  const tileBadge = document.getElementById('tileApiSummary');
  if (tileBadge) tileBadge.textContent = hasKey ? `연결됨 (${displayModel.replace('gemini-', '')})` : '미설정';
  const scanPill = document.getElementById('payApiStatusPill');
  if (scanPill) {
    scanPill.textContent = hasKey ? `API 연결됨 · ${displayModel}` : 'API 키 미설정';
    scanPill.style.color = hasKey ? 'var(--col-income)' : 'var(--col-expense)';
    scanPill.style.borderColor = hasKey ? 'var(--col-income)' : 'var(--col-expense)';
  }
}

function setIncomeInputSubMode(mode) {
  activeIncomeSubMode = mode === 'payroll' ? 'payroll' : 'general';
  document.querySelectorAll('#incModeBar .inc-mode-btn').forEach(b => {
    b.classList.toggle('active', b.dataset.incMode === activeIncomeSubMode);
  });
  const genWrap = document.getElementById('incGeneralModeWrap');
  const payWrap = document.getElementById('incPayrollModeWrap');
  if (genWrap) genWrap.style.display = activeIncomeSubMode === 'general' ? '' : 'none';
  if (payWrap) payWrap.style.display = activeIncomeSubMode === 'payroll' ? '' : 'none';
  if (activeIncomeSubMode === 'payroll') {
    refreshPayrollDropdowns();
    refreshApiStatusBadges();
    renderPayrollRecentLogs();
  }
}

document.querySelectorAll('#incModeBar .inc-mode-btn').forEach(btn => {
  btn.addEventListener('click', () => setIncomeInputSubMode(btn.dataset.incMode));
});

function setPayDateValue(iso) {
  document.getElementById('payDateVal').value = iso;
  document.getElementById('payDateDisplay').textContent = formatCompactDateDisplay(iso);
  const ymInp = document.getElementById('payYMInput');
  if (ymInp && !editingPayrollId) ymInp.value = iso.slice(0, 7);
}

document.getElementById('payDateBtn').addEventListener('click', () => {
  openFullDatePicker(document.getElementById('payDateVal').value || getTodayISO(), iso => setPayDateValue(iso));
});
document.getElementById('payDateTodayBtn').addEventListener('click', () => {
  setPayDateValue(getTodayISO());
  showToast('지급일을 오늘로 설정했습니다.');
});

function getDefaultPayCat2(cat1Name) {
  const catObj = (state.categories.income || []).find(c => c.name === cat1Name);
  const subs = (catObj && Array.isArray(catObj.subcategories)) ? catObj.subcategories : [];
  if (subs.some(s => s.name === '정기급여')) return '정기급여';
  return subs.length ? subs[0].name : '기타';
}

function refreshPayrollDropdowns(preset = null) {
  const c1Sel = document.getElementById('payCat1');
  const c1List = getIncomeCat1List();
  if (c1Sel && c1List.length) {
    const defaultC1 = c1List.includes('근로소득') ? '근로소득' : c1List[0];
    const targetC1 = (preset && preset.cat1) || c1Sel.value || defaultC1;
    c1Sel.innerHTML = c1List.map(n => `<option value="${n}">${n}</option>`).join('');
    c1Sel.value = c1List.includes(targetC1) ? targetC1 : defaultC1;
    syncPayCat2(preset && preset.cat2 ? preset.cat2 : null);
  }

  const bankSel = document.getElementById('payBankSelect');
  const acctSel = document.getElementById('payAcctSelect');
  if (!bankSel || !acctSel) return;
  const acctMap = getIncomeAccountsMap();
  const banks = [...acctMap.keys()];
  const targetBank = (preset && preset.bank) || bankSel.value || banks[0] || '';
  bankSel.innerHTML = banks.map(b => `<option value="${b}">${b}</option>`).join('');
  if (banks.includes(targetBank)) bankSel.value = targetBank;
  syncPayAcctDropdown(preset ? preset.account : null);
}

function syncPayCat2(preserveC2 = null) {
  const c1Sel = document.getElementById('payCat1');
  const c2Sel = document.getElementById('payCat2');
  if (!c1Sel || !c2Sel) return;
  const c1 = c1Sel.value;
  const catObj = (state.categories.income || []).find(c => c.name === c1);
  const subs = (catObj && Array.isArray(catObj.subcategories)) ? catObj.subcategories : [];
  const list = subs.length ? subs.map(m => m.name) : ['기타'];
  const fallbackC2 = getDefaultPayCat2(c1);
  const target = preserveC2 || (list.includes(c2Sel.value) ? c2Sel.value : fallbackC2);
  c2Sel.innerHTML = list.map(n => `<option value="${n}">${n}</option>`).join('');
  c2Sel.value = list.includes(target) ? target : list[0];
  updatePayrollSummaryPreview();
}

function syncPayAcctDropdown(preserveAcct = null) {
  const bank = document.getElementById('payBankSelect').value;
  const acctSel = document.getElementById('payAcctSelect');
  const acctMap = getIncomeAccountsMap();
  const list = acctMap.has(bank) ? [...acctMap.get(bank)] : ['입출금통장'];
  const target = preserveAcct || acctSel.value || list[0];
  acctSel.innerHTML = list.map(a => `<option value="${a}">${a}</option>`).join('');
  if (list.includes(target)) acctSel.value = target;
}

document.getElementById('payCat1').addEventListener('change', () => syncPayCat2());
document.getElementById('payCat2').addEventListener('change', updatePayrollSummaryPreview);
document.getElementById('payBankSelect').addEventListener('change', () => syncPayAcctDropdown());

function getDefaultPayrollEarnings() {
  return [
    { name: '기본급', amount: 0, taxable: true },
    { name: '식대', amount: 0, taxable: false }
  ];
}

function renderPayEarningsEditor() {
  const el = document.getElementById('payEarningsList');
  if (!el) return;
  if (!payDraftEarnings.length) {
    el.innerHTML = `<div style="font-size:11.5px; color:var(--text-muted); padding:6px 2px;">지급 항목을 추가하세요.</div>`;
    updatePayrollSummaryPreview();
    return;
  }
  el.innerHTML = payDraftEarnings.map((it, idx) => `
    <div class="payroll-dyn-row">
      <input type="text" data-pe-name="${idx}" value="${String(it.name || '').split('"').join('&quot;')}" placeholder="항목명 (예: 기본급)" />
      <input type="text" inputmode="numeric" data-pe-amt="${idx}" value="${Number(it.amount) > 0 ? formatCommaInputStr(it.amount, false) : ''}" placeholder="0" style="text-align:right; font-variant-numeric:tabular-nums;" />
      <button type="button" class="taxable-toggle-btn ${it.taxable !== false ? 'taxable' : 'nontax'}" data-pe-tax="${idx}" title="클릭하여 과세/비과세 전환">${it.taxable !== false ? '과세' : '비과세'}</button>
      <button type="button" class="svc-tlim-remove" data-pe-del="${idx}" title="삭제">&times;</button>
    </div>
  `).join('');

  el.querySelectorAll('[data-pe-name]').forEach(inp => {
    inp.addEventListener('input', () => { payDraftEarnings[Number(inp.dataset.peName)].name = inp.value; });
  });
  el.querySelectorAll('[data-pe-amt]').forEach(inp => {
    inp.addEventListener('input', () => {
      const fmt = formatCommaInputStr(inp.value, false);
      if (inp.value !== fmt) inp.value = fmt;
      payDraftEarnings[Number(inp.dataset.peAmt)].amount = parseNum(fmt);
      updatePayrollSummaryPreview();
    });
  });
  el.querySelectorAll('[data-pe-tax]').forEach(btn => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.peTax);
      payDraftEarnings[idx].taxable = !(payDraftEarnings[idx].taxable !== false);
      renderPayEarningsEditor();
    });
  });
  el.querySelectorAll('[data-pe-del]').forEach(btn => {
    btn.addEventListener('click', () => {
      payDraftEarnings.splice(Number(btn.dataset.peDel), 1);
      renderPayEarningsEditor();
    });
  });
  updatePayrollSummaryPreview();
}

function renderPayOtherDedsEditor() {
  const el = document.getElementById('payOtherDedsList');
  if (!el) return;
  if (!payDraftOtherDeds.length) {
    el.innerHTML = '';
    updatePayrollSummaryPreview();
    return;
  }
  el.innerHTML = `
    <div style="font-size:11px; font-weight:700; color:var(--text-muted); margin-bottom:4px;">기타 공제</div>
    ${payDraftOtherDeds.map((it, idx) => `
      <div class="payroll-dyn-row ded-row">
        <input type="text" data-pod-name="${idx}" value="${String(it.name || '').split('"').join('&quot;')}" placeholder="예: 상조회비, 사내대출" />
        <input type="text" inputmode="text" data-pod-amt="${idx}" value="${Number(it.amount) !== 0 ? formatCommaInputStr(it.amount, false, true) : ''}" placeholder="0 (환급 시 -입력)" style="text-align:right; font-variant-numeric:tabular-nums;" />
        <button type="button" class="svc-tlim-remove" data-pod-del="${idx}" title="삭제">&times;</button>
      </div>
    `).join('')}
  `;

  el.querySelectorAll('[data-pod-name]').forEach(inp => {
    inp.addEventListener('input', () => { payDraftOtherDeds[Number(inp.dataset.podName)].name = inp.value; });
  });
  el.querySelectorAll('[data-pod-amt]').forEach(inp => {
    inp.addEventListener('input', () => {
      const fmt = formatCommaInputStr(inp.value, false, true);
      if (inp.value !== fmt) inp.value = fmt;
      payDraftOtherDeds[Number(inp.dataset.podAmt)].amount = parseNum(fmt);
      updatePayrollSummaryPreview();
    });
  });
  el.querySelectorAll('[data-pod-del]').forEach(btn => {
    btn.addEventListener('click', () => {
      payDraftOtherDeds.splice(Number(btn.dataset.podDel), 1);
      renderPayOtherDedsEditor();
    });
  });
  updatePayrollSummaryPreview();
}

function computePayrollTotalsFromForm() {
  let taxablePay = 0, nonTaxablePay = 0;
  payDraftEarnings.forEach(it => {
    const a = Number(it.amount) || 0;
    if (it.taxable !== false) taxablePay += a;
    else nonTaxablePay += a;
  });
  const grossPay = taxablePay + nonTaxablePay;

  const deductions = {
    incomeTax: parseNum(document.getElementById('payDedIncomeTax').value) || 0,
    localIncomeTax: parseNum(document.getElementById('payDedLocalTax').value) || 0,
    nationalPension: parseNum(document.getElementById('payDedPension').value) || 0,
    healthInsurance: parseNum(document.getElementById('payDedHealth').value) || 0,
    longTermCare: parseNum(document.getElementById('payDedLongCare').value) || 0,
    employmentInsurance: parseNum(document.getElementById('payDedEmployment').value) || 0
  };
  const coreDedSum = Object.values(deductions).reduce((s, v) => s + v, 0);
  const otherDedSum = payDraftOtherDeds.reduce((s, o) => s + (Number(o.amount) || 0), 0);
  const totalDeductions = coreDedSum + otherDedSum;
  const netPay = Math.max(0, grossPay - totalDeductions);
  return { grossPay, taxablePay, nonTaxablePay, deductions, totalDeductions, netPay };
}

function updatePayrollSummaryPreview() {
  const grid = document.getElementById('paySummaryGrid');
  if (!grid) return;
  const { grossPay, taxablePay, nonTaxablePay, deductions, totalDeductions, netPay } = computePayrollTotalsFromForm();
  const taxSum = deductions.incomeTax + deductions.localIncomeTax;
  const insSum = deductions.nationalPension + deductions.healthInsurance + deductions.longTermCare + deductions.employmentInsurance;

  grid.innerHTML = `
    <div class="payroll-sum-tile">
      <div class="ps-lbl">세전 지급합계</div>
      <div class="ps-val" style="color:var(--col-asset);">${fmtNum(grossPay)}원</div>
      <div class="ps-sub">과세 ${fmtCompact(taxablePay)} · 비과세 ${fmtCompact(nonTaxablePay)}</div>
    </div>
    <div class="payroll-sum-tile">
      <div class="ps-lbl">공제 합계</div>
      <div class="ps-val" style="color:${totalDeductions < 0 ? 'var(--col-income)' : 'var(--col-expense)'};">${totalDeductions < 0 ? `+${fmtNum(Math.abs(totalDeductions))}원 (환급)` : `-${fmtNum(totalDeductions)}원`}</div>
      <div class="ps-sub">세금 ${fmtCompact(taxSum)} · 4대보험 ${fmtCompact(insSum)}</div>
    </div>
    <div class="payroll-sum-tile" style="border-color:var(--col-income); background:rgba(22,163,74,0.06);">
      <div class="ps-lbl" style="color:var(--col-income);">세후 실수령액 (수입 자동등록)</div>
      <div class="ps-val" style="color:var(--col-income);">+${fmtNum(netPay)}원</div>
      <div class="ps-sub">${(document.getElementById('payCat1') && document.getElementById('payCat1').value) || '근로소득'} › ${(document.getElementById('payCat2') && document.getElementById('payCat2').value) || '정기급여'} 반영</div>
    </div>
  `;
}

['payDedIncomeTax', 'payDedLocalTax', 'payDedPension', 'payDedHealth', 'payDedLongCare', 'payDedEmployment'].forEach(id => {
  const el = document.getElementById(id);
  if (el) el.addEventListener('input', updatePayrollSummaryPreview);
});

document.getElementById('payAddEarningBtn').addEventListener('click', () => {
  payDraftEarnings.push({ name: '', amount: 0, taxable: true });
  renderPayEarningsEditor();
});

document.querySelectorAll('[data-pay-preset-earn]').forEach(btn => {
  btn.addEventListener('click', () => {
    const [nm, isTax] = btn.dataset.payPresetEarn.split('|');
    payDraftEarnings.push({ name: nm, amount: 0, taxable: isTax === '1' });
    renderPayEarningsEditor();
  });
});

document.getElementById('payAddOtherDedBtn').addEventListener('click', () => {
  payDraftOtherDeds.push({ name: '', amount: 0 });
  renderPayOtherDedsEditor();
});

function resetPayrollEditMode() {
  editingPayrollId = null;
  document.getElementById('payEditBanner').style.display = 'none';
  document.getElementById('payCancelEditBtn').style.display = 'none';
  document.getElementById('paySubmitBtn').textContent = '급여 저장 · 수입 자동등록';
  const todayIso = getTodayISO();
  setPayDateValue(todayIso);
  document.getElementById('payYMInput').value = todayIso.slice(0, 7);
  refreshPayrollDropdowns({ cat1: '근로소득', cat2: getDefaultPayCat2('근로소득') });
  payDraftEarnings = getDefaultPayrollEarnings();
  payDraftOtherDeds = [];
  ['payDedIncomeTax', 'payDedLocalTax', 'payDedPension', 'payDedHealth', 'payDedLongCare', 'payDedEmployment'].forEach(id => {
    document.getElementById(id).value = '';
  });
  document.getElementById('payMemoInput').value = '';
  renderPayEarningsEditor();
  renderPayOtherDedsEditor();
  renderPayrollRecentLogs();
}

function populatePayrollForm(rec, asEdit = true) {
  editingPayrollId = asEdit ? rec.id : null;
  document.getElementById('payEditBanner').style.display = asEdit ? 'flex' : 'none';
  document.getElementById('payCancelEditBtn').style.display = asEdit ? '' : 'none';
  document.getElementById('paySubmitBtn').textContent = asEdit ? '급여 수정 · 수입 동기화' : '급여 저장 · 수입 자동등록';

  setPayDateValue(asEdit ? (rec.payDate || getTodayISO()) : getTodayISO());
  document.getElementById('payYMInput').value = asEdit ? (rec.payYM || getTodayISO().slice(0, 7)) : getTodayISO().slice(0, 7);
  const linkedTx = (state.incomeTransactions || []).find(t => (rec.linkedIncomeTxId && t.id === rec.linkedIncomeTxId) || t.linkedPayrollId === rec.id);
  const pCat1 = rec.cat1 || (linkedTx && linkedTx.cat1) || '근로소득';
  const pCat2 = rec.cat2 || (linkedTx && linkedTx.cat2) || getDefaultPayCat2(pCat1);
  syncUserDropdowns({ payUser: rec.user || (state.users[0] && state.users[0].name) || '본인' });
  refreshPayrollDropdowns({ cat1: pCat1, cat2: pCat2, bank: rec.bank, account: rec.account });

  payDraftEarnings = (rec.earnings || []).map(e => ({ name: e.name, amount: Number(e.amount) || 0, taxable: e.taxable !== false }));
  payDraftOtherDeds = (rec.otherDeductions || []).map(o => ({ name: o.name, amount: Number(o.amount) || 0 }));
  const d = rec.deductions || {};
  setCommaVal('payDedIncomeTax', d.incomeTax ? d.incomeTax : '', false, true);
  setCommaVal('payDedLocalTax', d.localIncomeTax ? d.localIncomeTax : '', false, true);
  setCommaVal('payDedPension', d.nationalPension ? d.nationalPension : '', false, true);
  setCommaVal('payDedHealth', d.healthInsurance ? d.healthInsurance : '', false, true);
  setCommaVal('payDedLongCare', d.longTermCare ? d.longTermCare : '', false, true);
  setCommaVal('payDedEmployment', d.employmentInsurance ? d.employmentInsurance : '', false, true);
  document.getElementById('payMemoInput').value = asEdit ? (rec.memo || '') : '';

  renderPayEarningsEditor();
  renderPayOtherDedsEditor();
  renderPayrollRecentLogs();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function startEditPayrollRecord(payId) {
  const rec = (state.payrollRecords || []).find(p => p.id === payId);
  if (!rec) return;
  populatePayrollForm(rec, true);
}

document.getElementById('payCancelEditBtn').addEventListener('click', resetPayrollEditMode);
document.getElementById('payCancelEditTopBtn').addEventListener('click', resetPayrollEditMode);

document.getElementById('payCopyPrevBtn').addEventListener('click', () => {
  const sorted = (state.payrollRecords || []).slice().sort((a, b) => (b.payYM || '').localeCompare(a.payYM || ''));
  if (!sorted.length) { showToast('불러올 이전 급여명세서가 없습니다.'); return; }
  populatePayrollForm(sorted[0], false);
  showToast(`'${sorted[0].payYM}' 급여 항목을 불러왔습니다. 변경된 금액만 수정해 저장하세요.`);
});

document.getElementById('payOpenApiCfgBtn').addEventListener('click', () => {
  openApiSettingsModal();
});

// Gemini API Image Scanner for Payroll Slip (Camera + Gallery + Auto Model Fallback)
function triggerPayrollScanInput(inputId) {
  const cfg = loadGeminiApiConfig();
  if (!cfg.apiKey) {
    showToast('먼저 Gemini API 키를 설정해 주세요.');
    openApiSettingsModal();
    return;
  }
  const inp = document.getElementById(inputId);
  if (inp) inp.click();
}

const payScanCameraBtnEl = document.getElementById('payScanCameraBtn');
if (payScanCameraBtnEl) {
  payScanCameraBtnEl.addEventListener('click', () => triggerPayrollScanInput('payScanCameraInput'));
}
document.getElementById('payScanTriggerBtn').addEventListener('click', () => triggerPayrollScanInput('payScanFileInput'));

function readFileAsBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = String(reader.result || '');
      const idx = res.indexOf(',');
      resolve({ mimeType: file.type || 'image/jpeg', base64: idx >= 0 ? res.slice(idx + 1) : res });
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

async function prepareImageForGeminiScan(file, maxDim = 1800, quality = 0.86) {
  // Small images (< 1.2MB) can be sent directly unless non-standard format
  if (file.size <= 1200000 && /^image\/(jpeg|png|webp)$/i.test(file.type || '')) {
    return readFileAsBase64(file);
  }
  try {
    const dataUrl = await new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result || ''));
      r.onerror = reject;
      r.readAsDataURL(file);
    });
    const img = await new Promise((resolve, reject) => {
      const im = new Image();
      im.onload = () => resolve(im);
      im.onerror = reject;
      im.src = dataUrl;
    });
    let w = img.naturalWidth || img.width;
    let h = img.naturalHeight || img.height;
    if (w > maxDim || h > maxDim) {
      const ratio = Math.min(maxDim / w, maxDim / h);
      w = Math.max(1, Math.round(w * ratio));
      h = Math.max(1, Math.round(h * ratio));
    }
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, w, h);
    const compressedUrl = canvas.toDataURL('image/jpeg', quality);
    const idx = compressedUrl.indexOf(',');
    return { mimeType: 'image/jpeg', base64: idx >= 0 ? compressedUrl.slice(idx + 1) : compressedUrl };
  } catch (e) {
    return readFileAsBase64(file);
  }
}

async function callGeminiGenerateWithFallback(apiKey, preferredModel, payloadObj, onModelTrying = null) {
  const tried = new Set();
  const trySingleModel = async (modelName) => {
    tried.add(modelName);
    if (typeof onModelTrying === 'function') onModelTrying(modelName);
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelName)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payloadObj)
    });
    if (res.ok) {
      const data = await res.json();
      return { ok: true, model: modelName, data };
    }
    const errTxt = await res.text().catch(() => '');
    return { ok: false, model: modelName, status: res.status, errTxt };
  };

  let lastErr = null;
  const cfg = loadGeminiApiConfig();

  // 1) Try explicitly selected model (or last working model when 'auto') first
  const initialCandidate = (preferredModel && preferredModel !== 'auto')
    ? preferredModel
    : (cfg.resolvedModel || '');

  if (initialCandidate) {
    const first = await trySingleModel(initialCandidate);
    if (first.ok) return { model: first.model, data: first.data };
    lastErr = first;
    // If invalid API key (401 / API_KEY_INVALID), stop immediately instead of retrying other models
    if (first.status === 401 || /API_KEY_INVALID|API key not valid/i.test(first.errTxt || '')) {
      throw new Error(`API 키 오류 (${first.status}): 올바른 Gemini API 키인지 확인하세요.`);
    }
  }

  // 2) Discover live models enabled for this API key and try top-ranked candidates
  let liveModels = [];
  try {
    liveModels = await fetchAvailableGeminiModels(apiKey);
  } catch (e) {}

  const candidates = [...new Set([...liveModels, ...FALLBACK_GEMINI_MODELS])].filter(m => !tried.has(m));
  for (const cand of candidates.slice(0, 6)) {
    const attempt = await trySingleModel(cand);
    if (attempt.ok) {
      return { model: attempt.model, data: attempt.data, switchedFrom: initialCandidate || null };
    }
    lastErr = attempt;
    if (attempt.status === 401 || /API_KEY_INVALID|API key not valid/i.test(attempt.errTxt || '')) {
      throw new Error(`API 키 오류 (${attempt.status}): 올바른 Gemini API 키인지 확인하세요.`);
    }
    // 429 quota exceeded on this model? Try next lighter/different model family!
  }

  const msg = lastErr
    ? `API 오류 (${lastErr.status}): ${(lastErr.errTxt || '').slice(0, 180)}`
    : '사용 가능한 Gemini 모델을 찾지 못했습니다.';
  throw new Error(msg);
}

async function handlePayrollScanFile(file) {
  if (!file) return;
  const cfg = loadGeminiApiConfig();
  if (!cfg.apiKey) {
    showToast('Gemini API 키가 설정되지 않았습니다.');
    openApiSettingsModal();
    return;
  }

  const statusEl = document.getElementById('payScanStatusMsg');
  const camBtn = document.getElementById('payScanCameraBtn');
  const fileBtn = document.getElementById('payScanTriggerBtn');
  if (camBtn) { camBtn.disabled = true; camBtn.textContent = '⏳ 스캔 중...'; }
  if (fileBtn) { fileBtn.disabled = true; fileBtn.textContent = '⏳ 분석 중...'; }

  statusEl.innerHTML = `<span style="color:var(--col-purple); font-weight:800;">급여명세서 이미지를 최적화하고 Gemini로 분석하는 중입니다...</span>`;

  try {
    const { mimeType, base64 } = await prepareImageForGeminiScan(file);
    const promptText = `한국어 월급명세서(급여명세서) 이미지를 분석하여 아래 JSON 스키마로만 정확히 응답해 주세요. 마크다운 코드블록이나 설명 문구는 절대 넣지 마세요.
금액은 모두 쉼표 없는 원 단위 정수(number)로 변환하세요. 연말정산 환급 등으로 공제항목이 음수(-)로 표기된 경우 반드시 음수 정수(예: -120000)로 유지하세요. 인식되지 않은 항목은 0 또는 빈 배열로 두세요.
식대(보통 월 20만원 이하), 자가운전보조금/차량유지비, 육아수당, 연구활동비 등 비과세 성격 항목은 taxable: false로, 기본급/직무수당/상여금/연장수당 등 과세 항목은 taxable: true로 설정하세요.
{
"payDate": "YYYY-MM-DD 또는 빈 문자열",
"payYM": "YYYY-MM 또는 빈 문자열",
"earnings": [{ "name": "항목명", "amount": 0, "taxable": true }],
"deductions": {
  "incomeTax": 0,
  "localIncomeTax": 0,
  "nationalPension": 0,
  "healthInsurance": 0,
  "longTermCare": 0,
  "employmentInsurance": 0
},
"otherDeductions": [{ "name": "기타공제항목명", "amount": 0 }]
}`;

    const payloadObj = {
      contents: [{
        parts: [
          { text: promptText },
          { inline_data: { mime_type: mimeType, data: base64 } }
        ]
      }],
      generationConfig: {
        temperature: 0.1,
        responseMimeType: 'application/json'
      }
    };

    const { model: usedModel, data, switchedFrom } = await callGeminiGenerateWithFallback(
      cfg.apiKey,
      cfg.model,
      payloadObj,
      tryingModel => {
        statusEl.innerHTML = `<span style="color:var(--col-purple); font-weight:800;">Gemini (${tryingModel})로 급여명세서를 분석하는 중입니다...</span>`;
      }
    );

    // Remember working model so next scan is instant without 404 retry
    if (cfg.model === 'auto') {
      saveGeminiApiConfig(cfg.apiKey, 'auto', usedModel);
    } else if (usedModel !== cfg.model) {
      saveGeminiApiConfig(cfg.apiKey, usedModel, usedModel);
    }

    const rawText = (data && data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts)
      ? data.candidates[0].content.parts.map(p => p.text || '').join('')
      : '';

    const cleanedJson = rawText.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/```\s*$/i, '').trim();
    const parsed = JSON.parse(cleanedJson);

    if (parsed.payDate && /^\d{4}-\d{2}-\d{2}$/.test(parsed.payDate)) {
      setPayDateValue(parsed.payDate);
    }
    if (parsed.payYM && /^\d{4}-\d{2}$/.test(parsed.payYM)) {
      document.getElementById('payYMInput').value = parsed.payYM;
    }
    if (Array.isArray(parsed.earnings) && parsed.earnings.length) {
      payDraftEarnings = parsed.earnings
        .filter(x => x && (x.name || Number(x.amount) > 0))
        .map(x => ({ name: String(x.name || '지급항목'), amount: Math.max(0, Math.round(Number(x.amount) || 0)), taxable: x.taxable !== false }));
    }
    const d = parsed.deductions || {};
    setCommaVal('payDedIncomeTax', Math.round(Number(d.incomeTax) || 0) || '', false, true);
    setCommaVal('payDedLocalTax', Math.round(Number(d.localIncomeTax) || 0) || '', false, true);
    setCommaVal('payDedPension', Math.round(Number(d.nationalPension) || 0) || '', false, true);
    setCommaVal('payDedHealth', Math.round(Number(d.healthInsurance) || 0) || '', false, true);
    setCommaVal('payDedLongCare', Math.round(Number(d.longTermCare) || 0) || '', false, true);
    setCommaVal('payDedEmployment', Math.round(Number(d.employmentInsurance) || 0) || '', false, true);

    payDraftOtherDeds = Array.isArray(parsed.otherDeductions)
      ? parsed.otherDeductions.filter(x => x && (x.name || Number(x.amount) !== 0)).map(x => ({ name: String(x.name || '기타공제'), amount: Math.round(Number(x.amount) || 0) }))
      : [];

    renderPayEarningsEditor();
    renderPayOtherDedsEditor();
    const switchNote = (switchedFrom && switchedFrom !== usedModel) ? ` · 모델 자동전환(${usedModel})` : ` · ${usedModel}`;
    statusEl.innerHTML = `<span style="color:var(--col-income); font-weight:800;">✓ 스캔 완료! (${switchNote.replace(/^ · /, '')}) 인식된 지급·공제 항목을 확인 후 저장하세요.</span>`;
    showToast(`급여명세서 스캔 완료 (${usedModel})`);
  } catch (err) {
    statusEl.innerHTML = `<span style="color:var(--col-expense); font-weight:700;">스캔 실패: ${escapeHtml(err.message || 'API 키 또는 네트워크 상태를 확인하세요.')}</span>`;
    showToast('명세서 스캔에 실패했습니다.');
  } finally {
    if (camBtn) { camBtn.disabled = false; camBtn.textContent = '📷 카메라 촬영'; }
    if (fileBtn) { fileBtn.disabled = false; fileBtn.textContent = '🖼️ 앨범/파일'; }
  }
}

const payScanCameraInputEl = document.getElementById('payScanCameraInput');
if (payScanCameraInputEl) {
  payScanCameraInputEl.addEventListener('change', e => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    handlePayrollScanFile(file);
  });
}
document.getElementById('payScanFileInput').addEventListener('change', e => {
  const file = e.target.files && e.target.files[0];
  e.target.value = '';
  handlePayrollScanFile(file);
});

document.getElementById('payrollEntryForm').addEventListener('submit', e => {
  e.preventDefault();
  const { grossPay, taxablePay, nonTaxablePay, deductions, totalDeductions, netPay } = computePayrollTotalsFromForm();
  if (!(grossPay > 0)) { showToast('지급 항목 금액을 1개 이상 입력하세요.'); return; }
  if (typeof isSafeKrwAmount === 'function' && (!isSafeKrwAmount(grossPay) || !isSafeKrwAmount(netPay) || !isSafeKrwAmount(totalDeductions))) { showToast('급여 합계가 입력 가능한 최대 금액(999조 원 이하)을 초과했습니다.', { type: 'warn' }); return; }

  const payDate = document.getElementById('payDateVal').value || getTodayISO();
  const payYM = document.getElementById('payYMInput').value || payDate.slice(0, 7);
  const user = document.getElementById('payUserSelect').value || (state.users[0] && state.users[0].name) || '본인';
  const bank = document.getElementById('payBankSelect').value || '신한은행';
  const account = document.getElementById('payAcctSelect').value || '급여 입출금통장';
  const memo = document.getElementById('payMemoInput').value.trim();

  const cleanEarnings = payDraftEarnings
    .filter(it => (it.name || '').trim() || (Number(it.amount) || 0) > 0)
    .map(it => ({ name: (it.name || '지급항목').trim(), amount: Number(it.amount) || 0, taxable: it.taxable !== false }));
  const cleanOtherDeds = payDraftOtherDeds
    .filter(it => (it.name || '').trim() || (Number(it.amount) || 0) !== 0)
    .map(it => ({ name: (it.name || '기타공제').trim(), amount: Number(it.amount) || 0 }));

  const payId = editingPayrollId || `pay_${Date.now()}`;
  let existingRec = editingPayrollId ? (state.payrollRecords || []).find(p => p.id === editingPayrollId) : null;
  const linkedIncomeTxId = (existingRec && existingRec.linkedIncomeTxId) || `itx_pay_${Date.now()}`;

  const cat1 = (document.getElementById('payCat1') && document.getElementById('payCat1').value) || '근로소득';
  const cat2 = (document.getElementById('payCat2') && document.getElementById('payCat2').value) || '정기급여';

  const recObj = {
    id: payId,
    payDate,
    payYM,
    user,
    cat1,
    cat2,
    bank,
    account,
    earnings: cleanEarnings,
    deductions,
    otherDeductions: cleanOtherDeds,
    grossPay,
    taxablePay,
    nonTaxablePay,
    totalDeductions,
    netPay,
    linkedIncomeTxId,
    memo,
    createdAt: existingRec ? (existingRec.createdAt || Date.now()) : Date.now()
  };

  // Upsert payroll record
  if (!Array.isArray(state.payrollRecords)) state.payrollRecords = [];
  if (existingRec) {
    const idx = state.payrollRecords.findIndex(p => p.id === editingPayrollId);
    if (idx >= 0) state.payrollRecords[idx] = recObj;
  } else {
    state.payrollRecords.push(recObj);
  }

  // Sync linked after-tax income transaction (근로소득 › 정기급여, 세후 실수령액)
  const incMemo = `[급여명세서 ${payYM}] 세전 ${fmtNum(grossPay)}원 / 공제 ${fmtNum(totalDeductions)}원${memo ? ` · ${memo}` : ''}`;
  const linkedTxObj = {
    id: linkedIncomeTxId,
    linkedPayrollId: payId,
    date: payDate,
    user,
    cat1,
    cat2,
    bank,
    account,
    amount: netPay,
    includeTax: true,
    memo: incMemo,
    createdAt: recObj.createdAt
  };

  const incIdx = (state.incomeTransactions || []).findIndex(t => t.id === linkedIncomeTxId || t.linkedPayrollId === payId);
  if (incIdx >= 0) {
    applyIncomeTransactionDelta(state.incomeTransactions[incIdx], -1);
    state.incomeTransactions[incIdx] = linkedTxObj;
  } else {
    state.incomeTransactions.push(linkedTxObj);
  }
  applyIncomeTransactionDelta(linkedTxObj, +1);

  recomputeVirtualRentIncome();
  recomputeNationalPension();
  if (typeof recomputeNonSecAssetDetails === 'function') recomputeNonSecAssetDetails();
  if (typeof recomputeSecuritiesFromLedger === 'function') recomputeSecuritiesFromLedger();
  if (typeof syncPastMonthsAssetAndDebtHistory === 'function') syncPastMonthsAssetAndDebtHistory();
  saveState();
  resetPayrollEditMode();
  renderAll();
  showToast(`${payYM} 급여 저장 완료! 실수령 ${fmtNum(netPay)}원이 수입내역에 자동 반영되었습니다.`);
});

function renderPayrollRecentLogs() {
  const el = document.getElementById('payrollRecentLogs');
  if (!el) return;
  const list = (state.payrollRecords || []).slice().sort((a, b) => (b.payYM || '').localeCompare(a.payYM || '') || (b.createdAt || 0) - (a.createdAt || 0));
  const sumEl = document.getElementById('payLogsSummary');
  if (sumEl) {
    const sumNet = list.reduce((s, p) => s + (Number(p.netPay) || 0), 0);
    sumEl.textContent = `${list.length}건 · 실수령 합계 ${fmtNum(sumNet)}원`;
  }
  if (!list.length) {
    el.innerHTML = `<div style="color:var(--text-muted); font-size:12.5px; padding:12px 4px; text-align:center;">등록된 급여명세서가 없습니다.</div>`;
    return;
  }

  el.innerHTML = list.map(p => {
    const d = p.deductions || {};
    const taxSum = (Number(d.incomeTax) || 0) + (Number(d.localIncomeTax) || 0);
    const isFuture = (p.payYM || '') > ymKey(state.currentYear, state.currentMonth);
    return `
      <div class="log-row-item ${editingPayrollId === p.id ? 'editing-row' : ''}" data-edit-pay="${p.id}">
        <div class="log-left">
          <div class="log-top-line">
            <span class="tx-badge" style="background:var(--col-purple);">${escapeHtml(p.payYM)}</span>
            <span style="font-size:11px; color:var(--text-muted); font-weight:700;">지급 ${escapeHtml(p.payDate)}</span>
            ${isFuture ? '<span class="future-pill">예정</span>' : ''}
            <span class="cat-mgr-count">${escapeHtml(p.cat2 || '정기급여')}</span>
            <strong>세전 ${fmtNum(p.grossPay)}원</strong>
            <span style="font-size:11px; color:var(--text-muted);">(${escapeHtml(p.user || '본인')})</span>
          </div>
          <div class="log-sub-line">과세 ${fmtNum(p.taxablePay)}원 · 공제 ${p.totalDeductions < 0 ? `+${fmtNum(Math.abs(p.totalDeductions))}원(환급)` : `-${fmtNum(p.totalDeductions)}원`} (기납부세 ${fmtNum(taxSum)}원) · ${escapeHtml(p.bank)} ${escapeHtml(p.account)}${p.memo ? ` | ${escapeHtml(p.memo)}` : ''}</div>
        </div>
        <div class="log-right">
          <div class="log-amount" style="color:var(--col-income);">+${fmtNum(p.netPay)}원</div>
          <button type="button" class="btn-copy" data-copy-pay="${p.id}">복사</button>
          <button type="button" class="btn-danger" data-del-pay="${p.id}">삭제</button>
        </div>
      </div>
    `;
  }).join('');

  el.querySelectorAll('[data-edit-pay]').forEach(row => {
    row.addEventListener('click', () => startEditPayrollRecord(row.dataset.editPay));
  });
  el.querySelectorAll('[data-copy-pay]').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      const rec = (state.payrollRecords || []).find(p => p.id === btn.dataset.copyPay);
      if (rec) {
        populatePayrollForm(rec, false);
        showToast(`'${rec.payYM}' 급여가 복사되었습니다. 수정 후 저장하세요.`);
      }
    });
  });
  el.querySelectorAll('[data-del-pay]').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      const id = btn.dataset.delPay;
      const rec = (state.payrollRecords || []).find(p => p.id === id);
      if (!rec) return;
      if (!confirm(`'${rec.payYM}' 급여명세서와 연동된 수입내역(${fmtNum(rec.netPay)}원)을 함께 삭제하시겠습니까?`)) return;

      // Remove linked income tx & reverse delta
      const incIdx = (state.incomeTransactions || []).findIndex(t => t.id === rec.linkedIncomeTxId || t.linkedPayrollId === id);
      if (incIdx >= 0) {
        applyIncomeTransactionDelta(state.incomeTransactions[incIdx], -1);
        state.incomeTransactions.splice(incIdx, 1);
      }
      state.payrollRecords = (state.payrollRecords || []).filter(p => p.id !== id);
      if (editingPayrollId === id) resetPayrollEditMode();
      recomputeVirtualRentIncome();
      recomputeNationalPension();
      if (typeof recomputeNonSecAssetDetails === 'function') recomputeNonSecAssetDetails();
      if (typeof recomputeSecuritiesFromLedger === 'function') recomputeSecuritiesFromLedger();
      if (typeof syncPastMonthsAssetAndDebtHistory === 'function') syncPastMonthsAssetAndDebtHistory();
      saveState();
      renderAll();
      showToast('급여명세서와 연동 수입내역이 삭제되었습니다.');
    });
  });
}
