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

function autoCalcSecFeeAndTax() {
  const txType = document.getElementById('secTxType').value;
  if (txType !== 'buy' && txType !== 'sell') return;

  const accInfo = getSelectedInvestAccount();
  const isForeign = !!(accInfo && accInfo.isForeign);
  const feeRate = accInfo ? (Number(accInfo.feeRate) || 0) : 0;
  const baseSellTaxRate = accInfo ? (Number(accInfo.sellTaxRate) || 0) : 0;
  const stockName = getCurrentStockNameForForm();
  const effectiveTaxRate = (txType === 'sell' && !isEtfStockName(stockName)) ? baseSellTaxRate : 0;

  const qty = parseNum(document.getElementById('secQtyInput').value) || 0;
  const rawPrice = parseNum(document.getElementById('secPriceInput').value) || 0;
  const rawTradeAmt = qty * rawPrice;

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
    ? `제세금/거래세 (${effectiveTaxRate}%${isEtfStockName(stockName) && baseSellTaxRate > 0 ? ' ETF면제' : ' 자동'} · ${unit})`
    : `제세금 (${unit})`;
}

function updateForeignAccountUI() {
  const accInfo = getSelectedInvestAccount();
  const isForeign = !!(accInfo && accInfo.isForeign);
  const txType = document.getElementById('secTxType').value;

  document.querySelectorAll('.sec-fx-only').forEach(el => { el.style.display = isForeign ? '' : 'none'; });
  document.getElementById('secPriceLabel').textContent = isForeign ? '거래단가 (USD)' : '거래단가 (원)';
  document.getElementById('secPriceInput').placeholder = isForeign ? '예: 28.50' : '예: 15,000';

  const cashLabel = document.getElementById('secCashAmountLabel');
  if (txType === 'dividend') {
    cashLabel.textContent = isForeign ? '배당금 (USD)' : '배당금 (원)';
  } else {
    cashLabel.textContent = isForeign ? '거래금액 (USD)' : '거래금액 (원)';
  }
  document.getElementById('secCashAmountInput').placeholder = isForeign ? '예: 120.50' : '예: 1,000,000';
  autoCalcSecFeeAndTax();
}

