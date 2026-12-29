let secFilterCustomMonth = '';
/* js/09-input-securities.js — 증권 거래 입력(매수/매도/입출금/배당/티커조회), 일반 입력 */

function configureGeneralInputByType(type) {
  const secSel = document.getElementById('inputSection');
  const secField = document.getElementById('genSectionField');
  const titleEl = document.getElementById('genInputBoxTitle');
  const ymStr = `${state.currentYear}.${pad2(state.currentMonth)}`;

  if (type === 'expense') {
    secSel.value = 'expense';
    secField.style.display = 'none';
    titleEl.innerHTML = `지출 내역 입력 (<span id="inputMonthLabel">${ymStr}</span>)`;
    titleEl.style.borderLeftColor = 'var(--col-expense)';
  } else if (type === 'income') {
    secSel.value = 'income';
    secField.style.display = 'none';
    titleEl.innerHTML = `수입 내역 입력 (<span id="inputMonthLabel">${ymStr}</span>)`;
    titleEl.style.borderLeftColor = 'var(--col-income)';
  } else {
    secSel.value = 'asset';
    secField.style.display = 'none';
    titleEl.innerHTML = `자산 내역 입력 (<span id="inputMonthLabel">${ymStr}</span>)`;
    titleEl.style.borderLeftColor = 'var(--col-teal)';
  }
  syncInputCategories();
}

/* ---- Securities Input Form Logic ---- */
function getInvestInstitutions() {
  return [...new Set((state.investAccounts || []).map(a => a.institution))];
}

function getProductsByInstitution(inst) {
  return [...new Set((state.investAccounts || []).filter(a => a.institution === inst).map(a => a.productName || a.account))];
}

function getAccountsByInstAndProd(inst, prod) {
  return (state.investAccounts || []).filter(a => a.institution === inst && (a.productName || a.account) === prod);
}

function getHoldingsInAccount(inst, acct) {
  const secGroup = (state.assetDetails || []).find(g => g.catId === 'ast_sec');
  const penGroup = (state.assetDetails || []).find(g => g.catId === 'ast_pen');
  const all = [...((secGroup && secGroup.items) || []), ...((penGroup && penGroup.items) || [])];
  return all.filter(it => it.institution === inst && it.account === acct);
}

function getSelectedInvestAccount() {
  const inst = document.getElementById('secInstSelect').value;
  const prodEl = document.getElementById('secProdSelect');
  const prod = prodEl ? prodEl.value : '';
  const acct = document.getElementById('secAcctSelect').value;
  return (state.investAccounts || []).find(a => a.institution === inst && (a.productName || a.account) === prod && a.account === acct)
    || (state.investAccounts || []).find(a => a.institution === inst && a.account === acct)
    || null;
}

function isEtfStockName(name) {
  if (!name) return false;
  return /(ETF|TIGER|KODEX|SOL|ACE|RISE|PLUS|KBSTAR|ARIRANG|HANARO|TIMEFOLIO|KOSEF|TREX)/i.test(name);
}

function getCurrentStockNameForForm() {
  const stockSel = document.getElementById('secStockSelect');
  if (!stockSel) return '';
  if (stockSel.value === '__NEW__') return (document.getElementById('secNewStockName').value || '').trim();
  return stockSel.value || '';
}

function isFormFundMode() {
  const txType = document.getElementById('secTxType') && document.getElementById('secTxType').value;
  if (txType !== 'buy' && txType !== 'sell') return false;
  const ticker = (document.getElementById('secTickerInput') && document.getElementById('secTickerInput').value || '').trim();
  if (typeof parseKrFundCode === 'function' && parseKrFundCode(ticker)) return true;
  const stockSel = document.getElementById('secStockSelect');
  if (stockSel && stockSel.value && stockSel.value !== '__NEW__') {
    const opt = stockSel.options[stockSel.selectedIndex];
    if (opt && opt.dataset && opt.dataset.isFund === '1') return true;
  }
  return false;
}

function updateFundInputModeUI() {
  const isFund = isFormFundMode();
  const accInfo = getSelectedInvestAccount();
  const isForeign = !!(accInfo && accInfo.isForeign);
  const qtyLbl = document.getElementById('secQtyLabel');
  const qtyInp = document.getElementById('secQtyInput');
  const priceLbl = document.getElementById('secPriceLabel');
  const priceInp = document.getElementById('secPriceInput');

  document.querySelectorAll('.sec-fund-only').forEach(el => {
    el.style.display = isFund ? '' : 'none';
  });

  if (isFund) {
    if (qtyLbl) qtyLbl.textContent = '거래좌수 (좌)';
    if (qtyInp) qtyInp.placeholder = '예: 829,758 (금액 입력 시 자동계산)';
    if (priceLbl) priceLbl.textContent = '기준가 (1,000좌당 원)';
    if (priceInp) priceInp.placeholder = '예: 1,205.17';
  } else {
    if (qtyLbl) qtyLbl.textContent = '거래수량 (주)';
    if (qtyInp) qtyInp.placeholder = '예: 100';
    if (priceLbl) priceLbl.textContent = isForeign ? '거래단가 (USD)' : '거래단가 (원)';
    if (priceInp) priceInp.placeholder = isForeign ? '예: 28.50' : '예: 15,000';
  }
}

function syncFundQtyFromAmount() {
  if (!isFormFundMode()) return;
  const amt = parseNum(document.getElementById('secFundAmountInput') && document.getElementById('secFundAmountInput').value) || 0;
  const nav = parseNum(document.getElementById('secPriceInput') && document.getElementById('secPriceInput').value) || 0;
  if (amt > 0 && nav > 0) {
    const units = Math.round(amt / (nav / 1000));
    setCommaVal('secQtyInput', units, false);
  }
  autoCalcSecFeeAndTax();
  updateSecPreview();
}

function syncFundAmountFromQtyPrice() {
  if (!isFormFundMode()) return;
  const amtEl = document.getElementById('secFundAmountInput');
  if (!amtEl || document.activeElement === amtEl) return;
  const units = parseNum(document.getElementById('secQtyInput') && document.getElementById('secQtyInput').value) || 0;
  const nav = parseNum(document.getElementById('secPriceInput') && document.getElementById('secPriceInput').value) || 0;
  if (units > 0 && nav > 0) {
    setCommaVal(amtEl, Math.round((units / 1000) * nav), false);
  } else if (units === 0) {
    amtEl.value = '';
  }
}


function autoCalcSecFeeAndTax() {
  const txType = document.getElementById('secTxType').value;
  if (txType !== 'buy' && txType !== 'sell') return;

  const accInfo = getSelectedInvestAccount();
  const isForeign = !!(accInfo && accInfo.isForeign);
  const feeRate = accInfo ? (Number(accInfo.feeRate) || 0) : 0;
  const baseSellTaxRate = accInfo ? (Number(accInfo.sellTaxRate) || 0) : 0;
  const stockName = getCurrentStockNameForForm();
  const isFund = isFormFundMode();
  const effectiveTaxRate = (txType === 'sell' && !isFund && !isEtfStockName(stockName)) ? baseSellTaxRate : 0;

  const qty = parseNum(document.getElementById('secQtyInput').value) || 0;
  const rawPrice = parseNum(document.getElementById('secPriceInput').value) || 0;
  const rawTradeAmt = isFund ? ((qty / 1000) * rawPrice) : (qty * rawPrice);

  const rawFee = isForeign
    ? Number((rawTradeAmt * (feeRate / 100)).toFixed(2))
    : Math.round(rawTradeAmt * (feeRate / 100));

  const rawTax = isForeign
    ? Number((rawTradeAmt * (effectiveTaxRate / 100)).toFixed(2))
    : Math.round(rawTradeAmt * (effectiveTaxRate / 100));

  setCommaVal('secFeeInput', rawTradeAmt > 0 ? rawFee : '', isForeign);
  setCommaVal('secTaxInput', (txType === 'sell' && rawTradeAmt > 0) ? rawTax : '', isForeign);

  const unit = isForeign ? 'USD' : '원';
  document.getElementById('secFeeLabel').textContent = `수수료 (${feeRate}% 자동 · ${unit})`;
  document.getElementById('secTaxLabel').textContent = txType === 'sell'
    ? `제세금/거래세 (${effectiveTaxRate}%${isFund ? ' 펀드면제' : (isEtfStockName(stockName) && baseSellTaxRate > 0 ? ' ETF면제' : ' 자동')} · ${unit})`
    : `제세금 (${unit})`;
}

function isEffectiveForeignMode() {
  const accInfo = getSelectedInvestAccount();
  return !!(accInfo && accInfo.isForeign);
}

async function lookupSecFxRate() {
  const btn = document.getElementById('secFxLookupBtn');
  const fxInp = document.getElementById('secFxRateInput');
  if (!fxInp || typeof fetchUsdKrwRate !== 'function') return;
  if (btn) { btn.disabled = true; btn.textContent = '조회중...'; }
  try {
    const rate = await fetchUsdKrwRate();
    if (rate && rate > 0) {
      setCommaVal(fxInp, rate, true);
      updateSecPreview();
      showToast(`현재 원/달러 환율 조회 완료: ${fmtNum(rate)}원`);
    } else {
      showToast('환율 조회에 실패했습니다. 적용 환율을 직접 입력해 주세요.');
    }
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = '환율조회'; }
  }
}

function getSelectedSecDivIncomeKind() {
  const el = document.getElementById('secDivIncomeKind');
  const v = el ? String(el.value || '').trim() : 'dividend';
  return (typeof SEC_INCOME_KIND_META !== 'undefined' && SEC_INCOME_KIND_META[v]) ? v : 'dividend';
}

function setSecDivIncomeKindUI(kind, skipRefresh = false) {
  const safeKind = (typeof SEC_INCOME_KIND_META !== 'undefined' && SEC_INCOME_KIND_META[kind]) ? kind : 'dividend';
  const hidden = document.getElementById('secDivIncomeKind');
  if (hidden) hidden.value = safeKind;
  document.querySelectorAll('#secDivKindSeg [data-div-kind]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.divKind === safeKind);
  });
  const isDividendMode = (document.getElementById('secTxType') && document.getElementById('secTxType').value) === 'dividend';
  const showStockDivFields = isDividendMode && safeKind === 'dividend';
  document.querySelectorAll('.sec-div-stock-only').forEach(el => {
    el.style.display = showStockDivFields ? '' : 'none';
  });
  if (isDividendMode && safeKind === 'deposit_interest') {
    const stockSel = document.getElementById('secStockSelect');
    if (stockSel && Array.from(stockSel.options).some(o => o.value === '__ETC_DIV__')) {
      stockSel.value = '__ETC_DIV__';
    }
  }
  if (!skipRefresh) {
    updateForeignAccountUI();
    if (showStockDivFields) syncSecDividendQtyFromRecordDate(false);
    updateSecPreview();
  }
}


function getSelectedSecPensionPayoutSource() {
  const el = document.getElementById('secPensionPayoutSource');
  const v = el ? String(el.value || '').trim() : 'general';
  return (typeof PENSION_PAYOUT_SOURCE_META !== 'undefined' && PENSION_PAYOUT_SOURCE_META[v]) ? v : 'general';
}

function setSecPensionPayoutUI(src, skipRefresh = false) {
  const safeSrc = (typeof PENSION_PAYOUT_SOURCE_META !== 'undefined' && PENSION_PAYOUT_SOURCE_META[src]) ? src : 'general';
  const hidden = document.getElementById('secPensionPayoutSource');
  if (hidden) hidden.value = safeSrc;
  document.querySelectorAll('#secPensionPayoutSeg [data-pen-src]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.penSrc === safeSrc);
  });
  if (!skipRefresh) {
    updateForeignAccountUI();
    updateSecPreview();
  }
}

function updatePensionWithdrawVisibility(resetIfHidden = false) {
  const txType = document.getElementById('secTxType') && document.getElementById('secTxType').value;
  const accInfo = getSelectedInvestAccount();
  const isPenWithdraw = txType === 'withdraw' && typeof isPensionInvestAccount === 'function' && isPensionInvestAccount(accInfo);
  document.querySelectorAll('.sec-pension-withdraw-only').forEach(el => {
    el.style.display = isPenWithdraw ? '' : 'none';
  });
  if (!isPenWithdraw && resetIfHidden) {
    setSecPensionPayoutUI('general', true);
  }
  return isPenWithdraw;
}

