/* js/08-input-asset-debt.js — 부채 입력(시작/상환/임대보증금), 자산 입력(취득/매도) */

/* ---- Dedicated Debt Input Logic (v19: 시작/상환 + No 카드할부 + 임대보증금 Property & 전월세전환율) ---- */
const REPAY_LABELS = { bullet: '만기일시', equal: '원리금균등', principal: '원금균등', credit_line: '한도대출' };
const DEBT_ACTION_LABELS = { start: '시작', repay: '상환' };

function getDebtCategoryList() {
  return (state.categories.debt || []).map(c => c.name).filter(n => n !== '카드할부');
}

function getRealEstateProperties() {
  const reGrp = (state.assetDetails || []).find(g => g.type === 'realestate');
  const list = (reGrp && reGrp.items) ? reGrp.items.slice() : [];
  const names = new Set(list.map(p => p.name));
  (state.assetTransactions || []).forEach(tx => {
    if (tx.category === '부동산' && (tx.action || 'acquire') === 'acquire') {
      const nm = (tx.itemName || '').trim();
      if (nm && !names.has(nm)) {
        names.add(nm);
        list.push({ name: nm, deposit: 0, currentValue: Number(tx.amount) || 0 });
      }
    }
  });
  return list;
}

function getDebtAccountsMap() {
  const map = getIncomeAccountsMap();
  if (!map.has('사인간거래')) {
    map.set('사인간거래', new Set(['직접거래(차용증)', '계좌이체', '현금거래']));
  }
  return map;
}

function getCollateralAssetsByType(colType) {
  const list = [];
  if (colType === '부동산') {
    const grp = (state.assetDetails || []).find(g => g.type === 'realestate');
    ((grp && grp.items) || []).filter(it => !it.isDisposed).forEach(it => {
      list.push({ label: `${it.name} (${fmtCompact(it.currentValue || it.buyPrice)}원)`, value: it.name });
    });
  } else if (colType === '예적금') {
    const grp = (state.assetDetails || []).find(g => g.type === 'deposit');
    ((grp && grp.items) || []).filter(it => !it.isDisposed).forEach(it => {
      const nm = `${it.bank || ''} ${it.account || it.product}`.trim();
      list.push({ label: `${nm} (${fmtCompact(it.balance)}원)`, value: nm });
    });
  } else if (colType === '증권') {
    const secGrp = (state.assetDetails || []).find(g => g.catId === 'ast_sec');
    const penGrp = (state.assetDetails || []).find(g => g.catId === 'ast_pen');
    [...((secGrp && secGrp.items) || []), ...((penGrp && penGrp.items) || [])].forEach(it => {
      const nm = `${it.institution || ''} ${it.name}`.trim();
      list.push({ label: `${nm} (${fmtNum(it.qty)}주)`, value: nm });
    });
  }
  return list;
}

function refreshDebtCollateralAssets(preserveVal = null) {
  const typeSel = document.getElementById('debtCollateralTypeSelect');
  const assetSel = document.getElementById('debtCollateralAssetSelect');
  const customInp = document.getElementById('debtCollateralCustomInput');
  if (!typeSel || !assetSel || !customInp) return;

  const colType = typeSel.value || '부동산';
  const items = getCollateralAssetsByType(colType);
  assetSel.innerHTML = items.map(it => `<option value="${it.value}">${it.label}</option>`).join('') + `<option value="__CUSTOM__">직접입력</option>`;

  if (preserveVal && items.some(it => it.value === preserveVal)) {
    assetSel.value = preserveVal;
    customInp.style.display = 'none';
    customInp.value = '';
  } else if (preserveVal && preserveVal !== '__CUSTOM__') {
    assetSel.value = '__CUSTOM__';
    customInp.style.display = '';
    customInp.value = preserveVal;
  } else if (items.length) {
    assetSel.value = items[0].value;
    customInp.style.display = 'none';
    customInp.value = '';
  } else {
    assetSel.value = '__CUSTOM__';
    customInp.style.display = '';
  }
  updateDebtPreview();
}

function setDebtLoanKindUI(kind) {
  const val = kind === 'collateral' ? 'collateral' : 'credit';
  const valEl = document.getElementById('debtLoanKindVal');
  if (valEl) valEl.value = val;
  document.querySelectorAll('#debtLoanKindSeg .repay-seg-btn').forEach(b => b.classList.toggle('active', b.dataset.loanKind === val));
  const colWrap = document.getElementById('debtCollateralWrap');
  if (colWrap) colWrap.style.display = val === 'collateral' ? '' : 'none';
  if (val === 'collateral') refreshDebtCollateralAssets();
  updateDebtPreview();
}

function setDebtRepayModeUI(mode) {
  const val = mode === 'early' ? 'early' : 'maturity';
  const valEl = document.getElementById('debtRepayModeVal');
  if (valEl) valEl.value = val;
  document.querySelectorAll('#debtRepayModeSeg .repay-seg-btn').forEach(b => b.classList.toggle('active', b.dataset.repayMode === val));
  updateDebtPreview();
}

function refreshDebtRepayTargets(preserveId = null) {
  const sel = document.getElementById('debtRepayTargetSelect');
  if (!sel) return;
  const activeLoans = (state.debtTransactions || []).filter(tx => {
    if ((tx.action || 'start') !== 'start') return false;
    const rem = tx._remainingBalance !== undefined ? Number(tx._remainingBalance) : (Number(tx.amount) || 0);
    return rem > 0 || (preserveId && tx.id === preserveId);
  });
  if (!activeLoans.length) {
    sel.innerHTML = `<option value="">상환 가능한 보유 부채가 없습니다</option>`;
    return;
  }
  const prev = preserveId !== null ? preserveId : sel.value;
  sel.innerHTML = activeLoans.map(tx => {
    const rem = tx._remainingBalance !== undefined ? Number(tx._remainingBalance) : (Number(tx.amount) || 0);
    const label = `${tx.category} · ${tx.bank || ''} ${tx.account || tx.propertyName || ''} (잔액 ${fmtCompact(rem)}원)`;
    return `<option value="${tx.id}" data-cat="${tx.category}" data-bank="${tx.bank || ''}" data-acct="${tx.account || ''}" data-rem="${rem}" data-cumint="${tx._cumulativeInterest || 0}">${label}</option>`;
  }).join('');
  if (prev && activeLoans.some(t => t.id === prev)) sel.value = prev;
  syncSelectedRepayTargetInfo();
}

function syncSelectedRepayTargetInfo() {
  const sel = document.getElementById('debtRepayTargetSelect');
  if (!sel || document.getElementById('debtActionType').value !== 'repay') return;
  const opt = sel.options[sel.selectedIndex];
  if (!opt || !opt.value) return;
  const catSel = document.getElementById('debtCatSelect');
  if (catSel && opt.dataset.cat && Array.from(catSel.options).some(o => o.value === opt.dataset.cat)) {
    catSel.value = opt.dataset.cat;
  }
  const bankSel = document.getElementById('debtBankSelect');
  if (bankSel && opt.dataset.bank && Array.from(bankSel.options).some(o => o.value === opt.dataset.bank)) {
    bankSel.value = opt.dataset.bank;
    syncDebtAcctDropdown(opt.dataset.acct || null);
  }
  updateDebtPreview();
}


function setDebtActionUI(action) {
  const act = action === 'repay' ? 'repay' : 'start';
  document.getElementById('debtActionType').value = act;
  document.querySelectorAll('#debtActionSeg .action-seg-btn').forEach(b => b.classList.toggle('active', b.dataset.debtAction === act));

  const isRepay = act === 'repay';
  const isRentDep = (document.getElementById('debtCatSelect') && document.getElementById('debtCatSelect').value) === '임대보증금';
  document.getElementById('debtStartDateLabel').textContent = isRepay ? '상환날짜' : '시작날짜';
  document.getElementById('debtEndDateField').style.display = isRepay ? 'none' : '';
  document.getElementById('debtRateRepayRow').style.display = isRepay ? 'none' : '';
  const isCL = !isRepay && (document.getElementById('debtRepayType') && document.getElementById('debtRepayType').value) === 'credit_line';
  const clWrap = document.getElementById('debtCreditLimitWrap');
  if (clWrap) clWrap.style.display = isCL ? '' : 'none';
  document.getElementById('debtAmountLabel').textContent = isRepay ? '상환 금액 (원)' : (isCL ? '인출/사용 금액 (원 · 사용액만 부채 반영)' : '부채 금액 (원)');
  const loanKindBox = document.getElementById('debtLoanKindBox');
  if (loanKindBox) loanKindBox.style.display = (!isRepay && !isRentDep) ? '' : 'none';
  const repayTargetBox = document.getElementById('debtRepayTargetBox');
  if (repayTargetBox) {
    repayTargetBox.style.display = isRepay ? '' : 'none';
    if (isRepay) refreshDebtRepayTargets();
  }

  const submitBtn = document.getElementById('debtSubmitBtn');
  if (!editingDebtTxId) {
    submitBtn.textContent = isRepay ? '상환 저장하기' : '부채 저장하기';
    submitBtn.style.background = isRepay ? 'var(--col-income)' : 'var(--col-debt)';
    submitBtn.style.borderColor = isRepay ? 'var(--col-income)' : 'var(--col-debt)';
  }
  updateDebtPreview();
}

function refreshDebtPropertyDropdown(preserveProp = null) {
  const sel = document.getElementById('debtPropertySelect');
  if (!sel) return;
  const props = getRealEstateProperties();
  if (!props.length) {
    sel.innerHTML = `<option value="">등록된 부동산 물건 없음</option>`;
    return;
  }
  const prev = preserveProp !== null ? preserveProp : sel.value;
  sel.innerHTML = props.map(p => `<option value="${p.name}" data-deposit="${p.deposit || 0}">${p.name} (보증금 ${fmtCompact(p.deposit || 0)})</option>`).join('');
  if (prev && props.some(p => p.name === prev)) sel.value = prev;
}

function refreshDebtFormDropdowns(preset = null) {
  const catSel = document.getElementById('debtCatSelect');
  const cats = getDebtCategoryList();
  const targetCat = (preset && preset.category) || catSel.value || cats[0] || '__NEW__';
  catSel.innerHTML = cats.map(c => `<option value="${c}">${c}</option>`).join('') + `<option value="__NEW__">+ 신규 부채종류 입력</option>`;
  if (cats.includes(targetCat) || targetCat === '__NEW__') catSel.value = targetCat;

  refreshDebtPropertyDropdown(preset ? preset.propertyName : null);
  syncDebtCategoryMode(false);

  const bankSel = document.getElementById('debtBankSelect');
  const acctMap = getDebtAccountsMap();
  const banks = [...acctMap.keys()];
  const targetBank = (preset && preset.bank) || bankSel.value || banks[0] || '';
  bankSel.innerHTML = banks.map(b => `<option value="${b}">${b}</option>`).join('');
  if (banks.includes(targetBank)) bankSel.value = targetBank;
  syncDebtAcctDropdown(preset ? preset.account : null);
}

