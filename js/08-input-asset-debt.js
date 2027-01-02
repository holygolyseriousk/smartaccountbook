let debtFilterCustomMonth = '';
let assetFilterCustomMonth = '';
/* js/08-input-asset-debt.js — 부채 입력(시작/상환/임대보증금), 자산 입력(취득/매도) */

/* ---- Dedicated Debt Input Logic (v19: 시작/상환 + No 카드할부 + 임대보증금 Property & 전월세전환율) ---- */
const REPAY_LABELS = { bullet: '만기일시', equal: '원리금균등', principal: '원금균등', credit_line: '한도대출' };
const DEBT_ACTION_LABELS = { start: '시작', draw: '추가인출', repay: '상환', adjust: '잔고·금리' };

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

function setDebtInterestModeUI(mode) {
  const val = mode === 'separate' ? 'separate' : 'capitalize';
  const el = document.getElementById('debtInterestModeVal');
  if (el) el.value = val;
  document.querySelectorAll('#debtInterestModeSeg [data-int-mode]').forEach(b => b.classList.toggle('active', b.dataset.intMode === val));
  updateDebtPreview();
}

function populateLiquidAccountSelect(selectId, preserveBank = null, preserveAcct = null, emptyLabel = '선택 안함 (잔고 미연동)') {
  const sel = document.getElementById(selectId);
  if (!sel) return;
  const accts = typeof getRegisteredLiquidAccounts === 'function' ? getRegisteredLiquidAccounts(true) : [];
  const prevVal = (preserveBank !== null || preserveAcct !== null)
    ? ((preserveBank && preserveAcct) ? `${preserveBank}|${preserveAcct}` : '')
    : (sel.value || '');
  sel.innerHTML = `<option value="">${emptyLabel}</option>` + accts.map(a => {
    const val = `${a.bank}|${a.account}`;
    const live = typeof getLiveCashBalanceForAccount === 'function' ? getLiveCashBalanceForAccount(a.bank, a.account) : null;
    const balHint = live ? ` (잔고 ${fmtNum(live.balance)}원)` : '';
    return `<option value="${val.replace(/"/g, '&quot;')}">${a.bank} · ${a.account}${a.isSecurities ? ' [CMA]' : ''}${balHint}</option>`;
  }).join('');
  if (prevVal && Array.from(sel.options).some(o => o.value === prevVal)) {
    sel.value = prevVal;
  } else {
    sel.value = '';
  }
}

function setDebtAdjustModeUI(mode) {
  const valid = ['snapshot', 'rate_change', 'extend', 'close'];
  const val = valid.includes(mode) ? mode : 'snapshot';
  const el = document.getElementById('debtAdjustModeVal');
  if (el) el.value = val;
  document.querySelectorAll('#debtAdjustModeSeg [data-adj-mode]').forEach(b => b.classList.toggle('active', b.dataset.adjMode === val));
  const act = (document.getElementById('debtActionType') && document.getElementById('debtActionType').value) || 'start';
  if (act === 'adjust') {
    refreshDebtRepayTargets();
  }
  syncDebtAdjustFieldsVisibility();
  updateDebtPreview();
}

function syncDebtAdjustFieldsVisibility() {
  const act = (document.getElementById('debtActionType') && document.getElementById('debtActionType').value) || 'start';
  if (act !== 'adjust') return;
  const adjMode = (document.getElementById('debtAdjustModeVal') && document.getElementById('debtAdjustModeVal').value) || 'snapshot';
  const isSnap = adjMode === 'snapshot';
  const isRateOnly = adjMode === 'rate_change';
  const isExtend = adjMode === 'extend';
  const isClose = adjMode === 'close';

  const amtWrap = document.getElementById('debtAmountFieldWrap');
  const qRow = document.getElementById('debtQuickAmtRow');
  const clWrap = document.getElementById('debtCreditLimitWrap');
  const rateRow = document.getElementById('debtRateRepayRow');
  const repaySegWrap = document.getElementById('debtRepaySegWrap');
  const endField = document.getElementById('debtEndDateField');
  const endLbl = document.getElementById('debtEndDateLabel');
  const startLbl = document.getElementById('debtStartDateLabel');
  const amtLbl = document.getElementById('debtAmountLabel');
  const rateLbl = document.getElementById('debtRateLabel');
  const submitBtn = document.getElementById('debtSubmitBtn');

  if (startLbl) startLbl.textContent = isClose ? '약정 해지일' : (isExtend ? '연장 적용일' : '기준일(적용일)');
  if (endField) endField.style.display = isExtend ? '' : 'none';
  if (endLbl) endLbl.textContent = isExtend ? '연장 만기일' : '종료날짜';
  if (amtWrap) amtWrap.style.display = isSnap ? '' : 'none';
  if (qRow) qRow.style.display = isSnap ? '' : 'none';
  if (amtLbl) amtLbl.textContent = '현재 실제 사용잔액 (원 · 기준점 재설정)';
  if (clWrap) clWrap.style.display = (isSnap || isRateOnly || isExtend) ? '' : 'none';
  if (rateRow) rateRow.style.display = isClose ? 'none' : '';
  if (repaySegWrap) repaySegWrap.style.display = 'none';
  if (rateLbl) rateLbl.textContent = isRateOnly ? '변경 이율 (연 %)' : (isExtend ? '연장 이율 (연 % · 비움 시 유지)' : '적용 이율 (연 % · 비움 시 유지)');
  if (!editingDebtTxId && submitBtn) {
    submitBtn.textContent = isClose ? '약정 해지 저장' : (isExtend ? '만기 연장 저장' : '기준점·금리 저장');
    submitBtn.style.background = isClose ? 'var(--col-expense)' : 'var(--col-teal)';
    submitBtn.style.borderColor = isClose ? 'var(--col-expense)' : 'var(--col-teal)';
  }
}

function refreshDebtRepayTargets(preserveId = null) {
  const sel = document.getElementById('debtRepayTargetSelect');
  if (!sel) return;
  const act = (document.getElementById('debtActionType') && document.getElementById('debtActionType').value) || 'repay';
  const adjMode = (document.getElementById('debtAdjustModeVal') && document.getElementById('debtAdjustModeVal').value) || 'snapshot';
  const onlyCreditLine = act === 'draw' || (act === 'adjust' && (adjMode === 'snapshot' || adjMode === 'close'));

  const activeLoans = (state.debtTransactions || []).filter(tx => {
    if ((tx.action || 'start') !== 'start') return false;
    if (preserveId && tx.id === preserveId) return true;
    if (tx._isClosed) return false;
    if (onlyCreditLine) {
      return tx.repayType === 'credit_line';
    }
    if (act === 'adjust') {
      return !tx._isFullyRepaid;
    }
    const rem = tx._remainingBalance !== undefined ? Number(tx._remainingBalance) : (Number(tx.amount) || 0);
    return rem > 0;
  });

  if (!activeLoans.length) {
    sel.innerHTML = `<option value="">${onlyCreditLine ? '활성화된 한도대출(마이너스통장)이 없습니다' : '대상 보유 부채가 없습니다'}</option>`;
    return;
  }
  const prev = preserveId !== null ? preserveId : sel.value;
  sel.innerHTML = activeLoans.map(tx => {
    const rem = tx._remainingBalance !== undefined ? Number(tx._remainingBalance) : (Number(tx.amount) || 0);
    const effRate = tx._effectiveRate !== undefined ? Number(tx._effectiveRate) : (Number(tx.rate) || 0);
    const effLim = tx._effectiveCreditLimit !== undefined ? Number(tx._effectiveCreditLimit) : (Number(tx.creditLimit) || 0);
    const effEnd = tx._effectiveEndDate || tx.endDate || '';
    const isCL = tx.repayType === 'credit_line';
    const limTxt = (isCL && effLim > 0) ? ` / 한도 ${fmtCompact(effLim)}` : '';
    const overdueTxt = tx._isOverdue ? ' [만기경과]' : '';
    const label = `${tx.category} · ${tx.bank || ''} ${tx.account || tx.propertyName || ''} (잔액 ${fmtCompact(rem)}원${limTxt})${overdueTxt}`;
    return `<option value="${tx.id}" data-cat="${tx.category}" data-bank="${tx.bank || ''}" data-acct="${tx.account || ''}" data-rem="${rem}" data-rate="${effRate}" data-limit="${effLim}" data-end="${effEnd}" data-repay-type="${tx.repayType || 'bullet'}" data-cumint="${tx._cumulativeInterest || 0}">${label}</option>`;
  }).join('');
  if (prev && activeLoans.some(t => t.id === prev)) sel.value = prev;
  syncSelectedRepayTargetInfo();
}

function syncSelectedRepayTargetInfo() {
  const sel = document.getElementById('debtRepayTargetSelect');
  const act = (document.getElementById('debtActionType') && document.getElementById('debtActionType').value) || 'start';
  if (!sel || act === 'start') return;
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
  const isTargetCL = opt.dataset.repayType === 'credit_line';
  const rModeWrap = document.getElementById('debtRepayModeWrap');
  if (rModeWrap && act === 'repay') {
    rModeWrap.style.display = isTargetCL ? 'none' : '';
  }
  if ((act === 'repay' || act === 'draw') && !editingDebtTxId) {
    const matchedLoan = (state.debtTransactions || []).find(t => t && t.id === opt.value);
    if (matchedLoan) {
      populateLiquidAccountSelect(
        'debtRepayCashAcctSelect',
        matchedLoan.payBank || '',
        matchedLoan.payAccount || '',
        act === 'draw' ? '선택 안함 (입금통장 미연동)' : '선택 안함 (잔고 미연동 / 단독계좌)'
      );
    }
  }
  if (act === 'adjust' && !editingDebtTxId) {
    const adjMode = (document.getElementById('debtAdjustModeVal') && document.getElementById('debtAdjustModeVal').value) || 'snapshot';
    const rateEl = document.getElementById('debtRateInput');
    if (rateEl && Number(opt.dataset.rate) > 0 && !String(rateEl.value || '').trim()) {
      setCommaVal(rateEl, Number(opt.dataset.rate), true);
    }
    const limEl = document.getElementById('debtCreditLimitInput');
    if (limEl && Number(opt.dataset.limit) > 0 && !String(limEl.value || '').trim()) {
      setCommaVal(limEl, Number(opt.dataset.limit), false);
    }
    if (adjMode === 'extend' && opt.dataset.end) {
      setDebtEndDateValue(getOneYearLaterISO(opt.dataset.end));
    }
  }
  updateDebtPreview();
}