function updateForeignAccountUI() {
  const isForeign = isEffectiveForeignMode();
  const txType = document.getElementById('secTxType').value;
  const divKind = getSelectedSecDivIncomeKind();

  document.querySelectorAll('.sec-fx-only').forEach(el => { el.style.display = isForeign ? '' : 'none'; });
  document.getElementById('secPriceLabel').textContent = isForeign ? '거래단가 (USD)' : '거래단가 (원)';
  document.getElementById('secPriceInput').placeholder = isForeign ? '예: 28.50' : '예: 15,000';

  const cashLabel = document.getElementById('secCashAmountLabel');
  const memoInp = document.getElementById('secCashMemoInput');
  const unitTxt = isForeign ? 'USD' : '원';
  if (txType === 'dividend') {
    if (divKind === 'bond_interest') {
      cashLabel.textContent = `채권이자 수령액 (세후 · ${unitTxt})`;
      if (memoInp) memoInp.placeholder = '예: 채권 만기이자, 분기 이표지급 등';
    } else if (divKind === 'rp_interest') {
      cashLabel.textContent = `RP/CMA 이자 수령액 (세후 · ${unitTxt})`;
      if (memoInp) memoInp.placeholder = '예: 일반RP(수시) 이자, CMA 이자 등';
    } else if (divKind === 'deposit_interest') {
      cashLabel.textContent = `예탁금이용료 수령액 (세후 · ${unitTxt})`;
      if (memoInp) memoInp.placeholder = '예: 분기 예탁금이용료';
    } else {
      const accInfoForDiv = getSelectedInvestAccount();
      const divTaxPct = typeof getDividendWithholdingTaxRatePct === 'function'
        ? getDividendWithholdingTaxRatePct(accInfoForDiv)
        : (isForeign ? 15 : 0);
      const taxTag = divTaxPct > 0 ? `세후 실수령 · ${unitTxt}` : `비과세 0% · ${unitTxt}`;
      cashLabel.textContent = `총 배당금 (${taxTag})`;
      const divTaxLbl = document.getElementById('secDivTaxLabel');
      if (divTaxLbl) {
        divTaxLbl.textContent = divTaxPct > 0
          ? `배당 원천징수세액 (${divTaxPct}% 자동 · ${unitTxt})`
          : `배당 원천징수세액 (비과세 0% · ${unitTxt})`;
      }
      if (memoInp) memoInp.placeholder = '예: 분기 배당금, ETF 분배금 등';
    }
  } else if (txType === 'withdraw' && updatePensionWithdrawVisibility(false) && getSelectedSecPensionPayoutSource() !== 'general') {
    const pSrc = getSelectedSecPensionPayoutSource();
    const pMeta = (typeof PENSION_PAYOUT_SOURCE_META !== 'undefined' && PENSION_PAYOUT_SOURCE_META[pSrc]) || { label: '연금수령' };
    cashLabel.textContent = `${pMeta.label} 수령액 (${unitTxt})`;
    if (memoInp) memoInp.placeholder = `예: ${pMeta.label} 월정기 연금수령 등`;
  } else {
    updatePensionWithdrawVisibility(false);
    cashLabel.textContent = isForeign ? '거래금액 (USD)' : '거래금액 (원)';
    if (memoInp) memoInp.placeholder = '예: 연말정산 추가납입, 계좌이체 등';
  }
  document.getElementById('secCashAmountInput').placeholder = isForeign ? '예: 120.50' : '예: 1,000,000';
  const divUnitLbl = document.getElementById('secDivUnitLabel');
  if (divUnitLbl) divUnitLbl.textContent = isForeign ? '주당 배당금 (USD)' : '주당 배당금 (원)';
  const divUnitInp = document.getElementById('secDivUnitInput');
  if (divUnitInp) divUnitInp.placeholder = isForeign ? '예: 0.75' : '예: 500';
  updateFundInputModeUI();
  autoCalcSecFeeAndTax();
}

function setSecTxTypeUI(txType) {
  document.getElementById('secTxType').value = txType;
  document.querySelectorAll('#secTxTypeSeg .tx-seg-btn').forEach(b => b.classList.toggle('active', b.dataset.tx === txType));

  const isTrade = txType === 'buy' || txType === 'sell';
  const isSell = txType === 'sell';
  const isDividend = txType === 'dividend';
  const isTransfer = txType === 'deposit' || txType === 'withdraw';
  const showStock = isTrade || isDividend;

  document.querySelectorAll('.sec-stock-row').forEach(el => { el.style.display = showStock ? '' : 'none'; });
  document.querySelectorAll('.sec-trade-only').forEach(el => { el.style.display = isTrade ? '' : 'none'; });
  document.querySelectorAll('.sec-sell-only').forEach(el => { el.style.display = isSell ? '' : 'none'; });
  document.querySelectorAll('.sec-cash-only').forEach(el => { el.style.display = isTrade ? 'none' : ''; });
  document.querySelectorAll('.sec-div-only').forEach(el => { el.style.display = isDividend ? '' : 'none'; });
  document.querySelectorAll('.sec-transfer-only').forEach(el => { el.style.display = isTransfer ? '' : 'none'; });

  if (!isTrade) {
    document.querySelectorAll('.sec-new-stock-only').forEach(el => { el.style.display = 'none'; });
  }
  if (isTransfer) {
    const lbl = document.getElementById('secCounterAcctLabel');
    if (lbl) {
      lbl.textContent = txType === 'deposit'
        ? '출처 계좌 (보내는 계좌 · 증권계좌 선택 시 자동 출금 페어)'
        : '대상 계좌 (받는 계좌 · 증권계좌 선택 시 자동 입금 페어)';
    }
    refreshSecCounterAccountDropdowns();
  }
  if (isDividend) {
    const recEl = document.getElementById('secDivRecordDate');
    if (recEl && !recEl.value) {
      setSecDivRecordDateValue(document.getElementById('secTxDate').value || getTodayISO());
    }
  }
  if (isDividend) {
    setSecDivIncomeKindUI(getSelectedSecDivIncomeKind(), true);
  }
  updatePensionWithdrawVisibility(txType !== 'withdraw');
  updateForeignAccountUI();
  syncSecStockDropdown();
  if (isDividend && getSelectedSecDivIncomeKind() === 'dividend') {
    syncSecDividendQtyFromRecordDate(false);
  }
  autoCalcSecFeeAndTax();
  updateSecPreview();
}

function refreshSecCounterAccountDropdowns(preserveBank = null, preserveAcct = null) {
  const bankSel = document.getElementById('secCounterBankSelect');
  const acctSel = document.getElementById('secCounterAcctSelect');
  if (!bankSel || !acctSel) return;

  const acctMap = typeof getIncomeAccountsMap === 'function' ? getIncomeAccountsMap() : new Map();
  const banks = [...acctMap.keys()];
  const prevBank = preserveBank !== null ? preserveBank : (bankSel.value || '');

  bankSel.innerHTML = `<option value="">선택 안함 (외부/직접)</option>` +
    banks.map(b => `<option value="${escapeAttrText(b)}">${escapeAttrText(b)}</option>`).join('');
  bankSel.value = (prevBank && banks.includes(prevBank)) ? prevBank : '';

  syncSecCounterAcctDropdown(preserveAcct);
}

function syncSecCounterAcctDropdown(preserveAcct = null) {
  const bankSel = document.getElementById('secCounterBankSelect');
  const acctSel = document.getElementById('secCounterAcctSelect');
  if (!bankSel || !acctSel) return;

  const bank = bankSel.value;
  if (!bank) {
    acctSel.innerHTML = `<option value="">계좌 미지정</option>`;
    acctSel.value = '';
    updateSecPreview();
    return;
  }

  const acctMap = typeof getIncomeAccountsMap === 'function' ? getIncomeAccountsMap() : new Map();
  const list = acctMap.has(bank) ? [...acctMap.get(bank)] : [];
  const prevAcct = preserveAcct !== null ? preserveAcct : (acctSel.value || (list[0] || ''));

  acctSel.innerHTML = list.length
    ? list.map(a => {
        const isSec = (state.investAccounts || []).some(ia => ia.institution === bank && ia.account === a);
        return `<option value="${escapeAttrText(a)}">${escapeAttrText(a)}${isSec ? ' [증권]' : ''}</option>`;
      }).join('')
    : `<option value="">등록된 계좌 없음</option>`;
  if (prevAcct && list.includes(prevAcct)) acctSel.value = prevAcct;
  updateSecPreview();
}

function findCounterInvestAccount(bank, acct, curInst, curAcct) {
  if (!bank || !acct) return null;
  if (bank === curInst && acct === curAcct) return null;
  return (state.investAccounts || []).find(a => a.institution === bank && a.account === acct) || null;
}

function syncSecDividendQtyFromRecordDate(showNotice = false) {
  if (document.getElementById('secTxType').value !== 'dividend') return;
  const inst = document.getElementById('secInstSelect').value;
  const acct = document.getElementById('secAcctSelect').value;
  const stockVal = document.getElementById('secStockSelect').value;
  const recDate = (document.getElementById('secDivRecordDate') && document.getElementById('secDivRecordDate').value)
    || document.getElementById('secTxDate').value
    || getTodayISO();

  const qtyInp = document.getElementById('secDivQtyInput');
  if (!qtyInp) return;

  if (!stockVal || stockVal === '__ETC_DIV__') {
    if (showNotice) showToast('종목을 선택하면 기준일 잔고가 자동 입력됩니다.');
    return;
  }
  const asOfQty = getHoldingQtyAsOfDate(inst, acct, stockVal, recDate);
  setCommaVal(qtyInp, asOfQty > 0 ? asOfQty : '', true);
  recalcDividendTotalFromQtyUnit();
  if (showNotice) {
    showToast(`${recDate} 기준 '${stockVal}' 보유수량: ${fmtNum(asOfQty)}주`);
  }
}

function recalcDividendTotalFromQtyUnit() {
  if (document.getElementById('secTxType').value !== 'dividend') return;
  const qty = parseNum(document.getElementById('secDivQtyInput') && document.getElementById('secDivQtyInput').value) || 0;
  const unit = parseNum(document.getElementById('secDivUnitInput') && document.getElementById('secDivUnitInput').value) || 0;
  const isForeign = isEffectiveForeignMode();
  const accInfo = getSelectedInvestAccount();
  if (qty > 0 && unit > 0) {
    const ratePct = typeof getDividendWithholdingTaxRatePct === 'function'
      ? getDividendWithholdingTaxRatePct(accInfo)
      : (isForeign ? 15 : 0);
    const calc = typeof calcDividendWithholding === 'function'
      ? calcDividendWithholding({ gross: qty * unit, taxRatePct: ratePct, isForeign })
      : { gross: qty * unit, tax: 0, net: isForeign ? Number((qty * unit).toFixed(2)) : Math.round(qty * unit), taxRatePct: ratePct };
    if (document.getElementById('secDivTaxInput')) {
      setCommaVal('secDivTaxInput', calc.tax > 0 ? calc.tax : '', isForeign);
    }
    setCommaVal('secCashAmountInput', calc.net, isForeign);
  }
  updateSecPreview();
}

function recalcDividendNetFromTaxInput() {
  if (document.getElementById('secTxType').value !== 'dividend') return;
  const qty = parseNum(document.getElementById('secDivQtyInput') && document.getElementById('secDivQtyInput').value) || 0;
  const unit = parseNum(document.getElementById('secDivUnitInput') && document.getElementById('secDivUnitInput').value) || 0;
  if (qty > 0 && unit > 0) {
    const isForeign = isEffectiveForeignMode();
    const customTax = Math.max(0, parseNum(document.getElementById('secDivTaxInput') && document.getElementById('secDivTaxInput').value) || 0);
    const gross = qty * unit;
    const net = isForeign
      ? Math.max(0, Number((gross - customTax).toFixed(2)))
      : Math.max(0, Math.round(gross) - Math.round(customTax));
    setCommaVal('secCashAmountInput', net, isForeign);
  }
  updateSecPreview();
}

async function lookupDividendForSelectedStock() {
  const stockSel = document.getElementById('secStockSelect');
  const unitInp = document.getElementById('secDivUnitInput');
  const btn = document.getElementById('secDivLookupBtn');
  if (!stockSel || !unitInp) return;

  const opt = stockSel.options[stockSel.selectedIndex];
  const ticker = (opt && opt.dataset && opt.dataset.ticker) ? opt.dataset.ticker.trim() : '';
  if (!ticker) {
    showToast('선택한 종목에 등록된 티커가 없습니다. 주당 배당금을 직접 입력해 주세요.');
    unitInp.focus();
    return;
  }

  if (btn) { btn.disabled = true; btn.textContent = '조회중...'; }
  try {
    const res = await fetchLatestDividendPerShare(ticker);
    if (res && res.amount > 0) {
      const isForeign = isEffectiveForeignMode();
      const isResUsd = !!(res.currency && res.currency !== 'KRW');
      setCommaVal(unitInp, res.amount, isForeign || isResUsd);
      recalcDividendTotalFromQtyUnit();
      if (isForeign && typeof fetchUsdKrwRate === 'function' && !(parseNum(document.getElementById('secFxRateInput').value) > 0)) {
        fetchUsdKrwRate().then(r => {
          if (r > 0 && !(parseNum(document.getElementById('secFxRateInput').value) > 0)) {
            setCommaVal('secFxRateInput', r, true);
            updateSecPreview();
          }
        }).catch(() => {});
      }
      const unitStr = isResUsd ? `$${res.amount}` : `${fmtNum(res.amount)}원`;
      showToast(`최근 배당금 조회 완료: 주당 ${unitStr}${res.date ? ` (${res.date})` : ''}`);
    } else {
      showToast('티커에서 최근 배당금 정보를 찾지 못했습니다. 주당 배당금을 직접 입력해 주세요.');
      unitInp.focus();
    }
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = '배당조회'; }
  }
}