function syncDebtCategoryMode(autoApplyDefaults = true) {
  const catVal = document.getElementById('debtCatSelect').value;
  const isNew = catVal === '__NEW__';
  const isRentDeposit = catVal === '임대보증금';
  const isRepay = document.getElementById('debtActionType').value === 'repay';

  const newInp = document.getElementById('debtNewCatInput');
  newInp.style.display = isNew ? '' : 'none';
  if (!isNew) newInp.value = '';

  const propWrap = document.getElementById('debtPropertyWrap');
  propWrap.style.display = isRentDeposit ? '' : 'none';
  const loanKindBox = document.getElementById('debtLoanKindBox');
  if (loanKindBox) loanKindBox.style.display = (!isRepay && !isRentDeposit) ? '' : 'none';

  const rateLabel = document.getElementById('debtRateLabel');
  const creditorInp = document.getElementById('creditorInput');

  if (isRentDeposit) {
    rateLabel.textContent = '전월세전환율 (연 %)';
    creditorInp.placeholder = '임차인 성명 입력 (선택)';
    refreshDebtPropertyDropdown();
    if (autoApplyDefaults && !isRepay) {
      const convRate = Number(state.rentConversionRate) || 4.5;
      setCommaVal('debtRateInput', convRate, true);
      setDebtRepayUI('bullet');
      const propSel = document.getElementById('debtPropertySelect');
      const opt = propSel.options[propSel.selectedIndex];
      const dep = opt ? Number(opt.dataset.deposit || 0) : 0;
      if (dep > 0 && !parseNum(document.getElementById('debtAmountInput').value)) {
        setCommaVal('debtAmountInput', dep, false);
      }
    }
  } else {
    rateLabel.textContent = '이율 (연 %)';
    creditorInp.placeholder = '채권자 입력 (예: 신한은행, 홍길동)';
  }
  updateDebtPreview();
}

function syncDebtAcctDropdown(preserveAcct = null) {
  const bank = document.getElementById('debtBankSelect').value;
  const acctSel = document.getElementById('debtAcctSelect');
  const customInp = document.getElementById('debtCustomAcctInput');
  const acctMap = getDebtAccountsMap();
  const list = acctMap.has(bank) ? [...acctMap.get(bank)] : ['기본 계좌'];

  acctSel.innerHTML = list.map(a => `<option value="${a}">${a}</option>`).join('') + `<option value="__CUSTOM__">직접입력</option>`;
  if (preserveAcct && list.includes(preserveAcct)) {
    acctSel.value = preserveAcct;
    customInp.style.display = 'none';
    customInp.value = '';
  } else if (preserveAcct && preserveAcct !== '__CUSTOM__') {
    acctSel.value = '__CUSTOM__';
    customInp.style.display = '';
    customInp.value = preserveAcct;
  } else {
    acctSel.value = list[0];
    customInp.style.display = 'none';
    customInp.value = '';
  }
  updateDebtPreview();
}

function setDebtRepayUI(repayType) {
  document.getElementById('debtRepayType').value = repayType;
  document.querySelectorAll('#debtRepaySeg .repay-seg-btn').forEach(b => b.classList.toggle('active', b.dataset.repay === repayType));
  const isStart = (document.getElementById('debtActionType') && document.getElementById('debtActionType').value) !== 'repay';
  const isCreditLine = isStart && repayType === 'credit_line';
  const limWrap = document.getElementById('debtCreditLimitWrap');
  if (limWrap) limWrap.style.display = isCreditLine ? '' : 'none';
  const amtLbl = document.getElementById('debtAmountLabel');
  const amtInp = document.getElementById('debtAmountInput');
  if (amtLbl && isStart) {
    amtLbl.textContent = isCreditLine ? '인출/사용 금액 (원 · 0원 가능, 사용액만 부채 반영)' : '부채 금액 (원)';
  }
  if (amtInp) {
    amtInp.placeholder = isCreditLine ? '0 (미사용 시 0원 입력 가능)' : '0';
  }
  updateDebtPreview();
}

function calcMonthsBetween(startIso, endIso) {
  if (!startIso || !endIso) return 12;
  const [sy, sm] = startIso.split('-').map(Number);
  const [ey, em] = endIso.split('-').map(Number);
  return Math.max(1, (ey - sy) * 12 + (em - sm));
}

function updateDebtPreview() {
  const box = document.getElementById('debtPreviewBox');
  if (!box) return;
  const action = document.getElementById('debtActionType').value || 'start';
  const catVal = document.getElementById('debtCatSelect').value;
  const isRentDeposit = catVal === '임대보증금';
  const amt = parseNum(document.getElementById('debtAmountInput').value) || 0;
  const bank = document.getElementById('debtBankSelect').value || '';

  if (action === 'repay') {
    const rSel = document.getElementById('debtRepayTargetSelect');
    const rOpt = rSel && rSel.options[rSel.selectedIndex];
    const remBefore = (rOpt && Number(rOpt.dataset.rem)) || 0;
    const cumInt = (rOpt && Number(rOpt.dataset.cumint)) || 0;
    const remAfter = Math.max(0, remBefore - amt);
    const rMode = (document.getElementById('debtRepayModeVal') && document.getElementById('debtRepayModeVal').value) === 'early' ? '조기상환' : '만기상환';
    const doneNote = remBefore > 0 && remAfter === 0 ? ' · <strong style="color:var(--col-income);">상환완료</strong>' : (remBefore > 0 ? ` · 잔여 ${fmtNum(remAfter)}원` : '');
    const intNote = cumInt > 0 ? ` · 누적 총이자 ${fmtNum(cumInt)}원` : '';
    box.style.borderLeftColor = 'var(--col-income)';
    box.innerHTML = `
      <span>${rMode}액: <strong style="color:var(--col-income);">-${fmtNum(amt)}원</strong>${doneNote}</span>
      <span>${catVal === '__NEW__' ? '신규 부채' : catVal} · ${bank}${intNote}</span>
    `;
    return;
  }

  box.style.borderLeftColor = 'var(--col-debt)';
  const rate = parseNum(document.getElementById('debtRateInput').value) || 0;
  const repayType = document.getElementById('debtRepayType').value || 'bullet';
  const startIso = document.getElementById('debtStartDateVal').value || getTodayISO();
  const endIso = document.getElementById('debtEndDateVal').value || getOneYearLaterISO(startIso);
  const months = calcMonthsBetween(startIso, endIso);
  const contractDay = Number((startIso || '').split('-')[2]) || 1;

  if (isRentDeposit) {
    const monthlyVirt = Math.round(amt * (rate / 100) / 12);
    const propName = document.getElementById('debtPropertySelect').value || '임대 물건';
    box.innerHTML = `
      <span>보증금: <strong style="color:var(--col-debt);">+${fmtNum(amt)}원</strong> (${propName} · 전환율 ${rate.toFixed(2)}%)</span>
      <span>매월 ${contractDay}일 가상 임대수익: <strong style="color:var(--col-purple);">+${fmtNum(monthlyVirt)}원</strong> (장부상 수익)</span>
    `;
    return;
  }

  const monthlyRate = (rate / 100) / 12;
  let monthlyPayment = 0;
  let payLabel = '';
  if (repayType === 'bullet') {
    monthlyPayment = Math.round(amt * monthlyRate);
    payLabel = `월 이자 약 <strong style="color:var(--col-debt);">${fmtNum(monthlyPayment)}원</strong> (만기일시 · ${months}개월)`;
  } else if (repayType === 'credit_line') {
    const cLim = parseNum(document.getElementById('debtCreditLimitInput') && document.getElementById('debtCreditLimitInput').value) || 0;
    const usePct = cLim > 0 ? ((amt / cLim) * 100).toFixed(1) : '';
    const limNote = cLim > 0 ? ` · 한도 ${fmtCompact(cLim)} (${usePct}%)` : '';
    monthlyPayment = Math.round(amt * monthlyRate);
    payLabel = `사용잔액 월 이자 <strong style="color:var(--col-debt);">${fmtNum(monthlyPayment)}원</strong>${limNote}`;
  } else if (repayType === 'principal') {
    const monPrin = months > 0 ? Math.round(amt / months) : 0;
    const firstInt = Math.round(amt * monthlyRate);
    monthlyPayment = monPrin + firstInt;
    payLabel = `첫달 원리금 <strong style="color:var(--col-debt);">${fmtNum(monthlyPayment)}원</strong> (원금 ${fmtCompact(monPrin)} + 이자 ${fmtCompact(firstInt)} · ${months}개월)`;
  } else {
    if (monthlyRate > 0) {
      const pow = Math.pow(1 + monthlyRate, months);
      monthlyPayment = Math.round(amt * (monthlyRate * pow) / (pow - 1));
    } else {
      monthlyPayment = months > 0 ? Math.round(amt / months) : 0;
    }
    payLabel = `월 원리금 약 <strong style="color:var(--col-debt);">${fmtNum(monthlyPayment)}원</strong> (원리금균등 · ${months}개월)`;
  }

  box.innerHTML = `
    <span>부채금액: <strong style="color:var(--col-debt);">+${fmtNum(amt)}원</strong> (연 ${rate.toFixed(2)}%)</span>
    <span>${payLabel} · ${bank}</span>
  `;
}

function applyDebtTransactionDelta(tx, sign) {
  const txYM = (tx.startDate || '').slice(0, 7) || ymKey(state.currentYear, state.currentMonth);
  const curYM = ymKey(state.currentYear, state.currentMonth);
  const actionDir = (tx.action || 'start') === 'repay' ? -1 : 1;
  const amt = (Number(tx.amount) || 0) * actionDir * sign;

  let cat = (state.categories.debt || []).find(c => c.name === tx.category);
  if (!cat && sign > 0) {
    cat = {
      id: `debt_${Date.now()}`,
      name: tx.category,
      ref: 0,
      history: {},
      subcategories: [],
      reason: tx.memo || '신규 등록된 부채 항목입니다.'
    };
    state.categories.debt.push(cat);
  }
  if (cat) {
    cat.history = cat.history || {};
    // 부채는 보유 잔액(Stock)이므로 시작월(txYM) 이후 월들에만 반영 (미래 계약분은 현재 월에 합산하지 않음)
    const targetKeys = new Set(Object.keys(cat.history).filter(k => k >= txYM));
    targetKeys.add(txYM);
    if (curYM >= txYM) targetKeys.add(curYM);
    getLastNMonths(state.currentYear, state.currentMonth, 6).forEach(mo => {
      if (mo.key >= txYM) targetKeys.add(mo.key);
    });

    const baseSnap = {};
    targetKeys.forEach(k => {
      const [ky, km] = k.split('-').map(Number);
      baseSnap[k] = getCatValue(cat, ky, km);
    });
    targetKeys.forEach(k => {
      cat.history[k] = Math.max(0, baseSnap[k] + amt);
    });
    if (sign > 0 && tx.memo && curYM >= txYM) cat.reason = tx.memo;
  }
}

