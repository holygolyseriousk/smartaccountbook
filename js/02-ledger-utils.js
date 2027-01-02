/* js/02-ledger-utils.js — 증권·할부·가상임대 원장 재계산 엔진, 포맷·날짜·카드실적 유틸, 시세 동기화 */

/* ================= SECURITIES LEDGER REPLAY ENGINE =================
   Recomputes avgPrice (moving average, resets to fresh start if qty hits 0),
   qty, account cash (예수금), pension YTD deposits (연말정산 잔여한도),
   and syncs totals into Dashboard & Invest Analysis.
*/
function isTabletDateMode() {
  return typeof window !== 'undefined' && window.innerWidth >= 768;
}

function isPcDesktopMode() {
  if (typeof window === 'undefined') return false;
  const w = window.innerWidth || (document.documentElement && document.documentElement.clientWidth) || 0;
  if (w < 1120) return false;
  const finePointer = typeof window.matchMedia === 'function' && window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  const noTouch = typeof navigator !== 'undefined' && Number(navigator.maxTouchPoints) === 0;
  return finePointer || noTouch || w >= 1366;
}

// v37.34: PC 데스크톱 또는 태블릿 가로모드 전용 판별 (모바일·태블릿 세로·모바일 가로 제외)
function isAnnualAnalysisViewport() {
  if (typeof window === 'undefined') return false;
  const w = window.innerWidth || (document.documentElement && document.documentElement.clientWidth) || 0;
  const h = window.innerHeight || (document.documentElement && document.documentElement.clientHeight) || 0;
  if (w >= 768 && w > h && h >= 500) return true;
  const finePointer = typeof window.matchMedia === 'function' && window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  return w >= 1120 && finePointer;
}

function syncDeviceViewportClasses() {
  if (typeof document === 'undefined' || !document.documentElement) return;
  const isPc = isPcDesktopMode();
  const isTab = isTabletDateMode();
  const isAnn = isAnnualAnalysisViewport();
  document.documentElement.classList.toggle('pc-desktop-mode', isPc);
  document.documentElement.classList.toggle('tablet-mode', isTab && !isPc);
  document.documentElement.classList.toggle('annual-analysis-visible', isAnn);
}

if (typeof window !== 'undefined') {
  syncDeviceViewportClasses();
  window.addEventListener('resize', syncDeviceViewportClasses);
  window.addEventListener('orientationchange', syncDeviceViewportClasses);
}

function getActiveCutoffDateISO() {
  const now = new Date();
  const y = Number(state.currentYear) || now.getFullYear();
  const m = Number(state.currentMonth) || (now.getMonth() + 1);
  const maxD = typeof daysInMonth === 'function' ? daysInMonth(y, m) : new Date(y, m, 0).getDate();
  const defaultDay = (y === now.getFullYear() && m === (now.getMonth() + 1)) ? now.getDate() : maxD;
  const d = Math.max(1, Math.min(maxD, Number(state.currentDay) || defaultDay));
  return `${y}-${pad2(m)}-${pad2(d)}`;
}


/* ================= CONFIGURABLE TAX RATES & DIVIDEND WITHHOLDING ENGINE (v37.37) ================= */
function getEffectiveTaxRates() {
  if (typeof ensureTaxRates === 'function' && typeof state !== 'undefined' && state) {
    return ensureTaxRates(state);
  }
  const cur = (typeof state !== 'undefined' && state && state.taxRates && typeof state.taxRates === 'object') ? state.taxRates : {};
  const toNonNeg = (v, fb) => {
    const n = Number(v);
    return (v !== undefined && v !== null && v !== '' && Number.isFinite(n) && n >= 0) ? n : fb;
  };
  return {
    domDividendTaxPct: Math.min(100, toNonNeg(cur.domDividendTaxPct, 15.4)),
    forDividendTaxPct: Math.min(100, toNonNeg(cur.forDividendTaxPct, 15.0)),
    lowDepositTaxPct: Math.min(100, toNonNeg(cur.lowDepositTaxPct, 1.4)),
    finTaxThreshold: Math.max(0, Math.round(toNonNeg(cur.finTaxThreshold, 20000000))),
    mileageUnitKrw: Math.min(10000, toNonNeg(cur.mileageUnitKrw, 15)),
    includeMileageInNetWorth: cur.includeMileageInNetWorth === true
  };
}

function getDividendWithholdingTaxRatePct(accInfo, tx = null) {
  const bucket = typeof classifySecAccountTaxBucket === 'function'
    ? classifySecAccountTaxBucket(accInfo, tx)
    : 'taxable';
  if (bucket === 'isa' || bucket === 'pension') return 0;
  const rates = getEffectiveTaxRates();
  const isFx = !!((accInfo && accInfo.isForeign) || (tx && tx.isForeign));
  return isFx ? rates.forDividendTaxPct : rates.domDividendTaxPct;
}

function calcDividendWithholding({ gross = 0, taxRatePct = 0, isForeign = false }) {
  const g = Math.max(0, Number(gross) || 0);
  const r = Math.max(0, Math.min(100, Number(taxRatePct) || 0));
  if (!(g > 0) || !(r > 0)) {
    return {
      gross: isForeign ? Number(g.toFixed(4)) : Math.round(g),
      tax: 0,
      net: isForeign ? Number(g.toFixed(2)) : Math.round(g),
      taxRatePct: r
    };
  }
  if (isForeign) {
    // 해외(USD): 증권사 관행 센트($0.01) 미만 절사 (예: $9.61 × 15% = $1.4415 → $1.44)
    const taxUsd = Math.floor(g * (r / 100) * 100 + 1e-9) / 100;
    const netUsd = Math.max(0, Number((g - taxUsd).toFixed(2)));
    return {
      gross: Number(g.toFixed(4)),
      tax: Number(taxUsd.toFixed(2)),
      net: netUsd,
      taxRatePct: r
    };
  }
  // 국내(KRW): 기본 15.4%는 소득세(14%)·지방소득세(1.4%) 각 10원 미만 절사, 사용자 변경 세율은 10원 미만 절사
  let taxKrw = 0;
  if (Math.abs(r - 15.4) < 1e-6) {
    const natTax = Math.floor((g * 0.14) / 10) * 10;
    const locTax = Math.floor((g * 0.014) / 10) * 10;
    taxKrw = natTax + locTax;
  } else {
    taxKrw = Math.floor((g * (r / 100)) / 10) * 10;
  }
  const grossKrw = Math.round(g);
  const netKrw = Math.max(0, grossKrw - taxKrw);
  return { gross: grossKrw, tax: taxKrw, net: netKrw, taxRatePct: r };
}

function isSecDividendEligibleForRetroTax(tx) {
  if (!tx || tx.txType !== 'dividend') return null;
  if (typeof isPureStockDividendTx === 'function' && !isPureStockDividendTx(tx)) return null;
  if (tx.divTaxApplied || Number(tx.tax) > 0 || Number(tx.rawTax) > 0) return null;
  const curAmt = Number(tx.amount) || 0;
  if (!(curAmt > 0)) return null;
  if (Number(tx.grossAmount) > 0 && Number(tx.grossAmount) > curAmt) return null;
  const accInfo = (state.investAccounts || []).find(a => a.institution === tx.institution && a.account === tx.account);
  const bucket = typeof classifySecAccountTaxBucket === 'function' ? classifySecAccountTaxBucket(accInfo, tx) : 'taxable';
  if (bucket !== 'taxable') return null;
  const isForeign = !!(tx.isForeign || (accInfo && accInfo.isForeign));
  const ratePct = getDividendWithholdingTaxRatePct(accInfo, tx);
  if (!(ratePct > 0)) return null;

  // 이미 세후로 수동 입력된 건(divQty × divUnit 대비 92% 미만)은 이중 차감 방지
  const dQty = Number(tx.divQty) || 0;
  const dUnit = Number(tx.divUnit) || 0;
  const curRaw = isForeign ? (Number(tx.rawAmount) || 0) : curAmt;
  if (dQty > 0 && dUnit > 0 && curRaw > 0) {
    const calcGross = dQty * dUnit;
    if (calcGross > 0 && (curRaw / calcGross) < 0.92) return null;
  }

  return { accInfo, isForeign, ratePct };
}

function previewRetroactiveDividendTaxFix() {
  const res = {
    foreignCount: 0, foreignTaxUsd: 0, foreignTaxKrw: 0, foreignGrossKrw: 0,
    domesticCount: 0, domesticTaxKrw: 0, domesticGrossKrw: 0,
    undoCount: 0
  };
  (state.secTransactions || []).forEach(tx => {
    if (tx && tx._preTaxBackup) res.undoCount++;
    const info = isSecDividendEligibleForRetroTax(tx);
    if (!info) return;
    if (info.isForeign) {
      const fx = Number(tx.fxRate) > 0 ? Number(tx.fxRate) : 1;
      const gUsd = Number(tx.rawAmount) > 0 ? Number(tx.rawAmount) : ((Number(tx.amount) || 0) / fx);
      const calc = calcDividendWithholding({ gross: gUsd, taxRatePct: info.ratePct, isForeign: true });
      const curKrw = Math.round(Number(tx.amount) || 0);
      const netKrw = Number(tx.fxRate) > 0 ? Math.round(calc.net * fx) : Math.round(curKrw * (1 - info.ratePct / 100));
      const taxKrw = Math.max(0, curKrw - netKrw);
      res.foreignCount++;
      res.foreignTaxUsd += calc.tax;
      res.foreignTaxKrw += taxKrw;
      res.foreignGrossKrw += curKrw;
    } else {
      const curKrw = Math.round(Number(tx.amount) || 0);
      const calc = calcDividendWithholding({ gross: curKrw, taxRatePct: info.ratePct, isForeign: false });
      res.domesticCount++;
      res.domesticTaxKrw += calc.tax;
      res.domesticGrossKrw += curKrw;
    }
  });
  res.foreignTaxUsd = Number(res.foreignTaxUsd.toFixed(2));
  res.totalCount = res.foreignCount + res.domesticCount;
  res.totalTaxKrw = res.foreignTaxKrw + res.domesticTaxKrw;
  return res;
}

function applyRetroactiveDividendTaxFix(scope = 'foreign') {
  let updatedCount = 0;
  let totalTaxKrw = 0;
  let totalTaxUsd = 0;
  (state.secTransactions || []).forEach(tx => {
    const info = isSecDividendEligibleForRetroTax(tx);
    if (!info) return;
    if (scope === 'foreign' && !info.isForeign) return;
    if (scope === 'domestic' && info.isForeign) return;

    tx._preTaxBackup = {
      amount: Number(tx.amount) || 0,
      rawAmount: tx.rawAmount !== undefined ? Number(tx.rawAmount) : (Number(tx.amount) || 0)
    };

    if (info.isForeign) {
      const fx = Number(tx.fxRate) > 0 ? Number(tx.fxRate) : 1;
      const curKrw = Math.round(Number(tx.amount) || 0);
      const gUsd = Number(tx.rawAmount) > 0 ? Number(tx.rawAmount) : (curKrw / fx);
      const calc = calcDividendWithholding({ gross: gUsd, taxRatePct: info.ratePct, isForeign: true });
      const netKrw = Number(tx.fxRate) > 0 ? Math.round(calc.net * fx) : Math.round(curKrw * (1 - info.ratePct / 100));
      const taxKrw = Math.max(0, curKrw - netKrw);
      tx.rawGrossAmount = calc.gross;
      tx.grossAmount = curKrw;
      tx.rawTax = calc.tax;
      tx.tax = taxKrw;
      tx.rawAmount = calc.net;
      tx.amount = netKrw;
      tx.divTaxRatePct = info.ratePct;
      tx.divTaxApplied = true;
      totalTaxUsd += calc.tax;
      totalTaxKrw += taxKrw;
    } else {
      const curKrw = Math.round(Number(tx.amount) || 0);
      const calc = calcDividendWithholding({ gross: curKrw, taxRatePct: info.ratePct, isForeign: false });
      tx.rawGrossAmount = calc.gross;
      tx.grossAmount = calc.gross;
      tx.rawTax = calc.tax;
      tx.tax = calc.tax;
      tx.rawAmount = calc.net;
      tx.amount = calc.net;
      tx.divTaxRatePct = info.ratePct;
      tx.divTaxApplied = true;
      totalTaxKrw += calc.tax;
    }
    updatedCount++;
  });

  if (updatedCount > 0) {
    recomputeAllDerivedLedgers();
    saveState();
  }
  return { ok: true, updatedCount, totalTaxKrw, totalTaxUsd: Number(totalTaxUsd.toFixed(2)) };
}

function undoRetroactiveDividendTaxFix() {
  let restoredCount = 0;
  (state.secTransactions || []).forEach(tx => {
    if (!tx || !tx._preTaxBackup) return;
    tx.amount = Number(tx._preTaxBackup.amount) || 0;
    tx.rawAmount = Number(tx._preTaxBackup.rawAmount) || 0;
    delete tx._preTaxBackup;
    delete tx.rawGrossAmount;
    delete tx.grossAmount;
    delete tx.rawTax;
    delete tx.tax;
    delete tx.divTaxRatePct;
    delete tx.divTaxApplied;
    restoredCount++;
  });
  if (restoredCount > 0) {
    recomputeAllDerivedLedgers();
    saveState();
  }
  return { ok: true, restoredCount };
}

function calcDepositAfterTaxInterest({ amount = 0, rate = 0, startDate = '', endDate = '', depositType = 'deposit', taxType = 'normal' }) {
  const principal = Number(amount) || 0;
  const r = (Number(rate) || 0) / 100;
  let months = 12;
  if (startDate && endDate && endDate > startDate) {
    const [sy, sm, sd] = startDate.split('-').map(Number);
    const [ey, em, ed] = endDate.split('-').map(Number);
    const diffM = (ey - sy) * 12 + (em - sm) + ((ed - sd) >= 15 ? 1 : 0);
    months = Math.max(1, diffM);
  }
  const gross = depositType === 'installment'
    ? Math.round(principal * r * ((months + 1) / 24))
    : Math.round(principal * r * (months / 12));
  const _tr = getEffectiveTaxRates();
  const taxRate = taxType === 'exempt' ? 0 : ((taxType === 'low' || taxType === 'preferential') ? (_tr.lowDepositTaxPct / 100) : (_tr.domDividendTaxPct / 100));
  const tax = Math.round(gross * taxRate);
  const net = Math.max(0, gross - tax);
  return { gross, tax, net, months, taxRate };
}

function calcInstallmentRoundsCount(startDate, endDate) {
  if (!startDate || !endDate || endDate <= startDate) return 12;
  const [sy, sm, sd] = startDate.split('-').map(Number);
  const [ey, em, ed] = endDate.split('-').map(Number);
  const diffM = (ey - sy) * 12 + (em - sm) + ((ed - sd) >= 15 ? 1 : 0);
  return Math.max(1, Math.min(120, diffM));
}

/* ================= DEPOSIT CONTRACT-LEVEL ENGINE (v37.75) =================
   만기일(endDate)이 있는 정기예금 및 적금/청약 가입 건은 동일 계좌·항목명이라도
   계약(tx.id) 단위로 개별 추적하여 만기상환(0원)·이자·중도해지가 섞이지 않도록 처리합니다.
   만기일이 없는 개방형 일반 예적금만 기존처럼 은행|계좌|항목명 키로 누적합니다.
*/
function computeDepositContractsAsOf(cutoffIso, filterUserFn = null, opts = {}) {
  const capInstallmentToCutoff = !!(opts && opts.capInstallmentToCutoff);
  const primaryUser = (state.users && state.users[0] && state.users[0].name) || '본인';
  const passUser = (u) => typeof filterUserFn === 'function' ? filterUserFn(u || primaryUser) : true;

  const depTxs = (state.assetTransactions || []).filter(tx => {
    if (!tx || tx.isBalanceSnapshot || tx.isPrepaidSnapshot || tx.isCardBillPayment || tx.isVoucherRedeem || tx.isMileageTx || tx.isUserSettlement || tx.isReceivableSettlementOut || tx.isReceivableSettlementIn) return false;
    const cat = String(tx.category || '').trim();
    if (!cat || /부동산|증권|연금/.test(cat) || !/예금|적금|예적금|청약/.test(cat)) return false;
    if (cutoffIso && tx.date && tx.date > cutoffIso) return false;
    if (!passUser(tx.owner)) return false;
    return true;
  }).sort((a, b) => {
    const da = a.date || '', db = b.date || '';
    if (da !== db) return da.localeCompare(db);
    const aa = (a.action || 'acquire') === 'dispose' ? 1 : 0;
    const ab = (b.action || 'acquire') === 'dispose' ? 1 : 0;
    if (aa !== ab) return aa - ab;
    return (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0);
  });

  const contracts = [];
  const byId = new Map();
  const openEndedByLegacyKey = new Map();

  depTxs.forEach(tx => {
    const act = tx.action || 'acquire';
    const amt = Math.max(0, Number(tx.amount) || 0);
    const bank = (tx.bank || '직접입력').trim();
    const acct = (tx.account || '기본 계좌').trim();
    const prod = (tx.itemName || tx.category || '자산').trim();
    const legacyKey = `${bank}|${acct}|${prod}`;
    const autoDepType = tx.depositType || (/적금/.test(`${acct} ${prod}`) ? 'installment' : 'deposit');

    if (act !== 'dispose') {
      const isStandalone = Boolean(tx.endDate) || autoDepType === 'installment';
      let row = null;
      if (isStandalone) {
        row = {
          sourceAssetTxId: tx.id,
          _legacyKey: legacyKey,
          _isStandalone: true,
          institution: bank,
          bank,
          account: acct,
          product: prod,
          startDate: tx.date || '',
          endDate: tx.endDate || '',
          depositType: autoDepType,
          taxType: tx.taxType || 'normal',
          period: tx.endDate ? `${tx.date || ''} ~ ${tx.endDate}` : (tx.category || '예적금'),
          payoutBank: (tx.payoutBank || '').trim(),
          payoutAccount: (tx.payoutAccount || '').trim(),
          rate: Number(tx.rate) || 0,
          balance: 0,
          origPrincipal: 0,
          isDisposed: false,
          isManuallyDisposed: false,
          isAutoMatured: false,
          disposedDate: '',
          manualFinalInterest: 0,
          disposeLabel: ''
        };
        contracts.push(row);
        if (tx.id) byId.set(tx.id, row);
      } else {
        if (!openEndedByLegacyKey.has(legacyKey)) {
          row = {
            sourceAssetTxId: tx.id,
            _legacyKey: legacyKey,
            _isStandalone: false,
            institution: bank,
            bank,
            account: acct,
            product: prod,
            startDate: tx.date || '',
            endDate: '',
            depositType: autoDepType,
            taxType: tx.taxType || 'normal',
            period: tx.category || '예적금',
            payoutBank: (tx.payoutBank || '').trim(),
            payoutAccount: (tx.payoutAccount || '').trim(),
            rate: Number(tx.rate) || 0,
            balance: 0,
            origPrincipal: 0,
            isDisposed: false,
            isManuallyDisposed: false,
            isAutoMatured: false,
            disposedDate: '',
            manualFinalInterest: 0,
            disposeLabel: ''
          };
          openEndedByLegacyKey.set(legacyKey, row);
          contracts.push(row);
        } else {
          row = openEndedByLegacyKey.get(legacyKey);
        }
        if (tx.id) byId.set(tx.id, row);
      }

      if (tx.depositType) row.depositType = tx.depositType;
      if (tx.taxType) row.taxType = tx.taxType;
      if (tx.payoutBank) row.payoutBank = (tx.payoutBank || '').trim();
      if (tx.payoutAccount) row.payoutAccount = (tx.payoutAccount || '').trim();
      if (Number(tx.rate) > 0) row.rate = Number(tx.rate);
      if (tx.endDate) {
        row.endDate = tx.endDate;
        row.period = `${tx.date || ''} ~ ${tx.endDate}`;
      }

      if (row.depositType === 'installment') {
        const totalR = Number(tx.totalRounds) || calcInstallmentRoundsCount(tx.date, tx.endDate);
        const mAmt = Number(tx.monthlyAmount) || amt;
        const paidArr = Array.isArray(tx.paidRounds)
          ? [...new Set(tx.paidRounds.map(Number).filter(n => n >= 1 && n <= totalR))].sort((a, b) => a - b)
          : [1];
        const rDates = (tx.roundDates && typeof tx.roundDates === 'object') ? { ...tx.roundDates } : {};
        row.sourceAssetTxId = tx.id;
        row.monthlyAmount = mAmt;
        row.totalRounds = totalR;
        row.paidRounds = paidArr;
        row.roundDates = rDates;
        row.fundingBank = String(tx.fundingBank || '').trim();
        row.fundingAccount = String(tx.fundingAccount || '').trim();

        let countedRounds = paidArr.length;
        if (capInstallmentToCutoff && cutoffIso) {
          const hasExplicitDates = paidArr.some(rNo => rDates[String(rNo)] || rDates[rNo]);
          if (hasExplicitDates) {
            countedRounds = paidArr.filter(rNo => {
              const iso = rDates[String(rNo)] || rDates[rNo];
              if (iso) return String(iso) <= cutoffIso;
              if (tx.date) {
                const [sy, sm] = tx.date.split('-').map(Number);
                const moObj = shiftYM(sy, sm, rNo - 1);
                return `${moObj.y}-${pad2(moObj.m)}-01` <= cutoffIso;
              }
              return true;
            }).length;
          } else if (tx.date && cutoffIso >= tx.date) {
            const [sy, sm] = tx.date.split('-').map(Number);
            const [cy, cm] = cutoffIso.split('-').map(Number);
            const elapsedM = Math.max(1, (cy - sy) * 12 + (cm - sm) + 1);
            countedRounds = Math.min(paidArr.length, elapsedM);
          }
        }
        row.balance = mAmt * countedRounds;
        row.origPrincipal = mAmt * totalR;
      } else {
        row.balance += amt;
        row.origPrincipal += amt;
      }
      row.isDisposed = false;
      row.isManuallyDisposed = false;
      row.isAutoMatured = false;
      row.disposeLabel = '';
    } else {
      // Manual dispose (중도해지 / 만기해지 / 일부인출)
      const dispDate = tx.date || '';
      const applyDisposeToRow = (targetRow, cutAmt) => {
        targetRow.balance = Math.max(0, targetRow.balance - cutAmt);
        if (tx.payoutBank) targetRow.payoutBank = (tx.payoutBank || '').trim();
        if (tx.payoutAccount) targetRow.payoutAccount = (tx.payoutAccount || '').trim();
        if (Number(tx.finalInterest) > 0) {
          targetRow.manualFinalInterest = (Number(targetRow.manualFinalInterest) || 0) + Number(tx.finalInterest);
        }
        if (targetRow.balance <= 0) {
          targetRow.isDisposed = true;
          targetRow.isManuallyDisposed = true;
          targetRow.disposedDate = dispDate;
          targetRow.disposeLabel = tx.isEarlyCancel ? '중도해지' : '만기해지';
        }
      };

      if (tx.targetAssetTxId && byId.has(tx.targetAssetTxId)) {
        applyDisposeToRow(byId.get(tx.targetAssetTxId), amt);
      } else {
        const sameKeyActive = contracts.filter(r =>
          r._legacyKey === legacyKey && !r.isDisposed && r.balance > 0 && (!r.endDate || !dispDate || r.endDate >= dispDate)
        );
        const exactMat = sameKeyActive.find(r => r.endDate === dispDate && Math.abs(r.balance - amt) <= 1);
        const exactAmt = !exactMat ? sameKeyActive.find(r => Math.abs(r.balance - amt) <= 1) : null;
        if (exactMat) {
          applyDisposeToRow(exactMat, amt);
        } else if (exactAmt) {
          applyDisposeToRow(exactAmt, amt);
        } else if (sameKeyActive.length) {
          let rem = amt;
          for (const r of sameKeyActive) {
            if (rem <= 0) break;
            const cut = Math.min(r.balance, rem);
            applyDisposeToRow(r, cut);
            rem -= cut;
          }
        } else {
          // Last-resort fallback: any still-open contract with same legacyKey
          const anyOpen = contracts.filter(r => r._legacyKey === legacyKey && !r.isDisposed && r.balance > 0);
          let rem = amt;
          for (const r of anyOpen) {
            if (rem <= 0) break;
            const cut = Math.min(r.balance, rem);
            applyDisposeToRow(r, cut);
            rem -= cut;
          }
        }
      }
    }
  });

  // Auto-maturity per individual contract (endDate <= cutoffIso)
  const manuallyDisposedIds = new Set();
  contracts.forEach(row => {
    if (row.isManuallyDisposed && row.sourceAssetTxId) {
      manuallyDisposedIds.add(row.sourceAssetTxId);
    }
    if (!row.isDisposed && row.endDate && cutoffIso && row.endDate <= cutoffIso) {
      row.balance = 0;
      row.isDisposed = true;
      row.isAutoMatured = true;
      row.disposeLabel = '만기상환';
    }
    const calc = calcDepositAfterTaxInterest({
      amount: (row.depositType === 'installment' || row.isDisposed) ? row.origPrincipal : row.balance,
      rate: row.rate,
      startDate: row.startDate,
      endDate: row.endDate,
      depositType: row.depositType,
      taxType: row.taxType
    });
    row.netInterest = (row.isManuallyDisposed && Number(row.manualFinalInterest) > 0)
      ? Math.round(row.manualFinalInterest)
      : calc.net;
  });

  const activeItems = contracts.filter(it => !it.isDisposed && (it.balance > 0 || it.depositType === 'installment'));
  const disposedItems = contracts.filter(it => it.isDisposed);
  const totalActiveBalance = Math.round(activeItems.reduce((s, r) => s + Math.max(0, Number(r.balance) || 0), 0));

  return {
    contracts,
    activeItems,
    disposedItems,
    totalActiveBalance,
    manuallyDisposedIds,
    hasAny: contracts.length > 0
  };
}

function collectDepositCashPayoutsAsOf(cutoffIso, filterUserFn = null) {
  const primaryUser = (state.users && state.users[0] && state.users[0].name) || '본인';
  const passUser = (u) => typeof filterUserFn === 'function' ? filterUserFn(u || primaryUser) : true;
  const assetTxs = (state.assetTransactions || []).slice();
  const depAcquires = assetTxs.filter(tx =>
    (tx.action || 'acquire') === 'acquire' && /예금|적금|예적금|청약/.test(String(tx.category || ''))
  );
  const depDisposes = assetTxs.filter(tx =>
    (tx.action || 'acquire') === 'dispose' && /예금|적금|예적금|청약/.test(String(tx.category || ''))
  );
  const payouts = [];

  // 1) Manual deposit dispose -> 원금 + 최종 세후이자
  depDisposes.forEach(tx => {
    if (!tx.date || tx.date > cutoffIso || !passUser(tx.owner)) return;
    const pBank = (tx.payoutBank || '').trim();
    const pAcct = (tx.payoutAccount || '').trim();
    if (!pBank || !pAcct) return;
    const principal = Math.max(0, Number(tx.amount) || 0);
    const finInt = Math.max(0, Number(tx.finalInterest) || 0);
    const totalAmt = Math.round(principal + finInt);
    if (!(totalAmt > 0)) return;
    payouts.push({
      date: tx.date,
      createdAt: Number(tx.createdAt) || 0,
      bank: pBank,
      account: pAcct,
      amount: totalAmt,
      principal,
      interest: finInt,
      kind: 'deposit_payout',
      label: `${tx.isEarlyCancel ? '예적금 중도해지 입금' : '예적금 만기해지 입금'} (${tx.itemName || tx.account || tx.category})`
    });
  });

  // 2) Auto maturity (endDate <= cutoffIso and not manually disposed) -> 원금 + 만기 세후이자
  const depContractState = computeDepositContractsAsOf(cutoffIso, filterUserFn, { capInstallmentToCutoff: false });
  depAcquires.forEach(tx => {
    if (!tx.endDate || tx.endDate > cutoffIso || !passUser(tx.owner)) return;
    const pBank = (tx.payoutBank || '').trim();
    const pAcct = (tx.payoutAccount || '').trim();
    if (!pBank || !pAcct) return;
    const isManuallyDisposed = depContractState.manuallyDisposedIds.has(tx.id);
    if (isManuallyDisposed) return;

    const dType = tx.depositType || (/적금/.test(String(tx.account || tx.itemName || '')) ? 'installment' : 'deposit');
    let effPrincipal = Math.max(0, Number(tx.amount) || 0);
    if (dType === 'installment') {
      const mAmt = Number(tx.monthlyAmount) || Number(tx.amount) || 0;
      const rounds = Array.isArray(tx.paidRounds) ? tx.paidRounds.length : calcInstallmentRoundsCount(tx.date, tx.endDate);
      effPrincipal = mAmt * Math.max(1, rounds);
    }
    const calc = calcDepositAfterTaxInterest({
      amount: effPrincipal,
      rate: tx.rate,
      startDate: tx.date,
      endDate: tx.endDate,
      depositType: dType,
      taxType: tx.taxType || 'normal'
    });
    const totalAmt = Math.round(effPrincipal + (Number(calc.net) || 0));
    if (!(totalAmt > 0)) return;
    payouts.push({
      date: tx.endDate,
      createdAt: (Number(tx.createdAt) || 0) + 1,
      bank: pBank,
      account: pAcct,
      amount: totalAmt,
      principal: effPrincipal,
      interest: Number(calc.net) || 0,
      kind: 'deposit_payout',
      label: `예적금 만기입금 (${tx.itemName || tx.account || tx.category})`
    });
  });

  return payouts;
}

/* ================= INSTALLMENT ROUND & LOAN SCHEDULE CASHFLOW ENGINE (v37.28) ================= */
function getInstallmentTotalRounds(tx) {
  if (!tx) return 12;
  if (Number(tx.totalRounds) > 0) return Math.round(Number(tx.totalRounds));
  const sDt = String(tx.date || '').trim();
  const eDt = String(tx.endDate || '').trim();
  if (sDt && eDt && eDt > sDt) {
    return calcInstallmentRoundsCount(sDt, eDt);
  }
  return 12;
}

function getInstallmentRoundDate(tx, roundIdx) {
  const r = Math.max(1, Math.round(Number(roundIdx) || 1));
  if (tx && tx.roundDates && typeof tx.roundDates === 'object' && tx.roundDates[r]) {
    return String(tx.roundDates[r]).trim();
  }
  const sDt = String(tx && tx.date || '').trim();
  if (!sDt) return '';
  if (typeof addMonthsToIso === 'function') return addMonthsToIso(sDt, r - 1);
  const [sy, sm, sd] = sDt.split('-').map(Number);
  if (!sy || !sm || !sd) return sDt;
  const tot = (sy * 12 + (sm - 1)) + (r - 1);
  const ny = Math.floor(tot / 12);
  const nm = (tot % 12) + 1;
  const maxD = new Date(ny, nm, 0).getDate();
  return `${ny}-${pad2(nm)}-${pad2(Math.min(sd, maxD))}`;
}

function collectDepositAndInstallmentCashOutflowsAsOf(cutoffIso, filterUserFn = null) {
  const primaryUser = (state.users && state.users[0] && state.users[0].name) || '본인';
  const passUser = (u) => typeof filterUserFn === 'function' ? filterUserFn(u || primaryUser) : true;
  const outflows = [];

  (state.assetTransactions || []).forEach(tx => {
    if (!tx || (tx.action || 'acquire') !== 'acquire' || !passUser(tx.owner)) return;
    if (!/예금|적금|예적금|청약/.test(String(tx.category || ''))) return;
    const fBank = String(tx.fundingBank || (tx.fundingAcctKey ? tx.fundingAcctKey.split('|')[0] : '') || '').trim();
    const fAcct = String(tx.fundingAccount || (tx.fundingAcctKey ? tx.fundingAcctKey.split('|')[1] : '') || '').trim();
    if (!fBank || !fAcct) return;

    const depLabel = `${tx.bank || ''} ${tx.account || tx.itemName || '예적금'}`.trim();
    const isInst = tx.depositType === 'installment' || /적금/.test(String(tx.account || tx.itemName || ''));
    const baseCreatedAt = Number(tx.createdAt) || 0;

    if (isInst) {
      const mAmt = Math.round(Number(tx.monthlyAmount) || Number(tx.amount) || 0);
      if (!(mAmt > 0)) return;
      const totalR = getInstallmentTotalRounds(tx);
      const paidArr = Array.isArray(tx.paidRounds)
        ? [...new Set(tx.paidRounds.map(Number).filter(r => Number.isFinite(r) && r >= 1 && r <= totalR))].sort((a, b) => a - b)
        : [];
      paidArr.forEach(r => {
        const rDate = getInstallmentRoundDate(tx, r);
        if (!rDate || (cutoffIso && rDate > cutoffIso)) return;
        const rCreatedAt = (tx.roundPaidAt && Number(tx.roundPaidAt[r]) > 0)
          ? Number(tx.roundPaidAt[r])
          : (baseCreatedAt + r);
        outflows.push({
          id: `dep_inst_${tx.id}_r${r}`,
          date: rDate,
          createdAt: rCreatedAt,
          bank: fBank,
          account: fAcct,
          amount: mAmt,
          kind: 'installment_pay',
          label: `적금 납입 (${r}/${totalR}회차 · ${depLabel})`
        });
      });
    } else {
      const dt = String(tx.date || '').trim();
      const amt = Math.round(Number(tx.amount) || 0);
      if (!dt || !(amt > 0) || (cutoffIso && dt > cutoffIso)) return;
      outflows.push({
        id: `dep_start_${tx.id}`,
        date: dt,
        createdAt: baseCreatedAt,
        bank: fBank,
        account: fAcct,
        amount: amt,
        kind: 'deposit_start',
        label: `예금 가입 출금 (${depLabel})`
      });
    }
  });

  return outflows;
}

function toggleInstallmentRoundPaid(assetTxId, roundIdx, options = {}) {
  const tx = (state.assetTransactions || []).find(t => t && t.id === assetTxId);
  if (!tx) return { ok: false, error: '적금 거래를 찾을 수 없습니다.' };
  const r = Math.max(1, Math.round(Number(roundIdx) || 1));
  const totalR = getInstallmentTotalRounds(tx);
  if (r > totalR) return { ok: false, error: `총 회차(${totalR}회)를 초과했습니다.` };

  if (!Array.isArray(tx.paidRounds)) tx.paidRounds = [];
  if (!tx.roundDates || typeof tx.roundDates !== 'object') tx.roundDates = {};
  if (!tx.roundPaidAt || typeof tx.roundPaidAt !== 'object') tx.roundPaidAt = {};

  if (options && options.fundingBank && options.fundingAccount) {
    tx.fundingBank = String(options.fundingBank).trim();
    tx.fundingAccount = String(options.fundingAccount).trim();
    tx.fundingAcctKey = `${tx.fundingBank}|${tx.fundingAccount}`;
  }

  const curSet = new Set(tx.paidRounds.map(Number).filter(n => Number.isFinite(n) && n >= 1));
  const wantPaid = options && typeof options.forcePaid === 'boolean' ? options.forcePaid : !curSet.has(r);
  const payDate = (options && options.payDate) ? String(options.payDate).trim() : getInstallmentRoundDate(tx, r);

  if (wantPaid) {
    curSet.add(r);
    if (payDate) tx.roundDates[r] = payDate;
    tx.roundPaidAt[r] = Date.now();
  } else {
    curSet.delete(r);
    delete tx.roundDates[r];
    delete tx.roundPaidAt[r];
  }
  tx.paidRounds = [...curSet].sort((a, b) => a - b);
  tx.totalRounds = totalR;
  if (!(Number(tx.monthlyAmount) > 0)) tx.monthlyAmount = Math.round(Number(tx.amount) || 0);

  recomputeAllDerivedLedgers();
  saveState();
  return {
    ok: true,
    isPaid: wantPaid,
    roundIdx: r,
    totalRounds: totalR,
    payDate,
    amount: Math.round(Number(tx.monthlyAmount) || Number(tx.amount) || 0),
    fundingBank: String(tx.fundingBank || '').trim(),
    fundingAccount: String(tx.fundingAccount || '').trim()
  };
}

function getStrictLinkedRepaysForLoan(loanTx, allDebtTxs) {
  if (!loanTx) return [];
  return (allDebtTxs || []).filter(r => {
    if (!r || (r.action || 'start') !== 'repay') return false;
    if (r.targetDebtId) return r.targetDebtId === loanTx.id;
    // Legacy fallback: only match if NO targetDebtId AND no other start loan shares exact same bank+account+category
    if (r.category !== loanTx.category || r.bank !== loanTx.bank || r.account !== loanTx.account) return false;
    if ((r.startDate || '') < (loanTx.startDate || '')) return false;
    const sameCount = (allDebtTxs || []).filter(x =>
      x && (x.action || 'start') === 'start' &&
      x.category === loanTx.category && x.bank === loanTx.bank && x.account === loanTx.account
    ).length;
    return sameCount <= 1;
  });
}

/* ================= BULLET LOAN DAILY ACTUAL-DAY INTEREST ENGINE (v37.33) ================= */
function calcDailyLoanInterestBetween(startIso, endIso, balance, annualRatePct) {
  const bal = Math.max(0, Number(balance) || 0);
  const ratePct = Math.max(0, Number(annualRatePct) || 0);
  if (!(bal > 0) || !(ratePct > 0) || !startIso || !endIso || endIso <= startIso) {
    return { days: 0, interest: 0 };
  }
  const sDay = isoToUtcDayNum(startIso);
  const eDay = isoToUtcDayNum(endIso);
  if (!Number.isFinite(sDay) || !Number.isFinite(eDay) || eDay <= sDay) {
    return { days: 0, interest: 0 };
  }
  let raw = 0;
  for (let d = sDay; d < eDay; d++) {
    const dp = utcDayNumToDateParts(d);
    const yearDays = isLeapYearNum(dp.y) ? 366 : 365;
    raw += bal * (ratePct / 100) / yearDays;
  }
  return { days: eDay - sDay, interest: Math.round(raw) };
}

function getBulletLoanMonthInterestInfo(loanTx, targetY, targetM, allDebtTxs = null, strictRepays = null) {
  const empty = {
    active: false, payDay: 14, payDate: '', remBalBefore: 0, rate: 0,
    effEnd: '', effEndYM: '', isMaturityMonth: false,
    hasRegular: false, regularDate: '', regularFrom: '', regularDays: 0, regularInterest: 0,
    hasStub: false, stubDate: '', stubFrom: '', stubDays: 0, stubInterest: 0,
    totalDays: 0, totalInterest: 0
  };
  if (!loanTx || (loanTx.action || 'start') !== 'start' || loanTx.category === '임대보증금' || !loanTx.startDate) {
    return empty;
  }
  if ((loanTx.repayType || 'bullet') !== 'bullet') return empty;

  const txs = allDebtTxs || state.debtTransactions || [];
  const targetYM = ymKey(targetY, targetM);
  const startIso = String(loanTx.startDate).trim();
  const startYM = startIso.slice(0, 7);
  if (targetYM < startYM) return empty;

  const maxD = typeof daysInMonth === 'function' ? daysInMonth(targetY, targetM) : new Date(targetY, targetM, 0).getDate();
  const moEndIso = `${targetYM}-${pad2(maxD)}`;
  const effTerms = typeof resolveLoanEffectiveTermsAsOf === 'function'
    ? resolveLoanEffectiveTermsAsOf(loanTx, txs, moEndIso)
    : { rate: Number(loanTx.rate) || 0, endDate: loanTx.endDate || '', isClosed: false };
  if (effTerms.isClosed) return empty;

  const effEnd = String(effTerms.endDate || loanTx.endDate || '').trim();
  const effEndYM = effEnd ? effEnd.slice(0, 7) : '';
  if (effEndYM && targetYM > effEndYM) return empty;

  const effRate = effTerms.rate > 0 ? effTerms.rate : (Number(loanTx.rate) || 0);
  const origAmt = Math.max(0, Number(loanTx.amount) || 0);
  if (!(origAmt > 0) || !(effRate > 0)) return empty;

  const repays = strictRepays || (typeof getStrictLinkedRepaysForLoan === 'function'
    ? getStrictLinkedRepaysForLoan(loanTx, txs)
    : getLinkedRepaysForLoan(loanTx, txs));
  const manualRepaidBefore = repays
    .filter(r => r && (r.action || 'start') === 'repay' && String(r.startDate || '').slice(0, 7) < targetYM)
    .reduce((s, r) => s + (Number(r.amount) || 0), 0);
  const remBalBefore = Math.max(0, origAmt - manualRepaidBefore);
  if (!(remBalBefore > 0)) return empty;

  const rawPayDay = Number(loanTx.payDay) || Number(startIso.slice(8, 10)) || 14;
  const payDay = Math.max(1, Math.min(maxD, rawPayDay));
  const payDate = `${targetYM}-${pad2(payDay)}`;

  const prevMo = shiftYM(targetY, targetM, -1);
  const prevMaxD = typeof daysInMonth === 'function' ? daysInMonth(prevMo.y, prevMo.m) : new Date(prevMo.y, prevMo.m, 0).getDate();
  const prevPayDay = Math.max(1, Math.min(prevMaxD, rawPayDay));
  const prevPayDate = `${ymKey(prevMo.y, prevMo.m)}-${pad2(prevPayDay)}`;
  const prevAnchor = prevPayDate < startIso ? startIso : prevPayDate;

  // Regular monthly interest payment (후취: 전월 납입일/실행일 ~ 당월 납입일, 실행월·만기일 초과 제외)
  let hasRegular = false, regularDate = '', regularFrom = '', regularDays = 0, regularInterest = 0;
  if (payDate > startIso && (!effEnd || payDate <= effEnd)) {
    const calc = calcDailyLoanInterestBetween(prevAnchor, payDate, remBalBefore, effRate);
    if (calc.interest > 0 || calc.days > 0) {
      hasRegular = true;
      regularDate = payDate;
      regularFrom = prevAnchor;
      regularDays = calc.days;
      regularInterest = calc.interest;
    }
  }

  // Final maturity stub interest (만기월: 직전 이자납입일/실행일 ~ 만기일)
  const isMaturityMonth = !!(effEndYM && targetYM === effEndYM);
  let hasStub = false, stubDate = '', stubFrom = '', stubDays = 0, stubInterest = 0;
  if (isMaturityMonth && effEnd) {
    const anchorForStub = hasRegular ? regularDate : prevAnchor;
    if (effEnd > anchorForStub) {
      const calcStub = calcDailyLoanInterestBetween(anchorForStub, effEnd, remBalBefore, effRate);
      if (calcStub.interest > 0 || calcStub.days > 0) {
        hasStub = true;
        stubDate = effEnd;
        stubFrom = anchorForStub;
        stubDays = calcStub.days;
        stubInterest = calcStub.interest;
      }
    }
  }

  return {
    active: hasRegular || hasStub,
    payDay,
    payDate,
    remBalBefore: Math.round(remBalBefore),
    rate: effRate,
    effEnd,
    effEndYM,
    isMaturityMonth,
    hasRegular,
    regularDate,
    regularFrom,
    regularDays,
    regularInterest,
    hasStub,
    stubDate,
    stubFrom,
    stubDays,
    stubInterest,
    totalDays: regularDays + stubDays,
    totalInterest: regularInterest + stubInterest
  };
}

function getLoanScheduledPaymentForMonth(loanTx, targetY, targetM, allDebtTxs = null) {
  const empty = {
    hasPayment: false, repayType: (loanTx && loanTx.repayType) || 'bullet',
    payDay: 14, payDate: '', targetYM: ymKey(targetY, targetM),
    principal: 0, interest: 0, total: 0,
    remBalBefore: 0, remBalAfter: 0, totalMonths: 0, elapsed: 0, rate: 0,
    isPaid: false, paidTx: null, isMaturityMonth: false, isSeparateOnly: false, autoSyncCash: false
  };
  if (!loanTx || (loanTx.action || 'start') !== 'start' || loanTx.category === '임대보증금' || !loanTx.startDate) {
    return empty;
  }
  const txs = allDebtTxs || state.debtTransactions || [];
  const targetYM = ymKey(targetY, targetM);
  const maxD = typeof daysInMonth === 'function' ? daysInMonth(targetY, targetM) : new Date(targetY, targetM, 0).getDate();
  const moEndIso = `${targetYM}-${pad2(maxD)}`;
  const startYM = loanTx.startDate.slice(0, 7);
  if (targetYM < startYM) return empty;

  const rType = loanTx.repayType || 'bullet';
  const effTerms = typeof resolveLoanEffectiveTermsAsOf === 'function'
    ? resolveLoanEffectiveTermsAsOf(loanTx, txs, moEndIso)
    : { rate: Number(loanTx.rate) || 0, endDate: loanTx.endDate || '', isClosed: false };
  if (effTerms.isClosed) return empty;

  const effEnd = effTerms.endDate || loanTx.endDate || '';
  const effEndYM = effEnd ? effEnd.slice(0, 7) : '';
  if (effEndYM && targetYM > effEndYM) return empty;

  const effRate = effTerms.rate > 0 ? effTerms.rate : (Number(loanTx.rate) || 0);
  const rawPayDay = rType === 'credit_line'
    ? (Number(loanTx.interestDay) || Number(loanTx.payDay) || 25)
    : (Number(loanTx.payDay) || Number(loanTx.startDate.slice(8, 10)) || 14);
  const payDay = Math.max(1, Math.min(maxD, rawPayDay));
  const payDate = `${targetYM}-${pad2(payDay)}`;

  // Check explicit paid tx for this scheduled month
  const schedKey = `${loanTx.id}|${targetYM}`;
  const strictRepays = getStrictLinkedRepaysForLoan(loanTx, txs);
  const paidTx = strictRepays.find(r =>
    r.sourceSchedKey === schedKey ||
    (r.schedYM === targetYM && r.targetDebtId === loanTx.id) ||
    (!r.sourceSchedKey && String(r.startDate || '').startsWith(targetYM) && r.repayMode === 'scheduled')
  ) || strictRepays.find(r => String(r.startDate || '').startsWith(targetYM)) || null;

  // Handle credit_line (한도대출): only monthly cash outflow when interestMode === 'separate'
  if (rType === 'credit_line') {
    if (loanTx.interestMode !== 'separate') return { ...empty, repayType: 'credit_line', payDay, payDate, rate: effRate };
    const sim = typeof simulateCreditLine === 'function' ? simulateCreditLine(loanTx, txs, moEndIso) : null;
    if (!sim || sim.isClosed) return empty;
    const intAmt = Math.round(Number(sim.interestByYM && sim.interestByYM[targetYM]) || 0);
    if (!(intAmt > 0) && !paidTx) return { ...empty, repayType: 'credit_line', payDay, payDate, rate: sim.rate };
    return {
      hasPayment: true, repayType: 'credit_line', payDay, payDate, targetYM,
      principal: 0, interest: intAmt, total: intAmt,
      remBalBefore: sim.balance, remBalAfter: sim.balance, totalMonths: 0, elapsed: 0, rate: sim.rate,
      isPaid: !!paidTx, paidTx, isMaturityMonth: effEndYM === targetYM,
      isSeparateOnly: true, autoSyncCash: !!(loanTx.autoSyncCash && loanTx.payBank && loanTx.payAccount)
    };
  }

  // Bullet (만기일시): 실제 일수(초일산입·말일불산입) 기준 정기 이자 + 만기 잔여 일할이자 분리 산출 (v37.33)
  if (rType === 'bullet') {
    const bInfo = getBulletLoanMonthInterestInfo(loanTx, targetY, targetM, txs, strictRepays);
    if (!bInfo.hasRegular && !paidTx) {
      return {
        ...empty,
        repayType: 'bullet',
        payDay: bInfo.payDay || payDay,
        payDate: bInfo.payDate || payDate,
        remBalBefore: bInfo.remBalBefore,
        remBalAfter: bInfo.remBalBefore,
        rate: bInfo.rate || effRate,
        isMaturityMonth: bInfo.isMaturityMonth,
        hasStub: bInfo.hasStub,
        stubDate: bInfo.stubDate,
        stubFrom: bInfo.stubFrom,
        stubDays: bInfo.stubDays,
        stubInterest: bInfo.stubInterest,
        autoSyncCash: !!(loanTx.autoSyncCash && loanTx.payBank && loanTx.payAccount)
      };
    }
    const regInt = bInfo.hasRegular ? bInfo.regularInterest : Math.round((bInfo.remBalBefore || Number(loanTx.amount) || 0) * ((effRate / 100) / 12));
    return {
      hasPayment: true,
      repayType: 'bullet',
      payDay: bInfo.payDay || payDay,
      payDate: bInfo.regularDate || payDate,
      fromDate: bInfo.regularFrom || '',
      days: bInfo.regularDays || 0,
      targetYM,
      principal: 0,
      interest: regInt,
      total: regInt,
      remBalBefore: bInfo.remBalBefore,
      remBalAfter: bInfo.remBalBefore,
      totalMonths: effEndYM
        ? Math.max(1, (Number(effEndYM.slice(0, 4)) - Number(loanTx.startDate.slice(0, 4))) * 12 + (Number(effEndYM.slice(5, 7)) - Number(loanTx.startDate.slice(5, 7))))
        : 12,
      elapsed: (targetY - Number(loanTx.startDate.slice(0, 4))) * 12 + (targetM - Number(loanTx.startDate.slice(5, 7))),
      rate: bInfo.rate || effRate,
      isPaid: !!paidTx,
      paidTx,
      isMaturityMonth: bInfo.isMaturityMonth,
      hasStub: bInfo.hasStub,
      stubDate: bInfo.stubDate,
      stubFrom: bInfo.stubFrom,
      stubDays: bInfo.stubDays,
      stubInterest: bInfo.stubInterest,
      isSeparateOnly: false,
      autoSyncCash: !!(loanTx.autoSyncCash && loanTx.payBank && loanTx.payAccount)
    };
  }

  // Skip same-day start month (first installment typically next month unless explicitly after start)
  if (payDate <= loanTx.startDate) {
    if (!paidTx) return { ...empty, repayType: rType, payDay, payDate, rate: effRate, isMaturityMonth: effEndYM === targetYM };
  }

  const origAmt = Math.max(0, Number(loanTx.amount) || 0);
  if (!(origAmt > 0)) return empty;

  const repaysBefore = strictRepays.filter(r => r !== paidTx && String(r.startDate || '').slice(0, 7) < targetYM);
  const manualRepaidBefore = repaysBefore.reduce((s, r) => s + (Number(r.amount) || 0), 0);

  const [sy, sm] = loanTx.startDate.split('-').map(Number);
  const totalMonths = effEndYM
    ? Math.max(1, (Number(effEndYM.slice(0, 4)) - sy) * 12 + (Number(effEndYM.slice(5, 7)) - sm))
    : 12;
  const elapsed = (targetY - sy) * 12 + (targetM - sm); // 1-indexed payment occurs at elapsed >= 1 (or 0 if payDate > startDate)
  const rMon = (effRate / 100) / 12;

  let remBalBefore = Math.max(0, origAmt - manualRepaidBefore);
  // Adjust for scheduled amortization prior to targetYM when not fully captured by explicit repays
  if (rType === 'equal' || rType === 'principal') {
    const prevMo = shiftYM(targetY, targetM, -1);
    const prevElapsed = Math.max(0, (prevMo.y - sy) * 12 + (prevMo.m - sm));
    if (prevElapsed > 0) {
      let schedPrevBal = origAmt;
      if (rType === 'principal') {
        schedPrevBal = Math.max(0, Math.round(origAmt * (1 - prevElapsed / totalMonths)));
      } else if (rMon > 0) {
        const powN = Math.pow(1 + rMon, totalMonths);
        const powK = Math.pow(1 + rMon, prevElapsed);
        schedPrevBal = powN > 1 ? Math.max(0, Math.round(origAmt * (powN - powK) / (powN - 1))) : 0;
      } else {
        schedPrevBal = Math.max(0, Math.round(origAmt * (1 - prevElapsed / totalMonths)));
      }
      remBalBefore = Math.min(remBalBefore, schedPrevBal);
    }
  }
  if (remBalBefore <= 0 && !paidTx) return empty;

  let principal = 0;
  let interest = rMon > 0 ? Math.round(remBalBefore * rMon) : 0;
  const isFinal = effEndYM ? (targetYM === effEndYM) : false;

  if (rType === 'equal') {
    let pmt = 0;
    if (rMon > 0) {
      const powN = Math.pow(1 + rMon, totalMonths);
      pmt = Math.round(origAmt * (rMon * powN) / (powN - 1));
    } else {
      pmt = Math.round(origAmt / totalMonths);
    }
    principal = isFinal ? remBalBefore : Math.min(remBalBefore, Math.max(0, pmt - interest));
  } else if (rType === 'principal') {
    const basePrin = Math.round(origAmt / totalMonths);
    principal = isFinal ? remBalBefore : Math.min(remBalBefore, basePrin);
  } else {
    // bullet: monthly interest only (maturity principal handled separately)
    principal = 0;
  }

  const total = principal + interest;
  if (!(total > 0) && !paidTx) return empty;

  return {
    hasPayment: true,
    repayType: rType,
    payDay,
    payDate,
    targetYM,
    principal: Math.round(principal),
    interest: Math.round(interest),
    total: Math.round(total),
    remBalBefore: Math.round(remBalBefore),
    remBalAfter: Math.max(0, Math.round(remBalBefore - principal)),
    totalMonths,
    elapsed,
    rate: effRate,
    isPaid: !!paidTx,
    paidTx,
    isMaturityMonth: isFinal,
    isSeparateOnly: false,
    autoSyncCash: !!(loanTx.autoSyncCash && loanTx.payBank && loanTx.payAccount)
  };
}

function collectLoanCashFlowsAsOf(cutoffIso, filterUserFn = null) {
  const primaryUser = (state.users && state.users[0] && state.users[0].name) || '본인';
  const passUser = (u) => typeof filterUserFn === 'function' ? filterUserFn(u || primaryUser) : true;
  const allTxs = state.debtTransactions || [];
  const flows = [];

  allTxs.forEach(tx => {
    if (!tx || tx.category === '임대보증금' || !passUser(tx.debtor)) return;
    const act = tx.action || 'start';
    const dt = String(tx.startDate || '').trim();
    const baseCreatedAt = Number(tx.createdAt) || 0;

    if (act === 'repay') {
      const pBank = String(tx.payBank || '').trim();
      const pAcct = String(tx.payAccount || '').trim();
      if (!pBank || !pAcct || !dt || (cutoffIso && dt > cutoffIso)) return;
      const prin = Math.max(0, Math.round(Number(tx.amount) || 0));
      const intPaid = Math.max(0, Math.round(Number(tx.interestPaid) || 0));
      const totOut = prin + intPaid;
      if (!(totOut > 0)) return;
      const partTxt = intPaid > 0 ? ` · 원금 ${fmtCompact(prin)} + 이자 ${fmtCompact(intPaid)}` : '';
      flows.push({
        id: `loan_rep_${tx.id}`,
        date: dt,
        createdAt: baseCreatedAt,
        bank: pBank,
        account: pAcct,
        delta: -totOut,
        kind: 'debt_repay',
        label: `대출상환 (${tx.bank || ''} ${tx.account || tx.category}${partTxt})`.trim()
      });
      return;
    }

    if (act === 'draw') {
      const pBank = String(tx.payBank || '').trim();
      const pAcct = String(tx.payAccount || '').trim();
      const amt = Math.max(0, Math.round(Number(tx.amount) || 0));
      if (!pBank || !pAcct || !(amt > 0) || !dt || (cutoffIso && dt > cutoffIso)) return;
      flows.push({
        id: `loan_draw_${tx.id}`,
        date: dt,
        createdAt: baseCreatedAt,
        bank: pBank,
        account: pAcct,
        delta: amt,
        kind: 'debt_draw',
        label: `한도대출 인출입금 (${tx.bank || ''} ${tx.account || tx.category})`.trim()
      });
      return;
    }

    if (act !== 'start') return;

    // 1) Optional disbursement inflow on loan start
    const dBank = String(tx.disburseBank || '').trim();
    const dAcct = String(tx.disburseAccount || '').trim();
    const amt = Math.max(0, Math.round(Number(tx.amount) || 0));
    if (dBank && dAcct && amt > 0 && dt && (!cutoffIso || dt <= cutoffIso)) {
      flows.push({
        id: `loan_disb_${tx.id}`,
        date: dt,
        createdAt: baseCreatedAt,
        bank: dBank,
        account: dAcct,
        delta: amt,
        kind: 'debt_disburse',
        label: `대출 실행입금 (${tx.bank || ''} ${tx.account || tx.category})`.trim()
      });
    }

    // 2) Auto-synced scheduled monthly payments (ONLY when autoSyncCash === true and payBank/payAccount linked)
    if (!tx.autoSyncCash || !tx.payBank || !tx.payAccount || !dt) return;
    const pBank = String(tx.payBank).trim();
    const pAcct = String(tx.payAccount).trim();
    const effTerms = typeof resolveLoanEffectiveTermsAsOf === 'function'
      ? resolveLoanEffectiveTermsAsOf(tx, allTxs, cutoffIso || '9999-12-31')
      : { endDate: tx.endDate || '' };
    const stopIso = (effTerms.endDate && cutoffIso && effTerms.endDate < cutoffIso) ? effTerms.endDate : (cutoffIso || effTerms.endDate || dt);
    if (!stopIso || stopIso < dt) return;

    let [cy, cm] = dt.split('-').map(Number);
    const [ey, em] = stopIso.split('-').map(Number);
    let guard = 0;
    while ((cy < ey || (cy === ey && cm <= em)) && guard < 480) {
      const sched = getLoanScheduledPaymentForMonth(tx, cy, cm, allTxs);
      if (sched.hasPayment && !sched.isPaid && sched.total > 0 && (!cutoffIso || sched.payDate <= cutoffIso)) {
        const partTxt = (sched.principal > 0 && sched.interest > 0)
          ? ` (원금 ${fmtCompact(sched.principal)} + 이자 ${fmtCompact(sched.interest)})`
          : (sched.interest > 0 ? ' (이자)' : '');
        flows.push({
          id: `loan_auto_${tx.id}_${sched.targetYM}`,
          date: sched.payDate,
          createdAt: baseCreatedAt + guard + 1,
          bank: pBank,
          account: pAcct,
          delta: -sched.total,
          kind: 'debt_auto_pmt',
          label: `대출 자동상환 (${tx.bank || ''} ${tx.account || tx.category})${partTxt}`.trim()
        });
      }
      cm += 1;
      if (cm > 12) { cm = 1; cy += 1; }
      guard += 1;
    }
  });

  return flows;
}

function confirmLoanScheduledPayment(loanId, targetYM, options = {}) {
  const allTxs = state.debtTransactions || [];
  const loanTx = allTxs.find(t => t && t.id === loanId && (t.action || 'start') === 'start');
  if (!loanTx) return { ok: false, error: '대상 대출을 찾을 수 없습니다.' };
  const [yy, mm] = String(targetYM || '').split('-').map(Number);
  if (!yy || !mm) return { ok: false, error: '대상 연월이 올바르지 않습니다.' };

  const sched = getLoanScheduledPaymentForMonth(loanTx, yy, mm, allTxs);
  if (!sched.hasPayment) return { ok: false, error: '해당 월 예정 납입액이 없습니다.' };
  if (sched.isPaid) return { ok: false, error: '이미 납입 확인된 회차입니다.' };

  const pBank = String((options && options.payBank) !== undefined ? options.payBank : (loanTx.payBank || '')).trim();
  const pAcct = String((options && options.payAccount) !== undefined ? options.payAccount : (loanTx.payAccount || '')).trim();
  const payDate = String((options && options.payDate) || sched.payDate || getTodayISO()).trim();

  if (options && options.updateLoanAcct && pBank && pAcct) {
    loanTx.payBank = pBank;
    loanTx.payAccount = pAcct;
  }

  const schedKey = `${loanId}|${sched.targetYM}`;
  const kindLbl = sched.repayType === 'equal' ? '원리금균등' : (sched.repayType === 'principal' ? '원금균등' : (sched.repayType === 'credit_line' ? '한도대출 이자' : '만기일시 이자'));
  const detailTxt = sched.principal > 0
    ? `원금 ${fmtNum(sched.principal)} + 이자 ${fmtNum(sched.interest)}원`
    : `이자 ${fmtNum(sched.interest)}원`;

  const repTx = {
    id: `dtx_sch_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    action: 'repay',
    adjustMode: '',
    startDate: payDate,
    endDate: '',
    debtor: loanTx.debtor || (state.users && state.users[0] && state.users[0].name) || '본인',
    creditor: loanTx.creditor || '',
    category: loanTx.category || '일반대출',
    propertyName: loanTx.propertyName || '',
    bank: loanTx.bank || '',
    account: loanTx.account || '',
    amount: sched.principal,
    interestPaid: sched.interest,
    rate: sched.rate,
    repayType: '',
    creditLimit: 0,
    interestDay: 0,
    interestMode: '',
    loanKind: '',
    collateralType: '',
    collateralAsset: '',
    targetDebtId: loanTx.id,
    repayMode: 'scheduled',
    sourceSchedKey: schedKey,
    schedYM: sched.targetYM,
    payBank: pBank,
    payAccount: pAcct,
    memo: `[정기납입 ${sched.targetYM}] ${kindLbl} (${detailTxt})`,
    createdAt: Date.now()
  };

  if (!Array.isArray(state.debtTransactions)) state.debtTransactions = [];
  state.debtTransactions.push(repTx);
  recomputeAllDerivedLedgers();
  saveState();
  return {
    ok: true,
    tx: repTx,
    principal: sched.principal,
    interest: sched.interest,
    total: sched.total,
    payBank: pBank,
    payAccount: pAcct
  };
}

function undoLoanScheduledPayment(loanId, targetYM) {
  const schedKey = `${loanId}|${targetYM}`;
  const before = (state.debtTransactions || []).length;
  state.debtTransactions = (state.debtTransactions || []).filter(t =>
    !(t && t.action === 'repay' && (t.sourceSchedKey === schedKey || (t.targetDebtId === loanId && t.schedYM === targetYM)))
  );
  if (state.debtTransactions.length === before) return false;
  recomputeAllDerivedLedgers();
  saveState();
  return true;
}

function recomputeDepositMaturityAndInterest() {
  const cutoffIso = getActiveCutoffDateISO();
  const autoInterests = [];

  const assetTxs = (state.assetTransactions || []).slice();
  const depAcquires = assetTxs.filter(tx =>
    (tx.action || 'acquire') === 'acquire' && /예금|적금|예적금|청약/.test(String(tx.category || ''))
  );
  const depDisposes = assetTxs.filter(tx =>
    (tx.action || 'acquire') === 'dispose' && /예금|적금|예적금|청약/.test(String(tx.category || ''))
  );

  // 1) Manual early cancel / manual dispose with finalInterest (date <= cutoffIso) -> add to 금융소득
  depDisposes.forEach(tx => {
    const fi = Number(tx.finalInterest) || 0;
    if (fi > 0 && tx.date && tx.date <= cutoffIso) {
      const matchedAcq = depAcquires.find(a =>
        (tx.targetAssetTxId && a.id === tx.targetAssetTxId) ||
        (a.bank === tx.bank && a.account === tx.account && (a.itemName || a.category) === (tx.itemName || tx.category))
      );
      const tType = tx.taxType || (matchedAcq && matchedAcq.taxType) || 'normal';
      const _trM = getEffectiveTaxRates();
      const tRate = tType === 'exempt' ? 0 : (tType === 'low' ? (_trM.lowDepositTaxPct / 100) : (_trM.domDividendTaxPct / 100));
      autoInterests.push({
        id: `dint_man_${tx.id}`,
        date: tx.date,
        user: tx.owner || '본인',
        cat1: '금융소득',
        cat2: '예적금 이자',
        amount: fi,
        grossAmount: tRate < 1 ? Math.round(fi / (1 - tRate)) : fi,
        taxType: tType,
        memo: `${tx.itemName || tx.category} ${tx.isEarlyCancel ? '중도해지' : '만기해지'} 이자`
      });
    }
  });

  // 2) Auto maturity for deposits whose endDate <= cutoffIso and not manually disposed
  const depContractState = computeDepositContractsAsOf(cutoffIso, null, { capInstallmentToCutoff: false });
  depAcquires.forEach(tx => {
    if (!tx.endDate || tx.endDate > cutoffIso) return;
    const isManuallyDisposed = depContractState.manuallyDisposedIds.has(tx.id);
    if (isManuallyDisposed) return;

    const dType = tx.depositType || (/적금/.test(String(tx.account || tx.itemName || '')) ? 'installment' : 'deposit');
    let effPrincipal = Number(tx.amount) || 0;
    if (dType === 'installment') {
      const mAmt = Number(tx.monthlyAmount) || Number(tx.amount) || 0;
      const rounds = Array.isArray(tx.paidRounds) ? tx.paidRounds.length : calcInstallmentRoundsCount(tx.date, tx.endDate);
      effPrincipal = mAmt * Math.max(1, rounds);
    }
    const calc = calcDepositAfterTaxInterest({
      amount: effPrincipal,
      rate: tx.rate,
      startDate: tx.date,
      endDate: tx.endDate,
      depositType: dType,
      taxType: tx.taxType || 'normal'
    });

    if (calc.net > 0) {
      autoInterests.push({
        id: `dint_mat_${tx.id}`,
        date: tx.endDate,
        user: tx.owner || '본인',
        cat1: '금융소득',
        cat2: '예적금 이자',
        amount: calc.net,
        grossAmount: calc.gross,
        taxType: tx.taxType || 'normal',
        isAutoMaturity: true,
        memo: `${tx.itemName || tx.account || tx.category} 만기상환 세후이자`
      });
    }
  });

  state.autoDepositInterestTxs = autoInterests;
}

/* ---- v37.50: 국민연금 임의·추납·지역가입 계좌 출금 수집 헬퍼 ---- */
function getNpsVoluntaryKindLabel(kind) {
  if (kind === 'retroactive') return '추납';
  if (kind === 'regional') return '지역가입';
  return '임의납입';
}

function collectNationalPensionVoluntaryCashOutflowsAsOf(cutoffIso, filterUserFn = null) {
  const primaryUser = (state.users && state.users[0] && state.users[0].name) || '본인';
  const passUser = (u) => typeof filterUserFn === 'function' ? filterUserFn(u || primaryUser) : true;
  const out = [];
  (state.nationalPensionVoluntary || []).forEach(v => {
    if (!v || !passUser(v.user)) return;
    const pBank = String(v.payBank || '').trim();
    const pAcct = String(v.payAccount || '').trim();
    const dt = String(v.date || '').trim();
    const amt = Math.round(Number(v.amount) || 0);
    if (!pBank || !pAcct || !dt || !(amt > 0)) return;
    if (cutoffIso && dt > cutoffIso) return;
    const kLbl = getNpsVoluntaryKindLabel(v.kind);
    out.push({
      id: `npsv_out_${v.id}`,
      date: dt,
      createdAt: Number(v.createdAt) || 0,
      bank: pBank,
      account: pAcct,
      amount: amt,
      kind: 'nps_voluntary',
      label: `국민연금 ${kLbl}${v.memo ? ` (${v.memo})` : ''}`
    });
  });
  return out;
}

/* ---- v37.48: 기준일(asOf) 기준 증권·CMA 예수금 순수 계산 (state 미변경 · 현금흐름 미래누수 방지) ---- */
function computeSecuritiesCashByAccountAsOf(cutoffIso) {
  const secCashMap = {};
  const penCashMap = {};
  const invAccts = Array.isArray(state.investAccounts) ? state.investAccounts : [];
  invAccts.forEach(acc => {
    if (!acc) return;
    const k = `${acc.institution}|${acc.account}`;
    const entry = {
      institution: acc.institution || '',
      account: acc.account || '',
      cash: Number(acc.baseCash) || 0,
      groupCatId: acc.groupCatId || 'ast_sec'
    };
    if (entry.groupCatId === 'ast_pen') penCashMap[k] = entry;
    else secCashMap[k] = entry;
  });

  const sortedTxs = (state.secTransactions || []).slice().sort((a, b) => {
    const ad = (a && a.date) || '';
    const bd = (b && b.date) || '';
    if (ad !== bd) return ad.localeCompare(bd);
    return ((a && a.createdAt) || 0) - ((b && b.createdAt) || 0);
  });

  sortedTxs.forEach(tx => {
    if (!tx) return;
    if (cutoffIso && tx.date && tx.date > cutoffIso) return;
    const acctKey = `${tx.institution}|${tx.account}`;
    const accInfo = invAccts.find(a => a && a.institution === tx.institution && a.account === tx.account);
    const groupCatId = tx.groupCatId || (accInfo ? accInfo.groupCatId : 'ast_sec');
    const targetMap = groupCatId === 'ast_pen' ? penCashMap : secCashMap;
    if (!targetMap[acctKey]) {
      targetMap[acctKey] = {
        institution: tx.institution || '',
        account: tx.account || '',
        cash: 0,
        groupCatId
      };
    }
    const entry = targetMap[acctKey];

    if (tx.txType === 'deposit') {
      entry.cash += Number(tx.amount) || 0;
      return;
    }
    if (tx.txType === 'withdraw') {
      entry.cash -= Number(tx.amount) || 0;
      return;
    }
    if (tx.txType === 'dividend') {
      entry.cash += Number(tx.amount) || 0;
      return;
    }
    const qty = Number(tx.qty) || 0;
    const price = Number(tx.price) || 0;
    const tradeAmt = Number(tx.amount) || Math.round(qty * price);
    const feeKrw = Number(tx.fee) || 0;
    const taxKrw = Number(tx.tax) || 0;
    if (tx.txType === 'buy') {
      entry.cash -= (tradeAmt + feeKrw);
    } else if (tx.txType === 'sell') {
      entry.cash += Math.max(0, tradeAmt - feeKrw - taxKrw);
    }
  });

  const applyExt = (inst, acct, delta) => {
    if (!inst || !acct || !delta) return;
    const acctKey = `${inst}|${acct}`;
    const accInfo = invAccts.find(a => a && a.institution === inst && a.account === acct);
    if (!accInfo) return;
    const targetMap = accInfo.groupCatId === 'ast_pen' ? penCashMap : secCashMap;
    if (!targetMap[acctKey]) return;
    targetMap[acctKey].cash += delta;
  };

  (state.incomeTransactions || []).forEach(tx => {
    if (!tx || !tx.date || (cutoffIso && tx.date > cutoffIso)) return;
    applyExt((tx.bank || '').trim(), (tx.account || '').trim(), Number(tx.amount) || 0);
  });
  (state.expenseTransactions || []).forEach(tx => {
    if (!tx || !tx.date || tx.isOnnuriPay || tx.payType === '신용카드' || tx.payType === '상품권/선불' || tx.payType === '포인트' || tx.payType === '외화계좌') return;
    if (tx.payType === '체크카드' ? tx.syncAccountBalance !== true : tx.syncAccountBalance === false) return;
    let inst = (tx.payInst || '').trim();
    let acct = (tx.payProd || '').trim();
    if (tx.payType === '체크카드') {
      const linked = getCheckCardLinkedAccount(inst, acct);
      if (!linked) return;
      inst = linked.bank;
      acct = linked.account;
    }
    if (!cutoffIso || tx.date <= cutoffIso) {
      applyExt(inst, acct, -(Number(tx.netAmount) || 0));
    }
    if (tx.isCancelled && typeof getExpenseCancellationInfo === 'function') {
      const cInfo = getExpenseCancellationInfo(tx);
      if (cInfo.isCancelled && cInfo.cancelDate && (!cutoffIso || cInfo.cancelDate <= cutoffIso) && cInfo.cancelAmount > 0) {
        applyExt(inst, acct, cInfo.cancelAmount);
      }
    }
  });
  (state.assetTransactions || []).forEach(tx => {
    if (!tx || !tx.date || (cutoffIso && tx.date > cutoffIso)) return;
    if (tx.isCardBillPayment) {
      applyExt((tx.bank || '').trim(), (tx.account || '').trim(), -(Number(tx.amount) || 0));
    } else if (tx.isUserSettlement || tx.isReceivableSettlementIn) {
      applyExt((tx.bank || '').trim(), (tx.account || '').trim(), Math.abs(Number(tx.amount) || 0));
    }
  });
  (state.fxTransactions || []).forEach(tx => {
    if (!tx || !tx.date || (cutoffIso && tx.date > cutoffIso) || tx.action === 'snapshot') return;
    if (!tx.counterBank || !tx.counterAccount) return;
    const krw = Math.max(0, Number(tx.krwAmt) || 0);
    if (krw <= 0) return;
    applyExt(tx.counterBank.trim(), tx.counterAccount.trim(), tx.action === 'sell' ? krw : -krw);
  });
  if (typeof collectDepositCashPayoutsAsOf === 'function') {
    collectDepositCashPayoutsAsOf(cutoffIso, null).forEach(p => applyExt(p.bank, p.account, p.amount));
  }
  if (typeof collectVoucherRedeemCashInflowsAsOf === 'function') {
    collectVoucherRedeemCashInflowsAsOf(cutoffIso, null).forEach(p => applyExt(p.bank, p.account, p.amount));
  }
  if (typeof collectDepositAndInstallmentCashOutflowsAsOf === 'function') {
    collectDepositAndInstallmentCashOutflowsAsOf(cutoffIso, null).forEach(p => applyExt(p.bank, p.account, -p.amount));
  }
  if (typeof collectLoanCashFlowsAsOf === 'function') {
    collectLoanCashFlowsAsOf(cutoffIso, null).forEach(p => applyExt(p.bank, p.account, p.delta));
  }
  if (typeof collectNationalPensionVoluntaryCashOutflowsAsOf === 'function') {
    collectNationalPensionVoluntaryCashOutflowsAsOf(cutoffIso, null).forEach(p => applyExt(p.bank, p.account, -p.amount));
  }

  return { secCashMap, penCashMap };
}

function recomputeSecuritiesFromLedger() {
  const secGroup = (state.assetDetails || []).find(g => g.catId === 'ast_sec');
  const penGroup = (state.assetDetails || []).find(g => g.catId === 'ast_pen');
  if (!secGroup || !penGroup) return;

  // 1. Preserve any latest synced curPrice by key (persisted across date changes in state.secPriceCache)
  if (!state.secPriceCache || typeof state.secPriceCache !== 'object') state.secPriceCache = {};
  const lastCurPriceMap = new Map();
  Object.entries(state.secPriceCache).forEach(([k, v]) => {
    if (Number(v) > 0) lastCurPriceMap.set(k, Number(v));
  });
  [...secGroup.items, ...penGroup.items].forEach(it => {
    const k = `${it.institution}|${it.account}|${it.name}`;
    if (Number(it.curPrice) > 0) {
      lastCurPriceMap.set(k, Number(it.curPrice));
      state.secPriceCache[k] = Number(it.curPrice);
    }
  });

  // 2. Initialize account metadata from investAccounts
  secGroup.accountMeta = {};
  penGroup.accountMeta = {};
  (state.investAccounts || []).forEach(acc => {
    const k = `${acc.institution}|${acc.account}`;
    const meta = {
      cash: Number(acc.baseCash) || 0,
      isPension: !!acc.isPension,
      includeTaxCredit: acc.isPension ? (acc.includeTaxCredit !== false) : false,
      taxLimit: Number(acc.taxLimit) || 0,
      ytdDeposit: Number(acc.baseYtdDeposit) || 0,
      taxType: acc.taxType || '',
      isaType: acc.isaType || '',
      isaTaxAnchor: acc.isaTaxAnchor || null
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
  const cutoffIso = getActiveCutoffDateISO();

  sortedTxs.forEach(tx => {
    if (tx.date && tx.date > cutoffIso) return; // 기준일 이후 예정 거래 제외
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
      if (acctMeta.isPension && txYear === curYear && !(typeof isPensionPayoutTx === 'function' && isPensionPayoutTx(tx))) {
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
    const isFundTx = !!tx.isFund || (typeof parseKrFundCode === 'function' && !!parseKrFundCode(tx.ticker));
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
          isFund: isFundTx,
          tags: Array.isArray(tx.tags) ? tx.tags : [],
          qty: 0,
          avgPrice: 0,
          curPrice: lastCurPriceMap.get(hKey) || price,
          _groupCatId: groupCatId
        };
        holdingMap.set(hKey, h);
      }
      if (isFundTx) h.isFund = true;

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
      const avgCostPerShare = h ? (Number(h.avgPrice) || 0) : 0;
      const costBasis = Math.round(qty * avgCostPerShare);
      const realizedGain = sellNetProceeds - costBasis;
      const realizedRate = costBasis > 0 ? (realizedGain / costBasis) * 100 : 0;
      tx._costBasis = costBasis;
      tx._realizedGain = realizedGain;
      tx._realizedRate = realizedRate;
      tx._isTaxExempt = isTaxExemptInvestAccount(accInfo, tx);

      if (!h) return;
      h.qty = Math.max(0, h.qty - qty);
      // Sold out completely -> reset avgPrice to 0 so next buy starts fresh! (1e-9 clamp avoids decimal g/fund float dust)
      if (h.qty <= 1e-9) {
        h.qty = 0;
        h.avgPrice = 0;
      }
    }
  });

  // 4-B. Sync linked bank/CMA external flows (income +, 계좌이체 expense -, card bill payment -) into CMA/securities cash
  const applyExternalFlowToSecCash = (inst, acct, delta) => {
    if (!inst || !acct || !delta) return;
    const acctKey = `${inst}|${acct}`;
    const accInfo = (state.investAccounts || []).find(a => a.institution === inst && a.account === acct);
    if (!accInfo) return;
    const grp = accInfo.groupCatId === 'ast_pen' ? penGroup : secGroup;
    if (!grp.accountMeta[acctKey]) return;
    grp.accountMeta[acctKey].cash += delta;
  };
  (state.incomeTransactions || []).forEach(tx => {
    if (!tx || !tx.date || tx.date > cutoffIso) return;
    applyExternalFlowToSecCash((tx.bank || '').trim(), (tx.account || '').trim(), Number(tx.amount) || 0);
  });
  (state.expenseTransactions || []).forEach(tx => {
    if (!tx || !tx.date || tx.isOnnuriPay || tx.payType === '신용카드' || tx.payType === '상품권/선불' || tx.payType === '포인트' || tx.payType === '외화계좌') return;
    if (tx.payType === '체크카드' ? tx.syncAccountBalance !== true : tx.syncAccountBalance === false) return;
    let inst = (tx.payInst || '').trim();
    let acct = (tx.payProd || '').trim();
    if (tx.payType === '체크카드') {
      const linked = getCheckCardLinkedAccount(inst, acct);
      if (!linked) return;
      inst = linked.bank;
      acct = linked.account;
    }
    if (tx.date <= cutoffIso) {
      applyExternalFlowToSecCash(inst, acct, -(Number(tx.netAmount) || 0));
    }
    if (tx.isCancelled && typeof getExpenseCancellationInfo === 'function') {
      const cInfo = getExpenseCancellationInfo(tx);
      if (cInfo.isCancelled && cInfo.cancelDate && cInfo.cancelDate <= cutoffIso && cInfo.cancelAmount > 0) {
        applyExternalFlowToSecCash(inst, acct, cInfo.cancelAmount);
      }
    }
  });
  (state.assetTransactions || []).forEach(tx => {
    if (!tx || !tx.date || tx.date > cutoffIso) return;
    if (tx.isCardBillPayment) {
      applyExternalFlowToSecCash((tx.bank || '').trim(), (tx.account || '').trim(), -(Number(tx.amount) || 0));
    } else if (tx.isUserSettlement || tx.isReceivableSettlementIn) {
      applyExternalFlowToSecCash((tx.bank || '').trim(), (tx.account || '').trim(), Math.abs(Number(tx.amount) || 0));
    }
  });
  (state.fxTransactions || []).forEach(tx => {
    if (!tx || !tx.date || tx.date > cutoffIso || tx.action === 'snapshot') return;
    if (!tx.counterBank || !tx.counterAccount) return;
    const krw = Math.max(0, Number(tx.krwAmt) || 0);
    if (krw <= 0) return;
    applyExternalFlowToSecCash(tx.counterBank.trim(), tx.counterAccount.trim(), tx.action === 'sell' ? krw : -krw);
  });
  if (typeof collectDepositCashPayoutsAsOf === 'function') {
    collectDepositCashPayoutsAsOf(cutoffIso, null).forEach(p => {
      applyExternalFlowToSecCash(p.bank, p.account, p.amount);
    });
  }
  if (typeof collectVoucherRedeemCashInflowsAsOf === 'function') {
    collectVoucherRedeemCashInflowsAsOf(cutoffIso, null).forEach(p => {
      applyExternalFlowToSecCash(p.bank, p.account, p.amount);
    });
  }
  if (typeof collectDepositAndInstallmentCashOutflowsAsOf === 'function') {
    collectDepositAndInstallmentCashOutflowsAsOf(cutoffIso, null).forEach(p => {
      applyExternalFlowToSecCash(p.bank, p.account, -p.amount);
    });
  }
  if (typeof collectLoanCashFlowsAsOf === 'function') {
    collectLoanCashFlowsAsOf(cutoffIso, null).forEach(p => {
      applyExternalFlowToSecCash(p.bank, p.account, p.delta);
    });
  }
  if (typeof collectNationalPensionVoluntaryCashOutflowsAsOf === 'function') {
    collectNationalPensionVoluntaryCashOutflowsAsOf(cutoffIso, null).forEach(p => {
      applyExternalFlowToSecCash(p.bank, p.account, -p.amount);
    });
  }

  // 5. Commit active holdings (qty > 0) back into secGroup.items and penGroup.items
  secGroup.items = [];
  penGroup.items = [];
  holdingMap.forEach(h => {
    if (h.qty > 1e-9) {
      const isFundH = !!h.isFund || (typeof parseKrFundCode === 'function' && !!parseKrFundCode(h.ticker));
      const isNoTickerH = !(h.ticker && String(h.ticker).trim());
      const clean = {
        institution: h.institution,
        account: h.account,
        name: h.name,
        ticker: h.ticker || '',
        isFund: isFundH,
        tags: h.tags || [],
        qty: (isFundH || isNoTickerH) ? Number(Number(h.qty).toFixed(6)) : h.qty,
        avgPrice: (isFundH || isNoTickerH) ? Number(Number(h.avgPrice).toFixed(2)) : Math.round(h.avgPrice),
        curPrice: isFundH ? Number(Number(h.curPrice).toFixed(2)) : (isNoTickerH ? Number(Number(h.curPrice).toFixed(4)) : Math.round(h.curPrice))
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


/* ================= SECURITIES DIVIDEND / INTEREST KIND HELPERS (v36.60) ================= */
const SEC_INCOME_KIND_META = {
  dividend:         { label: '주식배당',   badge: '배당',      badgeClass: 'dividend',         dashCat2: '배당금',      isDividend: true },
  bond_interest:    { label: '채권이자',   badge: '채권이자',   badgeClass: 'bond_interest',    dashCat2: '채권이자',    isDividend: false },
  rp_interest:      { label: 'RP/CMA이자', badge: 'RP/CMA이자', badgeClass: 'rp_interest',      dashCat2: 'CMA/RP 이자', isDividend: false },
  deposit_interest: { label: '예탁금이용료', badge: '예탁금이자', badgeClass: 'deposit_interest', dashCat2: 'CMA/RP 이자', isDividend: false }
};

function getSecIncomeKind(tx) {
  if (!tx || tx.txType !== 'dividend') return 'dividend';
  const raw = String(tx.incomeKind || '').trim();
  if (raw && SEC_INCOME_KIND_META[raw]) return raw;
  const textPool = `${tx.memo || ''} ${tx.itemName || ''}`;
  if (/예탁금\s*이용료|예탁금\s*이자/.test(textPool)) return 'deposit_interest';
  if (/채권\s*이자/.test(textPool)) return 'bond_interest';
  if (/(RP|CMA)\s*이자|일반RP|특판RP|RP_/.test(textPool)) return 'rp_interest';
  return 'dividend';
}

function getSecIncomeKindMeta(tx) {
  return SEC_INCOME_KIND_META[getSecIncomeKind(tx)] || SEC_INCOME_KIND_META.dividend;
}

function isPureStockDividendTx(tx) {
  return !!(tx && tx.txType === 'dividend' && getSecIncomeKindMeta(tx).isDividend);
}

const PENSION_PAYOUT_SOURCE_META = {
  general:         { label: '일반출금',       badge: '출금',         badgeClass: 'withdraw',          isPayout: false, inPrivateLimit: false, desc: '계좌 예수금 차감만 반영 (연금소득 미반영)' },
  taxable_private: { label: '사적연금 과세',   badge: '연금(과세)',   badgeClass: 'pension_payout',    isPayout: true,  inPrivateLimit: true,  desc: '세액공제 납입분·운용수익 · 연 1,500만원 저율 분리과세(3.3~5.5%) 한도 포함' },
  non_taxable:     { label: '비과세 원금',     badge: '연금(비과세)', badgeClass: 'pension_exempt',    isPayout: true,  inPrivateLimit: false, desc: '세액공제 미공제 납입원금 · 비과세 (1,500만원 한도 제외)' },
  severance:       { label: '퇴직금 원금',     badge: '연금(퇴직)',   badgeClass: 'pension_severance', isPayout: true,  inPrivateLimit: false, desc: '퇴직소득세 감면 분리과세 종결 (1,500만원 한도 제외)' }
};

function isPensionInvestAccount(accInfo, tx = null) {
  if (accInfo && (accInfo.isPension || accInfo.groupCatId === 'ast_pen')) return true;
  if (tx && tx.groupCatId === 'ast_pen') return true;
  const textPool = [
    accInfo && accInfo.productName,
    accInfo && accInfo.account,
    accInfo && Array.isArray(accInfo.hashtags) ? accInfo.hashtags.join(' ') : '',
    tx && tx.productName,
    tx && tx.account
  ].filter(Boolean).join(' ');
  return /(연금|IRP|퇴직연금)/i.test(textPool);
}

function getPensionPayoutSource(tx) {
  if (!tx || tx.txType !== 'withdraw' || !tx.isPensionPayout) return 'general';
  const raw = String(tx.pensionSource || '').trim();
  if (raw && PENSION_PAYOUT_SOURCE_META[raw] && PENSION_PAYOUT_SOURCE_META[raw].isPayout) return raw;
  const textPool = `${tx.account || ''} ${tx.memo || ''}`;
  if (/(과세제외|비과세|미공제)/.test(textPool)) return 'non_taxable';
  if (/(퇴직금|퇴직소득)/.test(textPool)) return 'severance';
  return 'taxable_private';
}

function getPensionPayoutSourceMeta(tx) {
  return PENSION_PAYOUT_SOURCE_META[getPensionPayoutSource(tx)] || PENSION_PAYOUT_SOURCE_META.general;
}

function isPensionPayoutTx(tx) {
  return !!(tx && tx.txType === 'withdraw' && tx.isPensionPayout && getPensionPayoutSourceMeta(tx).isPayout);
}

function resolvePensionPayoutCat2(tx) {
  if (!tx) return '연금저축';
  if (tx.pensionCat2 && String(tx.pensionCat2).trim()) return String(tx.pensionCat2).trim();
  const textPool = `${tx.productName || ''} ${tx.account || ''}`;
  if (/(IRP|퇴직)/i.test(textPool)) return 'IRP/퇴직연금';
  return '연금저축';
}

function getSecTxBadgeLabel(tx) {
  if (!tx) return '';
  if (tx.txType === 'dividend') return getSecIncomeKindMeta(tx).badge;
  if (isPensionPayoutTx(tx)) return getPensionPayoutSourceMeta(tx).badge;
  if (typeof TX_LABELS !== 'undefined' && TX_LABELS[tx.txType]) return TX_LABELS[tx.txType];
  return tx.txType || '';
}

function getSecTxBadgeClass(tx) {
  if (!tx) return '';
  if (tx.txType === 'dividend') return getSecIncomeKindMeta(tx).badgeClass;
  if (isPensionPayoutTx(tx)) return getPensionPayoutSourceMeta(tx).badgeClass;
  return tx.txType || '';
}

/* ================= SECURITIES DIVIDEND -> 금융소득 SYNC ENGINE (v36.7) =================
   Aggregates dividend transactions from secTransactions by YYYY-MM (and user)
   and reflects them in '금융소득' (inc_2) without mutating manual/cash incomeTransactions.
*/
function getSecuritiesDividendMapByYM(filterUserFn = null) {
  const map = {};
  const cutoffIso = getActiveCutoffDateISO();
  const primaryUser = (state.users && state.users[0] && state.users[0].name) || '본인';
  (state.secTransactions || []).forEach(tx => {
    if (tx.txType !== 'dividend') return;
    if (tx.date && tx.date > cutoffIso) return;
    if (typeof filterUserFn === 'function' && !filterUserFn(tx.user || primaryUser)) return;
    const ym = (tx.date || '').slice(0, 7);
    if (!ym) return;
    const amt = Number(tx.amount) || 0;
    if (amt <= 0) return;
    map[ym] = (map[ym] || 0) + amt;
  });
  return map;
}

function getSecuritiesDividendForMonth(y, m, filterUserFn = null) {
  const key = ymKey(y, m);
  const map = getSecuritiesDividendMapByYM(filterUserFn);
  return map[key] || 0;
}

function recomputeSecuritiesDividendIncome() {
  const finIncCat = (state.categories.income || []).find(c => c.id === 'inc_2' || c.name === '금융소득');
  if (!finIncCat) return;

  const cutoffIso = getActiveCutoffDateISO();
  const divByYM = getSecuritiesDividendMapByYM(null);
  const depIntByYM = {};
  (state.autoDepositInterestTxs || []).forEach(tx => {
    if (tx.date && tx.date > cutoffIso) return;
    const ym = (tx.date || '').slice(0, 7);
    if (!ym) return;
    depIntByYM[ym] = (depIntByYM[ym] || 0) + (Number(tx.amount) || 0);
  });
  const manualFinByYM = {};
  (state.incomeTransactions || []).forEach(tx => {
    if (tx.cat1 !== '금융소득') return;
    if (tx.date && tx.date > cutoffIso) return;
    const ym = (tx.date || '').slice(0, 7);
    if (!ym) return;
    manualFinByYM[ym] = (manualFinByYM[ym] || 0) + (Number(tx.amount) || 0);
  });

  // Preserve baseHistory only if it was already explicitly captured; do not copy history blindly
  const baseMap = (finIncCat.baseHistory && typeof finIncCat.baseHistory === 'object') ? finIncCat.baseHistory : {};
  const allKeys = new Set([
    ...Object.keys(baseMap),
    ...Object.keys(divByYM),
    ...Object.keys(depIntByYM),
    ...Object.keys(manualFinByYM),
    ...Object.keys(finIncCat.history || {}),
    ymKey(state.currentYear, state.currentMonth)
  ]);

  const nextHistory = {};
  allKeys.forEach(k => {
    const baseVal = Number(baseMap[k]) || 0;
    const divVal = Number(divByYM[k]) || 0;
    const depIntVal = Number(depIntByYM[k]) || 0;
    const manVal = Number(manualFinByYM[k]) || 0;
    nextHistory[k] = baseVal + divVal + depIntVal + manVal;
  });
  finIncCat.history = nextHistory;

  const curKey = ymKey(state.currentYear, state.currentMonth);
  const curDiv = Number(divByYM[curKey]) || 0;
  if (curDiv > 0) {
    finIncCat.reason = `증권·연금 계좌 배당·이자입금(+${fmtNum(curDiv)}원)이 금융소득에 자동 합산되었습니다.`;
  }
}

/* ================= FINANCIAL INCOME COMPREHENSIVE TAX TRACKER (v36.63: 연 2,000만원 기준) =================
   Separates comprehensive-taxable financial income (general securities + normal bank deposits/cash)
   from tax-exempt / separately-taxed accounts (ISA, Pension Savings, IRP, tax-free/low-tax deposits).
*/
function classifySecAccountTaxBucket(accInfo, tx = null) {
  const textPool = [
    accInfo && accInfo.productName,
    accInfo && accInfo.account,
    accInfo && Array.isArray(accInfo.hashtags) ? accInfo.hashtags.join(' ') : '',
    tx && tx.productName,
    tx && tx.account
  ].filter(Boolean).join(' ');
  if (/ISA/i.test(textPool)) return 'isa';
  if ((accInfo && (accInfo.isPension || accInfo.groupCatId === 'ast_pen')) ||
      (tx && tx.groupCatId === 'ast_pen') ||
      /(연금|IRP|퇴직연금)/i.test(textPool)) {
    return 'pension';
  }
  return 'taxable';
}

function computeFinancialIncomeTaxSummary(targetYear, targetMonth, filterUserFn = null) {
  const y = Number(targetYear) || state.currentYear;
  const m = Number(targetMonth) || state.currentMonth;
  const yearPrefix = `${y}-`;
  const cutoffYM = ymKey(y, m);
  const primaryUser = (state.users && state.users[0] && state.users[0].name) || '본인';
  const passUser = (u) => typeof filterUserFn === 'function' ? filterUserFn(u || primaryUser) : true;
  const inWindow = (dt) => {
    const ym = String(dt || '').slice(0, 7);
    return ym.startsWith(yearPrefix) && ym <= cutoffYM;
  };

  let taxableSecDiv = 0;
  let taxableSecInt = 0;
  let taxableBankInt = 0;
  let taxableGrossEst = 0;

  let isaTotal = 0;
  let pensionAcctTotal = 0;
  let taxFreeDepTotal = 0;

  const taxRatesCfg = getEffectiveTaxRates();
  const domTaxFrac = Math.min(0.99, Math.max(0, taxRatesCfg.domDividendTaxPct / 100));
  const forTaxFrac = Math.min(0.99, Math.max(0, taxRatesCfg.forDividendTaxPct / 100));
  const domNetDenom = Math.max(0.01, 1 - domTaxFrac);
  const forNetDenom = Math.max(0.01, 1 - forTaxFrac);

  // 1) Securities dividend / interest transactions
  (state.secTransactions || []).forEach(tx => {
    if (tx.txType !== 'dividend' || !inWindow(tx.date) || !passUser(tx.user)) return;
    const amt = Number(tx.amount) || 0;
    if (amt <= 0) return;
    const accInfo = (state.investAccounts || []).find(a => a.institution === tx.institution && a.account === tx.account);
    const bucket = classifySecAccountTaxBucket(accInfo, tx);
    if (bucket === 'isa') {
      isaTotal += amt;
    } else if (bucket === 'pension') {
      pensionAcctTotal += amt;
    } else {
      const isPureDiv = typeof isPureStockDividendTx === 'function' ? isPureStockDividendTx(tx) : true;
      if (isPureDiv) taxableSecDiv += amt;
      else taxableSecInt += amt;
      // 저장된 세전 금액·원천징수세액이 있으면 정확히 합산, 미기록 레거시 건은 국내/해외 세율로 역산 추정 (v37.37)
      if (Number(tx.grossAmount) > 0) {
        taxableGrossEst += Math.round(Number(tx.grossAmount));
      } else if (Number(tx.tax) > 0) {
        taxableGrossEst += Math.round(amt + Number(tx.tax));
      } else {
        const isFx = !!(tx.isForeign || (accInfo && accInfo.isForeign));
        taxableGrossEst += Math.round(amt / (isFx ? forNetDenom : domNetDenom));
      }
    }
  });

  // 2) Auto deposit maturity / early-cancel interest
  (state.autoDepositInterestTxs || []).forEach(tx => {
    if (!inWindow(tx.date) || !passUser(tx.user)) return;
    const amt = Number(tx.amount) || 0;
    if (amt <= 0) return;
    const tType = tx.taxType || 'normal';
    if (tType === 'exempt' || tType === 'low') {
      taxFreeDepTotal += amt;
    } else {
      taxableBankInt += amt;
      taxableGrossEst += Number(tx.grossAmount) > 0 ? Number(tx.grossAmount) : Math.round(amt / domNetDenom);
    }
  });

  // 3) Manual incomeTransactions under 금융소득
  (state.incomeTransactions || []).forEach(tx => {
    if (tx.cat1 !== '금융소득' || !inWindow(tx.date) || !passUser(tx.user)) return;
    const amt = Number(tx.amount) || 0;
    if (amt <= 0) return;
    const textPool = `${tx.account || ''} ${tx.bank || ''} ${tx.cat2 || ''} ${tx.memo || ''}`;
    if (/ISA/i.test(textPool)) {
      isaTotal += amt;
    } else if (/(연금|IRP|퇴직연금)/i.test(textPool)) {
      pensionAcctTotal += amt;
    } else if (/(비과세|분리과세|저율|세금우대)/.test(textPool)) {
      taxFreeDepTotal += amt;
    } else {
      taxableBankInt += amt;
      taxableGrossEst += Math.round(amt / domNetDenom);
    }
  });

  const taxableTotal = Math.round(taxableSecDiv + taxableSecInt + taxableBankInt);
  const exemptTotal = Math.round(isaTotal + pensionAcctTotal + taxFreeDepTotal);
  const totalAll = taxableTotal + exemptTotal;
  const limit = taxRatesCfg.finTaxThreshold > 0 ? taxRatesCfg.finTaxThreshold : 20000000;
  const pct = limit > 0 ? (taxableTotal / limit) * 100 : 0;
  const grossPct = limit > 0 ? (taxableGrossEst / limit) * 100 : 0;

  return {
    limit,
    domTaxRatePct: taxRatesCfg.domDividendTaxPct,
    forTaxRatePct: taxRatesCfg.forDividendTaxPct,
    taxableTotal,
    taxableGrossEst: Math.round(taxableGrossEst),
    taxableSecDiv: Math.round(taxableSecDiv),
    taxableSecInt: Math.round(taxableSecInt),
    taxableBankInt: Math.round(taxableBankInt),
    exemptTotal,
    isaTotal: Math.round(isaTotal),
    pensionAcctTotal: Math.round(pensionAcctTotal),
    taxFreeDepTotal: Math.round(taxFreeDepTotal),
    totalAll,
    pct,
    grossPct,
    remaining: Math.max(0, limit - taxableTotal),
    grossRemaining: Math.max(0, limit - Math.round(taxableGrossEst)),
    isExceeded: taxableTotal > limit,
    isGrossExceeded: Math.round(taxableGrossEst) > limit
  };
}

/* ================= PENSION PAYOUT -> 연금소득 SYNC & SEPARATE TAX TRACKER (v36.64: 연 1,500만원 기준) ================= */
function recomputePensionPayoutIncome() {
  const penIncCat = (state.categories.income || []).find(c => c.id === 'inc_5' || c.name === '연금소득');
  if (!penIncCat) return;

  const cutoffIso = getActiveCutoffDateISO();
  const secPayoutByYM = {};
  (state.secTransactions || []).forEach(tx => {
    if (!isPensionPayoutTx(tx)) return;
    if (tx.date && tx.date > cutoffIso) return;
    const ym = (tx.date || '').slice(0, 7);
    if (!ym) return;
    const amt = Number(tx.amount) || 0;
    if (amt <= 0) return;
    secPayoutByYM[ym] = (secPayoutByYM[ym] || 0) + amt;
  });

  const manualPenByYM = {};
  (state.incomeTransactions || []).forEach(tx => {
    if (tx.cat1 !== penIncCat.name && tx.cat1 !== '연금소득') return;
    if (tx.date && tx.date > cutoffIso) return;
    const ym = (tx.date || '').slice(0, 7);
    if (!ym) return;
    manualPenByYM[ym] = (manualPenByYM[ym] || 0) + (Number(tx.amount) || 0);
  });

  const logPenByYM = {};
  (state.logs || []).forEach(l => {
    if (l.section !== 'income' || l.mode !== 'add') return;
    if (String(l.category || '').trim() !== penIncCat.name) return;
    const ym = l.ymKey || (l.date ? l.date.replace('.', '-') : '');
    if (!ym) return;
    logPenByYM[ym] = (logPenByYM[ym] || 0) + (Number(l.amount) || 0);
  });

  const baseMap = (penIncCat.baseHistory && typeof penIncCat.baseHistory === 'object') ? penIncCat.baseHistory : {};
  const curKey = ymKey(state.currentYear, state.currentMonth);
  const allKeys = new Set([
    ...Object.keys(baseMap),
    ...Object.keys(secPayoutByYM),
    ...Object.keys(manualPenByYM),
    ...Object.keys(logPenByYM),
    ...Object.keys(penIncCat.history || {}),
    curKey
  ]);

  const nextHistory = {};
  allKeys.forEach(k => {
    const v = (Number(baseMap[k]) || 0) + (Number(secPayoutByYM[k]) || 0) + (Number(manualPenByYM[k]) || 0) + (Number(logPenByYM[k]) || 0);
    nextHistory[k] = Math.abs(v) < 0.001 ? 0 : v;
  });
  penIncCat.history = nextHistory;

  const curSecPay = Number(secPayoutByYM[curKey]) || 0;
  if (curSecPay > 0) {
    penIncCat.reason = `연금계좌 연금수령(+${fmtNum(curSecPay)}원)이 연금소득에 자동 합산되었습니다.`;
  }
}

function computePensionIncomeTaxSummary(targetYear, targetMonth, filterUserFn = null) {
  const y = Number(targetYear) || state.currentYear;
  const m = Number(targetMonth) || state.currentMonth;
  const yearPrefix = `${y}-`;
  const cutoffYM = ymKey(y, m);
  const primaryUser = (state.users && state.users[0] && state.users[0].name) || '본인';
  const passUser = (u) => typeof filterUserFn === 'function' ? filterUserFn(u || primaryUser) : true;
  const inWindow = (dt) => {
    const ym = String(dt || '').slice(0, 7);
    return ym.startsWith(yearPrefix) && ym <= cutoffYM;
  };

  let privateTaxable = 0;      // 사적연금 과세 (세액공제 납입분 + 운용수익 · 연 1,500만 한도)
  let privateNonTaxable = 0;   // 세액공제 미공제 납입원금 (비과세 · 한도 제외)
  let severancePrincipal = 0;  // 퇴직금 원금 (퇴직소득세 감면 분리과세 · 한도 제외)
  let publicPension = 0;       // 국민연금 등 공적연금 (종합소득세 합산 · 한도 제외)

  // 1) Linked pension payouts from securities ledger
  (state.secTransactions || []).forEach(tx => {
    if (!isPensionPayoutTx(tx) || !inWindow(tx.date) || !passUser(tx.user)) return;
    const amt = Number(tx.amount) || 0;
    if (amt <= 0) return;
    const src = getPensionPayoutSource(tx);
    if (src === 'non_taxable') privateNonTaxable += amt;
    else if (src === 'severance') severancePrincipal += amt;
    else privateTaxable += amt;
  });

  // 2) Manual incomeTransactions under 연금소득
  (state.incomeTransactions || []).forEach(tx => {
    if (tx.cat1 !== '연금소득' || !inWindow(tx.date) || !passUser(tx.user)) return;
    const amt = Number(tx.amount) || 0;
    if (amt <= 0) return;
    const textPool = `${tx.cat2 || ''} ${tx.account || ''} ${tx.memo || ''}`;
    if (/(국민연금|공적연금|공무원연금|사학연금|군인연금)/.test(textPool)) {
      publicPension += amt;
    } else if (/(비과세|미공제|과세제외)/.test(textPool)) {
      privateNonTaxable += amt;
    } else if (/(퇴직금|퇴직소득)/.test(textPool)) {
      severancePrincipal += amt;
    } else {
      privateTaxable += amt;
    }
  });

  const exemptPrivateTotal = Math.round(privateNonTaxable + severancePrincipal);
  const totalAll = Math.round(privateTaxable + exemptPrivateTotal + publicPension);
  const limit = 15000000;
  const pct = limit > 0 ? (privateTaxable / limit) * 100 : 0;

  return {
    limit,
    privateTaxable: Math.round(privateTaxable),
    privateNonTaxable: Math.round(privateNonTaxable),
    severancePrincipal: Math.round(severancePrincipal),
    exemptPrivateTotal,
    publicPension: Math.round(publicPension),
    totalAll,
    pct,
    remaining: Math.max(0, limit - Math.round(privateTaxable)),
    isExceeded: Math.round(privateTaxable) > limit
  };
}



/* ================= CARD INSTALLMENT DEBT AUTO-ENGINE (v18) =================
   Computes remaining unpaid installment principal for each month from expenseTransactions
   where installment > 1, and syncs directly to Dashboard Debt '카드할부' (dbt_3).
*/

/* ================= EXPENSE CANCELLATION ENGINE (v36.48) ================= */
function getExpenseCancellationInfo(tx) {
  if (!tx || !tx.isCancelled) {
    return {
      isCancelled: false,
      isFullCancel: false,
      isPartialCancel: false,
      cancelDate: '',
      cancelYM: '',
      cancelAmount: 0,
      cancelRatio: 0,
      cancelBenefit: 0
    };
  }
  const net = Math.max(0, Number(tx.netAmount) || 0);
  const rawC = Number(tx.cancelAmount);
  const cAmt = net > 0
    ? Math.min(net, Math.max(0, Number.isFinite(rawC) && rawC > 0 ? rawC : net))
    : 0;
  const cDate = tx.cancelDate || tx.date || '';
  const cYM = cDate.slice(0, 7);
  const isFull = net > 0 && cAmt >= net;
  const isPartial = cAmt > 0 && cAmt < net;
  const ratio = net > 0 ? Math.min(1, cAmt / net) : 1;
  const cBen = Math.round((Number(tx.benefit) || 0) * ratio);
  return {
    isCancelled: cAmt > 0,
    isFullCancel: isFull,
    isPartialCancel: isPartial,
    cancelDate: cDate,
    cancelYM: cYM,
    cancelAmount: cAmt,
    cancelRatio: ratio,
    cancelBenefit: cBen
  };
}

function isPrevBillPerfBasis(prodOrBasis) {
  const b = typeof prodOrBasis === 'string' ? prodOrBasis : (prodOrBasis && prodOrBasis.perfBasis);
  return b === 'cur_bill' || b === 'prev_bill';
}

function resolveExpenseBenefitType(tx) {
  if (!tx) return 'discount';
  const inst = (state.paymentHierarchy || []).find(i => i && i.name === tx.payInst);
  if (!inst) return 'discount';
  const method = (inst.methods || []).find(m => m && m.name === tx.payType);
  if (!method) return 'discount';
  const prod = (method.products || []).find(p => p && p.name === tx.payProd);
  if (!prod) return 'discount';
  const prodBType = prod.benefitType === 'point' ? 'point' : 'discount';
  const bcs = Array.isArray(prod.benefitCategories) ? prod.benefitCategories : [];
  if (!bcs.length) return prodBType;

  const candidates = (tx.isOverseas ? ['해외결제'] : []).concat([tx.cat3, tx.cat2, tx.cat1].filter(Boolean));
  for (const target of candidates) {
    for (const bc of bcs) {
      const expTargets = Array.isArray(bc.expenseTargets) ? bc.expenseTargets : [];
      if (expTargets.includes(target) || (Array.isArray(bc.areas) && bc.areas.some(a => a && a.name === target))) {
        return bc.benefitType === 'point' ? 'point' : (bc.benefitType === 'discount' ? 'discount' : prodBType);
      }
    }
  }
  for (const bc of bcs) {
    const expTargets = Array.isArray(bc.expenseTargets) ? bc.expenseTargets : [];
    const areas = Array.isArray(bc.areas) ? bc.areas : [];
    const hasWild = areas.some(a => a && (a.name === '전가맹점/기타' || a.name === '국내외 전가맹점' || a.name === '전체'));
    if (expTargets.length === 0 || hasWild) {
      return bc.benefitType === 'point' ? 'point' : (bc.benefitType === 'discount' ? 'discount' : prodBType);
    }
  }
  return prodBType;
}

function getExpenseBillingMonthOffset(tx) {
  // 모든 신용카드는 1일~말일 사용액이 익월(+1개월) 청구, 체크카드·현금은 당월(0개월) 즉시 결제
  return (tx && tx.payType === '신용카드') ? 1 : 0;
}

function getExpenseMonthlyEffects(tx, cutoffIso = null) {
  const catByYM = {};
  const billByYM = {};
  const perfByYM = {};
  const billPerfByYM = {};
  const benByYM = {};
  if (!tx || !tx.date) return { catByYM, billByYM, perfByYM, billPerfByYM, benByYM };
  if (cutoffIso && tx.date > cutoffIso) return { catByYM, billByYM, perfByYM, billPerfByYM, benByYM };

  const [ty, tm] = tx.date.split('-').map(Number);
  const txYM = ymKey(ty, tm);
  const net = Math.max(0, Number(tx.netAmount) || 0);
  const instM = Math.max(1, Number(tx.installment) || 1);
  const perM = Math.round(net / instM);
  const ben = Math.max(0, Number(tx.benefit) || 0);
  const rawCInfo = getExpenseCancellationInfo(tx);
  const cInfo = (cutoffIso && rawCInfo.isCancelled && rawCInfo.cancelDate && rawCInfo.cancelDate > cutoffIso)
    ? { isCancelled: false, isFullCancel: false, isPartialCancel: false, cancelDate: '', cancelYM: '', cancelAmount: 0, cancelRatio: 0, cancelBenefit: 0 }
    : rawCInfo;
  const billOffset = getExpenseBillingMonthOffset(tx);

  const addMap = (m, k, v) => {
    if (!k || !v) return;
    m[k] = (m[k] || 0) + v;
  };

  // 1) Category / Expense ledger delta (실제 사용월 기준 · 상품권 충전은 자산 이동이므로 소비 합계에서 제외)
  if (!tx.isVoucherCharge) {
    addMap(catByYM, txYM, net);
    if (cInfo.isCancelled && cInfo.cancelYM) {
      addMap(catByYM, cInfo.cancelYM, -cInfo.cancelAmount);
    }
  }

  // 2) Card performance delta (실제 사용월 1일~말일 기준)
  if (tx.includePerf !== false) {
    addMap(perfByYM, txYM, net);
    if (cInfo.isCancelled && cInfo.cancelYM) {
      addMap(perfByYM, cInfo.cancelYM, -cInfo.cancelAmount);
    }
  }

  // 3) Card benefit delta (실제 사용월 기준)
  if (ben > 0) {
    addMap(benByYM, txYM, ben);
    if (cInfo.isCancelled && cInfo.cancelYM && cInfo.cancelBenefit > 0) {
      addMap(benByYM, cInfo.cancelYM, -cInfo.cancelBenefit);
    }
  }

  // 4) Card actual billing delta (신용카드: 익월 청구 + 할부 분할 + 취소 반영 · 온누리상품권 차감 시 카드청구 제외) (v37.12)
  if (!tx.isOnnuriPay) {
  let cancelBillYM = '';
  if (cInfo.isCancelled && cInfo.cancelYM) {
    const [cy, cm] = cInfo.cancelYM.split('-').map(Number);
    const cBillMo = shiftYM(cy, cm, billOffset);
    cancelBillYM = ymKey(cBillMo.y, cBillMo.m);
  }

  if (!cInfo.isCancelled || !cInfo.cancelYM) {
    for (let i = 0; i < instM; i++) {
      const mo = shiftYM(ty, tm, i + billOffset);
      addMap(billByYM, ymKey(mo.y, mo.m), perM);
    }
  } else if (cInfo.isFullCancel) {
    if (cInfo.cancelYM <= txYM) {
      // 당월 전액 취소: 청구 전액 소멸
    } else {
      // 익월 이후 전액 취소: cancelBillYM 이전 기청구 회차 유지, cancelBillYM에 환급 반영, 미도래 회차 소멸
      let billedBefore = 0;
      for (let i = 0; i < instM; i++) {
        const mo = shiftYM(ty, tm, i + billOffset);
        const mk = ymKey(mo.y, mo.m);
        if (mk < cancelBillYM) {
          addMap(billByYM, mk, perM);
          billedBefore += perM;
        }
      }
      if (billedBefore > 0) {
        addMap(billByYM, cancelBillYM, -billedBefore);
      }
    }
  } else {
    // 부분 취소
    if (cInfo.cancelYM <= txYM) {
      const effNet = Math.max(0, net - cInfo.cancelAmount);
      const effPerM = Math.round(effNet / instM);
      for (let i = 0; i < instM; i++) {
        const mo = shiftYM(ty, tm, i + billOffset);
        addMap(billByYM, ymKey(mo.y, mo.m), effPerM);
      }
    } else {
      const futureMonths = [];
      for (let i = 0; i < instM; i++) {
        const mo = shiftYM(ty, tm, i + billOffset);
        const mk = ymKey(mo.y, mo.m);
        if (mk < cancelBillYM) {
          addMap(billByYM, mk, perM);
        } else {
          futureMonths.push(mk);
        }
      }
      let remCancel = cInfo.cancelAmount;
      const futureAmts = futureMonths.map(() => perM);
      for (let j = futureAmts.length - 1; j >= 0 && remCancel > 0; j--) {
        const cut = Math.min(futureAmts[j], remCancel);
        futureAmts[j] -= cut;
        remCancel -= cut;
      }
      futureMonths.forEach((mk, idx) => {
        if (futureAmts[idx] > 0) addMap(billByYM, mk, futureAmts[idx]);
      });
      if (remCancel > 0) {
        addMap(billByYM, cancelBillYM, -remCancel);
      }
    }
  }

  } // end if (!tx.isOnnuriPay)

  // 5) 전월 회수실적용 월별 청구(회수) 금액 (할인 전 원금 기준 billByYM 사용 · 온누리차감 시 perfByYM 반영)
  if (tx.includePerf !== false) {
    const perfSrcMap = tx.isOnnuriPay ? perfByYM : billByYM;
    Object.entries(perfSrcMap).forEach(([mk, amt]) => {
      if (amt) addMap(billPerfByYM, mk, amt);
    });
  }

  // 6) v37.69: 신용카드 청구할인(discount) 혜택은 실제 월별 청구금액(billByYM)에서 차감 (적립·체크카드 캐시백 제외)
  if (!tx.isOnnuriPay && tx.payType === '신용카드' && ben > 0 && resolveExpenseBenefitType(tx) === 'discount') {
    const firstMo = shiftYM(ty, tm, billOffset);
    const firstBillYM = ymKey(firstMo.y, firstMo.m);
    const applyBillDiscAcross = (discAmt, stopBeforeYM = '') => {
      let rem = Math.max(0, Math.round(discAmt));
      let applied = 0;
      if (!(rem > 0)) return 0;
      for (let i = 0; i < instM && rem > 0; i++) {
        const mo = shiftYM(ty, tm, i + billOffset);
        const mk = ymKey(mo.y, mo.m);
        if (stopBeforeYM && mk >= stopBeforeYM) break;
        const curVal = Number(billByYM[mk]) || 0;
        if (curVal <= 0) continue;
        const cut = Math.min(curVal, rem);
        addMap(billByYM, mk, -cut);
        rem -= cut;
        applied += cut;
      }
      if (rem > 0 && (!stopBeforeYM || firstBillYM < stopBeforeYM)) {
        addMap(billByYM, firstBillYM, -rem);
        applied += rem;
      }
      return applied;
    };

    if (!cInfo.isCancelled || !cInfo.cancelYM) {
      applyBillDiscAcross(Math.min(net, ben));
    } else if (cInfo.isFullCancel) {
      if (cInfo.cancelYM > txYM) {
        const [cy, cm] = cInfo.cancelYM.split('-').map(Number);
        const cBillMo = shiftYM(cy, cm, billOffset);
        const cBillYM = ymKey(cBillMo.y, cBillMo.m);
        const appliedDisc = applyBillDiscAcross(Math.min(net, ben), cBillYM);
        if (appliedDisc > 0) addMap(billByYM, cBillYM, appliedDisc);
      }
    } else {
      if (cInfo.cancelYM <= txYM) {
        const effNet = Math.max(0, net - cInfo.cancelAmount);
        const effBen = Math.min(effNet, Math.max(0, ben - cInfo.cancelBenefit));
        if (effBen > 0) applyBillDiscAcross(effBen);
      } else {
        const [cy, cm] = cInfo.cancelYM.split('-').map(Number);
        const cBillMo = shiftYM(cy, cm, billOffset);
        const cBillYM = ymKey(cBillMo.y, cBillMo.m);
        const appliedDisc = applyBillDiscAcross(Math.min(net, ben));
        const restoreDisc = Math.min(appliedDisc, Math.max(0, Number(cInfo.cancelBenefit) || 0));
        if (restoreDisc > 0) addMap(billByYM, cBillYM, restoreDisc);
      }
    }
  }

  return { catByYM, billByYM, perfByYM, billPerfByYM, benByYM };
}

function getCardInstallmentRemainingAsOf(tx, targetY, targetM) {
  const totalM = Number(tx && tx.installment) || 1;
  if (totalM <= 1 || !tx || !tx.date) return { remAmount: 0, remMonths: 0 };
  const [sy, sm] = tx.date.split('-').map(Number);
  const txYM = ymKey(sy, sm);
  const targetKey = ymKey(targetY, targetM);
  if (targetKey < txYM) return { remAmount: 0, remMonths: 0 };

  const cInfo = getExpenseCancellationInfo(tx);
  if (cInfo.isCancelled && cInfo.cancelYM && cInfo.cancelYM <= targetKey) {
    const eff = getExpenseMonthlyEffects(tx);
    let remAmt = 0;
    let remCnt = 0;
    Object.entries(eff.billByYM).forEach(([mk, amt]) => {
      if (mk > targetKey && amt > 0) {
        remAmt += amt;
        remCnt += 1;
      }
    });
    return { remAmount: Math.max(0, Math.round(remAmt)), remMonths: remCnt };
  }

  const billOffset = getExpenseBillingMonthOffset(tx);
  const elapsed = (targetY - sy) * 12 + (targetM - sm);
  // 신용카드(billOffset=1): 사용월(elapsed=0)엔 아직 1회차 미청구 → 잔여 totalM회, 익월(elapsed=1)에 1회차 청구 → 잔여 totalM-1회
  const billedMonths = Math.max(0, elapsed + 1 - billOffset);
  const remMonths = Math.max(0, totalM - billedMonths);
  if (remMonths <= 0) return { remAmount: 0, remMonths: 0 };
  return {
    remAmount: Math.round((Number(tx.netAmount) || 0) * (remMonths / totalM)),
    remMonths
  };
}

function recomputeCardInstallmentDebt() {
  const cardDebtCat = (state.categories.debt || []).find(c => c.id === 'dbt_3' || c.name === '카드할부');
  if (!cardDebtCat) return;

  const cutoffIso = getActiveCutoffDateISO();
  const instTxs = (state.expenseTransactions || []).filter(tx => (Number(tx.installment) || 1) > 1 && (!tx.date || tx.date <= cutoffIso));
  const months = getLastNMonths(state.currentYear, state.currentMonth, 6);
  cardDebtCat.history = cardDebtCat.history || {};

  months.forEach(mo => {
    let remTotal = 0;
    instTxs.forEach(tx => {
      const rem = getCardInstallmentRemainingAsOf(tx, mo.y, mo.m);
      if (rem.remAmount > 0) remTotal += rem.remAmount;
    });
    cardDebtCat.history[mo.key] = Math.max(0, Math.round(remTotal));
  });

  const curKey = ymKey(state.currentYear, state.currentMonth);
  const curVal = cardDebtCat.history[curKey] || 0;
  cardDebtCat.reason = curVal > 0
    ? `카드 할부(신용 익월 청구 기준) 잔여 원금(${fmtNum(curVal)}원)이 자동 계산되었습니다.`
    : '현재 남은 카드 할부 잔액이 없습니다.';
}

function recomputePaymentCardHistoryFromLedger() {
  if (typeof ensureCashAndTransferPaymentMethods === 'function') {
    ensureCashAndTransferPaymentMethods(state);
  }
  const expTxs = state.expenseTransactions || [];
  if (!expTxs.length) return;

  const curKey = ymKey(state.currentYear, state.currentMonth);
  const cutoffIso = getActiveCutoffDateISO();
  const billByProd = new Map();
  const perfByProd = new Map();
  const billPerfByProd = new Map();
  const unpaidByMethod = new Map();

  expTxs.forEach(tx => {
    if (!tx || !tx.date || !tx.payInst || !tx.payType || !tx.payProd) return;
    if (tx.date > cutoffIso) return;
    const pKey = `${tx.payInst}|${tx.payType}|${tx.payProd}`;
    const mKey = `${tx.payInst}|${tx.payType}`;
    const eff = getExpenseMonthlyEffects(tx, cutoffIso);

    if (!billByProd.has(pKey)) billByProd.set(pKey, {});
    const bMap = billByProd.get(pKey);
    Object.entries(eff.billByYM).forEach(([mk, amt]) => {
      if (!amt) return;
      bMap[mk] = (bMap[mk] || 0) + amt;
      if (mk > curKey) {
        unpaidByMethod.set(mKey, (unpaidByMethod.get(mKey) || 0) + amt);
      }
    });

    // v38.20.1: 온누리상품권 차감 결제 시 연결된 상품권(제로페이 › 온누리 등) 사용 이력에도 반영
    if (tx.isOnnuriPay && !tx.isVoucherCharge && tx.onnuriVoucherGroup && tx.onnuriVoucherItem) {
      const vKey = `${tx.onnuriVoucherGroup}|상품권/선불|${tx.onnuriVoucherItem}`;
      if (!billByProd.has(vKey)) billByProd.set(vKey, {});
      const vbMap = billByProd.get(vKey);
      Object.entries(eff.catByYM || {}).forEach(([mk, amt]) => {
        if (!amt) return;
        vbMap[mk] = (vbMap[mk] || 0) + amt;
      });
    }

    if (!perfByProd.has(pKey)) perfByProd.set(pKey, {});
    const pfMap = perfByProd.get(pKey);
    Object.entries(eff.perfByYM).forEach(([mk, amt]) => {
      if (!amt) return;
      pfMap[mk] = (pfMap[mk] || 0) + amt;
    });

    if (!billPerfByProd.has(pKey)) billPerfByProd.set(pKey, {});
    const bpfMap = billPerfByProd.get(pKey);
    Object.entries(eff.billPerfByYM || {}).forEach(([mk, amt]) => {
      if (!amt) return;
      bpfMap[mk] = (bpfMap[mk] || 0) + amt;
    });
  });

  (state.paymentHierarchy || []).forEach(inst => {
    (inst.methods || []).forEach(m => {
      const mKey = `${inst.name}|${m.name}`;
      if (m.isCredit) {
        m.creditUsed = Math.max(0, Math.round(unpaidByMethod.get(mKey) || 0));
      }
      (m.products || []).forEach(p => {
        const pKey = `${inst.name}|${m.name}|${p.name}`;
        p.history = billByProd.has(pKey) ? billByProd.get(pKey) : {};
        p.perfHistory = isPrevBillPerfBasis(p)
          ? (billPerfByProd.has(pKey) ? billPerfByProd.get(pKey) : {})
          : (perfByProd.has(pKey) ? perfByProd.get(pKey) : {});
      });
    });
  });
}

/* ================= VIRTUAL RENT INCOME AUTO-ENGINE (v18) =================
   Generates monthly virtual (book-only, no-cashflow) rental income on each contract day
   from 임대보증금 debts using 전월세전환율, and reflects book income in '임대소득'.
*/
function recomputeVirtualRentIncome() {
  // v37.82: 가상임대수익 장부 생성을 중단하고 실제 현금흐름 기준으로 통일
  // (전세 보증금의 경제적 가치는 자산·부채 분석의 무이자 레버리지 절감효과로 단일 반영 · 백업 호환성을 위해 빈 배열 유지)
  state.virtualIncomeTransactions = [];

  // Sync active 보증금 debts (start - repay, regardless of rate or endDate) onto matching realestate items in assetDetails
  const reGrp = (state.assetDetails || []).find(g => g.type === 'realestate');
  const activeCutoffYM = ymKey(state.currentYear, state.currentMonth);
  if (reGrp && Array.isArray(reGrp.items) && reGrp.items.length) {
    const depByProp = {};
    let unassignedDep = 0;
    const normStr = s => String(s || '').replace(/\s+/g, '').toLowerCase();

    const allDepositDebts = (state.debtTransactions || []).filter(tx =>
      ((/보증금|전세|임대/.test(String(tx.category || ''))) || Boolean((tx.propertyName || '').trim()))
      && (Number(tx.amount) || 0) > 0
    );

    const activeCutoffIso = getActiveCutoffDateISO();
    allDepositDebts.forEach(tx => {
      const act = tx.action || 'start';
      if (tx.startDate && tx.startDate > activeCutoffIso) return;

      const delta = (act === 'repay' ? -1 : 1) * (Number(tx.amount) || 0);
      const rawProp = (tx.propertyName || '').trim();
      let matchedItem = null;

      if (rawProp) {
        const nProp = normStr(rawProp);
        matchedItem = reGrp.items.find(it => it.name === rawProp)
          || reGrp.items.find(it => normStr(it.name) === nProp)
          || reGrp.items.find(it => it.name && (normStr(it.name).includes(nProp) || nProp.includes(normStr(it.name))));
      }
      if (!matchedItem) {
        const textHint = normStr(`${tx.memo || ''} ${tx.creditor || ''} ${tx.account || ''}`);
        if (textHint) {
          matchedItem = reGrp.items.find(it => it.name && textHint.includes(normStr(it.name)));
        }
      }

      if (matchedItem) {
        depByProp[matchedItem.name] = (depByProp[matchedItem.name] || 0) + delta;
      } else {
        unassignedDep += delta;
      }
    });

    // Fallback: if no debtTransactions exist for 보증금, check Dashboard debt category '임대보증금'
    if (!allDepositDebts.length && reGrp.items.length === 1) {
      const depCat = (state.categories.debt || []).find(c => c.id === 'dbt_1' || /보증금/.test(String(c.name || '')));
      if (depCat) {
        const catVal = getCatValue(depCat, state.currentYear, state.currentMonth);
        if (catVal > 0) unassignedDep += catVal;
      }
    }

    const activeReItems = reGrp.items.filter(it => !it.acqDate || it.acqDate.slice(0, 7) <= activeCutoffYM);
    if (unassignedDep !== 0) {
      if (activeReItems.length === 1) {
        depByProp[activeReItems[0].name] = (depByProp[activeReItems[0].name] || 0) + unassignedDep;
      } else if (reGrp.items.length === 1) {
        depByProp[reGrp.items[0].name] = (depByProp[reGrp.items[0].name] || 0) + unassignedDep;
      }
    }

    reGrp.items.forEach(it => {
      if (depByProp[it.name] !== undefined) {
        it.deposit = Math.max(0, depByProp[it.name]);
      } else if (it.sourceAssetTxId) {
        it.deposit = 0;
      }
    });
  }

  // v37.82: Dashboard '사업소득' (inc_3)에는 실제 현금수입(incomeTransactions)만 반영 (가상수익 미합산)
  const rentCat = (state.categories.income || []).find(c => c.id === 'inc_3' || c.name === '사업소득' || c.name === '임대소득');
  if (rentCat) {
    const baseMap = (rentCat.baseHistory && typeof rentCat.baseHistory === 'object') ? rentCat.baseHistory : {};
    const manualBizByYM = {};
    (state.incomeTransactions || []).forEach(tx => {
      if (tx.cat1 !== '사업소득') return;
      const ym = (tx.date || '').slice(0, 7);
      if (!ym) return;
      manualBizByYM[ym] = (manualBizByYM[ym] || 0) + (Number(tx.amount) || 0);
    });
    const allKeys = new Set([
      ...Object.keys(baseMap),
      ...Object.keys(manualBizByYM),
      ...Object.keys(rentCat.history || {}),
      ymKey(state.currentYear, state.currentMonth)
    ]);
    const nextHistory = {};
    allKeys.forEach(k => {
      nextHistory[k] = (Number(baseMap[k]) || 0) + (Number(manualBizByYM[k]) || 0);
    });
    rentCat.history = nextHistory;
    if (typeof rentCat.reason === 'string' && rentCat.reason.includes('가상수익')) {
      rentCat.reason = '';
    }
  }

  if (typeof syncRealEstateItemsWithLeases === 'function') {
    syncRealEstateItemsWithLeases();
  }
}

/* ================= REAL ESTATE LEASE CONTRACT ENGINE (v36.80) =================
   Manages leaseContracts (전세/반전세/월세/단기임대), property-level business VAT status,
   deposit debt auto-sync, monthly/lump-sum rent collection confirmation, and contract fees.
*/
function getPropertyBizTaxType(propertyName) {
  const reGrp = (state.assetDetails || []).find(g => g.type === 'realestate' || g.catId === 'ast_re');
  if (!reGrp || !Array.isArray(reGrp.items)) return 'none';
  const hit = reGrp.items.find(it => it && it.name === propertyName);
  return (hit && hit.bizTaxType) || 'none';
}

function getBizTaxLabel(bizTaxType) {
  if (bizTaxType === 'general') return '일반과세자(VAT 10%)';
  if (bizTaxType === 'simplified') return '간이과세자';
  return '비사업자(면세)';
}

function resolveLeaseBizTaxType(lease, fallbackPropBizTax = null) {
  if (lease && (lease.bizTaxType === 'none' || lease.bizTaxType === 'general' || lease.bizTaxType === 'simplified')) {
    return lease.bizTaxType;
  }
  // v36.80 legacy fallback: if a saved contract already used VAT, preserve 'general' even if property later closed business
  if (lease && (lease.vatMode === 'excluded' || lease.vatMode === 'included')) {
    return 'general';
  }
  return fallbackPropBizTax !== null ? fallbackPropBizTax : getPropertyBizTaxType(lease && lease.propertyName);
}

function calcLeaseBillingAmounts(lease, overrideBizTax = null) {
  const rent = Math.max(0, Number(lease && lease.monthlyRent) || 0);
  const mgmt = Math.max(0, Number(lease && lease.fixedMgmtFee) || 0);
  const bizType = overrideBizTax !== null ? overrideBizTax : resolveLeaseBizTaxType(lease);
  const vatAllowed = bizType === 'general' || bizType === 'simplified';
  const vMode = vatAllowed ? ((lease && lease.vatMode) || 'none') : 'none';

  let supply = rent;
  let vat = 0;
  let totalRent = rent;
  if (rent > 0 && vMode === 'excluded') {
    supply = rent;
    vat = Math.round(rent * 0.1);
    totalRent = supply + vat;
  } else if (rent > 0 && vMode === 'included') {
    totalRent = rent;
    supply = Math.round(rent / 1.1);
    vat = totalRent - supply;
  }
  return {
    bizType,
    vatAllowed,
    vatMode: vMode,
    supply,
    vat,
    totalRent,
    mgmt,
    totalCollect: totalRent + mgmt
  };
}

function getLeaseTotalFees(lease) {
  if (!lease) return 0;
  return Math.max(0, Number(lease.brokerageFee) || 0)
    + Math.max(0, Number(lease.platformFee) || 0)
    + Math.max(0, Number(lease.otherFee) || 0);
}

function calcLeaseDDay(endDateIso, refIso = null) {
  if (!endDateIso) return null;
  const base = refIso || getTodayISO();
  const [y1, m1, d1] = base.split('-').map(Number);
  const [y2, m2, d2] = endDateIso.split('-').map(Number);
  if (!y1 || !y2) return null;
  const t1 = Date.UTC(y1, (m1 || 1) - 1, d1 || 1);
  const t2 = Date.UTC(y2, (m2 || 1) - 1, d2 || 1);
  return Math.round((t2 - t1) / 86400000);
}

function syncLeaseDepositDebt(lease) {
  if (!lease || !lease.id) return;
  if (!Array.isArray(state.debtTransactions)) state.debtTransactions = [];

  const dep = Math.max(0, Number(lease.deposit) || 0);
  const convRate = Number(lease.conversionRate) >= 0 ? Number(lease.conversionRate) : (Number(state.rentConversionRate) || 0);
  const startIdx = state.debtTransactions.findIndex(t => t && t.sourceLeaseId === lease.id && (t.action || 'start') === 'start');
  const repayIdx = state.debtTransactions.findIndex(t => t && t.sourceLeaseId === lease.id && t.action === 'repay');

  if (dep <= 0) {
    state.debtTransactions = state.debtTransactions.filter(t => !(t && t.sourceLeaseId === lease.id));
    return;
  }

  const startId = startIdx >= 0 ? state.debtTransactions[startIdx].id : `dtx_l_${lease.id}`;
  const startObj = {
    id: startId,
    sourceLeaseId: lease.id,
    action: 'start',
    adjustMode: '',
    startDate: lease.startDate || getTodayISO(),
    endDate: lease.endDate || '',
    debtor: lease.user || (state.users && state.users[0] && state.users[0].name) || '본인',
    creditor: lease.tenantName || '',
    category: '임대보증금',
    propertyName: lease.propertyName || '',
    bank: lease.depositBank || '사인간거래',
    account: lease.depositAcct || '계좌이체',
    amount: dep,
    rate: convRate,
    repayType: 'bullet',
    creditLimit: 0,
    interestDay: 0,
    interestMode: '',
    loanKind: '',
    collateralType: '',
    collateralAsset: '',
    targetDebtId: '',
    repayMode: '',
    payBank: '',
    payAccount: '',
    memo: `[임대계약] ${lease.leaseType || '임대'}${lease.tenantName ? ` · ${lease.tenantName}` : ''}`,
    createdAt: startIdx >= 0 ? (state.debtTransactions[startIdx].createdAt || Date.now()) : (lease.createdAt || Date.now())
  };

  if (startIdx >= 0) state.debtTransactions[startIdx] = startObj;
  else state.debtTransactions.push(startObj);

  const isClosed = lease.status === 'ended' || lease.status === 'renewed';
  const returnDate = lease.depositReturnDate || lease.endDate || '';
  if (isClosed && returnDate) {
    const repayObj = {
      id: repayIdx >= 0 ? state.debtTransactions[repayIdx].id : `dtx_lr_${lease.id}`,
      sourceLeaseId: lease.id,
      action: 'repay',
      adjustMode: '',
      startDate: returnDate,
      endDate: '',
      debtor: startObj.debtor,
      creditor: startObj.creditor,
      category: '임대보증금',
      propertyName: startObj.propertyName,
      bank: startObj.bank,
      account: startObj.account,
      amount: dep,
      rate: 0,
      repayType: 'bullet',
      creditLimit: 0,
      interestDay: 0,
      interestMode: '',
      loanKind: '',
      collateralType: '',
      collateralAsset: '',
      targetDebtId: startId,
      repayMode: 'maturity',
      payBank: '',
      payAccount: '',
      memo: lease.status === 'renewed' ? `[재계약 정산] ${lease.tenantName || '임차인'} 보증금 승계` : `[퇴거 반환] ${lease.tenantName || '임차인'} 보증금 반환`,
      createdAt: repayIdx >= 0 ? (state.debtTransactions[repayIdx].createdAt || Date.now()) : (Date.now() + 1)
    };
    const curRepayIdx = state.debtTransactions.findIndex(t => t && t.sourceLeaseId === lease.id && t.action === 'repay');
    if (curRepayIdx >= 0) state.debtTransactions[curRepayIdx] = repayObj;
    else state.debtTransactions.push(repayObj);
  } else if (repayIdx >= 0) {
    state.debtTransactions = state.debtTransactions.filter(t => !(t && t.sourceLeaseId === lease.id && t.action === 'repay'));
  }
}

function addMonthsToIso(iso, addMo) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return iso;
  const total = (y * 12 + (m - 1)) + addMo;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  const nd = Math.min(d, daysInMonth(ny, nm));
  return `${ny}-${pad2(nm)}-${pad2(nd)}`;
}

function addDaysToIso(iso, addDays) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return iso;
  const dt = new Date(Date.UTC(y, m - 1, d + addDays));
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
}

function diffDaysIso(isoA, isoB) {
  if (!isoA || !isoB) return 0;
  const [y1, m1, d1] = isoA.split('-').map(Number);
  const [y2, m2, d2] = isoB.split('-').map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000);
}

function getLeaseScheduleItems(lease, upToYM = null) {
  if (!lease || !lease.id || !lease.startDate) return [];
  const bill = calcLeaseBillingAmounts(lease);
  if (bill.totalCollect <= 0) return [];

  const cutoffYM = upToYM || ymKey(state.currentYear, state.currentMonth);
  const incList = state.incomeTransactions || [];
  const findPaid = (tKey) => incList.find(t => t && t.sourceLeaseId === lease.id && t.leaseTargetKey === tKey) || null;
  const payTiming = lease.payTiming === 'postpaid' ? 'postpaid' : 'prepaid';
  const timingLabel = payTiming === 'postpaid' ? '후불' : '선불';

  if (lease.rentCycle === 'lump_sum') {
    const dueDate = payTiming === 'postpaid'
      ? (lease.depositReturnDate || lease.endDate || lease.startDate)
      : lease.startDate;
    const ym = (dueDate || '').slice(0, 7);
    if (!ym || ym > cutoffYM) return [];
    const paidTx = findPaid('lump');
    return [{
      leaseId: lease.id,
      propertyName: lease.propertyName,
      tenantName: lease.tenantName || '',
      leaseType: lease.leaseType || '단기임대',
      platform: lease.platform || '',
      payTiming,
      targetKey: 'lump',
      periodRange: `${lease.startDate.slice(2)}~${(lease.endDate || '').slice(2)}`,
      label: `${dueDate} (${timingLabel} · 일시정산)`,
      dueDate,
      ym,
      ...bill,
      paid: !!paidTx,
      paidTx
    }];
  }

  const endLim = lease.depositReturnDate || lease.endDate || `${cutoffYM}-31`;
  const [sy, sm, sd] = lease.startDate.split('-').map(Number);
  if (!sy || !sm || !sd) return [];

  const payDay = Math.max(1, Math.min(31, Number(lease.payDay) || sd || 1));
  const items = [];
  const seenKeys = new Set();

  for (let k = 0; k < 120; k++) {
    const periodStart = addMonthsToIso(lease.startDate, k);
    if (lease.startDate === endLim ? periodStart > endLim : periodStart >= endLim) break;

    const nextStart = addMonthsToIso(lease.startDate, k + 1);
    const rawPeriodEnd = addDaysToIso(nextStart, -1);
    const periodEnd = rawPeriodEnd <= endLim ? rawPeriodEnd : endLim;

    let dueY, dueM, dueDate;
    if (payTiming === 'prepaid') {
      [dueY, dueM] = periodStart.split('-').map(Number);
      const d = Math.min(payDay, daysInMonth(dueY, dueM));
      dueDate = `${dueY}-${pad2(dueM)}-${pad2(d)}`;
      if (k === 0 && dueDate < lease.startDate) {
        dueDate = lease.startDate;
      }
    } else {
      // 후불: 해당 이용기간 종료월 기준 납입일 (단, 익월 초 납입인 경우 다음달로 이월)
      [dueY, dueM] = rawPeriodEnd.split('-').map(Number);
      let d = Math.min(payDay, daysInMonth(dueY, dueM));
      dueDate = `${dueY}-${pad2(dueM)}-${pad2(d)}`;
      if (diffDaysIso(dueDate, rawPeriodEnd) > 15) {
        dueM += 1;
        if (dueM > 12) { dueM = 1; dueY += 1; }
        d = Math.min(payDay, daysInMonth(dueY, dueM));
        dueDate = `${dueY}-${pad2(dueM)}-${pad2(d)}`;
      }
    }

    const ym = dueDate.slice(0, 7);
    if (ym > cutoffYM) break;

    let tKey = ym;
    if (seenKeys.has(tKey)) tKey = `${ym}#${k + 1}`;
    seenKeys.add(tKey);

    const paidTx = findPaid(tKey);
    const pShort = `${periodStart.slice(5).replace('-', '/') }~${periodEnd.slice(5).replace('-', '/')}`;
    const dueDayNum = Number(dueDate.slice(8, 10));
    items.push({
      leaseId: lease.id,
      propertyName: lease.propertyName,
      tenantName: lease.tenantName || '',
      leaseType: lease.leaseType || '월세',
      platform: lease.platform || '',
      payTiming,
      targetKey: tKey,
      periodRange: pShort,
      label: `${dueY}.${pad2(dueM)} (${dueDayNum}일 ${timingLabel} · ${pShort}분)`,
      dueDate,
      ym,
      ...bill,
      paid: !!paidTx,
      paidTx
    });
  }
  return items;
}

function getAllPendingLeaseCollections(y, m, filterUserFn = null) {
  const curYM = ymKey(y, m);
  const primaryUser = (state.users && state.users[0] && state.users[0].name) || '본인';
  const passUser = (u) => typeof filterUserFn === 'function' ? filterUserFn(u || primaryUser) : true;
  const leases = (state.leaseContracts || []).filter(l => l && passUser(l.user));
  const pending = [];
  const curMonthAll = [];
  leases.forEach(lease => {
    const sched = getLeaseScheduleItems(lease, curYM);
    sched.forEach(item => {
      if (item.ym === curYM) curMonthAll.push(item);
      if (!item.paid && (lease.status === 'active' || item.ym === curYM)) {
        pending.push(item);
      }
    });
  });
  pending.sort((a, b) => (b.dueDate || '').localeCompare(a.dueDate || ''));
  return { pending, curMonthAll };
}

function confirmLeaseRentCollection(leaseId, targetKey, collectDateIso = null) {
  const lease = (state.leaseContracts || []).find(l => l && l.id === leaseId);
  if (!lease) return { ok: false, error: '계약 정보를 찾을 수 없습니다.' };
  if (!Array.isArray(state.incomeTransactions)) state.incomeTransactions = [];

  const dup = state.incomeTransactions.find(t => t && t.sourceLeaseId === leaseId && t.leaseTargetKey === targetKey);
  if (dup) return { ok: false, error: '이미 수납 확인된 회차입니다.' };

  const bill = calcLeaseBillingAmounts(lease);
  if (bill.totalCollect <= 0) return { ok: false, error: '수납할 임대료/관리비가 없습니다.' };

  const schedItem = getLeaseScheduleItems(lease, '9999-12').find(s => s.targetKey === targetKey) || null;
  const payTiming = lease.payTiming === 'postpaid' ? 'postpaid' : 'prepaid';
  const timingLabel = payTiming === 'postpaid' ? '후불' : '선불';
  const payDay = Math.max(1, Math.min(31, Number(lease.payDay) || Number((lease.startDate || '').slice(8, 10)) || 1));
  let dt = collectDateIso;
  if (!dt) {
    if (schedItem && schedItem.dueDate) dt = schedItem.dueDate;
    else if (targetKey === 'lump') dt = (payTiming === 'postpaid' ? (lease.endDate || lease.startDate) : lease.startDate) || getTodayISO();
    else {
      const cleanYM = String(targetKey).split('#')[0];
      const [yy, mm] = cleanYM.split('-').map(Number);
      dt = `${yy}-${pad2(mm)}-${pad2(Math.min(payDay, daysInMonth(yy, mm)))}`;
    }
  }

  const periodTag = targetKey === 'lump'
    ? `${lease.startDate}~${lease.endDate || ''} ${timingLabel}`
    : `${String(targetKey).split('#')[0]} ${timingLabel}${schedItem && schedItem.periodRange ? `(${schedItem.periodRange}분)` : ''}`;
  const vatTag = bill.vat > 0 ? ` (공급 ${fmtCompact(bill.supply)} + VAT ${fmtCompact(bill.vat)})` : '';
  const platformTag = lease.platform ? `[${lease.platform}] ` : '';
  const bank = lease.depositBank || '현금';
  const account = lease.depositAcct || '현금';
  const nowTs = Date.now();

  if (bill.totalRent > 0) {
    state.incomeTransactions.push({
      id: `itx_lease_${nowTs}_${Math.random().toString(36).slice(2, 6)}`,
      date: dt,
      user: lease.user || '본인',
      cat1: '사업소득',
      cat2: '임대월세',
      bank,
      account,
      amount: bill.totalRent,
      includeTax: true,
      sourceLeaseId: lease.id,
      leaseTargetKey: targetKey,
      leasePropertyName: lease.propertyName || '',
      leaseSupplyAmt: bill.supply,
      leaseVatAmt: bill.vat,
      memo: `${platformTag}${lease.propertyName || '임대'} ${periodTag} ${lease.leaseType === '단기임대' ? '단기임대' : '월세'}${lease.tenantName ? ` (${lease.tenantName})` : ''}${vatTag}`,
      createdAt: nowTs
    });
  }

  if (bill.mgmt > 0) {
    state.incomeTransactions.push({
      id: `itx_lmgmt_${nowTs + 1}_${Math.random().toString(36).slice(2, 6)}`,
      date: dt,
      user: lease.user || '본인',
      cat1: '사업소득',
      cat2: '관리비정산',
      bank,
      account,
      amount: bill.mgmt,
      includeTax: false,
      sourceLeaseId: lease.id,
      leaseTargetKey: `${targetKey}:mgmt`,
      leasePropertyName: lease.propertyName || '',
      memo: `${lease.propertyName || '임대'} ${periodTag} 관리비 정산${lease.tenantName ? ` (${lease.tenantName})` : ''}`,
      createdAt: nowTs + 1
    });
  }

  recomputeAllDerivedLedgers();
  saveState();
  return { ok: true, totalCollect: bill.totalCollect, vat: bill.vat };
}

function undoLeaseRentCollection(leaseId, targetKey) {
  const before = (state.incomeTransactions || []).length;
  state.incomeTransactions = (state.incomeTransactions || []).filter(t =>
    !(t && t.sourceLeaseId === leaseId && (t.leaseTargetKey === targetKey || t.leaseTargetKey === `${targetKey}:mgmt`))
  );
  if (state.incomeTransactions.length === before) return false;
  recomputeAllDerivedLedgers();
  saveState();
  return true;
}

function recordLeaseFeeAsExpense(leaseId) {
  const lease = (state.leaseContracts || []).find(l => l && l.id === leaseId);
  if (!lease) return { ok: false, error: '계약 정보를 찾을 수 없습니다.' };
  const totalFees = getLeaseTotalFees(lease);
  if (totalFees <= 0) return { ok: false, error: '등록된 계약 수수료·비용이 없습니다.' };
  if (!Array.isArray(state.expenseTransactions)) state.expenseTransactions = [];
  const exists = state.expenseTransactions.some(t => t && t.sourceLeaseFeeId === leaseId);
  if (exists) return { ok: false, error: '이미 지출 내역으로 반영된 계약 비용입니다.' };

  const parts = [];
  if (Number(lease.brokerageFee) > 0) parts.push(`중개 ${fmtCompact(lease.brokerageFee)}`);
  if (Number(lease.platformFee) > 0) parts.push(`플랫폼 ${fmtCompact(lease.platformFee)}`);
  if (Number(lease.otherFee) > 0) parts.push(`기타 ${fmtCompact(lease.otherFee)}`);

  const hasBank = lease.depositBank && lease.depositBank !== '현금' && lease.depositAcct && lease.depositAcct !== '현금';
  state.expenseTransactions.push({
    id: `etx_lfee_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    date: lease.startDate || getTodayISO(),
    user: lease.user || '본인',
    cat1: '세금/납부',
    cat2: '납부',
    cat3: '수수료',
    payType: hasBank ? '계좌이체' : '현금',
    payInst: hasBank ? lease.depositBank : '현금',
    payProd: hasBank ? lease.depositAcct : '현금',
    amount: totalFees,
    benefit: 0,
    benefitAuto: false,
    netAmount: totalFees,
    includeTax: false,
    syncAccountBalance: hasBank,
    sourceLeaseFeeId: lease.id,
    memo: `[임대계약 비용] ${lease.propertyName || ''} ${lease.tenantName || ''} (${parts.join(' · ')})`.trim(),
    createdAt: Date.now()
  });

  recomputeAllDerivedLedgers();
  saveState();
  return { ok: true, amount: totalFees };
}

function recordPropertyVatClawbackAsExpense(propertyName) {
  const reGrp = (state.assetDetails || []).find(g => g.type === 'realestate' || g.catId === 'ast_re');
  const item = reGrp && Array.isArray(reGrp.items) ? reGrp.items.find(it => it && it.name === propertyName) : null;
  if (!item) return { ok: false, error: '물건 정보를 찾을 수 없습니다.' };
  const amt = Math.max(0, Number(item.vatClawbackAmt) || 0);
  if (amt <= 0) return { ok: false, error: '등록된 부가세 환입 납부액이 없습니다.' };
  if (!Array.isArray(state.expenseTransactions)) state.expenseTransactions = [];
  const exists = state.expenseTransactions.some(t => t && t.sourceReVatClawbackProp === propertyName);
  if (exists) return { ok: false, error: '이미 지출 내역에 반영된 부가세 환입금입니다.' };

  const primaryUser = (state.users && state.users[0] && state.users[0].name) || '본인';
  state.expenseTransactions.push({
    id: `etx_vclaw_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    date: item.bizClosedDate || getTodayISO(),
    user: primaryUser,
    cat1: '세금/납부',
    cat2: '세금',
    cat3: '국세',
    payType: '현금',
    payInst: '현금',
    payProd: '현금',
    amount: amt,
    benefit: 0,
    benefitAuto: false,
    netAmount: amt,
    includeTax: false,
    syncAccountBalance: false,
    sourceReVatClawbackProp: propertyName,
    memo: `[사업자 폐업 부가세환입] ${propertyName}${item.bizHistoryNote ? ` (${item.bizHistoryNote})` : ''}`,
    createdAt: Date.now()
  });

  recomputeAllDerivedLedgers();
  saveState();
  return { ok: true, amount: amt };
}

function computeLeaseContractStats(lease) {
  const collectedTxs = (state.incomeTransactions || []).filter(t => t && t.sourceLeaseId === lease.id);
  const collectedGross = collectedTxs.reduce((s, t) => s + (Number(t.amount) || 0), 0);
  const collectedVat = collectedTxs.reduce((s, t) => s + (Number(t.leaseVatAmt) || 0), 0);
  const totalFees = getLeaseTotalFees(lease);
  const feeRecorded = (state.expenseTransactions || []).some(t => t && t.sourceLeaseFeeId === lease.id);
  const netCashProfit = collectedGross - collectedVat - totalFees;
  return {
    collectedCount: collectedTxs.filter(t => !String(t.leaseTargetKey || '').endsWith(':mgmt')).length,
    collectedGross,
    collectedVat,
    totalFees,
    feeRecorded,
    netCashProfit
  };
}

function syncRealEstateItemsWithLeases() {
  const reGrp = (state.assetDetails || []).find(g => g.type === 'realestate' || g.catId === 'ast_re');
  if (!reGrp || !Array.isArray(reGrp.items)) return;
  const allLeases = state.leaseContracts || [];
  const curYM = ymKey(state.currentYear, state.currentMonth);
  const todayIso = getTodayISO();

  reGrp.items.forEach(it => {
    if (!it) return;
    if (!it.bizTaxType) it.bizTaxType = 'none';
    const propLeases = allLeases.filter(l => l && l.propertyName === it.name);
    if (!propLeases.length) {
      it._leaseCount = 0;
      it._activeLease = null;
      it._leaseDDay = null;
      it._pendingRentCount = 0;
      return;
    }
    const activeLeases = propLeases
      .filter(l => l.status === 'active')
      .sort((a, b) => (b.startDate || '').localeCompare(a.startDate || ''));
    const primary = activeLeases[0] || null;
    it._leaseCount = propLeases.length;
    it._activeLease = primary;
    it._leaseDDay = (primary && primary.endDate) ? calcLeaseDDay(primary.endDate, todayIso) : null;

    if (primary) {
      const bill = calcLeaseBillingAmounts(primary);
      it.monthlyRent = primary.rentCycle === 'lump_sum' ? 0 : bill.totalRent;
    }

    let pendingCnt = 0;
    propLeases.forEach(l => {
      if (l.status !== 'active') return;
      const sched = getLeaseScheduleItems(l, curYM);
      pendingCnt += sched.filter(s => !s.paid).length;
    });
    it._pendingRentCount = pendingCnt;
  });
}

function getVirtualIncomeForMonth(y, m) {
  const key = ymKey(y, m);
  return (state.virtualIncomeTransactions || [])
    .filter(v => (v.date || '').startsWith(key))
    .reduce((s, v) => s + (Number(v.amount) || 0), 0);
}

// v37.31: KRX 금현물 계좌 판별 (계좌/상품/해시태그 기준만 검사해 일반계좌 내 KRX금현물 ETF 오분류 방지)
function isGoldSpotInvestAccount(accInfo, tx = null) {
  const textPool = [
    accInfo && accInfo.productName,
    accInfo && accInfo.account,
    accInfo && Array.isArray(accInfo.hashtags) ? accInfo.hashtags.join(' ') : '',
    tx && tx.productName,
    tx && tx.account
  ].filter(Boolean).join(' ');
  return /(금현물|KRX\s*금|골드\s*현물|gold\s*spot)/i.test(textPool);
}

function isTaxExemptInvestAccount(accInfo, tx = null) {
  if (accInfo && (accInfo.isPension || accInfo.groupCatId === 'ast_pen')) return true;
  if (tx && tx.groupCatId === 'ast_pen') return true;
  // v37.31: KRX 금현물 계좌 매매차익 비과세 (단, 예탁금이용료 등 이자소득 과세 버킷 classifySecAccountTaxBucket은 'taxable' 유지)
  if (isGoldSpotInvestAccount(accInfo, tx)) return true;
  const textPool = [
    accInfo && accInfo.productName,
    accInfo && accInfo.account,
    accInfo && Array.isArray(accInfo.hashtags) ? accInfo.hashtags.join(' ') : '',
    tx && tx.productName,
    tx && tx.account
  ].filter(Boolean).join(' ');
  return /(ISA|연금|IRP|퇴직연금)/i.test(textPool);
}

function getSecuritiesCapitalGainMapByYM(filterUserFn = null) {
  const map = {};
  const cutoffIso = getActiveCutoffDateISO();
  const primaryUser = (state.users && state.users[0] && state.users[0].name) || '본인';
  (state.secTransactions || []).forEach(tx => {
    if (tx.txType !== 'sell') return;
    if (tx.date && tx.date > cutoffIso) return;
    const accInfo = (state.investAccounts || []).find(a => a.institution === tx.institution && a.account === tx.account);
    if (isTaxExemptInvestAccount(accInfo, tx)) return;
    if (typeof filterUserFn === 'function' && !filterUserFn(tx.user || primaryUser)) return;
    const ym = (tx.date || '').slice(0, 7);
    if (!ym) return;
    const gain = Number(tx._realizedGain) || 0;
    if (gain === 0) return;
    map[ym] = (map[ym] || 0) + gain;
  });
  return map;
}

function recomputeSecuritiesCapitalGainIncome() {
  const capCat = (state.categories.income || []).find(c => c.id === 'inc_4' || c.name === '양도·기타소득');
  if (!capCat) return;

  const capByYM = getSecuritiesCapitalGainMapByYM(null);
  const fxByYM = typeof getFxRealizedGainMapByYM === 'function' ? getFxRealizedGainMapByYM(null) : {};
  const cutoffIso = getActiveCutoffDateISO();
  const manualCapByYM = {};
  (state.incomeTransactions || []).forEach(tx => {
    if (tx.cat1 !== '양도·기타소득') return;
    if (tx.date && tx.date > cutoffIso) return;
    const ym = (tx.date || '').slice(0, 7);
    if (!ym) return;
    manualCapByYM[ym] = (manualCapByYM[ym] || 0) + (Number(tx.amount) || 0);
  });

  const baseMap = (capCat.baseHistory && typeof capCat.baseHistory === 'object') ? capCat.baseHistory : {};
  const allKeys = new Set([
    ...Object.keys(baseMap),
    ...Object.keys(capByYM),
    ...Object.keys(fxByYM),
    ...Object.keys(manualCapByYM),
    ...Object.keys(capCat.history || {}),
    ymKey(state.currentYear, state.currentMonth)
  ]);

  const nextHistory = {};
  allKeys.forEach(k => {
    const baseVal = Number(baseMap[k]) || 0;
    const capVal = Math.max(0, Number(capByYM[k]) || 0);
    const fxVal = Math.max(0, Number(fxByYM[k]) || 0);
    const manVal = Number(manualCapByYM[k]) || 0;
    nextHistory[k] = baseVal + capVal + fxVal + manVal;
  });
  capCat.history = nextHistory;

  const curKey = ymKey(state.currentYear, state.currentMonth);
  const curCap = Number(capByYM[curKey]) || 0;
  const curFx = Math.max(0, Number(fxByYM[curKey]) || 0);
  if (curCap > 0 && curFx > 0) {
    capCat.reason = `증권 매매차익(+${fmtNum(curCap)}원)과 외화 환차익(+${fmtNum(curFx)}원)이 자동 합산되었습니다.`;
  } else if (curCap > 0) {
    capCat.reason = `일반 주식계좌 매도 양도차익(+${fmtNum(curCap)}원)이 양도·기타소득에 자동 합산되었습니다.`;
  } else if (curFx > 0) {
    capCat.reason = `외화 매도 실현 환차익(+${fmtNum(curFx)}원, 비과세)이 양도·기타소득에 자동 합산되었습니다.`;
  }
}

function getHoldingQtyAsOfDate(institution, account, itemName, asOfIso) {
  if (!institution || !account || !itemName) return 0;
  const cutoff = asOfIso || getTodayISO();
  let qty = 0;

  // 1) Base holdings
  (state.assetDetails || []).forEach(grp => {
    if (grp.catId !== 'ast_sec' && grp.catId !== 'ast_pen') return;
    (grp.baseItems || []).forEach(b => {
      if (b.institution === institution && b.account === account && b.name === itemName) {
        qty += Number(b.qty) || 0;
      }
    });
  });

  // 2) Replay buy/sell transactions up to asOfIso (inclusive)
  const txs = (state.secTransactions || [])
    .filter(tx => (tx.txType === 'buy' || tx.txType === 'sell')
      && tx.institution === institution
      && tx.account === account
      && tx.itemName === itemName
      && (tx.date || '') <= cutoff)
    .sort((a, b) => (a.date !== b.date ? (a.date || '').localeCompare(b.date || '') : (a.createdAt || 0) - (b.createdAt || 0)));

  txs.forEach(tx => {
    const q = Number(tx.qty) || 0;
    if (tx.txType === 'buy') qty += q;
    else if (tx.txType === 'sell') qty = Math.max(0, qty - q);
  });

  return Math.max(0, qty);
}

async function fetchLatestDividendPerShare(ticker) {
  const raw = String(ticker || '').trim().toUpperCase();
  if (!raw) return null;
  const krx = parseKrxCode(raw);
  const candidates = krx
    ? (krx.suffix ? [`${krx.code}.${krx.suffix}`] : [`${krx.code}.KS`, `${krx.code}.KQ`])
    : [raw];

  const tasks = candidates.map(sym => {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?interval=1mo&range=1y&events=div`;
    return fetchJsonViaProxies(url, 5500).then(data => {
      const result = data && data.chart && data.chart.result && data.chart.result[0];
      const divs = result && result.events && result.events.dividends;
      if (!divs || typeof divs !== 'object') throw new Error('no dividends');
      const arr = Object.values(divs)
        .filter(d => d && Number(d.amount) > 0)
        .sort((a, b) => (Number(b.date) || 0) - (Number(a.date) || 0));
      if (!arr.length) throw new Error('empty dividends');
      const latest = arr[0];
      const meta = result.meta || {};
      const isKrw = String(meta.currency || '').toUpperCase() === 'KRW' || sym.endsWith('.KS') || sym.endsWith('.KQ');
      const amt = isKrw ? Math.round(Number(latest.amount)) : Number(Number(latest.amount).toFixed(4));
      const dt = latest.date ? new Date(Number(latest.date) * 1000) : null;
      const dateIso = dt ? `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}` : '';
      return { amount: amt, date: dateIso, currency: isKrw ? 'KRW' : 'USD', ticker: sym };
    });
  });

  try {
    return await raceFirstSuccess(tasks);
  } catch (e) {
    return null;
  }
}

/* ================= BANK ACCOUNT 2-WAY BALANCE SYNC & CARD BILL PAYMENT ENGINE (v36.70) ================= */
function isRegisteredSecuritiesAcct(bank, account) {
  const b = String(bank || '').trim();
  const a = String(account || '').trim();
  if (!b || !a) return false;
  return (state.investAccounts || []).some(ia => ia.institution === b && ia.account === a);
}

/* ================= RECEIVABLE ACCOUNT ENGINE (v38.20.3) ================= */
function isReceivableAccount(bank, account) {
  const b = String(bank || '').trim();
  const a = String(account || '').trim();
  if (!b || !a) return false;
  for (const inst of (state.accountHierarchy || [])) {
    if (!inst || inst.isCardCompany || String(inst.name || '').trim() !== b) continue;
    for (const prod of (inst.products || [])) {
      for (const acc of (prod.accounts || [])) {
        if (acc && String(acc.name || '').trim() === a && !!acc.isReceivable) return true;
      }
    }
  }
  return false;
}

function getRegisteredReceivableAccounts() {
  const list = [];
  const seen = new Set();
  (state.accountHierarchy || []).forEach(inst => {
    if (!inst || inst.isCardCompany) return;
    const b = String(inst.name || '').trim();
    (inst.products || []).forEach(prod => {
      (prod.accounts || []).forEach(acc => {
        if (!acc || !acc.isReceivable) return;
        const a = String(acc.name || '').trim();
        if (!b || !a) return;
        const k = `${b}|${a}`;
        if (seen.has(k)) return;
        seen.add(k);
        list.push({ bank: b, account: a, isSecurities: false, isReceivable: true });
      });
    });
  });
  return list;
}

function saveReceivableSettlement({ bank, account, date, targetBank, targetAccount, amount, memo = '' }) {
  const amt = Math.round(Math.max(0, Number(amount) || 0));
  const rb = String(bank || '').trim();
  const ra = String(account || '').trim();
  const tb = String(targetBank || '').trim();
  const ta = String(targetAccount || '').trim();
  if (!rb || !ra || !tb || !ta || !(amt > 0)) return null;
  if (rb === tb && ra === ta) return null;
  if (!Array.isArray(state.assetTransactions)) state.assetTransactions = [];
  const primaryUser = (state.users && state.users[0] && state.users[0].name) || '본인';
  const dt = date || getTodayISO();
  const nowTs = Date.now();
  const pairId = `recsettle_${nowTs}_${Math.random().toString(36).slice(2, 6)}`;
  const userMemo = String(memo || '').trim();

  // 1) 미수금 계좌 차감 (dispose)
  state.assetTransactions.push({
    id: `atx_rso_${nowTs}_${Math.random().toString(36).slice(2, 5)}`,
    action: 'dispose',
    date: dt,
    owner: primaryUser,
    category: '유동성 (입출금/CMA)',
    bank: rb,
    account: ra,
    itemName: ra,
    amount: amt,
    rate: 0,
    isReceivableSettlementOut: true,
    settlementPairId: pairId,
    receivableTargetBank: tb,
    receivableTargetAccount: ta,
    memo: userMemo || `미수금 정산 회수 → ${tb} ${ta}`,
    createdAt: nowTs
  });

  // 2) 실제 입출금/CMA 계좌 입금 (acquire · 소득 미포함)
  state.assetTransactions.push({
    id: `atx_rsi_${nowTs}_${Math.random().toString(36).slice(2, 5)}`,
    action: 'acquire',
    date: dt,
    owner: primaryUser,
    category: '유동성 (입출금/CMA)',
    bank: tb,
    account: ta,
    itemName: ta,
    amount: amt,
    rate: 0,
    isReceivableSettlementIn: true,
    settlementPairId: pairId,
    receivableFromBank: rb,
    receivableFromAccount: ra,
    memo: userMemo || `미수금 정산 입금 (${rb} ${ra})`,
    createdAt: nowTs + 1
  });

  recomputeAllDerivedLedgers();
  saveState();
  return pairId;
}

function deleteReceivableSettlement(pairId) {
  if (!pairId || !Array.isArray(state.assetTransactions)) return false;
  const before = state.assetTransactions.length;
  state.assetTransactions = state.assetTransactions.filter(tx => !(tx && tx.settlementPairId === pairId));
  if (state.assetTransactions.length !== before) {
    recomputeAllDerivedLedgers();
    saveState();
    return true;
  }
  return false;
}

function getRegisteredLiquidAccounts(includeSecCma = false, includeReceivable = false) {
  const list = [];
  const seen = new Set();
  const pushAcct = (bank, account, isSec = false, isRec = false) => {
    const b = String(bank || '').trim();
    const a = String(account || '').trim();
    if (!b || !a) return;
    const recFlag = !!isRec || isReceivableAccount(b, a);
    if (recFlag && !includeReceivable) return;
    const k = `${b}|${a}`;
    if (seen.has(k)) return;
    seen.add(k);
    list.push({ bank: b, account: a, isSecurities: !!isSec, isReceivable: recFlag });
  };

  const exclRe = /외화|예적금|정기예금|적금|청약|대출|ISA|연금|IRP|펀드|금현물|KRX\s*금|보증금|사인간/i;
  const liqProdRe = /입출금|CMA|파킹|생활비|월급통장|보통예금|자유입출금/i;
  const liqAccRe = /입출금|CMA|파킹|생활비|우대통장|거래통장|보통예금|월급/i;

  (state.accountHierarchy || []).forEach(inst => {
    if (inst.isCardCompany || exclRe.test(String(inst.name || ''))) return;
    (inst.products || []).forEach(prod => {
      const tagsStr = typeof normalizeHashtags === 'function' ? normalizeHashtags(prod.hashtags).join(' ') : '';
      const pName = String(prod.name || '');
      const prodIsLiq = liqProdRe.test(tagsStr) || liqProdRe.test(pName);
      (prod.accounts || []).forEach(acc => {
        const aName = String(acc.name || '').trim();
        if (!aName) return;
        const isRec = !!acc.isReceivable;
        if (isRec) {
          if (includeReceivable) pushAcct(inst.name, aName, false, true);
          return;
        }
        if (exclRe.test(tagsStr) || exclRe.test(pName) || exclRe.test(aName)) return;
        const isSec = !!acc.isSecurities || isRegisteredSecuritiesAcct(inst.name, aName);
        if (isSec && !includeSecCma) return;
        if (prodIsLiq || liqAccRe.test(aName)) {
          pushAcct(inst.name, aName, isSec, false);
        }
      });
    });
  });

  // Always include 현금
  pushAcct('현금', '현금', false, false);

  // Include any cash accounts already present in assetTransactions
  (state.assetTransactions || []).forEach(tx => {
    const n = String(tx && tx.category || '').trim();
    if (!/유동성|입출금|CMA|파킹|현금/.test(n)) return;
    const b = (tx.bank || '직접입력').trim();
    const a = (tx.account || '기본 계좌').trim();
    const isSec = isRegisteredSecuritiesAcct(b, a);
    if (isSec && !includeSecCma) return;
    pushAcct(b, a, isSec, false);
  });

  return list;
}

function findCardBillPaymentTx(cardInst, billYM) {
  return (state.assetTransactions || []).find(tx =>
    tx && tx.isCardBillPayment && tx.cardInst === cardInst && tx.billYM === billYM
  ) || null;
}

function getDefaultCardBillAccount(cardInst) {
  const billTxs = (state.assetTransactions || [])
    .filter(tx => tx && tx.isCardBillPayment && tx.bank && tx.account)
    .sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || 0) - (a.createdAt || 0));
  const sameCard = billTxs.find(tx => tx.cardInst === cardInst);
  if (sameCard) return { bank: sameCard.bank, account: sameCard.account };
  if (billTxs.length) return { bank: billTxs[0].bank, account: billTxs[0].account };
  const accts = getRegisteredLiquidAccounts(true);
  const bankFirst = accts.find(a => a.bank !== '현금' && !a.isSecurities) || accts[0];
  return bankFirst ? { bank: bankFirst.bank, account: bankFirst.account } : { bank: '현금', account: '현금' };
}

function saveCardBillPayment({ cardInst, billYM, date, bank, account, amount, earnedPoints = 0, memo = '' }) {
  const amt = Math.round(Math.max(0, Number(amount) || 0));
  const pts = Math.round(Math.max(0, Number(earnedPoints) || 0));
  if (!cardInst || !billYM || !bank || !account || !(amt > 0)) return null;
  if (!Array.isArray(state.assetTransactions)) state.assetTransactions = [];
  const primaryUser = (state.users && state.users[0] && state.users[0].name) || '본인';
  const existing = findCardBillPaymentTx(cardInst, billYM);
  const finalMemo = String(memo || '').trim() || `${cardInst} ${billYM} 청구대금 출금${pts > 0 ? ` · 포인트 +${fmtNum(pts)}P` : ''}`;

  if (existing) {
    existing.date = date || existing.date || getTodayISO();
    existing.bank = bank;
    existing.account = account;
    existing.itemName = account;
    existing.amount = amt;
    existing.earnedPoints = pts;
    existing.hasEarnedPointsField = true;
    existing.memo = finalMemo;
    existing.updatedAt = Date.now();
  } else {
    state.assetTransactions.push({
      id: `atx_cbp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      action: 'dispose',
      date: date || getTodayISO(),
      owner: primaryUser,
      category: '유동성 (입출금/CMA)',
      bank,
      account,
      itemName: account,
      amount: amt,
      earnedPoints: pts,
      hasEarnedPointsField: true,
      rate: 0,
      isCardBillPayment: true,
      cardInst,
      billYM,
      memo: finalMemo,
      createdAt: Date.now()
    });
  }
  recomputeAllDerivedLedgers();
  saveState();
  return findCardBillPaymentTx(cardInst, billYM);
}

/* ================= USER MONTHLY SETTLEMENT ENGINE (v38.19) ================= */
function getDefaultUserSettlementRatio(userName) {
  const n = String(userName || '').trim();
  if (/가족|공동/.test(n)) return 50;
  return 100;
}

function getUserSettlementRatio(userName) {
  const n = String(userName || '').trim();
  if (!n) return 100;
  const map = (state && state.userSettlementRatios && typeof state.userSettlementRatios === 'object')
    ? state.userSettlementRatios
    : {};
  const raw = map[n];
  if (raw !== undefined && raw !== null && raw !== '' && Number.isFinite(Number(raw))) {
    return Math.max(0, Math.min(100, Number(raw)));
  }
  return getDefaultUserSettlementRatio(n);
}

function setUserSettlementRatio(userName, pct) {
  const n = String(userName || '').trim();
  if (!n) return 100;
  if (!state.userSettlementRatios || typeof state.userSettlementRatios !== 'object') {
    state.userSettlementRatios = {};
  }
  const clean = Math.max(0, Math.min(100, Math.round(Number(pct) * 10) / 10));
  state.userSettlementRatios[n] = Number.isFinite(clean) ? clean : getDefaultUserSettlementRatio(n);
  saveState();
  return state.userSettlementRatios[n];
}

function findUserSettlementTx(userName, settlementYM) {
  return (state.assetTransactions || []).find(tx =>
    tx && tx.isUserSettlement && tx.settlementUser === userName && tx.settlementYM === settlementYM
  ) || null;
}

function getDefaultUserSettlementAccount(userName) {
  const prevSame = (state.assetTransactions || [])
    .filter(tx => tx && tx.isUserSettlement && tx.settlementUser === userName && tx.bank && tx.account)
    .sort((a, b) => (b.date || '').localeCompare(a.date || '') || (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0));
  if (prevSame.length) return { bank: prevSame[0].bank, account: prevSame[0].account };

  const prevAny = (state.assetTransactions || [])
    .filter(tx => tx && tx.isUserSettlement && tx.bank && tx.account)
    .sort((a, b) => (b.date || '').localeCompare(a.date || '') || (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0));
  if (prevAny.length) return { bank: prevAny[0].bank, account: prevAny[0].account };

  const prevBill = (state.assetTransactions || [])
    .filter(tx => tx && tx.isCardBillPayment && tx.bank && tx.account)
    .sort((a, b) => (b.date || '').localeCompare(a.date || '') || (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0));
  if (prevBill.length) return { bank: prevBill[0].bank, account: prevBill[0].account };

  const accts = typeof getRegisteredLiquidAccounts === 'function' ? getRegisteredLiquidAccounts(true) : [];
  return accts.length ? { bank: accts[0].bank, account: accts[0].account } : { bank: '', account: '' };
}

function saveUserSettlementPayment({ settlementUser, settlementYM, date, bank, account, amount, ratio = 100, baseAmt = 0, memo = '' }) {
  const amt = Math.round(Math.max(0, Number(amount) || 0));
  if (!settlementUser || !settlementYM || !bank || !account || !(amt > 0)) return null;
  if (!Array.isArray(state.assetTransactions)) state.assetTransactions = [];
  const primaryUser = (state.users && state.users[0] && state.users[0].name) || '본인';
  const existing = findUserSettlementTx(settlementUser, settlementYM);
  const ratioClean = Math.max(0, Math.min(100, Number(ratio) || 0));
  const finalMemo = String(memo || '').trim() || `${settlementUser} ${settlementYM} 지출 정산 입금 (${ratioClean}%)`;

  if (existing) {
    existing.date = date || existing.date || getTodayISO();
    existing.bank = bank;
    existing.account = account;
    existing.itemName = account;
    existing.amount = amt;
    existing.settlementRatio = ratioClean;
    existing.settlementBaseAmt = Math.round(Math.max(0, Number(baseAmt) || 0));
    existing.memo = finalMemo;
    existing.updatedAt = Date.now();
  } else {
    state.assetTransactions.push({
      id: `atx_ust_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      action: 'acquire',
      date: date || getTodayISO(),
      owner: primaryUser,
      category: '유동성 (입출금/CMA)',
      bank,
      account,
      itemName: account,
      amount: amt,
      rate: 0,
      isUserSettlement: true,
      settlementUser,
      settlementYM,
      settlementRatio: ratioClean,
      settlementBaseAmt: Math.round(Math.max(0, Number(baseAmt) || 0)),
      memo: finalMemo,
      createdAt: Date.now()
    });
  }
  recomputeAllDerivedLedgers();
  saveState();
  return findUserSettlementTx(settlementUser, settlementYM);
}

function deleteUserSettlementPayment(userName, settlementYM) {
  if (!Array.isArray(state.assetTransactions)) return false;
  const before = state.assetTransactions.length;
  state.assetTransactions = state.assetTransactions.filter(tx =>
    !(tx && tx.isUserSettlement && tx.settlementUser === userName && tx.settlementYM === settlementYM)
  );
  if (state.assetTransactions.length !== before) {
    recomputeAllDerivedLedgers();
    saveState();
    return true;
  }
  return false;
}

function deleteCardBillPayment(cardInst, billYM) {
  const beforeLen = (state.assetTransactions || []).length;
  state.assetTransactions = (state.assetTransactions || []).filter(tx =>
    !(tx && tx.isCardBillPayment && tx.cardInst === cardInst && tx.billYM === billYM)
  );
  if (state.assetTransactions.length !== beforeLen) {
    recomputeAllDerivedLedgers();
    saveState();
    return true;
  }
  return false;
}

/* ================= CHECK CARD CASHBACK LEDGER HELPERS (v37.69) ================= */
const LAST_CHECK_CASHBACK_ACCT_KEY = 'smartview_last_check_cashback_acct';

function ensureCheckCardCashbackIncomeSubcat() {
  if (!state || !state.categories || !Array.isArray(state.categories.income)) return;
  const capIncCat = state.categories.income.find(c => c && (c.id === 'inc_4' || c.name === '양도·기타소득'));
  if (!capIncCat) return;
  if (!Array.isArray(capIncCat.subcategories)) capIncCat.subcategories = [];
  if (!capIncCat.subcategories.some(m => m && m.name === '카드캐시백')) {
    const etcAt = capIncCat.subcategories.findIndex(m => m && m.name === '기타/중고거래');
    const subObj = { id: `mid_cbk_${Date.now().toString(36)}`, name: '카드캐시백', items: [] };
    if (etcAt >= 0) capIncCat.subcategories.splice(etcAt, 0, subObj);
    else capIncCat.subcategories.push(subObj);
  }
}

function getDefaultCheckCashbackAccount(cardInst = '', cardProd = '') {
  const cbTxs = (state.incomeTransactions || [])
    .filter(tx => tx && tx.isCheckCardCashback && tx.bank && tx.account)
    .sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || 0) - (a.createdAt || 0));
  if (cardInst && cardProd) {
    const exact = cbTxs.find(tx => tx.cashbackCardInst === cardInst && tx.cashbackCardProd === cardProd);
    if (exact) return { bank: exact.bank, account: exact.account };
  }
  if (cardInst) {
    const sameInst = cbTxs.find(tx => tx.cashbackCardInst === cardInst);
    if (sameInst) return { bank: sameInst.bank, account: sameInst.account };
  }
  if (cbTxs.length) return { bank: cbTxs[0].bank, account: cbTxs[0].account };
  try {
    const saved = localStorage.getItem(LAST_CHECK_CASHBACK_ACCT_KEY) || '';
    if (saved && saved.includes('|')) {
      const [b, a] = saved.split('|');
      if (b && a) return { bank: b, account: a };
    }
  } catch (e) {}
  const accts = typeof getRegisteredLiquidAccounts === 'function' ? getRegisteredLiquidAccounts(true) : [];
  const sameBank = cardInst ? accts.find(a => !a.isSecurities && a.bank && a.bank.slice(0, 2) === cardInst.slice(0, 2)) : null;
  if (sameBank) return { bank: sameBank.bank, account: sameBank.account };
  const bankFirst = accts.find(a => a.bank !== '현금' && !a.isSecurities) || accts[0];
  return bankFirst ? { bank: bankFirst.bank, account: bankFirst.account } : { bank: '', account: '' };
}

function getLinkedCashbacksForExp(tx) {
  if (!tx || !tx.id) return [];
  return (state.incomeTransactions || []).filter(it =>
    it && it.isCheckCardCashback && it.sourceCashbackExpId === tx.id
  );
}

function findMonthlyCheckCardCashbackTx(cardInst, cardProd, usageYM) {
  if (!cardInst || !cardProd || !usageYM) return null;
  return (state.incomeTransactions || []).find(it =>
    it && it.isCheckCardCashback && it.isMonthlyCheckCardCashback &&
    it.cashbackCardInst === cardInst && it.cashbackCardProd === cardProd && it.cashbackUsageYM === usageYM
  ) || null;
}

function getCheckCardCashbackStatusForMonth(cardInst, cardProd, usageYM) {
  const allList = (state.incomeTransactions || []).filter(it =>
    it && it.isCheckCardCashback &&
    it.cashbackCardInst === cardInst && it.cashbackCardProd === cardProd && it.cashbackUsageYM === usageYM
  );
  const monthlyTx = allList.find(it => it.isMonthlyCheckCardCashback) || null;
  const perTxList = allList.filter(it => !it.isMonthlyCheckCardCashback);
  const perTxTotal = perTxList.reduce((s, it) => s + (Number(it.amount) || 0), 0);
  const monthlyTotal = monthlyTx ? (Number(monthlyTx.amount) || 0) : 0;
  return {
    monthlyTx,
    perTxList,
    perTxTotal,
    monthlyTotal,
    totalReceived: perTxTotal + monthlyTotal,
    allList
  };
}

function saveExpCheckCardCashback({ expTx, date, bank, account, amount, memo = '' }) {
  const amt = Math.round(Math.max(0, Number(amount) || 0));
  if (!expTx || !expTx.id || !(amt > 0)) return null;
  ensureCheckCardCashbackIncomeSubcat();
  if (!Array.isArray(state.incomeTransactions)) state.incomeTransactions = [];
  const primaryUser = (state.users && state.users[0] && state.users[0].name) || '본인';
  const cbDate = date || getTodayISO();
  const usageYM = (expTx.date || '').slice(0, 7) || cbDate.slice(0, 7);
  const baseLabel = String(expTx.memo || '').trim() || [expTx.cat2, expTx.cat3].filter(Boolean).join(' ') || expTx.cat1 || '체크카드';
  const finalMemo = String(memo || '').trim() || `[체크카드 캐시백] ${expTx.payInst || ''} ${expTx.payProd || ''} · ${baseLabel}`.trim();

  if (bank && account) {
    try { localStorage.setItem(LAST_CHECK_CASHBACK_ACCT_KEY, `${bank}|${account}`); } catch (e) {}
  }

  const existing = getLinkedCashbacksForExp(expTx)[0] || null;
  let savedInc = existing;
  if (existing) {
    existing.date = cbDate;
    existing.user = expTx.user || existing.user || primaryUser;
    existing.cat1 = '양도·기타소득';
    existing.cat2 = '카드캐시백';
    existing.bank = bank || '';
    existing.account = account || '';
    existing.amount = amt;
    existing.includeTax = false;
    existing.cashbackCardInst = expTx.payInst || '';
    existing.cashbackCardProd = expTx.payProd || '';
    existing.cashbackUsageYM = usageYM;
    existing.memo = finalMemo;
    existing.updatedAt = Date.now();
  } else {
    savedInc = {
      id: `itx_cbk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      date: cbDate,
      user: expTx.user || primaryUser,
      cat1: '양도·기타소득',
      cat2: '카드캐시백',
      bank: bank || '',
      account: account || '',
      amount: amt,
      includeTax: false,
      isCheckCardCashback: true,
      isMonthlyCheckCardCashback: false,
      sourceCashbackExpId: expTx.id,
      cashbackCardInst: expTx.payInst || '',
      cashbackCardProd: expTx.payProd || '',
      cashbackUsageYM: usageYM,
      memo: finalMemo,
      createdAt: Date.now()
    };
    state.incomeTransactions.push(savedInc);
  }

  expTx.isCashbackSettled = true;
  expTx.cashbackDate = cbDate;
  expTx.cashbackAmount = amt;
  expTx.cashbackIncomeId = savedInc.id;

  recomputeAllDerivedLedgers();
  if (typeof flushSaveState === 'function') flushSaveState({ forceToast: false });
  else saveState();
  return savedInc;
}

function deleteExpCheckCardCashback(expTx, skipRecompute = false) {
  if (!expTx || !expTx.id) return false;
  const beforeLen = (state.incomeTransactions || []).length;
  state.incomeTransactions = (state.incomeTransactions || []).filter(it =>
    !(it && it.isCheckCardCashback && it.sourceCashbackExpId === expTx.id)
  );
  const removed = state.incomeTransactions.length !== beforeLen;
  expTx.isCashbackSettled = false;
  expTx.cashbackDate = '';
  expTx.cashbackAmount = 0;
  expTx.cashbackIncomeId = '';
  if (removed && !skipRecompute) {
    recomputeAllDerivedLedgers();
    if (typeof flushSaveState === 'function') flushSaveState({ forceToast: false });
    else saveState();
  }
  return removed;
}

function saveMonthlyCheckCardCashback({ cardInst, cardProd, usageYM, date, bank, account, amount, user = '', memo = '' }) {
  const amt = Math.round(Math.max(0, Number(amount) || 0));
  if (!cardInst || !cardProd || !usageYM || !(amt > 0)) return null;
  ensureCheckCardCashbackIncomeSubcat();
  if (!Array.isArray(state.incomeTransactions)) state.incomeTransactions = [];
  const primaryUser = (state.users && state.users[0] && state.users[0].name) || '본인';
  const cbDate = date || getTodayISO();
  const finalMemo = String(memo || '').trim() || `[체크카드 캐시백] ${cardInst} ${cardProd} (${usageYM} 사용분)`;

  if (bank && account) {
    try { localStorage.setItem(LAST_CHECK_CASHBACK_ACCT_KEY, `${bank}|${account}`); } catch (e) {}
  }

  const existing = findMonthlyCheckCardCashbackTx(cardInst, cardProd, usageYM);
  let savedInc = existing;
  if (existing) {
    existing.date = cbDate;
    existing.user = user || existing.user || primaryUser;
    existing.cat1 = '양도·기타소득';
    existing.cat2 = '카드캐시백';
    existing.bank = bank || '';
    existing.account = account || '';
    existing.amount = amt;
    existing.includeTax = false;
    existing.memo = finalMemo;
    existing.updatedAt = Date.now();
  } else {
    savedInc = {
      id: `itx_cbkm_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      date: cbDate,
      user: user || primaryUser,
      cat1: '양도·기타소득',
      cat2: '카드캐시백',
      bank: bank || '',
      account: account || '',
      amount: amt,
      includeTax: false,
      isCheckCardCashback: true,
      isMonthlyCheckCardCashback: true,
      cashbackCardInst: cardInst,
      cashbackCardProd: cardProd,
      cashbackUsageYM: usageYM,
      memo: finalMemo,
      createdAt: Date.now()
    };
    state.incomeTransactions.push(savedInc);
  }

  recomputeAllDerivedLedgers();
  if (typeof flushSaveState === 'function') flushSaveState({ forceToast: false });
  else saveState();
  return savedInc;
}

function deleteMonthlyCheckCardCashback(cardInst, cardProd, usageYM) {
  const beforeLen = (state.incomeTransactions || []).length;
  state.incomeTransactions = (state.incomeTransactions || []).filter(it =>
    !(it && it.isCheckCardCashback && it.isMonthlyCheckCardCashback &&
      it.cashbackCardInst === cardInst && it.cashbackCardProd === cardProd && it.cashbackUsageYM === usageYM)
  );
  if (state.incomeTransactions.length !== beforeLen) {
    recomputeAllDerivedLedgers();
    if (typeof flushSaveState === 'function') flushSaveState({ forceToast: false });
    else saveState();
    return true;
  }
  return false;
}

function saveCashBalanceSnapshot({ bank, account, date, balance, rate = 0, memo = '' }) {
  const bal = Math.round(Math.max(0, Number(balance) || 0));
  if (!bank || !account) return null;
  if (!Array.isArray(state.assetTransactions)) state.assetTransactions = [];
  const primaryUser = (state.users && state.users[0] && state.users[0].name) || '본인';
  const txObj = {
    id: `atx_snap_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    action: 'acquire',
    date: date || getTodayISO(),
    owner: primaryUser,
    category: '유동성 (입출금/CMA)',
    bank: String(bank).trim(),
    account: String(account).trim(),
    itemName: String(account).trim(),
    amount: bal,
    rate: Number(rate) || 0,
    isBalanceSnapshot: true,
    memo: String(memo || '').trim() || '통장 잔고 기준점 갱신',
    createdAt: Date.now()
  };
  state.assetTransactions.push(txObj);
  recomputeAllDerivedLedgers();
  saveState();
  return txObj;
}

/* ================= CHECK-CARD LINKED LIQUID ACCOUNT ENGINE (v37.83) ================= */
function getCheckCardLinkedAccount(payInst, payProd) {
  const instName = String(payInst || '').trim();
  const prodName = String(payProd || '').trim();
  if (!instName || !prodName) return null;

  const isLiquidTarget = (b, a) => {
    const bank = String(b || '').trim();
    const acct = String(a || '').trim();
    if (!bank || !acct) return false;
    if (typeof isRegisteredSecuritiesAcct === 'function' && isRegisteredSecuritiesAcct(bank, acct)) {
      return /CMA/i.test(`${bank}|${acct}`);
    }
    return true;
  };

  // 1) 설정 › 계좌·카드 관리 (state.accountHierarchy[].products)에 저장된 체크카드 연결계좌 우선 조회
  for (const inst of (state.accountHierarchy || [])) {
    if (!inst) continue;
    const sameInst = inst.name === instName || inst.name.replace(/카드$/, '') === instName.replace(/카드$/, '');
    for (const p of (inst.products || [])) {
      if (!p || p.name !== prodName) continue;
      if (p.cardType === '체크카드' && sameInst) {
        const lb = String(p.linkedBank || '').trim();
        const la = String(p.linkedAccount || '').trim();
        if (lb && la && isLiquidTarget(lb, la)) {
          return { bank: lb, account: la, source: 'linked' };
        }
      }
    }
  }

  // 2) paymentHierarchy에 동기화된 linkedBank / linkedAccount 조회
  for (const inst of (state.paymentHierarchy || [])) {
    if (!inst || inst.name !== instName) continue;
    for (const m of (inst.methods || [])) {
      if (m.name !== '체크카드') continue;
      for (const p of (m.products || [])) {
        if (!p || p.name !== prodName) continue;
        const lb = String(p.linkedBank || '').trim();
        const la = String(p.linkedAccount || '').trim();
        if (lb && la && isLiquidTarget(lb, la)) {
          return { bank: lb, account: la, source: 'linked_ph' };
        }
      }
    }
  }

  // 3) 폴백: 동일 금융사·계좌명 매칭
  for (const inst of (state.accountHierarchy || [])) {
    if (!inst || inst.isCardCompany) continue;
    const sameInst = inst.name === instName || inst.name.replace(/카드$/, '') === instName.replace(/카드$/, '');
    if (!sameInst) continue;
    for (const p of (inst.products || [])) {
      for (const acc of (p.accounts || [])) {
        if (acc && acc.name === prodName && isLiquidTarget(inst.name, acc.name)) {
          return { bank: inst.name, account: acc.name, source: 'name_match' };
        }
      }
    }
  }
  return null;
}

function computeLinkedCashAccountsAsOf(cutoffIso, filterUserFn = null) {
  const primaryUser = (state.users && state.users[0] && state.users[0].name) || '본인';
  const passUser = (u) => typeof filterUserFn === 'function' ? filterUserFn(u || primaryUser) : true;
  const isCashCat = (catName) => {
    const n = String(catName || '').trim();
    return !!n && !/부동산|증권|연금|예금|적금|예적금|청약/.test(n) && /유동성|입출금|CMA|파킹|현금/.test(n);
  };

  // 1) Group non-securities cash assetTransactions by (bank|account)
  const acctTxsMap = new Map();
  (state.assetTransactions || []).forEach(tx => {
    if (!tx || (tx.date && tx.date > cutoffIso)) return;
    if (!isCashCat(tx.category)) return;
    if (!passUser(tx.owner)) return;
    const bank = (tx.bank || '직접입력').trim();
    const acct = (tx.account || '기본 계좌').trim();
    if (isRegisteredSecuritiesAcct(bank, acct)) return;
    const k = `${bank}|${acct}`;
    if (!acctTxsMap.has(k)) acctTxsMap.set(k, []);
    acctTxsMap.get(k).push(tx);
  });

  const rowsMap = new Map();
  const receivableRowsMap = new Map();
  let hasAny = false;
  let hasReceivable = false;

  acctTxsMap.forEach((txList, acctKey) => {
    const sorted = txList.slice().sort((a, b) =>
      (a.date !== b.date ? (a.date || '').localeCompare(b.date || '') : (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0))
    );
    const [bank, acct] = acctKey.split('|');

    // Find latest snapshot (if any) or earliest acquire as anchor
    let latestSnap = null;
    let earliestAcq = null;
    let latestRate = 0;
    let latestProd = acct;
    let latestSourceId = '';
    sorted.forEach(tx => {
      if (tx.isBalanceSnapshot) latestSnap = tx;
      if (!earliestAcq && (tx.action || 'acquire') === 'acquire') earliestAcq = tx;
      if (Number(tx.rate) > 0) latestRate = Number(tx.rate);
      if (tx.itemName && !tx.isCardBillPayment && !tx.isUserSettlement && !tx.isReceivableSettlementOut && !tx.isReceivableSettlementIn) latestProd = tx.itemName.trim();
      if (tx.id) latestSourceId = tx.id;
    });

    const anchorTx = latestSnap || earliestAcq || sorted[0];
    const anchorDate = (anchorTx && anchorTx.date) || '';
    const anchorCreatedAt = Number(anchorTx && anchorTx.createdAt) || 0;
    const hasSnapshot = !!latestSnap;
    const isAfterAnchor = (dt, cAt) => {
      if (!dt || dt > cutoffIso) return false;
      if (!anchorDate) return true;
      if (dt > anchorDate) return true;
      if (dt === anchorDate) return (Number(cAt) || 0) > anchorCreatedAt;
      return false;
    };

    const events = [];
    let baseBalance = 0;
    if (hasSnapshot) {
      baseBalance = Number(latestSnap.amount) || 0;
      sorted.forEach(tx => {
        if (tx.id === latestSnap.id) return;
        if (!isAfterAnchor(tx.date, tx.createdAt)) return;
        const dir = (tx.action || 'acquire') === 'dispose' ? -1 : 1;
        const amt = Number(tx.amount) || 0;
        events.push({
          date: tx.date,
          createdAt: Number(tx.createdAt) || 0,
          delta: dir * amt,
          id: tx.id || '',
          settlementPairId: tx.settlementPairId || '',
          kind: tx.isCardBillPayment ? 'card_bill' : (tx.isReceivableSettlementOut ? 'receivable_settle_out' : (tx.isReceivableSettlementIn ? 'receivable_settle_in' : (dir > 0 ? 'asset_in' : 'asset_out'))),
          label: tx.isCardBillPayment ? `카드대금 (${tx.cardInst} ${tx.billYM})` : (tx.isUserSettlement ? `정산입금 (${tx.settlementUser} ${tx.settlementYM})` : (tx.isReceivableSettlementOut ? `정산회수 → ${tx.receivableTargetBank || ''} ${tx.receivableTargetAccount || ''}`.trim() : (tx.isReceivableSettlementIn ? `미수금 정산입금 (${tx.receivableFromBank || ''} ${tx.receivableFromAccount || ''})`.trim() : ((tx.memo || '').trim() || (dir > 0 ? '잔고 입금' : '잔고 출금')))))
        });
      });
    } else {
      sorted.forEach(tx => {
        const dir = (tx.action || 'acquire') === 'dispose' ? -1 : 1;
        const amt = Number(tx.amount) || 0;
        events.push({
          date: tx.date || '',
          createdAt: Number(tx.createdAt) || 0,
          delta: dir * amt,
          id: tx.id || '',
          settlementPairId: tx.settlementPairId || '',
          kind: tx.isCardBillPayment ? 'card_bill' : (tx.isReceivableSettlementOut ? 'receivable_settle_out' : (tx.isReceivableSettlementIn ? 'receivable_settle_in' : (dir > 0 ? 'asset_in' : 'asset_out'))),
          label: tx.isCardBillPayment ? `카드대금 (${tx.cardInst} ${tx.billYM})` : (tx.isUserSettlement ? `정산입금 (${tx.settlementUser} ${tx.settlementYM})` : (tx.isReceivableSettlementOut ? `정산회수 → ${tx.receivableTargetBank || ''} ${tx.receivableTargetAccount || ''}`.trim() : (tx.isReceivableSettlementIn ? `미수금 정산입금 (${tx.receivableFromBank || ''} ${tx.receivableFromAccount || ''})`.trim() : ((tx.memo || '').trim() || (dir > 0 ? '잔고 입금' : '잔고 출금')))))
        });
      });
    }

    // External linked flows (ONLY strictly after anchor date/timestamp)
    // A) Income transactions (+)
    (state.incomeTransactions || []).forEach(tx => {
      if (!tx || !passUser(tx.user)) return;
      if ((tx.bank || '').trim() !== bank || (tx.account || '').trim() !== acct) return;
      if (!isAfterAnchor(tx.date, tx.createdAt)) return;
      const amt = Number(tx.amount) || 0;
      if (amt <= 0) return;
      events.push({
        date: tx.date,
        createdAt: Number(tx.createdAt) || 0,
        delta: amt,
        kind: 'income',
        label: `수입 · ${tx.cat2 || tx.cat1 || '입금'}${tx.memo ? ` (${tx.memo})` : ''}`
      });
    });

    // B) Non-card (계좌이체 / 현금) expense transactions (-) + cancellations (+)
    (state.expenseTransactions || []).forEach(tx => {
      if (!tx || !passUser(tx.user)) return;
      if (tx.payType === '신용카드' || tx.payType === '상품권/선불' || tx.payType === '포인트' || tx.payType === '외화계좌') return;
      if (tx.isOnnuriPay) return;
      if (tx.payType === '체크카드' ? tx.syncAccountBalance !== true : tx.syncAccountBalance === false) return;
      let matchBank = (tx.payInst || '').trim();
      let matchAcct = (tx.payProd || '').trim();
      if (tx.payType === '체크카드') {
        const linked = getCheckCardLinkedAccount(tx.payInst, tx.payProd);
        if (!linked) return;
        matchBank = linked.bank;
        matchAcct = linked.account;
      }
      if (matchBank !== bank || matchAcct !== acct) return;
      const net = Number(tx.netAmount) || 0;
      if (net > 0 && isAfterAnchor(tx.date, tx.createdAt)) {
        events.push({
          date: tx.date,
          createdAt: Number(tx.createdAt) || 0,
          delta: -net,
          kind: 'expense',
          label: `${tx.payType === '체크카드' ? `체크(${tx.payInst} ${tx.payProd})` : tx.payType} · ${tx.cat3 || tx.cat2 || tx.cat1}${tx.memo ? ` (${tx.memo})` : ''}`
        });
      }
      if (tx.isCancelled && typeof getExpenseCancellationInfo === 'function') {
        const cInfo = getExpenseCancellationInfo(tx);
        if (cInfo.isCancelled && cInfo.cancelAmount > 0 && isAfterAnchor(cInfo.cancelDate, (Number(tx.createdAt) || 0) + 1)) {
          events.push({
            date: cInfo.cancelDate,
            createdAt: (Number(tx.createdAt) || 0) + 1,
            delta: cInfo.cancelAmount,
            kind: 'expense_cancel',
            label: `결제취소 환급 · ${tx.cat3 || tx.cat1}${tx.memo ? ` (${tx.memo})` : ''}`
          });
        }
      }
    });

    // B-2) Foreign currency buy/sell KRW counter-account flows (- on buy, + on sell)
    (state.fxTransactions || []).forEach(tx => {
      if (!tx || !passUser(tx.user) || tx.action === 'snapshot') return;
      if ((tx.counterBank || '').trim() !== bank || (tx.counterAccount || '').trim() !== acct) return;
      if (!isAfterAnchor(tx.date, tx.createdAt)) return;
      const krw = Math.max(0, Number(tx.krwAmt) || 0);
      if (krw <= 0) return;
      const isSell = tx.action === 'sell';
      events.push({
        date: tx.date,
        createdAt: Number(tx.createdAt) || 0,
        delta: isSell ? krw : -krw,
        kind: isSell ? 'fx_sell' : 'fx_buy',
        label: `외화 ${isSell ? '매도(재환전)' : '매수'} · ${tx.currency || ''} ${tx.account || ''}${tx.memo ? ` (${tx.memo})` : ''}`
      });
    });

    // C) Securities deposit/withdraw counter-bank transfers (±)
    (state.secTransactions || []).forEach(tx => {
      if (!tx || (tx.txType !== 'deposit' && tx.txType !== 'withdraw')) return;
      if (!passUser(tx.user)) return;
      if ((tx.counterBank || '').trim() !== bank || (tx.counterAccount || '').trim() !== acct) return;
      if (!isAfterAnchor(tx.date, tx.createdAt)) return;
      const amt = Number(tx.amount) || 0;
      if (amt <= 0) return;
      const isOut = tx.txType === 'deposit';
      const isPenPay = !isOut && typeof isPensionPayoutTx === 'function' && isPensionPayoutTx(tx);
      events.push({
        date: tx.date,
        createdAt: Number(tx.createdAt) || 0,
        delta: isOut ? -amt : amt,
        kind: isOut ? 'sec_out' : 'sec_in',
        label: isOut
          ? `증권이체 출금 → ${tx.institution} ${tx.account}`
          : `${isPenPay ? '연금수령 입금' : '증권이체 입금'} ← ${tx.institution} ${tx.account}`
      });
    });

    // D) Deposit/Savings maturity & dispose payouts (+)
    if (typeof collectDepositCashPayoutsAsOf === 'function') {
      collectDepositCashPayoutsAsOf(cutoffIso, filterUserFn).forEach(p => {
        if (p.bank !== bank || p.account !== acct) return;
        if (!isAfterAnchor(p.date, p.createdAt)) return;
        events.push({
          date: p.date,
          createdAt: p.createdAt,
          delta: p.amount,
          kind: 'deposit_payout',
          label: p.label
        });
      });
    }

    // D-2) Voucher / gift-card redemption cash-outs (+)
    if (typeof collectVoucherRedeemCashInflowsAsOf === 'function') {
      collectVoucherRedeemCashInflowsAsOf(cutoffIso, filterUserFn).forEach(p => {
        if (p.bank !== bank || p.account !== acct) return;
        if (!isAfterAnchor(p.date, p.createdAt)) return;
        events.push({
          date: p.date,
          createdAt: p.createdAt,
          delta: p.amount,
          kind: 'voucher_redeem',
          label: p.label
        });
      });
    }

    // D-3) Deposit start & installment round-by-round bank withdrawals (-) (v37.28)
    if (typeof collectDepositAndInstallmentCashOutflowsAsOf === 'function') {
      collectDepositAndInstallmentCashOutflowsAsOf(cutoffIso, filterUserFn).forEach(p => {
        if (p.bank !== bank || p.account !== acct) return;
        if (!isAfterAnchor(p.date, p.createdAt)) return;
        events.push({
          date: p.date,
          createdAt: p.createdAt,
          delta: -p.amount,
          kind: p.kind,
          label: p.label
        });
      });
    }

    // E) Loan execution inflows (+), draws (+), explicit repayments (원금+이자 -) & auto-synced scheduled payments (-) (v37.28)
    if (typeof collectLoanCashFlowsAsOf === 'function') {
      collectLoanCashFlowsAsOf(cutoffIso, filterUserFn).forEach(p => {
        if (p.bank !== bank || p.account !== acct) return;
        if (!isAfterAnchor(p.date, p.createdAt)) return;
        events.push({
          date: p.date,
          createdAt: p.createdAt,
          delta: p.delta,
          kind: p.kind,
          label: p.label
        });
      });
    }

    // F) National Pension voluntary/retroactive linked bank outflows (-) (v37.50)
    if (typeof collectNationalPensionVoluntaryCashOutflowsAsOf === 'function') {
      collectNationalPensionVoluntaryCashOutflowsAsOf(cutoffIso, filterUserFn).forEach(p => {
        if (p.bank !== bank || p.account !== acct) return;
        if (!isAfterAnchor(p.date, p.createdAt)) return;
        events.push({
          date: p.date,
          createdAt: p.createdAt,
          delta: -p.amount,
          kind: p.kind,
          label: p.label
        });
      });
    }

    events.sort((a, b) => (a.date !== b.date ? (a.date || '').localeCompare(b.date || '') : a.createdAt - b.createdAt));

    let curBal = baseBalance;
    let linkedIn = 0;
    let linkedOut = 0;
    let linkedCount = 0;
    events.forEach(ev => {
      curBal += ev.delta;
      if (ev.kind !== 'asset_in' && ev.kind !== 'asset_out') {
        linkedCount++;
        if (ev.delta > 0) linkedIn += ev.delta;
        else linkedOut += Math.abs(ev.delta);
      }
    });

    const isRecAcct = isReceivableAccount(bank, acct);
    const roundedBal = Math.round(curBal);
    const hasOnlyManualDisposeZero = !hasSnapshot && linkedCount === 0 && roundedBal <= 0;
    const rowObj = {
      sourceAssetTxId: latestSourceId,
      institution: bank,
      bank,
      account: acct,
      product: latestProd || acct,
      startDate: anchorDate,
      anchorDate,
      hasSnapshot,
      snapshotDate: hasSnapshot ? anchorDate : '',
      snapshotBalance: hasSnapshot ? baseBalance : 0,
      endDate: '',
      depositType: 'deposit',
      taxType: 'normal',
      period: anchorDate ? `기준 ${anchorDate.slice(2).replace(/-/g, '.')}${linkedCount > 0 ? ` · 연동 ${linkedCount}건` : ''}` : (isRecAcct ? '미수금' : '입출금'),
      rate: latestRate,
      balance: roundedBal,
      origPrincipal: Math.max(0, roundedBal),
      linkedIn: Math.round(linkedIn),
      linkedOut: Math.round(linkedOut),
      linkedCount,
      recentFlows: events.slice().reverse().slice(0, 20),
      isReceivable: isRecAcct,
      isDisposed: isRecAcct ? false : hasOnlyManualDisposeZero,
      disposeLabel: isRecAcct ? (roundedBal <= 0 ? '정산완료' : '') : (hasOnlyManualDisposeZero ? '처분완료' : '')
    };
    if (isRecAcct) {
      hasReceivable = true;
      receivableRowsMap.set(acctKey, rowObj);
    } else {
      hasAny = true;
      rowsMap.set(acctKey, rowObj);
    }
  });

  // v38.00: 증권 CMA 계좌 예수금을 유동성(입출금/CMA)으로 자동 연동 합산 (증권 총액에서는 제외)
  if (passUser(primaryUser) && typeof computeSecuritiesCashByAccountAsOf === 'function') {
    const secCashRes = computeSecuritiesCashByAccountAsOf(cutoffIso);
    const secMap = (secCashRes && secCashRes.secCashMap) || {};
    Object.entries(secMap).forEach(([acctKey, entry]) => {
      if (!entry) return;
      const isCma = typeof isCmaSecuritiesAccount === 'function'
        ? isCmaSecuritiesAccount(entry.account, entry.groupCatId)
        : /CMA/i.test(String(entry.account || ''));
      if (!isCma) return;
      const roundedBal = Math.round(Number(entry.cash) || 0);
      hasAny = true;
      rowsMap.set(acctKey, {
        sourceAssetTxId: '',
        institution: entry.institution || '',
        bank: entry.institution || '',
        account: entry.account || '',
        product: `${entry.account || 'CMA'} (예수금)`,
        startDate: '',
        anchorDate: '',
        hasSnapshot: false,
        snapshotDate: '',
        snapshotBalance: 0,
        endDate: '',
        depositType: 'deposit',
        taxType: 'normal',
        period: '증권 CMA 예수금 연동',
        rate: 0,
        balance: roundedBal,
        origPrincipal: Math.max(0, roundedBal),
        linkedIn: 0,
        linkedOut: 0,
        linkedCount: 0,
        recentFlows: [],
        isCmaLinked: true,
        isDisposed: false,
        disposeLabel: ''
      });
    });
  }

  let total = 0;
  rowsMap.forEach(r => {
    if (!r.isDisposed && r.balance > 0) total += r.balance;
  });
  let receivableTotal = 0;
  receivableRowsMap.forEach(r => {
    if (!r.isDisposed && r.balance > 0) receivableTotal += r.balance;
  });

  return {
    rowsMap,
    total: Math.round(total),
    hasAny,
    receivableRowsMap,
    receivableTotal: Math.round(receivableTotal),
    hasReceivable
  };
}

function getLiveCashBalanceForAccount(bank, account) {
  const b = String(bank || '').trim();
  const a = String(account || '').trim();
  if (!b || !a) return null;
  if (isRegisteredSecuritiesAcct(b, a)) {
    const accInfo = (state.investAccounts || []).find(ia => ia.institution === b && ia.account === a);
    const grp = (state.assetDetails || []).find(g => g.catId === (accInfo ? accInfo.groupCatId : 'ast_sec'));
    const meta = grp && grp.accountMeta ? grp.accountMeta[`${b}|${a}`] : null;
    return meta ? { balance: Math.round(Number(meta.cash) || 0), isSecurities: true } : null;
  }
  const res = computeLinkedCashAccountsAsOf(getActiveCutoffDateISO(), null);
  const row = res.rowsMap.get(`${b}|${a}`) || (res.receivableRowsMap && res.receivableRowsMap.get(`${b}|${a}`));
  return row ? { balance: row.balance, isSecurities: false, isReceivable: !!row.isReceivable, anchorDate: row.anchorDate } : null;
}


/* ================= PREPAID VOUCHER / ZEROPAY / POINT ENGINE (v36.74) ================= */
function getEtcAssetCategoryObj() {
  return ((state.categories && state.categories.asset) || []).find(c => c.id === 'ast_etc' || c.name === '대체/기타자산') || null;
}

function getPrepaidGroupNamesSet() {
  const names = new Set();
  const etcCat = getEtcAssetCategoryObj();
  ((etcCat && etcCat.subcategories) || []).forEach(sub => {
    const nm = String(sub && sub.name || '').trim();
    if (nm && !/마일리지|미수금/i.test(nm) && !(typeof isInvestmentEtcSubName === 'function' ? isInvestmentEtcSubName(nm) : /금현물|디지털자산|가상자산|코인/i.test(nm))) {
      names.add(nm);
    }
  });
  return names;
}

function getPointGroupSubName() {
  const etcCat = getEtcAssetCategoryObj();
  const hit = ((etcCat && etcCat.subcategories) || []).find(sub => /포인트/.test(String(sub && sub.name || '')));
  return (hit && String(hit.name).trim()) || '포인트';
}

function isPrepaidAssetTx(tx) {
  if (!tx) return false;
  if (typeof isMileageAssetTx === 'function' && isMileageAssetTx(tx)) return false;
  if (tx.isPrepaidItem || tx.isVoucherRedeem || tx.isPrepaidSnapshot) return true;
  if (tx.category === '대체/기타자산' || tx.category === '상품권/선불') {
    const ppGroups = getPrepaidGroupNamesSet();
    if (ppGroups.has(String(tx.bank || '').trim())) return true;
  }
  return false;
}

function getPrepaidCatalog() {
  const entries = [];
  const seen = new Set();
  const addEntry = (group, item, isPoint = false) => {
    const g = String(group || '').trim();
    const it = String(item || '').trim();
    if (!g || !it) return;
    const k = `${g}|${it}`;
    if (seen.has(k)) return;
    seen.add(k);
    entries.push({ group: g, item: it, isPoint: !!isPoint || /포인트/.test(g) });
  };

  const etcCat = getEtcAssetCategoryObj();
  let pointSub = '포인트';
  ((etcCat && etcCat.subcategories) || []).forEach(sub => {
    const g = String(sub && sub.name || '').trim();
    if (!g || /미수금/i.test(g) || (typeof isInvestmentEtcSubName === 'function' ? isInvestmentEtcSubName(g) : /금현물|디지털자산|가상자산|코인/i.test(g))) return;
    const isPt = /포인트/.test(g);
    if (isPt) pointSub = g;
    const subItems = Array.isArray(sub.items) ? sub.items : [];
    if (subItems.length) {
      subItems.forEach(x => addEntry(g, x && x.name ? x.name : x, isPt));
    } else if (!isPt) {
      addEntry(g, g, false);
    }
  });

  // Auto-populate card issuers under 포인트
  (state.paymentHierarchy || []).forEach(pi => {
    if (pi && pi.isCardCompany && pi.name) addEntry(pointSub, pi.name, true);
  });
  (state.accountHierarchy || []).forEach(ai => {
    if (ai && ai.isCardCompany && ai.name) addEntry(pointSub, ai.name, true);
  });

  // Include any historical prepaid accounts from transactions
  (state.assetTransactions || []).forEach(tx => {
    if (isPrepaidAssetTx(tx) && tx.bank && (tx.account || tx.itemName)) {
      addEntry(tx.bank, tx.account || tx.itemName, /포인트/.test(tx.bank));
    }
    if (tx && tx.isCardBillPayment && Number(tx.earnedPoints) > 0 && tx.cardInst) {
      addEntry(pointSub, tx.cardInst, true);
    }
  });
  (state.expenseTransactions || []).forEach(tx => {
    if (!tx) return;
    if (tx.isVoucherCharge && tx.voucherGroup && tx.voucherItem) {
      addEntry(tx.voucherGroup, tx.voucherItem, /포인트/.test(tx.voucherGroup));
    }
    if (tx.payType === '상품권/선불' && tx.payInst && tx.payProd) {
      addEntry(tx.payInst, tx.payProd, false);
    }
    if (tx.payType === '포인트' && tx.payInst && tx.payProd) {
      addEntry(tx.payInst, tx.payProd, true);
    }
  });

  return entries;
}

function computeCardBillEarnedPoints(cardInst, billYM) {
  if (!cardInst || !billYM) return { totalPoints: 0, byProd: {}, usageYM: '' };
  const [by, bm] = billYM.split('-').map(Number);
  const prevMo = getPrevYM(by, bm, 1);
  const prevBillYM = ymKey(prevMo.y, prevMo.m);

  const instObj = (state.paymentHierarchy || []).find(pi => pi.name === cardInst);
  const prodMetaMap = new Map();
  if (instObj) {
    (instObj.methods || []).forEach(m => {
      (m.products || []).forEach(p => {
        prodMetaMap.set(`${m.name}|${p.name}`, p);
      });
    });
  }

  let totalPoints = 0;
  const byProd = {};

  (state.expenseTransactions || []).forEach(tx => {
    if (!tx || tx.payInst !== cardInst || !tx.date) return;
    if (tx.payType !== '신용카드' && tx.payType !== '체크카드') return;
    const usageYM = tx.payType === '신용카드' ? prevBillYM : billYM;
    const eff = typeof getExpenseMonthlyEffects === 'function' ? getExpenseMonthlyEffects(tx) : { benByYM: {} };
    const benAmt = Number(eff.benByYM[usageYM]) || 0;
    if (benAmt === 0) return;

    const prodObj = prodMetaMap.get(`${tx.payType}|${tx.payProd}`) || null;
    const matched = typeof findMatchingCardService === 'function'
      ? findMatchingCardService(tx.payType, tx.payInst, tx.payProd, tx.cat1, tx.cat2, tx.cat3, tx.date, null, !!tx.isOverseas)
      : null;
    const bType = matched ? matched.benefitType : (prodObj && prodObj.benefitType === 'point' ? 'point' : 'discount');
    if (bType !== 'point') return;

    totalPoints += benAmt;
    byProd[tx.payProd] = (byProd[tx.payProd] || 0) + benAmt;
  });

  return {
    totalPoints: Math.max(0, Math.round(totalPoints)),
    byProd,
    usageYM: prevBillYM
  };
}

function collectVoucherRedeemCashInflowsAsOf(cutoffIso, filterUserFn = null) {
  const primaryUser = (state.users && state.users[0] && state.users[0].name) || '본인';
  const passUser = (u) => typeof filterUserFn === 'function' ? filterUserFn(u || primaryUser) : true;
  const out = [];
  (state.assetTransactions || []).forEach(tx => {
    if (!tx || !tx.isVoucherRedeem || !tx.date || tx.date > cutoffIso) return;
    if (!passUser(tx.owner)) return;
    const pBank = String(tx.payoutBank || '').trim();
    const pAcct = String(tx.payoutAccount || '').trim();
    const recv = Math.round(Math.max(0, Number(tx.redeemReceived) || 0));
    if (!pBank || !pAcct || !(recv > 0)) return;
    const face = Math.round(Math.max(0, Number(tx.amount) || 0));
    const diff = recv - face;
    const diffTxt = diff !== 0 ? ` · 차액 ${diff > 0 ? '+' : '-'}${fmtCompact(Math.abs(diff))}` : '';
    const isPtCb = !!tx.isPointCashback || /포인트/.test(String(tx.bank || ''));
    out.push({
      date: tx.date,
      createdAt: Number(tx.createdAt) || 0,
      bank: pBank,
      account: pAcct,
      amount: recv,
      faceValue: face,
      isPointCashback: isPtCb,
      label: isPtCb
        ? `포인트 캐시백 입금 (${tx.account || tx.itemName} ${fmtNum(face)}P${diffTxt})`
        : `상품권 환매 입금 (${tx.bank} ${tx.account || tx.itemName}${diffTxt})`
    });
  });
  return out;
}

function savePrepaidBalanceSnapshot({ group, item, date, balance, memo = '' }) {
  const g = String(group || '').trim();
  const it = String(item || '').trim();
  const bal = Math.round(Math.max(0, Number(balance) || 0));
  if (!g || !it) return null;
  if (!Array.isArray(state.assetTransactions)) state.assetTransactions = [];
  const primaryUser = (state.users && state.users[0] && state.users[0].name) || '본인';
  const txObj = {
    id: `atx_pps_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    action: 'acquire',
    date: date || getTodayISO(),
    owner: primaryUser,
    category: '대체/기타자산',
    bank: g,
    account: it,
    itemName: it,
    amount: bal,
    rate: 0,
    isPrepaidItem: true,
    isPrepaidSnapshot: true,
    isBalanceSnapshot: true,
    memo: String(memo || '').trim() || `${g} ${it} 잔고 기준점 갱신`,
    createdAt: Date.now()
  };
  state.assetTransactions.push(txObj);
  recomputeAllDerivedLedgers();
  saveState();
  return txObj;
}

function saveVoucherRedeem({ group, item, date, faceValue, cashReceived, payoutBank, payoutAccount, isPointCashback = false, memo = '' }) {
  const g = String(group || '').trim();
  const it = String(item || '').trim();
  const face = Math.round(Math.max(0, Number(faceValue) || 0));
  const recv = Math.round(Math.max(0, Number(cashReceived) || 0));
  if (!g || !it || !(face > 0)) return null;
  if (!Array.isArray(state.assetTransactions)) state.assetTransactions = [];
  const primaryUser = (state.users && state.users[0] && state.users[0].name) || '본인';
  const isPtCb = !!isPointCashback || /포인트/.test(g);
  const diff = recv - face;
  const finalMemo = String(memo || '').trim() || (
    isPtCb
      ? `${it} 포인트 계좌캐시백 (${fmtNum(face)}P → ${fmtNum(recv)}원${diff !== 0 ? ` · 차액 ${diff > 0 ? '+' : '-'}${fmtNum(Math.abs(diff))}원` : ''})`
      : `${it} 환매/매도 (액면 ${fmtNum(face)} → 실입금 ${fmtNum(recv)}원 · 차액 ${diff >= 0 ? '+' : '-'}${fmtNum(Math.abs(diff))}원)`
  );
  const txObj = {
    id: `atx_${isPtCb ? 'pcb' : 'vrd'}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    action: 'dispose',
    date: date || getTodayISO(),
    owner: primaryUser,
    category: '대체/기타자산',
    bank: g,
    account: it,
    itemName: it,
    amount: face,
    redeemReceived: recv,
    payoutBank: String(payoutBank || '').trim(),
    payoutAccount: String(payoutAccount || '').trim(),
    rate: 0,
    isPrepaidItem: true,
    isVoucherRedeem: true,
    isPointCashback: isPtCb,
    memo: finalMemo,
    createdAt: Date.now()
  };
  state.assetTransactions.push(txObj);
  recomputeAllDerivedLedgers();
  saveState();
  return txObj;
}

function computePrepaidAssetAccountsAsOf(cutoffIso, filterUserFn = null) {
  const primaryUser = (state.users && state.users[0] && state.users[0].name) || '본인';
  const passUser = (u) => typeof filterUserFn === 'function' ? filterUserFn(u || primaryUser) : true;
  const pointSub = getPointGroupSubName();

  // Seed catalog items + ensure every group is represented in stats
  const catalog = getPrepaidCatalog();
  const acctInfoMap = new Map();
  const ensureAcct = (g, it, isPt = false) => {
    const gg = String(g || '').trim();
    const ii = String(it || '').trim();
    if (!gg || !ii) return null;
    const k = `${gg}|${ii}`;
    if (!acctInfoMap.has(k)) {
      acctInfoMap.set(k, {
        group: gg,
        item: ii,
        isPoint: !!isPt || /포인트/.test(gg),
        snapshots: [],
        allEvents: [],
        chargeFace: 0,
        chargePaid: 0,
        discountGain: 0,
        chargeCount: 0,
        redeemFace: 0,
        redeemReceived: 0,
        redeemGain: 0,
        redeemCount: 0,
        earnedPoints: 0,
        earnedPointsCount: 0,
        usedAmt: 0,
        usedCount: 0
      });
    }
    return acctInfoMap.get(k);
  };
  catalog.forEach(c => ensureAcct(c.group, c.item, c.isPoint));

  // 1) assetTransactions: prepaid snapshots, manual acquire/dispose, voucher redeem
  (state.assetTransactions || []).forEach(tx => {
    if (!tx || (tx.date && tx.date > cutoffIso)) return;
    if (!passUser(tx.owner)) return;

    // A) Credit card bill payment -> point accumulation!
    if (tx.isCardBillPayment && Number(tx.earnedPoints) > 0 && tx.cardInst) {
      const rec = ensureAcct(pointSub, tx.cardInst, true);
      if (rec) {
        const pts = Math.round(Number(tx.earnedPoints) || 0);
        rec.earnedPoints += pts;
        rec.earnedPointsCount += 1;
        rec.allEvents.push({
          date: tx.date || '',
          createdAt: Number(tx.createdAt) || 0,
          delta: pts,
          kind: 'point_earn',
          label: `카드 적립 (${tx.cardInst} ${tx.billYM || ''} 결제)`
        });
      }
      return;
    }

    if (!isPrepaidAssetTx(tx)) return;
    const rec = ensureAcct(tx.bank, tx.account || tx.itemName, /포인트/.test(tx.bank || ''));
    if (!rec) return;

    if (tx.isPrepaidSnapshot || tx.isBalanceSnapshot) {
      rec.snapshots.push(tx);
      return;
    }

    if (tx.isVoucherRedeem) {
      const face = Math.round(Math.max(0, Number(tx.amount) || 0));
      const recv = Math.round(Math.max(0, Number(tx.redeemReceived) || 0));
      const rGain = recv - face;
      rec.redeemFace += face;
      rec.redeemReceived += recv;
      rec.redeemGain += rGain;
      rec.redeemCount += 1;
      const isPtCb = !!tx.isPointCashback || rec.isPoint;
      const toTxt = (tx.payoutBank && tx.payoutAccount) ? ` → ${tx.payoutBank} ${tx.payoutAccount} (+${fmtCompact(recv)})` : ` (실입금 ${fmtCompact(recv)})`;
      rec.allEvents.push({
        date: tx.date || '',
        createdAt: Number(tx.createdAt) || 0,
        delta: -face,
        kind: isPtCb ? 'point_cashback' : 'redeem',
        label: `${isPtCb ? '계좌캐시백' : '환매/매도'}${toTxt}`
      });
      return;
    }

    const dir = (tx.action || 'acquire') === 'dispose' ? -1 : 1;
    const amt = Math.round(Math.max(0, Number(tx.amount) || 0));
    if (amt <= 0) return;
    rec.allEvents.push({
      date: tx.date || '',
      createdAt: Number(tx.createdAt) || 0,
      delta: dir * amt,
      kind: dir > 0 ? 'asset_in' : 'asset_out',
      label: (tx.memo || '').trim() || (dir > 0 ? '수기 충전' : '수기 차감')
    });
  });

  // 2) expenseTransactions: voucher charges (+) & voucher/point spends (-)
  (state.expenseTransactions || []).forEach(tx => {
    if (!tx || !passUser(tx.user)) return;

    // A) Charging voucher/prepaid/point via card/bank/cash
    if (tx.isVoucherCharge && tx.voucherGroup && tx.voucherItem) {
      const rec = ensureAcct(tx.voucherGroup, tx.voucherItem, /포인트/.test(tx.voucherGroup));
      if (rec) {
        const paid = Math.round(Math.max(0, Number(tx.netAmount) || 0));
        const face = Math.round(Math.max(0, Number(tx.voucherFaceValue) > 0 ? Number(tx.voucherFaceValue) : paid));
        const discGain = face - paid;
        const cInfo = typeof getExpenseCancellationInfo === 'function' ? getExpenseCancellationInfo(tx) : { isCancelled: false };
        if (tx.date && tx.date <= cutoffIso) {
          rec.chargeFace += face;
          rec.chargePaid += paid;
          rec.discountGain += discGain;
          rec.chargeCount += 1;
          const gainTxt = discGain !== 0 ? ` · 할인차익 ${discGain > 0 ? '+' : '-'}${fmtNum(Math.abs(discGain))}원` : '';
          rec.allEvents.push({
            date: tx.date,
            createdAt: Number(tx.createdAt) || 0,
            delta: face,
            kind: 'charge',
            label: `${tx.payInst} 충전 (실결제 ${fmtNum(paid)}원${gainTxt})`
          });
        }
        if (cInfo.isCancelled && cInfo.cancelDate && cInfo.cancelDate <= cutoffIso && cInfo.cancelAmount > 0) {
          const ratio = paid > 0 ? Math.min(1, cInfo.cancelAmount / paid) : 1;
          const cancelFace = Math.round(face * ratio);
          const cancelGain = cancelFace - cInfo.cancelAmount;
          rec.chargeFace -= cancelFace;
          rec.chargePaid -= cInfo.cancelAmount;
          rec.discountGain -= cancelGain;
          rec.allEvents.push({
            date: cInfo.cancelDate,
            createdAt: (Number(tx.createdAt) || 0) + 1,
            delta: -cancelFace,
            kind: 'charge_cancel',
            label: `충전취소 환수 (${tx.payInst})`
          });
        }
      }
    }

    // B) Spending via 상품권/선불, 포인트, or 온누리카드(전통시장 자동 차감) (v37.12)
    const isOnnuriSpend = !!tx.isOnnuriPay && !tx.isVoucherCharge && !!tx.onnuriVoucherGroup && !!tx.onnuriVoucherItem;
    if (((tx.payType === '상품권/선불' || tx.payType === '포인트') && tx.syncAccountBalance !== false) || isOnnuriSpend) {
      const ppGroup = isOnnuriSpend ? tx.onnuriVoucherGroup : tx.payInst;
      const ppItem = isOnnuriSpend ? tx.onnuriVoucherItem : tx.payProd;
      const ppIsPt = !isOnnuriSpend && tx.payType === '포인트';
      const rec = ensureAcct(ppGroup, ppItem, ppIsPt);
      if (rec) {
        const net = Math.round(Math.max(0, Number(tx.netAmount) || 0));
        if (net > 0 && tx.date && tx.date <= cutoffIso) {
          rec.usedAmt += net;
          rec.usedCount += 1;
          rec.allEvents.push({
            date: tx.date,
            createdAt: Number(tx.createdAt) || 0,
            delta: -net,
            kind: 'spend',
            label: `${isOnnuriSpend ? `온누리카드(${tx.payProd})` : '사용'} · ${tx.cat3 || tx.cat2 || tx.cat1}${tx.memo ? ` (${tx.memo})` : ''}`
          });
        }
        if (tx.isCancelled && typeof getExpenseCancellationInfo === 'function') {
          const cInfo = getExpenseCancellationInfo(tx);
          if (cInfo.isCancelled && cInfo.cancelDate && cInfo.cancelDate <= cutoffIso && cInfo.cancelAmount > 0) {
            rec.usedAmt = Math.max(0, rec.usedAmt - cInfo.cancelAmount);
            rec.allEvents.push({
              date: cInfo.cancelDate,
              createdAt: (Number(tx.createdAt) || 0) + 1,
              delta: cInfo.cancelAmount,
              kind: 'spend_cancel',
              label: `결제취소 환급 · ${tx.cat3 || tx.cat1}`
            });
          }
        }
      }
    }
  });

  // Compute balance after latest snapshot + roll up stats by subcategory
  const rowsMap = new Map();
  const statsByGroup = new Map();
  const totalStats = {
    balance: 0,
    voucherBalance: 0,
    pointBalance: 0,
    chargeFace: 0,
    chargePaid: 0,
    discountGain: 0,
    redeemFace: 0,
    redeemReceived: 0,
    redeemGain: 0,
    netVoucherGain: 0,
    earnedPoints: 0,
    pointCashback: 0,
    usedAmt: 0
  };
  let hasAny = false;

  acctInfoMap.forEach((rec, key) => {
    const snaps = rec.snapshots.slice().sort((a, b) =>
      (a.date !== b.date ? (a.date || '').localeCompare(b.date || '') : (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0))
    );
    const latestSnap = snaps.length ? snaps[snaps.length - 1] : null;
    const hasSnapshot = !!latestSnap;
    const anchorDate = latestSnap ? (latestSnap.date || '') : '';
    const anchorCreatedAt = latestSnap ? (Number(latestSnap.createdAt) || 0) : 0;
    const baseBalance = latestSnap ? (Number(latestSnap.amount) || 0) : 0;

    const isAfterAnchor = (dt, cAt) => {
      if (!hasSnapshot) return true;
      if (!dt || dt > cutoffIso) return false;
      if (dt > anchorDate) return true;
      if (dt === anchorDate) return (Number(cAt) || 0) > anchorCreatedAt;
      return false;
    };

    const sortedAll = rec.allEvents.slice().sort((a, b) =>
      (a.date !== b.date ? (a.date || '').localeCompare(b.date || '') : a.createdAt - b.createdAt)
    );
    let bal = baseBalance;
    let activeLinkedCnt = 0;
    sortedAll.forEach(ev => {
      if (isAfterAnchor(ev.date, ev.createdAt)) {
        bal += ev.delta;
        activeLinkedCnt++;
      }
    });
    const roundedBal = Math.round(bal);
    if (hasSnapshot || sortedAll.length > 0 || roundedBal !== 0) hasAny = true;

    const row = {
      key,
      group: rec.group,
      item: rec.item,
      isPoint: rec.isPoint,
      hasSnapshot,
      anchorDate,
      snapshotBalance: baseBalance,
      balance: roundedBal,
      linkedCount: activeLinkedCnt,
      chargeFace: Math.round(rec.chargeFace),
      chargePaid: Math.round(rec.chargePaid),
      discountGain: Math.round(rec.discountGain),
      redeemFace: Math.round(rec.redeemFace),
      redeemReceived: Math.round(rec.redeemReceived),
      redeemGain: Math.round(rec.redeemGain),
      netGain: rec.isPoint ? Math.round(rec.earnedPoints + rec.discountGain + rec.redeemGain) : Math.round(rec.discountGain + rec.redeemGain),
      earnedPoints: Math.round(rec.earnedPoints),
      cashbackAmt: rec.isPoint ? Math.round(rec.redeemReceived) : 0,
      usedAmt: Math.round(rec.usedAmt),
      recentFlows: sortedAll.slice().reverse().slice(0, 12)
    };
    rowsMap.set(key, row);

    if (!statsByGroup.has(rec.group)) {
      statsByGroup.set(rec.group, {
        group: rec.group,
        isPoint: rec.isPoint,
        balance: 0,
        chargeFace: 0,
        chargePaid: 0,
        discountGain: 0,
        redeemFace: 0,
        redeemReceived: 0,
        redeemGain: 0,
        netGain: 0,
        earnedPoints: 0,
        cashbackAmt: 0,
        usedAmt: 0,
        itemCount: 0
      });
    }
    const gStat = statsByGroup.get(rec.group);
    gStat.balance += Math.max(0, roundedBal);
    gStat.chargeFace += row.chargeFace;
    gStat.chargePaid += row.chargePaid;
    gStat.discountGain += row.discountGain;
    gStat.redeemFace += row.redeemFace;
    gStat.redeemReceived += row.redeemReceived;
    gStat.redeemGain += row.redeemGain;
    gStat.earnedPoints += row.earnedPoints;
    gStat.cashbackAmt += row.cashbackAmt;
    gStat.netGain += row.netGain;
    gStat.usedAmt += row.usedAmt;
    gStat.itemCount += 1;

    totalStats.balance += Math.max(0, roundedBal);
    if (rec.isPoint) {
      totalStats.pointBalance += Math.max(0, roundedBal);
      totalStats.pointCashback += row.cashbackAmt;
    } else {
      totalStats.voucherBalance += Math.max(0, roundedBal);
      totalStats.redeemGain += row.redeemGain;
      totalStats.netVoucherGain += (row.discountGain + row.redeemGain);
    }
    totalStats.chargeFace += row.chargeFace;
    totalStats.chargePaid += row.chargePaid;
    totalStats.discountGain += row.discountGain;
    totalStats.redeemFace += row.redeemFace;
    totalStats.redeemReceived += row.redeemReceived;
    totalStats.earnedPoints += row.earnedPoints;
    totalStats.usedAmt += row.usedAmt;
  });

  return {
    rowsMap,
    statsByGroup: [...statsByGroup.values()],
    totalStats,
    total: Math.round(totalStats.balance),
    hasAny
  };
}

function getLivePrepaidBalance(group, item) {
  const g = String(group || '').trim();
  const it = String(item || '').trim();
  if (!g || !it) return null;
  const res = computePrepaidAssetAccountsAsOf(getActiveCutoffDateISO(), null);
  const row = res.rowsMap.get(`${g}|${it}`);
  return row ? { balance: row.balance, anchorDate: row.anchorDate, isPoint: row.isPoint, hasSnapshot: row.hasSnapshot } : null;
}

function recomputeNonSecAssetDetails() {
  const depGrp = (state.assetDetails || []).find(g => g.type === 'deposit' || g.catId === 'ast_dep');
  const cashGrp = (state.assetDetails || []).find(g => g.type === 'cash' || g.catId === 'ast_cash');
  const etcGrp = (state.assetDetails || []).find(g => g.type === 'etc' || g.catId === 'ast_etc');
  const cutoffIso = getActiveCutoffDateISO();

  const classifyGroup = (catName) => {
    const n = String(catName || '').trim();
    if (!n || /부동산|증권|연금/.test(n)) return null;
    if (/예금|적금|예적금|청약/.test(n)) return 'deposit';
    if (/유동성|입출금|CMA|파킹|현금/.test(n)) return 'cash';
    return 'etc';
  };

  const cashMap = new Map();
  const etcMap = new Map();

  const sorted = (state.assetTransactions || []).slice().sort((a, b) =>
    (a.date !== b.date ? (a.date || '').localeCompare(b.date || '') : (a.createdAt || 0) - (b.createdAt || 0))
  );

  sorted.forEach(tx => {
    if (tx.date && tx.date > cutoffIso) return;
    const gType = classifyGroup(tx.category);
    if (!gType || gType === 'deposit') return; // v37.75: 예적금은 아래 computeDepositContractsAsOf()에서 계약 건별 처리
    if (gType === 'etc' && (isPrepaidAssetTx(tx) || isMileageAssetTx(tx))) return;

    const act = tx.action || 'acquire';
    const dir = act === 'dispose' ? -1 : 1;
    const amt = Number(tx.amount) || 0;
    const bank = (tx.bank || '직접입력').trim();
    const acct = (tx.account || '기본 계좌').trim();
    const prod = (tx.itemName || tx.category || '자산').trim();
    const key = `${bank}|${acct}|${prod}`;

    if (gType === 'cash') {
      const targetMap = cashMap;
      if (!targetMap.has(key)) {
        targetMap.set(key, {
          sourceAssetTxId: tx.id,
          institution: bank,
          bank,
          account: acct,
          product: prod,
          startDate: tx.date || '',
          endDate: tx.endDate || '',
          depositType: 'deposit',
          taxType: tx.taxType || 'normal',
          period: tx.endDate ? `${tx.date || ''} ~ ${tx.endDate}` : (tx.category || '입출금'),
          payoutBank: (tx.payoutBank || '').trim(),
          payoutAccount: (tx.payoutAccount || '').trim(),
          rate: Number(tx.rate) || 0,
          balance: 0,
          origPrincipal: 0,
          isDisposed: false,
          disposeLabel: ''
        });
      }
      const row = targetMap.get(key);
      if (dir > 0) {
        if (tx.taxType) row.taxType = tx.taxType;
        if (tx.payoutBank) row.payoutBank = (tx.payoutBank || '').trim();
        if (tx.payoutAccount) row.payoutAccount = (tx.payoutAccount || '').trim();
        if (Number(tx.rate) > 0) row.rate = Number(tx.rate);
        if (tx.endDate) {
          row.endDate = tx.endDate;
          row.period = `${tx.date || ''} ~ ${tx.endDate}`;
        }
        row.balance += amt;
        row.origPrincipal += amt;
        row.isDisposed = false;
        row.disposeLabel = '';
      } else {
        row.balance = Math.max(0, row.balance - amt);
        if (tx.payoutBank) row.payoutBank = (tx.payoutBank || '').trim();
        if (tx.payoutAccount) row.payoutAccount = (tx.payoutAccount || '').trim();
        if (row.balance <= 0) {
          row.isDisposed = true;
          row.disposeLabel = '처분완료';
        }
      }
    } else {
      if (!etcMap.has(key)) {
        etcMap.set(key, {
          sourceAssetTxId: tx.id,
          institution: bank,
          account: acct,
          name: prod,
          ticker: '',
          tags: tx.category ? [`#${tx.category.replace(/\s+/g, '')}`] : [],
          qty: 1,
          avgPrice: 0,
          curPrice: 0,
          isDisposed: false,
          disposeLabel: ''
        });
      }
      const row = etcMap.get(key);
      if (dir > 0) {
        row.avgPrice += amt;
        row.curPrice = row.avgPrice;
        row.isDisposed = false;
        row.disposeLabel = '';
      } else {
        row.avgPrice = Math.max(0, row.avgPrice - amt);
        row.curPrice = row.avgPrice;
        if (row.curPrice <= 0) {
          row.isDisposed = true;
          row.disposeLabel = '처분완료';
        }
      }
    }
  });

  // v37.75: 예적금 계약 건별 만기·잔액·이자 집계
  if (depGrp) {
    const depState = computeDepositContractsAsOf(cutoffIso, null, { capInstallmentToCutoff: false });
    depGrp.items = depState.activeItems;
    depGrp.disposedItems = depState.disposedItems;
  }
  const linkedCashSnapshot = computeLinkedCashAccountsAsOf(cutoffIso, null);
  if (cashGrp) {
    cashGrp.items = [...linkedCashSnapshot.rowsMap.values()].filter(it => !it.isDisposed);
    cashGrp.disposedItems = [...linkedCashSnapshot.rowsMap.values()].filter(it => it.isDisposed);
    cashGrp.receivableItems = linkedCashSnapshot.receivableRowsMap ? [...linkedCashSnapshot.receivableRowsMap.values()] : [];
  }
  if (etcGrp) {
    const prepaid = computePrepaidAssetAccountsAsOf(cutoffIso, null);
    const fxData = typeof computeFxWalletsAsOf === 'function' ? computeFxWalletsAsOf(cutoffIso, null) : { rowsMap: new Map(), totalEvalKrw: 0, totalCostKrw: 0, totalUnrealizedGain: 0, totalRealizedGain: 0, hasAny: false };
    const milData = typeof computeMileageWalletsAsOf === 'function'
      ? computeMileageWalletsAsOf(cutoffIso, null)
      : { rowsMap: new Map(), totalMiles: 0, totalEvalKrw: 0, includedEvalKrw: 0, totalExpiredMiles: 0, totalExpiringSoonMiles: 0, unitKrw: 15, includeInNetWorth: false, hasAny: false };
    etcGrp.items = [...etcMap.values()].filter(it => !it.isDisposed && it.curPrice > 0);
    etcGrp.disposedItems = [...etcMap.values()].filter(it => it.isDisposed);
    etcGrp.prepaidItems = [...prepaid.rowsMap.values()];
    etcGrp.prepaidStats = prepaid.statsByGroup;
    etcGrp.prepaidTotalStats = prepaid.totalStats;
    etcGrp.fxItems = [...fxData.rowsMap.values()];
    etcGrp.fxTotalStats = {
      evalKrw: fxData.totalEvalKrw,
      costKrw: fxData.totalCostKrw,
      unrealizedGain: fxData.totalUnrealizedGain,
      realizedGain: fxData.totalRealizedGain,
      hasAny: fxData.hasAny
    };
    etcGrp.mileageItems = [...milData.rowsMap.values()];
    etcGrp.mileageTotalStats = {
      totalMiles: milData.totalMiles,
      totalEvalKrw: milData.totalEvalKrw,
      includedEvalKrw: milData.includedEvalKrw,
      totalExpiredMiles: milData.totalExpiredMiles,
      totalExpiringSoonMiles: milData.totalExpiringSoonMiles,
      unitKrw: milData.unitKrw,
      includeInNetWorth: milData.includeInNetWorth,
      hasAny: milData.hasAny
    };
    etcGrp.receivableItems = linkedCashSnapshot.receivableRowsMap ? [...linkedCashSnapshot.receivableRowsMap.values()] : [];
    etcGrp.receivableTotal = Math.round(Number(linkedCashSnapshot.receivableTotal) || 0);
  }

  // Sync active deposit/cash/etc totals to Dashboard for current YM
  const curKey = ymKey(state.currentYear, state.currentMonth);
  const syncCat = (catId, grp) => {
    if (!grp) return;
    const cat = (state.categories.asset || []).find(c => c.id === catId);
    const hasPrepaid = grp.type === 'etc' && ((grp.prepaidItems && grp.prepaidItems.length > 0) || (grp.prepaidTotalStats && grp.prepaidTotalStats.balance > 0));
    const hasFx = grp.type === 'etc' && ((grp.fxItems && grp.fxItems.length > 0) || (grp.fxTotalStats && grp.fxTotalStats.hasAny));
    const hasMileage = grp.type === 'etc' && ((grp.mileageItems && grp.mileageItems.length > 0) || (grp.mileageTotalStats && grp.mileageTotalStats.hasAny));
    const hasReceivableEtc = grp.type === 'etc' && ((grp.receivableItems && grp.receivableItems.length > 0) || (Number(grp.receivableTotal) || 0) > 0);
    if (cat && (grp.items.length || (grp.disposedItems && grp.disposedItems.length) || hasPrepaid || hasFx || hasMileage || hasReceivableEtc)) {
      cat.history = cat.history || {};
      cat.history[curKey] = calcAssetGroupTotal(grp);
    }
  };
  syncCat('ast_dep', depGrp);
  syncCat('ast_cash', cashGrp);
  syncCat('ast_etc', etcGrp);
}

function recomputeNationalPension() {
  const penGroup = (state.assetDetails || []).find(g => g.catId === 'ast_pen' || g.type === 'pension');
  if (!penGroup) return;

  const baseObj = (state.nationalPensionBase && typeof state.nationalPensionBase === 'object')
    ? state.nationalPensionBase
    : { amount: 0, asOfDate: '', memo: '' };
  const baseAmt = Math.max(0, Number(baseObj.amount) || 0);
  const baseAsOf = String(baseObj.asOfDate || '').trim();
  const baseMemo = String(baseObj.memo || '').trim();

  const cutoffYM = ymKey(state.currentYear, state.currentMonth);
  const cutoffIso = typeof getActiveCutoffDateISO === 'function'
    ? getActiveCutoffDateISO()
    : `${state.currentYear}-${pad2(state.currentMonth)}-${pad2(typeof daysInMonth === 'function' ? daysInMonth(state.currentYear, state.currentMonth) : 31)}`;
  const npsRecords = [];
  let payrollTotal = 0;
  let payrollCount = 0;
  let voluntaryTotal = 0;
  let voluntaryCount = 0;

  (state.payrollRecords || [])
    .slice()
    .sort((a, b) => (a.payDate !== b.payDate ? (a.payDate || '').localeCompare(b.payDate || '') : (a.payYM || '').localeCompare(b.payYM || '')))
    .forEach(p => {
      const empAmt = Number(p && p.deductions && p.deductions.nationalPension) || 0;
      if (!(empAmt > 0)) return;
      const pYM = (p.payDate || p.payYM || '').slice(0, 7);
      if (pYM && pYM > cutoffYM) return;
      // 기존 적립 기준일 이전(또는 같은 날) 급여분은 기존 적립금에 포함된 것으로 간주하여 중복 방지
      if (baseAsOf && p.payDate && p.payDate <= baseAsOf) return;

      const totalAmt = empAmt * 2; // 본인 50% + 회사 50%
      payrollTotal += totalAmt;
      payrollCount += 1;
      npsRecords.push({
        id: p.id,
        source: 'payroll',
        payDate: p.payDate || `${p.payYM || cutoffYM}-25`,
        payYM: p.payYM || pYM,
        user: p.user || '본인',
        empAmt,
        companyAmt: empAmt,
        totalAmt,
        createdAt: Number(p.createdAt) || 0
      });
    });

  // v37.50: 국민연금 임의납입 · 추납 · 지역가입 (본인 100% · 회사 0원 · 1배 합산)
  (state.nationalPensionVoluntary || []).forEach(v => {
    if (!v) return;
    const amt = Math.round(Number(v.amount) || 0);
    if (!(amt > 0)) return;
    const vDate = String(v.date || '').trim();
    if (!vDate || vDate > cutoffIso) return;
    voluntaryTotal += amt;
    voluntaryCount += 1;
    npsRecords.push({
      id: v.id,
      source: 'voluntary',
      kind: v.kind || 'voluntary',
      kindLabel: getNpsVoluntaryKindLabel(v.kind),
      payDate: vDate,
      payYM: vDate.slice(0, 7),
      user: v.user || '본인',
      payBank: String(v.payBank || '').trim(),
      payAccount: String(v.payAccount || '').trim(),
      memo: String(v.memo || '').trim(),
      empAmt: amt,
      companyAmt: 0,
      totalAmt: amt,
      createdAt: Number(v.createdAt) || 0
    });
  });

  npsRecords.sort((a, b) =>
    (a.payDate !== b.payDate ? (a.payDate || '').localeCompare(b.payDate || '') : (a.createdAt || 0) - (b.createdAt || 0))
  );

  penGroup.nationalPensionTotal = baseAmt + payrollTotal + voluntaryTotal;
  penGroup.nationalPensionMeta = {
    baseAmt,
    baseAsOf,
    baseMemo,
    payrollTotal,
    payrollCount,
    voluntaryTotal,
    voluntaryCount,
    records: npsRecords
  };

  // Sync updated pension total (including 국민연금) into Dashboard '연금' history
  const curKey = ymKey(state.currentYear, state.currentMonth);
  const penCat = (state.categories.asset || []).find(c => c.id === penGroup.catId);
  if (penCat) {
    penCat.history = penCat.history || {};
    penCat.history[curKey] = calcAssetGroupTotal(penGroup);
  }
}

function recomputeRealEstateFromLedger() {
  const reGrp = (state.assetDetails || []).find(g => g.type === 'realestate' || g.catId === 'ast_re');
  if (!reGrp) return;
  reGrp.items = reGrp.items || [];

  const cutoffIso = getActiveCutoffDateISO();
  const reTxs = (state.assetTransactions || [])
    .filter(tx => tx.category === '부동산')
    .slice()
    .sort((a, b) => (a.date !== b.date ? (a.date || '').localeCompare(b.date || '') : (a.createdAt || 0) - (b.createdAt || 0)));

  // Preserve user-edited metadata (currentValue, lawdCd, complexName, areaSqm, monthlyRent, propType, lastRealPriceDate, deposit)
  const prevByTxId = new Map();
  const prevByName = new Map();
  reGrp.items.forEach(it => {
    if (it.sourceAssetTxId) prevByTxId.set(it.sourceAssetTxId, it);
    if (it.name) prevByName.set(it.name, it);
  });

  // Start with manual/legacy items that have no sourceAssetTxId
  const nextItems = [];
  const itemByTxId = new Map();
  const itemByName = new Map();

  reGrp.items.forEach(it => {
    if (!it.sourceAssetTxId) {
      const clone = { ...it, isDisposed: false, disposeDate: '', disposePrice: 0, disposeFee: 0, disposeTax: 0, realizedGain: 0 };
      nextItems.push(clone);
      if (clone.name) itemByName.set(clone.name, clone);
    }
  });

  const reCatObj = ((state.categories && state.categories.asset) || []).find(c => c.id === 'ast_re' || c.name === '부동산');
  const reSubSet = new Set(((reCatObj && reCatObj.subcategories) || []).map(s => String(s && s.name || '').trim()).filter(Boolean));
  ['오피스텔', '아파트', '토지/분양권'].forEach(s => reSubSet.add(s));

  // Replay acquire & dispose transactions cleanly
  reTxs.forEach(tx => {
    const act = tx.action || 'acquire';
    const propName = (tx.itemName || '').trim() || '신규 부동산';
    if (act === 'acquire') {
      const prev = prevByTxId.get(tx.id) || prevByName.get(propName) || null;
      const buyAmt = Number(tx.amount) || 0;
      const bankTrim = String(tx.bank || '').trim();
      const acctTrim = String(tx.account || '').trim();
      const txPropType = String(tx.propType || '').trim() || (reSubSet.has(bankTrim) ? bankTrim : '');
      const txLoc = String(tx.location || '').trim()
        || (reSubSet.has(bankTrim)
          ? ((acctTrim && acctTrim !== bankTrim && acctTrim !== '직접입력') ? acctTrim : '')
          : bankTrim);
      const prevLoc = (prev && prev.location && prev.location !== '직접입력' && !reSubSet.has(prev.location)) ? prev.location : '';
      const item = {
        sourceAssetTxId: tx.id,
        acqDate: tx.date || '',
        name: propName,
        location: prevLoc || txLoc || '직접입력',
        propType: (prev && prev.propType && prev.propType !== '부동산') ? prev.propType : (txPropType || '부동산'),
        bizTaxType: (prev && prev.bizTaxType) || 'none',
        bizClosedDate: (prev && prev.bizClosedDate) || '',
        vatClawbackAmt: (prev && Number(prev.vatClawbackAmt)) || 0,
        bizHistoryNote: (prev && prev.bizHistoryNote) || '',
        buyPrice: buyAmt,
        currentValue: (prev && Number(prev.currentValue) > 0 && prev.buyPrice === buyAmt) ? Number(prev.currentValue) : ((prev && prev.lastRealPriceDate && Number(prev.currentValue) > 0) ? Number(prev.currentValue) : buyAmt),
        deposit: (prev && Number(prev.deposit)) || 0,
        monthlyRent: (prev && Number(prev.monthlyRent)) || 0,
        lawdCd: (prev && prev.lawdCd) || '',
        complexName: (prev && prev.complexName) || '',
        areaSqm: (prev && Number(prev.areaSqm)) || 0,
        lastRealPriceDate: (prev && prev.lastRealPriceDate) || '',
        note: tx.memo || (prev && prev.note) || `${tx.date || ''} 취득`,
        isDisposed: false,
        disposeDate: '',
        disposePrice: 0,
        disposeFee: 0,
        disposeTax: 0,
        realizedGain: 0
      };
      nextItems.push(item);
      itemByTxId.set(tx.id, item);
      itemByName.set(propName, item);
    } else if (act === 'dispose') {
      if (tx.date && tx.date > cutoffIso) return;
      const target = (tx.targetAssetTxId && itemByTxId.get(tx.targetAssetTxId))
        || itemByName.get(propName)
        || nextItems.find(it => !it.isDisposed && it.name === propName);
      if (target) {
        const dPrice = Number(tx.amount) || 0;
        const dFee = Number(tx.disposeFee) || 0;
        const dTax = Number(tx.disposeTax) || 0;
        target.isDisposed = true;
        target.disposeDate = tx.date || '';
        target.disposePrice = dPrice;
        target.disposeFee = dFee;
        target.disposeTax = dTax;
        target.realizedGain = Math.max(0, dPrice - dFee - dTax) - (Number(target.buyPrice) || 0);
      }
    }
  });

  reGrp.items = nextItems;

  // Sync active (non-disposed & acquired <= cutoffIso) real estate total to Dashboard '부동산'
  const curKey = ymKey(state.currentYear, state.currentMonth);
  const activeTotal = nextItems
    .filter(it => !it.isDisposed && (!it.acqDate || it.acqDate <= cutoffIso))
    .reduce((s, it) => s + (Number(it.currentValue) || 0), 0);

  const reCat = (state.categories.asset || []).find(c => c.id === 'ast_re' || c.name === '부동산');
  if (reCat) {
    reCat.history = reCat.history || {};
    reCat.history[curKey] = activeTotal;
  }
}

/* ================= STANDALONE CREDIT LINE (마이너스통장) DAILY ACCRUAL ENGINE (v36.72) ================= */
function isLeapYearNum(y) {
  return (y % 4 === 0 && y % 100 !== 0) || (y % 400 === 0);
}

function getMonthLastDayNum(y, m) {
  return new Date(y, m, 0).getDate();
}

function isoToUtcDayNum(iso) {
  const parts = String(iso || '').split('-').map(Number);
  if (parts.length < 3 || !parts[0] || !parts[1] || !parts[2]) return NaN;
  return Math.floor(Date.UTC(parts[0], parts[1] - 1, parts[2]) / 86400000);
}

function utcDayNumToDateParts(dayNum) {
  const dt = new Date(dayNum * 86400000);
  const y = dt.getUTCFullYear();
  const m = dt.getUTCMonth() + 1;
  const d = dt.getUTCDate();
  return { y, m, d, iso: `${y}-${pad2(m)}-${pad2(d)}`, ym: `${y}-${pad2(m)}` };
}

function getLinkedCreditLineEvents(loanTx, allDebtTxs) {
  if (!loanTx) return [];
  return (allDebtTxs || []).filter(r => {
    const act = r && (r.action || 'start');
    if (act !== 'draw' && act !== 'repay' && act !== 'adjust') return false;
    if (r.targetDebtId && r.targetDebtId === loanTx.id) return true;
    if (!r.targetDebtId && r.category === loanTx.category && r.bank === loanTx.bank && r.account === loanTx.account && (r.startDate || '') >= (loanTx.startDate || '')) {
      return true;
    }
    return false;
  }).sort((a, b) => (a.startDate !== b.startDate ? (a.startDate || '').localeCompare(b.startDate || '') : (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0)));
}

function getLinkedLoanAdjustEvents(loanTx, allDebtTxs) {
  if (!loanTx) return [];
  return (allDebtTxs || []).filter(r => {
    if (!r || (r.action || 'start') !== 'adjust') return false;
    if (r.targetDebtId && r.targetDebtId === loanTx.id) return true;
    if (!r.targetDebtId && r.category === loanTx.category && r.bank === loanTx.bank && r.account === loanTx.account && (r.startDate || '') >= (loanTx.startDate || '')) {
      return true;
    }
    return false;
  }).sort((a, b) => (a.startDate !== b.startDate ? (a.startDate || '').localeCompare(b.startDate || '') : (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0)));
}

function resolveLoanEffectiveTermsAsOf(loanTx, allDebtTxs, cutoffIso) {
  let rate = Math.max(0, Number(loanTx && loanTx.rate) || 0);
  let endDate = (loanTx && loanTx.endDate) || '';
  let creditLimit = Math.max(0, Number(loanTx && loanTx.creditLimit) || 0);
  let isClosed = false;
  let closedDate = '';
  getLinkedLoanAdjustEvents(loanTx, allDebtTxs).forEach(ev => {
    if (ev.startDate && cutoffIso && ev.startDate > cutoffIso) return;
    const am = ev.adjustMode || 'snapshot';
    if (Number(ev.rate) > 0) rate = Number(ev.rate);
    if (Number(ev.creditLimit) > 0) creditLimit = Number(ev.creditLimit);
    if (am === 'extend' && ev.endDate) endDate = ev.endDate;
    if (am === 'close') {
      isClosed = true;
      closedDate = ev.startDate || closedDate;
    }
  });
  return { rate, endDate, creditLimit, isClosed, closedDate };
}

function simulateCreditLine(loanTx, allDebtTxs, endDateIso) {
  const initRate = Math.max(0, Number(loanTx && loanTx.rate) || 0);
  const initLimit = Math.max(0, Number(loanTx && loanTx.creditLimit) || 0);
  const initEndDate = (loanTx && loanTx.endDate) || '';
  const interestDay = Math.max(1, Math.min(31, Number(loanTx && loanTx.interestDay) || 25));
  const interestMode = (loanTx && loanTx.interestMode === 'separate') ? 'separate' : 'capitalize';
  const emptyRes = {
    balance: 0,
    rate: initRate,
    creditLimit: initLimit,
    endDate: initEndDate,
    isClosed: false,
    closedDate: '',
    interestDay,
    interestMode,
    dailyInterest: 0,
    periodAccrued: 0,
    interestByYM: {},
    cumulativeInterest: 0,
    lastSnapshotDate: '',
    eventsLog: []
  };
  if (!loanTx || !loanTx.startDate || !endDateIso || endDateIso < loanTx.startDate) return emptyRes;

  const startDayNum = isoToUtcDayNum(loanTx.startDate);
  const rawEndDayNum = isoToUtcDayNum(endDateIso);
  if (!Number.isFinite(startDayNum) || !Number.isFinite(rawEndDayNum) || rawEndDayNum < startDayNum) return emptyRes;
  const endDayNum = Math.min(rawEndDayNum, startDayNum + 4000);

  const linkedEvents = getLinkedCreditLineEvents(loanTx, allDebtTxs);
  const eventsByDate = {};
  linkedEvents.forEach(ev => {
    if (!ev.startDate || ev.startDate > endDateIso) return;
    if (!eventsByDate[ev.startDate]) eventsByDate[ev.startDate] = [];
    eventsByDate[ev.startDate].push(ev);
  });

  let bal = Math.max(0, Number(loanTx.amount) || 0);
  let rate = initRate;
  let creditLimit = initLimit;
  let endDate = initEndDate;
  let isClosed = false;
  let closedDate = '';
  let periodAccrued = 0;
  let cumInt = 0;
  let lastSnapshotDate = '';
  const interestByYMRaw = {};
  const eventsLog = [];

  if (bal > 0) {
    eventsLog.push({
      id: loanTx.id,
      date: loanTx.startDate,
      kind: 'start',
      delta: bal,
      balanceAfter: Math.round(bal),
      rate,
      label: (loanTx.memo || '').trim() || '한도대출 시작'
    });
  }

  for (let dn = startDayNum; dn <= endDayNum; dn++) {
    const dp = utcDayNumToDateParts(dn);
    const yearDays = isLeapYearNum(dp.y) ? 366 : 365;
    const billDay = Math.min(interestDay, getMonthLastDayNum(dp.y, dp.m));

    // 1) 월 이자납입일 결산 (원금가산 또는 별도납부)
    if (dn > startDayNum && dp.d === billDay && periodAccrued > 0) {
      const billed = Math.round(periodAccrued);
      if (interestMode === 'capitalize' && billed > 0) {
        bal += billed;
        eventsLog.push({
          id: `cl_cap_${loanTx.id}_${dp.iso}`,
          date: dp.iso,
          kind: 'interest_cap',
          delta: billed,
          balanceAfter: Math.round(bal),
          rate,
          label: `월 이자 원금가산 (연 ${rate.toFixed(2)}%)`
        });
      }
      periodAccrued = 0;
    }

    // 2) 당일 인출/상환/잔고기준점/금리변경 이벤트 적용
    const dayEvs = eventsByDate[dp.iso];
    if (dayEvs && dayEvs.length) {
      dayEvs.forEach(ev => {
        const act = ev.action || 'repay';
        if (act === 'draw') {
          const amt = Math.max(0, Number(ev.amount) || 0);
          bal += amt;
          eventsLog.push({
            id: ev.id,
            date: dp.iso,
            kind: 'draw',
            delta: amt,
            balanceAfter: Math.round(bal),
            rate,
            label: (ev.memo || '').trim() || '추가인출'
          });
        } else if (act === 'repay') {
          const amt = Math.max(0, Number(ev.amount) || 0);
          const prevBal = bal;
          bal = Math.max(0, bal - amt);
          eventsLog.push({
            id: ev.id,
            date: dp.iso,
            kind: 'repay',
            delta: -(prevBal - bal),
            rawAmt: amt,
            balanceAfter: Math.round(bal),
            rate,
            label: (ev.memo || '').trim() || '수시상환'
          });
        } else if (act === 'adjust') {
          const adjMode = ev.adjustMode || 'snapshot';
          if (adjMode === 'snapshot') {
            const nextBal = Math.max(0, Number(ev.amount) || 0);
            const diff = nextBal - bal;
            bal = nextBal;
            lastSnapshotDate = dp.iso;
            if (Number(ev.rate) > 0) rate = Number(ev.rate);
            if (Number(ev.creditLimit) > 0) creditLimit = Number(ev.creditLimit);
            eventsLog.push({
              id: ev.id,
              date: dp.iso,
              kind: 'snapshot',
              delta: diff,
              balanceAfter: Math.round(bal),
              rate,
              label: (ev.memo || '').trim() || '잔고 기준점 갱신'
            });
          } else if (adjMode === 'extend') {
            if (ev.endDate) endDate = ev.endDate;
            if (Number(ev.rate) > 0) rate = Number(ev.rate);
            if (Number(ev.creditLimit) > 0) creditLimit = Number(ev.creditLimit);
            eventsLog.push({
              id: ev.id,
              date: dp.iso,
              kind: 'extend',
              delta: 0,
              balanceAfter: Math.round(bal),
              rate,
              label: `만기 연장 (~${endDate || '-'}${Number(ev.rate) > 0 ? ` · 연 ${rate.toFixed(2)}%` : ''})${ev.memo ? ` · ${ev.memo}` : ''}`
            });
          } else if (adjMode === 'close') {
            const prevBal = bal;
            bal = 0;
            periodAccrued = 0;
            isClosed = true;
            closedDate = dp.iso;
            eventsLog.push({
              id: ev.id,
              date: dp.iso,
              kind: 'close',
              delta: -prevBal,
              balanceAfter: 0,
              rate,
              label: (ev.memo || '').trim() || '한도대출 약정 해지'
            });
          } else {
            if (Number(ev.rate) > 0) rate = Number(ev.rate);
            if (Number(ev.creditLimit) > 0) creditLimit = Number(ev.creditLimit);
            eventsLog.push({
              id: ev.id,
              date: dp.iso,
              kind: 'rate_change',
              delta: 0,
              balanceAfter: Math.round(bal),
              rate,
              label: `금리/한도 변경 (연 ${rate.toFixed(2)}%${Number(ev.creditLimit) > 0 ? ` · 한도 ${fmtCompact(creditLimit)}` : ''})${ev.memo ? ` · ${ev.memo}` : ''}`
            });
          }
        }
      });
    }

    if (isClosed) break;

    // 3) 일할 이자 적수 누적 (일 마감잔액 × 연이율 ÷ 365/366)
    if (bal > 0 && rate > 0) {
      const dayInt = bal * (rate / 100) / yearDays;
      interestByYMRaw[dp.ym] = (interestByYMRaw[dp.ym] || 0) + dayInt;
      periodAccrued += dayInt;
      cumInt += dayInt;
    }
  }

  const interestByYM = {};
  Object.entries(interestByYMRaw).forEach(([mk, v]) => {
    interestByYM[mk] = Math.round(v);
  });

  const endY = Number(endDateIso.slice(0, 4)) || state.currentYear;
  const endYearDays = isLeapYearNum(endY) ? 366 : 365;
  const dailyInterest = (bal > 0 && rate > 0) ? Math.round(bal * (rate / 100) / endYearDays) : 0;

  return {
    balance: isClosed ? 0 : Math.round(bal),
    rate,
    creditLimit: Math.round(creditLimit),
    endDate,
    isClosed,
    closedDate,
    interestDay,
    interestMode,
    dailyInterest: isClosed ? 0 : dailyInterest,
    periodAccrued: isClosed ? 0 : Math.round(periodAccrued),
    interestByYM,
    cumulativeInterest: Math.round(cumInt),
    lastSnapshotDate,
    eventsLog
  };
}

function computeLoanInterestForMonth(loanTx, targetY, targetM, linkedRepays, opts = null) {
  if (!loanTx || loanTx.category === '임대보증금' || !loanTx.startDate) return { balance: 0, interest: 0 };

  const targetYM = ymKey(targetY, targetM);
  const startYM = (loanTx.startDate || '').slice(0, 7);
  const endYM = (loanTx.endDate || '').slice(0, 7);
  if (targetYM < startYM) return { balance: 0, interest: 0 };

  const repayType = loanTx.repayType || 'bullet';
  // For credit_line (한도대출): daily-accrual simulation (handles 0 initial balance, draws, repays, snapshots, rate changes, capitalization)
  if (repayType === 'credit_line') {
    const moEndIso = `${targetY}-${pad2(targetM)}-${pad2(getMonthLastDayNum(targetY, targetM))}`;
    const sim = simulateCreditLine(loanTx, state.debtTransactions || [], moEndIso);
    return {
      balance: sim.balance,
      interest: sim.interestByYM[targetYM] || 0,
      rate: sim.rate,
      creditLimit: sim.creditLimit,
      dailyInterest: sim.dailyInterest,
      interestDay: sim.interestDay,
      interestMode: sim.interestMode
    };
  }

  const moEndIso = `${targetY}-${pad2(targetM)}-${pad2(getMonthLastDayNum(targetY, targetM))}`;
  const effTerms = resolveLoanEffectiveTermsAsOf(loanTx, state.debtTransactions || [], moEndIso);
  const effEndDate = effTerms.endDate || loanTx.endDate || '';
  const effEndYM = effEndDate.slice(0, 7);
  const principal = Number(loanTx.amount) || 0;
  const effRatePct = effTerms.rate > 0 ? effTerms.rate : (Number(loanTx.rate) || 0);
  const annualRate = effRatePct / 100;
  if (!(principal > 0) || !(annualRate > 0)) return { balance: 0, interest: 0 };

  // Sum manual repayments strictly before or in targetYM
  let manualRepaidBefore = 0;
  let manualRepaidUpTo = 0;
  (linkedRepays || []).forEach(r => {
    if ((r.action || 'start') !== 'repay') return;
    const rYM = (r.startDate || '').slice(0, 7);
    const amt = Number(r.amount) || 0;
    if (rYM < targetYM) manualRepaidBefore += amt;
    if (rYM <= targetYM) manualRepaidUpTo += amt;
  });

  const rMon = annualRate / 12;

  // If fully repaid before this month, 0 interest
  const baseRem = Math.max(0, principal - manualRepaidBefore);
  if (baseRem <= 0) return { balance: 0, interest: 0 };

  if (repayType === 'bullet') {
    // 만기일 경과(연장 미등록) 시 자동 만기상환 처리 (v37.02)
    if (effEndYM && targetYM > effEndYM) return { balance: 0, interest: 0, rate: effRatePct, isOverdue: false };
    // v37.33: 실행월 납입일 도래 전 청구 제외 & 실제 일수(초일산입·말일불산입) 기준 정기이자 + 만기 잔여이자 합산
    const bInfo = getBulletLoanMonthInterestInfo(loanTx, targetY, targetM, state.debtTransactions || [], linkedRepays);
    const asOfIso = opts && opts.asOfIso ? String(opts.asOfIso).trim() : '';
    const regAmt = (bInfo.hasRegular && (!asOfIso || bInfo.regularDate <= asOfIso)) ? bInfo.regularInterest : 0;
    const regDays = (bInfo.hasRegular && (!asOfIso || bInfo.regularDate <= asOfIso)) ? bInfo.regularDays : 0;
    const stubAmt = (bInfo.hasStub && (!asOfIso || bInfo.stubDate <= asOfIso)) ? bInfo.stubInterest : 0;
    const stubDays = (bInfo.hasStub && (!asOfIso || bInfo.stubDate <= asOfIso)) ? bInfo.stubDays : 0;
    return {
      balance: baseRem,
      interest: regAmt + stubAmt,
      rate: bInfo.rate || effRatePct,
      isOverdue: false,
      payDay: bInfo.payDay,
      days: regDays + stubDays,
      regularDate: regAmt > 0 ? bInfo.regularDate : '',
      regularDays: regDays,
      regularInterest: regAmt,
      stubDate: stubAmt > 0 ? bInfo.stubDate : '',
      stubDays,
      stubInterest: stubAmt,
      hasRegular: regAmt > 0,
      hasStub: stubAmt > 0
    };
  }

  if (effEndYM && targetYM > effEndYM) return { balance: 0, interest: 0 };

  // v37.33: 원리금/원금균등 대출도 실행월 납입일 <= 실행일이면 청구이자 0원 (잔액은 baseRem 유지)
  const maxDAmort = getMonthLastDayNum(targetY, targetM);
  const rawAmortPayDay = Number(loanTx.payDay) || Number((loanTx.startDate || '').slice(8, 10)) || 14;
  const amortPayDate = `${targetYM}-${pad2(Math.max(1, Math.min(maxDAmort, rawAmortPayDay)))}`;
  if (amortPayDate <= loanTx.startDate) {
    return { balance: baseRem, interest: 0, rate: effRatePct };
  }

  const [sy, sm] = loanTx.startDate.split('-').map(Number);
  const totalMonths = effEndYM ? Math.max(1, (Number(effEndYM.slice(0, 4)) - sy) * 12 + (Number(effEndYM.slice(5, 7)) - sm)) : 12;
  const elapsed = (targetY - sy) * 12 + (targetM - sm);
  if (elapsed < 0 || elapsed >= totalMonths) return { balance: 0, interest: 0 };

  if (repayType === 'principal') {
    const monthlyPrincipal = principal / totalMonths;
    const schedRem = Math.max(0, principal - monthlyPrincipal * elapsed);
    const effBal = Math.max(0, Math.min(schedRem, baseRem));
    return { balance: Math.round(effBal), interest: Math.round(effBal * rMon) };
  }

  // equal (원리금균등)
  const powN = Math.pow(1 + rMon, totalMonths);
  const powK = Math.pow(1 + rMon, elapsed);
  const schedRem = powN > 1 ? Math.max(0, principal * (powN - powK) / (powN - 1)) : Math.max(0, principal * (1 - elapsed / totalMonths));
  const effBal = Math.max(0, Math.min(schedRem, baseRem));
  return { balance: Math.round(effBal), interest: Math.round(effBal * rMon) };
}

function getLinkedRepaysForLoan(loanTx, allDebtTxs) {
  return (allDebtTxs || []).filter(r => {
    if ((r.action || 'start') !== 'repay') return false;
    if (r.targetDebtId && r.targetDebtId === loanTx.id) return true;
    if (!r.targetDebtId && r.category === loanTx.category && r.bank === loanTx.bank && r.account === loanTx.account && (r.startDate || '') >= (loanTx.startDate || '')) {
      return true;
    }
    return false;
  });
}

function recomputeDebtLedgerAndFinanceCost() {
  const allTxs = state.debtTransactions || [];
  const cutoffIso = getActiveCutoffDateISO();
  const cutoffY = Number(cutoffIso.slice(0, 4));
  const cutoffM = Number(cutoffIso.slice(5, 7));
  const curKey = ymKey(state.currentYear, state.currentMonth);
  const curMoEndIso = `${state.currentYear}-${pad2(state.currentMonth)}-${pad2(getMonthLastDayNum(state.currentYear, state.currentMonth))}`;
  const catBalanceSum = {};
  const catsWithTxs = new Set();
  const matchedChildIds = new Set();

  allTxs.forEach(tx => {
    if ((tx.action || 'start') !== 'start') return;
    if (tx.category) catsWithTxs.add(tx.category);

    const isStarted = !tx.startDate || tx.startDate <= cutoffIso;

    if (tx.repayType === 'credit_line') {
      const clEvents = getLinkedCreditLineEvents(tx, allTxs);
      clEvents.forEach(ev => { if (ev.id) matchedChildIds.add(ev.id); });
      const simCut = isStarted ? simulateCreditLine(tx, allTxs, cutoffIso) : simulateCreditLine(tx, allTxs, '');
      const simFullMo = isStarted ? simulateCreditLine(tx, allTxs, curMoEndIso) : simCut;
      tx._remainingBalance = simCut.balance;
      tx._effectiveRate = simCut.rate;
      tx._effectiveCreditLimit = simCut.creditLimit;
      tx._dailyInterest = simCut.dailyInterest;
      tx._curMonthInterest = simFullMo.interestByYM[curKey] || 0;
      tx._cumulativeInterest = simCut.cumulativeInterest;
      tx._creditLineEvents = simCut.eventsLog;
      tx._lastSnapshotDate = simCut.lastSnapshotDate;
      tx._effectiveEndDate = simCut.endDate || tx.endDate || '';
      const clExpiredZero = !simCut.isClosed && !!tx._effectiveEndDate && cutoffIso > tx._effectiveEndDate && simCut.balance <= 0;
      tx._isClosed = !!simCut.isClosed || clExpiredZero;
      tx._closedDate = simCut.closedDate || (clExpiredZero ? tx._effectiveEndDate : '');
      tx._isFullyRepaid = !!tx._isClosed;
      tx._isOverdue = !tx._isClosed && !!tx._effectiveEndDate && cutoffIso > tx._effectiveEndDate;
      tx._repayModeLabel = simCut.isClosed ? '약정해지' : (clExpiredZero ? '만기종료' : '');
      if (isStarted && tx.category && tx.category !== '카드할부') {
        catBalanceSum[tx.category] = (catBalanceSum[tx.category] || 0) + simCut.balance;
      }
      return;
    }

    const effTerms = resolveLoanEffectiveTermsAsOf(tx, allTxs, cutoffIso);
    const effEndDate = effTerms.endDate || tx.endDate || '';
    tx._effectiveEndDate = effEndDate;
    tx._effectiveRate = effTerms.rate > 0 ? effTerms.rate : (Number(tx.rate) || 0);
    tx._isClosed = false;
    tx._closedDate = '';

    const repays = getLinkedRepaysForLoan(tx, allTxs).filter(r => !r.startDate || r.startDate <= cutoffIso);
    repays.forEach(r => { if (r.id) matchedChildIds.add(r.id); });
    const totalRepaid = repays.reduce((s, r) => s + (Number(r.amount) || 0), 0);
    const origAmt = Number(tx.amount) || 0;

    let remBal = isStarted ? Math.max(0, origAmt - totalRepaid) : 0;
    const isAutoMatured = isStarted && tx.category !== '임대보증금' && !!effEndDate && cutoffIso > effEndDate;
    if (isAutoMatured) {
      // 만기일 경과(연장 미등록) 시 기본 자동 만기상환 처리 (v37.02)
      remBal = 0;
    } else if (isStarted && tx.category !== '임대보증금' && (tx.repayType === 'equal' || tx.repayType === 'principal')) {
      const sched = computeLoanInterestForMonth(tx, cutoffY, cutoffM, repays);
      remBal = Math.max(0, Math.min(remBal, sched.balance));
    }

    tx._remainingBalance = remBal;
    tx._isFullyRepaid = isStarted && remBal <= 0 && (totalRepaid > 0 || isAutoMatured);
    tx._isOverdue = isStarted && !tx._isFullyRepaid && remBal > 0 && !!effEndDate && cutoffIso > effEndDate && tx.category === '임대보증금';
    const lastRepay = repays.slice().sort((a, b) => (b.startDate || '').localeCompare(a.startDate || ''))[0];
    tx._repayModeLabel = lastRepay ? (lastRepay.repayMode === 'early' ? '조기상환' : (lastRepay.repayMode === 'scheduled' ? '정기상환' : '만기상환')) : (isAutoMatured ? '만기상환' : '');

    if (isStarted && tx.category && tx.category !== '카드할부') {
      catBalanceSum[tx.category] = (catBalanceSum[tx.category] || 0) + remBal;
    }

    // Compute cumulative interest from startDate up to cutoffYM (or maturity/repayment month)
    let cumInt = 0;
    if (isStarted && tx.category !== '임대보증금' && tx.startDate && (Number(tx.rate) || 0) > 0) {
      const [sy, sm] = tx.startDate.split('-').map(Number);
      const stopIso = (tx._isFullyRepaid && lastRepay && lastRepay.startDate)
        ? lastRepay.startDate
        : (isAutoMatured ? effEndDate : cutoffIso);
      const endLimitY = Number(stopIso.slice(0, 4)) || cutoffY;
      const endLimitM = Number(stopIso.slice(5, 7)) || cutoffM;
      let cy = sy, cm = sm, guard = 0;
      while ((cy < endLimitY || (cy === endLimitY && cm <= endLimitM)) && guard < 360) {
        const res = computeLoanInterestForMonth(tx, cy, cm, repays, { asOfIso: stopIso });
        cumInt += res.interest;
        cm += 1;
        if (cm > 12) { cm = 1; cy += 1; }
        guard += 1;
      }
    }
    tx._cumulativeInterest = Math.round(cumInt);
  });

  // Subtract any unmatched repay transactions (e.g., legacy repays without targetDebtId)
  allTxs.forEach(r => {
    if ((r.action || 'start') !== 'repay') return;
    if (r.id && matchedChildIds.has(r.id)) return;
    if (r.startDate && r.startDate > cutoffIso) return;
    if (r.category && r.category !== '카드할부') {
      catsWithTxs.add(r.category);
      catBalanceSum[r.category] = Math.max(0, (catBalanceSum[r.category] || 0) - (Number(r.amount) || 0));
    }
  });

  // Sync actual remaining balances (scheduled amortization + credit_line daily-simulated balance) into Dashboard debt categories
  (state.categories.debt || []).forEach(cat => {
    if (cat.id === 'dbt_3' || cat.name === '카드할부') return;
    if (catsWithTxs.has(cat.name)) {
      cat.history = cat.history || {};
      cat.history[curKey] = Math.max(0, Math.round(catBalanceSum[cat.name] || 0));
    }
  });
}

function getMonthlyFinanceCostBreakdown(targetY, targetM, filterUserFn = null) {
  const allTxs = state.debtTransactions || [];
  const primaryUser = (state.users && state.users[0] && state.users[0].name) || '본인';
  const rows = [];
  let total = 0;

  allTxs.forEach(tx => {
    if ((tx.action || 'start') !== 'start') return;
    if (tx.category === '임대보증금') return;
    if (typeof filterUserFn === 'function' && !filterUserFn(tx.debtor || primaryUser)) return;
    const repays = getLinkedRepaysForLoan(tx, allTxs);
    const res = computeLoanInterestForMonth(tx, targetY, targetM, repays);
    if (res.interest > 0) {
      total += res.interest;
      rows.push({
        id: tx.id,
        name: `${tx.bank || ''} ${tx.account || tx.category}`.trim(),
        category: tx.category,
        repayType: tx.repayType || 'bullet',
        rate: res.rate !== undefined ? Number(res.rate) : (Number(tx.rate) || 0),
        creditLimit: res.creditLimit !== undefined ? Number(res.creditLimit) : (Number(tx.creditLimit) || 0),
        dailyInterest: Number(res.dailyInterest) || 0,
        interestMode: res.interestMode || tx.interestMode || '',
        interestDay: Number(res.interestDay || tx.interestDay) || 25,
        payDay: Number(res.payDay || tx.payDay) || 0,
        days: Number(res.days) || 0,
        regularDate: res.regularDate || '',
        regularDays: Number(res.regularDays) || 0,
        regularInterest: Number(res.regularInterest) || 0,
        stubDate: res.stubDate || '',
        stubDays: Number(res.stubDays) || 0,
        stubInterest: Number(res.stubInterest) || 0,
        balance: res.balance,
        interest: res.interest
      });
    }
  });

  return { total: Math.round(total), rows };
}


/* ================= CASH INCOME & EXPENSE LEDGER RECOMPUTE (v36.53) =================
   Rebuilds Dashboard cat.history for income (e.g. 근로소득/연금소득) & expense categories
   directly from incomeTransactions / expenseTransactions so phone/tablet backup restores
   or setting reloads can never leave cat.history out of sync with the transaction ledger.
*/
function ensurePayrollLinkedIncomeTransactions() {
  if (!Array.isArray(state.payrollRecords) || !state.payrollRecords.length) return;
  if (!Array.isArray(state.incomeTransactions)) state.incomeTransactions = [];
  const primaryUser = (state.users && state.users[0] && state.users[0].name) || '본인';

  state.payrollRecords.forEach(rec => {
    if (!rec || !(Number(rec.netPay) > 0)) return;
    const payId = rec.id;
    const linkedId = rec.linkedIncomeTxId || (payId ? `itx_${payId}` : '');
    const exists = state.incomeTransactions.some(t =>
      (linkedId && t.id === linkedId) || (payId && t.linkedPayrollId === payId)
    );
    if (exists) return;

    const payYM = rec.payYM || (rec.payDate || '').slice(0, 7) || ymKey(state.currentYear, state.currentMonth);
    const payDate = rec.payDate || `${payYM}-25`;
    const grossPay = Number(rec.grossPay) || 0;
    const totalDed = Number(rec.totalDeductions) || 0;
    const memoStr = `[급여명세서 ${payYM}] 세전 ${fmtNum(grossPay)}원 / 공제 ${fmtNum(totalDed)}원${rec.memo ? ` · ${rec.memo}` : ''}`;
    const newIncId = linkedId || `itx_pay_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    rec.linkedIncomeTxId = newIncId;
    state.incomeTransactions.push({
      id: newIncId,
      linkedPayrollId: payId || '',
      date: payDate,
      user: rec.user || primaryUser,
      cat1: rec.cat1 || '근로소득',
      cat2: rec.cat2 || '정기급여',
      bank: rec.bank || '',
      account: rec.account || '',
      amount: Number(rec.netPay) || 0,
      includeTax: true,
      memo: memoStr,
      createdAt: rec.createdAt || Date.now()
    });
  });
}

function recomputeCashIncomeAndExpenseFromLedger() {
  ensurePayrollLinkedIncomeTransactions();
  const curKey = ymKey(state.currentYear, state.currentMonth);
  const cutoffIso = getActiveCutoffDateISO();

  // 1) Rebuild non-derived Income categories (근로소득, 연금소득, custom income cats) from incomeTransactions
  const incTxs = state.incomeTransactions || [];
  if (incTxs.length > 0) {
    const incByCatYM = {};
    incTxs.forEach(tx => {
      if (tx.date && tx.date > cutoffIso) return;
      const catName = String(tx.cat1 || '').trim();
      const ym = (tx.date || '').slice(0, 7);
      if (!catName || !ym) return;
      if (!incByCatYM[catName]) incByCatYM[catName] = {};
      incByCatYM[catName][ym] = (incByCatYM[catName][ym] || 0) + (Number(tx.amount) || 0);
    });

    const incLogByCatYM = {};
    (state.logs || []).forEach(l => {
      if (l.section !== 'income' || l.mode !== 'add') return;
      const ym = l.ymKey || (l.date ? l.date.replace('.', '-') : '');
      const catName = String(l.category || '').trim();
      if (!catName || !ym) return;
      if (!incLogByCatYM[catName]) incLogByCatYM[catName] = {};
      incLogByCatYM[catName][ym] = (incLogByCatYM[catName][ym] || 0) + (Number(l.amount) || 0);
    });

    (state.categories.income || []).forEach(cat => {
      // inc_2(금융소득), inc_3(사업소득), inc_4(양도·기타소득) are rebuilt by their own dedicated engines
      if (
        cat.id === 'inc_2' || cat.name === '금융소득' ||
        cat.id === 'inc_3' || cat.name === '사업소득' || cat.name === '임대소득' ||
        cat.id === 'inc_4' || cat.name === '양도·기타소득' ||
        cat.id === 'inc_5' || cat.name === '연금소득'
      ) {
        return;
      }
      const baseMap = (cat.baseHistory && typeof cat.baseHistory === 'object') ? cat.baseHistory : {};
      const txMap = incByCatYM[cat.name] || {};
      const logMap = incLogByCatYM[cat.name] || {};
      const allKeys = new Set([
        ...Object.keys(baseMap),
        ...Object.keys(txMap),
        ...Object.keys(logMap),
        ...Object.keys(cat.history || {}),
        curKey
      ]);
      const nextHistory = {};
      allKeys.forEach(k => {
        const sumVal = (Number(baseMap[k]) || 0) + (Number(txMap[k]) || 0) + (Number(logMap[k]) || 0);
        nextHistory[k] = Math.abs(sumVal) < 0.001 ? 0 : sumVal;
      });
      cat.history = nextHistory;
    });
  }

  // 2) Rebuild Expense categories from expenseTransactions (with full/partial cancellation support)
  const expTxs = state.expenseTransactions || [];
  if (expTxs.length > 0) {
    const expByCatYM = {};
    expTxs.forEach(tx => {
      if (tx.isVoucherCharge) return;
      if (tx.date && tx.date > cutoffIso) return;
      const catName = String(tx.cat1 || '').trim();
      const ym = (tx.date || '').slice(0, 7);
      if (!catName || !ym) return;
      if (!expByCatYM[catName]) expByCatYM[catName] = {};
      expByCatYM[catName][ym] = (expByCatYM[catName][ym] || 0) + (Number(tx.netAmount) || 0);

      if (tx.isCancelled && typeof getExpenseCancellationInfo === 'function') {
        const cInfo = getExpenseCancellationInfo(tx);
        if (cInfo.isCancelled && cInfo.cancelYM && cInfo.cancelAmount > 0 && (!cInfo.cancelDate || cInfo.cancelDate <= cutoffIso)) {
          expByCatYM[catName][cInfo.cancelYM] = (expByCatYM[catName][cInfo.cancelYM] || 0) - cInfo.cancelAmount;
        }
      }
    });

    const expLogByCatYM = {};
    (state.logs || []).forEach(l => {
      if (l.section !== 'expense' || l.mode !== 'add') return;
      const ym = l.ymKey || (l.date ? l.date.replace('.', '-') : '');
      const catName = String(l.category || '').trim();
      if (!catName || !ym) return;
      if (!expLogByCatYM[catName]) expLogByCatYM[catName] = {};
      expLogByCatYM[catName][ym] = (expLogByCatYM[catName][ym] || 0) + (Number(l.amount) || 0);
    });

    (state.categories.expense || []).forEach(cat => {
      const baseMap = (cat.baseHistory && typeof cat.baseHistory === 'object') ? cat.baseHistory : {};
      const txMap = expByCatYM[cat.name] || {};
      const logMap = expLogByCatYM[cat.name] || {};
      const allKeys = new Set([
        ...Object.keys(baseMap),
        ...Object.keys(txMap),
        ...Object.keys(logMap),
        ...Object.keys(cat.history || {}),
        curKey
      ]);
      const nextHistory = {};
      allKeys.forEach(k => {
        const sumVal = (Number(baseMap[k]) || 0) + (Number(txMap[k]) || 0) + (Number(logMap[k]) || 0);
        nextHistory[k] = Math.abs(sumVal) < 0.001 ? 0 : sumVal;
      });
      cat.history = nextHistory;
    });
  }
}


/* ================= PAST-MONTH ASSET & DEBT MONTH-END HISTORY SYNC (v36.54) =================
   Prevents mid-month date cutoffs (e.g. 2026.11.14) or partial backup restores from leaving
   stale/dipped cat.history values in prior months of the 6-month Dashboard trend.
*/
function computeSecAndPenTotalsAsOf(cutoffIso, priceMap) {
  const secGroup = (state.assetDetails || []).find(g => g.catId === 'ast_sec');
  const penGroup = (state.assetDetails || []).find(g => g.catId === 'ast_pen');
  if (!secGroup || !penGroup) return { secTotal: 0, penTotalExNps: 0, hasSecTx: false, hasPenTx: false };

  const secCash = {};
  const penCash = {};
  (state.investAccounts || []).forEach(acc => {
    const k = `${acc.institution}|${acc.account}`;
    const c = Number(acc.baseCash) || 0;
    if (acc.groupCatId === 'ast_pen') penCash[k] = c;
    else secCash[k] = c;
  });

  const holdingMap = new Map();
  let hasSecTx = (secGroup.baseItems || []).length > 0;
  let hasPenTx = (penGroup.baseItems || []).length > 0;

  const seed = (grp) => {
    (grp.baseItems || []).forEach(b => {
      const k = `${b.institution}|${b.account}|${b.name}`;
      const clone = {
        qty: Number(b.qty) || 0,
        avgPrice: Number(b.avgPrice) || 0,
        curPrice: (priceMap && priceMap.get(k)) || Number(b.curPrice) || Number(b.avgPrice) || 0,
        _groupCatId: grp.catId
      };
      holdingMap.set(k, clone);
    });
  };
  seed(secGroup);
  seed(penGroup);

  const sortedTxs = (state.secTransactions || []).slice().sort((a, b) => {
    if (a.date !== b.date) return (a.date || '').localeCompare(b.date || '');
    return (a.createdAt || 0) - (b.createdAt || 0);
  });

  sortedTxs.forEach(tx => {
    if (tx.date && tx.date > cutoffIso) return;
    const acctKey = `${tx.institution}|${tx.account}`;
    const accInfo = (state.investAccounts || []).find(a => a.institution === tx.institution && a.account === tx.account);
    const groupCatId = tx.groupCatId || (accInfo ? accInfo.groupCatId : 'ast_sec');
    const cashMap = groupCatId === 'ast_pen' ? penCash : secCash;
    if (cashMap[acctKey] === undefined) cashMap[acctKey] = 0;

    if (groupCatId === 'ast_pen') hasPenTx = true;
    else hasSecTx = true;

    if (tx.txType === 'deposit' || tx.txType === 'dividend') {
      cashMap[acctKey] += Number(tx.amount) || 0;
      return;
    }
    if (tx.txType === 'withdraw') {
      cashMap[acctKey] -= Number(tx.amount) || 0;
      return;
    }

    const hKey = `${tx.institution}|${tx.account}|${tx.itemName}`;
    const qty = Number(tx.qty) || 0;
    const price = Number(tx.price) || 0;
    const tradeAmt = Number(tx.amount) || Math.round(qty * price);
    const feeKrw = Number(tx.fee) || 0;
    const taxKrw = Number(tx.tax) || 0;

    if (tx.txType === 'buy') {
      const buyCostTotal = tradeAmt + feeKrw;
      cashMap[acctKey] -= buyCostTotal;
      let h = holdingMap.get(hKey);
      if (!h) {
        h = {
          qty: 0,
          avgPrice: 0,
          curPrice: (priceMap && priceMap.get(hKey)) || price,
          _groupCatId: groupCatId
        };
        holdingMap.set(hKey, h);
      }
      if (h.qty <= 0) {
        h.qty = qty;
        h.avgPrice = qty > 0 ? (buyCostTotal / qty) : price;
      } else {
        const totalCost = h.qty * h.avgPrice + buyCostTotal;
        h.qty += qty;
        h.avgPrice = totalCost / h.qty;
      }
      if (!h.curPrice || h.curPrice <= 0) h.curPrice = price;
    } else if (tx.txType === 'sell') {
      const sellNetProceeds = Math.max(0, tradeAmt - feeKrw - taxKrw);
      cashMap[acctKey] += sellNetProceeds;
      const h = holdingMap.get(hKey);
      if (!h) return;
      h.qty = Math.max(0, h.qty - qty);
      if (h.qty <= 1e-9) { h.qty = 0; h.avgPrice = 0; }
    }
  });

  let secStockSum = 0, penStockSum = 0;
  holdingMap.forEach(h => {
    if (h.qty > 0) {
      const val = h.qty * h.curPrice;
      if (h._groupCatId === 'ast_pen') penStockSum += val;
      else secStockSum += val;
    }
  });
  // Include linked external flows (income +, 계좌이체 expense -, card bill payment -) for CMA/securities cash
  const addSecCashAsOf = (inst, acct, delta) => {
    if (!inst || !acct || !delta) return;
    const k = `${inst}|${acct}`;
    const accInfo = (state.investAccounts || []).find(a => a.institution === inst && a.account === acct);
    if (!accInfo) return;
    if (accInfo.groupCatId === 'ast_pen') {
      if (penCash[k] !== undefined) penCash[k] += delta;
    } else {
      if (secCash[k] !== undefined) secCash[k] += delta;
    }
  };
  (state.incomeTransactions || []).forEach(tx => {
    if (!tx || !tx.date || tx.date > cutoffIso) return;
    addSecCashAsOf((tx.bank || '').trim(), (tx.account || '').trim(), Number(tx.amount) || 0);
  });
  (state.expenseTransactions || []).forEach(tx => {
    if (!tx || !tx.date || tx.isOnnuriPay || tx.payType === '신용카드' || tx.payType === '상품권/선불' || tx.payType === '포인트' || tx.payType === '외화계좌') return;
    if (tx.payType === '체크카드' ? tx.syncAccountBalance !== true : tx.syncAccountBalance === false) return;
    let inst = (tx.payInst || '').trim(), acct = (tx.payProd || '').trim();
    if (tx.payType === '체크카드') {
      const linked = getCheckCardLinkedAccount(inst, acct);
      if (!linked) return;
      inst = linked.bank;
      acct = linked.account;
    }
    if (tx.date <= cutoffIso) addSecCashAsOf(inst, acct, -(Number(tx.netAmount) || 0));
    if (tx.isCancelled && typeof getExpenseCancellationInfo === 'function') {
      const cInfo = getExpenseCancellationInfo(tx);
      if (cInfo.isCancelled && cInfo.cancelDate && cInfo.cancelDate <= cutoffIso && cInfo.cancelAmount > 0) {
        addSecCashAsOf(inst, acct, cInfo.cancelAmount);
      }
    }
  });
  (state.assetTransactions || []).forEach(tx => {
    if (!tx || !tx.date || tx.date > cutoffIso) return;
    if (tx.isCardBillPayment) {
      addSecCashAsOf((tx.bank || '').trim(), (tx.account || '').trim(), -(Number(tx.amount) || 0));
    } else if (tx.isUserSettlement || tx.isReceivableSettlementIn) {
      addSecCashAsOf((tx.bank || '').trim(), (tx.account || '').trim(), Math.abs(Number(tx.amount) || 0));
    }
  });
  (state.fxTransactions || []).forEach(tx => {
    if (!tx || !tx.date || tx.date > cutoffIso || tx.action === 'snapshot') return;
    if (!tx.counterBank || !tx.counterAccount) return;
    const krw = Math.max(0, Number(tx.krwAmt) || 0);
    if (krw <= 0) return;
    addSecCashAsOf(tx.counterBank.trim(), tx.counterAccount.trim(), tx.action === 'sell' ? krw : -krw);
  });
  if (typeof collectDepositCashPayoutsAsOf === 'function') {
    collectDepositCashPayoutsAsOf(cutoffIso, null).forEach(p => {
      addSecCashAsOf(p.bank, p.account, p.amount);
    });
  }
  if (typeof collectVoucherRedeemCashInflowsAsOf === 'function') {
    collectVoucherRedeemCashInflowsAsOf(cutoffIso, null).forEach(p => {
      addSecCashAsOf(p.bank, p.account, p.amount);
    });
  }
  if (typeof collectDepositAndInstallmentCashOutflowsAsOf === 'function') {
    collectDepositAndInstallmentCashOutflowsAsOf(cutoffIso, null).forEach(p => {
      addSecCashAsOf(p.bank, p.account, -p.amount);
    });
  }
  if (typeof collectLoanCashFlowsAsOf === 'function') {
    collectLoanCashFlowsAsOf(cutoffIso, null).forEach(p => {
      addSecCashAsOf(p.bank, p.account, p.delta);
    });
  }
  const secCashSum = Object.entries(secCash).reduce((s, [k, v]) => {
    const acctName = k.includes('|') ? k.split('|').slice(1).join('|') : k;
    if (typeof isCmaSecuritiesAccount === 'function' ? isCmaSecuritiesAccount(acctName, 'ast_sec') : /CMA/i.test(acctName)) return s;
    return s + (Number(v) || 0);
  }, 0);
  const penCashSum = Object.values(penCash).reduce((s, v) => s + (Number(v) || 0), 0);

  return {
    secTotal: Math.round(secStockSum) + secCashSum,
    penTotalExNps: Math.round(penStockSum) + penCashSum,
    hasSecTx,
    hasPenTx
  };
}

function computeNationalPensionTotalAsOf(cutoffYM) {
  const baseObj = (state.nationalPensionBase && typeof state.nationalPensionBase === 'object')
    ? state.nationalPensionBase
    : { amount: 0, asOfDate: '' };
  const baseAmt = Math.max(0, Number(baseObj.amount) || 0);
  const baseAsOf = String(baseObj.asOfDate || '').trim();
  let payrollTotal = 0;
  (state.payrollRecords || []).forEach(p => {
    const empAmt = Number(p && p.deductions && p.deductions.nationalPension) || 0;
    if (!(empAmt > 0)) return;
    const pYM = (p.payDate || p.payYM || '').slice(0, 7);
    if (pYM && pYM > cutoffYM) return;
    if (baseAsOf && p.payDate && p.payDate <= baseAsOf) return;
    payrollTotal += empAmt * 2;
  });
  let voluntaryTotal = 0;
  (state.nationalPensionVoluntary || []).forEach(v => {
    if (!v) return;
    const amt = Math.round(Number(v.amount) || 0);
    if (!(amt > 0)) return;
    const vYM = String(v.date || '').slice(0, 7);
    if (!vYM || (cutoffYM && vYM > cutoffYM)) return;
    voluntaryTotal += amt;
  });
  return baseAmt + payrollTotal + voluntaryTotal;
}

function computeNonSecAssetTotalsAsOf(cutoffIso) {
  const classifyGroup = (catName) => {
    const n = String(catName || '').trim();
    if (!n || /부동산|증권|연금/.test(n)) return null;
    if (/예금|적금|예적금|청약/.test(n)) return 'deposit';
    if (/유동성|입출금|CMA|파킹|현금/.test(n)) return 'cash';
    return 'etc';
  };
  const etcMap = new Map();
  let hasEtc = false;

  const sorted = (state.assetTransactions || []).slice().sort((a, b) =>
    (a.date !== b.date ? (a.date || '').localeCompare(b.date || '') : (a.createdAt || 0) - (b.createdAt || 0))
  );

  sorted.forEach(tx => {
    if (tx.date && tx.date > cutoffIso) return;
    const gType = classifyGroup(tx.category);
    if (gType !== 'etc') return;
    if (isPrepaidAssetTx(tx) || isMileageAssetTx(tx)) return;
    const act = tx.action || 'acquire';
    const dir = act === 'dispose' ? -1 : 1;
    const amt = Number(tx.amount) || 0;
    const key = `${(tx.bank || '직접입력').trim()}|${(tx.account || '기본 계좌').trim()}|${(tx.itemName || tx.category || '자산').trim()}`;

    hasEtc = true;
    if (!etcMap.has(key)) {
      etcMap.set(key, { balance: 0, isDisposed: false });
    }
    const row = etcMap.get(key);
    if (dir > 0) {
      row.balance += amt;
      row.isDisposed = false;
    } else {
      row.balance = Math.max(0, row.balance - amt);
      if (row.balance <= 0) row.isDisposed = true;
    }
  });

  const sumMap = (mp) => {
    let s = 0;
    mp.forEach(r => { if (!r.isDisposed && r.balance > 0) s += r.balance; });
    return Math.round(s);
  };
  const depAsOf = computeDepositContractsAsOf(cutoffIso, null, { capInstallmentToCutoff: true });
  const linkedCashAsOf = computeLinkedCashAccountsAsOf(cutoffIso, null);
  const prepaidAsOf = computePrepaidAssetAccountsAsOf(cutoffIso, null);
  const fxAsOf = typeof computeFxWalletsAsOf === 'function' ? computeFxWalletsAsOf(cutoffIso, null) : { totalEvalKrw: 0, hasAny: false };
  const milAsOf = typeof computeMileageWalletsAsOf === 'function' ? computeMileageWalletsAsOf(cutoffIso, null) : { includedEvalKrw: 0, hasAny: false };
  return {
    ast_dep: { val: depAsOf.totalActiveBalance, has: depAsOf.hasAny },
    ast_cash: { val: linkedCashAsOf.total, has: linkedCashAsOf.hasAny },
    ast_etc: { val: sumMap(etcMap) + prepaidAsOf.total + (fxAsOf.totalEvalKrw || 0) + (milAsOf.includedEvalKrw || 0) + (linkedCashAsOf.receivableTotal || 0), has: hasEtc || prepaidAsOf.hasAny || fxAsOf.hasAny || milAsOf.hasAny || !!linkedCashAsOf.hasReceivable }
  };
}

function computeRealEstateTotalAsOf(cutoffIso) {
  const reGrp = (state.assetDetails || []).find(g => g.type === 'realestate' || g.catId === 'ast_re');
  if (!reGrp || !Array.isArray(reGrp.items)) return { val: 0, has: false };
  let total = 0, has = false;
  reGrp.items.forEach(it => {
    const acqOk = !it.acqDate || it.acqDate <= cutoffIso;
    if (!acqOk) return;
    has = true;
    const disposedByCutoff = !!it.isDisposed && (!it.disposeDate || it.disposeDate <= cutoffIso);
    if (!disposedByCutoff) total += Number(it.currentValue) || 0;
  });
  return { val: Math.round(total), has };
}

function computeDebtCatBalancesAsOf(cutoffIso, filterUserFn = null) {
  const allTxs = state.debtTransactions || [];
  const primaryUser = (state.users && state.users[0] && state.users[0].name) || '본인';
  const passUser = (u) => typeof filterUserFn === 'function' ? filterUserFn(u || primaryUser) : true;
  const cutoffY = Number(cutoffIso.slice(0, 4));
  const cutoffM = Number(cutoffIso.slice(5, 7));
  const catBalanceSum = {};
  const catsWithTxs = new Set();
  const matchedChildIds = new Set();

  allTxs.forEach(tx => {
    if ((tx.action || 'start') !== 'start') return;
    if (!passUser(tx.debtor)) return;
    if (tx.startDate && tx.startDate > cutoffIso) return;
    if (tx.category) catsWithTxs.add(tx.category);

    let remBal = 0;
    if (tx.repayType === 'credit_line') {
      getLinkedCreditLineEvents(tx, allTxs).forEach(ev => { if (ev.id) matchedChildIds.add(ev.id); });
      remBal = simulateCreditLine(tx, allTxs, cutoffIso).balance;
    } else {
      const repays = getLinkedRepaysForLoan(tx, allTxs).filter(r => !r.startDate || r.startDate <= cutoffIso);
      repays.forEach(r => { if (r.id) matchedChildIds.add(r.id); });
      const totalRepaid = repays.reduce((s, r) => s + (Number(r.amount) || 0), 0);
      remBal = Math.max(0, (Number(tx.amount) || 0) - totalRepaid);
      if (tx.category !== '임대보증금') {
        const effEnd = (resolveLoanEffectiveTermsAsOf(tx, allTxs, cutoffIso).endDate || tx.endDate || '');
        if (effEnd && cutoffIso > effEnd) {
          remBal = 0;
        } else if (tx.repayType === 'equal' || tx.repayType === 'principal') {
          const sched = computeLoanInterestForMonth(tx, cutoffY, cutoffM, repays);
          remBal = Math.max(0, Math.min(remBal, sched.balance));
        }
      }
    }
    if (tx.category && tx.category !== '카드할부') {
      catBalanceSum[tx.category] = (catBalanceSum[tx.category] || 0) + remBal;
    }
  });

  allTxs.forEach(r => {
    if ((r.action || 'start') !== 'repay') return;
    if (!passUser(r.debtor)) return;
    if (r.id && matchedChildIds.has(r.id)) return;
    if (r.startDate && r.startDate > cutoffIso) return;
    if (r.category && r.category !== '카드할부') {
      catsWithTxs.add(r.category);
      catBalanceSum[r.category] = Math.max(0, (catBalanceSum[r.category] || 0) - (Number(r.amount) || 0));
    }
  });

  return { catBalanceSum, catsWithTxs };
}

function syncPastMonthsAssetAndDebtHistory() {
  const curY = Number(state.currentYear) || new Date().getFullYear();
  const curM = Number(state.currentMonth) || (new Date().getMonth() + 1);
  const curKey = ymKey(curY, curM);
  const priorMonths = getLastNMonths(curY, curM, 6).filter(mo => mo.key < curKey);
  if (!priorMonths.length) return;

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

  const secCat = (state.categories.asset || []).find(c => c.id === 'ast_sec');
  const penCat = (state.categories.asset || []).find(c => c.id === 'ast_pen');
  const reCat  = (state.categories.asset || []).find(c => c.id === 'ast_re' || c.name === '부동산');
  const depCat = (state.categories.asset || []).find(c => c.id === 'ast_dep');
  const cashCat = (state.categories.asset || []).find(c => c.id === 'ast_cash');
  const etcCat = (state.categories.asset || []).find(c => c.id === 'ast_etc');

  priorMonths.forEach(mo => {
    const maxD = typeof daysInMonth === 'function' ? daysInMonth(mo.y, mo.m) : new Date(mo.y, mo.m, 0).getDate();
    const moEndIso = `${mo.y}-${pad2(mo.m)}-${pad2(maxD)}`;

    // 1) Securities & Pension (+ National Pension)
    const sp = computeSecAndPenTotalsAsOf(moEndIso, priceMap);
    const npsVal = computeNationalPensionTotalAsOf(mo.key);
    if (secCat && sp.hasSecTx) {
      secCat.history = secCat.history || {};
      secCat.history[mo.key] = sp.secTotal;
    }
    if (penCat) {
      penCat.history = penCat.history || {};
      if (sp.hasPenTx) {
        penCat.history[mo.key] = sp.penTotalExNps + npsVal;
      } else if (npsVal > 0 && !(Number(penCat.history[mo.key]) > npsVal)) {
        penCat.history[mo.key] = npsVal;
      }
    }

    // 2) Real Estate
    if (reCat) {
      const reRes = computeRealEstateTotalAsOf(moEndIso);
      if (reRes.has) {
        reCat.history = reCat.history || {};
        reCat.history[mo.key] = reRes.val;
      }
    }

    // 3) Deposit / Cash / Etc
    const nonSec = computeNonSecAssetTotalsAsOf(moEndIso);
    if (depCat && nonSec.ast_dep.has) { depCat.history = depCat.history || {}; depCat.history[mo.key] = nonSec.ast_dep.val; }
    if (cashCat && nonSec.ast_cash.has) { cashCat.history = cashCat.history || {}; cashCat.history[mo.key] = nonSec.ast_cash.val; }
    if (etcCat && nonSec.ast_etc.has) { etcCat.history = etcCat.history || {}; etcCat.history[mo.key] = nonSec.ast_etc.val; }

    // 4) Debts (non-installment; card installment already computes 6 months)
    const dbtRes = computeDebtCatBalancesAsOf(moEndIso);
    (state.categories.debt || []).forEach(cat => {
      if (cat.id === 'dbt_3' || cat.name === '카드할부') return;
      if (dbtRes.catsWithTxs.has(cat.name)) {
        cat.history = cat.history || {};
        cat.history[mo.key] = Math.max(0, Math.round(dbtRes.catBalanceSum[cat.name] || 0));
      }
    });
  });
}

function recomputeAllDerivedLedgers() {
  if (typeof ensureCashAndTransferPaymentMethods === 'function') ensureCashAndTransferPaymentMethods(state);
  recomputeCashIncomeAndExpenseFromLedger();
  recomputeSecuritiesFromLedger();
  recomputeNationalPension();
  recomputeDepositMaturityAndInterest();
  recomputeRealEstateFromLedger();
  recomputeNonSecAssetDetails();
  recomputeDebtLedgerAndFinanceCost();
  recomputeSecuritiesDividendIncome();
  recomputeSecuritiesCapitalGainIncome();
  recomputePensionPayoutIncome();
  recomputeCardInstallmentDebt();
  recomputePaymentCardHistoryFromLedger();
  recomputeVirtualRentIncome();
  syncPastMonthsAssetAndDebtHistory();
}

/* Helpers */
const UI_ICON_EDIT_SVG = '<svg class="inline-ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>';
const UI_ICON_SYNC_SVG = '<svg class="inline-ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><polyline points="21 3 21 9 15 9"/></svg>';
const MAX_SAFE_INPUT_DIGITS = 15;
const MAX_SAFE_KRW_INT = 999999999999999; // 999조 원 (< Number.MAX_SAFE_INTEGER)
let _lastMaxAmtToastAt = 0;

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isSafeKrwAmount(val) {
  const n = Number(val);
  return Number.isFinite(n) && Number.isSafeInteger(Math.round(n)) && Math.abs(n) <= MAX_SAFE_KRW_INT;
}

function notifySafeIntClamp() {
  const now = Date.now();
  if (now - _lastMaxAmtToastAt > 2000 && typeof showToast === 'function') {
    _lastMaxAmtToastAt = now;
    showToast('최대 입력 가능 금액은 15자리(999조 원 이하)입니다.', { type: 'warn' });
  }
}

function pad2(n) { return String(n).padStart(2, '0'); }
function ymKey(y, m) { return `${y}-${pad2(m)}`; }
function fmtNum(n) { const v = Number(n); return Number.isFinite(v) ? Math.round(v).toLocaleString('ko-KR') : '0'; }

function parseNum(val) {
  const cleaned = String(val ?? '').replace(/,/g, '').trim();
  if (!cleaned) return 0;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

function formatCommaInputStr(raw, allowDecimal = false, allowNegative = false) {
  let s = String(raw ?? '').replace(/,/g, '').trim();
  const isNeg = allowNegative && s.startsWith('-');
  if (isNeg) s = s.slice(1);
  if (allowDecimal) {
    s = s.replace(/[^0-9.]/g, '');
    if (!s) return isNeg ? '-' : '';
    const parts = s.split('.');
    let intPart = parts[0].replace(/^0+(?=\d)/, '');
    if (intPart.length > MAX_SAFE_INPUT_DIGITS) {
      intPart = intPart.slice(0, MAX_SAFE_INPUT_DIGITS);
      notifySafeIntClamp();
    }
    const formattedInt = intPart ? Number(intPart).toLocaleString('ko-KR') : (parts.length > 1 ? '0' : '');
    const out = parts.length > 1 ? `${formattedInt}.${parts.slice(1).join('')}` : formattedInt;
    return isNeg ? `-${out}` : out;
  } else {
    s = s.replace(/[^0-9]/g, '');
    if (!s) return isNeg ? '-' : '';
    let intPart = s.replace(/^0+(?=\d)/, '');
    if (intPart.length > MAX_SAFE_INPUT_DIGITS) {
      intPart = intPart.slice(0, MAX_SAFE_INPUT_DIGITS);
      notifySafeIntClamp();
    }
    const out = intPart ? Number(intPart).toLocaleString('ko-KR') : '0';
    return isNeg ? `-${out}` : out;
  }
}

function setCommaVal(elOrId, val, allowDecimal = false, allowNegative = false) {
  const el = typeof elOrId === 'string' ? document.getElementById(elOrId) : elOrId;
  if (!el) return;
  if (val === '' || val === null || val === undefined) { el.value = ''; return; }
  el.value = formatCommaInputStr(val, allowDecimal, allowNegative);
}

function bindCommaInputs() {
  document.querySelectorAll('[data-comma-input]').forEach(inp => {
    const mode = inp.dataset.commaInput || 'int';
    const allowDec = mode === 'dec' || mode === 'signed-dec';
    const allowNeg = mode === 'signed-int' || mode === 'signed-dec';
    inp.addEventListener('input', () => {
      const raw = inp.value;
      const start = inp.selectionStart ?? raw.length;
      const keepRe = allowNeg ? /[^0-9.-]/g : /[^0-9.]/g;
      const matchRe = allowNeg ? /[0-9.-]/ : /[0-9.]/;
      const charsBeforeCursor = raw.slice(0, start).replace(keepRe, '').length;
      const formatted = formatCommaInputStr(raw, allowDec, allowNeg);
      if (inp.value !== formatted) {
        inp.value = formatted;
        let pos = 0, seen = 0;
        while (pos < formatted.length && seen < charsBeforeCursor) {
          if (matchRe.test(formatted[pos])) seen++;
          pos++;
        }
        try { inp.setSelectionRange(pos, pos); } catch (e) {}
      }
    });
  });
}
function fmtCompact(v) {
  const num = Number(v);
  if (!Number.isFinite(num)) return '0';
  const abs = Math.abs(num);
  const sign = num < 0 ? '-' : '';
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

function getMapValue(map, y, m, carryForward = true) {
  const key = ymKey(y, m);
  if (map && map[key] !== undefined) return Number(map[key]) || 0;
  if (!carryForward) return 0;
  const keys = Object.keys(map || {}).sort();
  if (!keys.length) return 0;
  let fallback = 0;
  let found = false;
  for (const k of keys) {
    if (k <= key) { fallback = map[k]; found = true; }
  }
  return found ? (Number(fallback) || 0) : 0;
}

function isFlowCategoryItem(objOrSec) {
  if (!objOrSec) return false;
  if (typeof objOrSec === 'string') {
    return objOrSec === 'income' || objOrSec === 'expense'
      || objOrSec === '소득현황' || objOrSec === '소비현황'
      || objOrSec.startsWith('inc_') || objOrSec.startsWith('exp_');
  }
  const id = String(objOrSec.id || '');
  const nm = String(objOrSec.name || '');
  return id.startsWith('inc_') || id.startsWith('exp_')
    || nm === '소득현황' || nm === '소비현황'
    || ['근로소득', '금융소득', '사업소득', '양도·기타소득', '연금소득', '식비', '주거/통신', '교통/차량', '여가/취미', '쇼핑', '생활/의료', '세금/납부'].includes(nm);
}

function getHistoryValue(obj, y, m) {
  const carry = !isFlowCategoryItem(obj);
  return getMapValue(obj && obj.history, y, m, carry);
}
function getPerfValue(prod, y, m) {
  return prod && prod.perfHistory ? getMapValue(prod.perfHistory, y, m, false) : getHistoryValue(prod, y, m);
}
function getCatValue(cat, y, m) {
  const carry = !isFlowCategoryItem(cat);
  return getMapValue(cat && cat.history, y, m, carry);
}
function getSectionTotal(secKey, y, m) {
  const secCarry = !isFlowCategoryItem(secKey);
  return (state.categories[secKey] || []).reduce((sum, c) => {
    const itemCarry = secCarry && !isFlowCategoryItem(c);
    return sum + getMapValue(c && c.history, y, m, itemCarry);
  }, 0);
}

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
  const isBillBasis = isPrevBillPerfBasis(prod);
  const perfBasis = isBillBasis ? 'cur_bill' : 'prev_perf';
  const basisLabel = isBillBasis ? '전월 회수실적' : '전월실적';
  const prevYM = getPrevYM(targetYear, targetMonth, 1);
  const evalPerfAmt = overridePerfAmt !== null
    ? Number(overridePerfAmt)
    : getPerfValue(prod, prevYM.y, prevYM.m);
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
    label: `${isBillBasis ? '전월회수 ' : ''}${ev.passedStep}단계 (${tierAmtLabel})`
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

function showToast(msg, opts = {}) {
  const el = document.getElementById('toast');
  if (!el) return;
  const tone = (opts && typeof opts === 'object' && opts.type) ? opts.type : '';
  const duration = (opts && typeof opts === 'object' && Number(opts.duration) > 0)
    ? Number(opts.duration)
    : (tone === 'error' ? 5400 : (tone === 'warn' ? 3800 : 2200));
  el.textContent = msg;
  el.classList.remove('toast-error', 'toast-warn');
  if (tone === 'error') el.classList.add('toast-error');
  else if (tone === 'warn') el.classList.add('toast-warn');
  el.classList.add('show');
  clearTimeout(el._t);
  el._t = setTimeout(() => {
    el.classList.remove('show', 'toast-error', 'toast-warn');
  }, duration);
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
  state.currentDay = now.getDate();
  try { if (typeof tempYear !== 'undefined') tempYear = state.currentYear; } catch (e) {}
  try { if (typeof tempMonth !== 'undefined') tempMonth = state.currentMonth; } catch (e) {}
  try { if (typeof tempDay !== 'undefined') tempDay = state.currentDay; } catch (e) {}
  recomputeAllDerivedLedgers();
  saveState();
  renderAll();
  showToast(`오늘 기준 당일(${state.currentYear}.${pad2(state.currentMonth)}.${pad2(state.currentDay)})로 이동했습니다.`);
});

const _monthEndBtnEl = document.getElementById('monthEndBtn');
if (_monthEndBtnEl) {
  _monthEndBtnEl.addEventListener('click', () => {
    const y = Number(state.currentYear) || new Date().getFullYear();
    const m = Number(state.currentMonth) || (new Date().getMonth() + 1);
    const maxD = typeof daysInMonth === 'function' ? daysInMonth(y, m) : new Date(y, m, 0).getDate();
    state.currentYear = y;
    state.currentMonth = m;
    state.currentDay = maxD;
    try { if (typeof tempYear !== 'undefined') tempYear = y; } catch (e) {}
    try { if (typeof tempMonth !== 'undefined') tempMonth = m; } catch (e) {}
    try { if (typeof tempDay !== 'undefined') tempDay = maxD; } catch (e) {}
    recomputeAllDerivedLedgers();
    saveState();
    renderAll();
    showToast(`월말예상 기준(${y}.${pad2(m)}.${pad2(maxD)})으로 변경했습니다.`);
  });
}

function shiftHeaderMonthBy(deltaMonths) {
  const baseY = Number(state.currentYear) || new Date().getFullYear();
  const baseM = Number(state.currentMonth) || (new Date().getMonth() + 1);
  const total = (baseY * 12 + (baseM - 1)) + (Number(deltaMonths) || 0);
  const ny = Math.floor(total / 12);
  const nm = ((total % 12) + 12) % 12 + 1;
  const maxD = typeof daysInMonth === 'function' ? daysInMonth(ny, nm) : new Date(ny, nm, 0).getDate();
  const now = new Date();
  const isNowMonth = (ny === now.getFullYear() && nm === (now.getMonth() + 1));
  state.currentYear = ny;
  state.currentMonth = nm;
  state.currentDay = isNowMonth ? Math.min(maxD, now.getDate()) : maxD;
  recomputeAllDerivedLedgers();
  saveState();
  renderAll();
  showToast(`${ny}.${pad2(nm)}.${pad2(state.currentDay)} 기준으로 이동했습니다.`);
}
const prevMoHdrBtn = document.getElementById('prevMonthHeaderBtn');
if (prevMoHdrBtn) prevMoHdrBtn.addEventListener('click', () => shiftHeaderMonthBy(-1));
const nextMoHdrBtn = document.getElementById('nextMonthHeaderBtn');
if (nextMoHdrBtn) nextMoHdrBtn.addEventListener('click', () => shiftHeaderMonthBy(1));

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

/* ================= WEB TICKER PRICE SYNC & MULTI-SOURCE LOOKUP (v36.4) ================= */
function raceFirstSuccess(promises) {
  return new Promise((resolve, reject) => {
    let remaining = promises.length;
    if (!remaining) { reject(new Error('empty')); return; }
    let settled = false;
    promises.forEach(p => {
      Promise.resolve(p).then(
        val => {
          if (!settled) { settled = true; resolve(val); }
        },
        () => {
          remaining--;
          if (remaining === 0 && !settled) reject(new Error('all failed'));
        }
      );
    });
  });
}

async function fetchJsonWithTimeout(url, timeoutMs = 5500, unwrapAllOrigins = false) {
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
  try {
    const res = await fetch(url, { cache: 'no-store', signal: ctrl ? ctrl.signal : undefined });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (unwrapAllOrigins) {
      if (!data || typeof data.contents !== 'string') throw new Error('empty contents');
      return JSON.parse(data.contents);
    }
    return data;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function loadCustomProxyUrl() {
  try {
    const raw = String(localStorage.getItem(PROXY_URL_STORAGE_KEY) || '').trim();
    if (!raw) return '';
    return raw.replace(/\/+$/, '');
  } catch (e) {
    return '';
  }
}

function saveCustomProxyUrl(url) {
  const clean = String(url || '').trim().replace(/\/+$/, '');
  try {
    if (clean) localStorage.setItem(PROXY_URL_STORAGE_KEY, clean);
    else localStorage.removeItem(PROXY_URL_STORAGE_KEY);
  } catch (e) {}
  return clean;
}

async function fetchJsonViaProxies(targetUrl, timeoutMs = 5500) {
  const enc = encodeURIComponent(targetUrl);
  const customProxy = loadCustomProxyUrl();
  if (customProxy) {
    try {
      const sep = customProxy.includes('?') ? '&' : '?';
      return await fetchJsonWithTimeout(`${customProxy}${sep}url=${enc}`, timeoutMs, false);
    } catch (e) {}
  }
  const attempts = [
    fetchJsonWithTimeout(`https://api.allorigins.win/get?url=${enc}`, timeoutMs, true),
    fetchJsonWithTimeout(`https://api.codetabs.com/v1/proxy?quest=${enc}`, timeoutMs, false),
    fetchJsonWithTimeout(`https://api.allorigins.win/raw?url=${enc}`, timeoutMs, false),
    fetchJsonWithTimeout(`https://corsproxy.io/?url=${enc}`, timeoutMs, false)
  ];
  try {
    return await raceFirstSuccess(attempts);
  } catch (e) {
    return null;
  }
}

function parseKrxCode(rawTicker) {
  const s = String(rawTicker || '')
    .trim()
    .toUpperCase()
    .replace(/^(?:KRX|KOSPI|KOSDAQ|KS|KQ)\s*:\s*/, '')
    .replace(/^A(?=[0-9][0-9A-Z]{5}(?:\.(?:KS|KQ|KO|KRX))?$)/, '');
  const m = s.match(/^([0-9][0-9A-Z]{5})(?:\.(KS|KQ|KO|KRX))?$/);
  if (!m) return null;
  const rawSuf = m[2] || '';
  const suffix = (rawSuf === 'KS' || rawSuf === 'KQ') ? rawSuf : '';
  return { code: m[1], suffix };
}

/* ================= KOREAN PUBLIC FUND STANDARD CODE & NAV ENGINE (v36.52) ================= */
function parseKrFundCode(rawTicker) {
  const s = String(rawTicker || '').trim().toUpperCase().replace(/[\s-]/g, '');
  if (/^(?:K55|KR5)[0-9A-Z]{9}$/.test(s)) return s;
  return null;
}

function isKrFundTicker(rawTicker) {
  return !!parseKrFundCode(rawTicker);
}

function cleanFundNameStr(raw) {
  return String(raw || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/\s*[:|\-–—]\s*(?:네이버\s*(?:페이\s*)?(?:증권|금융)|펀드닥터|에프앤가이드|FnGuide|다음\s*금융|제로인).*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseNavNumberFromVal(raw) {
  const cleaned = String(raw ?? '').replace(/[^0-9.]/g, '');
  if (!cleaned) return null;
  const n = Number(cleaned);
  // Korean fund NAV (per 1,000 units) is normally between 10 and 1,000,000 KRW
  return (Number.isFinite(n) && n >= 10 && n <= 1000000) ? Number(n.toFixed(2)) : null;
}

async function fetchNaverMobileFundInfo(fundCode) {
  const urls = [
    `https://m.stock.naver.com/api/fund/${encodeURIComponent(fundCode)}/basic`,
    `https://api.stock.naver.com/fund/${encodeURIComponent(fundCode)}/basic`
  ];
  const tasks = urls.map(u => fetchJsonViaProxies(u, 5500).then(data => {
    if (!data || typeof data !== 'object') throw new Error('empty');
    const root = data.result || data.data || data;
    const nm = cleanFundNameStr(root.fundName || root.itemName || root.korName || root.name || '');
    const nav = parseNavNumberFromVal(
      root.standardPrice ?? root.basePrice ?? root.closePrice ?? root.nav ?? root.stdPrice ?? root.nowPrice
    );
    if (!nm && !(nav > 0)) throw new Error('no fund data');
    const baseDate = String(root.baseDate || root.stdDate || root.tradeDate || root.localTradedAt || '').slice(0, 10);
    return {
      ticker: fundCode,
      name: nm,
      price: nav,
      currency: 'KRW',
      isFund: true,
      baseDate,
      source: 'naver-fund-api'
    };
  }));
  try {
    return await raceFirstSuccess(tasks);
  } catch (e) {
    return null;
  }
}

async function fetchDaumFundInfo(fundCode) {
  const url = `https://finance.daum.net/api/funds/${encodeURIComponent(fundCode)}`;
  const data = await fetchJsonViaProxies(url, 5500);
  if (!data || typeof data !== 'object') return null;
  const nm = cleanFundNameStr(data.name || data.fundName || data.korName || '');
  const nav = parseNavNumberFromVal(
    data.tradePrice ?? data.basePrice ?? data.standardPrice ?? data.nav ?? data.closePrice
  );
  if (!nm && !(nav > 0)) return null;
  const baseDate = String(data.date || data.baseDate || data.tradeDate || '').slice(0, 10);
  return {
    ticker: fundCode,
    name: nm,
    price: nav,
    currency: 'KRW',
    isFund: true,
    baseDate,
    source: 'daum-fund'
  };
}

async function fetchNaverFundHtmlInfo(fundCode) {
  const url = `https://finance.naver.com/fund/fundDetail.naver?fundCd=${encodeURIComponent(fundCode)}`;
  const html = await fetchTextViaProxies(url, 6000);
  if (!html || html.length < 200) return null;

  let nm = '';
  const ogM = html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i)
    || html.match(/<title[^>]*>([^<]+)<\/title>/i)
    || html.match(/<h2[^>]*class=["'][^"']*h_fund[^"']*["'][^>]*>([\s\S]*?)<\/h2>/i);
  if (ogM) nm = cleanFundNameStr(ogM[1]);
  if (/^(?:네이버|펀드|Naver)/i.test(nm) && nm.length < 12) nm = '';

  let nav = null;
  const noTodayM = html.match(/class=["'][^"']*no_today[^"']*["'][\s\S]{0,600}?<em[^>]*>([\s\S]*?)<\/em>/i);
  if (noTodayM) {
    const digits = noTodayM[1].replace(/<[^>]+>/g, '').replace(/[^0-9.]/g, '');
    nav = parseNavNumberFromVal(digits);
  }
  if (!(nav > 0)) {
    const navM = html.match(/기준가(?:격)?[\s\S]{0,160}?([0-9]{1,3}(?:,[0-9]{3})+(?:\.[0-9]{1,4})?|[0-9]{3,6}\.[0-9]{1,4})/);
    if (navM) nav = parseNavNumberFromVal(navM[1]);
  }
  if (!nm && !(nav > 0)) return null;
  const dtM = html.match(/(20[2-3][0-9][.\-/][01][0-9][.\-/][0-3][0-9])/);
  return {
    ticker: fundCode,
    name: nm,
    price: nav,
    currency: 'KRW',
    isFund: true,
    baseDate: dtM ? dtM[1].replace(/[./]/g, '-') : '',
    source: 'naver-fund-html'
  };
}

async function fetchFundDoctorInfo(fundCode) {
  const urls = [
    `https://www.funddoctor.co.kr/afn/fund/fprofile.jsp?fund_cd=${encodeURIComponent(fundCode)}`,
    `https://www.fundguide.net/Fund/FundDetail?fund_cd=${encodeURIComponent(fundCode)}`
  ];
  const tasks = urls.map(u => fetchTextViaProxies(u, 6000).then(html => {
    if (!html || html.length < 200) throw new Error('empty html');
    let nm = '';
    const titleM = html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i)
      || html.match(/class=["'][^"']*(?:fund[_-]?name|fund[_-]?tit|tit_fund)[^"']*["'][^>]*>([\s\S]*?)<\//i)
      || html.match(/<title[^>]*>([^<]+)<\/title>/i);
    if (titleM) nm = cleanFundNameStr(titleM[1]);
    if (/^(?:펀드닥터|제로인|FundDoctor|FnGuide|에프앤가이드)$/i.test(nm)) nm = '';

    let nav = null;
    const navM = html.match(/기준가(?:격)?[\s\S]{0,220}?([0-9]{1,3}(?:,[0-9]{3})+(?:\.[0-9]{1,4})?|[0-9]{3,6}\.[0-9]{1,4})\s*원?/);
    if (navM) nav = parseNavNumberFromVal(navM[1]);
    if (!nm && !(nav > 0)) throw new Error('no match');
    const dtM = html.match(/(20[2-3][0-9][.\-/][01][0-9][.\-/][0-3][0-9])/);
    return {
      ticker: fundCode,
      name: nm,
      price: nav,
      currency: 'KRW',
      isFund: true,
      baseDate: dtM ? dtM[1].replace(/[./]/g, '-') : '',
      source: u.includes('funddoctor') ? 'funddoctor' : 'fundguide'
    };
  }));
  try {
    return await raceFirstSuccess(tasks);
  } catch (e) {
    return null;
  }
}

async function fetchKrFundInfo(rawCode) {
  const fundCode = parseKrFundCode(rawCode);
  if (!fundCode) return null;
  const tasks = [
    fetchNaverMobileFundInfo(fundCode).then(r => { if (!r || (!r.name && !(r.price > 0))) throw new Error('none'); return r; }),
    fetchDaumFundInfo(fundCode).then(r => { if (!r || (!r.name && !(r.price > 0))) throw new Error('none'); return r; }),
    fetchNaverFundHtmlInfo(fundCode).then(r => { if (!r || (!r.name && !(r.price > 0))) throw new Error('none'); return r; }),
    fetchFundDoctorInfo(fundCode).then(r => { if (!r || (!r.name && !(r.price > 0))) throw new Error('none'); return r; })
  ];
  try {
    const settled = await Promise.allSettled(tasks);
    const ok = settled.filter(s => s.status === 'fulfilled' && s.value).map(s => s.value);
    if (!ok.length) return null;
    // Prefer a result that has BOTH price and name; otherwise merge best price + best name
    const withBoth = ok.find(r => r.price > 0 && r.name);
    if (withBoth) return withBoth;
    const bestPrice = ok.find(r => r.price > 0);
    const bestName = ok.find(r => r.name);
    return {
      ticker: fundCode,
      name: (bestName && bestName.name) || '',
      price: (bestPrice && bestPrice.price) || null,
      currency: 'KRW',
      isFund: true,
      baseDate: (bestPrice && bestPrice.baseDate) || (bestName && bestName.baseDate) || '',
      source: (bestPrice && bestPrice.source) || (bestName && bestName.source) || 'fund'
    };
  } catch (e) {
    return null;
  }
}


function fetchNaverJsonp(krxCode, timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    if (typeof document === 'undefined' || !document.head) {
      reject(new Error('no dom'));
      return;
    }
    const cbName = `__svNaverCb_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const script = document.createElement('script');
    let done = false;

    const cleanup = () => {
      if (script.parentNode) script.parentNode.removeChild(script);
      try { delete window[cbName]; } catch (e) { window[cbName] = undefined; }
    };

    const timer = setTimeout(() => {
      if (done) return;
      done = true;
      cleanup();
      reject(new Error('jsonp timeout'));
    }, timeoutMs);

    window[cbName] = data => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      cleanup();
      try {
        const d = data && data.result && data.result.areas && data.result.areas[0]
          && data.result.areas[0].datas && data.result.areas[0].datas[0];
        if (!d || (!d.nm && !(Number(d.nv) > 0))) { reject(new Error('empty')); return; }
        const suffix = String(d.mt || '') === '2' ? 'KQ' : 'KS';
        const price = Number(d.nv) > 0 ? Math.round(Number(d.nv)) : null;
        resolve({
          ticker: `${krxCode}.${suffix}`,
          name: String(d.nm || '').trim(),
          price,
          currency: 'KRW',
          source: 'naver-jsonp'
        });
      } catch (e) {
        reject(e);
      }
    };

    script.onerror = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      cleanup();
      reject(new Error('jsonp error'));
    };
    script.src = `https://polling.finance.naver.com/api/realtime?query=SERVICE_ITEM:${encodeURIComponent(krxCode)}&_callback=${cbName}`;
    document.head.appendChild(script);
  });
}

async function fetchNaverRealtimeByCode(krxCode) {
  const url = `https://polling.finance.naver.com/api/realtime/domestic/stock/${encodeURIComponent(krxCode)}`;
  const data = await fetchJsonViaProxies(url, 5000);
  const d = data && Array.isArray(data.datas) && data.datas[0];
  if (!d || !d.stockName) return null;
  const marketStr = String((d.stockExchangeType && (d.stockExchangeType.name || d.stockExchangeType.code)) || '').toUpperCase();
  const suffix = marketStr.includes('KOSDAQ') || marketStr.includes('KQ') ? 'KQ' : 'KS';
  const rawPrice = String(d.closePrice || d.nowPrice || '').replace(/[^0-9.]/g, '');
  const price = rawPrice ? Math.round(Number(rawPrice)) : null;
  return {
    ticker: `${krxCode}.${suffix}`,
    name: String(d.stockName).trim(),
    price: (price && price > 0) ? price : null,
    currency: 'KRW',
    source: 'naver-rt'
  };
}

async function fetchNaverBasicByCode(krxCode) {
  const urls = [
    `https://m.stock.naver.com/api/stock/${encodeURIComponent(krxCode)}/basic`,
    `https://m.stock.naver.com/api/etf/${encodeURIComponent(krxCode)}/basic`
  ];
  const tasks = urls.map(url => fetchJsonViaProxies(url, 5000).then(data => {
    const nm = data && (data.stockName || data.itemName || data.etfName);
    if (!nm) throw new Error('no name');
    const marketStr = String((data.stockExchangeType && (data.stockExchangeType.name || data.stockExchangeType.code)) || data.stockExchangeName || '').toUpperCase();
    const suffix = marketStr.includes('KOSDAQ') || marketStr.includes('KQ') ? 'KQ' : 'KS';
    const rawPrice = String(data.closePrice || data.nowPrice || '').replace(/[^0-9.]/g, '');
    const price = rawPrice ? Math.round(Number(rawPrice)) : null;
    return {
      ticker: `${krxCode}.${suffix}`,
      name: String(nm).trim(),
      price: (price && price > 0) ? price : null,
      currency: 'KRW',
      source: 'naver-basic'
    };
  }));
  try {
    return await raceFirstSuccess(tasks);
  } catch (e) {
    return null;
  }
}

async function fetchNaverAutocomplete(query) {
  // target=stock covers Korean stocks, ETFs, ETNs, REITs (passing 'etf' causes 400 on Naver)
  const url = `https://ac.stock.naver.com/ac?q=${encodeURIComponent(query)}&target=stock`;
  const data = await fetchJsonViaProxies(url, 5000);
  const rawItems = data && Array.isArray(data.items) ? data.items : [];
  if (!rawItems.length) return null;

  // Normalize object items (or nested array fallback)
  const items = rawItems.flatMap(it => (Array.isArray(it) ? it : [it])).filter(Boolean);
  const qUp = String(query || '').trim().toUpperCase();
  const pick = items.find(it => String(it.code || '').toUpperCase() === qUp)
    || items.find(it => String(it.reutersCode || '').toUpperCase() === qUp)
    || items.find(it => it && it.name);
  if (!pick || !pick.name) return null;

  let ticker = String(pick.code || '').trim().toUpperCase();
  const nation = String(pick.nationCode || '').toUpperCase();
  const typeCode = String(pick.typeCode || '').toUpperCase();
  if (nation === 'KOR' || /^[0-9][0-9A-Z]{5}$/.test(ticker)) {
    const suffix = typeCode.includes('KOSDAQ') ? 'KQ' : 'KS';
    ticker = `${ticker}.${suffix}`;
  } else if (pick.reutersCode) {
    ticker = String(pick.reutersCode).split('.')[0].toUpperCase();
  }
  return {
    ticker,
    name: String(pick.name).trim(),
    price: null,
    currency: nation === 'KOR' || ticker.endsWith('.KS') || ticker.endsWith('.KQ') ? 'KRW' : 'USD',
    source: 'naver-ac'
  };
}

async function fetchYahooChartInfo(symbol) {
  const urls = [
    `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=5d`,
    `https://query2.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=5d`
  ];
  const tasks = urls.map(u => fetchJsonViaProxies(u, 5500).then(data => {
    const meta = data && data.chart && data.chart.result && data.chart.result[0] && data.chart.result[0].meta;
    if (!meta) throw new Error('no meta');
    const price = (typeof meta.regularMarketPrice === 'number' && meta.regularMarketPrice > 0)
      ? meta.regularMarketPrice
      : ((typeof meta.previousClose === 'number' && meta.previousClose > 0) ? meta.previousClose : null);
    const name = meta.longName || meta.shortName || '';
    if (!name && price === null) throw new Error('empty meta');
    const isKrw = String(meta.currency || '').toUpperCase() === 'KRW' || symbol.endsWith('.KS') || symbol.endsWith('.KQ');
    return {
      ticker: String(meta.symbol || symbol).toUpperCase(),
      name: String(name).trim(),
      price: price !== null ? (isKrw ? Math.round(price) : Number(price.toFixed(2))) : null,
      currency: String(meta.currency || (isKrw ? 'KRW' : 'USD')).toUpperCase(),
      source: 'yahoo-chart'
    };
  }));
  try {
    return await raceFirstSuccess(tasks);
  } catch (e) {
    return null;
  }
}

async function fetchYahooSearchInfo(query, preferKorea = false) {
  const url = `https://query2.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(query)}&quotesCount=8&newsCount=0&lang=ko-KR&region=KR`;
  const data = await fetchJsonViaProxies(url, 5500);
  const quotes = data && Array.isArray(data.quotes) ? data.quotes : [];
  const valid = quotes.filter(q => q && q.symbol && (q.longname || q.shortname));
  if (!valid.length) return null;

  const qUp = String(query || '').trim().toUpperCase();
  let pick = null;
  if (preferKorea) {
    pick = valid.find(q => String(q.symbol).toUpperCase().startsWith(`${qUp}.K`))
      || valid.find(q => /\.(KS|KQ)$/i.test(String(q.symbol)));
  }
  if (!pick) {
    pick = valid.find(q => String(q.symbol).toUpperCase() === qUp) || valid[0];
  }
  const sym = String(pick.symbol).toUpperCase();
  return {
    ticker: sym,
    name: String(pick.longname || pick.shortname).trim(),
    price: null,
    currency: (sym.endsWith('.KS') || sym.endsWith('.KQ')) ? 'KRW' : 'USD',
    source: 'yahoo-search'
  };
}

async function fetchYahooKoreaByCode(krxCode, suffix = '') {
  const candidates = suffix ? [`${krxCode}.${suffix}`] : [`${krxCode}.KS`, `${krxCode}.KQ`];
  const chartTask = raceFirstSuccess(
    candidates.map(sym => fetchYahooChartInfo(sym).then(r => { if (!r) throw new Error('none'); return r; }))
  ).catch(() => null);
  const searchTask = fetchYahooSearchInfo(krxCode, true).catch(() => null);

  const [chartRes, searchRes] = await Promise.all([chartTask, searchTask]);
  if (!chartRes && !searchRes) return null;

  const ticker = (chartRes && chartRes.ticker) || (searchRes && searchRes.ticker) || `${krxCode}.${suffix || 'KS'}`;
  const name = (chartRes && chartRes.name) || (searchRes && searchRes.name) || '';
  const price = (chartRes && chartRes.price) || null;
  return {
    ticker,
    name,
    price,
    currency: 'KRW',
    priceOnly: !name && price !== null,
    source: 'yahoo-kr'
  };
}

async function fetchNaverKoreaByCode(krxCode) {
  const tasks = [
    fetchNaverJsonp(krxCode, 4000).then(r => { if (!r || !r.name) throw new Error('none'); return r; }),
    fetchNaverRealtimeByCode(krxCode).then(r => { if (!r || !r.name) throw new Error('none'); return r; }),
    fetchNaverBasicByCode(krxCode).then(r => { if (!r || !r.name) throw new Error('none'); return r; }),
    fetchNaverAutocomplete(krxCode).then(r => { if (!r || !r.name) throw new Error('none'); return r; })
  ];
  try {
    return await raceFirstSuccess(tasks);
  } catch (e) {
    return null;
  }
}

async function lookupStockQuote(rawInput) {
  const trimmed = String(rawInput || '').trim();
  if (!trimmed) return null;

  // Case 0: Korean Public Fund 12-char KOFIA standard code (K55... / KR5...)
  const fundCode = parseKrFundCode(trimmed);
  if (fundCode) {
    return await fetchKrFundInfo(fundCode);
  }

  const krx = parseKrxCode(trimmed);

  // Case 1: Korean KRX 6-char code (e.g., 005930, 005930.KS, 247540.KQ, A005930, 446720, 0008S0)
  // Run Naver (Korean official name) & Yahoo (.KS/.KQ + Search) IN PARALLEL!
  if (krx) {
    const naverPromise = fetchNaverKoreaByCode(krx.code);
    const yahooPromise = fetchYahooKoreaByCode(krx.code, krx.suffix);

    let first = null;
    try {
      first = await raceFirstSuccess([
        naverPromise.then(r => { if (!r || !r.name) throw new Error('none'); return { from: 'naver', data: r }; }),
        yahooPromise.then(r => { if (!r || (!r.name && !r.price)) throw new Error('none'); return { from: 'yahoo', data: r }; })
      ]);
    } catch (e) {
      return null;
    }

    if (first.from === 'naver') {
      const res = first.data;
      // If Naver autocomplete won without a price, give Yahoo 1s to attach price
      if (!res.price) {
        const yRes = await Promise.race([yahooPromise, new Promise(r => setTimeout(() => r(null), 1000))]);
        if (yRes && yRes.price) res.price = yRes.price;
      }
      return res;
    }

    // Yahoo finished first: give Naver a brief 1.2s grace window to provide the official Korean name
    const nRes = await Promise.race([naverPromise, new Promise(r => setTimeout(() => r(null), 1200))]);
    if (nRes && nRes.name) {
      return {
        ticker: nRes.ticker || first.data.ticker,
        name: nRes.name,
        price: nRes.price || first.data.price || null,
        currency: 'KRW',
        source: nRes.source
      };
    }
    return first.data;
  }

  // Case 2: Korean text query (e.g., "삼성전자", "하이브", "SOL 미국배당")
  // Race Naver Autocomplete (fixed target=stock) + Yahoo Search (ko-KR) in parallel
  if (/[가-힣]/.test(trimmed)) {
    let found = null;
    try {
      found = await raceFirstSuccess([
        fetchNaverAutocomplete(trimmed).then(r => { if (!r || !r.name) throw new Error('none'); return r; }),
        fetchYahooSearchInfo(trimmed, true).then(r => { if (!r || !r.name) throw new Error('none'); return r; })
      ]);
    } catch (e) {
      return null;
    }
    const foundKrx = parseKrxCode(found.ticker);
    if (foundKrx && !found.price) {
      const p = await Promise.race([fetchYahooPrice(found.ticker), new Promise(r => setTimeout(() => r(null), 2500))]);
      if (p && p > 0) found.price = p;
    }
    return found;
  }

  // Case 3: US / Global ticker (e.g., SCHD, QQQ, AAPL, BRK-B)
  const sym = trimmed.toUpperCase();
  const tasks = [
    fetchNaverWorldStockInfo(sym).then(r => { if (!r || !(r.price > 0)) throw new Error('none'); return r; }),
    fetchYahooChartInfo(sym).then(r => { if (!r || (!r.name && !(r.price > 0))) throw new Error('none'); return r; }),
    fetchStooqUsPrice(sym).then(r => { if (!r || !(r.price > 0)) throw new Error('none'); return { ...r, name: KNOWN_TICKERS[sym] || sym }; }),
    fetchYahooSearchInfo(sym, false).then(r => { if (!r || !r.name) throw new Error('none'); return r; }),
    fetchNaverAutocomplete(sym).then(r => { if (!r || !r.name) throw new Error('none'); return r; })
  ];
  try {
    return await raceFirstSuccess(tasks);
  } catch (e) {
    return null;
  }
}

async function fetchTextViaProxies(targetUrl, timeoutMs = 5500) {
  const enc = encodeURIComponent(targetUrl);
  const fetchTxt = async (url, unwrapAllOrigins = false) => {
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
    try {
      const res = await fetch(url, { cache: 'no-store', signal: ctrl ? ctrl.signal : undefined });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      if (unwrapAllOrigins) {
        const j = await res.json();
        if (!j || typeof j.contents !== 'string') throw new Error('empty');
        return j.contents;
      }
      return await res.text();
    } finally {
      if (timer) clearTimeout(timer);
    }
  };
  const customProxy = loadCustomProxyUrl();
  if (customProxy) {
    try {
      const sep = customProxy.includes('?') ? '&' : '?';
      return await fetchTxt(`${customProxy}${sep}url=${enc}`, false);
    } catch (e) {}
  }
  try {
    return await raceFirstSuccess([
      fetchTxt(`https://api.allorigins.win/get?url=${enc}`, true),
      fetchTxt(`https://api.codetabs.com/v1/proxy?quest=${enc}`, false),
      fetchTxt(`https://api.allorigins.win/raw?url=${enc}`, false),
      fetchTxt(`https://corsproxy.io/?url=${enc}`, false)
    ]);
  } catch (e) {
    return null;
  }
}

async function fetchNaverWorldStockInfo(symbol) {
  const sym = String(symbol || '').trim().toUpperCase();
  if (!sym) return null;
  // Naver worldstock uses suffixes like .O (NASDAQ), .N (NYSE), .K (NYSE Arca/ETF), or bare symbol
  const base = sym.replace(/\.(O|N|K|A|US)$/i, '');
  const codes = [sym, `${base}.O`, `${base}.N`, `${base}.K`, base];
  const uniqCodes = [...new Set(codes)];

  const tasks = uniqCodes.map(code => {
    const url = `https://api.stock.naver.com/stock/${encodeURIComponent(code)}/basic`;
    return fetchJsonViaProxies(url, 5500).then(data => {
      if (!data || (!data.closePrice && !data.nowPrice)) throw new Error('no price');
      const rawP = String(data.closePrice || data.nowPrice || '').replace(/[^0-9.]/g, '');
      const price = Number(rawP);
      if (!(price > 0)) throw new Error('invalid price');
      const name = String(data.stockNameEng || data.stockName || '').trim();
      return {
        ticker: base,
        name: name || base,
        price: Number(price.toFixed(2)),
        currency: 'USD',
        source: 'naver-world'
      };
    });
  });

  try {
    return await raceFirstSuccess(tasks);
  } catch (e) {
    return null;
  }
}

async function fetchStooqUsPrice(symbol) {
  const base = String(symbol || '').trim().toLowerCase().replace(/\.us$/i, '').replace(/\./g, '-');
  if (!base) return null;
  const url = `https://stooq.com/q/l/?s=${encodeURIComponent(base)}.us&f=sd2t2ohlcv&h&e=csv`;
  const csv = await fetchTextViaProxies(url, 5500);
  if (!csv) return null;
  const lines = csv.trim().split(/\r?\n/);
  if (lines.length < 2) return null;
  const cols = lines[1].split(',');
  // Symbol,Date,Time,Open,High,Low,Close,Volume -> Close is index 6
  const closeVal = Number(cols[6]);
  if (!(closeVal > 0)) return null;
  return {
    ticker: base.toUpperCase(),
    name: '',
    price: Number(closeVal.toFixed(2)),
    currency: 'USD',
    source: 'stooq'
  };
}

let cachedUsdKrwRate = null;
let cachedUsdKrwAt = 0;

async function fetchUsdKrwRate() {
  if (cachedUsdKrwRate > 0 && (Date.now() - cachedUsdKrwAt) < 10 * 60 * 1000) {
    return cachedUsdKrwRate;
  }
  const tasks = [
    // 1) Direct CORS-enabled free FX API (no proxy needed!)
    fetchJsonWithTimeout('https://open.er-api.com/v6/latest/USD', 4500, false).then(d => {
      const r = d && d.rates && Number(d.rates.KRW);
      if (!(r > 500)) throw new Error('bad fx');
      return Math.round(r);
    }),
    // 2) Yahoo KRW=X fallback
    fetchYahooChartInfo('KRW=X').then(r => {
      if (!r || !(r.price > 500)) throw new Error('bad fx');
      return Math.round(r.price);
    })
  ];
  try {
    const rate = await raceFirstSuccess(tasks);
    cachedUsdKrwRate = rate;
    cachedUsdKrwAt = Date.now();
    return rate;
  } catch (e) {
    const inp = document.getElementById('secFxRateInput');
    const fallback = inp ? parseNum(inp.value) : 0;
    return fallback > 500 ? fallback : 1400;
  }
}

async function fetchUsStockQuote(symbol) {
  const sym = String(symbol || '').trim().toUpperCase();
  if (!sym) return null;
  const tasks = [
    fetchYahooChartInfo(sym).then(r => { if (!r || !(r.price > 0)) throw new Error('no price'); return r; }),
    fetchNaverWorldStockInfo(sym).then(r => { if (!r || !(r.price > 0)) throw new Error('no price'); return r; }),
    fetchStooqUsPrice(sym).then(r => { if (!r || !(r.price > 0)) throw new Error('no price'); return r; })
  ];
  try {
    return await raceFirstSuccess(tasks);
  } catch (e) {
    return null;
  }
}

async function fetchYahooPrice(ticker) {
  const fundCode = parseKrFundCode(ticker);
  if (fundCode) {
    const info = await fetchKrFundInfo(fundCode);
    return (info && info.price > 0) ? Number(info.price.toFixed(2)) : null;
  }
  const krx = parseKrxCode(ticker);
  if (krx) {
    const candidates = krx.suffix ? [`${krx.code}.${krx.suffix}`] : [`${krx.code}.KS`, `${krx.code}.KQ`];
    const tasks = [
      fetchNaverJsonp(krx.code, 4000).then(r => { if (!r || !(r.price > 0)) throw new Error('no price'); return Math.round(r.price); }),
      fetchNaverRealtimeByCode(krx.code).then(r => { if (!r || !(r.price > 0)) throw new Error('no price'); return Math.round(r.price); }),
      fetchNaverBasicByCode(krx.code).then(r => { if (!r || !(r.price > 0)) throw new Error('no price'); return Math.round(r.price); }),
      ...candidates.map(sym => fetchYahooChartInfo(sym).then(r => { if (!r || !(r.price > 0)) throw new Error('no price'); return Math.round(r.price); }))
    ];
    try {
      return await raceFirstSuccess(tasks);
    } catch (e) {
      return null;
    }
  }
  const info = await fetchUsStockQuote(ticker);
  return (info && info.price > 0) ? Number(info.price.toFixed(2)) : null;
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

  // Pre-fetch USD/KRW FX rate if any non-KRX / non-Fund (US/foreign) ticker exists
  const hasForeignTicker = itemsWithTicker.some(({ item }) => {
    const t = item.ticker.trim();
    return !parseKrxCode(t) && !parseKrFundCode(t);
  });
  const fxRatePromise = hasForeignTicker ? fetchUsdKrwRate() : Promise.resolve(1);

  let successCount = 0;
  let usedFxRate = 0;
  await Promise.all(itemsWithTicker.map(async ({ item }) => {
    const rawTicker = item.ticker.trim();
    const isFund = !!parseKrFundCode(rawTicker);
    const isKrx = !!parseKrxCode(rawTicker);
    const price = await fetchYahooPrice(rawTicker);
    if (price !== null && price > 0) {
      if (isFund) {
        item.curPrice = Number(price.toFixed(2));
        item.isFund = true;
      } else if (isKrx) {
        item.curPrice = Math.round(price);
      } else {
        const fx = await fxRatePromise;
        usedFxRate = fx;
        item.curPrice = Math.round(price * fx);
      }
      if (!state.secPriceCache || typeof state.secPriceCache !== 'object') state.secPriceCache = {};
      state.secPriceCache[`${item.institution}|${item.account}|${item.name}`] = item.curPrice;
      successCount++;
    }
  }));

  const key = ymKey(state.currentYear, state.currentMonth);
  groups.forEach(g => {
    const cat = (state.categories.asset || []).find(c => c.id === g.catId);
    if (cat) { cat.history = cat.history || {}; cat.history[key] = calcAssetGroupTotal(g); }
  });
  if (typeof syncPastMonthsAssetAndDebtHistory === 'function') {
    syncPastMonthsAssetAndDebtHistory();
  }

  const now = new Date();
  const stamp = `${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
  if (successCount > 0) {
    const fxNote = usedFxRate > 0 ? ` · 환율 ${fmtNum(usedFxRate)}원` : '';
    state.lastPriceSync = `${state.currentYear}.${pad2(state.currentMonth)} ${stamp} (${successCount}/${itemsWithTicker.length} 성공${fxNote})`;
    saveState();
    renderAll();
    if (document.getElementById('assetDetailModal').classList.contains('open')) renderAssetDetailModal();
    showToast(`시세 동기화 완료: ${successCount}/${itemsWithTicker.length}개 종목 반영${fxNote}`);
  } else {
    showToast('네트워크/CORS 제한으로 실시간 시세를 가져오지 못했습니다.');
  }
}


/* ================= REAL ESTATE MOLIT REAL-TRANSACTION PRICE API (v36.34) ================= */
const LAWD_CD_PRESETS = [
  { code: '41135', label: '경기 성남시 분당구 (판교)' },
  { code: '41131', label: '경기 성남시 수정구' },
  { code: '41133', label: '경기 성남시 중원구' },
  { code: '11680', label: '서울 강남구' },
  { code: '11650', label: '서울 서초구' },
  { code: '11710', label: '서울 송파구' },
  { code: '11200', label: '서울 성동구' },
  { code: '11170', label: '서울 용산구' },
  { code: '11440', label: '서울 마포구' },
  { code: '11560', label: '서울 영등포구' },
  { code: '11740', label: '서울 강동구' },
  { code: '11590', label: '서울 동작구' },
  { code: '11470', label: '서울 양천구' },
  { code: '11215', label: '서울 광진구' },
  { code: '11110', label: '서울 종로구' },
  { code: '11140', label: '서울 중구' },
  { code: '11350', label: '서울 노원구' },
  { code: '11500', label: '서울 강서구' },
  { code: '41465', label: '경기 용인시 수지구' },
  { code: '41463', label: '경기 용인시 기흥구' },
  { code: '41117', label: '경기 수원시 영통구' },
  { code: '41290', label: '경기 과천시' },
  { code: '41450', label: '경기 하남시' },
  { code: '41173', label: '경기 안양시 동안구' },
  { code: '41590', label: '경기 화성시 (동탄)' },
  { code: '41285', label: '경기 고양시 일산동구' },
  { code: '41287', label: '경기 고양시 일산서구' },
  { code: '28185', label: '인천 연수구 (송도)' },
  { code: '26350', label: '부산 해운대구' },
  { code: '27260', label: '대구 수성구' },
  { code: '36110', label: '세종특별자치시' }
];

function loadDataGoKrApiKey() {
  try {
    return String(localStorage.getItem(DATA_GO_KR_KEY_STORAGE) || '').trim();
  } catch (e) {
    return '';
  }
}

function saveDataGoKrApiKey(key) {
  const clean = String(key || '').trim();
  try {
    if (clean) localStorage.setItem(DATA_GO_KR_KEY_STORAGE, clean);
    else localStorage.removeItem(DATA_GO_KR_KEY_STORAGE);
  } catch (e) {}
  return clean;
}

function formatDataGoKrServiceKey(rawKey) {
  const k = String(rawKey || '').trim();
  if (!k) return '';
  return k.includes('%') ? k : encodeURIComponent(k);
}

function parseMolitXmlItems(xmlText, isOfficetel) {
  const txt = String(xmlText || '').trim();
  if (!txt) return { ok: false, error: '빈 응답입니다.', items: [] };

  // JSON response fallback (if API returns JSON)
  if (txt.startsWith('{')) {
    try {
      const j = JSON.parse(txt);
      const header = j && j.response && j.response.header;
      const code = header && String(header.resultCode || '');
      if (code && code !== '00' && code !== '000') {
        return { ok: false, error: `${header.resultMsg || 'API 오류'} (${code})`, items: [] };
      }
      const rawItems = j && j.response && j.response.body && j.response.body.items && j.response.body.items.item;
      const arr = Array.isArray(rawItems) ? rawItems : (rawItems ? [rawItems] : []);
      const mapped = arr.map(it => ({
        name: String(it.offiNm || it.aptNm || it['단지'] || it['아파트'] || '').trim(),
        dong: String(it.umdNm || it['법정동'] || '').trim(),
        amountMan: Number(String(it.dealAmount || it['거래금액'] || '0').replace(/[^0-9]/g, '')) || 0,
        area: Number(it.excluUseAr || it['전용면적'] || 0) || 0,
        year: Number(it.dealYear || it['년'] || 0) || 0,
        month: Number(it.dealMonth || it['월'] || 0) || 0,
        day: Number(it.dealDay || it['일'] || 0) || 0,
        floor: String(it.floor || it['층'] || '').trim(),
        cancelled: String(it.cdealType || it['해제여부'] || '').trim() === 'O'
      })).filter(x => x.amountMan > 0 && !x.cancelled);
      return { ok: true, items: mapped };
    } catch (e) {}
  }

  // XML response parsing
  try {
    const doc = new DOMParser().parseFromString(txt, 'text/xml');
    const errMsgEl = doc.querySelector('returnAuthMsg, errMsg');
    const codeEl = doc.querySelector('resultCode, returnReasonCode');
    const code = codeEl ? String(codeEl.textContent || '').trim() : '';
    if (code && code !== '00' && code !== '000') {
      const msgEl = doc.querySelector('resultMsg, returnAuthMsg');
      return { ok: false, error: `${msgEl ? msgEl.textContent.trim() : 'API 오류'} (${code})`, items: [] };
    }
    if (errMsgEl && !doc.querySelector('body')) {
      return { ok: false, error: String(errMsgEl.textContent || '인증 오류').trim(), items: [] };
    }

    const getTag = (el, names) => {
      for (const nm of names) {
        const node = el.getElementsByTagName(nm)[0];
        if (node && node.textContent !== null && node.textContent.trim() !== '') {
          return node.textContent.trim();
        }
      }
      return '';
    };

    const itemNodes = Array.from(doc.getElementsByTagName('item'));
    const mapped = itemNodes.map(node => ({
      name: getTag(node, isOfficetel ? ['offiNm', '단지', 'aptNm', '아파트'] : ['aptNm', '아파트', 'offiNm', '단지']),
      dong: getTag(node, ['umdNm', '법정동']),
      amountMan: Number(getTag(node, ['dealAmount', '거래금액']).replace(/[^0-9]/g, '')) || 0,
      area: Number(getTag(node, ['excluUseAr', '전용면적'])) || 0,
      year: Number(getTag(node, ['dealYear', '년'])) || 0,
      month: Number(getTag(node, ['dealMonth', '월'])) || 0,
      day: Number(getTag(node, ['dealDay', '일'])) || 0,
      floor: getTag(node, ['floor', '층']),
      cancelled: getTag(node, ['cdealType', '해제여부']) === 'O'
    })).filter(x => x.amountMan > 0 && !x.cancelled);

    return { ok: true, items: mapped };
  } catch (e) {
    return { ok: false, error: '응답 XML 파싱 실패', items: [] };
  }
}

async function fetchMolitRealEstateTrades({ propType = '아파트', lawdCd = '', complexName = '', areaSqm = 0, months = 6, serviceKeyOverride = null }) {
  const rawKey = serviceKeyOverride !== null ? serviceKeyOverride : loadDataGoKrApiKey();
  const encKey = formatDataGoKrServiceKey(rawKey);
  if (!encKey) throw new Error('공공데이터포털 서비스 키가 설정되지 않았습니다. (설정 → API 설정)');

  const cleanLawd = String(lawdCd || '').replace(/[^0-9]/g, '').slice(0, 5);
  if (cleanLawd.length !== 5) throw new Error('지역코드(법정동 앞 5자리)를 입력하세요. (예: 41135)');

  const isOffi = /오피스텔/i.test(String(propType || ''));
  const baseUrl = isOffi
    ? 'https://apis.data.go.kr/1613000/RTMSDataSvcOffiTrade/getRTMSDataSvcOffiTrade'
    : 'https://apis.data.go.kr/1613000/RTMSDataSvcAptTrade/getRTMSDataSvcAptTrade';

  const now = new Date();
  const refY = state.currentYear || now.getFullYear();
  const refM = state.currentMonth || (now.getMonth() + 1);
  const ymList = getLastNMonths(refY, refM, Math.max(1, Math.min(12, Number(months) || 6)))
    .map(mo => `${mo.y}${pad2(mo.m)}`)
    .reverse();

  let firstApiError = null;
  const allTrades = [];

  await Promise.all(ymList.map(async ym => {
    const targetUrl = `${baseUrl}?serviceKey=${encKey}&LAWD_CD=${cleanLawd}&DEAL_YMD=${ym}&numOfRows=500&pageNo=1`;
    const txt = await fetchTextViaProxies(targetUrl, 7500);
    if (!txt) return;
    const parsed = parseMolitXmlItems(txt, isOffi);
    if (!parsed.ok) {
      if (!firstApiError) firstApiError = parsed.error;
      return;
    }
    parsed.items.forEach(it => allTrades.push(it));
  }));

  if (!allTrades.length && firstApiError) {
    throw new Error(firstApiError);
  }

  const norm = s => String(s || '').replace(/\s+/g, '').toLowerCase();
  const qName = norm(complexName);
  const targetArea = Number(areaSqm) || 0;

  let matched = allTrades;
  if (qName) {
    matched = matched.filter(t => {
      const tn = norm(t.name);
      return tn && (tn.includes(qName) || qName.includes(tn));
    });
  }
  if (targetArea > 0) {
    const areaMatched = matched.filter(t => Math.abs(t.area - targetArea) <= 2.5);
    if (areaMatched.length) matched = areaMatched;
  }

  matched.sort((a, b) => {
    const da = a.year * 10000 + a.month * 100 + a.day;
    const db = b.year * 10000 + b.month * 100 + b.day;
    return db - da;
  });

  const latestPrice = matched.length ? matched[0].amountMan * 10000 : 0;
  const avgPrice = matched.length
    ? Math.round((matched.reduce((s, t) => s + t.amountMan, 0) / matched.length) * 10000)
    : 0;

  return {
    trades: matched,
    totalInRegion: allTrades.length,
    latestPrice,
    avgPrice,
    count: matched.length,
    searchedMonths: ymList.length
  };
}


/* ================= RECENT LOGS LAZY-RENDER & PAGINATION (v36.44) ================= */
const RECENT_LOGS_PAGE_SIZE = 20;
const recentLogUIState = {};

function getRecentLogPanelState(key) {
  if (!recentLogUIState[key]) {
    const isMobile = typeof window !== 'undefined' && window.innerWidth < 768;
    recentLogUIState[key] = { expanded: !isMobile, limit: RECENT_LOGS_PAGE_SIZE };
  }
  return recentLogUIState[key];
}

function resetRecentLogLimit(key) {
  const st = getRecentLogPanelState(key);
  st.limit = RECENT_LOGS_PAGE_SIZE;
}

/* ================= RECENT LOGS MEMO KEYWORD SEARCH (v36.83) ================= */
function matchesMemoKeyword(rawQuery, fields) {
  const q = String(rawQuery || '').trim().toLowerCase();
  if (!q) return true;
  const tokens = q.split(/\s+/).filter(Boolean);
  if (!tokens.length) return true;
  const hay = (Array.isArray(fields) ? fields : [fields])
    .map(v => String(v ?? ''))
    .join(' ')
    .toLowerCase();
  return tokens.every(tok => hay.includes(tok));
}

function bindRecentMemoSearchInput(inputId, clearBtnId, logKey, renderFn) {
  const inp = document.getElementById(inputId);
  if (!inp || inp._memoSearchBound) return;
  inp._memoSearchBound = true;
  const clr = document.getElementById(clearBtnId);
  let timer = null;

  const syncClear = () => {
    if (clr) clr.style.display = inp.value ? '' : 'none';
  };
  const runNow = () => {
    if (timer) { clearTimeout(timer); timer = null; }
    syncClear();
    if (typeof resetRecentLogLimit === 'function') resetRecentLogLimit(logKey);
    if (typeof renderFn === 'function') renderFn();
  };

  inp.addEventListener('input', () => {
    syncClear();
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      if (typeof resetRecentLogLimit === 'function') resetRecentLogLimit(logKey);
      if (typeof renderFn === 'function') renderFn();
    }, 160);
  });
  inp.addEventListener('compositionend', runNow);
  inp.addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      e.preventDefault();
      runNow();
    } else if (e.key === 'Escape' && inp.value) {
      e.preventDefault();
      inp.value = '';
      runNow();
    }
  });
  if (clr) {
    clr.addEventListener('click', () => {
      inp.value = '';
      runNow();
      inp.focus();
    });
  }
  syncClear();
}

function syncRecentLogBoxDOM(key) {
  const box = document.querySelector(`[data-recent-log-box="${key}"]`);
  if (!box) return true;
  const st = getRecentLogPanelState(key);
  box.classList.toggle('collapsed', !st.expanded);
  const toggleText = box.querySelector('[data-recent-toggle-txt]');
  if (toggleText) {
    toggleText.textContent = st.expanded ? '접기 ▲' : '펼치기 ▼';
  }
  return st.expanded;
}

function buildLoadMoreFooterHtml(key, shownCount, totalCount) {
  if (shownCount >= totalCount) return '';
  const remain = totalCount - shownCount;
  const step = Math.min(RECENT_LOGS_PAGE_SIZE, remain);
  return `
    <div class="recent-load-more-wrap">
      <button type="button" class="btn-outline recent-load-more-btn" data-load-more-log="${key}">
        더보기 (+${step}건) · 현재 ${shownCount} / ${totalCount}건
      </button>
    </div>
  `;
}

function bindLoadMoreButton(container, key, rerenderFn) {
  const btn = container && container.querySelector(`[data-load-more-log="${key}"]`);
  if (!btn) return;
  btn.addEventListener('click', () => {
    const st = getRecentLogPanelState(key);
    st.limit += RECENT_LOGS_PAGE_SIZE;
    rerenderFn();
  });
}

function bindRecentLogAccordions() {
  const renderMap = {
    exp: () => typeof renderExpRecentLogs === 'function' && renderExpRecentLogs(),
    inc: () => typeof renderIncRecentLogs === 'function' && renderIncRecentLogs(),
    sec: () => typeof renderSecRecentLogs === 'function' && renderSecRecentLogs(),
    debt: () => typeof renderDebtRecentLogs === 'function' && renderDebtRecentLogs(),
    asset: () => typeof renderAssetRecentLogs === 'function' && renderAssetRecentLogs()
  };
  document.querySelectorAll('[data-recent-log-box]').forEach(box => {
    const key = box.dataset.recentLogBox;
    const hdr = box.querySelector('[data-recent-log-head]');
    if (!hdr || hdr.dataset.boundRecentToggle) return;
    hdr.dataset.boundRecentToggle = '1';
    syncRecentLogBoxDOM(key);
    hdr.addEventListener('click', () => {
      const st = getRecentLogPanelState(key);
      st.expanded = !st.expanded;
      syncRecentLogBoxDOM(key);
      if (st.expanded && renderMap[key]) {
        renderMap[key]();
      }
    });
  });
  installTodayDateObservers();
}
/* ================= RECENT LOGS TODAY DATE HIGHLIGHTER (v36.60) ================= */
function isTodayDateDisplayText(rawText, todayIso) {
  const txt = String(rawText || '').trim();
  if (!txt || !todayIso) return false;
  const todayDot = todayIso.replace(/-/g, '.');
  const todayShort = `${todayIso.slice(2, 4)}.${todayIso.slice(5, 7)}.${todayIso.slice(8, 10)}`;
  const matchToken = (tok) => (
    txt === tok ||
    txt.startsWith(tok + ' ') ||
    txt.startsWith(tok + '~') ||
    txt.startsWith(tok + '(') ||
    txt.startsWith(tok + '·') ||
    txt.endsWith(' ' + tok) ||
    txt.includes(` ${tok} `) ||
    txt.includes(` ${tok}(`) ||
    txt.includes(` ${tok}~`)
  );
  return matchToken(todayIso) || matchToken(todayDot) || matchToken(todayShort);
}

function highlightTodayDatesInContainer(container) {
  if (!container || typeof getTodayISO !== 'function') return;
  const todayIso = getTodayISO();
  container.querySelectorAll('.log-top-line span, [data-log-date]').forEach(sp => {
    if (sp.children && sp.children.length > 0) return;
    if (sp.classList.contains('tx-badge') || sp.classList.contains('future-pill') || sp.classList.contains('cat-mgr-count')) return;
    const isToday = isTodayDateDisplayText(sp.textContent, todayIso);
    sp.classList.toggle('log-date-today', isToday);
  });
}

function installTodayDateObservers() {
  if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return;
  const ids = ['expRecentLogs', 'incRecentLogs', 'payrollRecentLogs', 'secRecentLogs', 'debtRecentLogs', 'assetRecentLogs'];
  ids.forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    highlightTodayDatesInContainer(el);
    if (el.dataset.todayObsBound) return;
    el.dataset.todayObsBound = '1';
    const obs = new MutationObserver(() => {
      highlightTodayDatesInContainer(el);
    });
    obs.observe(el, { childList: true });
  });

  // v36.62: 설정 모달 내 구 라벨('금월 회수금액' / '금월회수')을 '전월 회수실적'으로 자동 통일
  const syncPerfBasisSettingsText = (root) => {
    if (!root) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
    let node;
    while ((node = walker.nextNode())) {
      if (node.nodeValue && /금월\s*회수/.test(node.nodeValue)) {
        node.nodeValue = node.nodeValue
          .replace(/금월\s*회수금액/g, '전월 회수실적')
          .replace(/금월\s*회수실적/g, '전월 회수실적')
          .replace(/금월회수/g, '전월회수');
      }
    }
  };
  ['acctSettingsModal', 'acctCardPerfLabel'].forEach(sid => {
    const sEl = document.getElementById(sid);
    if (!sEl) return;
    syncPerfBasisSettingsText(sEl);
    if (sEl.dataset.pbasisObsBound) return;
    sEl.dataset.pbasisObsBound = '1';
    const obs2 = new MutationObserver(() => syncPerfBasisSettingsText(sEl));
    obs2.observe(sEl, { childList: true, subtree: true, characterData: true });
  });
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', installTodayDateObservers);
  } else {
    setTimeout(installTodayDateObservers, 0);
  }
}



/* ================= YEAR-END TAX 2-TRACK CLASSIFICATION ENGINE (v36.47) ================= */
const TAX_RULE_BUCKETS = [
  { key: 'insurance', label: '보험료 세액공제',    short: '보험료(12%)',    color: '#0369a1', track: 'B', desc: '보장성보험 연 100만원 한도 12% 세액공제 (최대 12만원 · 카드 소득공제 제외)' },
  { key: 'medical',   label: '의료비 세액공제',    short: '의료비(15%)',    color: '#e11d48', track: 'B', desc: '총급여 3% 초과분 15% 세액공제 · 카드/현금 소득공제와 중복 적용' },
  { key: 'transit',   label: '대중교통 추가공제',  short: '대중교통(40%)',  color: '#0284c7', track: 'A', desc: '버스·지하철·기차 등 40% 추가한도 적용 (택시·주유 제외)' },
  { key: 'culture',   label: '도서·공연·문화비',   short: '문화비(30%)',    color: '#7c3aed', track: 'A', desc: '총급여 7천만원 이하 시 30% 추가한도 (초과 시 일반 카드분)' },
  { key: 'market',    label: '전통시장 추가공제',  short: '전통시장(40%)',  color: '#d97706', track: 'A', desc: '분류 매핑 + 입력폼 [전통시장] 토글 + 메모 키워드 자동인식' },
  { key: 'education', label: '교육비 세액공제',    short: '교육비(15%)',    color: '#0d9488', track: 'B', desc: '교육비 15% 세액공제 (미취학 학원비 등은 연말정산 포함 시 카드 중복)' },
  { key: 'donation',  label: '기부금 세액공제',    short: '기부금(15~30%)', color: '#16a34a', track: 'B', desc: '기부금 세액공제 · 카드/현금 소득공제에서 자동 제외' },
  { key: 'rent',      label: '월세 세액공제',      short: '월세(15~17%)',   color: '#2563eb', track: 'B', desc: '월세 세액공제 (총급여 8천만 이하) · 현금영수증 소득공제 자동 제외' },
  { key: 'excluded',  label: '소득공제 제외',      short: '공제제외',       color: '#64748b', track: 'X', desc: '보험료·세금·공과금·상품권·관리비 등 카드 소득공제 제외 항목' }
];

function matchTaxRulePath(rulePath, cat1, cat2, cat3) {
  const parts = String(rulePath || '').split(' › ').map(s => s.trim()).filter(Boolean);
  if (!parts.length) return false;
  if (parts.length === 1) return parts[0] === String(cat1 || '').trim();
  if (parts.length === 2) return parts[0] === String(cat1 || '').trim() && parts[1] === String(cat2 || '').trim();
  return parts[0] === String(cat1 || '').trim() && parts[1] === String(cat2 || '').trim() && parts[2] === String(cat3 || '').trim();
}

function getMatchedTaxBucketsForCategory(cat1, cat2, cat3) {
  ensureTaxCategoryRules(state);
  const rules = state.taxCategoryRules;
  const matched = new Set();
  TAX_RULE_BUCKETS.forEach(b => {
    const arr = rules[b.key] || [];
    if (arr.some(rp => matchTaxRulePath(rp, cat1, cat2, cat3))) {
      matched.add(b.key);
    }
  });
  return matched;
}

function isTradMarketByKeywordOrPay(memo, payProd, payInst) {
  ensureTaxCategoryRules(state);
  const kws = (state.taxCategoryRules.marketKeywords || []).map(k => String(k || '').trim()).filter(Boolean);
  const hay = `${memo || ''} ${payProd || ''} ${payInst || ''}`.toLowerCase();
  if (!hay.trim()) return false;
  if (hay.includes('온누리')) return true;
  return kws.some(kw => hay.includes(kw.toLowerCase()));
}

function classifyExpenseForYearEndTax(tx, refAnnualSalary = 60000000) {
  ensureTaxCategoryRules(state);
  const matched = getMatchedTaxBucketsForCategory(tx.cat1, tx.cat2, tx.cat3);
  const hasInsRules = Array.isArray(state.taxCategoryRules && state.taxCategoryRules.insurance) && state.taxCategoryRules.insurance.length > 0;
  const autoInsFallback = !hasInsRules && (String(tx.cat3 || '').trim() === '보험료' || String(tx.cat2 || '').trim() === '보험료');
  const isInsurance = matched.has('insurance') || autoInsFallback;
  const specialCredits = [];
  if (isInsurance) specialCredits.push('insurance');
  ['medical', 'education', 'donation', 'rent'].forEach(k => {
    if (matched.has(k)) specialCredits.push(k);
  });

  const marketByKw = isTradMarketByKeywordOrPay(tx.memo, tx.payProd, tx.payInst);
  const isMarket = !!tx.isTradMarket || matched.has('market') || marketByKw;
  const isCultureEligible = Number(refAnnualSalary || 0) <= 70000000;

  let cardBucket = 'excluded';
  let cardLabel = '공제제외';
  let cardColor = '#64748b';

  if (tx.isVoucherCharge) {
    cardBucket = 'excluded';
    cardLabel = '상품권 충전(제외)';
  } else if (tx.isOverseas) {
    cardBucket = 'excluded';
    cardLabel = '해외결제 제외';
  } else if (tx.includeTax === false) {
    cardBucket = 'excluded';
    cardLabel = '연말정산 제외';
  } else if (matched.has('excluded') || isInsurance || matched.has('donation') || matched.has('rent')) {
    cardBucket = 'excluded';
    cardLabel = isInsurance ? '카드제외(보험)' : (matched.has('donation') ? '카드제외(기부)' : (matched.has('rent') ? '카드제외(월세)' : '소득공제 제외'));
  } else if (isMarket) {
    cardBucket = 'market';
    cardLabel = '전통시장(40%)';
    cardColor = '#d97706';
  } else if (matched.has('transit')) {
    cardBucket = 'transit';
    cardLabel = '대중교통(40%)';
    cardColor = '#0284c7';
  } else if (matched.has('culture') && isCultureEligible) {
    cardBucket = 'culture';
    cardLabel = '문화비(30%)';
    cardColor = '#7c3aed';
  } else {
    const pt = String(tx.payType || '');
    if (pt === '신용카드') {
      cardBucket = 'credit';
      cardLabel = '신용카드(15%)';
      cardColor = '#2563eb';
    } else if (pt === '체크카드') {
      cardBucket = 'debit';
      cardLabel = '직불/체크(30%)';
      cardColor = '#0d9488';
    } else if (pt === '포인트') {
      cardBucket = 'excluded';
      cardLabel = '포인트 결제(제외)';
      cardColor = '#64748b';
    } else if (pt === '상품권/선불') {
      cardBucket = 'cash';
      cardLabel = '선불·현금영수증(30%)';
      cardColor = '#16a34a';
    } else {
      cardBucket = 'cash';
      cardLabel = '현금영수증(30%)';
      cardColor = '#16a34a';
    }
  }

  const badges = [{ text: cardLabel, color: cardColor }];
  specialCredits.forEach(sk => {
    const meta = TAX_RULE_BUCKETS.find(b => b.key === sk);
    if (meta) badges.push({ text: meta.short, color: meta.color });
  });

  return {
    cardBucket,
    cardLabel,
    specialCredits,
    isMarketAuto: !tx.isTradMarket && (matched.has('market') || marketByKw),
    badges
  };
}

function getSuggestedTaxRulesFromExpenseCategories() {
  ensureCategoryHierarchy(state);
  const sug = { insurance: [], medical: [], transit: [], culture: [], market: [], education: [], donation: [], rent: [], excluded: [] };
  const addUniq = (k, p) => { if (!sug[k].includes(p)) sug[k].push(p); };

  const expCats = (state.categories && state.categories.expense) || [];
  expCats.forEach(l1 => {
    const n1 = String(l1.name || '').trim();
    const subs = l1.subcategories || [];
    if (!subs.length) {
      if (/의료|병원|건강/.test(n1)) addUniq('medical', n1);
      else if (/기부|후원/.test(n1)) addUniq('donation', n1);
      else if (/보험|세금/.test(n1)) addUniq('excluded', n1);
      return;
    }
    subs.forEach(l2 => {
      const n2 = String(l2.name || '').trim();
      const items = l2.items || [];
      const p2 = `${n1} › ${n2}`;
      if (/병원|약국|의료|치과|한의원/.test(n2)) { addUniq('medical', p2); return; }
      if (/대중교통/.test(n2)) { addUniq('transit', p2); return; }
      if (/보험|세금|공과금/.test(n2)) { addUniq('excluded', p2); return; }
      if (/기부|후원/.test(n2)) { addUniq('donation', p2); return; }
      if (/교육|학원|등록금/.test(n2)) { addUniq('education', p2); return; }

      items.forEach(l3 => {
        const n3 = String(l3.name || '').trim();
        const p3 = `${n1} › ${n2} › ${n3}`;
        if (/병원|약국|치과|한의원|안경|렌즈|의료|진료/.test(n3)) addUniq('medical', p3);
        else if (/버스|지하철|전철|기차|KTX|SRT|철도|대중교통/.test(n3)) addUniq('transit', p3);
        else if (/도서|서적|책|연극|공연|뮤지컬|전시|박물관|미술관|영화/.test(n3)) addUniq('culture', p3);
        else if (/전통시장|재래시장|온누리/.test(n3)) addUniq('market', p3);
        else if (/학원|등록금|수업료|교복|교육/.test(n3)) addUniq('education', p3);
        else if (/기부|후원|헌금/.test(n3)) addUniq('donation', p3);
        else if (/월세/.test(n3)) addUniq('rent', p3);
        else if (/보험료/.test(n3)) { addUniq('insurance', p3); addUniq('excluded', p3); }
        else if (/보험|세금|재산세|자동차세|공과금|관리비|전기|수도|가스|통신|상품권/.test(n3)) addUniq('excluded', p3);
      });
    });
  });
  return sug;
}


/* ================= HOUSING & OTHER INCOME DEDUCTION ENGINE (v36.66) ================= */
function getTaxExtraInputForYear(year) {
  ensureTaxCategoryRules(state);
  const yk = String(year || state.currentYear);
  const raw = (state.taxExtraInputs && state.taxExtraInputs[yk]) || {};
  return {
    housingSaving: raw.housingSaving !== undefined && raw.housingSaving !== null && raw.housingSaving !== '' ? Number(raw.housingSaving) : null,
    jeonseRepay: raw.jeonseRepay !== undefined && raw.jeonseRepay !== null && raw.jeonseRepay !== '' ? Number(raw.jeonseRepay) : null,
    mortgageInterest: raw.mortgageInterest !== undefined && raw.mortgageInterest !== null && raw.mortgageInterest !== '' ? Number(raw.mortgageInterest) : null,
    mortgageLimit: Number(raw.mortgageLimit) > 0 ? Number(raw.mortgageLimit) : 20000000,
    yellowUmbrella: Math.max(0, Number(raw.yellowUmbrella) || 0),
    longTermFund: Math.max(0, Number(raw.longTermFund) || 0),
    ventureInvest: Math.max(0, Number(raw.ventureInvest) || 0),
    otherIncomeDed: Math.max(0, Number(raw.otherIncomeDed) || 0)
  };
}

function computeHousingAndOtherDeductions(targetYear, targetMonth, refAnnualSalary = 60000000, filterUserFn = null) {
  const y = Number(targetYear) || state.currentYear;
  const m = Number(targetMonth) || state.currentMonth;
  const yearPrefix = `${y}-`;
  const cutoffYM = ymKey(y, m);
  const primaryUser = (state.users && state.users[0] && state.users[0].name) || '본인';
  const passUser = (u) => typeof filterUserFn === 'function' ? filterUserFn(u || primaryUser) : true;

  // 1) Auto 주택청약저축 납입액 (from assetTransactions)
  let autoHousingSaving = 0;
  (state.assetTransactions || []).forEach(tx => {
    if ((tx.action || 'acquire') !== 'acquire') return;
    if (!passUser(tx.owner)) return;
    const textPool = `${tx.category || ''} ${tx.account || ''} ${tx.itemName || ''}`;
    if (!/청약/.test(textPool)) return;
    const dType = tx.depositType || (/적금|청약/.test(textPool) ? 'installment' : 'deposit');
    if (dType === 'installment' && Number(tx.monthlyAmount) > 0 && Array.isArray(tx.paidRounds) && tx.date) {
      const [sy, sm] = tx.date.split('-').map(Number);
      const mAmt = Number(tx.monthlyAmount) || 0;
      tx.paidRounds.forEach(rNo => {
        const rn = Number(rNo);
        if (!(rn >= 1)) return;
        const mo = shiftYM(sy, sm, rn - 1);
        const mk = ymKey(mo.y, mo.m);
        if (mk.startsWith(yearPrefix) && mk <= cutoffYM) {
          autoHousingSaving += mAmt;
        }
      });
    } else if (tx.date) {
      const ym = tx.date.slice(0, 7);
      if (ym.startsWith(yearPrefix) && ym <= cutoffYM) {
        autoHousingSaving += Number(tx.amount) || 0;
      }
    }
  });

  // 2) Auto 전세자금대출 원리금상환 & 주택담보대출 이자상환 (from debtTransactions)
  let autoJeonseRepay = 0;
  let autoMortgageInterest = 0;
  const allDebts = state.debtTransactions || [];

  allDebts.forEach(tx => {
    if (!passUser(tx.debtor)) return;
    const textPool = `${tx.category || ''} ${tx.account || ''} ${tx.itemName || ''} ${tx.propertyName || ''} ${tx.memo || ''}`;
    const isJeonseLoan = /전세자금|전세대출|임차차입/.test(textPool) && !/보증금/.test(String(tx.category || ''));
    const isMortgageLoan = /주택담보|주담대|보금자리론|디딤돌|모기지/.test(textPool);
    if (!isJeonseLoan && !isMortgageLoan) return;

    const act = tx.action || 'start';
    if (act === 'draw' || act === 'adjust') return;
    if (act === 'repay') {
      const rYM = (tx.startDate || '').slice(0, 7);
      if (isJeonseLoan && rYM.startsWith(yearPrefix) && rYM <= cutoffYM) {
        autoJeonseRepay += Number(tx.amount) || 0;
      }
      return;
    }

    const linkedRepays = typeof getLinkedRepaysForLoan === 'function' ? getLinkedRepaysForLoan(tx, allDebts) : [];
    for (let mo = 1; mo <= m; mo++) {
      const res = typeof computeLoanInterestForMonth === 'function'
        ? computeLoanInterestForMonth(tx, y, mo, linkedRepays)
        : { balance: 0, interest: 0 };
      const intAmt = Number(res.interest) || 0;
      if (isMortgageLoan) {
        autoMortgageInterest += intAmt;
      } else if (isJeonseLoan) {
        autoJeonseRepay += intAmt;
        // Include scheduled monthly principal repayment for amortizing jeonse loans
        if (tx.repayType === 'principal' || tx.repayType === 'equal') {
          const [sy, sm] = (tx.startDate || '').split('-').map(Number);
          const endYM = (tx.endDate || '').slice(0, 7);
          const totalM = endYM ? Math.max(1, (Number(endYM.slice(0, 4)) - sy) * 12 + (Number(endYM.slice(5, 7)) - sm)) : 12;
          const elapsed = (y - sy) * 12 + (mo - sm);
          if (elapsed >= 0 && elapsed < totalM && res.balance > 0) {
            const principal = Number(tx.amount) || 0;
            const rMon = ((Number(tx.rate) || 0) / 100) / 12;
            if (tx.repayType === 'principal') {
              autoJeonseRepay += Math.round(principal / totalM);
            } else if (rMon > 0) {
              const powN = Math.pow(1 + rMon, totalM);
              const pmt = principal * (rMon * powN) / (powN - 1);
              autoJeonseRepay += Math.max(0, Math.round(pmt - intAmt));
            }
          }
        }
      }
    }
  });

  const saved = getTaxExtraInputForYear(y);
  const housingSavingPaid = saved.housingSaving !== null ? Math.max(0, saved.housingSaving) : Math.round(autoHousingSaving);
  const jeonseRepayPaid = saved.jeonseRepay !== null ? Math.max(0, saved.jeonseRepay) : Math.round(autoJeonseRepay);
  const mortgageInterestPaid = saved.mortgageInterest !== null ? Math.max(0, saved.mortgageInterest) : Math.round(autoMortgageInterest);
  const mortgageLimit = saved.mortgageLimit;

  // Housing deduction rules (2024~2026)
  const isHousingSavingEligible = Number(refAnnualSalary || 0) <= 70000000;
  const housingSavingBaseCap = 3000000; // 연 300만원 한도 × 40% = 120만원
  const housingSavingDed = isHousingSavingEligible
    ? Math.round(Math.min(housingSavingPaid, housingSavingBaseCap) * 0.40)
    : 0;
  const jeonseRawDed = Math.round(jeonseRepayPaid * 0.40);
  const savingAndJeonseCap = 4000000; // 청약저축 + 전세자금대출 공제 합산 400만원 한도
  const jeonseDed = Math.min(jeonseRawDed, Math.max(0, savingAndJeonseCap - housingSavingDed));
  const combinedSavingJeonseDed = Math.min(savingAndJeonseCap, housingSavingDed + jeonseDed);

  const mortgageDedRaw = Math.min(mortgageInterestPaid, mortgageLimit);
  // 장기주택저당차입금 이자공제가 있는 경우 청약·전세 공제와 합산해 주담대 한도 적용
  const totalHousingDed = mortgageInterestPaid > 0
    ? Math.min(mortgageLimit, combinedSavingJeonseDed + mortgageDedRaw)
    : combinedSavingJeonseDed;

  // Other income deductions (그 밖의 소득공제)
  const yellowLimit = refAnnualSalary <= 40000000 ? 6000000 : (refAnnualSalary <= 100000000 ? 4000000 : 2000000);
  const yellowDed = Math.min(saved.yellowUmbrella, yellowLimit);

  const longTermFundCap = 6000000; // 연 600만원 한도 × 40% = 240만원
  const longTermFundDed = Math.round(Math.min(saved.longTermFund, longTermFundCap) * 0.40);

  // 벤처투자/투자조합출자: 3천만 이하 100%, 3천~5천만 70%, 5천만 초과 30% (종합소득 50% 한도)
  const vPaid = saved.ventureInvest;
  const vRaw = Math.min(vPaid, 30000000) * 1.0
    + Math.min(Math.max(0, vPaid - 30000000), 20000000) * 0.7
    + Math.max(0, vPaid - 50000000) * 0.3;
  const ventureCap = Math.round(Math.max(0, Number(refAnnualSalary) || 0) * 0.5);
  const ventureDed = Math.round(Math.min(vRaw, ventureCap));

  const otherDed = saved.otherIncomeDed;
  const totalOtherDed = yellowDed + longTermFundDed + ventureDed + otherDed;

  return {
    housing: {
      autoHousingSaving: Math.round(autoHousingSaving),
      autoJeonseRepay: Math.round(autoJeonseRepay),
      autoMortgageInterest: Math.round(autoMortgageInterest),
      isManualSaving: saved.housingSaving !== null,
      isManualJeonse: saved.jeonseRepay !== null,
      isManualMortgage: saved.mortgageInterest !== null,
      housingSavingPaid,
      housingSavingBaseCap,
      isHousingSavingEligible,
      housingSavingDed,
      jeonseRepayPaid,
      jeonseDed,
      savingAndJeonseCap,
      combinedSavingJeonseDed,
      mortgageInterestPaid,
      mortgageLimit,
      mortgageDed: mortgageDedRaw,
      totalDed: totalHousingDed
    },
    other: {
      yellowPaid: saved.yellowUmbrella,
      yellowLimit,
      yellowDed,
      longTermFundPaid: saved.longTermFund,
      longTermFundCap,
      longTermFundDed,
      venturePaid: vPaid,
      ventureCap,
      ventureDed,
      otherPaid: otherDed,
      otherDed,
      totalDed: totalOtherDed
    }
  };
}


/* ================= RECENT INPUT LOG DELETE CONFIRMATION MODAL (v36.72) ================= */
let _pendingDeleteConfirmFn = null;

function escapeDelHtml(str) {
  return String(str ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function closeDeleteConfirmModal() {
  _pendingDeleteConfirmFn = null;
  const modal = document.getElementById('deleteConfirmModal');
  if (modal) modal.classList.remove('open');
}

function openDeleteConfirmModal({ tag = '삭제 확인', title = '이 내역을 삭제할까요?', rows = [], note = '' }, onConfirm) {
  const modal = document.getElementById('deleteConfirmModal');
  if (!modal) {
    const plain = rows.map(r => `${r.label}: ${r.value}`).join('\n');
    if (confirm(`${title}\n\n${plain}${note ? `\n\n${note}` : ''}`)) {
      if (typeof onConfirm === 'function') onConfirm();
    }
    return;
  }
  const tagEl = document.getElementById('delConfirmTag');
  const titleEl = document.getElementById('delConfirmTitle');
  const boxEl = document.getElementById('delConfirmDetails');
  const noteEl = document.getElementById('delConfirmNote');

  if (tagEl) tagEl.textContent = tag;
  if (titleEl) titleEl.textContent = title;
  if (boxEl) {
    boxEl.innerHTML = rows.filter(r => r && r.label).map(r => `
      <div class="del-confirm-row">
        <span class="del-confirm-key">${escapeDelHtml(r.label)}</span>
        <span class="del-confirm-val ${r.highlight ? 'amt-highlight' : ''}">${escapeDelHtml(r.value || '-')}</span>
      </div>
    `).join('');
  }
  if (noteEl) {
    noteEl.textContent = note || '삭제한 내역은 되돌릴 수 없습니다. 내용을 확인한 뒤 삭제해 주세요.';
  }

  _pendingDeleteConfirmFn = typeof onConfirm === 'function' ? onConfirm : null;
  modal.classList.add('open');
}

function bindDeleteConfirmModalEvents() {
  if (typeof document === 'undefined') return;
  const modal = document.getElementById('deleteConfirmModal');
  if (!modal || modal.dataset.boundDelConfirm) return;
  modal.dataset.boundDelConfirm = '1';

  const closeBtn = document.getElementById('closeDelConfirmModal');
  const cancelBtn = document.getElementById('cancelDelConfirmBtn');
  const confirmBtn = document.getElementById('confirmDelConfirmBtn');

  if (closeBtn) closeBtn.addEventListener('click', closeDeleteConfirmModal);
  if (cancelBtn) cancelBtn.addEventListener('click', closeDeleteConfirmModal);
  modal.addEventListener('click', e => {
    if (e.target === modal) closeDeleteConfirmModal();
  });
  if (confirmBtn) {
    confirmBtn.addEventListener('click', () => {
      const fn = _pendingDeleteConfirmFn;
      closeDeleteConfirmModal();
      if (typeof fn === 'function') fn();
    });
  }
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && modal.classList.contains('open')) {
      closeDeleteConfirmModal();
    }
  });

  // Capture-phase delete confirmation for 수입 / 급여명세서 최근 입력 목록 (07-input-income-payroll.js)
  ['incRecentLogs', 'payrollRecentLogs'].forEach(containerId => {
    const container = document.getElementById(containerId);
    if (!container || container.dataset.delInterceptBound) return;
    container.dataset.delInterceptBound = '1';
    container.addEventListener('click', e => {
      const btn = e.target && e.target.closest ? e.target.closest('button.btn-danger') : null;
      if (!btn || !container.contains(btn)) return;
      if (btn.dataset.deleteConfirmed === '1') {
        delete btn.dataset.deleteConfirmed;
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();

      const isPayroll = containerId === 'payrollRecentLogs';
      let rows = [];
      let note = '삭제한 내역은 되돌릴 수 없습니다.';

      // Attempt exact lookup in state by any data-del-* attribute value
      const delIds = Object.values(btn.dataset || {}).filter(Boolean);
      if (!isPayroll) {
        const tx = (state.incomeTransactions || []).find(t => delIds.includes(t.id));
        if (tx) {
          rows = [
            { label: '날짜', value: tx.date || '-' },
            { label: '금액', value: `+${fmtNum(tx.amount)}원`, highlight: true },
            { label: '입금계좌', value: [tx.bank, tx.account].filter(Boolean).join(' · ') || '-' },
            { label: '분류', value: [tx.cat1, tx.cat2].filter(Boolean).join(' › ') || '-' },
            { label: '적요 (메모)', value: (tx.memo || '').trim() || '-' }
          ];
        }
      } else {
        const rec = (state.payrollRecords || []).find(p => delIds.includes(p.id));
        if (rec) {
          rows = [
            { label: '지급일 (귀속)', value: `${rec.payDate || '-'} (${rec.payYM || '-'})` },
            { label: '실수령액', value: `+${fmtNum(rec.netPay || 0)}원`, highlight: true },
            { label: '입금계좌', value: [rec.bank, rec.account].filter(Boolean).join(' · ') || '-' },
            { label: '세전 / 공제', value: `세전 ${fmtNum(rec.grossPay || 0)}원 / 공제 -${fmtNum(rec.totalDeductions || 0)}원` },
            { label: '적요 (메모)', value: (rec.memo || '').trim() || '-' }
          ];
          note = '급여명세서와 연동된 수입 내역도 함께 삭제됩니다.';
        }
      }

      // Fallback to reading DOM row content if dataset lookup missed
      if (!rows.length) {
        const rowEl = btn.closest('.log-row-item');
        const topTxt = rowEl && rowEl.querySelector('.log-top-line') ? rowEl.querySelector('.log-top-line').textContent.replace(/\s+/g, ' ').trim() : '-';
        const subTxt = rowEl && rowEl.querySelector('.log-sub-line') ? rowEl.querySelector('.log-sub-line').textContent.replace(/\s+/g, ' ').trim() : '-';
        const amtTxt = rowEl && rowEl.querySelector('.log-amount') ? rowEl.querySelector('.log-amount').textContent.trim() : '-';
        rows = [
          { label: '항목', value: topTxt },
          { label: '금액', value: amtTxt, highlight: true },
          { label: '세부 내용', value: subTxt }
        ];
      }

      openDeleteConfirmModal({
        tag: isPayroll ? '급여 삭제' : '수입 삭제',
        title: isPayroll ? '급여명세서를 삭제할까요?' : '수입 내역을 삭제할까요?',
        rows,
        note
      }, () => {
        btn.dataset.deleteConfirmed = '1';
        btn.click();
      });
    }, true);
  });
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bindDeleteConfirmModalEvents);
  } else {
    setTimeout(bindDeleteConfirmModalEvents, 0);
  }
}


/* ================= FOREIGN CURRENCY WALLET & CMA INTEREST RECONCILER (v36.86) ================= */
const FX_CURRENCY_META = {
  USD: { code: 'USD', name: '미국 달러', symbol: '$', unit: 1, decimals: 2, defaultPerUnit: 1420 },
  JPY: { code: 'JPY', name: '일본 엔', symbol: '¥', unit: 100, decimals: 0, defaultPerUnit: 9.2 },
  EUR: { code: 'EUR', name: '유로', symbol: '€', unit: 1, decimals: 2, defaultPerUnit: 1520 },
  GBP: { code: 'GBP', name: '영국 파운드', symbol: '£', unit: 1, decimals: 2, defaultPerUnit: 1780 },
  CNY: { code: 'CNY', name: '중국 위안', symbol: '¥', unit: 1, decimals: 2, defaultPerUnit: 196 },
  HKD: { code: 'HKD', name: '홍콩 달러', symbol: 'HK$', unit: 1, decimals: 2, defaultPerUnit: 182 },
  SGD: { code: 'SGD', name: '싱가포르 달러', symbol: 'S$', unit: 1, decimals: 2, defaultPerUnit: 1050 },
  THB: { code: 'THB', name: '태국 바트', symbol: '฿', unit: 1, decimals: 2, defaultPerUnit: 41 },
  AUD: { code: 'AUD', name: '호주 달러', symbol: 'A$', unit: 1, decimals: 2, defaultPerUnit: 910 },
  TWD: { code: 'TWD', name: '대만 달러', symbol: 'NT$', unit: 1, decimals: 0, defaultPerUnit: 43 },
  VND: { code: 'VND', name: '베트남 동', symbol: '₫', unit: 100, decimals: 0, defaultPerUnit: 0.056 }
};

function getFxCurrencyMeta(code) {
  const c = String(code || 'USD').trim().toUpperCase();
  return FX_CURRENCY_META[c] || { code: c, name: c, symbol: c + ' ', unit: 1, decimals: 2, defaultPerUnit: 1400 };
}

function inferCurrencyFromAccountName(name) {
  const s = String(name || '').trim();
  if (/엔|JPY/i.test(s)) return 'JPY';
  if (/유로|EUR/i.test(s)) return 'EUR';
  if (/파운드|GBP/i.test(s)) return 'GBP';
  if (/위안|CNY|RMB/i.test(s)) return 'CNY';
  if (/홍콩|HKD/i.test(s)) return 'HKD';
  if (/싱가포르|SGD/i.test(s)) return 'SGD';
  if (/바트|THB/i.test(s)) return 'THB';
  if (/호주|AUD/i.test(s)) return 'AUD';
  if (/대만|TWD/i.test(s)) return 'TWD';
  if (/베트남|동|VND/i.test(s)) return 'VND';
  return 'USD';
}

function formatFxAmount(cur, amt) {
  const meta = getFxCurrencyMeta(cur);
  const n = Number(amt) || 0;
  const dec = meta.decimals === 0 ? 0 : (Math.abs(n % 1) < 1e-6 ? 0 : 2);
  return `${meta.symbol}${n.toLocaleString('ko-KR', { minimumFractionDigits: dec, maximumFractionDigits: meta.decimals })} ${meta.code}`;
}

function formatFxRateDisplay(cur, perUnitRate) {
  const meta = getFxCurrencyMeta(cur);
  const disp = (Number(perUnitRate) || 0) * meta.unit;
  const suffix = meta.unit === 100 ? `원/100${meta.code}` : '원';
  return `${disp.toLocaleString('ko-KR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}${suffix}`;
}

function getRegisteredFxAccounts() {
  const list = [];
  const seen = new Set();
  const fxAcctRe = /외화|달러|엔화|유로|파운드|위안|바트|USD|JPY|EUR|GBP|CNY|HKD|SGD|THB|AUD|TWD|VND/i;
  const add = (bank, account, currency = null) => {
    const b = String(bank || '').trim();
    const a = String(account || '').trim();
    if (!b || !a) return;
    const k = `${b}|${a}`;
    if (seen.has(k)) return;
    seen.add(k);
    list.push({ key: k, bank: b, account: a, currency: currency || inferCurrencyFromAccountName(a) });
  };
  (state.accountHierarchy || []).forEach(inst => {
    if (inst.isCardCompany) return;
    (inst.products || []).forEach(prod => {
      const pText = `${prod.name || ''} ${(prod.hashtags || []).join(' ')}`;
      const prodIsFx = fxAcctRe.test(pText);
      (prod.accounts || []).forEach(acc => {
        if (acc.isSecurities) return;
        const aName = String(acc.name || '').trim();
        if (aName && (prodIsFx || fxAcctRe.test(aName))) {
          add(inst.name, aName);
        }
      });
    });
  });
  (state.fxTransactions || []).forEach(tx => {
    if (tx && tx.bank && tx.account) add(tx.bank, tx.account, tx.currency);
  });
  (state.expenseTransactions || []).forEach(tx => {
    if (tx && tx.payType === '외화계좌' && tx.payInst && tx.payProd) add(tx.payInst, tx.payProd, tx.fxCurrency);
  });
  return list;
}

async function fetchAllFxRates() {
  const data = await fetchJsonWithTimeout('https://open.er-api.com/v6/latest/USD', 5000, false);
  if (!data || !data.rates || !(Number(data.rates.KRW) > 500)) {
    throw new Error('환율 API 응답이 올바르지 않습니다.');
  }
  const krwPerUsd = Number(data.rates.KRW);
  if (!state.fxRatesCache || typeof state.fxRatesCache !== 'object') state.fxRatesCache = {};
  Object.keys(FX_CURRENCY_META).forEach(code => {
    if (code === 'USD') {
      state.fxRatesCache.USD = krwPerUsd;
    } else if (Number(data.rates[code]) > 0) {
      state.fxRatesCache[code] = krwPerUsd / Number(data.rates[code]);
    }
  });
  cachedUsdKrwRate = Math.round(krwPerUsd);
  cachedUsdKrwAt = Date.now();
  const now = new Date();
  state.fxRatesSyncedAt = `${now.getFullYear()}.${pad2(now.getMonth() + 1)}.${pad2(now.getDate())} ${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
  recomputeAllDerivedLedgers();
  saveState();
  return state.fxRatesCache;
}

function computeFxWalletsAsOf(cutoffIso, filterUserFn = null) {
  const primaryUser = (state.users && state.users[0] && state.users[0].name) || '본인';
  const passUser = (u) => typeof filterUserFn === 'function' ? filterUserFn(u || primaryUser) : true;
  const regAccts = getRegisteredFxAccounts();
  const rowsMap = new Map();

  regAccts.forEach(a => {
    rowsMap.set(a.key, {
      key: a.key,
      bank: a.bank,
      account: a.account,
      currency: a.currency,
      foreignQty: 0,
      costKrw: 0,
      avgRatePerUnit: 0,
      curRatePerUnit: 0,
      evalKrw: 0,
      unrealizedGain: 0,
      unrealizedRate: 0,
      realizedGain: 0,
      buyCount: 0,
      sellCount: 0,
      spendCount: 0,
      hasTx: false,
      events: []
    });
  });

  // Collect all chronological events per wallet
  const eventsByKey = new Map();
  const pushEvt = (key, bank, account, currency, ev) => {
    if (!rowsMap.has(key)) {
      rowsMap.set(key, {
        key, bank, account, currency: currency || inferCurrencyFromAccountName(account),
        foreignQty: 0, costKrw: 0, avgRatePerUnit: 0, curRatePerUnit: 0, evalKrw: 0,
        unrealizedGain: 0, unrealizedRate: 0, realizedGain: 0,
        buyCount: 0, sellCount: 0, spendCount: 0, hasTx: false, events: []
      });
    }
    if (!eventsByKey.has(key)) eventsByKey.set(key, []);
    eventsByKey.get(key).push(ev);
  };

  (state.fxTransactions || []).forEach(tx => {
    if (!tx || !tx.bank || !tx.account) return;
    if (cutoffIso && tx.date && tx.date > cutoffIso) return;
    if (!passUser(tx.user)) return;
    const b = String(tx.bank).trim();
    const a = String(tx.account).trim();
    const k = `${b}|${a}`;
    const cur = tx.currency || inferCurrencyFromAccountName(a);
    if (rowsMap.has(k) && tx.currency) rowsMap.get(k).currency = tx.currency;
    pushEvt(k, b, a, cur, {
      kind: tx.action || 'buy',
      id: tx.id,
      date: tx.date || '',
      createdAt: Number(tx.createdAt) || 0,
      user: tx.user || primaryUser,
      currency: cur,
      foreignAmt: Math.max(0, Number(tx.foreignAmt) || 0),
      krwAmt: Math.max(0, Number(tx.krwAmt) || 0),
      ratePerUnit: Number(tx.ratePerUnit) || 0,
      counterBank: tx.counterBank || '',
      counterAccount: tx.counterAccount || '',
      memo: tx.memo || ''
    });
  });

  (state.expenseTransactions || []).forEach(tx => {
    if (!tx || tx.payType !== '외화계좌' || !tx.payInst || !tx.payProd) return;
    if (tx.syncAccountBalance === false) return;
    if (!passUser(tx.user)) return;
    const b = String(tx.payInst).trim();
    const a = String(tx.payProd).trim();
    const k = `${b}|${a}`;
    const fAmt = Number(tx.foreignAmt) || 0;
    const netKrw = Number(tx.netAmount) || 0;
    const cur = tx.fxCurrency || (rowsMap.has(k) ? rowsMap.get(k).currency : inferCurrencyFromAccountName(a));
    if (fAmt > 0 && (!cutoffIso || !tx.date || tx.date <= cutoffIso)) {
      pushEvt(k, b, a, cur, {
        kind: 'spend',
        id: tx.id,
        date: tx.date || '',
        createdAt: Number(tx.createdAt) || 0,
        user: tx.user || primaryUser,
        currency: cur,
        foreignAmt: fAmt,
        krwAmt: netKrw,
        ratePerUnit: Number(tx.fxRate) || (fAmt > 0 ? netKrw / fAmt : 0),
        memo: `${tx.cat3 || tx.cat2 || tx.cat1}${tx.memo ? ` (${tx.memo})` : ''}`
      });
    }
    if (tx.isCancelled && typeof getExpenseCancellationInfo === 'function') {
      const cInfo = getExpenseCancellationInfo(tx);
      if (cInfo.isCancelled && cInfo.cancelAmount > 0 && (!cutoffIso || !cInfo.cancelDate || cInfo.cancelDate <= cutoffIso)) {
        const ratio = netKrw > 0 ? Math.min(1, cInfo.cancelAmount / netKrw) : 1;
        const restoreForeign = fAmt * ratio;
        if (restoreForeign > 0) {
          pushEvt(k, b, a, cur, {
            kind: 'spend_cancel',
            id: `${tx.id}_cancel`,
            date: cInfo.cancelDate || tx.date || '',
            createdAt: (Number(tx.createdAt) || 0) + 1,
            user: tx.user || primaryUser,
            currency: cur,
            foreignAmt: restoreForeign,
            krwAmt: cInfo.cancelAmount,
            ratePerUnit: Number(tx.fxRate) || (fAmt > 0 ? netKrw / fAmt : 0),
            memo: `결제취소 환급 · ${tx.cat3 || tx.cat1}`
          });
        }
      }
    }
  });

  const realizedByYM = {};
  const realizedEvents = [];
  let totalEvalKrw = 0;
  let totalCostKrw = 0;
  let totalUnrealizedGain = 0;
  let totalRealizedGain = 0;
  let hasAny = false;

  rowsMap.forEach((row, key) => {
    const evs = (eventsByKey.get(key) || []).slice().sort((a, b) =>
      (a.date !== b.date ? (a.date || '').localeCompare(b.date || '') : a.createdAt - b.createdAt)
    );
    let qty = 0;
    let cost = 0;
    let lastRate = 0;
    let realizedSum = 0;
    const displayLog = [];

    evs.forEach(ev => {
      row.hasTx = true;
      const effRate = ev.ratePerUnit > 0 ? ev.ratePerUnit : (ev.foreignAmt > 0 && ev.krwAmt > 0 ? ev.krwAmt / ev.foreignAmt : 0);
      if (effRate > 0) lastRate = effRate;

      if (ev.kind === 'snapshot') {
        qty = ev.foreignAmt;
        cost = ev.krwAmt > 0 ? ev.krwAmt : Math.round(qty * effRate);
        displayLog.push({ ...ev, realizedGain: 0, label: `기준점 설정${ev.memo ? ` (${ev.memo})` : ''}` });
      } else if (ev.kind === 'buy') {
        qty += ev.foreignAmt;
        cost += ev.krwAmt;
        row.buyCount++;
        displayLog.push({ ...ev, realizedGain: 0, label: `외화 매수${ev.counterBank ? ` ← ${ev.counterBank}` : ''}${ev.memo ? ` (${ev.memo})` : ''}` });
      } else if (ev.kind === 'sell') {
        const avgR = qty > 0 ? (cost / qty) : effRate;
        const sellQty = ev.foreignAmt;
        const costOut = Math.round(sellQty * avgR);
        const rGain = Math.round(ev.krwAmt - costOut);
        qty = Math.max(0, qty - sellQty);
        cost = qty > 1e-6 ? Math.max(0, cost - costOut) : 0;
        realizedSum += rGain;
        row.sellCount++;
        const ym = (ev.date || '').slice(0, 7);
        if (ym) realizedByYM[ym] = (realizedByYM[ym] || 0) + rGain;
        realizedEvents.push({
          id: ev.id,
          date: ev.date,
          ym,
          user: ev.user,
          bank: row.bank,
          account: row.account,
          currency: row.currency,
          foreignAmt: sellQty,
          krwAmt: ev.krwAmt,
          costOut,
          realizedGain: rGain,
          memo: ev.memo
        });
        displayLog.push({ ...ev, realizedGain: rGain, label: `외화 매도${ev.counterBank ? ` → ${ev.counterBank}` : ''}${ev.memo ? ` (${ev.memo})` : ''}` });
      } else if (ev.kind === 'spend') {
        const avgR = qty > 0 ? (cost / qty) : effRate;
        const spendQty = ev.foreignAmt;
        const costOut = Math.round(spendQty * avgR);
        qty = Math.max(0, qty - spendQty);
        cost = qty > 1e-6 ? Math.max(0, cost - costOut) : 0;
        row.spendCount++;
        displayLog.push({ ...ev, realizedGain: 0, label: `현지결제 · ${ev.memo}` });
      } else if (ev.kind === 'spend_cancel') {
        qty += ev.foreignAmt;
        cost += ev.krwAmt;
        displayLog.push({ ...ev, realizedGain: 0, label: ev.memo });
      }
    });

    const meta = getFxCurrencyMeta(row.currency);
    const cachedR = Number(state.fxRatesCache && state.fxRatesCache[row.currency]) || 0;
    const avgR = qty > 1e-6 ? (cost / qty) : (lastRate || cachedR || meta.defaultPerUnit);
    const curR = cachedR > 0 ? cachedR : (lastRate > 0 ? lastRate : meta.defaultPerUnit);
    const evalKrw = qty > 1e-6 ? Math.round(qty * curR) : 0;
    const costRounded = qty > 1e-6 ? Math.round(cost) : 0;
    const unGain = evalKrw - costRounded;
    const unRate = costRounded > 0 ? (unGain / costRounded) * 100 : 0;

    row.foreignQty = qty;
    row.costKrw = costRounded;
    row.avgRatePerUnit = avgR;
    row.curRatePerUnit = curR;
    row.evalKrw = evalKrw;
    row.unrealizedGain = unGain;
    row.unrealizedRate = unRate;
    row.realizedGain = realizedSum;
    row.events = displayLog.reverse();

    if (row.hasTx || evalKrw > 0) hasAny = true;
    totalEvalKrw += evalKrw;
    totalCostKrw += costRounded;
    totalUnrealizedGain += unGain;
    totalRealizedGain += realizedSum;
  });

  return {
    rowsMap,
    totalEvalKrw,
    totalCostKrw,
    totalUnrealizedGain,
    totalRealizedGain,
    realizedByYM,
    realizedEvents,
    hasAny
  };
}

function getLiveFxWallet(bank, account) {
  const cutoffIso = typeof getActiveCutoffDateISO === 'function' ? getActiveCutoffDateISO() : getTodayISO();
  const data = computeFxWalletsAsOf(cutoffIso, null);
  return data.rowsMap.get(`${String(bank || '').trim()}|${String(account || '').trim()}`) || null;
}

function getFxRealizedGainMapByYM(filterUserFn = null) {
  const data = computeFxWalletsAsOf(getActiveCutoffDateISO(), filterUserFn);
  const out = {};
  (data.realizedEvents || []).forEach(ev => {
    if (!ev.ym || !(ev.realizedGain > 0)) return;
    out[ev.ym] = (out[ev.ym] || 0) + ev.realizedGain;
  });
  return out;
}

function getFxRealizedGainEvents(filterUserFn = null) {
  const data = computeFxWalletsAsOf(getActiveCutoffDateISO(), filterUserFn);
  return (data.realizedEvents || []).filter(ev => ev.realizedGain > 0);
}

function reconcileCmaBalanceWithInterest(institution, account, targetBalance, dateIso = null, memo = '') {
  const inst = String(institution || '').trim();
  const acct = String(account || '').trim();
  const tgt = Math.round(Number(targetBalance) || 0);
  if (!inst || !acct) return { ok: false, error: 'CMA 계좌 정보가 올바르지 않습니다.' };
  if (tgt < 0) return { ok: false, error: '올바른 실제 잔고를 입력하세요.' };

  recomputeSecuritiesFromLedger();
  const secGroup = (state.assetDetails || []).find(g => g.catId === 'ast_sec' || g.type === 'securities');
  const penGroup = (state.assetDetails || []).find(g => g.catId === 'ast_pen' || g.type === 'pension');
  const acctKey = `${inst}|${acct}`;
  const meta = (secGroup && secGroup.accountMeta && secGroup.accountMeta[acctKey])
    || (penGroup && penGroup.accountMeta && penGroup.accountMeta[acctKey])
    || null;
  const curCash = meta ? Math.round(Number(meta.cash) || 0) : 0;
  const diff = tgt - curCash;

  if (diff === 0) {
    return { ok: false, error: '현재 앱 계산 잔고와 이미 정확히 일치합니다.' };
  }
  if (diff < 0) {
    return { ok: false, error: `실제 잔고가 앱 잔고(${fmtNum(curCash)}원)보다 ${fmtNum(Math.abs(diff))}원 적습니다. 누락된 출금/지출 내역을 먼저 확인하세요.` };
  }

  const dt = dateIso || getTodayISO();
  const accInfo = (state.investAccounts || []).find(a => a.institution === inst && a.account === acct);
  const primaryUser = (state.users && state.users[0] && state.users[0].name) || '본인';
  if (!Array.isArray(state.secTransactions)) state.secTransactions = [];

  state.secTransactions.push({
    id: `stx_cma_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    txType: 'dividend',
    incomeKind: 'rp_interest',
    date: dt,
    user: primaryUser,
    institution: inst,
    productName: (accInfo && accInfo.productName) || acct,
    account: acct,
    itemName: 'CMA이자',
    ticker: '',
    qty: 0,
    price: 0,
    rawPrice: 0,
    amount: diff,
    rawAmount: diff,
    isForeign: false,
    fxRate: 0,
    fee: 0,
    tax: 0,
    memo: String(memo || '').trim() || `${dt.slice(0, 7)} CMA 잔고 맞춤 이자정산 (${fmtNum(curCash)} → ${fmtNum(tgt)}원)`,
    createdAt: Date.now()
  });

  recomputeAllDerivedLedgers();
  saveState();
  return { ok: true, interestAmt: diff, prevCash: curCash, nextCash: tgt };
}


/* ================= AIRLINE MILEAGE FIFO EXPIRATION ENGINE (v37.59) ================= */
function isMileageAssetTx(tx) {
  if (!tx) return false;
  if (tx.isMileageTx) return true;
  if (String(tx.category || '').trim() === '마일리지') return true;
  if (String(tx.category || '').trim() === '대체/기타자산' && /마일리지/i.test(String(tx.bank || '').trim())) return true;
  return false;
}

function getDefaultMileageExpiryDate(acqDateIso) {
  const iso = String(acqDateIso || getTodayISO()).trim();
  const y = Number(iso.slice(0, 4));
  if (!Number.isFinite(y) || y < 1990) return '';
  return `${y + 10}-12-31`;
}

function saveMileageTransaction({ action = 'acquire', airline = '대한항공', date = '', endDate = '', miles = 0, owner = '', memo = '' }) {
  const act = action === 'dispose' ? 'dispose' : 'acquire';
  const air = String(airline || '').trim() || '대한항공';
  const mVal = Math.round(Math.max(0, Number(miles) || 0));
  if (!(mVal > 0)) return null;
  if (!Array.isArray(state.assetTransactions)) state.assetTransactions = [];
  const primaryUser = (state.users && state.users[0] && state.users[0].name) || '본인';
  const dt = String(date || '').trim() || getTodayISO();
  const expDt = act === 'dispose' ? '' : String(endDate || '').trim();
  const txObj = {
    id: `atx_mil_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    action: act,
    date: dt,
    endDate: expDt,
    owner: String(owner || primaryUser).trim() || primaryUser,
    category: '대체/기타자산',
    bank: '마일리지',
    account: air,
    itemName: air,
    amount: 0,
    miles: mVal,
    rate: 0,
    isMileageTx: true,
    memo: String(memo || '').trim() || (act === 'dispose' ? `${air} 마일리지 사용` : `${air} 마일리지 적립`),
    createdAt: Date.now()
  };
  state.assetTransactions.push(txObj);
  recomputeAllDerivedLedgers();
  saveState();
  return txObj;
}

function computeMileageWalletsAsOf(cutoffIso, filterUserFn = null) {
  const refIso = String(cutoffIso || getTodayISO()).trim();
  const primaryUser = (state.users && state.users[0] && state.users[0].name) || '본인';
  const passUser = (u) => typeof filterUserFn === 'function' ? filterUserFn(u || primaryUser) : true;
  const tr = getEffectiveTaxRates();
  const unitKrw = Math.max(0, Number(tr.mileageUnitKrw ?? 15) || 0);
  const includeInNetWorth = !!tr.includeMileageInNetWorth;

  const txsByAirline = new Map();
  (state.assetTransactions || []).forEach(tx => {
    if (!isMileageAssetTx(tx)) return;
    if (tx.date && refIso && tx.date > refIso) return;
    if (!passUser(tx.owner)) return;
    const air = String(tx.account || tx.itemName || '대한항공').trim() || '대한항공';
    if (!txsByAirline.has(air)) txsByAirline.set(air, []);
    txsByAirline.get(air).push(tx);
  });

  const rowsMap = new Map();
  let totalMiles = 0;
  let totalEvalKrw = 0;
  let totalExpiredMiles = 0;
  let totalExpiringSoonMiles = 0;
  let hasAny = false;

  const refDayNum = isoToUtcDayNum(refIso);

  txsByAirline.forEach((rawList, airline) => {
    const sorted = rawList.slice().sort((a, b) =>
      (a.date !== b.date ? (a.date || '').localeCompare(b.date || '') : (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0))
    );
    const lots = [];
    const lotById = new Map();
    const eventsLog = [];
    let earnedSum = 0;
    let usedSum = 0;

    sorted.forEach(tx => {
      const mVal = Math.round(Math.max(0, Number(tx.miles) || Number(tx.amount) || 0));
      if (!(mVal > 0)) return;
      const act = (tx.action || 'acquire') === 'dispose' ? 'dispose' : 'acquire';
      const dt = String(tx.date || '').trim() || refIso;
      if (act === 'acquire') {
        const expDate = String(tx.endDate || '').trim();
        const lot = {
          id: tx.id,
          acqDate: dt,
          expDate,
          origMiles: mVal,
          remMiles: mVal,
          memo: tx.memo || ''
        };
        lots.push(lot);
        lotById.set(tx.id, lot);
        earnedSum += mVal;
        eventsLog.push({
          id: tx.id,
          kind: 'earn',
          date: dt,
          expDate,
          miles: mVal,
          memo: tx.memo || '마일리지 적립',
          lotRef: lot
        });
      } else {
        // FIFO deduction: consume earliest expiring valid lot first (non-expiring '' last)
        lots.sort((a, b) => {
          const ea = a.expDate || '9999-12-31';
          const eb = b.expDate || '9999-12-31';
          if (ea !== eb) return ea.localeCompare(eb);
          return (a.acqDate || '').localeCompare(b.acqDate || '');
        });
        let remToUse = mVal;
        for (let i = 0; i < lots.length && remToUse > 0; i++) {
          const lot = lots[i];
          if (lot.remMiles <= 0) continue;
          if (lot.expDate && lot.expDate < dt) continue; // already expired before usage date
          const take = Math.min(lot.remMiles, remToUse);
          lot.remMiles -= take;
          remToUse -= take;
        }
        usedSum += mVal;
        eventsLog.push({
          id: tx.id,
          kind: 'use',
          date: dt,
          expDate: '',
          miles: mVal,
          memo: tx.memo || '마일리지 사용',
          lotRef: null
        });
      }
    });

    let validMiles = 0;
    let expiredMiles = 0;
    let expiringSoonMiles = 0;
    let nextExpiryDate = '';
    let nextExpiryMiles = 0;
    let nextExpiryDDay = null;
    const expiryYearMap = new Map();

    lots.forEach(lot => {
      if (lot.remMiles <= 0) return;
      const isExpired = !!(lot.expDate && lot.expDate < refIso);
      if (isExpired) {
        expiredMiles += lot.remMiles;
        return;
      }
      validMiles += lot.remMiles;
      const expDayNum = lot.expDate ? isoToUtcDayNum(lot.expDate) : NaN;
      const dDay = (Number.isFinite(expDayNum) && Number.isFinite(refDayNum)) ? (expDayNum - refDayNum) : null;
      const isSoon = dDay !== null && dDay >= 0 && dDay <= 365;
      if (isSoon) expiringSoonMiles += lot.remMiles;

      if (lot.expDate) {
        if (!nextExpiryDate || lot.expDate < nextExpiryDate) {
          nextExpiryDate = lot.expDate;
          nextExpiryMiles = lot.remMiles;
          nextExpiryDDay = dDay;
        } else if (lot.expDate === nextExpiryDate) {
          nextExpiryMiles += lot.remMiles;
        }
      }

      const yKey = lot.expDate ? lot.expDate.slice(0, 4) : '9999';
      if (!expiryYearMap.has(yKey)) {
        expiryYearMap.set(yKey, {
          yearKey: yKey,
          label: yKey === '9999' ? '무기한' : `${yKey}년 만료`,
          shortLabel: yKey === '9999' ? '무기한' : `${yKey}년`,
          miles: 0,
          earliestDate: lot.expDate || '',
          isSoon: false
        });
      }
      const yb = expiryYearMap.get(yKey);
      yb.miles += lot.remMiles;
      if (lot.expDate && (!yb.earliestDate || lot.expDate < yb.earliestDate)) yb.earliestDate = lot.expDate;
      if (isSoon) yb.isSoon = true;
    });

    const expiryByYear = [...expiryYearMap.values()]
      .sort((a, b) => a.yearKey.localeCompare(b.yearKey))
      .map(b => ({ ...b, evalKrw: Math.round(b.miles * unitKrw) }));

    const evalKrw = Math.round(validMiles * unitKrw);
    const finalizedEvents = eventsLog.map(ev => ({
      id: ev.id,
      kind: ev.kind,
      date: ev.date,
      expDate: ev.expDate,
      miles: ev.miles,
      memo: ev.memo,
      remMiles: ev.lotRef ? ev.lotRef.remMiles : 0,
      isExpired: !!(ev.lotRef && ev.lotRef.remMiles > 0 && ev.lotRef.expDate && ev.lotRef.expDate < refIso)
    })).reverse();

    if (finalizedEvents.length > 0) hasAny = true;
    totalMiles += validMiles;
    totalEvalKrw += evalKrw;
    totalExpiredMiles += expiredMiles;
    totalExpiringSoonMiles += expiringSoonMiles;

    rowsMap.set(airline, {
      key: airline,
      airline,
      validMiles,
      expiredMiles,
      expiringSoonMiles,
      earnedSum,
      usedSum,
      evalKrw,
      unitKrw,
      nextExpiryDate,
      nextExpiryMiles,
      nextExpiryDDay,
      expiryByYear,
      events: finalizedEvents
    });
  });

  return {
    rowsMap,
    totalMiles,
    totalEvalKrw,
    includedEvalKrw: includeInNetWorth ? totalEvalKrw : 0,
    totalExpiredMiles,
    totalExpiringSoonMiles,
    unitKrw,
    includeInNetWorth,
    hasAny
  };
}