function refreshSecuritiesFormDropdowns(preserveInst = null, preserveProd = null, preserveAcct = null, preserveStock = null) {
  const instSel = document.getElementById('secInstSelect');
  const insts = getInvestInstitutions();
  const prevInst = preserveInst || instSel.value || insts[0] || '';
  instSel.innerHTML = insts.map(i => `<option value="${i}">${i}</option>`).join('');
  if (insts.includes(prevInst)) instSel.value = prevInst;

  // Resolve productName automatically if caller only knows inst + acct
  let resolvedProd = preserveProd;
  if (!resolvedProd && preserveAcct) {
    const matched = (state.investAccounts || []).find(a => a.institution === instSel.value && a.account === preserveAcct);
    if (matched) resolvedProd = matched.productName || matched.account;
  }
  syncSecProductDropdown(resolvedProd, preserveAcct, preserveStock);
}

function syncSecProductDropdown(preserveProd = null, preserveAcct = null, preserveStock = null) {
  const inst = document.getElementById('secInstSelect').value;
  const prodSel = document.getElementById('secProdSelect');
  const prods = getProductsByInstitution(inst);
  const prevProd = preserveProd || prodSel.value || prods[0] || '';
  prodSel.innerHTML = prods.length
    ? prods.map(p => `<option value="${p}">${p}</option>`).join('')
    : `<option value="">등록된 상품 없음</option>`;
  if (prods.includes(prevProd)) prodSel.value = prevProd;

  syncSecAccountDropdown(preserveAcct, preserveStock);
}

function syncSecAccountDropdown(preserveAcct = null, preserveStock = null) {
  const inst = document.getElementById('secInstSelect').value;
  const prod = document.getElementById('secProdSelect').value;
  const acctSel = document.getElementById('secAcctSelect');
  const accts = getAccountsByInstAndProd(inst, prod);
  const prevAcct = preserveAcct || acctSel.value || (accts[0] ? accts[0].account : '');
  acctSel.innerHTML = accts.length
    ? accts.map(a => `<option value="${a.account}">${a.account}${a.isPension ? ' [연금]' : ''}${a.isForeign ? ' [해외/USD]' : ''}</option>`).join('')
    : `<option value="">등록된 계좌 없음</option>`;
  if (accts.some(a => a.account === prevAcct)) acctSel.value = prevAcct;

  updateForeignAccountUI();
  syncSecStockDropdown(preserveStock);
}

function syncSecStockDropdown(preserveStock = null) {
  const txType = document.getElementById('secTxType').value;
  const inst = document.getElementById('secInstSelect').value;
  const acct = document.getElementById('secAcctSelect').value;
  const stockSel = document.getElementById('secStockSelect');
  const holdings = getHoldingsInAccount(inst, acct);
  const prevVal = preserveStock !== null ? preserveStock : stockSel.value;

  let optionsHtml = holdings.map(h => {
    const isF = !!h.isFund || (typeof parseKrFundCode === 'function' && !!parseKrFundCode(h.ticker));
    const qtyTxt = isF ? `${fmtNum(Math.round((Number(h.qty) || 0) * 1000))}좌` : `${fmtNum(h.qty)}주`;
    return `<option value="${h.name}" data-ticker="${h.ticker || ''}" data-is-fund="${isF ? '1' : '0'}">${h.name} (보유 ${qtyTxt})</option>`;
  }).join('');

  if (txType === 'buy') {
    optionsHtml += `<option value="__NEW__">+ 신규종목 직접 입력</option>`;
  } else if (txType === 'sell') {
    if (!holdings.length) optionsHtml = `<option value="">보유 종목 없음</option>`;
  } else if (txType === 'dividend') {
    optionsHtml += `<option value="__ETC_DIV__">기타 / 계좌 배당</option>`;
  }

  stockSel.innerHTML = optionsHtml;

  if (prevVal && Array.from(stockSel.options).some(o => o.value === prevVal)) {
    stockSel.value = prevVal;
  } else if (holdings.length) {
    stockSel.value = holdings[0].name;
  } else if (txType === 'buy') {
    stockSel.value = '__NEW__';
  } else if (txType === 'dividend') {
    stockSel.value = '__ETC_DIV__';
  } else {
    stockSel.value = '';
  }

  syncSecStockSelectionUI(false);
}

function syncSecStockSelectionUI(clearTickerOnNew = true) {
  const txType = document.getElementById('secTxType').value;
  const isBuy = txType === 'buy';
  const stockSel = document.getElementById('secStockSelect');
  const isNew = isBuy && stockSel.value === '__NEW__';
  const tickerInput = document.getElementById('secTickerInput');
  const lookupBtn = document.getElementById('secTickerLookupBtn');

  document.querySelectorAll('.sec-new-stock-only').forEach(el => { el.style.display = isNew ? '' : 'none'; });
  if (lookupBtn) lookupBtn.style.display = isNew ? '' : 'none';

  if (isNew) {
    tickerInput.readOnly = false;
    if (clearTickerOnNew) tickerInput.value = '';
    tickerInput.placeholder = '예: 005930, SCHD, 펀드코드(K55...) 또는 종목명';
  } else {
    tickerInput.readOnly = true;
    const opt = stockSel.options[stockSel.selectedIndex];
    tickerInput.value = (opt && opt.dataset.ticker) ? opt.dataset.ticker : '';
    tickerInput.placeholder = '등록된 티커 없음';
  }
  updateFundInputModeUI();
  updateSecPreview();
}

async function lookupTickerName() {
  const tickerEl = document.getElementById('secTickerInput');
  const nameEl = document.getElementById('secNewStockName');
  const priceEl = document.getElementById('secPriceInput');
  const lookupBtn = document.getElementById('secTickerLookupBtn');

  const rawOrig = tickerEl.value.trim();
  const raw = rawOrig.toUpperCase();
  if (!rawOrig) { showToast('티커 또는 종목명을 먼저 입력하세요.'); return; }

  const applyResult = (ticker, name, price = null, currency = 'KRW', extra = {}) => {
    tickerEl.value = ticker;
    nameEl.value = name;
    const isFund = !!extra.isFund || (typeof parseKrFundCode === 'function' && !!parseKrFundCode(ticker));
    updateFundInputModeUI();
    const accInfo = getSelectedInvestAccount();
    const isForeign = !!(accInfo && accInfo.isForeign);
    let priceMsg = '';
    if (price && price > 0) {
      if (!parseNum(priceEl.value)) {
        setCommaVal(priceEl, price, isForeign || isFund);
      }
      if (isFund) {
        const dtPart = extra.baseDate ? ` (${extra.baseDate})` : '';
        priceMsg = ` · 기준가 ${Number(price).toLocaleString('ko-KR', { maximumFractionDigits: 2 })}원/1,000좌${dtPart}`;
        syncFundQtyFromAmount();
      } else {
        priceMsg = currency === 'KRW' ? ` · 현재가 ${fmtNum(price)}원` : ` · $${price}`;
      }
    }
    autoCalcSecFeeAndTax();
    updateSecPreview();
    showToast(`조회 성공: ${name} (${ticker})${priceMsg}`);
  };

  // 1) Instant lookup from built-in dictionary (.KS / .KQ / US ticker / Korean name)
  const krx = parseKrxCode(raw);
  const directCandidates = krx
    ? (krx.suffix ? [`${krx.code}.${krx.suffix}`] : [`${krx.code}.KS`, `${krx.code}.KQ`])
    : [raw];

  for (const cand of directCandidates) {
    if (KNOWN_TICKERS[cand]) {
      applyResult(cand, KNOWN_TICKERS[cand]);
      // Background price fetch if price input is empty
      if (!parseNum(priceEl.value)) {
        fetchYahooPrice(cand).then(p => {
          if (p && p > 0 && tickerEl.value === cand && !parseNum(priceEl.value)) {
            const accInfo = getSelectedInvestAccount();
            setCommaVal(priceEl, p, !!(accInfo && accInfo.isForeign));
            autoCalcSecFeeAndTax();
            updateSecPreview();
          }
        }).catch(() => {});
      }
      return;
    }
  }

  // Korean name match in built-in dictionary (exact first, then partial)
  if (/[가-힣]/.test(rawOrig)) {
    const cleanQ = rawOrig.replace(/\s+/g, '').toLowerCase();
    const entries = Object.entries(KNOWN_TICKERS);
    const exactMatch = entries.find(([, nm]) => nm.replace(/\s+/g, '').toLowerCase() === cleanQ);
    if (exactMatch) {
      applyResult(exactMatch[0], exactMatch[1]);
      return;
    }
  }

  // 2) Live multi-source lookup (Naver Stock API + Yahoo Finance via parallel CORS proxies)
  if (lookupBtn) { lookupBtn.disabled = true; lookupBtn.textContent = '조회중...'; }
  showToast(`'${rawOrig}' 종목 조회 중...`);
  try {
    const res = await lookupStockQuote(rawOrig);
    if (res && res.name) {
      applyResult(res.ticker, res.name, res.price, res.currency, res);
      return;
    }
    if (res && res.price && res.price > 0) {
      tickerEl.value = res.ticker;
      const isFund = !!res.isFund || (typeof parseKrFundCode === 'function' && !!parseKrFundCode(res.ticker));
      updateFundInputModeUI();
      const accInfo = getSelectedInvestAccount();
      const isForeign = !!(accInfo && accInfo.isForeign);
      if (!parseNum(priceEl.value)) setCommaVal(priceEl, res.price, isForeign || isFund);
      if (isFund) syncFundQtyFromAmount();
      autoCalcSecFeeAndTax();
      updateSecPreview();
      nameEl.focus();
      const pTxt = isFund ? `기준가 ${Number(res.price).toLocaleString('ko-KR', { maximumFractionDigits: 2 })}원` : `현재가 ${fmtNum(res.price)}원`;
      showToast(`${isFund ? '펀드코드' : '티커'}(${res.ticker}) · ${pTxt} 확인됨 · ${isFund ? '펀드명' : '종목명'}을 입력하세요.`);
      return;
    }
    // Partial match fallback from built-in dictionary if network fails
    if (/[가-힣]/.test(rawOrig)) {
      const cleanQ = rawOrig.replace(/\s+/g, '').toLowerCase();
      const partial = Object.entries(KNOWN_TICKERS).find(([, nm]) => nm.replace(/\s+/g, '').toLowerCase().includes(cleanQ));
      if (partial) {
        applyResult(partial[0], partial[1]);
        return;
      }
    }
    showToast('자동 조회에 실패했습니다. 종목명을 직접 입력해 주세요.');
  } finally {
    if (lookupBtn) { lookupBtn.disabled = false; lookupBtn.textContent = '조회'; }
  }
}