function setSecTxTypeUI(txType) {
  document.getElementById('secTxType').value = txType;
  document.querySelectorAll('#secTxTypeSeg .tx-seg-btn').forEach(b => b.classList.toggle('active', b.dataset.tx === txType));

  const isTrade = txType === 'buy' || txType === 'sell';
  const isSell = txType === 'sell';
  const isDividend = txType === 'dividend';
  const showStock = isTrade || isDividend;

  document.querySelectorAll('.sec-stock-row').forEach(el => { el.style.display = showStock ? '' : 'none'; });
  document.querySelectorAll('.sec-trade-only').forEach(el => { el.style.display = isTrade ? '' : 'none'; });
  document.querySelectorAll('.sec-sell-only').forEach(el => { el.style.display = isSell ? '' : 'none'; });
  document.querySelectorAll('.sec-cash-only').forEach(el => { el.style.display = isTrade ? 'none' : ''; });

  if (!isTrade) {
    document.querySelectorAll('.sec-new-stock-only').forEach(el => { el.style.display = 'none'; });
  }
  updateForeignAccountUI();
  syncSecStockDropdown();
  autoCalcSecFeeAndTax();
  updateSecPreview();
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

  let optionsHtml = holdings.map(h => `<option value="${h.name}" data-ticker="${h.ticker || ''}">${h.name} (보유 ${fmtNum(h.qty)}주)</option>`).join('');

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
    tickerInput.placeholder = '예: 005930, SCHD 또는 종목명';
  } else {
    tickerInput.readOnly = true;
    const opt = stockSel.options[stockSel.selectedIndex];
    tickerInput.value = (opt && opt.dataset.ticker) ? opt.dataset.ticker : '';
    tickerInput.placeholder = '등록된 티커 없음';
  }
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

  const applyResult = (ticker, name, price = null, currency = 'KRW') => {
    tickerEl.value = ticker;
    nameEl.value = name;
    const accInfo = getSelectedInvestAccount();
    const isForeign = !!(accInfo && accInfo.isForeign);
    let priceMsg = '';
    if (price && price > 0) {
      if (!parseNum(priceEl.value)) {
        setCommaVal(priceEl, price, isForeign);
      }
      priceMsg = currency === 'KRW' ? ` · 현재가 ${fmtNum(price)}원` : ` · $${price}`;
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
      applyResult(res.ticker, res.name, res.price, res.currency);
      return;
    }
    if (res && res.price && res.price > 0) {
      tickerEl.value = res.ticker;
      const accInfo = getSelectedInvestAccount();
      const isForeign = !!(accInfo && accInfo.isForeign);
      if (!parseNum(priceEl.value)) setCommaVal(priceEl, res.price, isForeign);
      autoCalcSecFeeAndTax();
      updateSecPreview();
      nameEl.focus();
      showToast(`티커(${res.ticker}) · 현재가 ${fmtNum(res.price)}원 확인됨 · 종목명을 입력하세요.`);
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
  const isForeign = !!(accInfo && accInfo.isForeign);
  const fxRate = isForeign ? (parseNum(document.getElementById('secFxRateInput').value) || 0) : 1;
  const grp = (state.assetDetails || []).find(g => g.catId === (accInfo ? accInfo.groupCatId : 'ast_sec'));
  const acctMeta = grp && grp.accountMeta ? grp.accountMeta[`${inst}|${acct}`] : null;

  if (txType === 'deposit' || txType === 'withdraw' || txType === 'dividend') {
    const rawAmt = parseNum(document.getElementById('secCashAmountInput').value) || 0;
    const krwAmt = Math.round(rawAmt * fxRate);
    const curCash = acctMeta ? acctMeta.cash : 0;
    const nextCash = txType === 'withdraw' ? curCash - krwAmt : curCash + krwAmt;
    const fxNote = isForeign ? ` ($${rawAmt.toLocaleString('en-US')} × ${fmtNum(fxRate)}원)` : '';

    if (txType === 'dividend') {
      box.innerHTML = `
        <span>배당금: <strong style="color:var(--col-purple);">${fmtNum(krwAmt)}원</strong>${fxNote}</span>
        <span>예수금: ${fmtNum(curCash)}원 → <strong style="color:var(--col-asset);">${fmtNum(nextCash)}원</strong></span>
      `;
    } else if (acctMeta && acctMeta.isPension) {
      const limit = acctMeta.taxLimit || 0;
      const curYtd = acctMeta.ytdDeposit || 0;
      const nextYtd = txType === 'deposit' ? curYtd + krwAmt : Math.max(0, curYtd - krwAmt);
      const rem = limit > 0 ? Math.max(0, limit - nextYtd) : 0;
      box.innerHTML = `
        <span>예수금: <strong>${fmtNum(curCash)}원</strong> → <strong style="color:var(--col-asset);">${fmtNum(nextCash)}원</strong></span>
        <span>${limit > 0 ? `당해년도 납입: <strong>${fmtNum(nextYtd)}원</strong> (세액공제 잔여 <strong style="color:var(--col-purple);">${fmtNum(rem)}원</strong>)` : `${acctMeta.taxType || '연금계좌'}`}</span>
      `;
    } else {
      box.innerHTML = `
        <span>계좌 예수금: <strong>${fmtNum(curCash)}원</strong> → <strong style="color:var(--col-asset);">${fmtNum(nextCash)}원</strong>${fxNote}</span>
        <span>${txType === 'deposit' ? '예수금 입금 반영' : '예수금 출금 반영'}</span>
      `;
    }
    return;
  }

  // buy / sell preview (with fee & sell tax)
  const qty = parseNum(document.getElementById('secQtyInput').value) || 0;
  const rawPrice = parseNum(document.getElementById('secPriceInput').value) || 0;
  const rawFee = parseNum(document.getElementById('secFeeInput').value) || 0;
  const rawTax = txType === 'sell' ? (parseNum(document.getElementById('secTaxInput').value) || 0) : 0;

  const krwPrice = rawPrice * fxRate;
  const totalAmtKrw = Math.round(qty * krwPrice);
  const feeKrw = Math.round(rawFee * fxRate);
  const taxKrw = Math.round(rawTax * fxRate);
  const netSettlement = txType === 'buy' ? (totalAmtKrw + feeKrw) : Math.max(0, totalAmtKrw - feeKrw - taxKrw);

  const stockVal = document.getElementById('secStockSelect').value;
  const holdings = getHoldingsInAccount(inst, acct);
  const existing = (stockVal && stockVal !== '__NEW__') ? holdings.find(h => h.name === stockVal) : null;

  let calcInfo = '';
  if (txType === 'buy') {
    if (!existing || existing.qty <= 0) {
      const effAvg = qty > 0 ? Math.round(netSettlement / qty) : 0;
      calcInfo = qty > 0 ? `신규 평단가(수수료포함): <strong>${fmtNum(effAvg)}원</strong> (${fmtNum(qty)}주)` : '수량·단가를 입력하세요.';
    } else {
      const newQty = existing.qty + qty;
      const newAvg = newQty > 0 ? Math.round((existing.qty * existing.avgPrice + netSettlement) / newQty) : 0;
      calcInfo = `평단가: ${fmtNum(existing.avgPrice)}원 → <strong style="color:var(--up);">${fmtNum(newAvg)}원</strong> (${fmtNum(newQty)}주)`;
    }
  } else {
    if (!existing || existing.qty <= 0) {
      calcInfo = `<span style="color:var(--col-expense);">매도 가능한 보유 종목이 없습니다.</span>`;
    } else {
      const remQty = Math.max(0, existing.qty - qty);
      calcInfo = remQty === 0
        ? `전량 매도 → <strong style="color:var(--down);">보유 0주 (평단가 초기화)</strong>`
        : `잔여 수량: <strong>${fmtNum(remQty)}주</strong> (평단가 ${fmtNum(existing.avgPrice)}원 유지)`;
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
  document.getElementById('secFeeInput').value = '';
  document.getElementById('secTaxInput').value = '';
  document.getElementById('secNewStockName').value = '';
  document.getElementById('secNewStockTags').value = '';
  document.getElementById('secCashAmountInput').value = '';
  document.getElementById('secCashMemoInput').value = '';
  setSecDateValue(getTodayISO());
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
    setCommaVal('secQtyInput', tx.qty || '', true);
    setCommaVal('secPriceInput', tx.isForeign ? (tx.rawPrice || '') : (tx.price || ''), !!tx.isForeign);
    setCommaVal('secFeeInput', tx.isForeign ? (tx.rawFee ?? '') : (tx.fee ?? ''), !!tx.isForeign);
    setCommaVal('secTaxInput', tx.isForeign ? (tx.rawTax ?? '') : (tx.tax ?? ''), !!tx.isForeign);
  } else {
    if (tx.txType === 'dividend') {
      const stockSel = document.getElementById('secStockSelect');
      stockSel.value = (tx.itemName && Array.from(stockSel.options).some(o => o.value === tx.itemName)) ? tx.itemName : '__ETC_DIV__';
    }
    setCommaVal('secCashAmountInput', tx.isForeign ? (tx.rawAmount || '') : (tx.amount || ''), !!tx.isForeign);
    document.getElementById('secCashMemoInput').value = tx.memo || '';
  }

  updateSecPreview();
  renderSecRecentLogs();
  window.scrollTo({ top: 0, behavior: 'smooth' });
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

  const typeSel = document.getElementById('secFilterType');
  const instSel = document.getElementById('secFilterInst');
  const prodSel = document.getElementById('secFilterProd');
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
    instSel.innerHTML = `<option value="ALL">전체 금융사</option>` + instList.map(i => `<option value="${i}">${i}</option>`).join('');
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
    prodSel.innerHTML = `<option value="ALL">전체 상품</option>` + prodList.map(p => `<option value="${p}">${p}</option>`).join('');
    prodSel.value = prodList.includes(prevProd) ? prevProd : 'ALL';
  }
  const fProd = prodSel ? (prodSel.value || 'ALL') : 'ALL';

  const fType = typeSel ? (typeSel.value || 'ALL') : 'ALL';
  const fDateMode = dateSel ? (dateSel.value || 'all') : 'all';

  const hasFilter = fType !== 'ALL' || fInst !== 'ALL' || fProd !== 'ALL' || fDateMode !== 'all';
  if (resetBtn) resetBtn.style.display = hasFilter ? '' : 'none';

  const curYM = ymKey(state.currentYear, state.currentMonth);
  const curYearPrefix = `${state.currentYear}-`;

  const txs = allTxs.filter(tx => {
    if (fType !== 'ALL' && tx.txType !== fType) return false;
    if (fInst !== 'ALL' && String(tx.institution || '').trim() !== fInst) return false;
    if (fProd !== 'ALL' && resolveSecTxProductName(tx) !== fProd) return false;
    if (fDateMode === 'month' && !(tx.date || '').startsWith(curYM)) return false;
    if (fDateMode === 'year' && !(tx.date || '').startsWith(curYearPrefix)) return false;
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

  el.innerHTML = txs.map(tx => {
    const isTrade = tx.txType === 'buy' || tx.txType === 'sell';
    const titleStr = isTrade
      ? `${tx.itemName}${tx.ticker ? ` (${tx.ticker})` : ''}`
      : (tx.txType === 'dividend' && tx.itemName ? `${tx.itemName} 배당` : `${tx.account} ${TX_LABELS[tx.txType]}`);
    const fxTag = tx.isForeign ? ` [환율 ${fmtNum(tx.fxRate)}원]` : '';
    const feeSum = (Number(tx.fee) || 0) + (Number(tx.tax) || 0);
    const feeNote = isTrade && feeSum > 0
      ? (tx.txType === 'sell' && Number(tx.tax) > 0 ? ` · 수수료 ${fmtNum(tx.fee || 0)}원 / 세금 ${fmtNum(tx.tax || 0)}원` : ` · 수수료 ${fmtNum(tx.fee || 0)}원`)
      : '';
    const acctPath = `${tx.institution}${tx.productName && tx.productName !== tx.account ? ` · ${tx.productName}` : ''} · ${tx.account}`;
    const subStr = isTrade
      ? `${acctPath} | ${fmtNum(tx.qty)}주 × ${tx.isForeign ? `$${tx.rawPrice}` : `${fmtNum(tx.price)}원`}${fxTag}${feeNote}`
      : `${acctPath}${tx.isForeign ? ` ($${tx.rawAmount})` : ''}${fxTag}${tx.memo ? ` | ${tx.memo}` : ''}`;

    return `
      <div class="log-row-item ${editingSecTxId === tx.id ? 'editing-row' : ''}" data-edit-sectx="${tx.id}">
        <div class="log-left">
          <div class="log-top-line">
            <span class="tx-badge ${tx.txType}">${TX_LABELS[tx.txType]}</span>
            <span style="font-size:11px; color:var(--text-muted); font-weight:700;">${tx.date}</span>${((tx.date || '').slice(0, 7) > ymKey(state.currentYear, state.currentMonth)) ? '<span class="future-pill">예정</span>' : ''}
            <strong>${titleStr}</strong>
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
  }).join('');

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
        setCommaVal('secQtyInput', tx.qty || '', true);
        setCommaVal('secPriceInput', tx.isForeign ? (tx.rawPrice || '') : (tx.price || ''), !!tx.isForeign);
        setCommaVal('secFeeInput', tx.isForeign ? (tx.rawFee ?? '') : (tx.fee ?? ''), !!tx.isForeign);
        setCommaVal('secTaxInput', tx.isForeign ? (tx.rawTax ?? '') : (tx.tax ?? ''), !!tx.isForeign);
      } else {
        if (tx.txType === 'dividend') {
          const stockSel = document.getElementById('secStockSelect');
          stockSel.value = (tx.itemName && Array.from(stockSel.options).some(o => o.value === tx.itemName)) ? tx.itemName : '__ETC_DIV__';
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
      state.secTransactions = state.secTransactions.filter(t => t.id !== id);
      if (editingSecTxId === id) resetSecEditMode();
      recomputeAllDerivedLedgers();
      saveState();
      renderAll();
      showToast('증권 거래 내역이 삭제되고 잔고가 재계산되었습니다.');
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
  updateForeignAccountUI();
  syncSecStockDropdown();
});
document.getElementById('secStockSelect').addEventListener('change', () => {
  syncSecStockSelectionUI(true);
  autoCalcSecFeeAndTax();
  updateSecPreview();
});
document.getElementById('secNewStockName').addEventListener('input', () => {
  autoCalcSecFeeAndTax();
  updateSecPreview();
});
document.getElementById('secTickerLookupBtn').addEventListener('click', lookupTickerName);
document.getElementById('secTickerInput').addEventListener('keydown', e => {
  if (e.key === 'Enter' && !e.target.readOnly) { e.preventDefault(); lookupTickerName(); }
});
['secQtyInput', 'secPriceInput'].forEach(id => {
  document.getElementById(id).addEventListener('input', () => {
    autoCalcSecFeeAndTax();
    updateSecPreview();
  });
});
['secFeeInput', 'secTaxInput', 'secCashAmountInput', 'secFxRateInput'].forEach(id => {
  document.getElementById(id).addEventListener('input', updateSecPreview);
});
document.getElementById('secCancelEditBtn').addEventListener('click', resetSecEditMode);
document.getElementById('secCancelEditTopBtn').addEventListener('click', resetSecEditMode);
['secFilterType', 'secFilterInst', 'secFilterProd', 'secFilterDateMode'].forEach(id => {
  const fEl = document.getElementById(id);
  if (fEl) fEl.addEventListener('change', renderSecRecentLogs);
});
const secFilterResetBtnEl = document.getElementById('secFilterResetBtn');
if (secFilterResetBtnEl) {
  secFilterResetBtnEl.addEventListener('click', () => {
    const tEl = document.getElementById('secFilterType');
    const iEl = document.getElementById('secFilterInst');
    const pEl = document.getElementById('secFilterProd');
    const dEl = document.getElementById('secFilterDateMode');
    if (tEl) tEl.value = 'ALL';
    if (iEl) iEl.value = 'ALL';
    if (pEl) pEl.value = 'ALL';
    if (dEl) dEl.value = 'all';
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
  const isForeign = !!(accInfo && accInfo.isForeign);
  const fxRate = isForeign ? (parseNum(document.getElementById('secFxRateInput').value) || 0) : 1;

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
    const qty = parseNum(document.getElementById('secQtyInput').value);
    const rawPrice = parseNum(document.getElementById('secPriceInput').value);
    const rawFee = parseNum(document.getElementById('secFeeInput').value) || 0;
    const rawTax = txType === 'sell' ? (parseNum(document.getElementById('secTaxInput').value) || 0) : 0;

    if (!itemName) { showToast(txType === 'sell' ? '매도할 보유 종목이 없습니다.' : '종목명을 입력하세요.'); return; }
    if (!(qty > 0) || !(rawPrice >= 0)) { showToast('거래수량과 거래단가를 입력하세요.'); return; }

    txObj.itemName = itemName;
    txObj.ticker = ticker;
    txObj.tags = tags;
    txObj.qty = qty;
    txObj.rawPrice = rawPrice;
    txObj.price = Math.round(rawPrice * fxRate);
    txObj.amount = Math.round(qty * rawPrice * fxRate);
    txObj.rawFee = rawFee;
    txObj.fee = Math.round(rawFee * fxRate);
    txObj.rawTax = rawTax;
    txObj.tax = Math.round(rawTax * fxRate);
  } else {
    const rawAmt = parseNum(document.getElementById('secCashAmountInput').value);
    const memo = document.getElementById('secCashMemoInput').value.trim();
    if (!(rawAmt > 0)) { showToast('거래금액을 입력하세요.'); return; }
    if (txType === 'dividend') {
      const sVal = document.getElementById('secStockSelect').value;
      txObj.itemName = (sVal && sVal !== '__ETC_DIV__') ? sVal : '';
    }
    txObj.rawAmount = rawAmt;
    txObj.amount = Math.round(rawAmt * fxRate);
    txObj.memo = memo;
  }

  if (editingSecTxId) {
    const idx = state.secTransactions.findIndex(t => t.id === editingSecTxId);
    if (idx >= 0) {
      txObj.createdAt = state.secTransactions[idx].createdAt || Date.now();
      state.secTransactions[idx] = txObj;
    }
    showToast('증권 거래 내역이 수정되었습니다.');
  } else {
    state.secTransactions.push(txObj);
    showToast(`증권 ${TX_LABELS[txType]} 내역이 반영되었습니다.`);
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
  sel.innerHTML = (state.categories[sec] || []).map(c => `<option value="${c.id}">${c.name}</option>`).join('');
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
          <span style="color:var(--text-muted); font-size:11px; font-weight:700;">${l.date}</span>
          <strong>[${SECTION_META[l.section].label.replace('현황','')}] ${l.category}</strong>
        </div>
        <div class="log-sub-line">${l.memo || '메모 없음'}</div>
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