function resetDebtEditMode() {
  editingDebtTxId = null;
  document.getElementById('debtEditBanner').style.display = 'none';
  document.getElementById('debtCancelEditBtn').style.display = 'none';
  const todayIso = getTodayISO();
  setDebtStartDateValue(todayIso);
  setDebtEndDateValue(getOneYearLaterISO(todayIso));
  syncUserDropdowns({ debtor: (state.users && state.users[0] && state.users[0].name) || '본인' });
  document.getElementById('creditorInput').value = '';
  document.getElementById('debtNewCatInput').value = '';
  document.getElementById('debtCustomAcctInput').value = '';
  document.getElementById('debtAmountInput').value = '';
  if (document.getElementById('debtCreditLimitInput')) document.getElementById('debtCreditLimitInput').value = '';
  document.getElementById('debtRateInput').value = '';
  document.getElementById('debtMemoInput').value = '';
  setDebtActionUI('start');
  setDebtRepayUI('bullet');
  refreshDebtFormDropdowns();
  syncDebtCategoryMode(true);
  updateDebtPreview();
  renderDebtRecentLogs();
  const dForm = document.getElementById('debtEntryForm');
  if (dForm) dForm.scrollIntoView({ behavior: 'smooth', block: 'start' });
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function populateDebtFormFromTx(tx, isEdit) {
  editingDebtTxId = isEdit ? tx.id : null;
  document.getElementById('debtEditBanner').style.display = isEdit ? 'flex' : 'none';
  document.getElementById('debtCancelEditBtn').style.display = isEdit ? '' : 'none';
  setDebtActionUI(tx.action || 'start');
  if (isEdit) document.getElementById('debtSubmitBtn').textContent = '수정 저장';

  setDebtStartDateValue(isEdit ? (tx.startDate || getTodayISO()) : getTodayISO());
  setDebtEndDateValue(isEdit ? (tx.endDate || getOneYearLaterISO(tx.startDate)) : getOneYearLaterISO(getTodayISO()));
  syncUserDropdowns({ debtor: tx.debtor || (state.users[0] && state.users[0].name) || '본인' });
  document.getElementById('creditorInput').value = tx.creditor || '';
  refreshDebtFormDropdowns({ category: tx.category, propertyName: tx.propertyName || '', bank: tx.bank, account: tx.account });
  setCommaVal('debtAmountInput', (tx.amount === 0 && tx.repayType === 'credit_line') ? '0' : (tx.amount || ''), false);
  setCommaVal('debtCreditLimitInput', tx.creditLimit || '', false);
  setCommaVal('debtRateInput', tx.rate ?? '', true);
  setDebtRepayUI(tx.repayType || 'bullet');
  document.getElementById('debtMemoInput').value = tx.memo || '';
  updateDebtPreview();
  renderDebtRecentLogs();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function syncDebtFilterDropdowns() {
  const catSel = document.getElementById('debtFilterCat');
  const bankSel = document.getElementById('debtFilterBank');
  if (!catSel || !bankSel) return;

  const prevCat = catSel.value || 'ALL';
  const prevBank = bankSel.value || 'ALL';

  const cats = [...new Set([...getDebtCategoryList(), ...(state.debtTransactions || []).map(t => t.category)])];
  catSel.innerHTML = `<option value="ALL">전체 부채종류</option>` + cats.map(c => `<option value="${c}">${c}</option>`).join('');
  if (cats.includes(prevCat)) catSel.value = prevCat;

  const banks = [...new Set([...getDebtAccountsMap().keys(), ...(state.debtTransactions || []).map(t => t.bank)])];
  bankSel.innerHTML = `<option value="ALL">전체 금융사</option>` + banks.map(b => `<option value="${b}">${b}</option>`).join('');
  if (banks.includes(prevBank)) bankSel.value = prevBank;
}

function renderDebtRecentLogs() {
  const el = document.getElementById('debtRecentLogs');
  if (!el) return;
  if (typeof syncRecentLogBoxDOM === 'function' && !syncRecentLogBoxDOM('debt')) {
    const summaryEl = document.getElementById('debtFilterSummary');
    if (summaryEl) summaryEl.textContent = `총 ${(state.debtTransactions || []).length}건`;
    if (el.innerHTML) el.innerHTML = '';
    return;
  }
  syncDebtFilterDropdowns();

  const fAction = (document.getElementById('debtFilterAction') && document.getElementById('debtFilterAction').value) || 'ALL';
  const fCat = document.getElementById('debtFilterCat').value || 'ALL';
  const fBank = document.getElementById('debtFilterBank').value || 'ALL';
  const fRepay = document.getElementById('debtFilterRepay').value || 'ALL';
  const hasFilter = fAction !== 'ALL' || fCat !== 'ALL' || fBank !== 'ALL' || fRepay !== 'ALL';
  document.getElementById('debtFilterResetBtn').style.display = hasFilter ? '' : 'none';

  let list = (state.debtTransactions || []).slice();
  if (fAction !== 'ALL') list = list.filter(tx => (tx.action || 'start') === fAction);
  if (fCat !== 'ALL') list = list.filter(tx => tx.category === fCat);
  if (fBank !== 'ALL') list = list.filter(tx => tx.bank === fBank);
  if (fRepay !== 'ALL') list = list.filter(tx => tx.repayType === fRepay);

  list.sort((a, b) => (a.startDate !== b.startDate ? (b.startDate || '').localeCompare(a.startDate || '') : (b.createdAt || 0) - (a.createdAt || 0)));

  const netSum = list.reduce((s, t) => s + ((t.action || 'start') === 'repay' ? -1 : 1) * (Number(t.amount) || 0), 0);
  const summaryEl = document.getElementById('debtFilterSummary');
  if (summaryEl) summaryEl.textContent = `${list.length}건 · 순합계 ${fmtNum(netSum)}원`;

  if (!list.length) {
    el.innerHTML = '<div style="color:var(--text-muted); font-size:12.5px; padding:12px 4px; text-align:center;">조건에 맞는 부채 내역이 없습니다.</div>';
    return;
  }

  const logSt = typeof getRecentLogPanelState === 'function' ? getRecentLogPanelState('debt') : { limit: 20 };
  const visibleList = list.slice(0, logSt.limit);
  el.innerHTML = visibleList.map(tx => {
    const act = tx.action || 'start';
    const isRepay = act === 'repay';
    const isRent = tx.category === '임대보증금';
    const virtAmt = (!isRepay && isRent) ? Math.round((Number(tx.amount) || 0) * ((Number(tx.rate) || 0) / 100) / 12) : 0;
    const propTag = tx.propertyName ? ` · ${tx.propertyName}` : '';
    const virtNote = virtAmt > 0 ? ` · 월 가상수익 +${fmtNum(virtAmt)}원` : '';
    const dateStr = isRepay ? tx.startDate : `${tx.startDate} ~ ${tx.endDate}`;
    const ratePart = isRepay ? '' : ` | ${isRent ? '전환율' : '연'} ${Number(tx.rate || 0).toFixed(2)}% · ${REPAY_LABELS[tx.repayType] || '만기일시'}`;
    const isFullyDone = !isRepay && !!tx._isFullyRepaid;
    const loanKindBadge = (!isRepay && !isRent && tx.loanKind)
      ? `<span class="cat-mgr-count">${tx.loanKind === 'collateral' ? `담보(${tx.collateralAsset || tx.collateralType || '자산'})` : '신용'}</span>`
      : '';
    const repayModeBadge = (isRepay && tx.repayMode)
      ? `<span class="cat-mgr-count" style="color:var(--col-income); border-color:var(--col-income);">${tx.repayMode === 'early' ? '조기상환' : '만기상환'}</span>`
      : '';
    const doneBadge = isFullyDone ? `<span class="disposed-pill matured">상환완료</span>` : '';
    const remBal = (!isRepay && tx._remainingBalance !== undefined) ? Number(tx._remainingBalance) : (Number(tx.amount) || 0);
    const remNote = (!isRepay && !isRent && !isFullyDone && remBal !== (Number(tx.amount) || 0))
      ? ` · 현재잔액 <strong>${fmtNum(remBal)}원</strong>`
      : '';
    const clLimNote = (!isRepay && tx.repayType === 'credit_line' && Number(tx.creditLimit) > 0)
      ? ` · 한도 ${fmtCompact(tx.creditLimit)} (${((remBal / Number(tx.creditLimit)) * 100).toFixed(0)}%)`
      : '';
    const cumIntNote = (!isRepay && !isRent && (Number(tx._cumulativeInterest) || 0) > 0)
      ? ` · 누적총이자 <strong style="color:var(--col-debt);">${fmtNum(tx._cumulativeInterest)}원</strong>`
      : '';
    return `
      <div class="log-row-item ${editingDebtTxId === tx.id ? 'editing-row' : ''}" style="${isFullyDone ? 'opacity:0.62;' : ''}" data-edit-debttx="${tx.id}">
        <div class="log-left">
          <div class="log-top-line">
            <span class="tx-badge" style="background:${isRepay ? 'var(--col-income)' : 'var(--col-debt)'};">${DEBT_ACTION_LABELS[act]}</span>
            <span class="tx-badge" style="background:var(--col-slate);">${tx.category}</span>${loanKindBadge}${repayModeBadge}${doneBadge}
            <span style="font-size:11px; color:var(--text-muted); font-weight:700;">${dateStr}</span>${((tx.startDate || '').slice(0, 7) > ymKey(state.currentYear, state.currentMonth)) ? '<span class="future-pill">예정</span>' : ''}
            <strong>${tx.propertyName || tx.creditor || tx.bank}</strong>
            <span style="font-size:11px; color:var(--text-muted);">(${tx.debtor})</span>
          </div>
          <div class="log-sub-line">
            ${tx.bank} · ${tx.account}${propTag}${ratePart}${remNote}${clLimNote}${cumIntNote}${virtNote}${tx.memo ? ` | ${tx.memo}` : ''}
          </div>
        </div>
        <div class="log-right">
          <div class="log-amount" style="color:${isRepay ? 'var(--col-income)' : ((Number(tx.amount) || 0) === 0 ? 'var(--text-muted)' : 'var(--col-debt)')};">${(Number(tx.amount) || 0) === 0 ? '0원' : `${isRepay ? '-' : '+'}${fmtNum(tx.amount)}원`}</div>
          <button type="button" class="btn-copy" data-copy-debttx="${tx.id}">복사</button>
          <button type="button" class="btn-danger" data-del-debttx="${tx.id}">삭제</button>
        </div>
      </div>
    `;
  }).join('') + (typeof buildLoadMoreFooterHtml === 'function' ? buildLoadMoreFooterHtml('debt', visibleList.length, list.length) : '');

  if (typeof bindLoadMoreButton === 'function') bindLoadMoreButton(el, 'debt', renderDebtRecentLogs);
  el.querySelectorAll('[data-edit-debttx]').forEach(row => {
    row.addEventListener('click', () => {
      const tx = (state.debtTransactions || []).find(t => t.id === row.dataset.editDebttx);
      if (tx) populateDebtFormFromTx(tx, true);
    });
  });

  el.querySelectorAll('[data-copy-debttx]').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      const tx = (state.debtTransactions || []).find(t => t.id === btn.dataset.copyDebttx);
      if (tx) {
        populateDebtFormFromTx(tx, false);
        showToast('부채 내역이 입력폼에 복사되었습니다. 수정 후 저장하세요.');
      }
    });
  });

  el.querySelectorAll('[data-del-debttx]').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      const id = btn.dataset.delDebttx;
      const tx = (state.debtTransactions || []).find(t => t.id === id);
      if (tx) applyDebtTransactionDelta(tx, -1);
      state.debtTransactions = state.debtTransactions.filter(t => t.id !== id);
      if (editingDebtTxId === id) resetDebtEditMode();
      recomputeAllDerivedLedgers();
      saveState();
      renderAll();
      showToast('부채 내역이 삭제되었습니다.');
    });
  });
}