function updateSecPreview() {
  const box = document.getElementById('secPreviewBox');
  const txType = document.getElementById('secTxType').value;
  const inst = document.getElementById('secInstSelect').value;
  const acct = document.getElementById('secAcctSelect').value;
  const accInfo = getSelectedInvestAccount();
  const isForeign = isEffectiveForeignMode();
  const fxRate = isForeign ? (parseNum(document.getElementById('secFxRateInput').value) || 0) : 1;
  const grp = (state.assetDetails || []).find(g => g.catId === (accInfo ? accInfo.groupCatId : 'ast_sec'));
  const acctMeta = grp && grp.accountMeta ? grp.accountMeta[`${inst}|${acct}`] : null;

  if (txType === 'deposit' || txType === 'withdraw' || txType === 'dividend') {
    const rawAmt = parseNum(document.getElementById('secCashAmountInput').value) || 0;
    const krwAmt = Math.round(rawAmt * fxRate);
    const curCash = acctMeta ? acctMeta.cash : 0;
    const nextCash = txType === 'withdraw' ? curCash - krwAmt : curCash + krwAmt;
    const fxNote = isForeign ? ` ($${rawAmt.toLocaleString('en-US')} × ${fmtNum(fxRate)}원)` : '';

    const cBank = (document.getElementById('secCounterBankSelect') && document.getElementById('secCounterBankSelect').value) || '';
    const cAcct = (document.getElementById('secCounterAcctSelect') && document.getElementById('secCounterAcctSelect').value) || '';
    const counterSec = (txType === 'deposit' || txType === 'withdraw') ? findCounterInvestAccount(cBank, cAcct, inst, acct) : null;
    const counterNote = (cBank && cAcct)
      ? (counterSec
        ? ` · <strong style="color:var(--col-teal);">⇄ ${cBank} ${cAcct} 자동 ${txType === 'deposit' ? '출금' : '입금'} 페어</strong>`
        : ` · ${txType === 'deposit' ? '출처' : '대상'}: ${cBank} ${cAcct}`)
      : '';

    if (txType === 'dividend') {
      const divKind = getSelectedSecDivIncomeKind();
      const kMeta = (typeof SEC_INCOME_KIND_META !== 'undefined' && SEC_INCOME_KIND_META[divKind]) || { label: '배당금', isDividend: true };
      const dQty = divKind === 'dividend' ? (parseNum(document.getElementById('secDivQtyInput') && document.getElementById('secDivQtyInput').value) || 0) : 0;
      const dUnit = divKind === 'dividend' ? (parseNum(document.getElementById('secDivUnitInput') && document.getElementById('secDivUnitInput').value) || 0) : 0;
      const dRawTax = divKind === 'dividend' ? Math.max(0, parseNum(document.getElementById('secDivTaxInput') && document.getElementById('secDivTaxInput').value) || 0) : 0;
      const dTaxKrw = Math.round(dRawTax * fxRate);
      const recDt = divKind === 'dividend' ? ((document.getElementById('secDivRecordDate') && document.getElementById('secDivRecordDate').value) || '') : '';
      const calcStr = (dQty > 0 && dUnit > 0) ? ` (${fmtNum(dQty)}주 × ${isForeign ? `$${dUnit}` : `${fmtNum(dUnit)}원`}${recDt ? ` · 기준 ${recDt}` : ''})` : '';
      const taxStr = dRawTax > 0
        ? ` · <span style="color:var(--col-expense); font-weight:700;">세금 -${isForeign ? `$${dRawTax.toLocaleString('en-US', { maximumFractionDigits: 2 })} (${fmtNum(dTaxKrw)}원)` : `${fmtNum(dTaxKrw)}원`}</span>`
        : '';
      const fxWarn = (isForeign && !(fxRate > 0)) ? ` <span style="color:var(--col-expense); font-weight:800;">(적용 환율 입력 필요)</span>` : '';
      const kindTitle = kMeta.isDividend ? (isForeign ? '세후 배당금(원화환산)' : (dRawTax > 0 ? '세후 배당금' : '배당금')) : (isForeign ? `${kMeta.label}(원화환산)` : kMeta.label);
      const exclNote = !kMeta.isDividend ? ' <span style="font-size:10.5px; color:var(--text-muted);">(금융소득 반영 · 배당률 제외)</span>' : '';
      box.innerHTML = `
        <span>${kindTitle}: <strong style="color:var(--col-purple);">${fmtNum(krwAmt)}원</strong>${calcStr}${fxNote}${taxStr}${fxWarn}${exclNote}</span>
        <span>예수금: ${fmtNum(curCash)}원 → <strong style="color:var(--col-asset);">${fmtNum(nextCash)}원</strong></span>
      `;
    } else if (txType === 'withdraw' && typeof isPensionInvestAccount === 'function' && isPensionInvestAccount(accInfo) && getSelectedSecPensionPayoutSource() !== 'general') {
      const pSrc = getSelectedSecPensionPayoutSource();
      const pMeta = (typeof PENSION_PAYOUT_SOURCE_META !== 'undefined' && PENSION_PAYOUT_SOURCE_META[pSrc]) || { label: '연금수령', inPrivateLimit: false };
      const limitTag = pMeta.inPrivateLimit
        ? '연 1,500만 분리과세 한도 포함'
        : (pSrc === 'severance' ? '퇴직소득세 감면 분리과세 · 한도 제외' : '비과세 원금 · 한도 제외');
      box.innerHTML = `
        <span><strong style="color:var(--col-purple);">연금수령 (${pMeta.label})</strong>: <strong>+${fmtNum(krwAmt)}원</strong> → 대시보드 '연금소득' 자동 반영 <span style="font-size:10.5px; color:var(--text-muted);">(${limitTag})</span></span>
        <span>계좌 예수금: ${fmtNum(curCash)}원 → <strong style="color:var(--col-asset);">${fmtNum(nextCash)}원</strong>${counterNote}</span>
      `;
    } else if (acctMeta && acctMeta.isPension) {
      const limit = acctMeta.taxLimit || 0;
      const curYtd = acctMeta.ytdDeposit || 0;
      const nextYtd = txType === 'deposit' ? curYtd + krwAmt : Math.max(0, curYtd - krwAmt);
      const rem = limit > 0 ? Math.max(0, limit - nextYtd) : 0;
      box.innerHTML = `
        <span>예수금: <strong>${fmtNum(curCash)}원</strong> → <strong style="color:var(--col-asset);">${fmtNum(nextCash)}원</strong></span>
        <span>${limit > 0 ? `당해년도 납입: <strong>${fmtNum(nextYtd)}원</strong> (세액공제 잔여 <strong style="color:var(--col-purple);">${fmtNum(rem)}원</strong>)` : `${acctMeta.includeTaxCredit === false ? '공제 제외' : (acctMeta.taxType || '연금계좌')} · 당해년도 납입: <strong>${fmtNum(nextYtd)}원</strong>`}</span>
      `;
    } else {
      box.innerHTML = `
        <span>계좌 예수금: <strong>${fmtNum(curCash)}원</strong> → <strong style="color:var(--col-asset);">${fmtNum(nextCash)}원</strong>${fxNote}</span>
        <span>${txType === 'deposit' ? '예수금 입금 반영' : '예수금 출금 반영'}${counterNote}</span>
      `;
    }
    return;
  }

  // buy / sell preview (with fee & sell tax + Korean fund 1,000좌 conversion)
  const isFund = isFormFundMode();
  const rawInputQty = parseNum(document.getElementById('secQtyInput').value) || 0;
  const qty = isFund ? (rawInputQty / 1000) : rawInputQty; // internal qty: 천좌 for fund, 주 for stock
  const rawPrice = parseNum(document.getElementById('secPriceInput').value) || 0;
  const rawFee = parseNum(document.getElementById('secFeeInput').value) || 0;
  const rawTax = txType === 'sell' ? (parseNum(document.getElementById('secTaxInput').value) || 0) : 0;

  const krwPrice = isFund ? rawPrice : (rawPrice * fxRate);
  const fundAmtManual = isFund ? (parseNum(document.getElementById('secFundAmountInput') && document.getElementById('secFundAmountInput').value) || 0) : 0;
  const calcTradeKrw = Math.round(qty * krwPrice);
  const totalAmtKrw = (isFund && fundAmtManual > 0 && Math.abs(fundAmtManual - calcTradeKrw) <= 10) ? Math.round(fundAmtManual) : calcTradeKrw;
  const feeKrw = Math.round(rawFee * (isFund ? 1 : fxRate));
  const taxKrw = Math.round(rawTax * (isFund ? 1 : fxRate));
  const netSettlement = txType === 'buy' ? (totalAmtKrw + feeKrw) : Math.max(0, totalAmtKrw - feeKrw - taxKrw);

  const stockVal = document.getElementById('secStockSelect').value;
  const holdings = getHoldingsInAccount(inst, acct);
  const existing = (stockVal && stockVal !== '__NEW__') ? holdings.find(h => h.name === stockVal) : null;

  const fmtNav = v => Number(v || 0).toLocaleString('ko-KR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  let calcInfo = '';
  if (txType === 'buy') {
    if (!existing || existing.qty <= 0) {
      if (isFund) {
        const effNav = qty > 0 ? (netSettlement / qty) : 0;
        const unitPrice1 = rawPrice > 0 ? (rawPrice / 1000).toFixed(4) : '0';
        calcInfo = qty > 0
          ? `펀드 평단 기준가: <strong>${fmtNav(effNav)}원</strong> (1좌당 ${unitPrice1}원 · ${fmtNum(rawInputQty)}좌)`
          : '기준가(1,000좌당)와 좌수 또는 거래금액을 입력하세요.';
      } else {
        const effAvg = qty > 0 ? Math.round(netSettlement / qty) : 0;
        calcInfo = qty > 0 ? `신규 평단가(수수료포함): <strong>${fmtNum(effAvg)}원</strong> (${fmtNum(qty)}주)` : '수량·단가를 입력하세요.';
      }
    } else {
      const newQty = existing.qty + qty;
      if (isFund) {
        const newNav = newQty > 0 ? ((existing.qty * existing.avgPrice + netSettlement) / newQty) : 0;
        calcInfo = `평단 기준가: ${fmtNav(existing.avgPrice)}원 → <strong style="color:var(--up);">${fmtNav(newNav)}원</strong> (${fmtNum(Math.round(newQty * 1000))}좌)`;
      } else {
        const newAvg = newQty > 0 ? Math.round((existing.qty * existing.avgPrice + netSettlement) / newQty) : 0;
        calcInfo = `평단가: ${fmtNum(existing.avgPrice)}원 → <strong style="color:var(--up);">${fmtNum(newAvg)}원</strong> (${fmtNum(newQty)}주)`;
      }
    }
  } else {
    if (!existing || existing.qty <= 0) {
      calcInfo = `<span style="color:var(--col-expense);">매도 가능한 보유 종목이 없습니다.</span>`;
    } else {
      const remQty = Math.max(0, existing.qty - qty);
      const costBasis = Math.round(qty * existing.avgPrice);
      const estGain = netSettlement - costBasis;
      const estRate = costBasis > 0 ? (estGain / costBasis) * 100 : 0;
      const gainColor = estGain > 0 ? 'var(--up)' : (estGain < 0 ? 'var(--down)' : 'var(--text-muted)');
      const gainSign = estGain > 0 ? '+' : (estGain < 0 ? '-' : '');
      const isTaxExempt = isTaxExemptInvestAccount(accInfo, { productName: (document.getElementById('secProdSelect') && document.getElementById('secProdSelect').value) || '', account: acct });
      const taxNote = qty > 0
        ? (isTaxExempt ? ' · <span style="color:var(--text-muted);">연금/ISA(양도소득 제외)</span>' : (estGain > 0 ? ' · <span style="color:var(--col-income); font-weight:800;">양도·기타소득 자동반영</span>' : ''))
        : '';
      const profitStr = qty > 0
        ? `예상 수익: <strong style="color:${gainColor};">${gainSign}${fmtNum(Math.abs(estGain))}원 (${gainSign}${Math.abs(estRate).toFixed(2)}%)</strong>${taxNote} · `
        : '';
      if (isFund) {
        const remUnits = Math.round(remQty * 1000);
        calcInfo = profitStr + (remUnits <= 0
          ? `전량 환매 → <strong style="color:var(--down);">보유 0좌</strong>`
          : `잔여 <strong>${fmtNum(remUnits)}좌</strong> (평단 기준가 ${fmtNav(existing.avgPrice)}원)`);
      } else {
        calcInfo = profitStr + (remQty === 0
          ? `전량 매도 → <strong style="color:var(--down);">보유 0주</strong>`
          : `잔여 <strong>${fmtNum(remQty)}주</strong> (평단 ${fmtNum(existing.avgPrice)}원)`);
      }
    }
  }

  const curCash = acctMeta ? acctMeta.cash : 0;
  const nextCash = txType === 'buy' ? curCash - netSettlement : curCash + netSettlement;
  const fxNote = isForeign ? ` ($${(qty * rawPrice).toLocaleString('en-US', { maximumFractionDigits: 2 })} × ${fmtNum(fxRate)}원)` : '';
  const costNote = txType === 'buy'
    ? `수수료 ${fmtNum(feeKrw)}원 · 실출금 <strong>${fmtNum(netSettlement)}원</strong>`
    : `수수료 ${fmtNum(feeKrw)}원 / 세금 ${fmtNum(taxKrw)}원 · 실입금 <strong>${fmtNum(netSettlement)}원</strong>`;

  box.innerHTML = `
    <span>거래금액: <strong style="color:var(--text);">${fmtNum(totalAmtKrw)}원</strong>${fxNote} (${costNote})</span>
    <span>예수금: ${fmtNum(curCash)}원 → <strong style="color:var(--col-asset);">${fmtNum(nextCash)}원</strong></span>
    <span>${calcInfo}</span>
  `;
}

function resetSecEditMode() {
  editingSecTxId = null;
  document.getElementById('secEditBanner').style.display = 'none';
  document.getElementById('secCancelEditBtn').style.display = 'none';
  document.getElementById('secSubmitBtn').textContent = '입력';
  document.getElementById('secQtyInput').value = '';
  document.getElementById('secPriceInput').value = '';
  if (document.getElementById('secFundAmountInput')) document.getElementById('secFundAmountInput').value = '';
  document.getElementById('secFeeInput').value = '';
  document.getElementById('secTaxInput').value = '';
  document.getElementById('secNewStockName').value = '';
  document.getElementById('secNewStockTags').value = '';
  document.getElementById('secCashAmountInput').value = '';
  document.getElementById('secCashMemoInput').value = '';
  if (document.getElementById('secDivQtyInput')) document.getElementById('secDivQtyInput').value = '';
  if (document.getElementById('secDivUnitInput')) document.getElementById('secDivUnitInput').value = '';
  if (document.getElementById('secDivTaxInput')) document.getElementById('secDivTaxInput').value = '';
  setSecDivIncomeKindUI('dividend', true);
  setSecPensionPayoutUI('general', true);
  setSecDateValue(getTodayISO());
  setSecDivRecordDateValue(getTodayISO());
  refreshSecCounterAccountDropdowns('', '');
  setSecTxTypeUI('buy');
  renderSecRecentLogs();
}

function startEditSecTx(txId) {
  const tx = (state.secTransactions || []).find(t => t.id === txId);
  if (!tx) return;

  editingSecTxId = txId;
  document.getElementById('secEditBanner').style.display = 'flex';
  document.getElementById('secCancelEditBtn').style.display = '';
  document.getElementById('secSubmitBtn').textContent = '수정 저장';

  setSecDateValue(tx.date || getTodayISO());
  setSecTxTypeUI(tx.txType);
  refreshSecuritiesFormDropdowns(tx.institution, tx.productName || null, tx.account, tx.itemName || '__NEW__');

  if (tx.isForeign && tx.fxRate) {
    setCommaVal('secFxRateInput', tx.fxRate, true);
  }

  if (tx.txType === 'buy' || tx.txType === 'sell') {
    const stockSel = document.getElementById('secStockSelect');
    if (Array.from(stockSel.options).some(o => o.value === tx.itemName)) {
      stockSel.value = tx.itemName;
      syncSecStockSelectionUI(false);
    } else if (tx.txType === 'buy') {
      stockSel.value = '__NEW__';
      syncSecStockSelectionUI(false);
      document.getElementById('secNewStockName').value = tx.itemName || '';
      document.getElementById('secTickerInput').value = tx.ticker || '';
      document.getElementById('secNewStockTags').value = (tx.tags || []).join(' ');
    }
    const isFundTx = !!tx.isFund || (typeof parseKrFundCode === 'function' && !!parseKrFundCode(tx.ticker));
    updateFundInputModeUI();
    if (isFundTx) {
      const units = tx.fundUnits || Math.round((Number(tx.qty) || 0) * 1000);
      setCommaVal('secQtyInput', units || '', false);
      setCommaVal('secPriceInput', tx.rawPrice || tx.price || '', true);
      setCommaVal('secFundAmountInput', tx.amount || '', false);
    } else {
      setCommaVal('secQtyInput', tx.qty || '', true);
      setCommaVal('secPriceInput', tx.isForeign ? (tx.rawPrice || '') : (tx.price || ''), !!tx.isForeign);
      if (document.getElementById('secFundAmountInput')) document.getElementById('secFundAmountInput').value = '';
    }
    setCommaVal('secFeeInput', tx.isForeign ? (tx.rawFee ?? '') : (tx.fee ?? ''), !!tx.isForeign);
    setCommaVal('secTaxInput', tx.isForeign ? (tx.rawTax ?? '') : (tx.tax ?? ''), !!tx.isForeign);
  } else {
    if (tx.txType === 'dividend') {
      const stockSel = document.getElementById('secStockSelect');
      const kVal = typeof getSecIncomeKind === 'function' ? getSecIncomeKind(tx) : (tx.incomeKind || 'dividend');
      setSecDivIncomeKindUI(kVal, true);
      stockSel.value = (tx.itemName && Array.from(stockSel.options).some(o => o.value === tx.itemName)) ? tx.itemName : '__ETC_DIV__';
      updateForeignAccountUI();
      if (tx.isForeign && tx.fxRate) setCommaVal('secFxRateInput', tx.fxRate, true);
      setSecDivRecordDateValue(tx.recordDate || tx.date || getTodayISO());
      setCommaVal('secDivQtyInput', tx.divQty || '', true);
      setCommaVal('secDivUnitInput', tx.divUnit || '', true);
      if (document.getElementById('secDivTaxInput')) {
        const tVal = tx.isForeign ? (tx.rawTax || '') : (tx.tax || '');
        setCommaVal('secDivTaxInput', tVal, !!tx.isForeign);
      }
    } else if (tx.txType === 'deposit' || tx.txType === 'withdraw') {
      refreshSecCounterAccountDropdowns(tx.counterBank || '', tx.counterAccount || '');
      if (tx.txType === 'withdraw') {
        const pSrc = typeof getPensionPayoutSource === 'function' ? getPensionPayoutSource(tx) : (tx.isPensionPayout ? (tx.pensionSource || 'taxable_private') : 'general');
        setSecPensionPayoutUI(pSrc, true);
        updateForeignAccountUI();
      }
    }
    setCommaVal('secCashAmountInput', tx.isForeign ? (tx.rawAmount || '') : (tx.amount || ''), !!tx.isForeign);
    document.getElementById('secCashMemoInput').value = tx.memo || '';
  }

  updateSecPreview();
  renderSecRecentLogs();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function escapeAttrText(str) {
  return String(str ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function resolveSecTxProductName(tx) {
  if (!tx) return '';
  if (tx.productName && String(tx.productName).trim()) return String(tx.productName).trim();
  const matched = (state.investAccounts || []).find(a => a.institution === tx.institution && a.account === tx.account);
  if (matched && matched.productName) return String(matched.productName).trim();
  return String(tx.account || '').trim();
}

function renderSecRecentLogs() {
  const el = document.getElementById('secRecentLogs');
  if (!el) return;
  if (typeof syncRecentLogBoxDOM === 'function' && !syncRecentLogBoxDOM('sec')) {
    const summaryEl = document.getElementById('secFilterSummary');
    if (summaryEl) summaryEl.textContent = `총 ${(state.secTransactions || []).length}건`;
    if (el.innerHTML) el.innerHTML = '';
    return;
  }

  const typeSel = document.getElementById('secFilterType');
  const instSel = document.getElementById('secFilterInst');
  const prodSel = document.getElementById('secFilterProd');
  const acctSel = document.getElementById('secFilterAcct');
  const dateSel = document.getElementById('secFilterDateMode');
  const resetBtn = document.getElementById('secFilterResetBtn');
  const summaryEl = document.getElementById('secFilterSummary');

  const allTxs = (state.secTransactions || []).slice();

  // 2번 필터: 금융사 목록
  const prevInst = instSel ? (instSel.value || 'ALL') : 'ALL';
  const instList = [...new Set([
    ...getInvestInstitutions(),
    ...allTxs.map(t => String(t.institution || '').trim())
  ].filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ko'));
  if (instSel) {
    instSel.innerHTML = `<option value="ALL">전체 금융사</option>` +
      instList.map(i => `<option value="${escapeAttrText(i)}">${escapeAttrText(i)}</option>`).join('');
    instSel.value = instList.includes(prevInst) ? prevInst : 'ALL';
  }
  const fInst = instSel ? (instSel.value || 'ALL') : 'ALL';

  // 3번 필터: 상품 목록 (선택된 금융사가 있으면 해당 금융사 상품만 표시)
  const prevProd = prodSel ? (prodSel.value || 'ALL') : 'ALL';
  const prodFromAccounts = fInst === 'ALL'
    ? (state.investAccounts || []).map(a => String(a.productName || a.account || '').trim())
    : getProductsByInstitution(fInst);
  const prodFromTxs = allTxs
    .filter(t => fInst === 'ALL' || String(t.institution || '').trim() === fInst)
    .map(t => resolveSecTxProductName(t));
  const prodList = [...new Set([...prodFromAccounts, ...prodFromTxs].filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ko'));
  if (prodSel) {
    prodSel.innerHTML = `<option value="ALL">전체 상품</option>` +
      prodList.map(p => `<option value="${escapeAttrText(p)}">${escapeAttrText(p)}</option>`).join('');
    prodSel.value = prodList.includes(prevProd) ? prevProd : 'ALL';
  }
  const fProd = prodSel ? (prodSel.value || 'ALL') : 'ALL';

  // 4번 필터: 상세계좌 목록 (선택된 금융사·상품이 있으면 해당 범위의 상세계좌만 표시)
  const prevAcct = acctSel ? (acctSel.value || 'ALL') : 'ALL';
  const acctFromAccounts = (state.investAccounts || [])
    .filter(a => {
      if (fInst !== 'ALL' && String(a.institution || '').trim() !== fInst) return false;
      if (fProd !== 'ALL' && String(a.productName || a.account || '').trim() !== fProd) return false;
      return true;
    })
    .map(a => String(a.account || '').trim());
  const acctFromTxs = allTxs
    .filter(t => {
      if (fInst !== 'ALL' && String(t.institution || '').trim() !== fInst) return false;
      if (fProd !== 'ALL' && resolveSecTxProductName(t) !== fProd) return false;
      return true;
    })
    .map(t => String(t.account || '').trim());
  const acctList = [...new Set([...acctFromAccounts, ...acctFromTxs].filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ko'));
  if (acctSel) {
    acctSel.innerHTML = `<option value="ALL">전체 상세계좌</option>` +
      acctList.map(a => `<option value="${escapeAttrText(a)}">${escapeAttrText(a)}</option>`).join('');
    acctSel.value = acctList.includes(prevAcct) ? prevAcct : 'ALL';
  }
  const fAcct = acctSel ? (acctSel.value || 'ALL') : 'ALL';

  const fType = typeSel ? (typeSel.value || 'ALL') : 'ALL';
  const fDateMode = dateSel ? (dateSel.value || 'all') : 'all';
  const fMemoEl = document.getElementById('secFilterMemo');
  const fMemo = (fMemoEl && fMemoEl.value || '').trim();
  const fMemoClr = document.getElementById('secFilterMemoClear');
  if (fMemoClr) fMemoClr.style.display = (fMemoEl && fMemoEl.value) ? '' : 'none';

  const hasFilter = fType !== 'ALL' || fInst !== 'ALL' || fProd !== 'ALL' || fAcct !== 'ALL' || fDateMode !== 'all' || Boolean(fMemo);
  if (resetBtn) resetBtn.style.display = hasFilter ? '' : 'none';

  const curYM = ymKey(state.currentYear, state.currentMonth);
  const prevYMObj = getPrevYM(state.currentYear, state.currentMonth, 1);
  const prevYM = ymKey(prevYMObj.y, prevYMObj.m);
  const curYearPrefix = `${state.currentYear}-`;
  const moWrap = document.getElementById('secFilterMonthWrap');
  if (moWrap) moWrap.style.display = fDateMode === 'custom_month' ? 'inline-flex' : 'none';
  if (fDateMode === 'custom_month') {
    if (!secFilterCustomMonth) secFilterCustomMonth = curYM;
    const moTxt = document.getElementById('secFilterMonthText');
    if (moTxt) moTxt.textContent = typeof formatYMDisplay === 'function' ? formatYMDisplay(secFilterCustomMonth) : secFilterCustomMonth;
  }

  const txs = allTxs.filter(tx => {
    if (fType !== 'ALL') {
      if (fType === 'div_stock') {
        if (tx.txType !== 'dividend' || (typeof getSecIncomeKind === 'function' && getSecIncomeKind(tx) !== 'dividend')) return false;
      } else if (fType === 'div_bond') {
        if (tx.txType !== 'dividend' || (typeof getSecIncomeKind === 'function' && getSecIncomeKind(tx) !== 'bond_interest')) return false;
      } else if (fType === 'div_rp') {
        if (tx.txType !== 'dividend' || (typeof getSecIncomeKind === 'function' && getSecIncomeKind(tx) !== 'rp_interest')) return false;
      } else if (fType === 'div_deposit') {
        if (tx.txType !== 'dividend' || (typeof getSecIncomeKind === 'function' && getSecIncomeKind(tx) !== 'deposit_interest')) return false;
      } else if (fType === 'pension_payout') {
        if (!(typeof isPensionPayoutTx === 'function' && isPensionPayoutTx(tx))) return false;
      } else if (tx.txType !== fType) {
        return false;
      }
    }
    if (fInst !== 'ALL' && String(tx.institution || '').trim() !== fInst) return false;
    if (fProd !== 'ALL' && resolveSecTxProductName(tx) !== fProd) return false;
    if (fAcct !== 'ALL' && String(tx.account || '').trim() !== fAcct) return false;
    if (fDateMode === 'month' && !(tx.date || '').startsWith(curYM)) return false;
    if (fDateMode === 'prev_month' && !(tx.date || '').startsWith(prevYM)) return false;
    if (fDateMode === 'custom_month' && secFilterCustomMonth && !(tx.date || '').startsWith(secFilterCustomMonth)) return false;
    if (fDateMode === 'year' && !(tx.date || '').startsWith(curYearPrefix)) return false;
    if (fMemo && !matchesMemoKeyword(fMemo, [tx.memo, tx.itemName, tx.ticker, tx.institution, tx.productName, tx.account, tx.counterBank, tx.counterAccount])) return false;
    return true;
  }).sort((a, b) => {
    if (a.date !== b.date) return b.date.localeCompare(a.date);
    return (b.createdAt || 0) - (a.createdAt || 0);
  });

  if (summaryEl) {
    const sumAmt = txs.reduce((s, t) => s + (Number(t.amount) || 0), 0);
    summaryEl.textContent = hasFilter
      ? `${txs.length}건 · 합계 ${fmtNum(sumAmt)}원`
      : `총 ${txs.length}건 · 목록 클릭 시 수정`;
  }

  if (!txs.length) {
    el.innerHTML = `<div style="color:var(--text-muted); font-size:12.5px; padding:12px 4px; text-align:center;">${hasFilter ? '조건에 맞는 증권 거래 내역이 없습니다.' : '기록된 증권 거래 내역이 없습니다.'}</div>`;
    return;
  }

  const logSt = typeof getRecentLogPanelState === 'function' ? getRecentLogPanelState('sec') : { limit: 20 };
  const visibleTxs = txs.slice(0, logSt.limit);
  const todayIso = getTodayISO();
  el.innerHTML = visibleTxs.map(tx => {
    const isTrade = tx.txType === 'buy' || tx.txType === 'sell';
    const kMeta = tx.txType === 'dividend' && typeof getSecIncomeKindMeta === 'function' ? getSecIncomeKindMeta(tx) : null;
    const badgeCls = typeof getSecTxBadgeClass === 'function' ? getSecTxBadgeClass(tx) : tx.txType;
    const badgeLbl = typeof getSecTxBadgeLabel === 'function' ? getSecTxBadgeLabel(tx) : TX_LABELS[tx.txType];
    const isPenPay = typeof isPensionPayoutTx === 'function' && isPensionPayoutTx(tx);
    const pMeta = isPenPay && typeof getPensionPayoutSourceMeta === 'function' ? getPensionPayoutSourceMeta(tx) : null;
    const titleStr = isTrade
      ? `${tx.itemName}${tx.ticker ? ` (${tx.ticker})` : ''}`
      : (tx.txType === 'dividend'
          ? (tx.itemName ? `${tx.itemName} ${kMeta ? kMeta.badge : '배당'}` : `${tx.account} ${kMeta ? kMeta.label : '배당/이자'}`)
          : (isPenPay
              ? `${tx.account} 연금수령 (${pMeta ? pMeta.label : '사적연금'})`
              : `${tx.account} ${TX_LABELS[tx.txType]}`));
    const fxTag = tx.isForeign ? ` [환율 ${fmtNum(tx.fxRate)}원]` : '';
    const feeSum = (Number(tx.fee) || 0) + (Number(tx.tax) || 0);
    const feeNote = isTrade && feeSum > 0
      ? (tx.txType === 'sell' && Number(tx.tax) > 0 ? ` · 수수료 ${fmtNum(tx.fee || 0)}원 / 세금 ${fmtNum(tx.tax || 0)}원` : ` · 수수료 ${fmtNum(tx.fee || 0)}원`)
      : '';
    const acctPath = `${tx.institution}${tx.productName && tx.productName !== tx.account ? ` · ${tx.productName}` : ''} · ${tx.account}`;
    let sellProfitHtml = '';
    if (tx.txType === 'sell' && typeof tx._realizedGain === 'number') {
      const g = tx._realizedGain;
      const r = Number(tx._realizedRate) || 0;
      const gCol = g > 0 ? 'var(--up)' : (g < 0 ? 'var(--down)' : 'var(--text-muted)');
      const gSgn = g > 0 ? '+' : (g < 0 ? '-' : '');
      const capTag = (!tx._isTaxExempt && g > 0) ? ` <span class="cat-mgr-count" style="color:var(--col-income); border-color:var(--col-income);">양도소득</span>` : '';
      sellProfitHtml = ` · <strong style="color:${gCol};">수익 ${gSgn}${fmtNum(Math.abs(g))}원 (${gSgn}${Math.abs(r).toFixed(2)}%)</strong>${capTag}`;
    }
    let extraCashNote = '';
    if (tx.txType === 'dividend' && (!kMeta || kMeta.isDividend)) {
      const parts = [];
      if (tx.recordDate) parts.push(`기준일 ${tx.recordDate}`);
      if (tx.divQty > 0 && tx.divUnit > 0) parts.push(`${fmtNum(tx.divQty)}주 × ${tx.isForeign ? `$${tx.divUnit}` : `${fmtNum(tx.divUnit)}원`}`);
      const divTaxAmt = tx.isForeign ? (Number(tx.rawTax) || 0) : (Number(tx.tax) || 0);
      if (divTaxAmt > 0) {
        parts.push(`세금 -${tx.isForeign ? `$${divTaxAmt}` : `${fmtNum(divTaxAmt)}원`}`);
      }
      if (parts.length) extraCashNote = ` · ${parts.join(' · ')}`;
    } else if ((tx.txType === 'deposit' || tx.txType === 'withdraw') && tx.counterBank && tx.counterAccount) {
      const dirArrow = tx.txType === 'deposit' ? '←' : '→';
      extraCashNote = ` ${dirArrow} ${tx.counterBank} ${tx.counterAccount}`;
    }
    const isFundTx = !!tx.isFund || (typeof parseKrFundCode === 'function' && !!parseKrFundCode(tx.ticker));
    const pairPill = (tx.linkedPairId ? '<span class="cat-mgr-count" style="color:var(--col-teal); border-color:var(--col-teal);">이체페어</span>' : '')
      + (isPenPay ? '<span class="cat-mgr-count" style="color:var(--col-income); border-color:var(--col-income);">연금소득</span>' : '')
      + (isFundTx ? '<span class="cat-mgr-count" style="color:var(--col-purple); border-color:var(--col-purple);">펀드</span>' : '');
    const tradeUnitStr = isFundTx
      ? `${fmtNum(tx.fundUnits || Math.round((Number(tx.qty) || 0) * 1000))}좌 × 기준가 ${Number(tx.rawPrice || tx.price || 0).toLocaleString('ko-KR', { maximumFractionDigits: 2 })}원`
      : `${fmtNum(tx.qty)}주 × ${tx.isForeign ? `$${tx.rawPrice}` : `${fmtNum(tx.price)}원`}`;
    const subStr = isTrade
      ? `${escapeHtml(acctPath)} | ${escapeHtml(tradeUnitStr)}${escapeHtml(fxTag)}${escapeHtml(feeNote)}${sellProfitHtml}`
      : `${escapeHtml(acctPath)}${escapeHtml(extraCashNote)}${tx.isForeign ? ` ($${escapeHtml(tx.rawAmount)})` : ''}${escapeHtml(fxTag)}${tx.memo ? ` | ${escapeHtml(tx.memo)}` : ''}`;

    return `
      <div class="log-row-item ${editingSecTxId === tx.id ? 'editing-row' : ''}" data-edit-sectx="${tx.id}">
        <div class="log-left">
          <div class="log-top-line">
            <span class="tx-badge ${badgeCls}">${badgeLbl}</span>
            <span class="${tx.date === todayIso ? 'log-date-today' : ''}" style="font-size:11px; color:var(--text-muted); font-weight:700;">${escapeHtml(tx.date)}</span>${((tx.date || '').slice(0, 7) > ymKey(state.currentYear, state.currentMonth)) ? '<span class="future-pill">예정</span>' : ''}${pairPill}
            <strong>${escapeHtml(titleStr)}</strong>
          </div>
          <div class="log-sub-line">${subStr}</div>
        </div>
        <div class="log-right">
          <div class="log-amount">${fmtNum(tx.amount)}원</div>
          <button type="button" class="btn-copy" data-copy-sectx="${tx.id}">복사</button>
          <button type="button" class="btn-danger" data-del-sectx="${tx.id}">삭제</button>
        </div>
      </div>
    `;
  }).join('') + (typeof buildLoadMoreFooterHtml === 'function' ? buildLoadMoreFooterHtml('sec', visibleTxs.length, txs.length) : '');

  if (typeof bindLoadMoreButton === 'function') bindLoadMoreButton(el, 'sec', renderSecRecentLogs);
  el.querySelectorAll('[data-edit-sectx]').forEach(row => {
    row.addEventListener('click', () => startEditSecTx(row.dataset.editSectx));
  });
  el.querySelectorAll('[data-copy-sectx]').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      const tx = (state.secTransactions || []).find(t => t.id === btn.dataset.copySectx);
      if (!tx) return;
      editingSecTxId = null;
      document.getElementById('secEditBanner').style.display = 'none';
      document.getElementById('secCancelEditBtn').style.display = 'none';
      document.getElementById('secSubmitBtn').textContent = '입력';
      setSecDateValue(getTodayISO());
      setSecTxTypeUI(tx.txType);
      refreshSecuritiesFormDropdowns(tx.institution, tx.productName || null, tx.account, tx.itemName || '__NEW__');
      if (tx.isForeign && tx.fxRate) setCommaVal('secFxRateInput', tx.fxRate, true);
      if (tx.txType === 'buy' || tx.txType === 'sell') {
        const stockSel = document.getElementById('secStockSelect');
        if (Array.from(stockSel.options).some(o => o.value === tx.itemName)) {
          stockSel.value = tx.itemName;
          syncSecStockSelectionUI(false);
        } else if (tx.txType === 'buy') {
          stockSel.value = '__NEW__';
          syncSecStockSelectionUI(false);
          document.getElementById('secNewStockName').value = tx.itemName || '';
          document.getElementById('secTickerInput').value = tx.ticker || '';
          document.getElementById('secNewStockTags').value = (tx.tags || []).join(' ');
        }
        const isFundTx = !!tx.isFund || (typeof parseKrFundCode === 'function' && !!parseKrFundCode(tx.ticker));
        updateFundInputModeUI();
        if (isFundTx) {
          const units = tx.fundUnits || Math.round((Number(tx.qty) || 0) * 1000);
          setCommaVal('secQtyInput', units || '', false);
          setCommaVal('secPriceInput', tx.rawPrice || tx.price || '', true);
          setCommaVal('secFundAmountInput', tx.amount || '', false);
        } else {
          setCommaVal('secQtyInput', tx.qty || '', true);
          setCommaVal('secPriceInput', tx.isForeign ? (tx.rawPrice || '') : (tx.price || ''), !!tx.isForeign);
          if (document.getElementById('secFundAmountInput')) document.getElementById('secFundAmountInput').value = '';
        }
        setCommaVal('secFeeInput', tx.isForeign ? (tx.rawFee ?? '') : (tx.fee ?? ''), !!tx.isForeign);
        setCommaVal('secTaxInput', tx.isForeign ? (tx.rawTax ?? '') : (tx.tax ?? ''), !!tx.isForeign);
      } else {
        if (tx.txType === 'dividend') {
          const stockSel = document.getElementById('secStockSelect');
          const kVal = typeof getSecIncomeKind === 'function' ? getSecIncomeKind(tx) : (tx.incomeKind || 'dividend');
          setSecDivIncomeKindUI(kVal, true);
          stockSel.value = (tx.itemName && Array.from(stockSel.options).some(o => o.value === tx.itemName)) ? tx.itemName : '__ETC_DIV__';
          updateForeignAccountUI();
          if (tx.isForeign && tx.fxRate) setCommaVal('secFxRateInput', tx.fxRate, true);
          setSecDivRecordDateValue(tx.recordDate || tx.date || getTodayISO());
          setCommaVal('secDivQtyInput', tx.divQty || '', true);
          setCommaVal('secDivUnitInput', tx.divUnit || '', true);
          if (document.getElementById('secDivTaxInput')) {
            const tVal = tx.isForeign ? (tx.rawTax || '') : (tx.tax || '');
            setCommaVal('secDivTaxInput', tVal, !!tx.isForeign);
          }
        } else if (tx.txType === 'deposit' || tx.txType === 'withdraw') {
          refreshSecCounterAccountDropdowns(tx.counterBank || '', tx.counterAccount || '');
          if (tx.txType === 'withdraw') {
            const pSrc = typeof getPensionPayoutSource === 'function' ? getPensionPayoutSource(tx) : (tx.isPensionPayout ? (tx.pensionSource || 'taxable_private') : 'general');
            setSecPensionPayoutUI(pSrc, true);
            updateForeignAccountUI();
          }
        }
        setCommaVal('secCashAmountInput', tx.isForeign ? (tx.rawAmount || '') : (tx.amount || ''), !!tx.isForeign);
        document.getElementById('secCashMemoInput').value = tx.memo || '';
      }
      updateSecPreview();
      renderSecRecentLogs();
      window.scrollTo({ top: 0, behavior: 'smooth' });
      showToast('증권 거래가 입력폼에 복사되었습니다. 수정 후 입력하세요.');
    });
  });

  el.querySelectorAll('[data-del-sectx]').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      const id = btn.dataset.delSectx;
      const targetTx = (state.secTransactions || []).find(t => t.id === id);
      const pairId = targetTx && targetTx.linkedPairId ? targetTx.linkedPairId : null;
      const executeDelete = () => {
        state.secTransactions = state.secTransactions.filter(t => t.id !== id && (!pairId || t.id !== pairId));
        if (editingSecTxId === id || (pairId && editingSecTxId === pairId)) resetSecEditMode();
        recomputeAllDerivedLedgers();
        saveState();
        renderAll();
        showToast('증권 거래 내역이 삭제되고 잔고가 재계산되었습니다.');
      };
      if (targetTx && typeof openDeleteConfirmModal === 'function') {
        const bLbl = typeof getSecTxBadgeLabel === 'function' ? getSecTxBadgeLabel(targetTx) : (TX_LABELS[targetTx.txType] || targetTx.txType);
        openDeleteConfirmModal({
          tag: '증권 삭제',
          title: '증권 거래 내역을 삭제할까요?',
          rows: [
            { label: '날짜', value: targetTx.date || '-' },
            { label: '구분 / 금액', value: `${bLbl} · ${fmtNum(targetTx.amount)}원`, highlight: true },
            { label: '금융사 · 계좌', value: `${targetTx.institution || ''} · ${targetTx.account || ''}`.trim() },
            { label: '종목 / 적요', value: [targetTx.itemName, targetTx.memo].filter(Boolean).join(' | ') || '-' }
          ],
          note: pairId ? '연결된 상대 증권계좌 이체 페어 내역 1건도 함께 삭제됩니다.' : '삭제 후 계좌 예수금과 보유수량이 자동 재계산됩니다.'
        }, executeDelete);
      } else {
        executeDelete();
      }
    });
  });
}

// Bind Securities Form Events
document.querySelectorAll('#secTxTypeSeg .tx-seg-btn').forEach(btn => {
  btn.addEventListener('click', () => setSecTxTypeUI(btn.dataset.tx));
});
document.getElementById('secInstSelect').addEventListener('change', () => syncSecProductDropdown());
document.getElementById('secProdSelect').addEventListener('change', () => syncSecAccountDropdown());
document.getElementById('secAcctSelect').addEventListener('change', () => {
  updatePensionWithdrawVisibility(true);
  updateForeignAccountUI();
  syncSecStockDropdown();
  if (document.getElementById('secTxType').value === 'dividend') {
    syncSecDividendQtyFromRecordDate(false);
  }
  updateSecPreview();
});
document.getElementById('secStockSelect').addEventListener('change', () => {
  syncSecStockSelectionUI(true);
  if (document.getElementById('secTxType').value === 'dividend') {
    syncSecDividendQtyFromRecordDate(false);
  }
  autoCalcSecFeeAndTax();
  updateSecPreview();
});
const secFxLookupBtnEl = document.getElementById('secFxLookupBtn');
if (secFxLookupBtnEl) secFxLookupBtnEl.addEventListener('click', lookupSecFxRate);
document.querySelectorAll('#secDivKindSeg [data-div-kind]').forEach(btn => {
  btn.addEventListener('click', () => setSecDivIncomeKindUI(btn.dataset.divKind));
});
document.querySelectorAll('#secPensionPayoutSeg [data-pen-src]').forEach(btn => {
  btn.addEventListener('click', () => setSecPensionPayoutUI(btn.dataset.penSrc));
});
const secDivQtyEl = document.getElementById('secDivQtyInput');
if (secDivQtyEl) secDivQtyEl.addEventListener('input', recalcDividendTotalFromQtyUnit);
const secDivUnitEl = document.getElementById('secDivUnitInput');
if (secDivUnitEl) secDivUnitEl.addEventListener('input', recalcDividendTotalFromQtyUnit);
const secDivTaxEl = document.getElementById('secDivTaxInput');
if (secDivTaxEl) secDivTaxEl.addEventListener('input', recalcDividendNetFromTaxInput);
const secDivLookupBtnEl = document.getElementById('secDivLookupBtn');
if (secDivLookupBtnEl) secDivLookupBtnEl.addEventListener('click', lookupDividendForSelectedStock);
const secCounterBankEl = document.getElementById('secCounterBankSelect');
if (secCounterBankEl) secCounterBankEl.addEventListener('change', () => syncSecCounterAcctDropdown());
const secCounterAcctEl = document.getElementById('secCounterAcctSelect');
if (secCounterAcctEl) secCounterAcctEl.addEventListener('change', updateSecPreview);
document.getElementById('secNewStockName').addEventListener('input', () => {
  autoCalcSecFeeAndTax();
  updateSecPreview();
});
document.getElementById('secTickerLookupBtn').addEventListener('click', lookupTickerName);
document.getElementById('secTickerInput').addEventListener('keydown', e => {
  if (e.key === 'Enter' && !e.target.readOnly) { e.preventDefault(); lookupTickerName(); }
});
document.getElementById('secTickerInput').addEventListener('input', () => {
  updateFundInputModeUI();
  autoCalcSecFeeAndTax();
  updateSecPreview();
});
const secFundAmtEl = document.getElementById('secFundAmountInput');
if (secFundAmtEl) secFundAmtEl.addEventListener('input', syncFundQtyFromAmount);
['secQtyInput', 'secPriceInput'].forEach(id => {
  document.getElementById(id).addEventListener('input', () => {
    if (isFormFundMode()) {
      const fAmtVal = parseNum(document.getElementById('secFundAmountInput') && document.getElementById('secFundAmountInput').value) || 0;
      const qVal = parseNum(document.getElementById('secQtyInput').value) || 0;
      if (id === 'secPriceInput' && fAmtVal > 0 && !(qVal > 0)) {
        syncFundQtyFromAmount();
        return;
      }
      syncFundAmountFromQtyPrice();
    }
    autoCalcSecFeeAndTax();
    updateSecPreview();
  });
});
['secFeeInput', 'secTaxInput', 'secCashAmountInput', 'secFxRateInput'].forEach(id => {
  document.getElementById(id).addEventListener('input', updateSecPreview);
});
document.getElementById('secCancelEditBtn').addEventListener('click', resetSecEditMode);
document.getElementById('secCancelEditTopBtn').addEventListener('click', resetSecEditMode);
const rerenderSecFilter = () => { if (typeof resetRecentLogLimit === 'function') resetRecentLogLimit('sec'); renderSecRecentLogs(); };
['secFilterType', 'secFilterInst', 'secFilterProd', 'secFilterAcct'].forEach(id => {
  const fEl = document.getElementById(id);
  if (fEl) fEl.addEventListener('change', rerenderSecFilter);
});
const secDateModeEl = document.getElementById('secFilterDateMode');
if (secDateModeEl) {
  secDateModeEl.addEventListener('change', e => {
    if (typeof resetRecentLogLimit === 'function') resetRecentLogLimit('sec');
    if (e.target.value === 'custom_month') {
      const needOpen = !secFilterCustomMonth;
      if (!secFilterCustomMonth) secFilterCustomMonth = ymKey(state.currentYear, state.currentMonth);
      renderSecRecentLogs();
      if (needOpen && typeof openYearMonthPicker === 'function') {
        openYearMonthPicker(secFilterCustomMonth, ym => { secFilterCustomMonth = ym; rerenderSecFilter(); });
      }
    } else {
      renderSecRecentLogs();
    }
  });
}
const secMoPickBtn = document.getElementById('secFilterMonthPickBtn');
if (secMoPickBtn) {
  secMoPickBtn.addEventListener('click', () => {
    if (typeof openYearMonthPicker === 'function') {
      openYearMonthPicker(secFilterCustomMonth || ymKey(state.currentYear, state.currentMonth), ym => { secFilterCustomMonth = ym; rerenderSecFilter(); });
    }
  });
}
const secMoPrevBtn = document.getElementById('secFilterMonthPrev');
if (secMoPrevBtn) {
  secMoPrevBtn.addEventListener('click', () => {
    secFilterCustomMonth = shiftYMString(secFilterCustomMonth || ymKey(state.currentYear, state.currentMonth), -1);
    rerenderSecFilter();
  });
}
const secMoNextBtn = document.getElementById('secFilterMonthNext');
if (secMoNextBtn) {
  secMoNextBtn.addEventListener('click', () => {
    secFilterCustomMonth = shiftYMString(secFilterCustomMonth || ymKey(state.currentYear, state.currentMonth), 1);
    rerenderSecFilter();
  });
}
if (typeof bindRecentMemoSearchInput === 'function') {
  bindRecentMemoSearchInput('secFilterMemo', 'secFilterMemoClear', 'sec', renderSecRecentLogs);
}
const secFilterResetBtnEl = document.getElementById('secFilterResetBtn');
if (secFilterResetBtnEl) {
  secFilterResetBtnEl.addEventListener('click', () => {
    const tEl = document.getElementById('secFilterType');
    const iEl = document.getElementById('secFilterInst');
    const pEl = document.getElementById('secFilterProd');
    const aEl = document.getElementById('secFilterAcct');
    const dEl = document.getElementById('secFilterDateMode');
    const mEl = document.getElementById('secFilterMemo');
    if (tEl) tEl.value = 'ALL';
    if (iEl) iEl.value = 'ALL';
    if (pEl) pEl.value = 'ALL';
    if (aEl) aEl.value = 'ALL';
    if (dEl) dEl.value = 'all';
    if (mEl) mEl.value = '';
    secFilterCustomMonth = '';
    if (typeof resetRecentLogLimit === 'function') resetRecentLogLimit('sec');
    renderSecRecentLogs();
  });
}

document.getElementById('secEntryForm').addEventListener('submit', e => {
  e.preventDefault();
  const txType = document.getElementById('secTxType').value;
  const date = document.getElementById('secTxDate').value || getTodayISO();
  const institution = document.getElementById('secInstSelect').value;
  const productName = document.getElementById('secProdSelect').value;
  const account = document.getElementById('secAcctSelect').value;
  const accInfo = getSelectedInvestAccount();
  const groupCatId = accInfo ? accInfo.groupCatId : 'ast_sec';
  const isForeign = isEffectiveForeignMode();
  const fxRate = isForeign ? (parseNum(document.getElementById('secFxRateInput').value) || 0) : 1;
  if (isForeign && !(fxRate > 0)) {
    showToast('적용 환율(원/USD)을 입력하세요.');
    const fxEl = document.getElementById('secFxRateInput');
    if (fxEl) fxEl.focus();
    return;
  }

  let txObj = {
    id: editingSecTxId || `stx_${Date.now()}`,
    txType,
    date,
    institution,
    productName: productName || (accInfo && accInfo.productName) || '',
    account,
    groupCatId,
    isForeign,
    fxRate,
    itemName: '',
    ticker: '',
    tags: [],
    qty: 0,
    price: 0,
    rawPrice: 0,
    amount: 0,
    rawAmount: 0,
    memo: '',
    createdAt: Date.now()
  };

  if (txType === 'buy' || txType === 'sell') {
    const stockSelVal = document.getElementById('secStockSelect').value;
    const isNew = txType === 'buy' && stockSelVal === '__NEW__';
    const itemName = isNew ? document.getElementById('secNewStockName').value.trim() : stockSelVal;
    const ticker = document.getElementById('secTickerInput').value.trim();
    const rawTags = isNew ? document.getElementById('secNewStockTags').value.trim() : '';
    const tags = rawTags ? rawTags.split(/\s+/).map(t => (t.startsWith('#') ? t : `#${t}`)) : [];
    const isFund = isFormFundMode() || (typeof parseKrFundCode === 'function' && !!parseKrFundCode(ticker));
    let rawInputQty = parseNum(document.getElementById('secQtyInput').value);
    const rawPrice = parseNum(document.getElementById('secPriceInput').value);
    const fundAmtManual = isFund ? (parseNum(document.getElementById('secFundAmountInput') && document.getElementById('secFundAmountInput').value) || 0) : 0;
    const rawFee = parseNum(document.getElementById('secFeeInput').value) || 0;
    const rawTax = txType === 'sell' ? (parseNum(document.getElementById('secTaxInput').value) || 0) : 0;

    if (isFund && !(rawInputQty > 0) && fundAmtManual > 0 && rawPrice > 0) {
      rawInputQty = Math.round(fundAmtManual / (rawPrice / 1000));
    }

    if (!itemName) { showToast(txType === 'sell' ? '매도할 보유 종목이 없습니다.' : '종목명을 입력하세요.'); return; }
    if (!(rawInputQty > 0) || !(rawPrice >= 0)) {
      showToast(isFund ? '거래좌수(또는 거래금액)와 기준가를 입력하세요.' : '거래수량과 거래단가를 입력하세요.');
      return;
    }

    txObj.itemName = itemName;
    txObj.ticker = isFund ? ticker.toUpperCase().replace(/[\s-]/g, '') : ticker;
    txObj.tags = tags;
    if (isFund) {
      const qtyK = Number((rawInputQty / 1000).toFixed(6));
      const navClean = Number(rawPrice.toFixed(2));
      const calcAmt = Math.round(qtyK * navClean);
      txObj.isFund = true;
      txObj.fundUnits = Math.round(rawInputQty);
      txObj.qty = qtyK;
      txObj.rawPrice = navClean;
      txObj.price = navClean;
      txObj.amount = (fundAmtManual > 0 && Math.abs(fundAmtManual - calcAmt) <= 10) ? Math.round(fundAmtManual) : calcAmt;
      txObj.rawFee = rawFee;
      txObj.fee = Math.round(rawFee);
      txObj.rawTax = rawTax;
      txObj.tax = Math.round(rawTax);
    } else {
      txObj.qty = rawInputQty;
      txObj.rawPrice = rawPrice;
      txObj.price = Math.round(rawPrice * fxRate);
      txObj.amount = Math.round(rawInputQty * rawPrice * fxRate);
      txObj.rawFee = rawFee;
      txObj.fee = Math.round(rawFee * fxRate);
      txObj.rawTax = rawTax;
      txObj.tax = Math.round(rawTax * fxRate);
    }
  } else {
    const rawAmt = parseNum(document.getElementById('secCashAmountInput').value);
    const memo = document.getElementById('secCashMemoInput').value.trim();
    if (!(rawAmt > 0)) { showToast('거래금액을 입력하세요.'); return; }
    if (txType === 'dividend') {
      const divKind = getSelectedSecDivIncomeKind();
      const sVal = document.getElementById('secStockSelect').value;
      txObj.incomeKind = divKind;
      txObj.itemName = (sVal && sVal !== '__ETC_DIV__') ? sVal : '';
      if (divKind === 'dividend') {
        txObj.recordDate = (document.getElementById('secDivRecordDate') && document.getElementById('secDivRecordDate').value) || date;
        txObj.divQty = parseNum(document.getElementById('secDivQtyInput') && document.getElementById('secDivQtyInput').value) || 0;
        txObj.divUnit = parseNum(document.getElementById('secDivUnitInput') && document.getElementById('secDivUnitInput').value) || 0;
        const dRawTax = Math.max(0, parseNum(document.getElementById('secDivTaxInput') && document.getElementById('secDivTaxInput').value) || 0);
        const dRawGross = (txObj.divQty > 0 && txObj.divUnit > 0)
          ? (isForeign ? Number((txObj.divQty * txObj.divUnit).toFixed(4)) : Math.round(txObj.divQty * txObj.divUnit))
          : (isForeign ? Number((rawAmt + dRawTax).toFixed(4)) : Math.round(rawAmt + dRawTax));
        txObj.rawTax = dRawTax;
        txObj.tax = Math.round(dRawTax * fxRate);
        txObj.rawGrossAmount = dRawGross;
        txObj.grossAmount = Math.round(dRawGross * fxRate);
        txObj.divTaxRatePct = typeof getDividendWithholdingTaxRatePct === 'function' ? getDividendWithholdingTaxRatePct(accInfo, txObj) : (isForeign ? 15 : 0);
        txObj.divTaxApplied = true;
      } else {
        txObj.recordDate = date;
        txObj.divQty = 0;
        txObj.divUnit = 0;
      }
    } else if (txType === 'deposit' || txType === 'withdraw') {
      txObj.counterBank = (document.getElementById('secCounterBankSelect') && document.getElementById('secCounterBankSelect').value) || '';
      txObj.counterAccount = (document.getElementById('secCounterAcctSelect') && document.getElementById('secCounterAcctSelect').value) || '';
      if (txType === 'withdraw' && typeof isPensionInvestAccount === 'function' && isPensionInvestAccount(accInfo)) {
        const pSrc = getSelectedSecPensionPayoutSource();
        if (pSrc && pSrc !== 'general') {
          txObj.isPensionPayout = true;
          txObj.pensionSource = pSrc;
          txObj.pensionCat2 = typeof resolvePensionPayoutCat2 === 'function' ? resolvePensionPayoutCat2(txObj) : '연금저축';
        }
      }
    }
    txObj.rawAmount = rawAmt;
    txObj.amount = Math.round(rawAmt * fxRate);
    txObj.memo = memo;
  }
  if (typeof isSafeKrwAmount === 'function' && !isSafeKrwAmount(txObj.amount)) {
    showToast('계산된 거래 금액이 안전 범위(999조 원 이하)를 초과했습니다.', { type: 'warn' });
    return;
  }

  // Handle auto-pair for securities-to-securities deposit/withdraw
  const prevTx = editingSecTxId ? (state.secTransactions || []).find(t => t.id === editingSecTxId) : null;
  const oldPairId = prevTx && prevTx.linkedPairId ? prevTx.linkedPairId : null;
  const counterSecAcc = (txType === 'deposit' || txType === 'withdraw')
    ? findCounterInvestAccount(txObj.counterBank, txObj.counterAccount, institution, account)
    : null;

  let pairTxObj = null;
  if (counterSecAcc) {
    const pairId = oldPairId || `stx_pair_${Date.now()}`;
    const pairType = txType === 'deposit' ? 'withdraw' : 'deposit';
    const pairFx = counterSecAcc.isForeign ? (fxRate > 1 ? fxRate : 1400) : 1;
    const pairRawAmt = counterSecAcc.isForeign ? Number((txObj.amount / pairFx).toFixed(2)) : txObj.amount;
    txObj.linkedPairId = pairId;
    pairTxObj = {
      id: pairId,
      txType: pairType,
      date,
      institution: counterSecAcc.institution,
      productName: counterSecAcc.productName || counterSecAcc.account,
      account: counterSecAcc.account,
      groupCatId: counterSecAcc.groupCatId || 'ast_sec',
      isForeign: !!counterSecAcc.isForeign,
      fxRate: pairFx,
      itemName: '',
      ticker: '',
      tags: [],
      qty: 0,
      price: 0,
      rawPrice: 0,
      amount: txObj.amount,
      rawAmount: pairRawAmt,
      counterBank: institution,
      counterAccount: account,
      linkedPairId: txObj.id,
      isAutoPair: true,
      memo: txObj.memo ? `[이체페어] ${txObj.memo}` : `[이체페어] ${institution} ${account}`,
      createdAt: (prevTx && prevTx.createdAt) ? prevTx.createdAt + 1 : Date.now() + 1
    };
  } else if (oldPairId) {
    // Counterparty changed away from securities account -> remove old paired tx
    state.secTransactions = state.secTransactions.filter(t => t.id !== oldPairId);
  }

  if (editingSecTxId) {
    const idx = state.secTransactions.findIndex(t => t.id === editingSecTxId);
    if (idx >= 0) {
      txObj.createdAt = state.secTransactions[idx].createdAt || Date.now();
      state.secTransactions[idx] = txObj;
    }
    if (pairTxObj) {
      const pIdx = state.secTransactions.findIndex(t => t.id === pairTxObj.id);
      if (pIdx >= 0) state.secTransactions[pIdx] = pairTxObj;
      else state.secTransactions.push(pairTxObj);
    }
    showToast(pairTxObj ? '증권 이체 및 페어 내역이 함께 수정되었습니다.' : '증권 거래 내역이 수정되었습니다.');
  } else {
    state.secTransactions.push(txObj);
    if (pairTxObj) state.secTransactions.push(pairTxObj);
    showToast(pairTxObj
      ? `증권 ${TX_LABELS[txType]} 및 상대 계좌 자동 ${TX_LABELS[pairTxObj.txType]} 페어가 등록되었습니다.`
      : `증권 ${typeof getSecTxBadgeLabel === 'function' ? getSecTxBadgeLabel(txObj) : TX_LABELS[txType]} 내역이 반영되었습니다.`);
  }

  recomputeAllDerivedLedgers();
  saveState();
  resetSecEditMode();
  renderAll();
});

/* ---- General Input (지출 / 수입 / 자산·부채) with Edit & Delete ---- */
function syncInputCategories() {
  const sec = document.getElementById('inputSection').value;
  const sel = document.getElementById('inputCategory');
  sel.innerHTML = (state.categories[sec] || []).map(c => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.name)}</option>`).join('');
}

function resetGenEditMode() {
  editingGenLogId = null;
  document.getElementById('genCancelEditBtn').style.display = 'none';
  document.getElementById('genSubmitBtn').textContent = '입력';
  document.getElementById('inputAmount').value = '';
  document.getElementById('inputMemo').value = '';
  renderLogs();
}

function renderLogs() {
  const el = document.getElementById('recentLogs');
  if (!state.logs || !state.logs.length) {
    el.innerHTML = '<div style="color:var(--text-muted); font-size:12.5px;">기록된 내역이 없습니다.</div>';
    return;
  }
  el.innerHTML = state.logs.slice(0, 12).map(l => `
    <div class="log-row-item ${editingGenLogId === l.id ? 'editing-row' : ''}" data-edit-glog="${l.id}">
      <div class="log-left">
        <div class="log-top-line">
          <span style="color:var(--text-muted); font-size:11px; font-weight:700;">${escapeHtml(l.date)}</span>
          <strong>[${SECTION_META[l.section].label.replace('현황','')}] ${escapeHtml(l.category)}</strong>
        </div>
        <div class="log-sub-line">${l.memo ? escapeHtml(l.memo) : '메모 없음'}</div>
      </div>
      <div class="log-right">
        <div class="log-amount">${fmtNum(l.amount)}원</div>
        <button type="button" class="btn-copy" data-copy-glog="${l.id}">복사</button>
        <button type="button" class="btn-danger" data-del-glog="${l.id}">삭제</button>
      </div>
    </div>
  `).join('');

  el.querySelectorAll('[data-copy-glog]').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      const log = state.logs.find(x => x.id === btn.dataset.copyGlog);
      if (!log) return;
      editingGenLogId = null;
      document.getElementById('genCancelEditBtn').style.display = 'none';
      document.getElementById('genSubmitBtn').textContent = '입력';
      document.getElementById('inputSection').value = log.section;
      syncInputCategories();
      if (log.catId) document.getElementById('inputCategory').value = log.catId;
      setCommaVal('inputAmount', log.amount, false);
      document.getElementById('inputMode').value = log.mode || 'add';
      document.getElementById('inputMemo').value = log.memo || '';
      renderLogs();
      window.scrollTo({ top: 0, behavior: 'smooth' });
      showToast('내역이 입력폼에 복사되었습니다. 수정 후 입력하세요.');
    });
  });

  el.querySelectorAll('[data-edit-glog]').forEach(row => {
    row.addEventListener('click', () => {
      const log = state.logs.find(x => x.id === row.dataset.editGlog);
      if (!log) return;
      editingGenLogId = log.id;
      document.getElementById('inputSection').value = log.section;
      syncInputCategories();
      if (log.catId) document.getElementById('inputCategory').value = log.catId;
      setCommaVal('inputAmount', log.amount, false);
      document.getElementById('inputMode').value = log.mode || 'add';
      document.getElementById('inputMemo').value = log.memo || '';
      document.getElementById('genCancelEditBtn').style.display = '';
      document.getElementById('genSubmitBtn').textContent = '수정 저장';
      renderLogs();
    });
  });

  el.querySelectorAll('[data-del-glog]').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      const id = btn.dataset.delGlog;
      const log = state.logs.find(x => x.id === id);
      const executeDelete = () => {
        if (log && log.mode === 'add') {
          const cat = (state.categories[log.section] || []).find(c => c.id === log.catId || c.name === log.category);
          const key = log.ymKey || ymKey(state.currentYear, state.currentMonth);
          if (cat && cat.history && cat.history[key] !== undefined) {
            cat.history[key] = Math.max(0, cat.history[key] - (Number(log.amount) || 0));
          }
        }
        state.logs = state.logs.filter(x => x.id !== id);
        if (editingGenLogId === id) resetGenEditMode();
        saveState();
        renderAll();
        showToast('내역이 삭제되었습니다.');
      };
      if (log && typeof openDeleteConfirmModal === 'function') {
        openDeleteConfirmModal({
          tag: '내역 삭제',
          title: '입력 내역을 삭제할까요?',
          rows: [
            { label: '날짜', value: log.date || '-' },
            { label: '금액', value: `${fmtNum(log.amount)}원`, highlight: true },
            { label: '분류', value: `${(SECTION_META[log.section] && SECTION_META[log.section].label) || log.section} › ${log.category || ''}` },
            { label: '적요 (메모)', value: (log.memo || '').trim() || '-' }
          ]
        }, executeDelete);
      } else {
        executeDelete();
      }
    });
  });
}

document.getElementById('inputSection').addEventListener('change', syncInputCategories);
document.getElementById('genCancelEditBtn').addEventListener('click', resetGenEditMode);
document.getElementById('entryForm').addEventListener('submit', e => {
  e.preventDefault();
  const sec = document.getElementById('inputSection').value;
  const catId = document.getElementById('inputCategory').value;
  const amt = parseNum(document.getElementById('inputAmount').value);
  const mode = document.getElementById('inputMode').value;
  const memo = document.getElementById('inputMemo').value.trim();
  if (!catId || isNaN(amt)) return;
  if (typeof isSafeKrwAmount === 'function' && !isSafeKrwAmount(amt)) { showToast('입력 가능한 최대 금액(999조 원 이하 · 15자리)을 초과했습니다.', { type: 'warn' }); return; }

  const cat = (state.categories[sec] || []).find(c => c.id === catId);
  if (!cat) return;

  const key = ymKey(state.currentYear, state.currentMonth);

  // If editing existing 'add' log, revert old amount first
  if (editingGenLogId) {
    const oldLog = state.logs.find(x => x.id === editingGenLogId);
    if (oldLog && oldLog.mode === 'add') {
      const oldCat = (state.categories[oldLog.section] || []).find(c => c.id === oldLog.catId || c.name === oldLog.category);
      const oldKey = oldLog.ymKey || key;
      if (oldCat && oldCat.history && oldCat.history[oldKey] !== undefined) {
        oldCat.history[oldKey] = Math.max(0, oldCat.history[oldKey] - (Number(oldLog.amount) || 0));
      }
    }
    state.logs = state.logs.filter(x => x.id !== editingGenLogId);
  }

  const cur = getCatValue(cat, state.currentYear, state.currentMonth);
  cat.history = cat.history || {};
  cat.history[key] = mode === 'add' ? cur + amt : amt;
  if (memo) cat.reason = memo;

  state.logs.unshift({
    id: editingGenLogId || `glog_${Date.now()}`,
    date: `${state.currentYear}.${pad2(state.currentMonth)}`,
    ymKey: key,
    section: sec,
    catId: cat.id,
    category: cat.name,
    amount: amt,
    mode,
    memo
  });

  saveState();
  resetGenEditMode();
  renderAll();
  showToast(`${cat.name} 항목이 반영되었습니다.`);
});