function setDebtActionUI(action) {
  const validActs = ['start', 'draw', 'repay', 'adjust'];
  const act = validActs.includes(action) ? action : 'start';
  document.getElementById('debtActionType').value = act;
  document.querySelectorAll('#debtActionSeg .action-seg-btn').forEach(b => b.classList.toggle('active', b.dataset.debtAction === act));

  const isStart = act === 'start';
  const isDraw = act === 'draw';
  const isRepay = act === 'repay';
  const isAdjust = act === 'adjust';
  const isRentDep = (document.getElementById('debtCatSelect') && document.getElementById('debtCatSelect').value) === '임대보증금';
  const isCLStart = isStart && (document.getElementById('debtRepayType') && document.getElementById('debtRepayType').value) === 'credit_line';

  const dateLabels = { start: '시작날짜', draw: '인출날짜', repay: '상환날짜', adjust: '기준일(적용일)' };
  document.getElementById('debtStartDateLabel').textContent = dateLabels[act] || '시작날짜';
  document.getElementById('debtEndDateField').style.display = isStart ? '' : 'none';
  document.getElementById('debtRateRepayRow').style.display = (isStart || isAdjust) ? '' : 'none';
  const repaySegWrap = document.getElementById('debtRepaySegWrap');
  if (repaySegWrap) repaySegWrap.style.display = isStart ? '' : 'none';
  const clOptsWrap = document.getElementById('debtCreditLineOptsWrap');
  if (clOptsWrap) clOptsWrap.style.display = isCLStart ? 'grid' : 'none';
  const clWrap = document.getElementById('debtCreditLimitWrap');
  if (clWrap) clWrap.style.display = (isCLStart || isAdjust) ? '' : 'none';

  const amtWrap = document.getElementById('debtAmountFieldWrap');
  const qRow = document.getElementById('debtQuickAmtRow');
  if (amtWrap) amtWrap.style.display = '';
  if (qRow) qRow.style.display = '';

  const amtLabels = {
    start: isCLStart ? '초기 사용잔액 (원 · 미사용 시 0원)' : '부채 금액 (원)',
    draw: '추가 인출 금액 (원)',
    repay: '상환 금액 (원)',
    adjust: '현재 실제 사용잔액 (원 · 기준점 재설정)'
  };
  document.getElementById('debtAmountLabel').textContent = amtLabels[act] || '부채 금액 (원)';

  const loanKindBox = document.getElementById('debtLoanKindBox');
  if (loanKindBox) loanKindBox.style.display = (isStart && !isRentDep) ? '' : 'none';
  const schedLinkBox = document.getElementById('debtScheduleLinkBox');
  if (schedLinkBox) {
    schedLinkBox.style.display = (isStart && !isRentDep) ? '' : 'none';
    if (isStart && !isRentDep) {
      const payDayWrap = document.getElementById('debtPayDayWrap');
      if (payDayWrap) payDayWrap.style.display = isCLStart ? 'none' : '';
      populateLiquidAccountSelect('debtPayCashAcctSelect', null, null, '선택 안함 (수동 상환)');
      populateLiquidAccountSelect('debtDisburseCashAcctSelect', null, null, '선택 안함 (입금 미연동)');
    }
  }

  const repayTargetBox = document.getElementById('debtRepayTargetBox');
  const targetLabelEl = document.getElementById('debtRepayTargetLabel');
  const repayModeWrap = document.getElementById('debtRepayModeWrap');
  const adjModeWrap = document.getElementById('debtAdjustModeWrap');
  const targetGrid = document.getElementById('debtTargetGrid');

  const endLblEl = document.getElementById('debtEndDateLabel');
  if (endLblEl) endLblEl.textContent = '종료날짜';
  const repayCashWrap = document.getElementById('debtRepayCashAcctWrap');
  if (repayCashWrap) {
    repayCashWrap.style.display = (isRepay || isDraw) ? '' : 'none';
    const lbl = document.getElementById('debtRepayCashAcctLabel');
    if (lbl) lbl.textContent = isDraw ? '인출 입금통장 (잔고 연동 · 선택)' : '상환 출금통장 (잔고 연동 · 선택)';
    const intWrap = document.getElementById('debtRepayInterestWrap');
    if (intWrap) intWrap.style.display = isRepay ? '' : 'none';
    if (isRepay || isDraw) {
      populateLiquidAccountSelect('debtRepayCashAcctSelect', null, null, isDraw ? '선택 안함 (입금통장 미연동)' : '선택 안함 (잔고 미연동 / 단독계좌)');
    }
  }

  if (repayTargetBox) {
    repayTargetBox.style.display = isStart ? 'none' : '';
    if (targetLabelEl) {
      targetLabelEl.textContent = isDraw ? '추가 인출할 한도대출 선택' : (isAdjust ? '잔고·금리·만기 관리 대상 선택' : '상환할 보유 부채 선택');
    }
    if (repayModeWrap) repayModeWrap.style.display = isRepay ? '' : 'none';
    if (adjModeWrap) adjModeWrap.style.display = isAdjust ? '' : 'none';
    if (targetGrid) targetGrid.style.gridTemplateColumns = isDraw ? '1fr' : '1.35fr 0.85fr';
    if (!isStart) refreshDebtRepayTargets();
  }

  if (isAdjust) {
    syncDebtAdjustFieldsVisibility();
  } else if (isStart) {
    const rateLbl = document.getElementById('debtRateLabel');
    if (rateLbl) rateLbl.textContent = isRentDep ? '전월세전환율 (연 %)' : '이율 (연 %)';
  }

  const submitBtn = document.getElementById('debtSubmitBtn');
  if (!editingDebtTxId && submitBtn) {
    const btnTextMap = { start: '부채 저장하기', draw: '추가인출 저장', repay: '상환 저장하기', adjust: '기준점·금리 저장' };
    const btnColMap = { start: 'var(--col-debt)', draw: 'var(--col-expense)', repay: 'var(--col-income)', adjust: 'var(--col-teal)' };
    submitBtn.textContent = btnTextMap[act] || '부채 저장하기';
    submitBtn.style.background = btnColMap[act] || 'var(--col-debt)';
    submitBtn.style.borderColor = btnColMap[act] || 'var(--col-debt)';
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
  const isStartMode = ((document.getElementById('debtActionType') && document.getElementById('debtActionType').value) || 'start') === 'start';
  if (loanKindBox) loanKindBox.style.display = (isStartMode && !isRentDeposit) ? '' : 'none';
  const schedLinkBox = document.getElementById('debtScheduleLinkBox');
  if (schedLinkBox) schedLinkBox.style.display = (isStartMode && !isRentDeposit) ? '' : 'none';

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
  const isStart = ((document.getElementById('debtActionType') && document.getElementById('debtActionType').value) || 'start') === 'start';
  const isCreditLine = isStart && repayType === 'credit_line';
  const limWrap = document.getElementById('debtCreditLimitWrap');
  if (limWrap && isStart) limWrap.style.display = isCreditLine ? '' : 'none';
  const clOptsWrap = document.getElementById('debtCreditLineOptsWrap');
  if (clOptsWrap) clOptsWrap.style.display = isCreditLine ? 'grid' : 'none';
  const payDayWrap = document.getElementById('debtPayDayWrap');
  if (payDayWrap && isStart) payDayWrap.style.display = isCreditLine ? 'none' : '';
  const amtLbl = document.getElementById('debtAmountLabel');
  const amtInp = document.getElementById('debtAmountInput');
  if (amtLbl && isStart) {
    amtLbl.textContent = isCreditLine ? '초기 사용잔액 (원 · 미사용 시 0원)' : '부채 금액 (원)';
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

  if (action === 'draw') {
    const rSel = document.getElementById('debtRepayTargetSelect');
    const rOpt = rSel && rSel.options[rSel.selectedIndex];
    const remBefore = (rOpt && Number(rOpt.dataset.rem)) || 0;
    const lim = (rOpt && Number(rOpt.dataset.limit)) || 0;
    const curRate = (rOpt && Number(rOpt.dataset.rate)) || 0;
    const remAfter = remBefore + amt;
    const usePct = lim > 0 ? ((remAfter / lim) * 100).toFixed(1) : '';
    const overWarn = (lim > 0 && remAfter > lim) ? ' <span style="color:var(--col-expense); font-weight:800;">(한도초과 주의)</span>' : '';
    const dayInt = curRate > 0 ? Math.round(remAfter * (curRate / 100) / 365) : 0;
    box.style.borderLeftColor = 'var(--col-expense)';
    box.innerHTML = `
      <span>추가 인출: <strong style="color:var(--col-expense);">+${fmtNum(amt)}원</strong> · 잔액 ${fmtNum(remBefore)}원 → <strong>${fmtNum(remAfter)}원</strong>${overWarn}</span>
      <span>${lim > 0 ? `한도 ${fmtCompact(lim)} (${usePct}%)` : `${bank}`}${dayInt > 0 ? ` · 일 이자 약 ${fmtNum(dayInt)}원` : ''}</span>
    `;
    return;
  }

  if (action === 'adjust') {
    const rSel = document.getElementById('debtRepayTargetSelect');
    const rOpt = rSel && rSel.options[rSel.selectedIndex];
    const remBefore = (rOpt && Number(rOpt.dataset.rem)) || 0;
    const oldRate = (rOpt && Number(rOpt.dataset.rate)) || 0;
    const oldLim = (rOpt && Number(rOpt.dataset.limit)) || 0;
    const adjMode = (document.getElementById('debtAdjustModeVal') && document.getElementById('debtAdjustModeVal').value) || 'snapshot';
    const newRate = parseNum(document.getElementById('debtRateInput') && document.getElementById('debtRateInput').value) || 0;
    const newLim = parseNum(document.getElementById('debtCreditLimitInput') && document.getElementById('debtCreditLimitInput').value) || 0;
    box.style.borderLeftColor = 'var(--col-teal)';
    if (adjMode === 'extend') {
      const newEnd = (document.getElementById('debtEndDateVal') && document.getElementById('debtEndDateVal').value) || '';
      const effR = newRate > 0 ? newRate : oldRate;
      const effL = newLim > 0 ? newLim : oldLim;
      box.innerHTML = `
        <span>만기 연장: ${(rOpt && rOpt.dataset.end) || '기존'} → <strong style="color:var(--col-asset);">${newEnd || '선택 필요'}</strong></span>
        <span>적용 이율 연 <strong>${effR.toFixed(2)}%</strong>${effL > 0 ? ` · 한도 ${fmtCompact(effL)}` : ''} · 잔액 ${fmtNum(remBefore)}원 유지</span>
      `;
    } else if (adjMode === 'close') {
      box.style.borderLeftColor = 'var(--col-expense)';
      box.innerHTML = `
        <span><strong style="color:var(--col-expense);">한도대출 약정 해지</strong> (현재 잔액 ${fmtNum(remBefore)}원 → 0원 정산)</span>
        <span>해지일 이후 이자 계산 중단 · 활성 목록에서 종료 처리</span>
      `;
    } else if (adjMode === 'rate_change') {
      const effR = newRate > 0 ? newRate : oldRate;
      const effL = newLim > 0 ? newLim : oldLim;
      const dayInt = effR > 0 ? Math.round(remBefore * (effR / 100) / 365) : 0;
      box.innerHTML = `
        <span>금리 변경: 연 ${oldRate.toFixed(2)}% → <strong style="color:var(--col-teal);">연 ${effR.toFixed(2)}%</strong>${effL > 0 ? ` · 한도 ${fmtCompact(effL)}` : ''}</span>
        <span>현재 잔액 ${fmtNum(remBefore)}원 유지 · 일 이자 약 <strong>${fmtNum(dayInt)}원</strong></span>
      `;
    } else {
      const effR = newRate > 0 ? newRate : oldRate;
      const effL = newLim > 0 ? newLim : oldLim;
      const diff = amt - remBefore;
      const dayInt = effR > 0 ? Math.round(amt * (effR / 100) / 365) : 0;
      box.innerHTML = `
        <span>잔고 기준점 갱신: ${fmtNum(remBefore)}원 → <strong style="color:var(--col-teal);">${fmtNum(amt)}원</strong> (${diff >= 0 ? '+' : '-'}${fmtNum(Math.abs(diff))}원)</span>
        <span>연 ${effR.toFixed(2)}%${effL > 0 ? ` · 한도 ${fmtCompact(effL)}` : ''} · 일 이자 약 ${fmtNum(dayInt)}원</span>
      `;
    }
    return;
  }

  if (action === 'repay') {
    const rSel = document.getElementById('debtRepayTargetSelect');
    const rOpt = rSel && rSel.options[rSel.selectedIndex];
    const remBefore = (rOpt && Number(rOpt.dataset.rem)) || 0;
    const cumInt = (rOpt && Number(rOpt.dataset.cumint)) || 0;
    const isTargetCL = rOpt && rOpt.dataset.repayType === 'credit_line';
    const lim = (rOpt && Number(rOpt.dataset.limit)) || 0;
    const remAfter = Math.max(0, remBefore - amt);
    const rMode = isTargetCL ? '수시상환' : ((document.getElementById('debtRepayModeVal') && document.getElementById('debtRepayModeVal').value) === 'early' ? '조기상환' : '만기상환');
    const doneNote = isTargetCL
      ? ` · 상환 후 잔액 <strong>${fmtNum(remAfter)}원</strong>${lim > 0 ? ` (${((remAfter / lim) * 100).toFixed(1)}%)` : ''}`
      : (remBefore > 0 && remAfter === 0 ? ' · <strong style="color:var(--col-income);">상환완료</strong>' : (remBefore > 0 ? ` · 잔여 ${fmtNum(remAfter)}원` : ''));
    const intNote = cumInt > 0 ? ` · 누적 총이자 ${fmtNum(cumInt)}원` : '';
    const intPaidAmt = parseNum(document.getElementById('debtRepayInterestInput') && document.getElementById('debtRepayInterestInput').value) || 0;
    const totalOutAmt = amt + intPaidAmt;
    const payAcctVal = (document.getElementById('debtRepayCashAcctSelect') && document.getElementById('debtRepayCashAcctSelect').value) || '';
    let payAcctNote = '';
    if (payAcctVal) {
      const [pb, pa] = payAcctVal.split('|');
      const live = typeof getLiveCashBalanceForAccount === 'function' ? getLiveCashBalanceForAccount(pb, pa) : null;
      payAcctNote = live
        ? ` · ${pb} 잔고 ${fmtNum(live.balance)}원 → <strong style="color:var(--col-teal);">${fmtNum(live.balance - totalOutAmt)}원</strong>`
        : ` · 출금: ${pb} ${pa} (-${fmtNum(totalOutAmt)}원)`;
    }
    const intPaidTxt = intPaidAmt > 0 ? ` <span style="color:var(--col-debt); font-weight:700;">+ 별도이자 ${fmtNum(intPaidAmt)}원 (통장 -${fmtNum(totalOutAmt)}원)</span>` : '';
    box.style.borderLeftColor = 'var(--col-income)';
    box.innerHTML = `
      <span>${rMode} 원금: <strong style="color:var(--col-income);">-${fmtNum(amt)}원</strong>${intPaidTxt}${doneNote}</span>
      <span>${catVal === '__NEW__' ? '신규 부채' : catVal} · ${bank}${intNote}${payAcctNote}</span>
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
    const annualSaved = Math.round(amt * (rate / 100));
    const monthlySaved = Math.round(annualSaved / 12);
    const propName = document.getElementById('debtPropertySelect').value || '임대 물건';
    box.innerHTML = `
      <span>보증금: <strong style="color:var(--col-debt);">+${fmtNum(amt)}원</strong> (${propName} · 전환율 ${rate.toFixed(2)}%)</span>
      <span>무이자 절감효과: <strong style="color:var(--col-teal);">연 약 +${fmtNum(annualSaved)}원</strong> (월 약 ${fmtNum(monthlySaved)}원 환산 · 레버리지 반영)</span>
    `;
    return;
  }

  const monthlyRate = (rate / 100) / 12;
  let monthlyPayment = 0;
  let payLabel = '';
  if (repayType === 'bullet') {
    monthlyPayment = Math.round(amt * monthlyRate);
    const totalCalc = (typeof calcDailyLoanInterestBetween === 'function' && endIso > startIso)
      ? calcDailyLoanInterestBetween(startIso, endIso, amt, rate)
      : { days: 0, interest: 0 };
    if (totalCalc.days > 0) {
      const nextMoDate = new Date(Number(startIso.slice(0, 4)), Number(startIso.slice(5, 7)), 1);
      const maxNextD = new Date(nextMoDate.getFullYear(), nextMoDate.getMonth() + 1, 0).getDate();
      const pdInp = Number(document.getElementById('debtPayDayInput') && document.getElementById('debtPayDayInput').value) || contractDay;
      const firstPayD = Math.max(1, Math.min(maxNextD, pdInp));
      const firstPayStr = `${nextMoDate.getMonth() + 1}/${firstPayD}`;
      payLabel = `총 ${totalCalc.days}일 일할이자 <strong style="color:var(--col-debt);">약 ${fmtNum(totalCalc.interest)}원</strong> (월 약 ${fmtNum(monthlyPayment)}원 · 첫 납입 ${firstPayStr})`;
    } else {
      payLabel = `월 이자 약 <strong style="color:var(--col-debt);">${fmtNum(monthlyPayment)}원</strong> (만기일시 · ${months}개월)`;
    }
  } else if (repayType === 'credit_line') {
    const cLim = parseNum(document.getElementById('debtCreditLimitInput') && document.getElementById('debtCreditLimitInput').value) || 0;
    const usePct = cLim > 0 ? ((amt / cLim) * 100).toFixed(1) : '';
    const limNote = cLim > 0 ? ` · 한도 ${fmtCompact(cLim)} (${usePct}%)` : '';
    const intDay = Number(document.getElementById('debtInterestDayInput') && document.getElementById('debtInterestDayInput').value) || 25;
    const intMode = (document.getElementById('debtInterestModeVal') && document.getElementById('debtInterestModeVal').value) === 'separate' ? '별도납부' : '원금가산';
    const dailyInt = Math.round(amt * (rate / 100) / 365);
    monthlyPayment = Math.round(amt * (rate / 100) * (30 / 365));
    payLabel = `일할 이자 약 <strong style="color:var(--col-debt);">일 ${fmtNum(dailyInt)}원 / 월 ${fmtNum(monthlyPayment)}원</strong>${limNote} · 매월 ${intDay}일 ${intMode}`;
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

  const sPayVal = (document.getElementById('debtPayCashAcctSelect') && document.getElementById('debtPayCashAcctSelect').value) || '';
  const sAutoChk = !!(document.getElementById('debtAutoSyncCashChk') && document.getElementById('debtAutoSyncCashChk').checked);
  const sPayDay = Number(document.getElementById('debtPayDayInput') && document.getElementById('debtPayDayInput').value) || contractDay;
  const sLinkNote = sPayVal ? ` · 출금 ${sPayVal.replace('|', ' ')}(매월 ${sPayDay}일${sAutoChk ? ' · 자동차감' : ''})` : '';
  box.innerHTML = `
    <span>부채금액: <strong style="color:var(--col-debt);">+${fmtNum(amt)}원</strong> (연 ${rate.toFixed(2)}%)</span>
    <span>${payLabel} · ${bank}${sLinkNote}</span>
  `;
}

function applyDebtTransactionDelta(tx, sign) {
  if (!tx || tx.action === 'adjust') return;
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
  if (document.getElementById('debtInterestDayInput')) document.getElementById('debtInterestDayInput').value = '25';
  if (document.getElementById('debtPayDayInput')) document.getElementById('debtPayDayInput').value = '';
  if (document.getElementById('debtAutoSyncCashChk')) document.getElementById('debtAutoSyncCashChk').checked = false;
  if (document.getElementById('debtRepayInterestInput')) document.getElementById('debtRepayInterestInput').value = '';
  setDebtInterestModeUI('capitalize');
  setDebtAdjustModeUI('snapshot');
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
  if (tx.action && tx.action !== 'start' && tx.targetDebtId) {
    refreshDebtRepayTargets(tx.targetDebtId);
  }
  if (tx.action === 'adjust') {
    setDebtAdjustModeUI(tx.adjustMode || 'snapshot');
    if (tx.adjustMode === 'extend' && tx.endDate) setDebtEndDateValue(tx.endDate);
  }
  if (tx.action === 'repay' || tx.action === 'draw') {
    populateLiquidAccountSelect('debtRepayCashAcctSelect', tx.payBank || '', tx.payAccount || '', tx.action === 'draw' ? '선택 안함 (입금통장 미연동)' : '선택 안함 (잔고 미연동 / 단독계좌)');
    if (document.getElementById('debtRepayInterestInput')) {
      setCommaVal('debtRepayInterestInput', tx.interestPaid || '', false);
    }
  }
  if ((tx.action || 'start') === 'start') {
    if (document.getElementById('debtPayDayInput')) document.getElementById('debtPayDayInput').value = tx.payDay || '';
    if (document.getElementById('debtAutoSyncCashChk')) document.getElementById('debtAutoSyncCashChk').checked = !!tx.autoSyncCash;
    populateLiquidAccountSelect('debtPayCashAcctSelect', tx.payBank || '', tx.payAccount || '', '선택 안함 (수동 상환)');
    populateLiquidAccountSelect('debtDisburseCashAcctSelect', tx.disburseBank || '', tx.disburseAccount || '', '선택 안함 (입금 미연동)');
  }
  if (document.getElementById('debtInterestDayInput')) {
    document.getElementById('debtInterestDayInput').value = tx.interestDay || 25;
  }
  setDebtInterestModeUI(tx.interestMode || 'capitalize');
  setCommaVal('debtAmountInput', (tx.amount === 0 && (tx.repayType === 'credit_line' || tx.action === 'adjust')) ? '0' : (tx.amount || ''), false);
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

  const cats = [...new Set([...getDebtCategoryList(), ...(state.debtTransactions || []).map(t => t.category)].filter(Boolean))];
  catSel.innerHTML = `<option value="ALL">전체 부채종류</option>` + cats.map(c => `<option value="${c}">${c}</option>`).join('');
  if (cats.includes(prevCat)) catSel.value = prevCat;

  const banks = [...new Set([...getDebtAccountsMap().keys(), ...(state.debtTransactions || []).map(t => t.bank)].filter(Boolean))];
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
  const fDateMode = (document.getElementById('debtFilterDateMode') && document.getElementById('debtFilterDateMode').value) || 'all';
  const fMemoEl = document.getElementById('debtFilterMemo');
  const fMemo = (fMemoEl && fMemoEl.value || '').trim();
  const fMemoClr = document.getElementById('debtFilterMemoClear');
  if (fMemoClr) fMemoClr.style.display = (fMemoEl && fMemoEl.value) ? '' : 'none';

  const curYM = ymKey(state.currentYear, state.currentMonth);
  const prevYMObj = getPrevYM(state.currentYear, state.currentMonth, 1);
  const prevYM = ymKey(prevYMObj.y, prevYMObj.m);
  const curYearPrefix = `${state.currentYear}-`;
  const moWrap = document.getElementById('debtFilterMonthWrap');
  if (moWrap) moWrap.style.display = fDateMode === 'custom_month' ? 'inline-flex' : 'none';
  if (fDateMode === 'custom_month') {
    if (!debtFilterCustomMonth) debtFilterCustomMonth = curYM;
    const moTxt = document.getElementById('debtFilterMonthText');
    if (moTxt) moTxt.textContent = typeof formatYMDisplay === 'function' ? formatYMDisplay(debtFilterCustomMonth) : debtFilterCustomMonth;
  }

  const hideMaturedChk = document.getElementById('debtFilterHideMaturedChk');
  const hideMaturedLbl = document.getElementById('debtFilterHideMaturedLbl');
  const hideMatured = typeof uiSessionState !== 'undefined'
    ? !!uiSessionState.hideMaturedDebts
    : (hideMaturedChk ? !!hideMaturedChk.checked : true);
  if (hideMaturedChk) hideMaturedChk.checked = hideMatured;

  const hasFilter = fAction !== 'ALL' || fCat !== 'ALL' || fBank !== 'ALL' || fRepay !== 'ALL' || fDateMode !== 'all' || Boolean(fMemo);
  document.getElementById('debtFilterResetBtn').style.display = hasFilter ? '' : 'none';

  const doneDebtParentIds = new Set();
  (state.debtTransactions || []).forEach(tx => {
    if (!tx || (tx.action || 'start') !== 'start') return;
    const isCL = tx.repayType === 'credit_line';
    const rem = tx._remainingBalance !== undefined ? Number(tx._remainingBalance) : (Number(tx.amount) || 0);
    if (tx._isFullyRepaid || tx._isClosed || (!isCL && rem <= 0)) {
      if (tx.id) doneDebtParentIds.add(tx.id);
    }
  });
  const isMaturedDebtRow = (tx) => {
    if (!tx) return false;
    const act = tx.action || 'start';
    if (act === 'start') return doneDebtParentIds.has(tx.id);
    if (tx.targetDebtId && doneDebtParentIds.has(tx.targetDebtId)) return true;
    return false;
  };

  let list = (state.debtTransactions || []).slice();
  if (fAction !== 'ALL') list = list.filter(tx => (tx.action || 'start') === fAction);
  if (fCat !== 'ALL') list = list.filter(tx => tx.category === fCat);
  if (fBank !== 'ALL') list = list.filter(tx => tx.bank === fBank);
  if (fRepay !== 'ALL') list = list.filter(tx => tx.repayType === fRepay);
  if (fDateMode === 'month') list = list.filter(tx => (tx.startDate || '').startsWith(curYM));
  else if (fDateMode === 'prev_month') list = list.filter(tx => (tx.startDate || '').startsWith(prevYM));
  else if (fDateMode === 'custom_month' && debtFilterCustomMonth) list = list.filter(tx => (tx.startDate || '').startsWith(debtFilterCustomMonth));
  else if (fDateMode === 'year') list = list.filter(tx => (tx.startDate || '').startsWith(curYearPrefix));
  if (fMemo) list = list.filter(tx => matchesMemoKeyword(fMemo, [tx.memo, tx.propertyName, tx.creditor, tx.category, tx.bank, tx.account, tx.collateralAsset]));

  const maturedDebtMatchCnt = list.filter(isMaturedDebtRow).length;
  if (hideMaturedLbl) {
    hideMaturedLbl.textContent = maturedDebtMatchCnt > 0 ? `만기·상환완료 숨기기 (${maturedDebtMatchCnt})` : '만기·상환완료 숨기기';
  }
  if (hideMatured) {
    list = list.filter(tx => !isMaturedDebtRow(tx));
  }

  list.sort((a, b) => (a.startDate !== b.startDate ? (b.startDate || '').localeCompare(a.startDate || '') : (b.createdAt || 0) - (a.createdAt || 0)));

  const activeRemSum = list
    .filter(t => (t.action || 'start') === 'start')
    .reduce((s, t) => s + (t._remainingBalance !== undefined ? Math.max(0, Number(t._remainingBalance) || 0) : (Number(t.amount) || 0)), 0);
  const summaryEl = document.getElementById('debtFilterSummary');
  if (summaryEl) summaryEl.textContent = `${list.length}건 · 현재잔액 합계 ${fmtNum(activeRemSum)}원`;

  if (!list.length) {
    el.innerHTML = '<div style="color:var(--text-muted); font-size:12.5px; padding:12px 4px; text-align:center;">조건에 맞는 부채 내역이 없습니다.</div>';
    return;
  }

  const logSt = typeof getRecentLogPanelState === 'function' ? getRecentLogPanelState('debt') : { limit: 20 };
  const visibleList = list.slice(0, logSt.limit);
  el.innerHTML = visibleList.map(tx => {
    const act = tx.action || 'start';
    const isStart = act === 'start';
    const isDraw = act === 'draw';
    const isRepay = act === 'repay';
    const isAdjust = act === 'adjust';
    const isRent = tx.category === '임대보증금';
    const annSavedAmt = (isStart && isRent) ? Math.round((Number(tx.amount) || 0) * ((Number(tx.rate) || 0) / 100)) : 0;
    const propTag = tx.propertyName ? ` · ${tx.propertyName}` : '';
    const virtNote = annSavedAmt > 0 ? ` · 무이자 절감 연 약 ${fmtCompact(annSavedAmt)}` : '';
    const dateStr = isStart ? `${tx.startDate} ~ ${tx.endDate}` : tx.startDate;
    const effRate = (isStart && tx._effectiveRate !== undefined) ? Number(tx._effectiveRate) : Number(tx.rate || 0);
    const effLim = (isStart && tx._effectiveCreditLimit !== undefined) ? Number(tx._effectiveCreditLimit) : Number(tx.creditLimit || 0);
    const effEndDisp = (isStart && tx._effectiveEndDate) ? tx._effectiveEndDate : tx.endDate;
    const effDateStr = isStart ? `${tx.startDate} ~ ${effEndDisp}` : tx.startDate;
    const ratePart = isStart
      ? ` | ${isRent ? '전환율' : '연'} ${effRate.toFixed(2)}% · ${REPAY_LABELS[tx.repayType] || '만기일시'}${tx.repayType === 'credit_line' ? ` (${tx.interestMode === 'separate' ? '별도납부' : '원금가산'} · ${tx.interestDay || 25}일)` : ''}`
      : (isAdjust
          ? (tx.adjustMode === 'rate_change'
              ? ` | 변경금리 연 ${Number(tx.rate || 0).toFixed(2)}%${Number(tx.creditLimit) > 0 ? ` · 한도 ${fmtCompact(tx.creditLimit)}` : ''}`
              : (tx.adjustMode === 'extend'
                  ? ` | 연장 만기일 ${tx.endDate || '-'}${Number(tx.rate) > 0 ? ` · 연 ${Number(tx.rate).toFixed(2)}%` : ''}`
                  : (tx.adjustMode === 'close' ? ' | 약정 해지 (종료)' : ` | 잔고 기준점 재설정${Number(tx.rate) > 0 ? ` · 연 ${Number(tx.rate).toFixed(2)}%` : ''}`)))
          : ((isRepay || isDraw) && tx.payBank && tx.payAccount ? ` | ${isDraw ? '입금통장' : '출금통장'}: ${tx.payBank} ${tx.payAccount}${isRepay && Number(tx.interestPaid) > 0 ? ` (별도이자 ${fmtNum(tx.interestPaid)}원)` : ''}` : (isRepay && Number(tx.interestPaid) > 0 ? ` | 별도이자 ${fmtNum(tx.interestPaid)}원` : '')));
    const startLinkNote = (isStart && !isRent && tx.payBank && tx.payAccount)
      ? ` · 출금 ${tx.payBank} ${tx.payAccount}(${tx.repayType === 'credit_line' ? (tx.interestDay || 25) : (tx.payDay || (tx.startDate ? Number(tx.startDate.slice(8, 10)) : 14))}일${tx.autoSyncCash ? ' · 자동차감' : ''})`
      : '';
    const isFullyDone = isStart && !!tx._isFullyRepaid;
    const loanKindBadge = (isStart && !isRent && tx.loanKind)
      ? `<span class="cat-mgr-count">${tx.loanKind === 'collateral' ? `담보(${tx.collateralAsset || tx.collateralType || '자산'})` : '신용'}</span>`
      : '';
    const repayModeBadge = (isRepay && tx.repayMode)
      ? `<span class="cat-mgr-count" style="color:var(--col-income); border-color:var(--col-income);">${tx.repayMode === 'early' ? '조기/수시상환' : '만기상환'}</span>`
      : '';
    const doneBadge = isFullyDone
      ? `<span class="disposed-pill matured">${tx._repayModeLabel || (tx._isClosed ? '약정해지' : '상환완료')}</span>`
      : ((isStart && tx._isOverdue) ? `<span class="overdue-pill">만기경과</span>` : '');
    const remBal = (isStart && tx._remainingBalance !== undefined) ? Number(tx._remainingBalance) : (Number(tx.amount) || 0);
    const remNote = (isStart && !isRent && !isFullyDone && (remBal !== (Number(tx.amount) || 0) || tx.repayType === 'credit_line'))
      ? ` · 현재잔액 <strong>${fmtNum(remBal)}원</strong>`
      : '';
    const clLimNote = (isStart && tx.repayType === 'credit_line' && effLim > 0)
      ? ` · 한도 ${fmtCompact(effLim)} (${((remBal / effLim) * 100).toFixed(1)}%)`
      : '';
    const cumIntNote = (isStart && !isRent && (Number(tx._cumulativeInterest) || 0) > 0)
      ? ` · 누적총이자 <strong style="color:var(--col-debt);">${fmtNum(tx._cumulativeInterest)}원</strong>`
      : '';

    const actBadgeCol = isRepay ? 'var(--col-income)' : (isDraw ? 'var(--col-expense)' : (isAdjust ? (tx.adjustMode === 'close' ? 'var(--col-slate)' : (tx.adjustMode === 'extend' ? 'var(--col-asset)' : 'var(--col-teal)')) : 'var(--col-debt)'));
    const actBadgeLbl = isAdjust
      ? (tx.adjustMode === 'rate_change' ? '금리변경' : (tx.adjustMode === 'extend' ? '만기연장' : (tx.adjustMode === 'close' ? '약정해지' : '잔고갱신')))
      : (DEBT_ACTION_LABELS[act] || act);
    const amtColor = isRepay ? 'var(--col-income)' : (isAdjust ? (tx.adjustMode === 'close' ? 'var(--col-slate)' : 'var(--col-teal)') : (isDraw ? 'var(--col-expense)' : ((Number(tx.amount) || 0) === 0 ? 'var(--text-muted)' : 'var(--col-debt)')));
    const amtText = isAdjust
      ? (tx.adjustMode === 'rate_change' ? `연 ${Number(tx.rate || 0).toFixed(2)}%` : (tx.adjustMode === 'extend' ? `~${(tx.endDate || '').slice(2).replace(/-/g, '.')}` : (tx.adjustMode === 'close' ? '해지(0원)' : `=${fmtNum(tx.amount)}원`)))
      : ((Number(tx.amount) || 0) === 0 ? '0원' : `${isRepay ? '-' : '+'}${fmtNum(tx.amount)}원`);

    return `
      <div class="log-row-item ${editingDebtTxId === tx.id ? 'editing-row' : ''}" style="${isFullyDone ? 'opacity:0.62;' : ''}" data-edit-debttx="${tx.id}">
        <div class="log-left">
          <div class="log-top-line">
            <span class="tx-badge" style="background:${actBadgeCol};">${actBadgeLbl}</span>
            <span class="tx-badge" style="background:var(--col-slate);">${escapeHtml(tx.category)}</span>${loanKindBadge}${repayModeBadge}${doneBadge}
            <span style="font-size:11px; color:var(--text-muted); font-weight:700;">${escapeHtml(effDateStr)}</span>${((tx.startDate || '').slice(0, 7) > ymKey(state.currentYear, state.currentMonth)) ? '<span class="future-pill">예정</span>' : ''}
            <strong>${escapeHtml(tx.propertyName || tx.creditor || tx.bank)}</strong>
            <span style="font-size:11px; color:var(--text-muted);">(${escapeHtml(tx.debtor)})</span>
          </div>
          <div class="log-sub-line">
            ${escapeHtml(tx.bank)} · ${escapeHtml(tx.account)}${propTag}${ratePart}${startLinkNote}${remNote}${clLimNote}${cumIntNote}${virtNote}${tx.memo ? ` | ${escapeHtml(tx.memo)}` : ''}
          </div>
        </div>
        <div class="log-right">
          <div class="log-amount" style="color:${amtColor};">${amtText}</div>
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
      const executeDelete = () => {
        if (tx) applyDebtTransactionDelta(tx, -1);
        state.debtTransactions = state.debtTransactions.filter(t => t.id !== id);
        if (editingDebtTxId === id) resetDebtEditMode();
        recomputeAllDerivedLedgers();
        saveState();
        renderAll();
        showToast('부채 내역이 삭제되었습니다.');
      };
      if (tx && typeof openDeleteConfirmModal === 'function') {
        const act = tx.action || 'start';
        const actLbl = act === 'adjust' ? (tx.adjustMode === 'rate_change' ? '금리변경' : '잔고갱신') : (DEBT_ACTION_LABELS[act] || act);
        const valTxt = (act === 'adjust' && tx.adjustMode === 'rate_change')
          ? `연 ${Number(tx.rate || 0).toFixed(2)}%`
          : `${act === 'repay' ? '-' : (act === 'adjust' ? '=' : '+')}${fmtNum(tx.amount)}원`;
        const childCnt = act === 'start'
          ? (state.debtTransactions || []).filter(c => c.targetDebtId === tx.id).length
          : 0;
        openDeleteConfirmModal({
          tag: '부채 삭제',
          title: '부채 내역을 삭제할까요?',
          rows: [
            { label: '날짜', value: tx.startDate || '-' },
            { label: '구분 / 금액', value: `${actLbl} · ${valTxt}`, highlight: true },
            { label: '금융사 · 계좌', value: `${tx.bank || ''} · ${tx.account || ''}`.trim() },
            { label: '부채종류', value: `${tx.category || ''}${tx.propertyName ? ` (${tx.propertyName})` : ''}` },
            { label: '적요 (메모)', value: (tx.memo || '').trim() || '-' }
          ],
          note: childCnt > 0 ? `주의: 이 대출에 연결된 인출/상환/갱신 내역 ${childCnt}건이 있습니다. 삭제 전 확인해 주세요.` : '삭제한 내역은 되돌릴 수 없습니다.'
        }, executeDelete);
      } else {
        executeDelete();
      }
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
document.querySelectorAll('#debtInterestModeSeg [data-int-mode]').forEach(btn => {
  btn.addEventListener('click', () => setDebtInterestModeUI(btn.dataset.intMode));
});
document.querySelectorAll('#debtAdjustModeSeg [data-adj-mode]').forEach(btn => {
  btn.addEventListener('click', () => setDebtAdjustModeUI(btn.dataset.adjMode));
});
const debtIntDayEl = document.getElementById('debtInterestDayInput');
if (debtIntDayEl) debtIntDayEl.addEventListener('input', updateDebtPreview);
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
const debtRepayCashEl = document.getElementById('debtRepayCashAcctSelect');
if (debtRepayCashEl) debtRepayCashEl.addEventListener('change', updateDebtPreview);
['debtPayDayInput', 'debtPayCashAcctSelect', 'debtDisburseCashAcctSelect', 'debtAutoSyncCashChk', 'debtRepayInterestInput'].forEach(id => {
  const el = document.getElementById(id);
  if (el) {
    el.addEventListener('input', updateDebtPreview);
    el.addEventListener('change', updateDebtPreview);
  }
});
const debtFillSchedBtnEl = document.getElementById('debtFillSchedBtn');
if (debtFillSchedBtnEl) {
  debtFillSchedBtnEl.addEventListener('click', () => {
    const rSel = document.getElementById('debtRepayTargetSelect');
    const loanId = rSel ? rSel.value : '';
    const loanTx = (state.debtTransactions || []).find(t => t && t.id === loanId);
    if (!loanTx || typeof getLoanScheduledPaymentForMonth !== 'function') {
      showToast('먼저 상환할 보유 대출을 선택하세요.');
      return;
    }
    const dt = (document.getElementById('debtStartDateVal') && document.getElementById('debtStartDateVal').value) || getTodayISO();
    const [yy, mm] = dt.split('-').map(Number);
    const sched = getLoanScheduledPaymentForMonth(loanTx, yy, mm, state.debtTransactions || []);
    if (!sched.hasPayment) {
      showToast(`${yy}.${pad2(mm)} 예정 상환액이 없습니다.`);
      return;
    }
    setCommaVal('debtAmountInput', sched.principal, false);
    setCommaVal('debtRepayInterestInput', sched.interest, false);
    if (loanTx.payBank && loanTx.payAccount) {
      populateLiquidAccountSelect('debtRepayCashAcctSelect', loanTx.payBank, loanTx.payAccount, '선택 안함 (잔고 미연동 / 단독계좌)');
    }
    updateDebtPreview();
    showToast(`${yy}.${pad2(mm)} 예정 채움: 원금 ${fmtNum(sched.principal)} + 이자 ${fmtNum(sched.interest)}원`);
  });
}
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

const rerenderDebtFilter = () => { if (typeof resetRecentLogLimit === 'function') resetRecentLogLimit('debt'); renderDebtRecentLogs(); };
const debtHideMatEl = document.getElementById('debtFilterHideMaturedChk');
if (debtHideMatEl) {
  debtHideMatEl.addEventListener('change', () => {
    if (typeof uiSessionState !== 'undefined') uiSessionState.hideMaturedDebts = !!debtHideMatEl.checked;
    rerenderDebtFilter();
    if (typeof renderDebtAnalysisTab === 'function' && typeof activeInvestSubTab !== 'undefined' && activeInvestSubTab === 'debt') renderDebtAnalysisTab();
  });
}
document.getElementById('debtFilterAction').addEventListener('change', rerenderDebtFilter);
document.getElementById('debtFilterCat').addEventListener('change', rerenderDebtFilter);
document.getElementById('debtFilterBank').addEventListener('change', rerenderDebtFilter);
document.getElementById('debtFilterRepay').addEventListener('change', rerenderDebtFilter);
const debtDateModeEl = document.getElementById('debtFilterDateMode');
if (debtDateModeEl) {
  debtDateModeEl.addEventListener('change', e => {
    if (typeof resetRecentLogLimit === 'function') resetRecentLogLimit('debt');
    if (e.target.value === 'custom_month') {
      const needOpen = !debtFilterCustomMonth;
      if (!debtFilterCustomMonth) debtFilterCustomMonth = ymKey(state.currentYear, state.currentMonth);
      renderDebtRecentLogs();
      if (needOpen && typeof openYearMonthPicker === 'function') {
        openYearMonthPicker(debtFilterCustomMonth, ym => { debtFilterCustomMonth = ym; rerenderDebtFilter(); });
      }
    } else {
      renderDebtRecentLogs();
    }
  });
}
const debtMoPickBtn = document.getElementById('debtFilterMonthPickBtn');
if (debtMoPickBtn) {
  debtMoPickBtn.addEventListener('click', () => {
    if (typeof openYearMonthPicker === 'function') {
      openYearMonthPicker(debtFilterCustomMonth || ymKey(state.currentYear, state.currentMonth), ym => { debtFilterCustomMonth = ym; rerenderDebtFilter(); });
    }
  });
}
const debtMoPrevBtn = document.getElementById('debtFilterMonthPrev');
if (debtMoPrevBtn) {
  debtMoPrevBtn.addEventListener('click', () => {
    debtFilterCustomMonth = shiftYMString(debtFilterCustomMonth || ymKey(state.currentYear, state.currentMonth), -1);
    rerenderDebtFilter();
  });
}
const debtMoNextBtn = document.getElementById('debtFilterMonthNext');
if (debtMoNextBtn) {
  debtMoNextBtn.addEventListener('click', () => {
    debtFilterCustomMonth = shiftYMString(debtFilterCustomMonth || ymKey(state.currentYear, state.currentMonth), 1);
    rerenderDebtFilter();
  });
}
if (typeof bindRecentMemoSearchInput === 'function') {
  bindRecentMemoSearchInput('debtFilterMemo', 'debtFilterMemoClear', 'debt', renderDebtRecentLogs);
}
document.getElementById('debtFilterResetBtn').addEventListener('click', () => {
  document.getElementById('debtFilterAction').value = 'ALL';
  document.getElementById('debtFilterCat').value = 'ALL';
  document.getElementById('debtFilterBank').value = 'ALL';
  document.getElementById('debtFilterRepay').value = 'ALL';
  if (document.getElementById('debtFilterDateMode')) document.getElementById('debtFilterDateMode').value = 'all';
  debtFilterCustomMonth = '';
  if (document.getElementById('debtFilterMemo')) document.getElementById('debtFilterMemo').value = '';
  if (typeof resetRecentLogLimit === 'function') resetRecentLogLimit('debt');
  renderDebtRecentLogs();
});

document.getElementById('debtEntryForm').addEventListener('submit', e => {
  e.preventDefault();
  const action = document.getElementById('debtActionType').value || 'start';
  const isStart = action === 'start';
  const isDraw = action === 'draw';
  const isRepay = action === 'repay';
  const isAdjust = action === 'adjust';
  const adjustMode = isAdjust ? ((document.getElementById('debtAdjustModeVal') && document.getElementById('debtAdjustModeVal').value) || 'snapshot') : '';

  const repayTypeCur = isStart ? (document.getElementById('debtRepayType').value || 'bullet') : '';
  const isCreditLineStart = isStart && repayTypeCur === 'credit_line';
  const rawAmtStr = String(document.getElementById('debtAmountInput').value || '').trim();
  const amt = (isAdjust && adjustMode !== 'snapshot') ? 0 : (rawAmtStr === '' ? 0 : (parseNum(rawAmtStr) || 0));
  const rateVal = (isStart || (isAdjust && adjustMode !== 'close')) ? (parseNum(document.getElementById('debtRateInput').value) || 0) : 0;
  const limitVal = (isCreditLineStart || (isAdjust && adjustMode !== 'close')) ? (parseNum(document.getElementById('debtCreditLimitInput') && document.getElementById('debtCreditLimitInput').value) || 0) : 0;
  const endDateVal = (isStart || (isAdjust && adjustMode === 'extend'))
    ? (document.getElementById('debtEndDateVal').value || getOneYearLaterISO(getTodayISO()))
    : '';

  if (isAdjust && adjustMode === 'rate_change') {
    if (!(rateVal > 0) && !(limitVal > 0)) { showToast('변경할 이율(%) 또는 약정한도액을 입력하세요.'); return; }
  } else if (isAdjust && adjustMode === 'extend') {
    if (!endDateVal) { showToast('연장 만기일을 선택하세요.'); return; }
  } else if (isAdjust && adjustMode === 'close') {
    // 약정 해지는 금액 입력 불필요
  } else if (isCreditLineStart || (isAdjust && adjustMode === 'snapshot')) {
    if (amt < 0 || !Number.isFinite(amt)) { showToast('올바른 사용 잔액을 입력하세요.'); return; }
  } else {
    if (!(amt > 0)) { showToast('금액을 입력하세요.'); return; }
  }
  if (typeof isSafeKrwAmount === 'function' && (!isSafeKrwAmount(amt) || !isSafeKrwAmount(limitVal))) {
    showToast('입력 가능한 최대 금액(999조 원 이하 · 15자리)을 초과했습니다.', { type: 'warn' });
    return;
  }

  const targetDebtId = (!isStart && document.getElementById('debtRepayTargetSelect'))
    ? (document.getElementById('debtRepayTargetSelect').value || '')
    : '';
  if ((isDraw || isAdjust) && !targetDebtId) {
    showToast('대상 한도대출을 먼저 선택하세요.');
    return;
  }

  const catSelVal = document.getElementById('debtCatSelect').value;
  const category = catSelVal === '__NEW__' ? document.getElementById('debtNewCatInput').value.trim() : catSelVal;
  if (!category) { showToast('신규 부채종류명을 입력하세요.'); return; }

  const isRentDeposit = category === '임대보증금';
  const propertyName = isRentDeposit ? (document.getElementById('debtPropertySelect').value || '') : '';
  const bank = document.getElementById('debtBankSelect').value;
  const acctSelVal = document.getElementById('debtAcctSelect').value;
  const account = acctSelVal === '__CUSTOM__' ? (document.getElementById('debtCustomAcctInput').value.trim() || '직접입력') : acctSelVal;

  const loanKind = (isStart && !isRentDeposit)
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
  const repayMode = (isRepay && document.getElementById('debtRepayModeVal'))
    ? (document.getElementById('debtRepayModeVal').value || 'maturity')
    : '';
  const interestDay = isCreditLineStart
    ? Math.max(1, Math.min(31, Number(document.getElementById('debtInterestDayInput') && document.getElementById('debtInterestDayInput').value) || 25))
    : 0;
  const interestMode = isCreditLineStart
    ? ((document.getElementById('debtInterestModeVal') && document.getElementById('debtInterestModeVal').value) || 'capitalize')
    : '';

  let payBank = '', payAccount = '', disburseBank = '', disburseAccount = '', payDayVal = 0, autoSyncCash = false, interestPaidVal = 0;
  if (isStart && !isRentDeposit) {
    const startPayVal = (document.getElementById('debtPayCashAcctSelect') && document.getElementById('debtPayCashAcctSelect').value) || '';
    if (startPayVal) [payBank, payAccount] = startPayVal.split('|');
    const disbVal = (document.getElementById('debtDisburseCashAcctSelect') && document.getElementById('debtDisburseCashAcctSelect').value) || '';
    if (disbVal) [disburseBank, disburseAccount] = disbVal.split('|');
    const rawPd = Number(document.getElementById('debtPayDayInput') && document.getElementById('debtPayDayInput').value) || 0;
    payDayVal = rawPd >= 1 && rawPd <= 31 ? Math.round(rawPd) : 0;
    autoSyncCash = !!(document.getElementById('debtAutoSyncCashChk') && document.getElementById('debtAutoSyncCashChk').checked && payBank && payAccount);
  } else if (isRepay || isDraw) {
    const repayCashVal = (document.getElementById('debtRepayCashAcctSelect') && document.getElementById('debtRepayCashAcctSelect').value) || '';
    if (repayCashVal) [payBank, payAccount] = repayCashVal.split('|');
    if (isRepay) {
      interestPaidVal = Math.max(0, Math.round(parseNum(document.getElementById('debtRepayInterestInput') && document.getElementById('debtRepayInterestInput').value) || 0));
    }
  }
  const prevDebtObj = editingDebtTxId ? state.debtTransactions.find(t => t.id === editingDebtTxId) : null;

  const txObj = {
    id: editingDebtTxId || `dtx_${Date.now()}`,
    action,
    adjustMode,
    startDate: document.getElementById('debtStartDateVal').value || getTodayISO(),
    endDate: endDateVal,
    debtor: document.getElementById('debtorSelect').value,
    creditor: document.getElementById('creditorInput').value.trim(),
    category,
    propertyName,
    bank,
    account,
    amount: amt,
    interestPaid: interestPaidVal,
    rate: rateVal,
    repayType: repayTypeCur,
    creditLimit: limitVal,
    interestDay,
    interestMode,
    payDay: payDayVal,
    autoSyncCash,
    loanKind,
    collateralType: colType,
    collateralAsset: colAsset,
    targetDebtId,
    repayMode,
    sourceSchedKey: (prevDebtObj && prevDebtObj.sourceSchedKey) || '',
    schedYM: (prevDebtObj && prevDebtObj.schedYM) || '',
    payBank: payBank || '',
    payAccount: payAccount || '',
    disburseBank: disburseBank || '',
    disburseAccount: disburseAccount || '',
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
    const toastMsg = isDraw
      ? '한도대출 추가인출 내역이 반영되었습니다.'
      : (isAdjust
          ? (adjustMode === 'rate_change'
              ? '금리·한도 변경이 반영되었습니다.'
              : (adjustMode === 'extend'
                  ? `만기일이 ${endDateVal}로 연장되었습니다.`
                  : (adjustMode === 'close' ? '한도대출 약정 해지가 반영되었습니다.' : '한도대출 잔고 기준점이 갱신되었습니다.')))
          : (isRepay
              ? (payBank ? `부채 상환이 반영되고 ${payBank} ${payAccount} 잔고에서 차감되었습니다.` : '부채 상환 내역이 반영되었습니다.')
              : (isRentDeposit ? '임대보증금이 등록되었습니다. (무이자 레버리지 분석에 자동 반영)' : '부채 내역이 저장되었습니다.')));
    showToast(toastMsg);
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

function isEtcAssetCategoryName(name) {
  const n = String(name || '').trim();
  if (!n) return false;
  return n === '대체/기타자산' || /대체|기타자산/.test(n);
}

function isRealEstateCategoryName(name) {
  return String(name || '').trim() === '부동산';
}

function getRealEstateSubcategoriesMap() {
  const map = new Map();
  const addPair = (subName, itemName) => {
    const s = String(subName || '').trim();
    const it = String(itemName || '').trim();
    if (!s) return;
    if (!map.has(s)) map.set(s, new Set());
    if (it) map.get(s).add(it);
  };

  // 1) 설정 › 분류에 등록된 부동산 중분류·소분류
  const reCat = ((state.categories && state.categories.asset) || []).find(c => c.id === 'ast_re' || c.name === '부동산');
  const subs = (reCat && Array.isArray(reCat.subcategories) && reCat.subcategories.length)
    ? reCat.subcategories
    : [{ name: '오피스텔', items: [] }, { name: '아파트', items: [] }, { name: '토지/분양권', items: [] }];
  subs.forEach(sub => {
    const sName = String(sub && sub.name || '').trim();
    if (!sName) return;
    const items = Array.isArray(sub.items) ? sub.items : [];
    if (items.length) {
      items.forEach(x => addPair(sName, x && x.name ? x.name : x));
    } else {
      addPair(sName, sName);
    }
  });

  // 2) 기존 부동산 물건·거래의 유형 및 소재지 보존
  const reGrp = (state.assetDetails || []).find(g => g.type === 'realestate' || g.catId === 'ast_re');
  ((reGrp && reGrp.items) || []).forEach(it => {
    const pt = String(it && it.propType || '').trim();
    const loc = String(it && it.location || '').trim();
    if (pt && pt !== '부동산') addPair(pt, (loc && loc !== '직접입력') ? loc : pt);
  });
  (state.assetTransactions || []).forEach(tx => {
    if (!tx || !isRealEstateCategoryName(tx.category)) return;
    const pt = String(tx.propType || '').trim();
    const loc = String(tx.location || '').trim();
    if (pt) addPair(pt, loc || pt);
  });

  map.forEach((set, k) => {
    if (!set.size) set.add(k);
  });
  return map;
}

function getEtcAssetSubcategoriesMap() {
  const map = new Map();
  const addPair = (subName, itemName) => {
    const s = String(subName || '').trim();
    const it = String(itemName || '').trim();
    if (!s) return;
    if (!map.has(s)) map.set(s, new Set());
    if (it) map.get(s).add(it);
  };

  // 1) 항공사 마일리지 (항상 최상단 제공)
  addPair('마일리지', '대한항공');
  addPair('마일리지', '아시아나항공');
  (state.assetTransactions || []).forEach(tx => {
    if (typeof isMileageAssetTx === 'function' && isMileageAssetTx(tx)) {
      const air = String(tx.account || tx.itemName || '').trim();
      if (air) addPair('마일리지', air);
    }
  });

  // 2) 설정 › 분류에 등록된 대체/기타자산 중분류·소분류
  const etcCat = ((state.categories && state.categories.asset) || []).find(c => c.id === 'ast_etc' || c.name === '대체/기타자산');
  ((etcCat && etcCat.subcategories) || []).forEach(sub => {
    const sName = String(sub && sub.name || '').trim();
    if (!sName) return;
    const items = Array.isArray(sub.items) ? sub.items : [];
    if (items.length) {
      items.forEach(x => addPair(sName, x && x.name ? x.name : x));
    } else {
      addPair(sName, sName);
    }
  });

  // 3) 상품권/선불/포인트 카탈로그 (카드사 포인트 포함)
  if (typeof getPrepaidCatalog === 'function') {
    getPrepaidCatalog().forEach(c => {
      if (c && c.group && c.item) addPair(c.group, c.item);
    });
  }

  // 4) 기존 대체/기타자산 거래 이력의 중분류/항목 보존
  (state.assetTransactions || []).forEach(tx => {
    if (!tx || !isEtcAssetCategoryName(tx.category)) return;
    if (tx.bank) addPair(tx.bank, tx.account || tx.itemName || tx.bank);
  });

  map.forEach((set, k) => {
    if (!set.size) set.add(k);
  });
  return map;
}

function isMileageAssetFormMode() {
  const catSel = document.getElementById('assetCatSelect');
  const bankSel = document.getElementById('assetBankSelect');
  if (!catSel || !bankSel) return false;
  return isEtcAssetCategoryName(catSel.value) && /마일리지/i.test(String(bankSel.value || '').trim());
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

  const isCashCatName = /유동성|입출금|CMA|파킹|현금/.test(String(catName || '')) && !isDepositSavingsCategoryName(catName) && !isEtcAssetCategoryName(catName);
  if (isCashCatName && typeof computeLinkedCashAccountsAsOf === 'function') {
    const res = computeLinkedCashAccountsAsOf(cutoffIso, null);
    const pushCashRow = (r) => {
      if (!r || r.isCmaLinked || r.isDisposed || !(Number(r.balance) > 0)) return;
      const k = `cash|${r.bank}|${r.account}`;
      if (seen.has(k)) return;
      seen.add(k);
      list.push({
        key: k,
        id: r.sourceAssetTxId || '',
        name: `${r.account}${r.isReceivable ? ' [미수금]' : ''}`,
        bank: r.bank,
        account: r.account,
        buyPrice: Math.round(Number(r.balance) || 0),
        startDate: r.anchorDate || '',
        category: catName
      });
    };
    if (res.rowsMap) res.rowsMap.forEach(pushCashRow);
    if (res.receivableRowsMap) res.receivableRowsMap.forEach(pushCashRow);
    return list;
  }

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
        bank: (it.propType && it.propType !== '부동산') ? it.propType : '',
        account: (it.location && it.location !== '직접입력') ? it.location : '',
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
      if (tx.isBalanceSnapshot || tx.isPrepaidSnapshot || tx.isPrepaidItem || tx.isCardBillPayment || tx.isVoucherRedeem || tx.isMileageTx) return;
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
        payoutBank: tx.payoutBank || '',
        payoutAccount: tx.payoutAccount || '',
        buyPrice: Number(tx.amount) || 0,
        startDate: tx.date || '',
        endDate: tx.endDate || '',
        rate: Number(tx.rate) || 0,
        category: catName
      });
    });

    if (isEtcAssetCategoryName(catName)) {
      if (typeof computeMileageWalletsAsOf === 'function') {
        const milRes = computeMileageWalletsAsOf(cutoffIso, null);
        milRes.rowsMap.forEach(mw => {
          if (!(mw.validMiles > 0)) return;
          const mKey = `mil|${mw.airline}`;
          if (seen.has(mKey)) return;
          seen.add(mKey);
          list.unshift({
            key: mKey,
            id: '',
            name: mw.airline,
            bank: '마일리지',
            account: mw.airline,
            buyPrice: mw.evalKrw,
            miles: mw.validMiles,
            isMileage: true,
            startDate: '',
            category: catName
          });
        });
      }
      if (typeof computePrepaidAssetAccountsAsOf === 'function') {
        const ppRes = computePrepaidAssetAccountsAsOf(cutoffIso, null);
        ppRes.rowsMap.forEach(p => {
          if (!(p.balance > 0)) return;
          const pKey = `pp|${p.group}|${p.item}`;
          if (seen.has(pKey)) return;
          seen.add(pKey);
          list.push({
            key: pKey,
            id: '',
            name: p.item,
            bank: p.group,
            account: p.item,
            buyPrice: p.balance,
            isPrepaid: true,
            isPoint: !!p.isPoint,
            startDate: p.anchorDate || '',
            category: catName
          });
        });
      }
    }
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
  sel.innerHTML = owned.map(o => {
    const valTxt = o.isMileage
      ? `${fmtNum(o.miles)}M · 환산 ${fmtCompact(o.buyPrice)}원`
      : (o.isPoint ? `${fmtNum(o.buyPrice)}P` : `${fmtCompact(o.buyPrice)}원`);
    return `<option value="${o.key}" data-id="${o.id}" data-name="${o.name}" data-bank="${o.bank}" data-acct="${o.account}" data-payout-bank="${o.payoutBank || ''}" data-payout-acct="${o.payoutAccount || ''}" data-buy="${o.buyPrice}" data-miles="${o.miles || 0}" data-is-mileage="${o.isMileage ? '1' : ''}" data-start="${o.startDate}">${o.name} (${o.bank ? `${o.bank} · ` : ''}${valTxt})</option>`;
  }).join('');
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
      if (typeof syncAssetMileageModeUI === 'function') syncAssetMileageModeUI(false);
    }
  }
  if (!editingAssetTxId) {
    const pb = opt.dataset.payoutBank || '';
    const pa = opt.dataset.payoutAcct || '';
    populateLiquidAccountSelect('assetDisposePayoutAcctSelect', pb, pa, '선택 안함 (잔고 미연동)');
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
  if (depOptsBox) {
    depOptsBox.style.display = (!isDispose && isDeposit) ? '' : 'none';
    if (!isDispose && isDeposit) {
      populateLiquidAccountSelect('assetFundingAcctSelect', null, null, '선택 안함 (잔고 미연동)');
      populateLiquidAccountSelect('assetPayoutAcctSelect', null, null, '선택 안함 (잔고 미연동)');
    }
  }

  const reCostBox = document.getElementById('assetDisposeReCostBox');
  if (reCostBox) reCostBox.style.display = (isDispose && catName === '부동산') ? '' : 'none';

  const earlyBox = document.getElementById('assetEarlyCancelBox');
  if (earlyBox) {
    earlyBox.style.display = (isDispose && isDeposit) ? '' : 'none';
    if (isDispose && isDeposit) populateLiquidAccountSelect('assetDisposePayoutAcctSelect', null, null, '선택 안함 (잔고 미연동)');
  }

  const rateWrap = document.getElementById('assetRateFieldWrap');
  const simWrap = document.getElementById('assetDisposeSimWrap');
  if (rateWrap) rateWrap.style.display = isDispose ? 'none' : '';
  if (simWrap) simWrap.style.display = isDispose ? '' : 'none';

  if (autoApplyDefaults) {
    refreshAssetBankAndAcctDropdowns();
  }

  const nameInp = document.getElementById('assetItemNameInput');
  const dispSel = document.getElementById('assetDisposeTargetSelect');
  const nameLbl = document.getElementById('assetItemNameLabel');
  if (nameInp && dispSel) {
    nameInp.style.display = isDispose ? 'none' : '';
    dispSel.style.display = isDispose ? '' : 'none';
    if (nameLbl) nameLbl.textContent = isDispose ? '처분할 보유 자산 선택' : '자산명 / 물건명';
    if (isDispose) refreshAssetDisposeTargets();
  }

  if (typeof syncAssetMileageModeUI === 'function') syncAssetMileageModeUI(autoApplyDefaults);
  if (typeof syncAssetDepositAmountLabel === 'function') syncAssetDepositAmountLabel();
  updateAssetPreview();
}

function syncAssetMileageModeUI(autoSetExp = false) {
  const catSel = document.getElementById('assetCatSelect');
  const catName = catSel ? catSel.value : '';
  const isEtc = isEtcAssetCategoryName(catName);
  const isRe = isRealEstateCategoryName(catName);
  const isDep = isDepositSavingsCategoryName(catName);
  const isMil = isMileageAssetFormMode();
  const isDispose = (document.getElementById('assetActionType') && document.getElementById('assetActionType').value) === 'dispose';

  const bankAcctLbl = document.getElementById('assetBankAcctLabel');
  if (bankAcctLbl) {
    bankAcctLbl.textContent = isEtc
      ? '하위 분류 (중분류 › 항목)'
      : (isRe ? '부동산 유형 (중분류 › 소재지/세부)' : '계좌 (금융사 › 계좌)');
  }
  const custInp = document.getElementById('assetCustomAcctInput');
  if (custInp) {
    custInp.placeholder = isRe
      ? '소재지/세부위치 직접입력 (예: 경기 성남시 판교)'
      : (isEtc ? (isMil ? '항공사명 직접입력 (예: ANA, 델타항공)' : '항목명 직접입력') : '계좌/보관처 직접입력 (선택)');
  }

  const nameInp = document.getElementById('assetItemNameInput');
  if (nameInp && !isDispose) {
    nameInp.placeholder = isMil
      ? '비워두면 선택한 항공사명 자동 적용 (예: 대한항공)'
      : (isEtc ? '비워두면 선택한 하위 항목명 자동 적용' : '예: 판교 오피스텔, 정기예금 1호, KRX 금현물');
  }

  const endField = document.getElementById('assetEndDateField');
  const endLbl = document.getElementById('assetEndDateLabel');
  if (endLbl) endLbl.textContent = isMil ? '유효기간 만료일' : '종료일 (만기일)';
  if (endField && !isDispose) {
    const curEnd = (document.getElementById('assetEndDateVal') && document.getElementById('assetEndDateVal').value) || '';
    if (isMil) {
      endField.style.display = '';
      if (autoSetExp && !curEnd && !editingAssetTxId) {
        const startIso = (document.getElementById('assetDateVal') && document.getElementById('assetDateVal').value) || getTodayISO();
        const defExp = typeof getDefaultMileageExpiryDate === 'function' ? getDefaultMileageExpiryDate(startIso) : '';
        if (defExp) setAssetEndDateValue(defExp, true);
      }
    } else if (!isDep) {
      if (!editingAssetTxId && curEnd) setAssetEndDateValue('', true);
      endField.style.display = (editingAssetTxId && curEnd) ? '' : 'none';
    }
  }

  const rateWrap = document.getElementById('assetRateFieldWrap');
  if (rateWrap) rateWrap.style.display = (isDispose || isMil) ? 'none' : '';

  const qBtns = document.querySelectorAll('.asset-quick-btn');
  const milPresets = [
    { add: 1000, lbl: '+1천M' },
    { add: 5000, lbl: '+5천M' },
    { add: 10000, lbl: '+1만M' },
    { add: 50000, lbl: '+5만M' }
  ];
  const krwPresets = [
    { add: 100000, lbl: '+10만' },
    { add: 500000, lbl: '+50만' },
    { add: 1000000, lbl: '+100만' },
    { add: 5000000, lbl: '+500만' }
  ];
  const activePresets = isMil ? milPresets : krwPresets;
  qBtns.forEach((btn, idx) => {
    const p = activePresets[idx];
    if (!p) return;
    btn.dataset.assetAdd = String(p.add);
    btn.textContent = p.lbl;
  });

  const submitBtn = document.getElementById('assetSubmitBtn');
  if (submitBtn && !editingAssetTxId) {
    if (isMil) {
      submitBtn.textContent = isDispose ? '마일리지 사용 저장' : '마일리지 적립 저장';
      const col = isDispose ? 'var(--col-expense)' : '#0284c7';
      submitBtn.style.background = col;
      submitBtn.style.borderColor = col;
    } else {
      submitBtn.textContent = isDispose ? '처분 저장하기' : '취득 저장하기';
      const col = isDispose ? 'var(--col-expense)' : 'var(--col-teal)';
      submitBtn.style.background = col;
      submitBtn.style.borderColor = col;
    }
  }
}

function refreshAssetBankAndAcctDropdowns(preserveBank = null, preserveAcct = null) {
  const catSel = document.getElementById('assetCatSelect');
  const catVal = catSel ? catSel.value : '';
  const isDep = isDepositSavingsCategoryName(catVal);
  const isEtc = isEtcAssetCategoryName(catVal);
  const isRe = isRealEstateCategoryName(catVal);
  const bankSel = document.getElementById('assetBankSelect');
  if (!bankSel) return;
  const acctMap = isEtc
    ? getEtcAssetSubcategoriesMap()
    : (isRe ? getRealEstateSubcategoriesMap() : (isDep ? getDepositAccountsMap() : getDebtAccountsMap()));
  const banks = [...acctMap.keys()];
  const targetBank = preserveBank || bankSel.value || banks[0] || '';
  bankSel.innerHTML = banks.map(b => `<option value="${b}">${b}</option>`).join('');
  if (banks.includes(targetBank)) bankSel.value = targetBank;
  else if (banks.length) bankSel.value = banks[0];
  syncAssetAcctDropdown(preserveAcct);
  syncAssetMileageModeUI(false);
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
  refreshAssetBankAndAcctDropdowns(preset ? preset.bank : null, preset ? preset.account : null);
  syncAssetCategoryMode(false);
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
  const catVal = catSel ? catSel.value : '';
  const isEtc = isEtcAssetCategoryName(catVal);
  const isRe = isRealEstateCategoryName(catVal);
  const acctMap = isEtc
    ? getEtcAssetSubcategoriesMap()
    : (isRe ? getRealEstateSubcategoriesMap() : (isDepositSavingsCategoryName(catVal) ? getDepositAccountsMap() : getDebtAccountsMap()));
  const list = acctMap.has(bank) ? [...acctMap.get(bank)] : [(isEtc || isRe) ? (bank || '기타') : '기본 계좌'];

  acctSel.innerHTML = list.map(a => {
    const isRecOpt = !isEtc && !isRe && typeof isReceivableAccount === 'function' && isReceivableAccount(bank, a);
    return `<option value="${a}">${a}${isRecOpt ? ' [미수금]' : ''}</option>`;
  }).join('') + `<option value="__CUSTOM__">직접입력</option>`;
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

  if (isMileageAssetFormMode()) {
    const tr = typeof getEffectiveTaxRates === 'function' ? getEffectiveTaxRates() : { mileageUnitKrw: 15, includeMileageInNetWorth: false };
    const unitKrw = Number(tr.mileageUnitKrw ?? 15) || 0;
    const estKrw = Math.round(amt * unitKrw);
    const acctSelVal = (document.getElementById('assetAcctSelect') && document.getElementById('assetAcctSelect').value) || '';
    const airline = acctSelVal === '__CUSTOM__'
      ? ((document.getElementById('assetCustomAcctInput') && document.getElementById('assetCustomAcctInput').value.trim()) || '항공사')
      : (acctSelVal || '대한항공');
    const nwTag = tr.includeMileageInNetWorth ? '순자산 합산' : '참고용·순자산 미합산';
    box.style.borderLeftColor = isDispose ? 'var(--col-expense)' : '#0284c7';
    if (isDispose) {
      const dispSel = document.getElementById('assetDisposeTargetSelect');
      const opt = dispSel && dispSel.options[dispSel.selectedIndex];
      const curM = (opt && opt.dataset.isMileage === '1') ? (Number(opt.dataset.miles) || 0) : 0;
      const remNote = curM > 0 ? ` · 사용 후 잔여 <strong>${fmtNum(Math.max(0, curM - amt))}M</strong>` : '';
      box.innerHTML = `
        <span>마일리지 사용 (FIFO): <strong style="color:var(--col-expense);">-${fmtNum(amt)}M</strong> (환산 약 ${fmtNum(estKrw)}원 · ${unitKrw}원/M)</span>
        <span>${airline}${remNote} · ${nwTag}</span>
      `;
    } else {
      const expTxt = endIso ? `만료 ${endIso}` : '유효기간 무기한';
      box.innerHTML = `
        <span>마일리지 적립: <strong style="color:#0284c7;">+${fmtNum(amt)}M</strong> (환산 약 <strong>${fmtNum(estKrw)}원</strong> · ${unitKrw}원/M)</span>
        <span>${airline} · ${expTxt} · ${nwTag}</span>
      `;
    }
    return;
  }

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
    const dispPayoutVal = (isDeposit && document.getElementById('assetDisposePayoutAcctSelect')) ? (document.getElementById('assetDisposePayoutAcctSelect').value || '') : '';
    const dispPayoutNote = dispPayoutVal ? ` · 입금 → <strong style="color:var(--col-teal);">${dispPayoutVal.replace('|', ' ')} (+${fmtNum(amt + finalInt)}원)</strong>` : '';
    box.innerHTML = `
      <span>자산 처분액: <strong style="color:var(--col-expense);">${fmtNum(amt)}원</strong>${costNote}${dispPayoutNote}</span>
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
    const _trDep = typeof getEffectiveTaxRates === 'function' ? getEffectiveTaxRates() : { domDividendTaxPct: 15.4, lowDepositTaxPct: 1.4 };
    const taxLbl = taxType === 'exempt' ? '비과세' : (taxType === 'low' ? `저율${_trDep.lowDepositTaxPct}%` : `과세${_trDep.domDividendTaxPct}%`);
    const periodTxt = endIso ? ` · ${startIso} ~ ${endIso} (${totalR}회차)` : (isInst ? ` · ${totalR}회차` : '');
    const amtTxt = isInst
      ? `월 <strong style="color:var(--col-teal);">${fmtNum(amt)}원</strong> × ${totalR}회 = 총 ${fmtNum(matPrincipal)}원`
      : `<strong style="color:var(--col-teal);">+${fmtNum(amt)}원</strong>${periodTxt}`;
    const fundVal = document.getElementById('assetFundingAcctSelect') ? (document.getElementById('assetFundingAcctSelect').value || '') : '';
    const fundNote = fundVal ? ` · 가입출금 ← <strong style="color:var(--col-expense);">${fundVal.replace('|', ' ')}</strong>` : '';
    const matPayoutVal = document.getElementById('assetPayoutAcctSelect') ? (document.getElementById('assetPayoutAcctSelect').value || '') : '';
    const matPayoutNote = matPayoutVal ? ` · 만기입금 → <strong style="color:var(--col-teal);">${matPayoutVal.replace('|', ' ')}</strong>` : '';
    box.innerHTML = `
      <span>${typeLbl}(${taxLbl}): ${amtTxt}${fundNote}</span>
      <span>만기 세후이자: <strong style="color:var(--col-income);">+${fmtNum(calc.net)}원</strong> (세전 ${fmtNum(calc.gross)}원 · 연 ${rate.toFixed(2)}%)${matPayoutNote}</span>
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
  if (tx && tx.isMileageTx) return;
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
          const rePropType = String(tx.propType || '').trim();
          const reLoc = String(tx.location || '').trim()
            || ((tx.account && tx.account !== tx.bank && tx.account !== '직접입력') ? String(tx.account).trim() : '');
          if (existing) {
            existing.buyPrice = Number(tx.amount) || existing.buyPrice;
            existing.currentValue = Number(tx.amount) || existing.currentValue;
            if (rePropType) existing.propType = rePropType;
            if (reLoc) existing.location = reLoc;
            if (tx.memo) existing.note = tx.memo;
            existing.sourceAssetTxId = tx.id;
          } else {
            reGrp.items.push({
              sourceAssetTxId: tx.id,
              acqDate: tx.date || '',
              name: propName,
              location: reLoc || (rePropType ? '직접입력' : (tx.bank || '직접입력')),
              propType: rePropType || '부동산',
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
  const presetBank = isRealEstateCategoryName(tx.category) ? (tx.propType || tx.bank) : tx.bank;
  const presetAcct = isRealEstateCategoryName(tx.category) ? (tx.location || tx.account) : tx.account;
  refreshAssetFormDropdowns({ category: tx.category, bank: presetBank, account: presetAcct });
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
  if ((tx.action || 'acquire') === 'dispose') {
    populateLiquidAccountSelect('assetDisposePayoutAcctSelect', tx.payoutBank || '', tx.payoutAccount || '', '선택 안함 (잔고 미연동)');
  } else {
    const fBank = tx.fundingBank || (tx.fundingAcctKey ? (tx.fundingAcctKey.split('|')[0] || '') : '');
    const fAcct = tx.fundingAccount || (tx.fundingAcctKey ? (tx.fundingAcctKey.split('|')[1] || '') : '');
    populateLiquidAccountSelect('assetFundingAcctSelect', fBank, fAcct, '선택 안함 (잔고 미연동)');
    populateLiquidAccountSelect('assetPayoutAcctSelect', tx.payoutBank || '', tx.payoutAccount || '', '선택 안함 (잔고 미연동)');
  }
  if (tx.isMileageTx) {
    setCommaVal('assetAmountInput', tx.miles || tx.amount || '', false);
    if (typeof syncAssetMileageModeUI === 'function') syncAssetMileageModeUI(false);
    if (typeof syncAssetDepositAmountLabel === 'function') syncAssetDepositAmountLabel();
  } else {
    setCommaVal('assetAmountInput', (dType === 'installment' && Number(tx.monthlyAmount) > 0) ? tx.monthlyAmount : (tx.amount || ''), false);
  }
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

  const cats = [...new Set([...getAssetCategoryList(), ...(state.assetTransactions || []).map(t => t.category)].filter(Boolean))];
  catSel.innerHTML = `<option value="ALL">전체 자산종류</option>` + cats.map(c => `<option value="${c}">${c}</option>`).join('');
  if (cats.includes(prevCat)) catSel.value = prevCat;

  const banks = [...new Set([...getDebtAccountsMap().keys(), ...(state.assetTransactions || []).map(t => t.bank)].filter(Boolean))];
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
  const fDateMode = (document.getElementById('assetFilterDateMode') && document.getElementById('assetFilterDateMode').value) || 'all';
  const fMemoEl = document.getElementById('assetFilterMemo');
  const fMemo = (fMemoEl && fMemoEl.value || '').trim();
  const fMemoClr = document.getElementById('assetFilterMemoClear');
  if (fMemoClr) fMemoClr.style.display = (fMemoEl && fMemoEl.value) ? '' : 'none';

  const curYM = ymKey(state.currentYear, state.currentMonth);
  const prevYMObj = getPrevYM(state.currentYear, state.currentMonth, 1);
  const prevYM = ymKey(prevYMObj.y, prevYMObj.m);
  const curYearPrefix = `${state.currentYear}-`;
  const moWrap = document.getElementById('assetFilterMonthWrap');
  if (moWrap) moWrap.style.display = fDateMode === 'custom_month' ? 'inline-flex' : 'none';
  if (fDateMode === 'custom_month') {
    if (!assetFilterCustomMonth) assetFilterCustomMonth = curYM;
    const moTxt = document.getElementById('assetFilterMonthText');
    if (moTxt) moTxt.textContent = typeof formatYMDisplay === 'function' ? formatYMDisplay(assetFilterCustomMonth) : assetFilterCustomMonth;
  }

  const hideMatAssetChk = document.getElementById('assetFilterHideMaturedChk');
  const hideMatAssetLbl = document.getElementById('assetFilterHideMaturedLbl');
  const hideMatAsset = typeof uiSessionState !== 'undefined'
    ? !!uiSessionState.hideMaturedDeposits
    : (hideMatAssetChk ? !!hideMatAssetChk.checked : true);
  if (hideMatAssetChk) hideMatAssetChk.checked = hideMatAsset;

  const hasFilter = fAction !== 'ALL' || fCat !== 'ALL' || fBank !== 'ALL' || fDateMode !== 'all' || Boolean(fMemo);
  document.getElementById('assetFilterResetBtn').style.display = hasFilter ? '' : 'none';

  const cutoffIso = typeof getActiveCutoffDateISO === 'function' ? getActiveCutoffDateISO() : getTodayISO();
  const disposedDepIds = new Set();
  if (typeof computeDepositContractsAsOf === 'function') {
    const depSt = computeDepositContractsAsOf(cutoffIso, null, { capInstallmentToCutoff: false });
    (depSt.disposedItems || []).forEach(r => {
      if (r && r.sourceAssetTxId) disposedDepIds.add(r.sourceAssetTxId);
    });
  }
  const disposedTargetIds = new Set(
    (state.assetTransactions || []).filter(t => t && (t.action || 'acquire') === 'dispose' && t.targetAssetTxId).map(t => t.targetAssetTxId)
  );
  const isMaturedOrDisposedAssetRow = (tx) => {
    if (!tx) return false;
    const act = tx.action || 'acquire';
    if (isDepositSavingsCategoryName(tx.category)) {
      if (act === 'dispose') return true;
      if (tx.id && disposedDepIds.has(tx.id)) return true;
      if (tx.endDate && cutoffIso && tx.endDate <= cutoffIso) return true;
      return false;
    }
    if (act === 'dispose' && !tx.isMileageTx && !tx.isVoucherRedeem && !tx.isCardBillPayment) return true;
    if (tx.id && disposedTargetIds.has(tx.id)) return true;
    return false;
  };

  let list = (state.assetTransactions || []).slice();
  if (fAction !== 'ALL') list = list.filter(tx => (tx.action || 'acquire') === fAction);
  if (fCat !== 'ALL') list = list.filter(tx => tx.category === fCat);
  if (fBank !== 'ALL') list = list.filter(tx => tx.bank === fBank);
  if (fDateMode === 'month') list = list.filter(tx => (tx.date || '').startsWith(curYM));
  else if (fDateMode === 'prev_month') list = list.filter(tx => (tx.date || '').startsWith(prevYM));
  else if (fDateMode === 'custom_month' && assetFilterCustomMonth) list = list.filter(tx => (tx.date || '').startsWith(assetFilterCustomMonth));
  else if (fDateMode === 'year') list = list.filter(tx => (tx.date || '').startsWith(curYearPrefix));
  if (fMemo) list = list.filter(tx => matchesMemoKeyword(fMemo, [tx.memo, tx.itemName, tx.category, tx.bank, tx.account]));

  const maturedAssetMatchCnt = list.filter(isMaturedOrDisposedAssetRow).length;
  if (hideMatAssetLbl) {
    hideMatAssetLbl.textContent = maturedAssetMatchCnt > 0 ? `만기·처분 숨기기 (${maturedAssetMatchCnt})` : '만기·처분 숨기기';
  }
  if (hideMatAsset && fAction !== 'dispose') {
    list = list.filter(tx => !isMaturedOrDisposedAssetRow(tx));
  }

  list.sort((a, b) => (a.date !== b.date ? (b.date || '').localeCompare(a.date || '') : (b.createdAt || 0) - (a.createdAt || 0)));

  const netSum = list.reduce((s, t) => s + (t.isMileageTx ? 0 : (((t.action || 'acquire') === 'dispose' ? -1 : 1) * (Number(t.amount) || 0))), 0);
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
      const totRHint = dType === 'installment' ? (typeof getInstallmentTotalRounds === 'function' ? getInstallmentTotalRounds(tx) : (Number(tx.totalRounds) || 12)) : 0;
      const paidCntHint = dType === 'installment' && Array.isArray(tx.paidRounds) ? tx.paidRounds.length : 0;
      const instHint = dType === 'installment' ? ` <span class="cat-mgr-count" style="color:var(--col-asset); border-color:var(--col-asset);">납입 ${paidCntHint}/${totRHint}회</span>` : '';
      depBadgesHtml = `<span class="cat-mgr-count" style="color:var(--col-teal); border-color:var(--col-teal);">${dType === 'installment' ? '적금' : '예금'}</span>${instHint}<span class="cat-mgr-count">${depTaxLabels[tType] || '과세'}</span>`;
    } else if (isDepTx && isDispose && tx.isEarlyCancel) {
      depBadgesHtml = `<span class="cat-mgr-count" style="color:var(--col-expense); border-color:var(--col-expense);">중도해지</span>`;
    }
    if (tx.isVoucherRedeem) {
      const isPtCbLog = !!tx.isPointCashback || /포인트/.test(tx.bank || '');
      depBadgesHtml += isPtCbLog
        ? `<span class="cat-mgr-count" style="color:var(--col-purple); border-color:var(--col-purple);">계좌캐시백 ${fmtNum(tx.redeemReceived || 0)}원</span>`
        : `<span class="cat-mgr-count" style="color:var(--col-teal); border-color:var(--col-teal);">환매 실입금 ${fmtNum(tx.redeemReceived || 0)}원</span>`;
    } else if (tx.isPrepaidSnapshot) {
      depBadgesHtml += `<span class="cat-mgr-count" style="color:var(--col-purple); border-color:var(--col-purple);">선불 기준점</span>`;
    } else if (tx.isCardBillPayment && Number(tx.earnedPoints) > 0) {
      depBadgesHtml += `<span class="cat-mgr-count" style="color:var(--col-purple); border-color:var(--col-purple);">+${fmtNum(tx.earnedPoints)}P</span>`;
    } else if (tx.isMileageTx) {
      depBadgesHtml += `<span class="cat-mgr-count" style="color:#0284c7; border-color:#0284c7;">마일리지${!isDispose && !tx.endDate ? ' · 무기한' : ''}</span>`;
    }
    const ratePart = Number(tx.rate) > 0 ? ` · 연 ${Number(tx.rate).toFixed(2)}%` : '';
    const milAmtDisp = tx.isMileageTx ? `${isDispose ? '-' : '+'}${fmtNum(Number(tx.miles) || 0)}M` : `${isDispose ? '-' : '+'}${fmtNum(tx.amount)}원`;
    return `
      <div class="log-row-item ${editingAssetTxId === tx.id ? 'editing-row' : ''}" data-edit-assettx="${tx.id}">
        <div class="log-left">
          <div class="log-top-line">
            <span class="tx-badge" style="background:${isDispose ? 'var(--col-expense)' : (tx.isMileageTx ? '#0284c7' : 'var(--col-teal)')};">${tx.isMileageTx ? (isDispose ? '사용' : '적립') : ASSET_ACTION_LABELS[act]}</span>
            <span class="tx-badge" style="background:var(--col-slate);">${escapeHtml(tx.category)}</span>${depBadgesHtml}
            <span style="font-size:11px; color:var(--text-muted); font-weight:700;">${escapeHtml((!isDispose && tx.endDate) ? `${tx.date} ~ ${tx.endDate}` : tx.date)}</span>${((tx.date || '').slice(0, 7) > ymKey(state.currentYear, state.currentMonth)) ? '<span class="future-pill">예정</span>' : ''}
            <strong>${escapeHtml(tx.itemName || tx.category)}</strong>
            <span style="font-size:11px; color:var(--text-muted);">(${escapeHtml(tx.owner || '본인')})</span>
          </div>
          <div class="log-sub-line">
            ${escapeHtml(tx.bank)} · ${escapeHtml(tx.account)}${ratePart}${(tx.fundingBank && tx.fundingAccount) ? ` · 출금연동 ← ${escapeHtml(tx.fundingBank)} ${escapeHtml(tx.fundingAccount)}` : ''}${tx.payoutBank && tx.payoutAccount ? ` · 입금연동 → ${escapeHtml(tx.payoutBank)} ${escapeHtml(tx.payoutAccount)}` : ''}${tx.memo ? ` | ${escapeHtml(tx.memo)}` : ''}
          </div>
        </div>
        <div class="log-right">
          <div class="log-amount" style="color:${isDispose ? 'var(--col-expense)' : (tx.isMileageTx ? '#0284c7' : 'var(--col-teal)')};">${milAmtDisp}</div>
          <button type="button" class="btn-copy" data-copy-assettx="${tx.id}">복사</button>
          <button type="button" class="btn-danger" data-del-assettx="${tx.id}">삭제</button>
        </div>
      </div>
    `;
  }).join('') + (typeof buildLoadMoreFooterHtml === 'function' ? buildLoadMoreFooterHtml('asset', visibleList.length, list.length) : '');

  if (typeof bindLoadMoreButton === 'function') bindLoadMoreButton(el, 'asset', renderAssetRecentLogs);
  const getSpecialAssetEditHint = (tx) => {
    if (!tx) return '';
    if (tx.isCardBillPayment) return '카드대금 출금 내역은 [수지분석 → 지출 분석 → 출금완료] 버튼에서 수정하거나, 여기서 삭제 후 재등록하세요.';
    if (tx.isVoucherRedeem) return `${(tx.isPointCashback || /포인트/.test(tx.bank || '')) ? '포인트 계좌캐시백' : '상품권 환매/매도'} 내역은 여기서 삭제 후 [투자분석 → 대체/기타자산]에서 다시 입력하세요.`;
    if (tx.isPrepaidSnapshot) return '상품권/포인트 잔고 기준점은 [투자분석 → 대체/기타자산 → 잔고 갱신]에서 새로 설정하거나 여기서 삭제하세요.';
    if (tx.isBalanceSnapshot) return '통장 잔고 기준점은 [투자분석 → 유동성 → 잔고 갱신]에서 새로 설정하거나 여기서 삭제하세요.';
    if (tx.isReceivableSettlementOut || tx.isReceivableSettlementIn) return '미수금 정산(회수) 쌍거래는 여기서 삭제(양쪽 동시 취소) 후 [투자분석 → 대체/기타자산 → 미수금]에서 다시 등록하세요.';
    if (tx.isUserSettlement) return '사용자 월 정산 입금은 [수지분석 → 지출 분석 → 사용자별 소비분석] 모달에서 수정하거나 취소하세요.';
    return '';
  };

  el.querySelectorAll('[data-edit-assettx]').forEach(row => {
    row.addEventListener('click', () => {
      const tx = (state.assetTransactions || []).find(t => t.id === row.dataset.editAssettx);
      if (!tx) return;
      const hint = getSpecialAssetEditHint(tx);
      if (hint) { showToast(hint); return; }
      populateAssetFormFromTx(tx, true);
    });
  });

  el.querySelectorAll('[data-copy-assettx]').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      const tx = (state.assetTransactions || []).find(t => t.id === btn.dataset.copyAssettx);
      if (!tx) return;
      const hint = getSpecialAssetEditHint(tx);
      if (hint) { showToast(hint); return; }
      populateAssetFormFromTx(tx, false);
      showToast('자산 내역이 입력폼에 복사되었습니다. 수정 후 저장하세요.');
    });
  });

  el.querySelectorAll('[data-del-assettx]').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      const id = btn.dataset.delAssettx;
      const tx = (state.assetTransactions || []).find(t => t.id === id);
      const executeDelete = () => {
        if (tx && tx.settlementPairId) {
          state.assetTransactions = state.assetTransactions.filter(t => !(t && t.settlementPairId === tx.settlementPairId));
        } else {
          if (tx) applyAssetTransactionDelta(tx, -1);
          state.assetTransactions = state.assetTransactions.filter(t => t.id !== id);
        }
        if (editingAssetTxId === id) resetAssetEditMode();
        recomputeAllDerivedLedgers();
        saveState();
        renderAll();
        showToast('자산 내역이 삭제되었습니다.');
      };
      if (tx && typeof openDeleteConfirmModal === 'function') {
        const act = tx.action || 'acquire';
        const actLbl = tx.isMileageTx ? (act === 'dispose' ? '마일리지 사용' : '마일리지 적립') : (tx.isVoucherRedeem ? ((tx.isPointCashback || /포인트/.test(tx.bank || '')) ? '포인트 계좌캐시백' : '상품권 환매/매도') : (tx.isPrepaidSnapshot ? '상품권/포인트 기준점' : (tx.isCardBillPayment ? `카드대금 출금${Number(tx.earnedPoints) > 0 ? ` (+${fmtNum(tx.earnedPoints)}P)` : ''}` : (tx.isReceivableSettlementOut || tx.isReceivableSettlementIn ? '미수금 정산(쌍거래 동시삭제)' : (tx.isUserSettlement ? `사용자 정산입금 (${tx.settlementUser || ''})` : (tx.isBalanceSnapshot ? '잔고 기준점' : (ASSET_ACTION_LABELS[act] || act)))))));
        const delValDisp = tx.isMileageTx ? `${act === 'dispose' ? '-' : '+'}${fmtNum(Number(tx.miles) || 0)}M` : `${act === 'dispose' ? '-' : '+'}${fmtNum(tx.amount)}원`;
        openDeleteConfirmModal({
          tag: '자산 삭제',
          title: '자산 내역을 삭제할까요?',
          rows: [
            { label: '날짜', value: tx.date || '-' },
            { label: '구분 / 금액', value: `${actLbl} · ${delValDisp}`, highlight: true },
            { label: '금융사 · 계좌', value: `${tx.bank || ''} · ${tx.account || ''}`.trim() },
            { label: '자산종류 · 자산명', value: `${tx.category || ''}${tx.itemName ? ` › ${tx.itemName}` : ''}` },
            { label: '적요 (메모)', value: (tx.memo || '').trim() || '-' }
          ]
        }, executeDelete);
      } else {
        executeDelete();
      }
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
  const isMil = isMileageAssetFormMode();
  const dType = (document.getElementById('assetDepTypeVal') && document.getElementById('assetDepTypeVal').value) || 'deposit';
  const lbl = document.getElementById('assetAmountLabel');
  if (!lbl) return;
  if (isMil) lbl.textContent = isDispose ? '사용 마일 (M · FIFO 만료순 차감)' : '적립 마일 (M)';
  else if (isDispose) lbl.textContent = '처분 금액 (원)';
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
['assetFundingAcctSelect', 'assetPayoutAcctSelect', 'assetDisposePayoutAcctSelect'].forEach(id => { const el = document.getElementById(id); if (el) el.addEventListener('change', updateAssetPreview); });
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
    const tIso = getTodayISO();
    setAssetDateValue(tIso);
    if (isMileageAssetFormMode() && !editingAssetTxId && (document.getElementById('assetActionType').value || 'acquire') !== 'dispose') {
      const exp = typeof getDefaultMileageExpiryDate === 'function' ? getDefaultMileageExpiryDate(tIso) : '';
      if (exp) setAssetEndDateValue(exp, true);
    }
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
      if (isMileageAssetFormMode() && !editingAssetTxId && (document.getElementById('assetActionType').value || 'acquire') !== 'dispose') {
        const exp = typeof getDefaultMileageExpiryDate === 'function' ? getDefaultMileageExpiryDate(iso) : '';
        if (exp) setAssetEndDateValue(exp, true);
      }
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
document.getElementById('assetBankSelect').addEventListener('change', () => {
  syncAssetAcctDropdown();
  syncAssetMileageModeUI(true);
  if (typeof syncAssetDepositAmountLabel === 'function') syncAssetDepositAmountLabel();
  updateAssetPreview();
});
function autoApplyAssetClassFromAccount() {
  const catSelCur = document.getElementById('assetCatSelect');
  if (catSelCur && (isEtcAssetCategoryName(catSelCur.value) || isRealEstateCategoryName(catSelCur.value))) return;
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

const rerenderAssetFilter = () => { if (typeof resetRecentLogLimit === 'function') resetRecentLogLimit('asset'); renderAssetRecentLogs(); };
const assetHideMatEl = document.getElementById('assetFilterHideMaturedChk');
if (assetHideMatEl) {
  assetHideMatEl.addEventListener('change', () => {
    if (typeof uiSessionState !== 'undefined') uiSessionState.hideMaturedDeposits = !!assetHideMatEl.checked;
    rerenderAssetFilter();
  });
}
document.getElementById('assetFilterAction').addEventListener('change', rerenderAssetFilter);
document.getElementById('assetFilterCat').addEventListener('change', rerenderAssetFilter);
document.getElementById('assetFilterBank').addEventListener('change', rerenderAssetFilter);
const assetDateModeEl = document.getElementById('assetFilterDateMode');
if (assetDateModeEl) {
  assetDateModeEl.addEventListener('change', e => {
    if (typeof resetRecentLogLimit === 'function') resetRecentLogLimit('asset');
    if (e.target.value === 'custom_month') {
      const needOpen = !assetFilterCustomMonth;
      if (!assetFilterCustomMonth) assetFilterCustomMonth = ymKey(state.currentYear, state.currentMonth);
      renderAssetRecentLogs();
      if (needOpen && typeof openYearMonthPicker === 'function') {
        openYearMonthPicker(assetFilterCustomMonth, ym => { assetFilterCustomMonth = ym; rerenderAssetFilter(); });
      }
    } else {
      renderAssetRecentLogs();
    }
  });
}
const assetMoPickBtn = document.getElementById('assetFilterMonthPickBtn');
if (assetMoPickBtn) {
  assetMoPickBtn.addEventListener('click', () => {
    if (typeof openYearMonthPicker === 'function') {
      openYearMonthPicker(assetFilterCustomMonth || ymKey(state.currentYear, state.currentMonth), ym => { assetFilterCustomMonth = ym; rerenderAssetFilter(); });
    }
  });
}
const assetMoPrevBtn = document.getElementById('assetFilterMonthPrev');
if (assetMoPrevBtn) {
  assetMoPrevBtn.addEventListener('click', () => {
    assetFilterCustomMonth = shiftYMString(assetFilterCustomMonth || ymKey(state.currentYear, state.currentMonth), -1);
    rerenderAssetFilter();
  });
}
const assetMoNextBtn = document.getElementById('assetFilterMonthNext');
if (assetMoNextBtn) {
  assetMoNextBtn.addEventListener('click', () => {
    assetFilterCustomMonth = shiftYMString(assetFilterCustomMonth || ymKey(state.currentYear, state.currentMonth), 1);
    rerenderAssetFilter();
  });
}
if (typeof bindRecentMemoSearchInput === 'function') {
  bindRecentMemoSearchInput('assetFilterMemo', 'assetFilterMemoClear', 'asset', renderAssetRecentLogs);
}
document.getElementById('assetFilterResetBtn').addEventListener('click', () => {
  document.getElementById('assetFilterAction').value = 'ALL';
  document.getElementById('assetFilterCat').value = 'ALL';
  document.getElementById('assetFilterBank').value = 'ALL';
  if (document.getElementById('assetFilterDateMode')) document.getElementById('assetFilterDateMode').value = 'all';
  assetFilterCustomMonth = '';
  if (document.getElementById('assetFilterMemo')) document.getElementById('assetFilterMemo').value = '';
  if (typeof resetRecentLogLimit === 'function') resetRecentLogLimit('asset');
  renderAssetRecentLogs();
});

document.getElementById('assetEntryForm').addEventListener('submit', e => {
  e.preventDefault();
  const amt = parseNum(document.getElementById('assetAmountInput').value);
  if (!(amt > 0)) { showToast('거래 금액을 입력하세요.'); return; }
  if (typeof isSafeKrwAmount === 'function' && !isSafeKrwAmount(amt)) { showToast('입력 가능한 최대 금액(999조 원 이하 · 15자리)을 초과했습니다.', { type: 'warn' }); return; }

  const action = document.getElementById('assetActionType').value || 'acquire';
  const catSelVal = document.getElementById('assetCatSelect').value;
  const category = catSelVal === '__NEW__' ? document.getElementById('assetNewCatInput').value.trim() : catSelVal;
  if (!category) { showToast('신규 자산종류명을 입력하세요.'); return; }

  const bank = document.getElementById('assetBankSelect').value;
  const acctSelVal = document.getElementById('assetAcctSelect').value;
  const account = acctSelVal === '__CUSTOM__' ? (document.getElementById('assetCustomAcctInput').value.trim() || '직접입력') : acctSelVal;

  const isDisposeAct = action === 'dispose';
  const isEtcCat = isEtcAssetCategoryName(category);
  const isReCat = isRealEstateCategoryName(category);
  const isMilTx = isEtcCat && /마일리지/i.test(String(bank || '').trim());
  const isPpTx = isEtcCat && !isMilTx && (
    (typeof getPrepaidGroupNamesSet === 'function' && getPrepaidGroupNamesSet().has(String(bank || '').trim()))
    || /상품권|선불|포인트|페이|바우처/.test(String(bank || '').trim())
  );
  const dispSel = document.getElementById('assetDisposeTargetSelect');
  const dispOpt = (isDisposeAct && dispSel && dispSel.options[dispSel.selectedIndex]) ? dispSel.options[dispSel.selectedIndex] : null;
  let resolvedItemName = isDisposeAct
    ? ((dispOpt && dispOpt.dataset.name) || '')
    : document.getElementById('assetItemNameInput').value.trim();

  if (isMilTx) {
    const airName = (account && account !== '직접입력') ? account : (resolvedItemName || '대한항공');
    if (!resolvedItemName) resolvedItemName = airName;
  } else if (isEtcCat && !resolvedItemName) {
    resolvedItemName = (account && account !== '직접입력') ? account : bank;
  }

  if (isDisposeAct && !resolvedItemName) {
    showToast('처분할 보유 자산을 선택하세요.');
    return;
  }

  const finalAccount = isMilTx ? ((account && account !== '직접입력') ? account : resolvedItemName) : account;
  const txObj = {
    id: editingAssetTxId || `atx_${isMilTx ? 'mil_' : ''}${Date.now()}`,
    action,
    date: document.getElementById('assetDateVal').value || getTodayISO(),
    endDate: isDisposeAct ? '' : ((document.getElementById('assetEndDateVal') && document.getElementById('assetEndDateVal').value) || ''),
    owner: document.getElementById('assetOwnerSelect').value,
    itemName: resolvedItemName,
    targetAssetTxId: (isDisposeAct && !isMilTx && dispOpt && dispOpt.dataset.id) ? dispOpt.dataset.id : '',
    category,
    bank: isMilTx ? '마일리지' : bank,
    account: finalAccount,
    propType: isReCat ? bank : '',
    location: isReCat ? ((finalAccount && finalAccount !== bank && finalAccount !== '직접입력') ? finalAccount : '') : '',
    amount: isMilTx ? 0 : amt,
    miles: isMilTx ? Math.round(amt) : 0,
    isMileageTx: isMilTx,
    isPrepaidItem: isPpTx,
    rate: isMilTx ? 0 : (parseNum(document.getElementById('assetRateInput').value) || 0),
    depositType: (!isDisposeAct && isDepositSavingsCategoryName(category)) ? ((document.getElementById('assetDepTypeVal') && document.getElementById('assetDepTypeVal').value) || 'deposit') : '',
    taxType: (!isDisposeAct && isDepositSavingsCategoryName(category)) ? ((document.getElementById('assetTaxTypeVal') && document.getElementById('assetTaxTypeVal').value) || 'normal') : '',
    monthlyAmount: (!isDisposeAct && isDepositSavingsCategoryName(category) && ((document.getElementById('assetDepTypeVal') && document.getElementById('assetDepTypeVal').value) === 'installment')) ? amt : 0,
    totalRounds: (!isDisposeAct && isDepositSavingsCategoryName(category) && ((document.getElementById('assetDepTypeVal') && document.getElementById('assetDepTypeVal').value) === 'installment')) ? calcInstallmentRoundsCount(document.getElementById('assetDateVal').value || getTodayISO(), (document.getElementById('assetEndDateVal') && document.getElementById('assetEndDateVal').value) || '') : 0,
    paidRounds: (!isDisposeAct && isDepositSavingsCategoryName(category) && ((document.getElementById('assetDepTypeVal') && document.getElementById('assetDepTypeVal').value) === 'installment')) ? (() => { const prevP = editingAssetTxId && (state.assetTransactions.find(t => t.id === editingAssetTxId) || {}).paidRounds; return (Array.isArray(prevP) && prevP.length > 0) ? prevP.slice() : [1]; })() : [],
    roundDates: (editingAssetTxId && ((state.assetTransactions.find(t => t.id === editingAssetTxId) || {}).roundDates)) || {},
    roundPaidAt: (editingAssetTxId && ((state.assetTransactions.find(t => t.id === editingAssetTxId) || {}).roundPaidAt)) || {},
    disposeFee: (isDisposeAct && category === '부동산') ? (parseNum(document.getElementById('assetDisposeFeeInput') && document.getElementById('assetDisposeFeeInput').value) || 0) : 0,
    disposeTax: (isDisposeAct && category === '부동산') ? (parseNum(document.getElementById('assetDisposeTaxInput') && document.getElementById('assetDisposeTaxInput').value) || 0) : 0,
    isEarlyCancel: (isDisposeAct && isDepositSavingsCategoryName(category)) ? ((document.getElementById('assetEarlyCancelVal') && document.getElementById('assetEarlyCancelVal').value) === '1') : false,
    finalInterest: (isDisposeAct && isDepositSavingsCategoryName(category)) ? (parseNum(document.getElementById('assetFinalInterestInput') && document.getElementById('assetFinalInterestInput').value) || 0) : 0,
    fundingBank: (() => {
      if (isDisposeAct || !isDepositSavingsCategoryName(category)) return '';
      const selEl = document.getElementById('assetFundingAcctSelect');
      const v = (selEl && selEl.value) || '';
      return v ? (v.split('|')[0] || '') : '';
    })(),
    fundingAccount: (() => {
      if (isDisposeAct || !isDepositSavingsCategoryName(category)) return '';
      const selEl = document.getElementById('assetFundingAcctSelect');
      const v = (selEl && selEl.value) || '';
      return v ? (v.split('|')[1] || '') : '';
    })(),
    fundingAcctKey: (() => {
      if (isDisposeAct || !isDepositSavingsCategoryName(category)) return '';
      const selEl = document.getElementById('assetFundingAcctSelect');
      return (selEl && selEl.value) || '';
    })(),
    payoutBank: (() => {
      if (!isDepositSavingsCategoryName(category)) return '';
      const selEl = document.getElementById(isDisposeAct ? 'assetDisposePayoutAcctSelect' : 'assetPayoutAcctSelect');
      const v = (selEl && selEl.value) || '';
      return v ? (v.split('|')[0] || '') : '';
    })(),
    payoutAccount: (() => {
      if (!isDepositSavingsCategoryName(category)) return '';
      const selEl = document.getElementById(isDisposeAct ? 'assetDisposePayoutAcctSelect' : 'assetPayoutAcctSelect');
      const v = (selEl && selEl.value) || '';
      return v ? (v.split('|')[1] || '') : '';
    })(),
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
    if (isMilTx) {
      showToast(isDisposeAct
        ? `${finalAccount} ${fmtNum(amt)}M 사용이 FIFO 만료순으로 차감되었습니다.`
        : `${finalAccount} ${fmtNum(amt)}M 적립이 저장되었습니다.${txObj.endDate ? ` (만료 ${txObj.endDate})` : ' (무기한)'}`);
    } else {
      showToast(action === 'dispose' ? '자산 매도 내역이 반영되었습니다.' : '자산 취득 내역이 저장되었습니다.');
    }
  }

  recomputeAllDerivedLedgers();
  saveState();
  resetAssetEditMode();
  renderAll();
});