// Bind Debt Events
document.querySelectorAll('#debtActionSeg .action-seg-btn').forEach(btn => {
  btn.addEventListener('click', () => setDebtActionUI(btn.dataset.debtAction));
});
document.getElementById('debtCatSelect').addEventListener('change', () => syncDebtCategoryMode(true));
document.getElementById('debtPropertySelect').addEventListener('change', e => {
  const opt = e.target.options[e.target.selectedIndex];
  const dep = opt ? Number(opt.dataset.deposit || 0) : 0;
  if (dep > 0) setCommaVal('debtAmountInput', dep, false);
  updateDebtPreview();
});
document.getElementById('debtBankSelect').addEventListener('change', () => syncDebtAcctDropdown());
function autoApplyDebtClassFromAccount() {
  const bank = document.getElementById('debtBankSelect').value;
  const acct = document.getElementById('debtAcctSelect').value;
  if (!bank || !acct || acct === '__CUSTOM__') return;
  const found = findAccountClassification(bank, acct);
  if (found && found.cls && found.cls.section === 'debt') {
    const catSel = document.getElementById('debtCatSelect');
    if (Array.from(catSel.options).some(o => o.value === found.cls.catName) && catSel.value !== found.cls.catName) {
      catSel.value = found.cls.catName;
      syncDebtCategoryMode(true);
      showToast(`상품 해시태그(${found.cls.matchedTag})로 '${found.cls.catName}' 자동 분류됨`);
    }
  }
}

document.getElementById('debtAcctSelect').addEventListener('change', e => {
  const customInp = document.getElementById('debtCustomAcctInput');
  customInp.style.display = e.target.value === '__CUSTOM__' ? '' : 'none';
  if (e.target.value === '__CUSTOM__') customInp.focus();
  else autoApplyDebtClassFromAccount();
  updateDebtPreview();
});
document.querySelectorAll('#debtRepaySeg .repay-seg-btn').forEach(btn => {
  btn.addEventListener('click', () => setDebtRepayUI(btn.dataset.repay));
});
document.querySelectorAll('#debtLoanKindSeg .repay-seg-btn').forEach(btn => {
  btn.addEventListener('click', () => setDebtLoanKindUI(btn.dataset.loanKind));
});
document.querySelectorAll('#debtRepayModeSeg .repay-seg-btn').forEach(btn => {
  btn.addEventListener('click', () => setDebtRepayModeUI(btn.dataset.repayMode));
});
const debtColTypeEl = document.getElementById('debtCollateralTypeSelect');
if (debtColTypeEl) debtColTypeEl.addEventListener('change', () => refreshDebtCollateralAssets());
const debtColAssetEl = document.getElementById('debtCollateralAssetSelect');
if (debtColAssetEl) {
  debtColAssetEl.addEventListener('change', e => {
    const customInp = document.getElementById('debtCollateralCustomInput');
    if (customInp) {
      customInp.style.display = e.target.value === '__CUSTOM__' ? '' : 'none';
      if (e.target.value === '__CUSTOM__') customInp.focus();
    }
    updateDebtPreview();
  });
}
const debtRepayTargetEl = document.getElementById('debtRepayTargetSelect');
if (debtRepayTargetEl) debtRepayTargetEl.addEventListener('change', syncSelectedRepayTargetInfo);
document.getElementById('debtAmountInput').addEventListener('input', updateDebtPreview);
document.getElementById('debtRateInput').addEventListener('input', updateDebtPreview);
const debtClInp = document.getElementById('debtCreditLimitInput');
if (debtClInp) debtClInp.addEventListener('input', updateDebtPreview);
document.querySelectorAll('.debt-quick-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    const inp = document.getElementById('debtAmountInput');
    setCommaVal(inp, parseNum(inp.value) + (Number(btn.dataset.debtAdd) || 0), false);
    updateDebtPreview();
  });
});
document.getElementById('debtCancelEditBtn').addEventListener('click', resetDebtEditMode);
document.getElementById('debtCancelEditTopBtn').addEventListener('click', resetDebtEditMode);

document.getElementById('debtFilterAction').addEventListener('change', renderDebtRecentLogs);
document.getElementById('debtFilterCat').addEventListener('change', renderDebtRecentLogs);
document.getElementById('debtFilterBank').addEventListener('change', renderDebtRecentLogs);
document.getElementById('debtFilterRepay').addEventListener('change', renderDebtRecentLogs);
document.getElementById('debtFilterResetBtn').addEventListener('click', () => {
  document.getElementById('debtFilterAction').value = 'ALL';
  document.getElementById('debtFilterCat').value = 'ALL';
  document.getElementById('debtFilterBank').value = 'ALL';
  document.getElementById('debtFilterRepay').value = 'ALL';
  renderDebtRecentLogs();
});

document.getElementById('debtEntryForm').addEventListener('submit', e => {
  e.preventDefault();
  const action = document.getElementById('debtActionType').value || 'start';
  const repayTypeCur = action === 'repay' ? '' : (document.getElementById('debtRepayType').value || 'bullet');
  const isCreditLineStart = action === 'start' && repayTypeCur === 'credit_line';
  const rawAmtStr = String(document.getElementById('debtAmountInput').value || '').trim();
  const amt = rawAmtStr === '' ? 0 : (parseNum(rawAmtStr) || 0);
  if (isCreditLineStart) {
    if (amt < 0 || !Number.isFinite(amt)) { showToast('올바른 사용 금액을 입력하세요.'); return; }
  } else {
    if (!(amt > 0)) { showToast('금액을 입력하세요.'); return; }
  }
  const catSelVal = document.getElementById('debtCatSelect').value;
  const category = catSelVal === '__NEW__' ? document.getElementById('debtNewCatInput').value.trim() : catSelVal;
  if (!category) { showToast('신규 부채종류명을 입력하세요.'); return; }

  const isRentDeposit = category === '임대보증금';
  const propertyName = isRentDeposit ? (document.getElementById('debtPropertySelect').value || '') : '';
  const bank = document.getElementById('debtBankSelect').value;
  const acctSelVal = document.getElementById('debtAcctSelect').value;
  const account = acctSelVal === '__CUSTOM__' ? (document.getElementById('debtCustomAcctInput').value.trim() || '직접입력') : acctSelVal;

  const loanKind = (action === 'start' && !isRentDeposit)
    ? ((document.getElementById('debtLoanKindVal') && document.getElementById('debtLoanKindVal').value) || 'credit')
    : '';
  const colType = (loanKind === 'collateral' && document.getElementById('debtCollateralTypeSelect'))
    ? document.getElementById('debtCollateralTypeSelect').value
    : '';
  const colSelVal = (loanKind === 'collateral' && document.getElementById('debtCollateralAssetSelect'))
    ? document.getElementById('debtCollateralAssetSelect').value
    : '';
  const colAsset = loanKind === 'collateral'
    ? (colSelVal === '__CUSTOM__' ? ((document.getElementById('debtCollateralCustomInput') && document.getElementById('debtCollateralCustomInput').value.trim()) || colType) : colSelVal)
    : '';
  const targetDebtId = (action === 'repay' && document.getElementById('debtRepayTargetSelect'))
    ? (document.getElementById('debtRepayTargetSelect').value || '')
    : '';
  const repayMode = (action === 'repay' && document.getElementById('debtRepayModeVal'))
    ? (document.getElementById('debtRepayModeVal').value || 'maturity')
    : '';

  const txObj = {
    id: editingDebtTxId || `dtx_${Date.now()}`,
    action,
    startDate: document.getElementById('debtStartDateVal').value || getTodayISO(),
    endDate: action === 'repay' ? '' : (document.getElementById('debtEndDateVal').value || getOneYearLaterISO(getTodayISO())),
    debtor: document.getElementById('debtorSelect').value,
    creditor: document.getElementById('creditorInput').value.trim(),
    category,
    propertyName,
    bank,
    account,
    amount: amt,
    rate: action === 'repay' ? 0 : (parseNum(document.getElementById('debtRateInput').value) || 0),
    repayType: action === 'repay' ? '' : (document.getElementById('debtRepayType').value || 'bullet'),
    creditLimit: (action === 'start' && (document.getElementById('debtRepayType').value === 'credit_line')) ? (parseNum(document.getElementById('debtCreditLimitInput') && document.getElementById('debtCreditLimitInput').value) || 0) : 0,
    loanKind,
    collateralType: colType,
    collateralAsset: colAsset,
    targetDebtId,
    repayMode,
    memo: document.getElementById('debtMemoInput').value.trim(),
    createdAt: Date.now()
  };

  if (editingDebtTxId) {
    const idx = state.debtTransactions.findIndex(t => t.id === editingDebtTxId);
    if (idx >= 0) {
      applyDebtTransactionDelta(state.debtTransactions[idx], -1);
      txObj.createdAt = state.debtTransactions[idx].createdAt || Date.now();
      state.debtTransactions[idx] = txObj;
    }
    applyDebtTransactionDelta(txObj, +1);
    showToast('부채 내역이 수정되었습니다.');
  } else {
    state.debtTransactions.push(txObj);
    applyDebtTransactionDelta(txObj, +1);
    showToast(action === 'repay' ? '부채 상환 내역이 반영되었습니다.' : (isRentDeposit ? '임대보증금 및 매월 가상 임대수익이 자동 등록되었습니다.' : '부채 내역이 저장되었습니다.'));
  }

  recomputeAllDerivedLedgers();
  saveState();
  resetDebtEditMode();
  renderAll();
});

/* ---- Dedicated Asset Input Logic (v19: 취득/매도, 거래날짜만, 증권·연금 제외) ---- */
const ASSET_ACTION_LABELS = { acquire: '취득', dispose: '처분' };

function getAssetCategoryList() {
  // 증권(ast_sec)과 연금(ast_pen)은 증권 탭에서 별도 관리하므로 제외
  return (state.categories.asset || [])
    .filter(c => c.id !== 'ast_sec' && c.id !== 'ast_pen' && !c.name.includes('증권') && !c.name.includes('연금'))
    .map(c => c.name);
}

function setAssetDateValue(iso) {
  const clean = iso || getTodayISO();
  const valEl = document.getElementById('assetDateVal');
  const dispEl = document.getElementById('assetDateDisplay');
  if (valEl) valEl.value = clean;
  if (dispEl) dispEl.textContent = formatCompactDateDisplay(clean);
}

function setAssetEndDateValue(iso, skipSync = false) {
  const valEl = document.getElementById('assetEndDateVal');
  const dispEl = document.getElementById('assetEndDateDisplay');
  if (!valEl || !dispEl) return;
  if (!iso) {
    valEl.value = '';
    dispEl.textContent = '미지정';
  } else {
    valEl.value = iso;
    dispEl.textContent = formatCompactDateDisplay(iso);
  }
  if (!skipSync) syncAssetCategoryMode(false);
}

function isDepositSavingsCategoryName(name) {
  const n = String(name || '').trim();
  if (!n) return false;
  return /예금|적금|정기예금|정기적금|청약/.test(n);
}

function getDepositAccountsMap() {
  const map = new Map();
  const addPair = (bank, acct) => {
    if (!bank || !acct) return;
    if (!map.has(bank)) map.set(bank, new Set());
    map.get(bank).add(acct);
  };
  (state.accountHierarchy || []).forEach(inst => {
    if (inst.isCardCompany) return;
    (inst.products || []).forEach(prod => {
      const cls = resolveProductClassification(prod.hashtags);
      const isDepProd = (cls && cls.section === 'asset' && isDepositSavingsCategoryName(cls.catName || cls.subName))
        || isDepositSavingsCategoryName(prod.name)
        || (Array.isArray(prod.hashtags) && prod.hashtags.some(t => isDepositSavingsCategoryName(t)));
      (prod.accounts || []).forEach(acc => {
        if (isDepProd || isDepositSavingsCategoryName(acc.name)) {
          addPair(inst.name, acc.name);
        }
      });
    });
  });
  return map.size ? map : getDebtAccountsMap();
}

function getOwnedAssetsForCategory(catName) {
  const list = [];
  const seen = new Set();
  const cutoffIso = typeof getActiveCutoffDateISO === 'function' ? getActiveCutoffDateISO() : getTodayISO();

  if (catName === '부동산') {
    const reGrp = (state.assetDetails || []).find(g => g.type === 'realestate');
    ((reGrp && reGrp.items) || []).forEach(it => {
      if (it.isDisposed) return;
      const key = `${it.name}|${it.location || ''}`;
      if (seen.has(key)) return;
      seen.add(key);
      list.push({
        key,
        id: it.sourceAssetTxId || '',
        name: it.name,
        bank: it.location || '직접입력',
        account: '직접입력',
        buyPrice: Number(it.buyPrice) || Number(it.currentValue) || 0,
        startDate: it.acqDate || '',
        category: '부동산'
      });
    });
  } else {
    // Build from non-disposed acquire transactions of this category
    const disposes = (state.assetTransactions || []).filter(t => (t.action || 'acquire') === 'dispose' && t.category === catName);
    (state.assetTransactions || []).forEach(tx => {
      if ((tx.action || 'acquire') !== 'acquire' || tx.category !== catName) return;
      if (tx.date && tx.date > cutoffIso) return;
      if (isDepositSavingsCategoryName(catName) && tx.endDate && tx.endDate <= cutoffIso) return;
      const isDisp = disposes.some(d =>
        (d.targetAssetTxId && d.targetAssetTxId === tx.id) ||
        (d.bank === tx.bank && d.account === tx.account && (d.itemName || d.category) === (tx.itemName || tx.category) && (d.date || '') >= (tx.date || ''))
      );
      if (isDisp) return;
      const nm = (tx.itemName || tx.account || tx.category || '자산').trim();
      const key = `${tx.id}`;
      if (seen.has(key)) return;
      seen.add(key);
      list.push({
        key,
        id: tx.id,
        name: nm,
        bank: tx.bank || '',
        account: tx.account || '',
        buyPrice: Number(tx.amount) || 0,
        startDate: tx.date || '',
        endDate: tx.endDate || '',
        rate: Number(tx.rate) || 0,
        category: catName
      });
    });
  }
  return list;
}

function refreshAssetDisposeTargets(preserveKey = null) {
  const sel = document.getElementById('assetDisposeTargetSelect');
  if (!sel) return;
  const catName = document.getElementById('assetCatSelect').value;
  const owned = getOwnedAssetsForCategory(catName);
  if (!owned.length) {
    sel.innerHTML = `<option value="">보유 중인 '${catName}' 자산이 없습니다</option>`;
    return;
  }
  const prev = preserveKey !== null ? preserveKey : sel.value;
  sel.innerHTML = owned.map(o => `<option value="${o.key}" data-id="${o.id}" data-name="${o.name}" data-bank="${o.bank}" data-acct="${o.account}" data-buy="${o.buyPrice}" data-start="${o.startDate}">${o.name} (${o.bank ? `${o.bank} · ` : ''}${fmtCompact(o.buyPrice)}원)</option>`).join('');
  if (prev && owned.some(o => o.key === prev)) sel.value = prev;
  syncSelectedDisposeTargetInfo();
}

function syncSelectedDisposeTargetInfo() {
  const sel = document.getElementById('assetDisposeTargetSelect');
  if (!sel || sel.style.display === 'none') return;
  const opt = sel.options[sel.selectedIndex];
  if (!opt || !opt.value) return;
  const bank = opt.dataset.bank || '';
  const acct = opt.dataset.acct || '';
  if (bank) {
    const bankSel = document.getElementById('assetBankSelect');
    if (bankSel && Array.from(bankSel.options).some(o => o.value === bank)) {
      bankSel.value = bank;
      syncAssetAcctDropdown(acct || null);
    }
  }
  updateAssetPreview();
}


function syncAssetCategoryMode(autoApplyDefaults = false, preserveEndDate = null) {
  const catSel = document.getElementById('assetCatSelect');
  const isNew = catSel && catSel.value === '__NEW__';
  const inp = document.getElementById('assetNewCatInput');
  if (inp) {
    inp.style.display = isNew ? '' : 'none';
    if (!isNew) inp.value = '';
  }

  const catName = isNew ? (inp ? inp.value.trim() : '') : (catSel ? catSel.value : '');
  const isDeposit = isDepositSavingsCategoryName(catName);
  const isDispose = (document.getElementById('assetActionType') && document.getElementById('assetActionType').value) === 'dispose';
  const endField = document.getElementById('assetEndDateField');
  const dateLabel = document.getElementById('assetDateLabel');

  if (dateLabel) dateLabel.textContent = isDeposit && !isDispose ? '가입일 (시작일)' : '거래날짜';

  const curEndVal = preserveEndDate !== null
    ? preserveEndDate
    : (document.getElementById('assetEndDateVal') ? document.getElementById('assetEndDateVal').value : '');

  if (endField) {
    const showEnd = !isDispose && (isDeposit || !!curEndVal);
    endField.style.display = showEnd ? '' : 'none';
    if (showEnd && !curEndVal && autoApplyDefaults) {
      const startIso = (document.getElementById('assetDateVal') && document.getElementById('assetDateVal').value) || getTodayISO();
      setAssetEndDateValue(getOneYearLaterISO(startIso), true);
    } else if (!showEnd && !preserveEndDate && curEndVal) {
      setAssetEndDateValue('', true);
    }
  }

  const depOptsBox = document.getElementById('assetDepositOptsBox');
  if (depOptsBox) depOptsBox.style.display = (!isDispose && isDeposit) ? '' : 'none';

  const reCostBox = document.getElementById('assetDisposeReCostBox');
  if (reCostBox) reCostBox.style.display = (isDispose && catName === '부동산') ? '' : 'none';

  const earlyBox = document.getElementById('assetEarlyCancelBox');
  if (earlyBox) earlyBox.style.display = (isDispose && isDeposit) ? '' : 'none';

  const rateWrap = document.getElementById('assetRateFieldWrap');
  const simWrap = document.getElementById('assetDisposeSimWrap');
  if (rateWrap) rateWrap.style.display = isDispose ? 'none' : '';
  if (simWrap) simWrap.style.display = isDispose ? '' : 'none';

  const nameInp = document.getElementById('assetItemNameInput');
  const dispSel = document.getElementById('assetDisposeTargetSelect');
  const nameLbl = document.getElementById('assetItemNameLabel');
  if (nameInp && dispSel) {
    nameInp.style.display = isDispose ? 'none' : '';
    dispSel.style.display = isDispose ? '' : 'none';
    if (nameLbl) nameLbl.textContent = isDispose ? '처분할 보유 자산 선택' : '자산명 / 물건명';
    if (isDispose) refreshAssetDisposeTargets();
  }

  if (autoApplyDefaults) {
    refreshAssetBankAndAcctDropdowns();
  }
  if (typeof syncAssetDepositAmountLabel === 'function') syncAssetDepositAmountLabel();
  updateAssetPreview();
}

function refreshAssetBankAndAcctDropdowns(preserveBank = null, preserveAcct = null) {
  const catSel = document.getElementById('assetCatSelect');
  const isDep = isDepositSavingsCategoryName(catSel ? catSel.value : '');
  const bankSel = document.getElementById('assetBankSelect');
  if (!bankSel) return;
  const acctMap = isDep ? getDepositAccountsMap() : getDebtAccountsMap();
  const banks = [...acctMap.keys()];
  const targetBank = preserveBank || bankSel.value || banks[0] || '';
  bankSel.innerHTML = banks.map(b => `<option value="${b}">${b}</option>`).join('');
  if (banks.includes(targetBank)) bankSel.value = targetBank;
  syncAssetAcctDropdown(preserveAcct);
}

function setAssetActionUI(action) {
  const act = action === 'dispose' ? 'dispose' : 'acquire';
  document.getElementById('assetActionType').value = act;
  document.querySelectorAll('#assetActionSeg .action-seg-btn').forEach(b => b.classList.toggle('active', b.dataset.assetAction === act));

  const isDispose = act === 'dispose';
  document.getElementById('assetAmountLabel').textContent = isDispose ? '처분 금액 (원)' : '취득 금액 (원)';
  const submitBtn = document.getElementById('assetSubmitBtn');
  if (!editingAssetTxId) {
    submitBtn.textContent = isDispose ? '처분 저장하기' : '취득 저장하기';
    submitBtn.style.background = isDispose ? 'var(--col-expense)' : 'var(--col-teal)';
    submitBtn.style.borderColor = isDispose ? 'var(--col-expense)' : 'var(--col-teal)';
  }
  syncAssetCategoryMode(false);
}

function refreshAssetFormDropdowns(preset = null) {
  const catSel = document.getElementById('assetCatSelect');
  const isDispose = (document.getElementById('assetActionType') && document.getElementById('assetActionType').value) === 'dispose';
  const cats = getAssetCategoryList();
  const targetCat = (preset && preset.category) || catSel.value || cats[0] || (isDispose ? '' : '__NEW__');
  catSel.innerHTML = cats.map(c => `<option value="${c}">${c}</option>`).join('') + (isDispose ? '' : `<option value="__NEW__">+ 신규 자산종류 입력</option>`);
  if (cats.includes(targetCat) || (!isDispose && targetCat === '__NEW__')) catSel.value = targetCat;
  else if (cats.length) catSel.value = cats[0];
  syncAssetCategoryMode(false);
  refreshAssetBankAndAcctDropdowns(preset ? preset.bank : null, preset ? preset.account : null);
}

function syncAssetNewCatUI() {
  const isNew = document.getElementById('assetCatSelect').value === '__NEW__';
  const inp = document.getElementById('assetNewCatInput');
  inp.style.display = isNew ? '' : 'none';
  if (!isNew) inp.value = '';
  updateAssetPreview();
}

function syncAssetAcctDropdown(preserveAcct = null) {
  const bank = document.getElementById('assetBankSelect').value;
  const acctSel = document.getElementById('assetAcctSelect');
  const customInp = document.getElementById('assetCustomAcctInput');
  const catSel = document.getElementById('assetCatSelect');
  const acctMap = isDepositSavingsCategoryName(catSel ? catSel.value : '') ? getDepositAccountsMap() : getDebtAccountsMap();
  const list = acctMap.has(bank) ? [...acctMap.get(bank)] : ['기본 계좌'];

  acctSel.innerHTML = list.map(a => `<option value="${a}">${a}</option>`).join('') + `<option value="__CUSTOM__">직접입력</option>`;
  if (preserveAcct && list.includes(preserveAcct)) {
    acctSel.value = preserveAcct;
    customInp.style.display = 'none';
    customInp.value = '';
  } else if (preserveAcct && preserveAcct !== '__CUSTOM__') {
    acctSel.value = '__CUSTOM__';
    customInp.style.display = '';
    customInp.value = preserveAcct;
  } else {
    acctSel.value = list[0];
    customInp.style.display = 'none';
    customInp.value = '';
  }
  updateAssetPreview();
}

function updateAssetPreview() {
  const box = document.getElementById('assetPreviewBox');
  if (!box) return;
  const action = document.getElementById('assetActionType').value || 'acquire';
  const isDispose = action === 'dispose';
  const amt = parseNum(document.getElementById('assetAmountInput').value) || 0;
  const rate = parseNum(document.getElementById('assetRateInput').value) || 0;
  const catVal = document.getElementById('assetCatSelect').value;
  const catName = catVal === '__NEW__' ? (document.getElementById('assetNewCatInput').value.trim() || '신규 자산') : catVal;
  const bank = document.getElementById('assetBankSelect').value || '';
  const isDeposit = isDepositSavingsCategoryName(catName);

  box.style.borderLeftColor = isDispose ? 'var(--col-expense)' : 'var(--col-teal)';
  const startIso = (document.getElementById('assetDateVal') && document.getElementById('assetDateVal').value) || getTodayISO();
  const endIso = !isDispose && document.getElementById('assetEndDateVal') ? document.getElementById('assetEndDateVal').value : '';

  if (isDispose) {
    const dispSel = document.getElementById('assetDisposeTargetSelect');
    const opt = dispSel && dispSel.options[dispSel.selectedIndex];
    const buyPrice = (opt && Number(opt.dataset.buy)) || 0;
    const acqDate = (opt && opt.dataset.start) || '';
    const fee = catName === '부동산' ? (parseNum(document.getElementById('assetDisposeFeeInput') && document.getElementById('assetDisposeFeeInput').value) || 0) : 0;
    const tax = catName === '부동산' ? (parseNum(document.getElementById('assetDisposeTaxInput') && document.getElementById('assetDisposeTaxInput').value) || 0) : 0;
    const finalInt = isDeposit ? (parseNum(document.getElementById('assetFinalInterestInput') && document.getElementById('assetFinalInterestInput').value) || 0) : 0;
    const netProceeds = Math.max(0, amt - fee - tax) + finalInt;
    const gain = buyPrice > 0 ? (netProceeds - buyPrice) : 0;
    const totalRate = buyPrice > 0 ? (gain / buyPrice) * 100 : 0;
    const holdDays = (acqDate && startIso && startIso > acqDate) ? Math.max(1, Math.round((new Date(startIso) - new Date(acqDate)) / 86400000)) : 365;
    const annRate = buyPrice > 0 ? (totalRate * (365 / holdDays)) : 0;
    const gCol = gain > 0 ? 'var(--up)' : (gain < 0 ? 'var(--down)' : 'var(--text-muted)');
    const gSgn = gain > 0 ? '+' : (gain < 0 ? '-' : '');
    const costNote = (fee + tax) > 0 ? ` (비용 -${fmtNum(fee + tax)}원)` : (finalInt > 0 ? ` (이자 +${fmtNum(finalInt)}원)` : '');
    const profitHtml = buyPrice > 0
      ? `수익 <strong style="color:${gCol};">${gSgn}${fmtNum(Math.abs(gain))}원 (총 ${gSgn}${Math.abs(totalRate).toFixed(2)}% · 연환산 ${gSgn}${Math.abs(annRate).toFixed(2)}%)</strong>`
      : `${catName} · ${bank}`;
    box.innerHTML = `
      <span>자산 처분액: <strong style="color:var(--col-expense);">${fmtNum(amt)}원</strong>${costNote}</span>
      <span>${profitHtml}</span>
    `;
    return;
  }

  if (isDeposit) {
    const depType = (document.getElementById('assetDepTypeVal') && document.getElementById('assetDepTypeVal').value) || 'deposit';
    const taxType = (document.getElementById('assetTaxTypeVal') && document.getElementById('assetTaxTypeVal').value) || 'normal';
    const isInst = depType === 'installment';
    const totalR = isInst ? calcInstallmentRoundsCount(startIso, endIso) : 1;
    const matPrincipal = isInst ? (amt * totalR) : amt;
    const calc = calcDepositAfterTaxInterest({ amount: matPrincipal, rate, startDate: startIso, endDate: endIso, depositType: depType, taxType });
    const typeLbl = isInst ? '적금' : '예금';
    const taxLbl = taxType === 'exempt' ? '비과세' : (taxType === 'low' ? '저율1.4%' : '과세15.4%');
    const periodTxt = endIso ? ` · ${startIso} ~ ${endIso} (${totalR}회차)` : (isInst ? ` · ${totalR}회차` : '');
    const amtTxt = isInst
      ? `월 <strong style="color:var(--col-teal);">${fmtNum(amt)}원</strong> × ${totalR}회 = 총 ${fmtNum(matPrincipal)}원`
      : `<strong style="color:var(--col-teal);">+${fmtNum(amt)}원</strong>${periodTxt}`;
    box.innerHTML = `
      <span>${typeLbl}(${taxLbl}): ${amtTxt}</span>
      <span>만기 세후이자: <strong style="color:var(--col-income);">+${fmtNum(calc.net)}원</strong> (세전 ${fmtNum(calc.gross)}원 · 연 ${rate.toFixed(2)}%)</span>
    `;
    return;
  }

  const periodTxt = endIso ? ` · ${startIso} ~ ${endIso} (${calcMonthsBetween(startIso, endIso)}개월)` : '';
  const rateTxt = rate > 0 ? ` · 연 ${rate.toFixed(2)}% (연 약 ${fmtNum(Math.round(amt * rate / 100))}원)` : '';
  box.innerHTML = `
    <span>자산 취득액: <strong style="color:var(--col-teal);">+${fmtNum(amt)}원</strong></span>
    <span>${catName} · ${bank}${periodTxt}${rateTxt}</span>
  `;
}

function applyAssetTransactionDelta(tx, sign) {
  const txYM = (tx.date || '').slice(0, 7) || ymKey(state.currentYear, state.currentMonth);
  const curYM = ymKey(state.currentYear, state.currentMonth);
  const actionDir = (tx.action || 'acquire') === 'dispose' ? -1 : 1;
  const amt = (Number(tx.amount) || 0) * actionDir * sign;

  let cat = (state.categories.asset || []).find(c => c.name === tx.category);
  if (!cat && sign > 0) {
    cat = {
      id: `ast_${Date.now()}`,
      name: tx.category,
      ref: 0,
      history: { [curYM]: 0 },
      subcategories: [],
      reason: tx.memo || '신규 등록된 자산 항목입니다.'
    };
    state.categories.asset.push(cat);
  }

  if (cat) {
    cat.history = cat.history || {};
    // 자산은 보유 잔액(Stock)이므로 거래월(txYM) 이후 월들에만 반영 (미래 계약분은 현재 월에 합산하지 않음)
    const targetKeys = new Set(Object.keys(cat.history).filter(k => k >= txYM));
    targetKeys.add(txYM);
    if (curYM >= txYM) targetKeys.add(curYM);
    getLastNMonths(state.currentYear, state.currentMonth, 6).forEach(mo => {
      if (mo.key >= txYM) targetKeys.add(mo.key);
    });

    const baseSnap = {};
    targetKeys.forEach(k => {
      const [ky, km] = k.split('-').map(Number);
      baseSnap[k] = getCatValue(cat, ky, km);
    });
    targetKeys.forEach(k => {
      cat.history[k] = Math.max(0, baseSnap[k] + amt);
    });
    if (sign > 0 && tx.memo && curYM >= txYM) cat.reason = tx.memo;
  }

  // 부동산 취득/매도 시 assetDetails(부동산 물건 목록)에도 자동 연동 -> 부채(임대보증금) 물건 드롭다운 & 투자분석 상세에 즉시 표시
  if (tx.category === '부동산') {
    const reGrp = (state.assetDetails || []).find(g => g.type === 'realestate');
    if (reGrp) {
      reGrp.items = reGrp.items || [];
      const propName = (tx.itemName || '').trim() || '신규 부동산';
      if (sign > 0) {
        if ((tx.action || 'acquire') === 'acquire') {
          const existing = reGrp.items.find(it => it.sourceAssetTxId === tx.id || it.name === propName);
          if (existing) {
            existing.buyPrice = Number(tx.amount) || existing.buyPrice;
            existing.currentValue = Number(tx.amount) || existing.currentValue;
            if (tx.memo) existing.note = tx.memo;
            existing.sourceAssetTxId = tx.id;
          } else {
            reGrp.items.push({
              sourceAssetTxId: tx.id,
              acqDate: tx.date || '',
              name: propName,
              location: tx.bank || '직접입력',
              propType: '부동산',
              buyPrice: Number(tx.amount) || 0,
              currentValue: Number(tx.amount) || 0,
              deposit: 0,
              monthlyRent: 0,
              note: tx.memo || `${tx.date} 취득`
            });
          }
        } else {
          // 처분(dispose): 삭제하지 않고 처분완료 상태로 표시
          const targetRe = reGrp.items.find(it => it.name === propName || (tx.targetAssetTxId && it.sourceAssetTxId === tx.targetAssetTxId));
          if (targetRe) {
            targetRe.isDisposed = true;
            targetRe.disposeDate = tx.date || '';
          }
        }
      } else {
        // 수정/삭제 시 되돌리기
        if ((tx.action || 'acquire') === 'acquire') {
          reGrp.items = reGrp.items.filter(it => it.sourceAssetTxId !== tx.id);
        }
      }
    }
  }
}

function resetAssetEditMode() {
  editingAssetTxId = null;
  document.getElementById('assetEditBanner').style.display = 'none';
  document.getElementById('assetCancelEditBtn').style.display = 'none';
  setAssetDateValue(getTodayISO());
  setAssetEndDateValue('');
  syncUserDropdowns({ owner: (state.users && state.users[0] && state.users[0].name) || '본인' });
  document.getElementById('assetItemNameInput').value = '';
  document.getElementById('assetNewCatInput').value = '';
  document.getElementById('assetCustomAcctInput').value = '';
  document.getElementById('assetAmountInput').value = '';
  document.getElementById('assetRateInput').value = '';
  if (document.getElementById('assetSimRateInput')) document.getElementById('assetSimRateInput').value = '';
  if (document.getElementById('assetSimPriceInput')) document.getElementById('assetSimPriceInput').value = '';
  document.getElementById('assetMemoInput').value = '';
  setAssetActionUI('acquire');
  refreshAssetFormDropdowns();
  updateAssetPreview();
  renderAssetRecentLogs();
  const aForm = document.getElementById('assetEntryForm');
  if (aForm) aForm.scrollIntoView({ behavior: 'smooth', block: 'start' });
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function populateAssetFormFromTx(tx, isEdit) {
  editingAssetTxId = isEdit ? tx.id : null;
  document.getElementById('assetEditBanner').style.display = isEdit ? 'flex' : 'none';
  document.getElementById('assetCancelEditBtn').style.display = isEdit ? '' : 'none';
  setAssetActionUI(tx.action || 'acquire');
  if (isEdit) document.getElementById('assetSubmitBtn').textContent = '수정 저장';

  setAssetDateValue(isEdit ? (tx.date || getTodayISO()) : getTodayISO());
  syncUserDropdowns({ owner: tx.owner || (state.users[0] && state.users[0].name) || '본인' });
  document.getElementById('assetItemNameInput').value = tx.itemName || '';
  refreshAssetFormDropdowns({ category: tx.category, bank: tx.bank, account: tx.account });
  const initEnd = (tx.action || 'acquire') === 'dispose' ? '' : (tx.endDate || '');
  setAssetEndDateValue(initEnd);
  const dType = tx.depositType || (/적금/.test(`${tx.account || ''} ${tx.itemName || ''}`) ? 'installment' : 'deposit');
  const tType = tx.taxType || 'normal';
  if (document.getElementById('assetDepTypeVal')) {
    document.getElementById('assetDepTypeVal').value = dType;
    document.querySelectorAll('#assetDepTypeSeg .repay-seg-btn').forEach(b => b.classList.toggle('active', b.dataset.depType === dType));
  }
  if (document.getElementById('assetTaxTypeVal')) {
    document.getElementById('assetTaxTypeVal').value = tType;
    document.querySelectorAll('#assetTaxTypeSeg .repay-seg-btn').forEach(b => b.classList.toggle('active', b.dataset.taxType === tType));
  }
  if (document.getElementById('assetDisposeFeeInput')) setCommaVal('assetDisposeFeeInput', tx.disposeFee || '', false);
  if (document.getElementById('assetDisposeTaxInput')) setCommaVal('assetDisposeTaxInput', tx.disposeTax || '', false);
  if (document.getElementById('assetFinalInterestInput')) setCommaVal('assetFinalInterestInput', tx.finalInterest || '', false);
  syncAssetCategoryMode(false, initEnd);
  setCommaVal('assetAmountInput', (dType === 'installment' && Number(tx.monthlyAmount) > 0) ? tx.monthlyAmount : (tx.amount || ''), false);
  setCommaVal('assetRateInput', tx.rate ?? '', true);
  document.getElementById('assetMemoInput').value = tx.memo || '';
  updateAssetPreview();
  renderAssetRecentLogs();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function syncAssetFilterDropdowns() {
  const catSel = document.getElementById('assetFilterCat');
  const bankSel = document.getElementById('assetFilterBank');
  if (!catSel || !bankSel) return;

  const prevCat = catSel.value || 'ALL';
  const prevBank = bankSel.value || 'ALL';

  const cats = [...new Set([...getAssetCategoryList(), ...(state.assetTransactions || []).map(t => t.category)])];
  catSel.innerHTML = `<option value="ALL">전체 자산종류</option>` + cats.map(c => `<option value="${c}">${c}</option>`).join('');
  if (cats.includes(prevCat)) catSel.value = prevCat;

  const banks = [...new Set([...getDebtAccountsMap().keys(), ...(state.assetTransactions || []).map(t => t.bank)])];
  bankSel.innerHTML = `<option value="ALL">전체 금융사</option>` + banks.map(b => `<option value="${b}">${b}</option>`).join('');
  if (banks.includes(prevBank)) bankSel.value = prevBank;
}

function renderAssetRecentLogs() {
  const el = document.getElementById('assetRecentLogs');
  if (!el) return;
  if (typeof syncRecentLogBoxDOM === 'function' && !syncRecentLogBoxDOM('asset')) {
    const summaryEl = document.getElementById('assetFilterSummary');
    if (summaryEl) summaryEl.textContent = `총 ${(state.assetTransactions || []).length}건`;
    if (el.innerHTML) el.innerHTML = '';
    return;
  }
  syncAssetFilterDropdowns();

  const fAction = (document.getElementById('assetFilterAction') && document.getElementById('assetFilterAction').value) || 'ALL';
  const fCat = document.getElementById('assetFilterCat').value || 'ALL';
  const fBank = document.getElementById('assetFilterBank').value || 'ALL';
  const hasFilter = fAction !== 'ALL' || fCat !== 'ALL' || fBank !== 'ALL';
  document.getElementById('assetFilterResetBtn').style.display = hasFilter ? '' : 'none';

  let list = (state.assetTransactions || []).slice();
  if (fAction !== 'ALL') list = list.filter(tx => (tx.action || 'acquire') === fAction);
  if (fCat !== 'ALL') list = list.filter(tx => tx.category === fCat);
  if (fBank !== 'ALL') list = list.filter(tx => tx.bank === fBank);

  list.sort((a, b) => (a.date !== b.date ? (b.date || '').localeCompare(a.date || '') : (b.createdAt || 0) - (a.createdAt || 0)));

  const netSum = list.reduce((s, t) => s + ((t.action || 'acquire') === 'dispose' ? -1 : 1) * (Number(t.amount) || 0), 0);
  const summaryEl = document.getElementById('assetFilterSummary');
  if (summaryEl) summaryEl.textContent = `${list.length}건 · 순합계 ${fmtNum(netSum)}원`;

  if (!list.length) {
    el.innerHTML = '<div style="color:var(--text-muted); font-size:12.5px; padding:12px 4px; text-align:center;">조건에 맞는 자산 내역이 없습니다.</div>';
    return;
  }

  const depTaxLabels = { normal: '과세', low: '저율', exempt: '비과세' };
  const logSt = typeof getRecentLogPanelState === 'function' ? getRecentLogPanelState('asset') : { limit: 20 };
  const visibleList = list.slice(0, logSt.limit);
  el.innerHTML = visibleList.map(tx => {
    const act = tx.action || 'acquire';
    const isDispose = act === 'dispose';
    const isDepTx = isDepositSavingsCategoryName(tx.category);
    let depBadgesHtml = '';
    if (isDepTx && !isDispose) {
      const dType = tx.depositType || (/적금/.test(`${tx.account || ''} ${tx.itemName || ''}`) ? 'installment' : 'deposit');
      const tType = tx.taxType || 'normal';
      depBadgesHtml = `<span class="cat-mgr-count" style="color:var(--col-teal); border-color:var(--col-teal);">${dType === 'installment' ? '적금' : '예금'}</span><span class="cat-mgr-count">${depTaxLabels[tType] || '과세'}</span>`;
    } else if (isDepTx && isDispose && tx.isEarlyCancel) {
      depBadgesHtml = `<span class="cat-mgr-count" style="color:var(--col-expense); border-color:var(--col-expense);">중도해지</span>`;
    }
    const ratePart = Number(tx.rate) > 0 ? ` · 연 ${Number(tx.rate).toFixed(2)}%` : '';
    return `
      <div class="log-row-item ${editingAssetTxId === tx.id ? 'editing-row' : ''}" data-edit-assettx="${tx.id}">
        <div class="log-left">
          <div class="log-top-line">
            <span class="tx-badge" style="background:${isDispose ? 'var(--col-expense)' : 'var(--col-teal)'};">${ASSET_ACTION_LABELS[act]}</span>
            <span class="tx-badge" style="background:var(--col-slate);">${tx.category}</span>${depBadgesHtml}
            <span style="font-size:11px; color:var(--text-muted); font-weight:700;">${(!isDispose && tx.endDate) ? `${tx.date} ~ ${tx.endDate}` : tx.date}</span>${((tx.date || '').slice(0, 7) > ymKey(state.currentYear, state.currentMonth)) ? '<span class="future-pill">예정</span>' : ''}
            <strong>${tx.itemName || tx.category}</strong>
            <span style="font-size:11px; color:var(--text-muted);">(${tx.owner || '본인'})</span>
          </div>
          <div class="log-sub-line">
            ${tx.bank} · ${tx.account}${ratePart}${tx.memo ? ` | ${tx.memo}` : ''}
          </div>
        </div>
        <div class="log-right">
          <div class="log-amount" style="color:${isDispose ? 'var(--col-expense)' : 'var(--col-teal)'};">${isDispose ? '-' : '+'}${fmtNum(tx.amount)}원</div>
          <button type="button" class="btn-copy" data-copy-assettx="${tx.id}">복사</button>
          <button type="button" class="btn-danger" data-del-assettx="${tx.id}">삭제</button>
        </div>
      </div>
    `;
  }).join('') + (typeof buildLoadMoreFooterHtml === 'function' ? buildLoadMoreFooterHtml('asset', visibleList.length, list.length) : '');

  if (typeof bindLoadMoreButton === 'function') bindLoadMoreButton(el, 'asset', renderAssetRecentLogs);
  el.querySelectorAll('[data-edit-assettx]').forEach(row => {
    row.addEventListener('click', () => {
      const tx = (state.assetTransactions || []).find(t => t.id === row.dataset.editAssettx);
      if (tx) populateAssetFormFromTx(tx, true);
    });
  });

  el.querySelectorAll('[data-copy-assettx]').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      const tx = (state.assetTransactions || []).find(t => t.id === btn.dataset.copyAssettx);
      if (tx) {
        populateAssetFormFromTx(tx, false);
        showToast('자산 내역이 입력폼에 복사되었습니다. 수정 후 저장하세요.');
      }
    });
  });

  el.querySelectorAll('[data-del-assettx]').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      const id = btn.dataset.delAssettx;
      const tx = (state.assetTransactions || []).find(t => t.id === id);
      if (tx) applyAssetTransactionDelta(tx, -1);
      state.assetTransactions = state.assetTransactions.filter(t => t.id !== id);
      if (editingAssetTxId === id) resetAssetEditMode();
      recomputeAllDerivedLedgers();
      saveState();
      renderAll();
      showToast('자산 내역이 삭제되었습니다.');
    });
  });
}

// Bind Asset Events
document.querySelectorAll('#assetActionSeg .action-seg-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    setAssetActionUI(btn.dataset.assetAction);
    refreshAssetFormDropdowns();
  });
});
function syncAssetDepositAmountLabel() {
  const isDispose = (document.getElementById('assetActionType') && document.getElementById('assetActionType').value) === 'dispose';
  const isDep = isDepositSavingsCategoryName(document.getElementById('assetCatSelect') ? document.getElementById('assetCatSelect').value : '');
  const dType = (document.getElementById('assetDepTypeVal') && document.getElementById('assetDepTypeVal').value) || 'deposit';
  const lbl = document.getElementById('assetAmountLabel');
  if (!lbl) return;
  if (isDispose) lbl.textContent = '처분 금액 (원)';
  else if (isDep && dType === 'installment') lbl.textContent = '월 납입금 (원 · 회차별 누적)';
  else lbl.textContent = '취득 금액 (원)';
}

document.querySelectorAll('#assetDepTypeSeg .repay-seg-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.getElementById('assetDepTypeVal').value = btn.dataset.depType;
    document.querySelectorAll('#assetDepTypeSeg .repay-seg-btn').forEach(b => b.classList.toggle('active', b === btn));
    syncAssetDepositAmountLabel();
    updateAssetPreview();
  });
});
document.querySelectorAll('#assetTaxTypeSeg .repay-seg-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.getElementById('assetTaxTypeVal').value = btn.dataset.taxType;
    document.querySelectorAll('#assetTaxTypeSeg .repay-seg-btn').forEach(b => b.classList.toggle('active', b === btn));
    updateAssetPreview();
  });
});
const assetDisposeTargetSelEl = document.getElementById('assetDisposeTargetSelect');
if (assetDisposeTargetSelEl) assetDisposeTargetSelEl.addEventListener('change', syncSelectedDisposeTargetInfo);
['assetDisposeFeeInput', 'assetDisposeTaxInput', 'assetFinalInterestInput'].forEach(id => {
  const el = document.getElementById(id);
  if (el) el.addEventListener('input', updateAssetPreview);
});
const assetSimRateEl = document.getElementById('assetSimRateInput');
const assetSimPriceEl = document.getElementById('assetSimPriceInput');
if (assetSimRateEl && assetSimPriceEl) {
  assetSimRateEl.addEventListener('input', () => {
    const dispSel = document.getElementById('assetDisposeTargetSelect');
    const opt = dispSel && dispSel.options[dispSel.selectedIndex];
    const buyPrice = (opt && Number(opt.dataset.buy)) || 0;
    const fee = parseNum(document.getElementById('assetDisposeFeeInput') && document.getElementById('assetDisposeFeeInput').value) || 0;
    const tax = parseNum(document.getElementById('assetDisposeTaxInput') && document.getElementById('assetDisposeTaxInput').value) || 0;
    const rawRate = String(assetSimRateEl.value || '').replace(/[^0-9.-]/g, '');
    if (!rawRate || rawRate === '-' || !(buyPrice > 0)) { assetSimPriceEl.value = ''; return; }
    const targetRate = Number(rawRate);
    if (!Number.isFinite(targetRate)) return;
    const neededPrice = Math.max(0, Math.round(buyPrice * (1 + targetRate / 100) + fee + tax));
    assetSimPriceEl.value = fmtNum(neededPrice);
  });
  assetSimPriceEl.addEventListener('input', () => {
    const fmt = formatCommaInputStr(assetSimPriceEl.value, false);
    if (assetSimPriceEl.value !== fmt) assetSimPriceEl.value = fmt;
    const dispSel = document.getElementById('assetDisposeTargetSelect');
    const opt = dispSel && dispSel.options[dispSel.selectedIndex];
    const buyPrice = (opt && Number(opt.dataset.buy)) || 0;
    const fee = parseNum(document.getElementById('assetDisposeFeeInput') && document.getElementById('assetDisposeFeeInput').value) || 0;
    const tax = parseNum(document.getElementById('assetDisposeTaxInput') && document.getElementById('assetDisposeTaxInput').value) || 0;
    const simPrice = parseNum(fmt);
    if (!(simPrice > 0) || !(buyPrice > 0)) { assetSimRateEl.value = ''; return; }
    const netProceeds = Math.max(0, simPrice - fee - tax);
    const calcRate = ((netProceeds - buyPrice) / buyPrice) * 100;
    assetSimRateEl.value = calcRate.toFixed(2);
  });
}
const assetEarlyBtnEl = document.getElementById('assetEarlyCancelBtn');
if (assetEarlyBtnEl) {
  assetEarlyBtnEl.addEventListener('click', () => {
    const valEl = document.getElementById('assetEarlyCancelVal');
    const next = valEl.value !== '1';
    valEl.value = next ? '1' : '0';
    setColorToggleBtn(assetEarlyBtnEl, next, '중도해지', '일반해지');
    updateAssetPreview();
  });
}
document.getElementById('assetCatSelect').addEventListener('change', () => syncAssetCategoryMode(true));
const assetDateTodayBtnEl = document.getElementById('assetDateTodayBtn');
if (assetDateTodayBtnEl) {
  assetDateTodayBtnEl.addEventListener('click', () => {
    setAssetDateValue(getTodayISO());
    updateAssetPreview();
    showToast('거래날짜를 오늘로 설정했습니다.');
  });
}
const assetDateBtnEl = document.getElementById('assetDateBtn');
if (assetDateBtnEl) {
  assetDateBtnEl.addEventListener('click', () => {
    const cur = (document.getElementById('assetDateVal') && document.getElementById('assetDateVal').value) || getTodayISO();
    openFullDatePicker(cur, iso => {
      setAssetDateValue(iso);
      updateAssetPreview();
    });
  });
}
const assetEndDateBtnEl = document.getElementById('assetEndDateBtn');
if (assetEndDateBtnEl) {
  assetEndDateBtnEl.addEventListener('click', () => {
    const startIso = (document.getElementById('assetDateVal') && document.getElementById('assetDateVal').value) || getTodayISO();
    const curEnd = (document.getElementById('assetEndDateVal') && document.getElementById('assetEndDateVal').value) || getOneYearLaterISO(startIso);
    openFullDatePicker(curEnd, iso => {
      setAssetEndDateValue(iso);
    });
  });
}
const assetEndDateClearBtnEl = document.getElementById('assetEndDateClearBtn');
if (assetEndDateClearBtnEl) {
  assetEndDateClearBtnEl.addEventListener('click', () => {
    setAssetEndDateValue('');
  });
}
document.getElementById('assetBankSelect').addEventListener('change', () => syncAssetAcctDropdown());
function autoApplyAssetClassFromAccount() {
  const bank = document.getElementById('assetBankSelect').value;
  const acct = document.getElementById('assetAcctSelect').value;
  if (!bank || !acct || acct === '__CUSTOM__') return;
  const found = findAccountClassification(bank, acct);
  if (found && found.cls && found.cls.section === 'asset' && !found.cls.isSecurities) {
    const catSel = document.getElementById('assetCatSelect');
    if (Array.from(catSel.options).some(o => o.value === found.cls.catName) && catSel.value !== found.cls.catName) {
      catSel.value = found.cls.catName;
      syncAssetCategoryMode(false);
      showToast(`상품 해시태그(${found.cls.matchedTag})로 '${found.cls.catName}' 자동 분류됨`);
    }
  }
}

document.getElementById('assetAcctSelect').addEventListener('change', e => {
  const customInp = document.getElementById('assetCustomAcctInput');
  customInp.style.display = e.target.value === '__CUSTOM__' ? '' : 'none';
  if (e.target.value === '__CUSTOM__') customInp.focus();
  else autoApplyAssetClassFromAccount();
  updateAssetPreview();
});
document.getElementById('assetAmountInput').addEventListener('input', updateAssetPreview);
document.getElementById('assetRateInput').addEventListener('input', updateAssetPreview);
document.getElementById('assetNewCatInput').addEventListener('input', () => syncAssetCategoryMode(false));
document.querySelectorAll('.asset-quick-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    const inp = document.getElementById('assetAmountInput');
    setCommaVal(inp, parseNum(inp.value) + (Number(btn.dataset.assetAdd) || 0), false);
    updateAssetPreview();
  });
});
document.getElementById('assetCancelEditBtn').addEventListener('click', resetAssetEditMode);
document.getElementById('assetCancelEditTopBtn').addEventListener('click', resetAssetEditMode);

document.getElementById('assetFilterAction').addEventListener('change', renderAssetRecentLogs);
document.getElementById('assetFilterCat').addEventListener('change', renderAssetRecentLogs);
document.getElementById('assetFilterBank').addEventListener('change', renderAssetRecentLogs);
document.getElementById('assetFilterResetBtn').addEventListener('click', () => {
  document.getElementById('assetFilterAction').value = 'ALL';
  document.getElementById('assetFilterCat').value = 'ALL';
  document.getElementById('assetFilterBank').value = 'ALL';
  renderAssetRecentLogs();
});

document.getElementById('assetEntryForm').addEventListener('submit', e => {
  e.preventDefault();
  const amt = parseNum(document.getElementById('assetAmountInput').value);
  if (!(amt > 0)) { showToast('거래 금액을 입력하세요.'); return; }

  const action = document.getElementById('assetActionType').value || 'acquire';
  const catSelVal = document.getElementById('assetCatSelect').value;
  const category = catSelVal === '__NEW__' ? document.getElementById('assetNewCatInput').value.trim() : catSelVal;
  if (!category) { showToast('신규 자산종류명을 입력하세요.'); return; }

  const bank = document.getElementById('assetBankSelect').value;
  const acctSelVal = document.getElementById('assetAcctSelect').value;
  const account = acctSelVal === '__CUSTOM__' ? (document.getElementById('assetCustomAcctInput').value.trim() || '직접입력') : acctSelVal;

  const isDisposeAct = action === 'dispose';
  const dispSel = document.getElementById('assetDisposeTargetSelect');
  const dispOpt = (isDisposeAct && dispSel && dispSel.options[dispSel.selectedIndex]) ? dispSel.options[dispSel.selectedIndex] : null;
  const resolvedItemName = isDisposeAct
    ? ((dispOpt && dispOpt.dataset.name) || '')
    : document.getElementById('assetItemNameInput').value.trim();

  if (isDisposeAct && !resolvedItemName) {
    showToast('처분할 보유 자산을 선택하세요.');
    return;
  }

  const txObj = {
    id: editingAssetTxId || `atx_${Date.now()}`,
    action,
    date: document.getElementById('assetDateVal').value || getTodayISO(),
    endDate: isDisposeAct ? '' : ((document.getElementById('assetEndDateVal') && document.getElementById('assetEndDateVal').value) || ''),
    owner: document.getElementById('assetOwnerSelect').value,
    itemName: resolvedItemName,
    targetAssetTxId: (isDisposeAct && dispOpt && dispOpt.dataset.id) ? dispOpt.dataset.id : '',
    category,
    bank,
    account,
    amount: amt,
    rate: parseNum(document.getElementById('assetRateInput').value) || 0,
    depositType: (!isDisposeAct && isDepositSavingsCategoryName(category)) ? ((document.getElementById('assetDepTypeVal') && document.getElementById('assetDepTypeVal').value) || 'deposit') : '',
    taxType: (!isDisposeAct && isDepositSavingsCategoryName(category)) ? ((document.getElementById('assetTaxTypeVal') && document.getElementById('assetTaxTypeVal').value) || 'normal') : '',
    monthlyAmount: (!isDisposeAct && isDepositSavingsCategoryName(category) && ((document.getElementById('assetDepTypeVal') && document.getElementById('assetDepTypeVal').value) === 'installment')) ? amt : 0,
    totalRounds: (!isDisposeAct && isDepositSavingsCategoryName(category) && ((document.getElementById('assetDepTypeVal') && document.getElementById('assetDepTypeVal').value) === 'installment')) ? calcInstallmentRoundsCount(document.getElementById('assetDateVal').value || getTodayISO(), (document.getElementById('assetEndDateVal') && document.getElementById('assetEndDateVal').value) || '') : 0,
    paidRounds: (!isDisposeAct && isDepositSavingsCategoryName(category) && ((document.getElementById('assetDepTypeVal') && document.getElementById('assetDepTypeVal').value) === 'installment')) ? (() => { const prevP = editingAssetTxId && (state.assetTransactions.find(t => t.id === editingAssetTxId) || {}).paidRounds; return (Array.isArray(prevP) && prevP.length > 0) ? prevP.slice() : [1]; })() : [],
    disposeFee: (isDisposeAct && category === '부동산') ? (parseNum(document.getElementById('assetDisposeFeeInput') && document.getElementById('assetDisposeFeeInput').value) || 0) : 0,
    disposeTax: (isDisposeAct && category === '부동산') ? (parseNum(document.getElementById('assetDisposeTaxInput') && document.getElementById('assetDisposeTaxInput').value) || 0) : 0,
    isEarlyCancel: (isDisposeAct && isDepositSavingsCategoryName(category)) ? ((document.getElementById('assetEarlyCancelVal') && document.getElementById('assetEarlyCancelVal').value) === '1') : false,
    finalInterest: (isDisposeAct && isDepositSavingsCategoryName(category)) ? (parseNum(document.getElementById('assetFinalInterestInput') && document.getElementById('assetFinalInterestInput').value) || 0) : 0,
    memo: document.getElementById('assetMemoInput').value.trim(),
    createdAt: Date.now()
  };

  if (editingAssetTxId) {
    const idx = state.assetTransactions.findIndex(t => t.id === editingAssetTxId);
    if (idx >= 0) {
      applyAssetTransactionDelta(state.assetTransactions[idx], -1);
      txObj.createdAt = state.assetTransactions[idx].createdAt || Date.now();
      state.assetTransactions[idx] = txObj;
    }
    applyAssetTransactionDelta(txObj, +1);
    showToast('자산 내역이 수정되었습니다.');
  } else {
    state.assetTransactions.push(txObj);
    applyAssetTransactionDelta(txObj, +1);
    showToast(action === 'dispose' ? '자산 매도 내역이 반영되었습니다.' : '자산 취득 내역이 저장되었습니다.');
  }

  recomputeAllDerivedLedgers();
  saveState();
  resetAssetEditMode();
  renderAll();
});
