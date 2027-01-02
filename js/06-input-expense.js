/* js/06-input-expense.js — 입력 탭 스위처, 지출 입력, 할부 휠 피커, 카드 혜택·실적제외 자동계산 */

/* ================= 4. INPUT TAB (v09 4-Type Switcher + Securities Engine + Dividend/FX/TickerLookup) ================= */
const TX_LABELS = { buy: '매수', sell: '매도', deposit: '입금', withdraw: '출금', dividend: '배당/이자' };

const KNOWN_TICKERS = {
  // 국내 주요 대형주 · 배당주 · 금융 · 인프라
  '005930.KS': '삼성전자',
  '005935.KS': '삼성전자우',
  '000660.KS': 'SK하이닉스',
  '373220.KS': 'LG에너지솔루션',
  '207940.KS': '삼성바이오로직스',
  '005380.KS': '현대차',
  '000270.KS': '기아',
  '068270.KS': '셀트리온',
  '035420.KS': 'NAVER',
  '035720.KS': '카카오',
  '005490.KS': 'POSCO홀딩스',
  '051910.KS': 'LG화학',
  '006400.KS': '삼성SDI',
  '028260.KS': '삼성물산',
  '012330.KS': '현대모비스',
  '066570.KS': 'LG전자',
  '003550.KS': 'LG',
  '034730.KS': 'SK',
  '017670.KS': 'SK텔레콤',
  '030200.KS': 'KT',
  '032640.KS': 'LG유플러스',
  '015760.KS': '한국전력',
  '033780.KS': 'KT&G',
  '316140.KS': '우리금융지주',
  '055550.KS': '신한지주',
  '105560.KS': 'KB금융',
  '086790.KS': '하나금융지주',
  '138930.KS': 'BNK금융지주',
  '175330.KS': 'JB금융지주',
  '024110.KS': '기업은행',
  '032830.KS': '삼성생명',
  '000810.KS': '삼성화재',
  '138040.KS': '메리츠금융지주',
  '088980.KS': '맥쿼리인프라',
  '395400.KS': 'SK리츠',
  '365550.KS': 'ESR켄달스퀘어리츠',
  '012450.KS': '한화에어로스페이스',
  '329180.KS': 'HD현대중공업',
  '034020.KS': '두산에너빌리티',
  '009540.KS': 'HD한국조선해양',
  '259960.KS': '크래프톤',
  '323410.KS': '카카오뱅크',
  // 코스닥 주요 종목 (.KQ)
  '196170.KQ': '알테오젠',
  '247540.KQ': '에코프로비엠',
  '086520.KQ': '에코프로',
  '028300.KQ': 'HLB',
  '277810.KQ': '레인보우로보틱스',
  '058470.KQ': '리노공업',
  '035900.KQ': 'JYP Ent.',
  '041510.KQ': '에스엠',
  '293490.KQ': '카카오게임즈',
  // 국내 상장 주요 ETF (배당 · 지수 · 커버드콜 · 채권 · 파킹)
  '069500.KS': 'KODEX 200',
  '102110.KS': 'TIGER 200',
  '446720.KS': 'SOL 미국배당다우존스',
  '458730.KS': 'TIGER 미국배당다우존스',
  '402970.KS': 'ACE 미국배당다우존스',
  '489250.KS': 'KODEX 미국배당다우존스',
  '458760.KS': 'TIGER 미국배당타겟커버드콜2호',
  '486290.KS': 'TIGER 미국나스닥100타겟데일리커버드콜',
  '482730.KS': 'TIGER 미국S&P500타겟데일리커버드콜',
  '474220.KS': 'TIGER 미국테크TOP10타겟커버드콜',
  '441640.KS': 'KODEX 미국배당커버드콜액티브',
  '490490.KS': 'SOL 미국배당미국채혼합50',
  '360750.KS': 'TIGER 미국S&P500',
  '379800.KS': 'KODEX 미국S&P500TR',
  '360200.KS': 'ACE 미국S&P500',
  '133690.KS': 'TIGER 미국나스닥100',
  '379810.KS': 'KODEX 미국나스닥100TR',
  '367380.KS': 'ACE 미국나스닥100',
  '381170.KS': 'TIGER 미국테크TOP10 INDXX',
  '381180.KS': 'TIGER 미국필라델피아반도체나스닥',
  '453810.KS': 'KODEX 인도Nifty50',
  '453870.KS': 'TIGER 인도니프티50',
  '453850.KS': 'ACE 미국30년국채액티브(H)',
  '476760.KS': 'ACE 미국30년국채액티브',
  '476550.KS': 'TIGER 미국30년국채스트립액티브(합성 H)',
  '305080.KS': 'TIGER 미국채10년선물',
  '459580.KS': 'KODEX CD금리액티브(합성)',
  '449170.KS': 'TIGER KOFR금리액티브(합성)',
  '423160.KS': 'KODEX KOFR금리액티브(합성)',
  '357870.KS': 'TIGER CD금리투자KIS(합성)',
  '411060.KS': 'ACE KRX금현물',
  '161510.KS': 'PLUS 고배당주',
  '211560.KS': 'TIGER 배당성장',
  '466920.KS': 'SOL 조선TOP3플러스',
  '449450.KS': 'PLUS K방산',
  '091160.KS': 'KODEX 반도체',
  // 미국 상장 ETF · 주요 종목
  'SCHD': 'Schwab US Dividend Equity ETF',
  'QQQ': 'Invesco QQQ Trust',
  'QQQM': 'Invesco NASDAQ 100 ETF',
  'SPY': 'SPDR S&P 500 ETF Trust',
  'VOO': 'Vanguard S&P 500 ETF',
  'IVV': 'iShares Core S&P 500 ETF',
  'VTI': 'Vanguard Total Stock Market ETF',
  'JEPI': 'JPMorgan Equity Premium Income ETF',
  'JEPQ': 'JPMorgan Nasdaq Equity Premium Income ETF',
  'DIVO': 'Amplify CWP Enhanced Dividend Income ETF',
  'DGRO': 'iShares Core Dividend Growth ETF',
  'VIG': 'Vanguard Dividend Appreciation ETF',
  'TLT': 'iShares 20+ Year Treasury Bond ETF',
  'TLTW': 'iShares 20+ Year Treasury Bond BuyWrite Strategy ETF',
  'TMF': 'Direxion Daily 20+ Year Treasury Bull 3X',
  'SGOV': 'iShares 0-3 Month Treasury Bond ETF',
  'BIL': 'SPDR Bloomberg 1-3 Month T-Bill ETF',
  'SOXX': 'iShares Semiconductor ETF',
  'SMH': 'VanEck Semiconductor ETF',
  'SOXL': 'Direxion Daily Semiconductor Bull 3X',
  'TQQQ': 'ProShares UltraPro QQQ',
  'GLD': 'SPDR Gold Shares',
  'IAU': 'iShares Gold Trust',
  'O': 'Realty Income Corp.',
  'MAIN': 'Main Street Capital Corp.',
  'AAPL': 'Apple Inc.',
  'MSFT': 'Microsoft Corp.',
  'NVDA': 'NVIDIA Corp.',
  'TSLA': 'Tesla, Inc.',
  'AMZN': 'Amazon.com, Inc.',
  'GOOGL': 'Alphabet Inc.',
  'META': 'Meta Platforms, Inc.',
  'AVGO': 'Broadcom Inc.',
  'TSM': 'Taiwan Semiconductor Mfg.',
  'PLTR': 'Palantir Technologies Inc.',
  'AMD': 'Advanced Micro Devices, Inc.',
  'NFLX': 'Netflix, Inc.',
  'BRK-B': 'Berkshire Hathaway Inc.',
  'KO': 'The Coca-Cola Company',
  'PEP': 'PepsiCo, Inc.',
  'JNJ': 'Johnson & Johnson',
  'PG': 'Procter & Gamble Co.',
  'COST': 'Costco Wholesale Corp.'
};

document.querySelectorAll('.input-type-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    activeInputType = btn.dataset.inputType;
    document.querySelectorAll('.input-type-btn').forEach(b => b.classList.toggle('active', b === btn));
    document.getElementById('input-sub-expense').classList.toggle('active', activeInputType === 'expense');
    document.getElementById('input-sub-income').classList.toggle('active', activeInputType === 'income');
    document.getElementById('input-sub-securities').classList.toggle('active', activeInputType === 'securities');
    document.getElementById('input-sub-debt').classList.toggle('active', activeInputType === 'debt');
    document.getElementById('input-sub-asset').classList.toggle('active', activeInputType === 'asset');
    document.getElementById('input-sub-general').classList.remove('active');

    if (activeInputType === 'expense') {
      refreshExpenseFormDropdowns();
    } else if (activeInputType === 'income') {
      refreshIncomeFormDropdowns();
    } else if (activeInputType === 'securities') {
      refreshSecuritiesFormDropdowns();
      renderSecRecentLogs();
    } else if (activeInputType === 'debt') {
      refreshDebtFormDropdowns();
    } else if (activeInputType === 'asset') {
      refreshAssetFormDropdowns();
    }
  });
});

/* ---- Dedicated Expense Input Logic (v12) ---- */
function getExpenseCat1List() {
  const dashNames = (state.categories.expense || []).map(c => c.name);
  return dashNames.length ? dashNames : Object.keys(EXPENSE_CAT_TREE);
}

function getPayMethodTypes() {
  if (typeof ensureCashAndTransferPaymentMethods === 'function') {
    ensureCashAndTransferPaymentMethods(state);
  }
  const types = new Set();
  (state.paymentHierarchy || []).forEach(inst => {
    (inst.methods || []).forEach(m => types.add(m.name));
  });
  const priority = ['신용카드', '체크카드', '계좌이체', '외화계좌', '상품권/선불', '포인트', '현금'];
  const list = [...types].sort((a, b) => {
    const ia = priority.indexOf(a);
    const ib = priority.indexOf(b);
    if (ia !== -1 && ib !== -1) return ia - ib;
    if (ia !== -1) return -1;
    if (ib !== -1) return 1;
    return a.localeCompare(b, 'ko');
  });
  return list.length ? list : ['신용카드', '체크카드', '계좌이체', '현금'];
}

function getPayInstsByType(payType) {
  return (state.paymentHierarchy || []).filter(inst =>
    (inst.methods || []).some(m => m.name === payType)
  ).map(inst => inst.name);
}

function getPayProdsByTypeAndInst(payType, instName) {
  const inst = (state.paymentHierarchy || []).find(i => i.name === instName);
  if (!inst) return [];
  const method = (inst.methods || []).find(m => m.name === payType);
  return method ? (method.products || []) : [];
}

function findMatchingCardService(payType, instName, prodName, cat1, cat2, cat3, dateIso = null, overridePerfAmt = null, isOverseas = false) {
  const prods = getPayProdsByTypeAndInst(payType, instName);
  const prod = prods.find(p => p.name === prodName);
  if (!prod || !Array.isArray(prod.benefitCategories)) return null;

  const effDate = dateIso || (document.getElementById('expDateVal') && document.getElementById('expDateVal').value) || getTodayISO();
  const [dy, dm] = effDate.split('-').map(Number);
  const tierStatus = resolveCardTierStatus(prod, dy || state.currentYear, dm || state.currentMonth, overridePerfAmt);
  const prodBType = prod.benefitType === 'point' ? 'point' : 'discount';
  const candidates = (isOverseas ? ['해외결제'] : []).concat([cat3, cat2, cat1].filter(Boolean));

  // 1순위: 특정 지출 카테고리(소 > 중 > 대)가 직접 연결된 혜택 서비스 우선 매칭
  for (const target of candidates) {
    for (const bc of prod.benefitCategories) {
      const expTargets = Array.isArray(bc.expenseTargets) ? bc.expenseTargets : [];
      const tLimits = (bc.targetLimits && typeof bc.targetLimits === 'object') ? bc.targetLimits : {};
      const tDailyCounts = (bc.targetDailyCounts && typeof bc.targetDailyCounts === 'object') ? bc.targetDailyCounts : {};
      const tMonthlyCounts = (bc.targetMonthlyCounts && typeof bc.targetMonthlyCounts === 'object') ? bc.targetMonthlyCounts : {};
      const benefitType = bc.benefitType === 'point' ? 'point' : (bc.benefitType === 'discount' ? 'discount' : prodBType);
      const effRule = resolveServiceEffectiveRule(bc, tierStatus);

      if (expTargets.includes(target)) {
        const areaObj = (bc.areas || []).find(a => a.name === target);
        const perTxLimit = Number(tLimits[target]) || (areaObj ? (Number(areaObj.perTxLimit) || 0) : 0);
        const dailyCountLimit = Number(tDailyCounts[target]) || (areaObj ? (Number(areaObj.dailyCountLimit) || 0) : 0);
        const monthlyCountLimit = Number(tMonthlyCounts[target]) || (areaObj ? (Number(areaObj.monthlyCountLimit) || 0) : 0);
        return {
          bc,
          matchedArea: target,
          benefitType,
          calcMode: effRule.calcMode,
          rate: effRule.rate,
          fixedAmount: effRule.fixedAmount,
          svcMonthLimit: effRule.limit,
          perTxLimit,
          dailyCountLimit,
          monthlyCountLimit,
          tierStatus
        };
      }
      const areaMatch = (bc.areas || []).find(a => a.name === target);
      if (areaMatch) {
        const perTxLimit = Number(tLimits[areaMatch.name]) || Number(areaMatch.perTxLimit) || 0;
        const dailyCountLimit = Number(tDailyCounts[areaMatch.name]) || Number(areaMatch.dailyCountLimit) || 0;
        const monthlyCountLimit = Number(tMonthlyCounts[areaMatch.name]) || Number(areaMatch.monthlyCountLimit) || 0;
        return {
          bc,
          matchedArea: areaMatch.name,
          benefitType,
          calcMode: effRule.calcMode,
          rate: effRule.rate,
          fixedAmount: effRule.fixedAmount,
          svcMonthLimit: effRule.limit,
          perTxLimit,
          dailyCountLimit,
          monthlyCountLimit,
          tierStatus
        };
      }
    }
  }

  // 2순위: 특정 카테고리에 매칭되지 않으면 '전가맹점/전체 기본 혜택'(지출 카테고리 미지정) 서비스 적용
  for (const bc of prod.benefitCategories) {
    const expTargets = Array.isArray(bc.expenseTargets) ? bc.expenseTargets : [];
    const areas = Array.isArray(bc.areas) ? bc.areas : [];
    const hasWildcardArea = areas.some(a => a.name === '전가맹점/기타' || a.name === '국내외 전가맹점' || a.name === '전체');
    if (expTargets.length === 0 || hasWildcardArea) {
      const benefitType = bc.benefitType === 'point' ? 'point' : (bc.benefitType === 'discount' ? 'discount' : prodBType);
      const effRule = resolveServiceEffectiveRule(bc, tierStatus);
      const fallbackArea = areas[0] || { name: '전가맹점/기타', perTxLimit: 0, dailyCountLimit: 0, monthlyCountLimit: 0 };
      return {
        bc,
        matchedArea: fallbackArea.name || '전가맹점/기타',
        benefitType,
        calcMode: effRule.calcMode,
        rate: effRule.rate,
        fixedAmount: effRule.fixedAmount,
        svcMonthLimit: effRule.limit,
        perTxLimit: Number(fallbackArea.perTxLimit) || 0,
        dailyCountLimit: Number(fallbackArea.dailyCountLimit) || 0,
        monthlyCountLimit: Number(fallbackArea.monthlyCountLimit) || 0,
        tierStatus,
        isWildcard: true
      };
    }
  }
  return null;
}

function getMonthlyCardBenefitUsed(dateIso, payType, payInst, payProd, matchedSvc, excludeTxId = null) {
  const targetYM = (dateIso || getTodayISO()).slice(0, 7);
  let svcUsed = 0;
  let cardUsed = 0;
  (state.expenseTransactions || []).forEach(tx => {
    if (excludeTxId && tx.id === excludeTxId) return;
    if (!(tx.date || '').startsWith(targetYM)) return;
    if (tx.payType !== payType || tx.payInst !== payInst || tx.payProd !== payProd) return;
    const b = Number(tx.benefit) || 0;
    if (b <= 0) return;
    const m = findMatchingCardService(tx.payType, tx.payInst, tx.payProd, tx.cat1, tx.cat2, tx.cat3, tx.date, null, !!tx.isOverseas);
    // v37.68: 정액 혜택(calcMode === 'fixed')은 카드 통합할인한도(cardUsed)에서 제외
    if (!(m && m.calcMode === 'fixed')) {
      cardUsed += b;
    }
    if (matchedSvc && matchedSvc.bc && m && m.bc) {
      const sameSvc = (m.bc.id && matchedSvc.bc.id) ? (m.bc.id === matchedSvc.bc.id) : (m.bc.name === matchedSvc.bc.name);
      if (sameSvc) svcUsed += b;
    }
  });
  return { svcUsed, cardUsed };
}

function countCardDailyBenefitUsage(dateIso, payType, payInst, payProd, matchedSvc, excludeTxId = null) {
  if (!dateIso || !matchedSvc || !matchedSvc.bc) return 0;
  let count = 0;
  (state.expenseTransactions || []).forEach(tx => {
    if (excludeTxId && tx.id === excludeTxId) return;
    if (tx.date !== dateIso) return;
    if (tx.payType !== payType || tx.payInst !== payInst || tx.payProd !== payProd) return;
    if (!(Number(tx.benefit) > 0)) return;
    const m = findMatchingCardService(tx.payType, tx.payInst, tx.payProd, tx.cat1, tx.cat2, tx.cat3, tx.date, null, !!tx.isOverseas);
    if (!m || !m.bc) return;
    const sameSvc = (m.bc.id && matchedSvc.bc.id) ? (m.bc.id === matchedSvc.bc.id) : (m.bc.name === matchedSvc.bc.name);
    if (sameSvc && m.matchedArea === matchedSvc.matchedArea) {
      count++;
    }
  });
  return count;
}

function countCardMonthlyBenefitUsage(dateIso, payType, payInst, payProd, matchedSvc, excludeTxId = null) {
  if (!dateIso || !matchedSvc || !matchedSvc.bc) return 0;
  const targetYM = dateIso.slice(0, 7);
  let count = 0;
  (state.expenseTransactions || []).forEach(tx => {
    if (excludeTxId && tx.id === excludeTxId) return;
    if (!(tx.date || '').startsWith(targetYM)) return;
    if (tx.payType !== payType || tx.payInst !== payInst || tx.payProd !== payProd) return;
    if (!(Number(tx.benefit) > 0)) return;
    const m = findMatchingCardService(tx.payType, tx.payInst, tx.payProd, tx.cat1, tx.cat2, tx.cat3, tx.date, null, !!tx.isOverseas);
    if (!m || !m.bc) return;
    const sameSvc = (m.bc.id && matchedSvc.bc.id) ? (m.bc.id === matchedSvc.bc.id) : (m.bc.name === matchedSvc.bc.name);
    if (sameSvc && m.matchedArea === matchedSvc.matchedArea) {
      count++;
    }
  });
  return count;
}

function getProductBenefitRate(payType, instName, prodName, cat1 = '', cat2 = '', cat3 = '') {
  const matched = findMatchingCardService(payType, instName, prodName, cat1, cat2, cat3);
  if (matched) return Number(matched.rate) || 0;
  return 0;
}

function refreshExpenseFormDropdowns(preset = null) {
  // 1. Category 3-tier
  const c1Sel = document.getElementById('expCat1');
  const c1List = getExpenseCat1List();
  const targetC1 = (preset && preset.cat1) || c1Sel.value || c1List[0] || '';
  c1Sel.innerHTML = c1List.map(n => `<option value="${n}">${n}</option>`).join('');
  if (c1List.includes(targetC1)) c1Sel.value = targetC1;
  syncExpCat2(preset ? preset.cat2 : null, preset ? preset.cat3 : null);

  // 2. Payment 3-tier
  const ptSel = document.getElementById('expPayType');
  const ptList = getPayMethodTypes();
  const targetPT = (preset && preset.payType) || ptSel.value || ptList[0] || '';
  ptSel.innerHTML = ptList.map(n => `<option value="${n}">${n}</option>`).join('');
  if (ptList.includes(targetPT)) ptSel.value = targetPT;
  syncExpPayInst(preset ? preset.payInst : null, preset ? preset.payProd : null);
}

function syncExpCat2(preserveC2 = null, preserveC3 = null) {
  const c1 = document.getElementById('expCat1').value;
  const c2Sel = document.getElementById('expCat2');
  const catObj = (state.categories.expense || []).find(c => c.name === c1);
  const subs = (catObj && Array.isArray(catObj.subcategories)) ? catObj.subcategories : [];
  const c2List = subs.length ? subs.map(m => m.name) : ['일반'];
  const target = preserveC2 || c2Sel.value || c2List[0];
  c2Sel.innerHTML = c2List.map(n => `<option value="${n}">${n}</option>`).join('');
  if (c2List.includes(target)) c2Sel.value = target;
  syncExpCat3(preserveC3);
}

function syncExpCat3(preserveC3 = null) {
  const c1 = document.getElementById('expCat1').value;
  const c2 = document.getElementById('expCat2').value;
  const c3Sel = document.getElementById('expCat3');
  const catObj = (state.categories.expense || []).find(c => c.name === c1);
  const midObj = (catObj && Array.isArray(catObj.subcategories)) ? catObj.subcategories.find(m => m.name === c2) : null;
  const items = (midObj && Array.isArray(midObj.items)) ? midObj.items : [];
  const c3List = items.length ? items.map(s => s.name) : ['기타'];
  const target = preserveC3 || c3Sel.value || c3List[0];
  c3Sel.innerHTML = c3List.map(n => `<option value="${n}">${n}</option>`).join('');
  if (c3List.includes(target)) c3Sel.value = target;
  if (preserveC3 === null) syncExpPerfAutoFromCard(true);
  else updateExpBenefitAndPreview();
}

function syncExpPayInst(preserveInst = null, preserveProd = null) {
  const pt = document.getElementById('expPayType').value;
  const instSel = document.getElementById('expPayInst');
  const instList = getPayInstsByType(pt);
  const target = preserveInst || instSel.value || instList[0] || '';
  instSel.innerHTML = instList.map(n => `<option value="${n}">${n}</option>`).join('');
  if (instList.includes(target)) instSel.value = target;
  syncExpPayProd(preserveProd);
}

function syncExpPayProd(preserveProd = null) {
  const pt = document.getElementById('expPayType').value;
  const inst = document.getElementById('expPayInst').value;
  const prodSel = document.getElementById('expPayProd');
  const prods = getPayProdsByTypeAndInst(pt, inst);
  const target = preserveProd || prodSel.value || (prods[0] ? prods[0].name : '');
  prodSel.innerHTML = prods.map(p => `<option value="${p.name}">${p.name}</option>`).join('');
  if (prods.some(p => p.name === target)) prodSel.value = target;
  if (pt === '외화계좌' && preserveProd === null) {
    if (!expOverseas && typeof setExpOverseasUI === 'function') setExpOverseasUI(true, true);
    const liveFx = typeof getLiveFxWallet === 'function' ? getLiveFxWallet(inst, prodSel.value) : null;
    const rInp = document.getElementById('expFxRateInput');
    if (liveFx && rInp) {
      const avgR = Number(liveFx.avgRatePerUnit) || Number(liveFx.curRatePerUnit) || 0;
      if (avgR > 0) {
        rInp.value = Number(avgR.toFixed(4)).toLocaleString('ko-KR', { maximumFractionDigits: 4 });
        recalcKrwFromForeign();
      }
    }
  }
  updateExpInstallmentLock();
  if (preserveProd === null) syncExpPerfAutoFromCard(true);
  else updateExpBenefitAndPreview();
}

let expInterestFree = false;
let expDiscountActive = false;
let expFilterCustomDate = '';
let expFilterCustomMonth = '';

/* ---- Installment Wheel Picker (One UI style) ---- */
const INST_MONTHS = Array.from({ length: 24 }, (_, i) => i + 1);
let tempInstMonth = 1;

function formatInstLabel(m) {
  return m <= 1 ? '일시불 (1개월)' : `${m}개월 할부`;
}

function updateInstWheelPreview() {
  document.getElementById('instWheelPreviewPill').textContent = formatInstLabel(tempInstMonth);
}

function openInstWheelPicker() {
  const pt = document.getElementById('expPayType').value;
  const amt = parseNum(document.getElementById('expAmountInput').value) || 0;
  if (pt !== '신용카드') { showToast('신용카드 결제 시에만 할부 선택이 가능합니다.'); return; }
  if (amt < 50000) { showToast('5만원 이상 금액부터 할부 선택이 가능합니다.'); return; }

  tempInstMonth = Number(document.getElementById('expInstVal').value) || 1;
  updateInstWheelPreview();
  document.getElementById('instWheelModal').classList.add('open');
  requestAnimationFrame(() => {
    buildWheel(document.getElementById('instWheelList'), INST_MONTHS, v => (v === 1 ? '일시불' : `${v}개월`), tempInstMonth, v => {
      tempInstMonth = v;
      updateInstWheelPreview();
    });
  });
}

function closeInstWheelPicker() {
  document.getElementById('instWheelModal').classList.remove('open');
}

document.getElementById('cancelInstWheelBtn').addEventListener('click', closeInstWheelPicker);
document.getElementById('instWheelModal').addEventListener('click', e => {
  if (e.target.id === 'instWheelModal') closeInstWheelPicker();
});
document.getElementById('confirmInstWheelBtn').addEventListener('click', () => {
  document.getElementById('expInstVal').value = tempInstMonth;
  closeInstWheelPicker();
  updateExpInstallmentLock();
  updateExpBenefitAndPreview();
});

function setColorToggleBtn(btnEl, isOn, onText = null, offText = null) {
  btnEl.classList.toggle('on', !!isOn);
  btnEl.classList.toggle('off', !isOn);
  if (onText !== null && offText !== null) btnEl.textContent = isOn ? onText : offText;
}

function setExpInterestFreeUI(isOn, enabled) {
  expInterestFree = enabled ? !!isOn : false;
  const btn = document.getElementById('expInstFreeBtn');
  btn.disabled = !enabled;
  setColorToggleBtn(btn, expInterestFree, '무이자 적용', '무이자');
}

function setExpDiscountUI(isOn) {
  expDiscountActive = !!isOn;
  const btn = document.getElementById('expDiscountToggleBtn');
  const inp = document.getElementById('expDiscountInput');
  setColorToggleBtn(btn, expDiscountActive, '적용', '미적용');
  inp.disabled = !expDiscountActive;
  if (!expDiscountActive) inp.value = '';
  else inp.focus();
  updateExpBenefitAndPreview();
}

let expPerfManualOverride = false;

function findCardPerfExclusionMatch(payType, instName, prodName, cat1, cat2, cat3, isOverseas = false) {
  const prods = getPayProdsByTypeAndInst(payType, instName);
  const prod = prods.find(p => p.name === prodName);
  if (!prod || !Array.isArray(prod.perfExcludedCats) || !prod.perfExcludedCats.length) return null;
  const candidates = (isOverseas ? ['해외결제'] : []).concat([cat3, cat2, cat1].filter(Boolean));
  for (const c of candidates) {
    if (prod.perfExcludedCats.includes(c)) return c;
  }
  return null;
}

function setExpPerfUI(isOn, matchedExcl = null, isManual = false) {
  expIncludePerf = !!isOn;
  const btn = document.getElementById('expPerfBtn');
  if (btn) {
    setColorToggleBtn(btn, expIncludePerf, '실적', '실적');
    btn.title = expIncludePerf
      ? (matchedExcl ? '카드 실적 포함 (수동)' : '카드 실적 포함')
      : (matchedExcl ? `카드 실적 제외 (${matchedExcl})` : '카드 실적 제외');
  }
  updateExpBenefitAndPreview();
}

function syncExpPerfAutoFromCard(forceResetOverride = false) {
  if (forceResetOverride) expPerfManualOverride = false;
  const pt = document.getElementById('expPayType').value;
  const inst = document.getElementById('expPayInst').value;
  const prod = document.getElementById('expPayProd').value;
  const c1 = document.getElementById('expCat1').value;
  const c2 = document.getElementById('expCat2').value;
  const c3 = document.getElementById('expCat3').value;
  const matchedExcl = findCardPerfExclusionMatch(pt, inst, prod, c1, c2, c3, expOverseas);
  if (!expPerfManualOverride) {
    setExpPerfUI(!matchedExcl, matchedExcl, false);
  } else {
    setExpPerfUI(expIncludePerf, matchedExcl, true);
  }
}

let expTradMarket = false;
let expOnnuriForceCard = false;

function resolveActiveOnnuriPayContext() {
  const ptEl = document.getElementById('expPayType');
  const instEl = document.getElementById('expPayInst');
  const prodEl = document.getElementById('expPayProd');
  const pt = ptEl ? ptEl.value : '';
  const inst = instEl ? instEl.value : '';
  const prod = prodEl ? prodEl.value : '';
  if ((pt !== '신용카드' && pt !== '체크카드') || !expTradMarket || expVoucherCharge) {
    return { eligible: false, active: false, group: '', item: '' };
  }
  const prodObj = getPayProdsByTypeAndInst(pt, inst).find(p => p.name === prod);
  if (!prodObj || !prodObj.isOnnuriCard) {
    return { eligible: false, active: false, group: '', item: '' };
  }
  let g = prodObj.onnuriVoucherGroup || '';
  let it = prodObj.onnuriVoucherItem || '';
  if ((!g || !it) && typeof getPrepaidCatalog === 'function') {
    const list = getPrepaidCatalog().filter(c => !c.isPoint);
    const hit = list.find(c => /온누리/.test(`${c.group} ${c.item}`)) || list[0];
    if (hit) { g = hit.group; it = hit.item; }
  }
  return { eligible: !!(g && it), active: !!(g && it) && !expOnnuriForceCard, group: g, item: it };
}
let expOverseas = false;
let expTaxBeforeOverseas = true;
const LAST_FX_RATE_KEY = 'smartview_last_exp_fx_rate';

function setExpTaxUI(isOn) {
  expIncludeTax = !!isOn;
  const btn = document.getElementById('expTaxBtn');
  if (btn) {
    setColorToggleBtn(btn, expIncludeTax, '연말', '연말');
    btn.title = expIncludeTax ? '연말정산 소득공제 포함' : '연말정산 소득공제 제외';
  }
  updateExpBenefitAndPreview();
}

function setExpTradMarketUI(isOn) {
  expTradMarket = !!isOn;
  if (!expTradMarket) expOnnuriForceCard = false;
  const btn = document.getElementById('expTradMarketBtn');
  if (btn) {
    setColorToggleBtn(btn, expTradMarket, '전통', '전통');
    btn.title = expTradMarket ? '전통시장 40% 추가공제 적용 중' : '전통시장 40% 추가공제 미적용';
  }
  updateExpBenefitAndPreview();
}

let expSyncAccountBalance = true;

function setExpSyncBalUI(isOn, skipPreview = false) {
  expSyncAccountBalance = !!isOn;
  const ptEl = document.getElementById('expPayType');
  const pt = ptEl ? ptEl.value : '';
  const isNonCard = !!pt && pt !== '신용카드';
  const btn = document.getElementById('expSyncBalBtn');
  if (btn) {
    btn.style.display = isNonCard ? '' : 'none';
    setColorToggleBtn(btn, expSyncAccountBalance, '잔고', '잔고');
    btn.title = expSyncAccountBalance
      ? '통장 잔고 자동 차감 ON (기준일 이후 거래)'
      : '통장 잔고 차감 제외 (지출 기록만 저장)';
  }
  if (!skipPreview) updateExpBenefitAndPreview();
}

let expVoucherCharge = false;

function refreshExpVoucherTargetDropdowns(preserveGroup = null, preserveItem = null) {
  const gSel = document.getElementById('expVoucherGroupSel');
  const iSel = document.getElementById('expVoucherItemSel');
  if (!gSel || !iSel || typeof getPrepaidCatalog !== 'function') return;
  const cat = getPrepaidCatalog();
  const groups = [...new Set(cat.map(c => c.group))];
  const targetG = (preserveGroup && groups.includes(preserveGroup))
    ? preserveGroup
    : (groups.includes(gSel.value) ? gSel.value : (groups[0] || ''));
  gSel.innerHTML = groups.map(g => `<option value="${g}">${g}</option>`).join('');
  if (targetG) gSel.value = targetG;
  syncExpVoucherItemDropdown(preserveItem);
}

function syncExpVoucherItemDropdown(preserveItem = null) {
  const gSel = document.getElementById('expVoucherGroupSel');
  const iSel = document.getElementById('expVoucherItemSel');
  if (!gSel || !iSel || typeof getPrepaidCatalog !== 'function') return;
  const g = gSel.value;
  const items = getPrepaidCatalog().filter(c => c.group === g).map(c => c.item);
  const targetI = (preserveItem && items.includes(preserveItem))
    ? preserveItem
    : (items.includes(iSel.value) ? iSel.value : (items[0] || ''));
  iSel.innerHTML = items.map(it => `<option value="${it}">${it}</option>`).join('');
  if (targetI) iSel.value = targetI;
  updateExpBenefitAndPreview();
}

function setExpVoucherChargeUI(isOn, autoSyncTax = true, skipPreview = false) {
  const ptEl = document.getElementById('expPayType');
  const pt = ptEl ? ptEl.value : '';
  const canCharge = pt !== '상품권/선불' && pt !== '포인트';
  expVoucherCharge = canCharge ? !!isOn : false;

  const btn = document.getElementById('expVoucherChargeBtn');
  if (btn) {
    btn.style.display = canCharge ? '' : 'none';
    setColorToggleBtn(btn, expVoucherCharge, '충전', '충전');
  }
  const box = document.getElementById('expVoucherChargeBox');
  if (box) {
    box.style.display = expVoucherCharge ? '' : 'none';
    if (expVoucherCharge) refreshExpVoucherTargetDropdowns();
  }
  if (expVoucherCharge && autoSyncTax) {
    expIncludeTax = false;
    const tBtn = document.getElementById('expTaxBtn');
    if (tBtn) setColorToggleBtn(tBtn, false, '연말', '연말');
  }
  if (!skipPreview) updateExpBenefitAndPreview();
}

function recalcKrwFromForeign() {
  if (!expOverseas) return;
  const fInp = document.getElementById('expForeignAmtInput');
  const rInp = document.getElementById('expFxRateInput');
  const fAmt = fInp ? (parseNum(fInp.value) || 0) : 0;
  const fxRate = rInp ? (parseNum(rInp.value) || 0) : 0;
  if (fxRate > 0) {
    try { localStorage.setItem(LAST_FX_RATE_KEY, String(fxRate)); } catch (e) {}
  }
  if (fAmt > 0 && fxRate > 0) {
    const krw = Math.round(fAmt * fxRate);
    setCommaVal('expAmountInput', krw, false);
    updateExpInstallmentLock();
  }
  updateExpBenefitAndPreview();
}

function setExpOverseasUI(isOn, autoSync = true) {
  const prevOn = expOverseas;
  expOverseas = !!isOn;
  const btn = document.getElementById('expOverseasBtn');
  if (btn) {
    setColorToggleBtn(btn, expOverseas, '해외', '해외');
    btn.title = expOverseas ? '해외결제 적용 중 (외화·환율 입력, 연말정산 자동제외)' : '국내결제 (클릭 시 해외결제 전환)';
  }
  const fxRow = document.getElementById('expFxSplitRow');
  const quickRow = document.getElementById('expQuickAmtRow');
  const amtLbl = document.getElementById('expAmountLabel');
  if (fxRow) fxRow.style.display = expOverseas ? 'grid' : 'none';
  if (quickRow) quickRow.style.display = expOverseas ? 'none' : '';
  if (amtLbl) amtLbl.textContent = expOverseas ? '원화 환산 (원)' : '금액 (원)';

  if (expOverseas) {
    const rInp = document.getElementById('expFxRateInput');
    if (rInp && !String(rInp.value || '').trim()) {
      let cachedRate = 1400;
      try {
        const saved = Number(localStorage.getItem(LAST_FX_RATE_KEY));
        if (saved > 0) cachedRate = saved;
      } catch (e) {}
      setCommaVal(rInp, cachedRate, true);
    }
    if (autoSync && !prevOn) {
      expTaxBeforeOverseas = expIncludeTax;
      expIncludeTax = false;
      const tBtn = document.getElementById('expTaxBtn');
      if (tBtn) {
        setColorToggleBtn(tBtn, false, '연말', '연말');
        tBtn.title = '해외결제 자동제외';
      }
      if (expTradMarket) {
        expTradMarket = false;
        const mBtn = document.getElementById('expTradMarketBtn');
        if (mBtn) setColorToggleBtn(mBtn, false, '전통', '전통');
      }
    }
  } else {
    if (autoSync && prevOn) {
      const fInp = document.getElementById('expForeignAmtInput');
      if (fInp) fInp.value = '';
      expIncludeTax = expTaxBeforeOverseas !== false;
      const tBtn = document.getElementById('expTaxBtn');
      if (tBtn) {
        setColorToggleBtn(tBtn, expIncludeTax, '연말', '연말');
        tBtn.title = expIncludeTax ? '연말정산 소득공제 포함' : '연말정산 소득공제 제외';
      }
    }
  }

  if (autoSync) {
    syncExpPerfAutoFromCard(false);
  } else {
    updateExpBenefitAndPreview();
  }
}

function updateExpInstallmentLock() {
  const pt = document.getElementById('expPayType').value;
  const amt = parseNum(document.getElementById('expAmountInput').value) || 0;
  const canInstallment = (pt === '신용카드') && (amt >= 50000);
  let instVal = Number(document.getElementById('expInstVal').value) || 1;
  if (!canInstallment) instVal = 1;
  document.getElementById('expInstVal').value = instVal;

  const disp = document.getElementById('expInstDisplay');
  disp.classList.toggle('disabled', !canInstallment);
  disp.textContent = instVal <= 1 ? '일시불' : `${instVal}개월`;

  const enableFree = canInstallment && instVal > 1;
  setExpInterestFreeUI(expInterestFree, enableFree);
  setExpSyncBalUI(expSyncAccountBalance, true);
  setExpVoucherChargeUI(expVoucherCharge, false, true);
}

function setExpBenefitMode(isAuto) {
  expBenefitAuto = isAuto;
  const btn = document.getElementById('expBenefitAutoBtn');
  const inp = document.getElementById('expBenefitInput');
  btn.textContent = isAuto ? '자동' : '수동';
  btn.classList.toggle('on', isAuto);
  btn.classList.toggle('manual', !isAuto);
  btn.classList.remove('off');
  inp.readOnly = isAuto;
  if (!isAuto) inp.focus();
  updateExpBenefitAndPreview();
}


/* ---- Pure Card Benefit Calculator for Batch/Subscription Entry (v37.43) ---- */
function computeExpenseBenefitForTx(txDraft, extraPendingTxs = null) {
  const payType = txDraft.payType || '';
  const payInst = txDraft.payInst || '';
  const payProd = txDraft.payProd || '';
  const isCardPay = payType === '신용카드' || payType === '체크카드';
  const netAmt = Math.max(0, Math.round(Number(txDraft.netAmount ?? txDraft.amount) || 0));
  const dateIso = txDraft.date || getTodayISO();
  const [dy, dm] = dateIso.split('-').map(Number);
  const targetYM = dateIso.slice(0, 7);
  const isOverseas = !!txDraft.isOverseas;
  const matchedPerfExcl = isCardPay
    ? findCardPerfExclusionMatch(payType, payInst, payProd, txDraft.cat1, txDraft.cat2, txDraft.cat3, isOverseas)
    : null;
  const includePerf = txDraft.includePerf !== undefined ? !!txDraft.includePerf : !matchedPerfExcl;

  if (!isCardPay || netAmt <= 0) {
    return { benefit: 0, rate: 0, benefitType: 'discount', label: '', includePerf: isCardPay ? includePerf : true, matchedPerfExcl, cappedNote: '' };
  }

  const prodObj = getPayProdsByTypeAndInst(payType, payInst).find(p => p.name === payProd);
  const tierStatus = resolveCardTierStatus(prodObj, dy || state.currentYear, dm || state.currentMonth, null);
  const matchedSvc = findMatchingCardService(payType, payInst, payProd, txDraft.cat1, txDraft.cat2, txDraft.cat3, dateIso, null, isOverseas);
  const bType = matchedSvc ? matchedSvc.benefitType : (prodObj && prodObj.benefitType === 'point' ? 'point' : 'discount');
  const isFixedMode = !!(matchedSvc && matchedSvc.calcMode === 'fixed');
  const rate = tierStatus.missed ? 0 : (matchedSvc ? (Number(matchedSvc.rate) || 0) : getProductBenefitRate(payType, payInst, payProd, txDraft.cat1, txDraft.cat2, txDraft.cat3));

  const rawBen = tierStatus.missed
    ? 0
    : (isFixedMode
      ? Math.min(netAmt, Number(matchedSvc.fixedAmount) || 0)
      : Math.round(netAmt * (rate / 100)));

  const perTxLimit = (matchedSvc && Number(matchedSvc.perTxLimit) > 0) ? Number(matchedSvc.perTxLimit) : 0;
  const dailyCountLimit = (matchedSvc && Number(matchedSvc.dailyCountLimit) > 0) ? Number(matchedSvc.dailyCountLimit) : 0;
  const monthlyCountLimit = (matchedSvc && Number(matchedSvc.monthlyCountLimit) > 0) ? Number(matchedSvc.monthlyCountLimit) : 0;
  const svcMonthLimit = (matchedSvc && Number(matchedSvc.svcMonthLimit) > 0) ? Number(matchedSvc.svcMonthLimit) : 0;
  const cardTotalLimit = Number(tierStatus.cardTotalLimit) || 0;

  let svcUsed = 0, cardUsed = 0, usedTodayCount = 0, usedMonthCount = 0;
  if (!tierStatus.missed && (svcMonthLimit > 0 || cardTotalLimit > 0 || dailyCountLimit > 0 || monthlyCountLimit > 0)) {
    const pool = extraPendingTxs && extraPendingTxs.length
      ? (state.expenseTransactions || []).concat(extraPendingTxs)
      : (state.expenseTransactions || []);
    pool.forEach(tx => {
      if (!tx || (txDraft.excludeTxId && tx.id === txDraft.excludeTxId)) return;
      if (!(tx.date || '').startsWith(targetYM)) return;
      if (tx.payType !== payType || tx.payInst !== payInst || tx.payProd !== payProd) return;
      const b = Number(tx.benefit) || 0;
      if (b <= 0) return;
      const tm = findMatchingCardService(tx.payType, tx.payInst, tx.payProd, tx.cat1, tx.cat2, tx.cat3, tx.date, null, !!tx.isOverseas);
      if (!(tm && tm.calcMode === 'fixed')) {
        cardUsed += b;
      }
      if (matchedSvc && matchedSvc.bc && tm && tm.bc) {
        const sameSvc = (tm.bc.id && matchedSvc.bc.id) ? (tm.bc.id === matchedSvc.bc.id) : (tm.bc.name === matchedSvc.bc.name);
        if (sameSvc) {
          svcUsed += b;
          if (tm.matchedArea === matchedSvc.matchedArea) {
            if (monthlyCountLimit > 0) usedMonthCount++;
            if (dailyCountLimit > 0 && tx.date === dateIso) usedTodayCount++;
          }
        }
      }
    });
  }

  let ben = rawBen;
  let cappedNote = '';
  const exemptCardTotalLimit = isFixedMode;
  if (tierStatus.missed) {
    ben = 0;
    cappedNote = `${tierStatus.basisLabel || '전월실적'} 미달`;
  } else if (dailyCountLimit > 0 && usedTodayCount >= dailyCountLimit) {
    ben = 0;
    cappedNote = `일 ${dailyCountLimit}회 초과`;
  } else if (monthlyCountLimit > 0 && usedMonthCount >= monthlyCountLimit) {
    ben = 0;
    cappedNote = `월 ${monthlyCountLimit}회 초과`;
  } else {
    if (perTxLimit > 0 && ben > perTxLimit) { ben = perTxLimit; cappedNote = '1회한도'; }
    const remSvc = svcMonthLimit > 0 ? Math.max(0, svcMonthLimit - svcUsed) : Infinity;
    if (svcMonthLimit > 0 && ben > remSvc) { ben = remSvc; cappedNote = '월한도'; }
    const remCard = (!exemptCardTotalLimit && cardTotalLimit > 0) ? Math.max(0, cardTotalLimit - cardUsed) : Infinity;
    if (!exemptCardTotalLimit && cardTotalLimit > 0 && ben > remCard) { ben = remCard; cappedNote = '통합한도'; }
  }

  return {
    benefit: Math.max(0, Math.round(ben)),
    rate: netAmt > 0 ? (Math.max(0, Math.round(ben)) / netAmt) * 100 : rate,
    benefitType: bType,
    label: (matchedSvc && matchedSvc.bc && matchedSvc.bc.name) || '',
    includePerf,
    matchedPerfExcl,
    cappedNote
  };
}

function updateExpBenefitAndPreview() {
  const amt = parseNum(document.getElementById('expAmountInput').value) || 0;
  const discAmt = expDiscountActive ? (parseNum(document.getElementById('expDiscountInput').value) || 0) : 0;
  const netAmt = Math.max(0, amt - discAmt);

  const pt = document.getElementById('expPayType').value;
  const inst = document.getElementById('expPayInst').value;
  const prod = document.getElementById('expPayProd').value;
  const c1 = document.getElementById('expCat1').value;
  const c2 = document.getElementById('expCat2').value;
  const c3 = document.getElementById('expCat3').value;
  const curDateIso = document.getElementById('expDateVal').value || getTodayISO();
  const [dy, dm] = curDateIso.split('-').map(Number);

  const prodObj = getPayProdsByTypeAndInst(pt, inst).find(p => p.name === prod);
  const overridePerfAmt = null;
  const tierStatus = resolveCardTierStatus(prodObj, dy || state.currentYear, dm || state.currentMonth, overridePerfAmt);
  const matchedSvc = findMatchingCardService(pt, inst, prod, c1, c2, c3, curDateIso, overridePerfAmt, expOverseas);
  const bType = matchedSvc ? matchedSvc.benefitType : (prodObj && prodObj.benefitType === 'point' ? 'point' : 'discount');
  const bTypeLabel = bType === 'point' ? '적립' : '할인';
  const isFixedMode = !!(matchedSvc && matchedSvc.calcMode === 'fixed');
  const rate = tierStatus.missed ? 0 : (matchedSvc ? (Number(matchedSvc.rate) || 0) : getProductBenefitRate(pt, inst, prod, c1, c2, c3));

  const rawBen = tierStatus.missed
    ? 0
    : (isFixedMode
      ? (netAmt > 0 ? Math.min(netAmt, Number(matchedSvc.fixedAmount) || 0) : 0)
      : Math.round(netAmt * (rate / 100)));

  const perTxLimit = (matchedSvc && Number(matchedSvc.perTxLimit) > 0) ? Number(matchedSvc.perTxLimit) : 0;
  const dailyCountLimit = (matchedSvc && Number(matchedSvc.dailyCountLimit) > 0) ? Number(matchedSvc.dailyCountLimit) : 0;
  const monthlyCountLimit = (matchedSvc && Number(matchedSvc.monthlyCountLimit) > 0) ? Number(matchedSvc.monthlyCountLimit) : 0;
  const svcMonthLimit = (matchedSvc && Number(matchedSvc.svcMonthLimit) > 0) ? Number(matchedSvc.svcMonthLimit) : 0;
  const cardTotalLimit = Number(tierStatus.cardTotalLimit) || 0;

  const usedTodayCount = (!tierStatus.missed && dailyCountLimit > 0)
    ? countCardDailyBenefitUsage(curDateIso, pt, inst, prod, matchedSvc, editingExpTxId)
    : 0;
  const isDailyCountExceeded = !tierStatus.missed && dailyCountLimit > 0 && usedTodayCount >= dailyCountLimit;

  const usedMonthCount = (!tierStatus.missed && monthlyCountLimit > 0)
    ? countCardMonthlyBenefitUsage(curDateIso, pt, inst, prod, matchedSvc, editingExpTxId)
    : 0;
  const isMonthlyCountExceeded = !tierStatus.missed && monthlyCountLimit > 0 && usedMonthCount >= monthlyCountLimit;

  const monthUsed = (!tierStatus.missed && (svcMonthLimit > 0 || cardTotalLimit > 0))
    ? getMonthlyCardBenefitUsed(curDateIso, pt, inst, prod, matchedSvc, editingExpTxId)
    : { svcUsed: 0, cardUsed: 0 };

  const exemptCardTotalLimit = isFixedMode;
  const remSvcLimit = svcMonthLimit > 0 ? Math.max(0, svcMonthLimit - monthUsed.svcUsed) : Infinity;
  const remCardLimit = (!exemptCardTotalLimit && cardTotalLimit > 0) ? Math.max(0, cardTotalLimit - monthUsed.cardUsed) : Infinity;

  let computedBen = rawBen;
  let isPerTxCapped = false;
  let isSvcMonthCapped = false;
  let isCardTotalCapped = false;

  if (tierStatus.missed || isDailyCountExceeded || isMonthlyCountExceeded) {
    computedBen = 0;
  } else {
    if (perTxLimit > 0 && computedBen > perTxLimit) {
      computedBen = perTxLimit;
      isPerTxCapped = true;
    }
    if (svcMonthLimit > 0 && computedBen > remSvcLimit) {
      computedBen = remSvcLimit;
      isSvcMonthCapped = true;
    }
    if (!exemptCardTotalLimit && cardTotalLimit > 0 && computedBen > remCardLimit) {
      computedBen = remCardLimit;
      isCardTotalCapped = true;
    }
  }

  const benInp = document.getElementById('expBenefitInput');
  if (expBenefitAuto) {
    setCommaVal(benInp, Math.max(0, computedBen), false);
  }
  const benAmt = parseNum(benInp.value);
  const effRate = netAmt > 0 ? (benAmt / netAmt) * 100 : rate;
  const svcShort = matchedSvc && matchedSvc.bc ? ` · ${matchedSvc.bc.name}` : '';

  let capLabelNote = '';
  if (tierStatus.missed) capLabelNote = ` · ${tierStatus.basisLabel || '전월실적'} 미달`;
  else if (isDailyCountExceeded) capLabelNote = ` · 일 ${usedTodayCount}/${dailyCountLimit}회 초과`;
  else if (isMonthlyCountExceeded) capLabelNote = ` · 월 ${usedMonthCount}/${monthlyCountLimit}회 초과`;
  else if (isCardTotalCapped) capLabelNote = ' · 통합한도';
  else if (isSvcMonthCapped) capLabelNote = ' · 월한도';
  else if (isPerTxCapped) capLabelNote = ' · 1회한도';
  else if (!tierStatus.isNoPerf && tierStatus.passedStep > 0) capLabelNote = ` · ${tierStatus.passedStep}단계`;

  const metricPart = tierStatus.missed
    ? '0원'
    : (isFixedMode ? `정액 ${fmtNum(matchedSvc.fixedAmount)}원` : `${effRate.toFixed(1)}%`);
  document.getElementById('expBenefitLabel').textContent = `${bTypeLabel} 혜택 (${metricPart}${capLabelNote}${svcShort})`;

  const isCardPay = pt === '신용카드' || pt === '체크카드';
  const isCheckCard = pt === '체크카드';
  const instMonths = Number(document.getElementById('expInstVal').value) || 1;
  const monthlyPart = instMonths > 1 ? ` · 월 ${fmtNum(Math.round(netAmt / instMonths))}원 (${instMonths}개월${expInterestFree ? ' 무이자' : ''})` : '';
  const matchedPerfExcl = isCardPay ? findCardPerfExclusionMatch(pt, inst, prod, c1, c2, c3, expOverseas) : null;
  let nonCardBalTxt = '즉시결제';
  if (isCheckCard) {
    const linkedChk = typeof getCheckCardLinkedAccount === 'function' ? getCheckCardLinkedAccount(inst, prod) : null;
    if (linkedChk && typeof getLiveCashBalanceForAccount === 'function') {
      const liveChk = getLiveCashBalanceForAccount(linkedChk.bank, linkedChk.account);
      if (liveChk) {
        const nextChk = liveChk.balance - netAmt;
        nonCardBalTxt = `체크연동 ${linkedChk.bank} ${linkedChk.account} ${fmtNum(liveChk.balance)}원 → <strong style="color:${nextChk < 0 ? 'var(--col-expense)' : 'var(--col-teal)'};">${fmtNum(nextChk)}원</strong>`;
      } else {
        nonCardBalTxt = `체크연동 ${linkedChk.bank} ${linkedChk.account} (기준점 미설정)`;
      }
    } else {
      nonCardBalTxt = '체크카드 · 연결계좌 미지정(설정에서 연결)';
    }
  } else if (!isCardPay) {
    if (!expSyncAccountBalance) {
      nonCardBalTxt = '즉시결제 · 잔고미연동';
    } else if (pt === '외화계좌' && typeof getLiveFxWallet === 'function') {
      const liveFx = getLiveFxWallet(inst, prod);
      const fAmtNow = parseNum(document.getElementById('expForeignAmtInput') && document.getElementById('expForeignAmtInput').value) || 0;
      if (liveFx) {
        const nextFx = liveFx.foreignQty - fAmtNow;
        const curDisp = formatFxAmount(liveFx.currency, liveFx.foreignQty);
        const nxtDisp = formatFxAmount(liveFx.currency, nextFx);
        const avgDisp = formatFxRateDisplay(liveFx.currency, liveFx.avgRatePerUnit);
        nonCardBalTxt = `외화 잔고 ${curDisp} → <strong style="color:${nextFx < 0 ? 'var(--col-expense)' : '#0891b2'};">${nxtDisp}</strong> (평균 ${avgDisp})`;
      } else {
        nonCardBalTxt = '외화계좌 연동 (잔액 미등록)';
      }
    } else if ((pt === '상품권/선불' || pt === '포인트') && typeof getLivePrepaidBalance === 'function') {
      const livePP = getLivePrepaidBalance(inst, prod);
      const u = pt === '포인트' ? 'P' : '원';
      if (livePP) {
        const nextBal = livePP.balance - netAmt;
        nonCardBalTxt = `${pt} 잔고 ${fmtNum(livePP.balance)}${u} → <strong style="color:${nextBal < 0 ? 'var(--col-expense)' : (pt === '포인트' ? 'var(--col-purple)' : 'var(--col-teal)')};">${fmtNum(nextBal)}${u}</strong>`;
      } else {
        nonCardBalTxt = `${pt} 잔고 연동 (기준점 미설정)`;
      }
    } else if (typeof getLiveCashBalanceForAccount === 'function') {
      const liveBal = getLiveCashBalanceForAccount(inst, prod);
      if (liveBal) {
        const nextBal = liveBal.balance - netAmt;
        nonCardBalTxt = `잔고 ${fmtNum(liveBal.balance)}원 → <strong style="color:${nextBal < 0 ? 'var(--col-expense)' : 'var(--col-teal)'};">${fmtNum(nextBal)}원</strong>`;
      } else {
        nonCardBalTxt = '즉시결제 · 통장잔고 연동(기준점 미설정)';
      }
    }
  }
  const cardPerfStatusTxt = expIncludePerf
    ? (matchedPerfExcl ? '실적포함(수동)' : '실적포함')
    : (matchedPerfExcl ? `<span style="color:var(--col-debt); font-weight:800;">실적제외(${matchedPerfExcl})</span>` : '실적제외');
  const perfTxt = !isCardPay
    ? nonCardBalTxt
    : (isCheckCard ? `${nonCardBalTxt} · ${cardPerfStatusTxt}` : cardPerfStatusTxt);

  const previewNotes = [];
  if (!isCardPay) {
    // 현금 · 계좌이체는 카드 실적 구간 안내 생략
  } else if (tierStatus.missed) {
    previewNotes.push(`<span style="color:var(--col-expense); font-weight:800;">(${tierStatus.label} → 0원)</span>`);
  } else {
    if (tierStatus.isNoPerf && prodObj) previewNotes.push(`(무실적 카드)`);
    else if (tierStatus.passedStep > 0) previewNotes.push(`(${tierStatus.label})`);
    if (isFixedMode) previewNotes.push(`(정액 ${fmtNum(matchedSvc.fixedAmount)}원${cardTotalLimit > 0 ? ' · 통합한도 제외' : ''})`);
    if (perTxLimit > 0) {
      previewNotes.push(isPerTxCapped
        ? `<span style="color:var(--col-expense); font-weight:800;">(1회 한도 ${fmtNum(perTxLimit)}원)</span>`
        : `(1회 ${fmtNum(perTxLimit)}원)`);
    }
    if (dailyCountLimit > 0) {
      previewNotes.push(isDailyCountExceeded
        ? `<span style="color:var(--col-expense); font-weight:800;">(일 ${dailyCountLimit}회 초과 · 당일 ${usedTodayCount}회)</span>`
        : `(일 ${usedTodayCount + (netAmt > 0 && benAmt > 0 ? 1 : 0)}/${dailyCountLimit}회)`);
    }
    if (monthlyCountLimit > 0) {
      previewNotes.push(isMonthlyCountExceeded
        ? `<span style="color:var(--col-expense); font-weight:800;">(월 ${monthlyCountLimit}회 초과 · 당월 ${usedMonthCount}회)</span>`
        : `(월 ${usedMonthCount + (netAmt > 0 && benAmt > 0 ? 1 : 0)}/${monthlyCountLimit}회)`);
    }
    if (isSvcMonthCapped) {
      previewNotes.push(`<span style="color:var(--col-expense); font-weight:800;">(월 잔여한도 ${fmtNum(remSvcLimit)}원 적용)</span>`);
    }
    if (isCardTotalCapped) {
      previewNotes.push(`<span style="color:var(--col-expense); font-weight:800;">(카드 통합잔여 ${fmtNum(remCardLimit)}원 적용)</span>`);
    }
  }

  const mutedBen = tierStatus.missed || isDailyCountExceeded || isMonthlyCountExceeded || (expBenefitAuto && benAmt === 0 && (isSvcMonthCapped || isCardTotalCapped));

  let taxBadgeHtml = '';
  if (typeof classifyExpenseForYearEndTax === 'function') {
    const refSal = Number(state.annualSalaryOverride) > 0 ? Number(state.annualSalaryOverride) : 60000000;
    const taxRes = classifyExpenseForYearEndTax({
      cat1: document.getElementById('expCat1').value,
      cat2: document.getElementById('expCat2').value,
      cat3: document.getElementById('expCat3').value,
      payType: document.getElementById('expPayType').value,
      payInst: document.getElementById('expPayInst').value,
      payProd: document.getElementById('expPayProd').value,
      includeTax: expIncludeTax,
      isTradMarket: expTradMarket,
      isVoucherCharge: expVoucherCharge,
      isOverseas: expOverseas,
      memo: (document.getElementById('expMemoInput') && document.getElementById('expMemoInput').value) || ''
    }, refSal);
    taxBadgeHtml = ' · 연말정산:' + taxRes.badges.map(b => `<span class="exp-tax-badge-mini" style="background:${b.color};">${b.text}</span>`).join('');
  }
  const fAmtPrev = expOverseas ? (parseNum(document.getElementById('expForeignAmtInput') && document.getElementById('expForeignAmtInput').value) || 0) : 0;
  const fxRatePrev = expOverseas ? (parseNum(document.getElementById('expFxRateInput') && document.getElementById('expFxRateInput').value) || 0) : 0;
  const fxNote = expOverseas
    ? (fAmtPrev > 0 && fxRatePrev > 0 ? ` <span class="overseas-pill">해외 ${fAmtPrev.toLocaleString('ko-KR', { maximumFractionDigits: 2 })} × ${fxRatePrev.toLocaleString('ko-KR', { maximumFractionDigits: 2 })}</span>` : ` <span class="overseas-pill">해외</span>`)
    : '';
  let voucherChargePreviewHtml = '';
  if (expVoucherCharge) {
    const vg = (document.getElementById('expVoucherGroupSel') && document.getElementById('expVoucherGroupSel').value) || '';
    const vi = (document.getElementById('expVoucherItemSel') && document.getElementById('expVoucherItemSel').value) || '';
    const rawFace = parseNum(document.getElementById('expVoucherFaceInput') && document.getElementById('expVoucherFaceInput').value);
    const faceAmt = rawFace > 0 ? rawFace : netAmt;
    const gainAmt = faceAmt - netAmt;
    const gPill = document.getElementById('expVoucherGainPill');
    if (gPill) {
      gPill.textContent = gainAmt !== 0 ? `할인차익 ${gainAmt > 0 ? '+' : '-'}${fmtNum(Math.abs(gainAmt))}원` : '할인차익 0원';
      gPill.style.color = gainAmt > 0 ? 'var(--col-income)' : (gainAmt < 0 ? 'var(--col-expense)' : 'var(--col-teal)');
    }
    const livePP = (vg && vi && typeof getLivePrepaidBalance === 'function') ? getLivePrepaidBalance(vg, vi) : null;
    const balTxt = livePP ? ` (${fmtNum(livePP.balance)} → ${fmtNum(livePP.balance + faceAmt)}원)` : '';
    voucherChargePreviewHtml = ` · <strong style="color:var(--col-purple);">[지출 0원] ${vg} › ${vi} +${fmtNum(faceAmt)}원${balTxt}</strong>`;
  }
  const onnuriBox = document.getElementById('expOnnuriNoticeBox');
  if (onnuriBox) {
    const oCtx = resolveActiveOnnuriPayContext();
    if (oCtx.eligible) {
      const liveO = typeof getLivePrepaidBalance === 'function' ? getLivePrepaidBalance(oCtx.group, oCtx.item) : null;
      const curB = liveO ? liveO.balance : 0;
      const nxtB = curB - netAmt;
      onnuriBox.style.display = 'flex';
      if (oCtx.active) {
        onnuriBox.style.borderColor = 'rgba(13,148,136,0.45)';
        onnuriBox.style.background = 'rgba(13,148,136,0.08)';
        onnuriBox.innerHTML = `
          <span>🎫 <strong style="color:var(--col-teal);">${oCtx.group} › ${oCtx.item}</strong> 잔고에서 차감됩니다${liveO ? ` (${fmtNum(curB)} → <strong style="color:${nxtB < 0 ? 'var(--col-expense)' : 'var(--col-teal)'};">${fmtNum(nxtB)}원</strong>)` : ''} · 카드청구 제외 / 실적·혜택 유지</span>
          <button type="button" class="btn-mini" id="expOnnuriToggleBtn">카드청구로 변경</button>
        `;
      } else {
        onnuriBox.style.borderColor = 'var(--border)';
        onnuriBox.style.background = 'var(--surface-2)';
        onnuriBox.innerHTML = `
          <span style="color:var(--text-muted);">💳 일반 카드 청구로 전환됨 (온누리 미가맹점 / 잔액부족 예외)</span>
          <button type="button" class="btn-mini accent" id="expOnnuriToggleBtn">온누리 차감으로 복원</button>
        `;
      }
      const oBtn = document.getElementById('expOnnuriToggleBtn');
      if (oBtn) {
        oBtn.addEventListener('click', () => {
          expOnnuriForceCard = !expOnnuriForceCard;
          updateExpBenefitAndPreview();
        });
      }
    } else {
      onnuriBox.style.display = 'none';
      onnuriBox.innerHTML = '';
    }
  }

  const appliedBillDisc = (bType !== 'point' && !mutedBen && benAmt > 0) ? Math.min(netAmt, benAmt) : 0;
  const effPayAmt = Math.max(0, netAmt - appliedBillDisc);
  const discDetails = [];
  if (discAmt > 0) discDetails.push(`추가할인 -${fmtNum(discAmt)}원`);
  if (appliedBillDisc > 0) discDetails.push(`승인 ${fmtNum(netAmt)}원 · 청구할인 -${fmtNum(appliedBillDisc)}원`);
  const discDetailStr = discDetails.length ? ` <span style="font-size:11px; color:var(--text-muted);">(${discDetails.join(' · ')})</span>` : '';

  document.getElementById('expPreviewBox').innerHTML = `
    <span>실결제금액: <strong style="color:${effPayAmt === 0 && appliedBillDisc > 0 ? 'var(--col-income)' : 'var(--col-expense)'};">${fmtNum(effPayAmt)}원</strong>${fxNote}${discDetailStr}${monthlyPart}${voucherChargePreviewHtml}</span>
    <span>${bTypeLabel} 혜택: <strong style="color:${mutedBen ? 'var(--text-muted)' : (bType === 'point' ? 'var(--col-purple)' : 'var(--col-asset)')};">+${fmtNum(benAmt)}원</strong> ${previewNotes.join(' ')} · ${perfTxt}${taxBadgeHtml}</span>
  `;
  if (typeof renderExpCardRecommendations === 'function') {
    renderExpCardRecommendations({
      dateIso: curDateIso,
      cat1: c1,
      cat2: c2,
      cat3: c3,
      netAmt,
      isOverseas: expOverseas,
      curPayType: pt,
      curPayInst: inst,
      curPayProd: prod,
      excludeTxId: editingExpTxId
    });
  }
}

/* ================= SMART CARD RECOMMENDATION ENGINE (v36.84) =================
   Recommends Top 2 credit/check cards in real time based on:
   (1) Maximum immediate discount/point benefit (after prev-month tier, per-tx, daily & monthly caps)
   (2) Optimal current-month performance tier allocation (excluding perfExcludedCats)
*/
function isCardIncludedInRecommend(prod, instName = '', cardType = '신용카드', refDateIso = null) {
  if (!prod) return false;
  if (prod.excludeFromRecommend === true) return false;
  if (prod.excludeFromRecommend === false) return true;
  // Auto default for untouched legacy cards: ON if card has benefit rules, perf tiers, or recent usage (cur/prev month)
  if (Array.isArray(prod.benefitCategories) && prod.benefitCategories.length > 0) return true;
  if (Array.isArray(prod.perfTiers) && prod.perfTiers.length > 0) return true;
  const effIso = refDateIso || getTodayISO();
  const [y, m] = effIso.split('-').map(Number);
  if (y && m) {
    const curYM = ymKey(y, m);
    const prev = getPrevYM(y, m, 1);
    const prevYM = ymKey(prev.y, prev.m);
    if ((prod.history && ((Number(prod.history[curYM]) || 0) > 0 || (Number(prod.history[prevYM]) || 0) > 0))) return true;
    if ((prod.perfHistory && ((Number(prod.perfHistory[curYM]) || 0) > 0 || (Number(prod.perfHistory[prevYM]) || 0) > 0))) return true;
    if (instName && (state.expenseTransactions || []).some(tx =>
      tx && tx.payInst === instName && tx.payProd === prod.name &&
      ((tx.date || '').startsWith(curYM) || (tx.date || '').startsWith(prevYM))
    )) return true;
  }
  return false;
}

function computeCardRecommendations(ctx) {
  const { dateIso, cat1, cat2, cat3, netAmt, isOverseas, excludeTxId } = ctx;
  const effDate = dateIso || getTodayISO();
  const [dy, dm, dd] = effDate.split('-').map(Number);
  const targetY = dy || state.currentYear;
  const targetM = dm || state.currentMonth;
  const targetYM = ymKey(targetY, targetM);
  const daysInMonth = new Date(targetY, targetM, 0).getDate() || 30;
  const dayOfMonth = Math.max(1, Math.min(daysInMonth, dd || new Date().getDate()));
  const remainingDays = Math.max(0, daysInMonth - dayOfMonth);
  const monthProgressPct = Math.round((dayOfMonth / daysInMonth) * 100);
  const monthPhase = dayOfMonth >= 21 ? 'late' : (dayOfMonth >= 11 ? 'mid' : 'early');

  // Single-pass index of current-month transactions per card (fast even for 10,000+ rows)
  const monthTxsByCard = new Map();
  let editingTx = null;
  (state.expenseTransactions || []).forEach(tx => {
    if (!tx) return;
    if (excludeTxId && tx.id === excludeTxId) {
      editingTx = tx;
      return;
    }
    if (tx.payType !== '신용카드' && tx.payType !== '체크카드') return;
    if (!(tx.date || '').startsWith(targetYM)) return;
    const k = `${tx.payType}|${tx.payInst}|${tx.payProd}`;
    if (!monthTxsByCard.has(k)) monthTxsByCard.set(k, []);
    monthTxsByCard.get(k).push(tx);
  });

  const editingPerfOffsetByCard = new Map();
  if (editingTx && (editingTx.payType === '신용카드' || editingTx.payType === '체크카드') && editingTx.includePerf !== false) {
    const effEd = typeof getExpenseMonthlyEffects === 'function' ? getExpenseMonthlyEffects(editingTx) : null;
    if (effEd) {
      const k = `${editingTx.payType}|${editingTx.payInst}|${editingTx.payProd}`;
      const perfAmt = Number((effEd.perfByYM && effEd.perfByYM[targetYM]) || 0);
      const billPerfAmt = Number((effEd.billPerfByYM && effEd.billPerfByYM[targetYM]) || 0);
      editingPerfOffsetByCard.set(k, { perfAmt, billPerfAmt });
    }
  }

  const calcAmt = netAmt > 0 ? netAmt : 30000;
  const candidates = [];
  const excludedCards = [];
  let totalCardCount = 0;
  let excludedCardCount = 0;

  (state.paymentHierarchy || []).forEach(inst => {
    (inst.methods || []).forEach(m => {
      if (m.name !== '신용카드' && m.name !== '체크카드') return;
      (m.products || []).forEach(prod => {
        totalCardCount++;
        if (!isCardIncludedInRecommend(prod, inst.name, m.name, effDate)) {
          excludedCardCount++;
          excludedCards.push({
            payType: m.name,
            payInst: inst.name,
            payProd: prod.name,
            cardName: `${inst.name} ${prod.name}`,
            reason: prod.excludeFromRecommend === true ? '추천카드 설정에서 제외됨' : '혜택/실적 미설정(비활성)'
          });
          return;
        }
        const key = `${m.name}|${inst.name}|${prod.name}`;
        const tierStatus = resolveCardTierStatus(prod, targetY, targetM, null);
        const matchedSvc = findMatchingCardService(m.name, inst.name, prod.name, cat1, cat2, cat3, effDate, null, !!isOverseas);
        const bType = matchedSvc ? matchedSvc.benefitType : (prod.benefitType === 'point' ? 'point' : 'discount');
        const bTypeLabel = bType === 'point' ? '적립' : '할인';
        const isFixedMode = !!(matchedSvc && matchedSvc.calcMode === 'fixed');
        const rate = tierStatus.missed ? 0 : (matchedSvc ? (Number(matchedSvc.rate) || 0) : 0);
        const fixedAmt = tierStatus.missed ? 0 : (isFixedMode ? (Number(matchedSvc.fixedAmount) || 0) : 0);

        const cardMonthTxs = monthTxsByCard.get(key) || [];
        let cardUsed = 0;
        let svcUsed = 0;
        let usedTodayCount = 0;
        let usedMonthCount = 0;
        const perTxLimit = (matchedSvc && Number(matchedSvc.perTxLimit) > 0) ? Number(matchedSvc.perTxLimit) : 0;
        const dailyCountLimit = (matchedSvc && Number(matchedSvc.dailyCountLimit) > 0) ? Number(matchedSvc.dailyCountLimit) : 0;
        const monthlyCountLimit = (matchedSvc && Number(matchedSvc.monthlyCountLimit) > 0) ? Number(matchedSvc.monthlyCountLimit) : 0;
        const svcMonthLimit = (matchedSvc && Number(matchedSvc.svcMonthLimit) > 0) ? Number(matchedSvc.svcMonthLimit) : 0;
        const cardTotalLimit = Number(tierStatus.cardTotalLimit) || 0;

        if (!tierStatus.missed && (svcMonthLimit > 0 || cardTotalLimit > 0 || dailyCountLimit > 0 || monthlyCountLimit > 0)) {
          cardMonthTxs.forEach(tx => {
            const b = Number(tx.benefit) || 0;
            if (b <= 0) return;
            const tm = findMatchingCardService(tx.payType, tx.payInst, tx.payProd, tx.cat1, tx.cat2, tx.cat3, tx.date, null, !!tx.isOverseas);
            if (!(tm && tm.calcMode === 'fixed')) {
              cardUsed += b;
            }
            if (matchedSvc && matchedSvc.bc && tm && tm.bc) {
              const sameSvc = (tm.bc.id && matchedSvc.bc.id) ? (tm.bc.id === matchedSvc.bc.id) : (tm.bc.name === matchedSvc.bc.name);
              if (sameSvc) {
                svcUsed += b;
                if (tm.matchedArea === matchedSvc.matchedArea) {
                  if (monthlyCountLimit > 0) usedMonthCount++;
                  if (dailyCountLimit > 0 && tx.date === effDate) usedTodayCount++;
                }
              }
            }
          });
        }

        const exemptCardTotalLimit = isFixedMode;
        const isDailyExceeded = !tierStatus.missed && dailyCountLimit > 0 && usedTodayCount >= dailyCountLimit;
        const isMonthlyExceeded = !tierStatus.missed && monthlyCountLimit > 0 && usedMonthCount >= monthlyCountLimit;
        const remSvcLimit = svcMonthLimit > 0 ? Math.max(0, svcMonthLimit - svcUsed) : Infinity;
        const remCardLimit = (!exemptCardTotalLimit && cardTotalLimit > 0) ? Math.max(0, cardTotalLimit - cardUsed) : Infinity;

        const evalBenFor = (amtVal) => {
          if (tierStatus.missed || isDailyExceeded || isMonthlyExceeded || !matchedSvc) return 0;
          let raw = isFixedMode ? (amtVal > 0 ? Math.min(amtVal, fixedAmt) : 0) : Math.round(amtVal * (rate / 100));
          if (perTxLimit > 0 && raw > perTxLimit) raw = perTxLimit;
          if (svcMonthLimit > 0 && raw > remSvcLimit) raw = remSvcLimit;
          if (!exemptCardTotalLimit && cardTotalLimit > 0 && raw > remCardLimit) raw = remCardLimit;
          return Math.max(0, raw);
        };

        const actualBen = netAmt > 0 ? evalBenFor(netAmt) : 0;
        const rankBen = evalBenFor(calcAmt);
        const effRate = calcAmt > 0 ? (rankBen / calcAmt) * 100 : 0;
        const isSpecificMatch = !!(matchedSvc && !matchedSvc.isWildcard);

        let benStatusNote = '';
        if (tierStatus.missed) benStatusNote = '전월실적 미달';
        else if (isDailyExceeded) benStatusNote = `일 ${dailyCountLimit}회 한도초과`;
        else if (isMonthlyExceeded) benStatusNote = `월 ${monthlyCountLimit}회 한도초과`;
        else if (matchedSvc && (remCardLimit <= 0 || remSvcLimit <= 0)) benStatusNote = '월 한도 소진';
        else if (matchedSvc) {
          const capRem = Math.min(remSvcLimit, remCardLimit);
          const mCntTxt = monthlyCountLimit > 0 ? ` · 월 ${usedMonthCount}/${monthlyCountLimit}회` : '';
          benStatusNote = `${matchedSvc.bc.name}${Number.isFinite(capRem) ? ` · 잔여 ${fmtCompact(capRem)}` : ''}${mCntTxt}`;
        }

        // Current month performance allocation analysis (for NEXT month's benefit tier)
        const matchedPerfExcl = findCardPerfExclusionMatch(m.name, inst.name, prod.name, cat1, cat2, cat3, !!isOverseas);
        const countsForPerf = !matchedPerfExcl;
        const isBillBasis = typeof isPrevBillPerfBasis === 'function' && isPrevBillPerfBasis(prod);
        const edOff = editingPerfOffsetByCard.get(key);
        const edSub = edOff ? (isBillBasis ? edOff.billPerfAmt : edOff.perfAmt) : 0;
        const curPerfAmt = Math.max(0, getPerfValue(prod, targetY, targetM) - edSub);
        const posTiers = (Array.isArray(prod.perfTiers) ? prod.perfTiers : [])
          .filter(t => (Number(t.amount) || 0) > 0)
          .slice()
          .sort((a, b) => (Number(a.amount) || 0) - (Number(b.amount) || 0));

        let nextTierIdx = -1;
        let nextTier = null;
        let curMetTier = null;
        for (let i = 0; i < posTiers.length; i++) {
          if (curPerfAmt < Number(posTiers[i].amount)) {
            nextTierIdx = i;
            nextTier = posTiers[i];
            break;
          }
          curMetTier = posTiers[i];
        }
        const tierGap = nextTier ? Math.max(0, Number(nextTier.amount) - curPerfAmt) : 0;
        const willCrossTier = !!(nextTier && countsForPerf && netAmt > 0 && curPerfAmt + netAmt >= Number(nextTier.amount));
        const progressPct = nextTier && Number(nextTier.amount) > 0 ? Math.min(100, (curPerfAmt / Number(nextTier.amount)) * 100) : 100;
        const curMetTotalLimit = Number(curMetTier && curMetTier.totalLimit) || 0;
        const nextTierTotalLimit = Number(nextTier && nextTier.totalLimit) || 0;
        const nextTierLimitGain = nextTier ? Math.max(0, nextTierTotalLimit - curMetTotalLimit) : 0;

        // v37.70: 월말(21일~말일)로 갈수록 실적 구간 채우기 가중치 강화
        const lateMult = monthPhase === 'late' ? 1.45 : (monthPhase === 'mid' ? 1.15 : 1.0);
        let perfScore = 0;
        if (countsForPerf && nextTier && tierGap > 0) {
          let basePerfScore = 0;
          basePerfScore += willCrossTier ? (monthPhase === 'late' ? 160000 : 120000) : 0;
          basePerfScore += curPerfAmt > 0 ? 18000 : 0;
          basePerfScore += nextTierIdx === 0 ? 10000 : 0;
          basePerfScore += Math.round(progressPct * 500);
          basePerfScore += Math.max(0, 35000 - Math.round(tierGap / 20));
          basePerfScore += Math.min(30000, Math.round(nextTierLimitGain * 1.2));
          basePerfScore += Math.round(rankBen * 1.5);
          perfScore = Math.round(basePerfScore * lateMult);
        }

        candidates.push({
          key,
          payType: m.name,
          payInst: inst.name,
          payProd: prod.name,
          bType,
          bTypeLabel,
          isFixedMode,
          exemptCardTotalLimit,
          rate,
          fixedAmt,
          actualBen,
          rankBen,
          effRate,
          isSpecificMatch,
          matchedSvcName: (matchedSvc && matchedSvc.bc && matchedSvc.bc.name) || '',
          benStatusNote,
          remSvcLimit: Number.isFinite(remSvcLimit) ? remSvcLimit : null,
          remCardLimit: Number.isFinite(remCardLimit) ? remCardLimit : null,
          usedMonthCount,
          monthlyCountLimit,
          tierMissed: !!tierStatus.missed,
          tierLabel: tierStatus.label || '',
          isNoPerf: !!tierStatus.isNoPerf,
          cardTotalLimit,
          isBillBasis,
          countsForPerf,
          matchedPerfExcl,
          curPerfAmt,
          curMetTier,
          nextTier,
          nextTierStep: nextTierIdx >= 0 ? nextTierIdx + 1 : 0,
          nextTierLimitGain,
          posTiers: posTiers.map(t => ({ amount: Number(t.amount) || 0, totalLimit: Number(t.totalLimit) || 0 })),
          tierGap,
          willCrossTier,
          progressPct,
          perfScore,
          hasTiers: posTiers.length > 0,
          isAllTiersMet: posTiers.length > 0 && !nextTier
        });
      });
    });
  });

  const picks = [];

  // Pick 1: Maximum Immediate Benefit
  const benSorted = candidates
    .filter(c => c.rankBen > 0)
    .slice()
    .sort((a, b) =>
      (b.rankBen - a.rankBen) ||
      (Number(b.countsForPerf) - Number(a.countsForPerf)) ||
      (b.perfScore - a.perfScore) ||
      (Number(b.isSpecificMatch) - Number(a.isSpecificMatch))
    );

  const maxBenVal = benSorted.length > 0 ? benSorted[0].rankBen : 0;
  const tiedMaxBenCount = maxBenVal > 0 ? benSorted.filter(c => c.rankBen === maxBenVal).length : 0;
  if (benSorted.length > 0) {
    picks.push({
      role: 'benefit',
      roleLabel: tiedMaxBenCount > 1 ? `최대혜택 (동률 ${tiedMaxBenCount}장)` : '최대혜택',
      card: benSorted[0]
    });
  }

  // Pick 2: Optimal Performance Allocation (excluding Pick 1)
  const usedKeys = new Set(picks.map(p => p.card.key));
  const perfSorted = candidates
    .filter(c => !usedKeys.has(c.key) && c.perfScore > 0)
    .slice()
    .sort((a, b) => b.perfScore - a.perfScore);

  if (perfSorted.length > 0) {
    picks.push({ role: 'perf', roleLabel: '실적배분', card: perfSorted[0] });
    usedKeys.add(perfSorted[0].key);
  }

  // Fill up to 2 picks if one role had no eligible candidates
  if (picks.length < 2) {
    const fallbackBen = benSorted.find(c => !usedKeys.has(c.key));
    if (fallbackBen) {
      picks.push({ role: 'benefit_alt', roleLabel: '차선혜택', card: fallbackBen });
      usedKeys.add(fallbackBen.key);
    }
  }
  if (picks.length < 2) {
    const fallbackPerf = perfSorted.find(c => !usedKeys.has(c.key));
    if (fallbackPerf) {
      picks.push({ role: 'perf', roleLabel: '실적배분', card: fallbackPerf });
      usedKeys.add(fallbackPerf.key);
    }
  }

  return {
    picks,
    candidates,
    excludedCards,
    totalCardCount,
    excludedCardCount,
    activeCardCount: candidates.length,
    targetYM,
    dateIso: effDate,
    dayOfMonth,
    daysInMonth,
    remainingDays,
    monthProgressPct,
    monthPhase
  };
}

function renderExpCardRecommendations(ctx) {
  const box = document.getElementById('expCardRecBox');
  if (!box) return;
  const res = computeCardRecommendations(ctx);
  if (res.totalCardCount === 0) {
    box.style.display = 'none';
    return;
  }
  box.style.display = '';

  const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const amtEntered = ctx.netAmt > 0;
  const subTitle = res.excludedCardCount > 0
    ? `추천대상 ${res.activeCardCount}/${res.totalCardCount}개`
    : `카드 ${res.activeCardCount}개 분석`;

  let cardsHtml = '';
  if (!res.picks.length) {
    cardsHtml = `<div class="exp-rec-empty">이 카테고리·시점에 추천 가능한 카드가 없습니다. (카드 설정에서 추천 포함 여부를 확인하세요)</div>`;
  } else {
    cardsHtml = `<div class="exp-rec-grid">${res.picks.map((p, idx) => {
      const c = p.card;
      const isSelected = c.payType === ctx.curPayType && c.payInst === ctx.curPayInst && c.payProd === ctx.curPayProd;
      const roleCls = p.role === 'perf' ? 'perf' : 'ben';
      const rankNum = idx === 0 ? '①' : '②';

      let headline = '';
      if (p.role === 'perf') {
        const tgtMan = Math.round((Number(c.nextTier.amount) || 0) / 10000);
        if (c.willCrossTier) {
          headline = `<strong style="color:var(--col-teal);">${tgtMan}만 구간 달성!</strong>${c.actualBen > 0 ? ` · +${fmtNum(c.actualBen)}원 ${c.bTypeLabel}` : ''}`;
        } else {
          headline = `<strong>${tgtMan}만까지 ${fmtCompact(c.tierGap)} 남음</strong>${amtEntered && c.actualBen > 0 ? ` · +${fmtNum(c.actualBen)}원` : ''}`;
        }
      } else {
        if (amtEntered) {
          headline = `<strong style="color:${c.bType === 'point' ? 'var(--col-purple)' : 'var(--col-asset)'};">+${fmtNum(c.actualBen)}원 ${c.bTypeLabel}</strong> <span class="exp-rec-rate">(${c.effRate.toFixed(1)}%)</span>`;
        } else {
          const rStr = c.isFixedMode ? `정액 ${fmtNum(c.fixedAmt)}원` : `${c.rate.toFixed(1)}%`;
          headline = `<strong style="color:${c.bType === 'point' ? 'var(--col-purple)' : 'var(--col-asset)'};">${rStr} ${c.bTypeLabel}</strong>`;
        }
      }

      const subParts = [];
      if (p.role !== 'perf' && c.benStatusNote) subParts.push(c.benStatusNote);
      if (c.countsForPerf) {
        if (c.nextTier) {
          const tgtMan = Math.round((Number(c.nextTier.amount) || 0) / 10000);
          subParts.push(p.role === 'perf'
            ? `당월 ${fmtCompact(c.curPerfAmt)}/${tgtMan}만 (${c.progressPct.toFixed(0)}%)${Number(c.nextTier.totalLimit) > 0 ? ` · 한도 ${fmtCompact(c.nextTier.totalLimit)}` : ''}`
            : `실적포함 · ${tgtMan}만까지 ${fmtCompact(c.tierGap)}`);
        } else if (c.isAllTiersMet) {
          subParts.push('당월 실적 충족');
        } else {
          subParts.push('무실적 카드');
        }
      } else {
        subParts.push(`실적제외(${c.matchedPerfExcl})`);
      }

      return `
        <button type="button" class="exp-rec-card ${roleCls} ${isSelected ? 'is-selected' : ''}" data-rec-pt="${esc(c.payType)}" data-rec-inst="${esc(c.payInst)}" data-rec-prod="${esc(c.payProd)}">
          <div class="exp-rec-top">
            <span class="exp-rec-tag ${roleCls}">${rankNum} ${p.roleLabel}</span>
            <span class="exp-rec-name">${esc(c.payInst)} ${esc(c.payProd)}</span>
            <span class="exp-rec-apply">${isSelected ? '✓ 적용됨' : '적용'}</span>
          </div>
          <div class="exp-rec-headline">${headline}</div>
          <div class="exp-rec-sub">${esc(subParts.join(' · '))}</div>
        </button>
      `;
    }).join('')}</div>`;
  }

  const latePhaseBadge = res.monthPhase === 'late'
    ? `<span class="exp-rec-phase-pill" title="월말 구간(${res.dayOfMonth}일 · 잔여 ${res.remainingDays}일): 실적 구간 채우기 비중 자동 상승">월말 실적집중 D-${res.remainingDays}</span>`
    : '';
  const aiIsOpen = typeof isExpCardAiPanelOpen === 'function' && isExpCardAiPanelOpen();

  box.innerHTML = `
    <div class="exp-rec-head">
      <span>✨ 맞춤 카드 추천 <span class="exp-rec-meta">(${res.targetYM} · ${subTitle})</span>${latePhaseBadge}</span>
      <div class="exp-rec-head-actions">
        <button type="button" class="btn-mini exp-rec-ai-trigger-btn ${aiIsOpen ? 'is-open' : ''}" id="expRecAiAnalyzeBtn" title="보유 카드 전체 혜택·월말 실적패턴·예정 고정비를 Gemini AI로 심층 비교">✦ AI 심층분석</button>
        <button type="button" class="btn-mini" id="expRecManageCardsBtn">추천카드 설정</button>
      </div>
    </div>
    ${cardsHtml}
    <div id="expRecAiPanelSlot"></div>
  `;

  box.querySelectorAll('.exp-rec-card').forEach(btn => {
    btn.addEventListener('click', () => {
      const pt = btn.dataset.recPt;
      const inst = btn.dataset.recInst;
      const prod = btn.dataset.recProd;
      const ptSel = document.getElementById('expPayType');
      if (ptSel && [...ptSel.options].some(o => o.value === pt)) {
        ptSel.value = pt;
        syncExpPayInst(inst, prod);
        syncExpPerfAutoFromCard(true);
        showToast(`'${inst} ${prod}' 결제수단이 적용되었습니다.`);
      }
    });
  });

  const aiBtn = box.querySelector('#expRecAiAnalyzeBtn');
  const aiSlot = box.querySelector('#expRecAiPanelSlot');
  if (typeof renderExpCardAiPanelInto === 'function' && aiSlot) {
    renderExpCardAiPanelInto(aiSlot, ctx, res);
  }
  if (aiBtn) {
    aiBtn.addEventListener('click', () => {
      if (typeof triggerExpCardAiAnalysis === 'function') {
        triggerExpCardAiAnalysis(ctx, res);
      } else {
        showToast('AI 분석 모듈을 불러오는 중입니다. 새로고침 후 다시 시도하세요.');
      }
    });
  }

  const cfgBtn = box.querySelector('#expRecManageCardsBtn');
  if (cfgBtn) {
    cfgBtn.addEventListener('click', () => {
      if (typeof openSettingsModal === 'function' && typeof renderAccountSettingsModal === 'function') {
        if (typeof acctModalInstId !== 'undefined') acctModalInstId = null;
        if (typeof acctModalProdId !== 'undefined') acctModalProdId = null;
        if (typeof resetAcctModalEditState === 'function') resetAcctModalEditState();
        renderAccountSettingsModal();
        openSettingsModal('acctSettingsModal');
      }
    });
  }
}

function applyExpenseTransactionDelta(tx, sign) {
  const key = (tx.date || '').slice(0, 7) || ymKey(state.currentYear, state.currentMonth);
  const net = Number(tx.netAmount) || 0;
  const cInfo = typeof getExpenseCancellationInfo === 'function' ? getExpenseCancellationInfo(tx) : { isCancelled: false, cancelYM: '', cancelAmount: 0, cancelBenefit: 0 };
  const eff = typeof getExpenseMonthlyEffects === 'function'
    ? getExpenseMonthlyEffects(tx)
    : { catByYM: { [key]: net }, billByYM: { [key]: net }, perfByYM: tx.includePerf !== false ? { [key]: net } : {} };

  const cat = (state.categories.expense || []).find(c => c.name === tx.cat1);
  if (cat) {
    cat.history = cat.history || {};
    Object.entries(eff.catByYM || {}).forEach(([mk, amt]) => {
      const delta = amt * sign;
      if (!delta) return;
      const base = getCatValue(cat, Number(mk.slice(0, 4)), Number(mk.slice(5, 7)));
      const nextVal = base + delta;
      cat.history[mk] = (Math.abs(nextVal) < 0.001) ? 0 : nextVal;
    });
    if (sign > 0 && tx.memo && !cInfo.isFullCancel) cat.reason = tx.memo;
  }

  const instObj = (state.paymentHierarchy || []).find(i => i.name === tx.payInst);
  if (instObj) {
    const mObj = (instObj.methods || []).find(m => m.name === tx.payType);
    if (mObj) {
      const pObj = (mObj.products || []).find(p => p.name === tx.payProd);
      if (pObj) {
        pObj.history = pObj.history || {};
        Object.entries(eff.billByYM || {}).forEach(([mk, amt]) => {
          const delta = amt * sign;
          if (!delta) return;
          const curH = getHistoryValue(pObj, Number(mk.slice(0, 4)), Number(mk.slice(5, 7)));
          pObj.history[mk] = curH + delta;
        });

        if (tx.includePerf !== false) {
          pObj.perfHistory = pObj.perfHistory || {};
          const useBillPerf = typeof isPrevBillPerfBasis === 'function' && isPrevBillPerfBasis(pObj);
          const perfSrc = useBillPerf ? (eff.billPerfByYM || {}) : (eff.perfByYM || {});
          Object.entries(perfSrc).forEach(([mk, amt]) => {
            const delta = amt * sign;
            if (!delta) return;
            const curP = getPerfValue(pObj, Number(mk.slice(0, 4)), Number(mk.slice(5, 7)));
            pObj.perfHistory[mk] = curP + delta;
          });
        }

        const effBen = Math.max(0, (Number(tx.benefit) || 0) - (cInfo.isCancelled ? cInfo.cancelBenefit : 0));
        const benDelta = effBen * sign;
        if (benDelta !== 0 && pObj.benefitCategories && pObj.benefitCategories.length) {
          const matched = findMatchingCardService(tx.payType, tx.payInst, tx.payProd, tx.cat1, tx.cat2, tx.cat3, tx.date, null, !!tx.isOverseas);
          let targetArea = null;
          if (matched && matched.bc && Array.isArray(matched.bc.areas)) {
            targetArea = matched.bc.areas.find(a => a.name === matched.matchedArea) || matched.bc.areas[0];
          }
          if (!targetArea) {
            const firstCat = pObj.benefitCategories[0];
            if (firstCat.areas && firstCat.areas.length) targetArea = firstCat.areas[0];
          }
          if (targetArea) {
            targetArea.amount = Math.max(0, (Number(targetArea.amount) || 0) + benDelta);
            targetArea.count = Math.max(0, (Number(targetArea.count) || 0) + (sign > 0 ? 1 : -1));
          }
        }
      }
    }
  }
}

function recomputeCurBillCardBenefits(payType, payInst, payProd, targetYM) {
  if (!payType || !payInst || !payProd || !targetYM) return;
  const instObj = (state.paymentHierarchy || []).find(i => i.name === payInst);
  if (!instObj) return;
  const mObj = (instObj.methods || []).find(m => m.name === payType);
  if (!mObj) return;
  const pObj = (mObj.products || []).find(p => p.name === payProd);
  if (!pObj || !(typeof isPrevBillPerfBasis === 'function' ? isPrevBillPerfBasis(pObj) : (pObj.perfBasis === 'cur_bill' || pObj.perfBasis === 'prev_bill'))) return;

  const [ty, tm] = targetYM.split('-').map(Number);
  const tierStatus = resolveCardTierStatus(pObj, ty, tm);

  const monthTxs = (state.expenseTransactions || [])
    .filter(tx => tx.payType === payType && tx.payInst === payInst && tx.payProd === payProd && (tx.date || '').startsWith(targetYM))
    .sort((a, b) => (a.date !== b.date ? (a.date || '').localeCompare(b.date || '') : (a.createdAt || 0) - (b.createdAt || 0)));

  let cardUsed = 0;
  const svcUsedMap = new Map();
  const dailyCountMap = new Map();
  const monthCountMap = new Map();

  monthTxs.forEach(tx => {
    const oldBen = Number(tx.benefit) || 0;
    const matched = findMatchingCardService(tx.payType, tx.payInst, tx.payProd, tx.cat1, tx.cat2, tx.cat3, tx.date, null, !!tx.isOverseas);
    const svcKey = matched && matched.bc ? (matched.bc.id || matched.bc.name) : '__NONE__';
    const dayKey = matched && matched.bc ? `${tx.date}|${svcKey}|${matched.matchedArea}` : '';
    const monthKey = matched && matched.bc ? `${svcKey}|${matched.matchedArea}` : '';
    const isFixed = !!(matched && matched.calcMode === 'fixed');

    if (tx.benefitAuto === false) {
      if (oldBen > 0) {
        if (!isFixed) cardUsed += oldBen;
        if (matched && matched.bc) {
          svcUsedMap.set(svcKey, (svcUsedMap.get(svcKey) || 0) + oldBen);
          dailyCountMap.set(dayKey, (dailyCountMap.get(dayKey) || 0) + 1);
          monthCountMap.set(monthKey, (monthCountMap.get(monthKey) || 0) + 1);
        }
      }
      return;
    }

    let newBen = 0;
    const cInfoCb = typeof getExpenseCancellationInfo === 'function' ? getExpenseCancellationInfo(tx) : { isCancelled: false };
    const isSameMonthFullCancel = cInfoCb.isCancelled && cInfoCb.isFullCancel && cInfoCb.cancelYM === targetYM;
    if (!tierStatus.missed && matched && !isSameMonthFullCancel) {
      const netAmt = (cInfoCb.isCancelled && cInfoCb.cancelYM === targetYM)
        ? Math.max(0, (Number(tx.netAmount) || 0) - cInfoCb.cancelAmount)
        : (Number(tx.netAmount) || 0);
      let rawBen = isFixed
        ? (netAmt > 0 ? Math.min(netAmt, Number(matched.fixedAmount) || 0) : 0)
        : Math.round(netAmt * ((Number(matched.rate) || 0) / 100));

      const perTxLim = Number(matched.perTxLimit) || 0;
      const dailyLim = Number(matched.dailyCountLimit) || 0;
      const monthlyLim = Number(matched.monthlyCountLimit) || 0;
      const svcMonthLim = Number(matched.svcMonthLimit) || 0;
      const cardTotalLim = Number(tierStatus.cardTotalLimit) || 0;
      const usedDayCnt = dailyCountMap.get(dayKey) || 0;
      const usedMonthCnt = monthCountMap.get(monthKey) || 0;

      if ((dailyLim > 0 && usedDayCnt >= dailyLim) || (monthlyLim > 0 && usedMonthCnt >= monthlyLim)) {
        rawBen = 0;
      } else {
        if (perTxLim > 0 && rawBen > perTxLim) rawBen = perTxLim;
        if (svcMonthLim > 0) {
          const remSvc = Math.max(0, svcMonthLim - (svcUsedMap.get(svcKey) || 0));
          if (rawBen > remSvc) rawBen = remSvc;
        }
        if (!isFixed && cardTotalLim > 0) {
          const remCard = Math.max(0, cardTotalLim - cardUsed);
          if (rawBen > remCard) rawBen = remCard;
        }
      }
      newBen = Math.max(0, rawBen);
    }

    if (newBen > 0) {
      if (!isFixed) cardUsed += newBen;
      if (matched && matched.bc) {
        svcUsedMap.set(svcKey, (svcUsedMap.get(svcKey) || 0) + newBen);
        dailyCountMap.set(dayKey, (dailyCountMap.get(dayKey) || 0) + 1);
        monthCountMap.set(monthKey, (monthCountMap.get(monthKey) || 0) + 1);
      }
    }

    const diffBen = newBen - oldBen;
    const diffCnt = (newBen > 0 ? 1 : 0) - (oldBen > 0 ? 1 : 0);
    if (diffBen !== 0 || diffCnt !== 0) {
      tx.benefit = newBen;
      if (pObj.benefitCategories && pObj.benefitCategories.length) {
        let targetArea = null;
        if (matched && matched.bc && Array.isArray(matched.bc.areas)) {
          targetArea = matched.bc.areas.find(a => a.name === matched.matchedArea) || matched.bc.areas[0];
        }
        if (!targetArea) {
          const firstCat = pObj.benefitCategories[0];
          if (firstCat.areas && firstCat.areas.length) targetArea = firstCat.areas[0];
        }
        if (targetArea) {
          targetArea.amount = Math.max(0, (Number(targetArea.amount) || 0) + diffBen);
          targetArea.count = Math.max(0, (Number(targetArea.count) || 0) + diffCnt);
        }
      }
    }
  });
}


/* ================= EXPENSE CANCELLATION PANEL UI (v36.48) ================= */
function setExpCancelDateValue(iso) {
  const val = iso || getTodayISO();
  const vEl = document.getElementById('expCancelDateVal');
  const dEl = document.getElementById('expCancelDateDisplay');
  if (vEl) vEl.value = val;
  if (dEl) dEl.textContent = formatCompactDateDisplay(val);
  updateExpCancelPreview();
}

function updateExpCancelPreview() {
  const box = document.getElementById('expCancelPreviewTxt');
  if (!box || !editingExpTxId) return;
  const tx = (state.expenseTransactions || []).find(t => t.id === editingExpTxId);
  if (!tx) return;

  const net = Math.max(0, Number(tx.netAmount) || 0);
  const cDate = (document.getElementById('expCancelDateVal') && document.getElementById('expCancelDateVal').value) || getTodayISO();
  const cYM = cDate.slice(0, 7);
  const txYM = (tx.date || '').slice(0, 7);
  const rawAmt = parseNum(document.getElementById('expCancelAmtInput') && document.getElementById('expCancelAmtInput').value) || 0;
  const cAmt = Math.min(net, Math.max(0, rawAmt));
  const isFull = net > 0 && cAmt >= net;
  const instM = Math.max(1, Number(tx.installment) || 1);
  const ratio = net > 0 ? Math.min(1, cAmt / net) : 1;
  const cBen = Math.round((Number(tx.benefit) || 0) * ratio);

  if (!(cAmt > 0)) {
    box.innerHTML = `<span style="color:var(--col-expense);">취소 금액을 1원 이상 입력하세요. (최대 ${fmtNum(net)}원)</span>`;
    return;
  }

  const modeLbl = isFull ? '전액 취소' : `부분 취소 (${fmtNum(cAmt)} / ${fmtNum(net)}원)`;
  const benNote = cBen > 0 ? ` · 카드혜택 -${fmtNum(cBen)}원 환수` : '';
  if (cYM <= txYM) {
    const instNote = instM > 1 ? (isFull ? ` · ${instM}개월 할부 전체 소멸` : ` · 잔여액(${fmtNum(net - cAmt)}원) 기준 할부 재계산`) : '';
    box.innerHTML = `<strong>[${modeLbl} · 당월 취소]</strong> ${txYM.replace('-', '.')} 결제·실적·연말정산에서 즉시 차감됩니다.${instNote}${benNote}`;
  } else {
    let instExtra = '';
    if (instM > 1 && isFull) {
      const [ty, tm] = tx.date.split('-').map(Number);
      const [cy, cm] = cYM.split('-').map(Number);
      const billOff = typeof getExpenseBillingMonthOffset === 'function' ? getExpenseBillingMonthOffset(tx) : 0;
      const cBillMo = shiftYM(cy, cm, billOff);
      const cBillYM = ymKey(cBillMo.y, cBillMo.m);
      const perM = Math.round(net / instM);
      let billedBefore = 0, wipedCnt = 0;
      for (let i = 0; i < instM; i++) {
        const mo = shiftYM(ty, tm, i + billOff);
        const mk = ymKey(mo.y, mo.m);
        if (mk < cBillYM) billedBefore += perM;
        else wipedCnt++;
      }
      instExtra = ` (기청구 ${fmtNum(billedBefore)}원 환급${wipedCnt > 0 ? ` + 미도래 ${wipedCnt}회차 소멸` : ''})`;
    }
    box.innerHTML = `<strong>[${modeLbl} · 익월 이후 취소]</strong> ${txYM.replace('-', '.')} 기존 결제내역은 유지되고, <strong>${cYM.replace('-', '.')} (취소월)</strong> 지출·카드청구·실적·연말정산에서 <strong style="color:var(--col-expense);">-${fmtNum(cAmt)}원</strong> 차감됩니다.${instExtra}${benNote}`;
  }
}

function openExpCancelPanel(tx) {
  if (typeof closeExpProxySettlePanel === 'function') closeExpProxySettlePanel();
  if (typeof closeExpCashbackPanel === 'function') closeExpCashbackPanel();
  const panel = document.getElementById('expCancelPanel');
  if (!panel || !tx) return;
  const cInfo = getExpenseCancellationInfo(tx);
  const net = Math.max(0, Number(tx.netAmount) || 0);
  panel.style.display = '';
  const titleEl = document.getElementById('expCancelPanelTitle');
  if (titleEl) {
    titleEl.textContent = cInfo.isCancelled
      ? `✕ 결제취소 적용 중 (${cInfo.isFullCancel ? '전액취소' : '부분취소'} · ${cInfo.cancelDate})`
      : '✕ 결제취소 (전액 / 부분 취소)';
  }
  const undoBtn = document.getElementById('expUndoCancelBtn');
  if (undoBtn) undoBtn.style.display = cInfo.isCancelled ? '' : 'none';
  const applyBtn = document.getElementById('expApplyCancelBtn');
  if (applyBtn) applyBtn.textContent = cInfo.isCancelled ? '취소 정보 수정' : '결제취소 적용';

  setCommaVal('expCancelAmtInput', cInfo.isCancelled ? cInfo.cancelAmount : net, false);
  setExpCancelDateValue(cInfo.isCancelled ? cInfo.cancelDate : getTodayISO());
}

function closeExpCancelPanel() {
  const panel = document.getElementById('expCancelPanel');
  if (panel) panel.style.display = 'none';
}

function resetExpEditMode() {
  editingExpTxId = null;
  document.getElementById('expEditBanner').style.display = 'none';
  closeExpCancelPanel();
  if (typeof closeExpProxySettlePanel === 'function') closeExpProxySettlePanel();
  if (typeof closeExpCashbackPanel === 'function') closeExpCashbackPanel();
  document.getElementById('expCancelEditBtn').style.display = 'none';
  document.getElementById('expSubmitBtn').textContent = '내역 저장하기';
  setExpDateValue(getTodayISO());
  document.getElementById('expAmountInput').value = '';
  document.getElementById('expInstVal').value = 1;
  expInterestFree = false;
  setExpDiscountUI(false);
  expPerfManualOverride = false;
  syncExpPerfAutoFromCard(true);
  expIncludeTax = true;
  expTaxBeforeOverseas = true;
  setColorToggleBtn(document.getElementById('expTaxBtn'), true, '연말', '연말');
  expTradMarket = false;
  expOnnuriForceCard = false;
  if (document.getElementById('expTradMarketBtn')) setColorToggleBtn(document.getElementById('expTradMarketBtn'), false, '전통', '전통');
  setExpSyncBalUI(true, true);
  if (document.getElementById('expVoucherFaceInput')) document.getElementById('expVoucherFaceInput').value = '';
  setExpVoucherChargeUI(false, false, true);
  if (document.getElementById('expForeignAmtInput')) document.getElementById('expForeignAmtInput').value = '';
  setExpOverseasUI(false, false);
  document.getElementById('expMemoInput').value = '';
  setExpBenefitMode(true);
  updateExpInstallmentLock();
  updateExpBenefitAndPreview();
  renderExpRecentLogs();
}

function startEditExpTx(txId) {
  const tx = (state.expenseTransactions || []).find(t => t.id === txId);
  if (!tx) return;
  editingExpTxId = txId;
  document.getElementById('expEditBanner').style.display = 'flex';
  const cInfoEdit = typeof getExpenseCancellationInfo === 'function' ? getExpenseCancellationInfo(tx) : { isCancelled: false };
  const banTxt = document.getElementById('expEditBannerText');
  if (banTxt) {
    banTxt.textContent = cInfoEdit.isCancelled
      ? `결제취소된 내역을 수정 중입니다. (${cInfoEdit.cancelDate} · -${fmtNum(cInfoEdit.cancelAmount)}원)`
      : '선택한 지출 내역을 수정 중입니다.';
  }
  const togCancelBtn = document.getElementById('expToggleCancelPanelBtn');
  if (togCancelBtn) {
    togCancelBtn.textContent = cInfoEdit.isCancelled ? '결제취소 관리' : '결제취소';
  }
  const togCbBtn = document.getElementById('expToggleCashbackBtn');
  if (togCbBtn) {
    const canCb = tx.payType === '체크카드' && !tx.isVoucherCharge && !cInfoEdit.isFullCancel;
    togCbBtn.style.display = canCb ? '' : 'none';
    if (canCb) {
      const linkedCbs = typeof getLinkedCashbacksForExp === 'function' ? getLinkedCashbacksForExp(tx) : [];
      const bTypeNow = typeof resolveExpenseBenefitType === 'function' ? resolveExpenseBenefitType(tx) : 'discount';
      if (linkedCbs.length > 0) {
        togCbBtn.textContent = `✓ 캐시백완료 (수정)`;
      } else if (Number(tx.benefit) > 0 && bTypeNow === 'discount') {
        togCbBtn.textContent = `캐시백 입금 (+${fmtCompact(tx.benefit)})`;
      } else {
        togCbBtn.textContent = '캐시백 입금';
      }
    }
  }
  if (typeof closeExpCashbackPanel === 'function') closeExpCashbackPanel();
  const togProxyBtn = document.getElementById('expToggleProxySettleBtn');
  if (togProxyBtn) {
    togProxyBtn.style.display = tx.isVoucherCharge ? 'none' : '';
    const linkedPrx = typeof getLinkedProxySettlementsForExp === 'function' ? getLinkedProxySettlementsForExp(tx) : [];
    togProxyBtn.textContent = (tx.isProxySettled || linkedPrx.length > 0) ? '대리결제 정산(추가)' : '대리결제 정산';
  }
  if (typeof closeExpProxySettlePanel === 'function') closeExpProxySettlePanel();
  if (cInfoEdit.isCancelled) openExpCancelPanel(tx);
  else closeExpCancelPanel();
  document.getElementById('expCancelEditBtn').style.display = '';
  document.getElementById('expSubmitBtn').textContent = '수정 저장';

  setExpDateValue(tx.date || getTodayISO());
  syncUserDropdowns({ expUser: tx.user || (state.users[0] && state.users[0].name) || '본인' });
  refreshExpenseFormDropdowns({ cat1: tx.cat1, cat2: tx.cat2, cat3: tx.cat3, payType: tx.payType, payInst: tx.payInst, payProd: tx.payProd });
  setCommaVal('expAmountInput', tx.amount || '', false);
  document.getElementById('expInstVal').value = tx.installment || 1;
  expInterestFree = !!tx.interestFree;
  updateExpInstallmentLock();

  setExpDiscountUI(!!tx.discountApplied);
  if (tx.discountApplied) setCommaVal('expDiscountInput', tx.discountAmt || '', false);

  setExpBenefitMode(tx.benefitAuto !== false);
  if (!expBenefitAuto) setCommaVal('expBenefitInput', tx.benefit || 0, false);

  setExpOverseasUI(!!tx.isOverseas, false);
  if (tx.isOverseas) {
    setCommaVal('expForeignAmtInput', tx.foreignAmt || '', true);
    if (Number(tx.fxRate) > 0) setCommaVal('expFxRateInput', tx.fxRate, true);
  } else {
    if (document.getElementById('expForeignAmtInput')) document.getElementById('expForeignAmtInput').value = '';
  }
  const editExclMatch = findCardPerfExclusionMatch(tx.payType, tx.payInst, tx.payProd, tx.cat1, tx.cat2, tx.cat3, !!tx.isOverseas);
  expPerfManualOverride = (tx.includePerf !== false) === Boolean(editExclMatch);
  setExpPerfUI(tx.includePerf !== false, editExclMatch, expPerfManualOverride);
  expIncludeTax = tx.includeTax !== false;
  setColorToggleBtn(document.getElementById('expTaxBtn'), expIncludeTax, '연말', '연말');
  expTradMarket = !!tx.isTradMarket;
  expOnnuriForceCard = !!tx.isTradMarket && !tx.isOnnuriPay;
  if (document.getElementById('expTradMarketBtn')) setColorToggleBtn(document.getElementById('expTradMarketBtn'), expTradMarket, '전통', '전통');
  setExpSyncBalUI(tx.syncAccountBalance !== false, true);
  setExpVoucherChargeUI(!!tx.isVoucherCharge, false, true);
  if (tx.isVoucherCharge) {
    refreshExpVoucherTargetDropdowns(tx.voucherGroup || '', tx.voucherItem || '');
    setCommaVal('expVoucherFaceInput', tx.voucherFaceValue > 0 ? tx.voucherFaceValue : '', false);
  } else if (document.getElementById('expVoucherFaceInput')) {
    document.getElementById('expVoucherFaceInput').value = '';
  }
  document.getElementById('expMemoInput').value = tx.memo || '';

  updateExpBenefitAndPreview();
  renderExpRecentLogs();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

const EXP_CAT_BADGE_COLORS = ['#e11d48', '#2563eb', '#d97706', '#0d9488', '#7c3aed', '#16a34a', '#475569', '#db2777', '#0284c7', '#ea580c'];

function getExpenseCatBadgeColor(catName) {
  const list = getExpenseCat1List();
  const idx = list.indexOf(catName);
  if (idx >= 0) return EXP_CAT_BADGE_COLORS[idx % EXP_CAT_BADGE_COLORS.length];
  let hash = 0;
  const s = String(catName || '');
  for (let i = 0; i < s.length; i++) hash = ((hash << 5) - hash) + s.charCodeAt(i);
  return EXP_CAT_BADGE_COLORS[Math.abs(hash) % EXP_CAT_BADGE_COLORS.length];
}

function isExpLandscapeFilterMode() {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(orientation: landscape) and (min-width: 720px)').matches
    : (typeof window !== 'undefined' && window.innerWidth >= 720 && window.innerWidth > window.innerHeight);
}

function syncExpFilterDropdowns() {
  const catSel = document.getElementById('expFilterCat');
  const payTypeSel = document.getElementById('expFilterPayType');
  const payInstSel = document.getElementById('expFilterPayInst');
  const paySel = document.getElementById('expFilterPay');
  const userSel = document.getElementById('expFilterUser');
  if (!catSel || !paySel) return;

  const isLand = isExpLandscapeFilterMode();
  const prevCat = catSel.value || 'ALL';
  const prevPayType = payTypeSel ? (payTypeSel.value || 'ALL') : 'ALL';
  const prevPayInst = payInstSel ? (payInstSel.value || 'ALL') : 'ALL';
  const prevPay = paySel.value || 'ALL';
  const prevUser = userSel ? (userSel.value || 'ALL') : 'ALL';

  const escOpt = s => String(s ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  const cats = [...new Set([...getExpenseCat1List(), ...(state.expenseTransactions || []).map(t => t.cat1)].filter(Boolean))];
  catSel.innerHTML = `<option value="ALL">전체 카테고리</option>` + cats.map(c => `<option value="${escOpt(c)}">${escOpt(c)}</option>`).join('');
  catSel.value = cats.includes(prevCat) ? prevCat : 'ALL';

  // 1) 결제수단 필터 (태블릿 가로모드 전용)
  const ptPriority = ['신용카드', '체크카드', '계좌이체', '상품권/선불', '포인트', '현금'];
  const ptSet = new Set(getPayMethodTypes());
  (state.expenseTransactions || []).forEach(t => { if (t && t.payType) ptSet.add(t.payType); });
  const payTypes = [...ptSet].sort((a, b) => {
    const ia = ptPriority.indexOf(a);
    const ib = ptPriority.indexOf(b);
    if (ia !== -1 && ib !== -1) return ia - ib;
    if (ia !== -1) return -1;
    if (ib !== -1) return 1;
    return a.localeCompare(b, 'ko');
  });
  if (payTypeSel) {
    payTypeSel.innerHTML = `<option value="ALL">전체 결제수단</option>` + payTypes.map(pt => `<option value="${escOpt(pt)}">${escOpt(pt)}</option>`).join('');
    payTypeSel.value = payTypes.includes(prevPayType) ? prevPayType : 'ALL';
  }
  const effPayType = (isLand && payTypeSel) ? (payTypeSel.value || 'ALL') : 'ALL';

  // 2) 금융사 필터 (결제수단 선택 시 해당 결제수단에 속한 금융사만 표시)
  const instSet = new Set();
  (state.paymentHierarchy || []).forEach(inst => {
    const methods = inst.methods || [];
    if (effPayType === 'ALL' || methods.some(m => m.name === effPayType)) {
      if (inst.name) instSet.add(inst.name);
    }
  });
  (state.expenseTransactions || []).forEach(t => {
    if (!t || !t.payInst) return;
    if (effPayType === 'ALL' || t.payType === effPayType) instSet.add(t.payInst);
  });
  const payInsts = [...instSet];
  if (payInstSel) {
    payInstSel.innerHTML = `<option value="ALL">전체 금융사</option>` + payInsts.map(i => `<option value="${escOpt(i)}">${escOpt(i)}</option>`).join('');
    payInstSel.value = payInsts.includes(prevPayInst) ? prevPayInst : 'ALL';
  }
  const effPayInst = (isLand && payInstSel) ? (payInstSel.value || 'ALL') : 'ALL';

  // 3) 상품 필터 (결제수단 · 금융사 선택 시 그 아래 포함된 상품만 표시)
  const payMap = new Map(); // value ("inst · prod") -> { inst, prod }
  const addPayEntry = (instName, prodName) => {
    if (!instName || !prodName) return;
    const val = `${instName} · ${prodName}`;
    if (!payMap.has(val)) payMap.set(val, { inst: instName, prod: prodName });
  };
  (state.paymentHierarchy || []).forEach(inst => {
    if (effPayInst !== 'ALL' && inst.name !== effPayInst) return;
    (inst.methods || []).forEach(m => {
      if (effPayType !== 'ALL' && m.name !== effPayType) return;
      (m.products || []).forEach(p => addPayEntry(inst.name, p.name));
    });
  });
  (state.expenseTransactions || []).forEach(t => {
    if (!t || !t.payInst || !t.payProd) return;
    if (effPayType !== 'ALL' && t.payType !== effPayType) return;
    if (effPayInst !== 'ALL' && t.payInst !== effPayInst) return;
    addPayEntry(t.payInst, t.payProd);
  });

  const defaultPayLabel = isLand ? '전체 상품' : '전체 지불수단';
  const showShortProd = isLand && effPayInst !== 'ALL';
  paySel.innerHTML = `<option value="ALL">${defaultPayLabel}</option>` + [...payMap.entries()].map(([val, info]) => {
    const lbl = showShortProd ? info.prod : val;
    return `<option value="${escOpt(val)}">${escOpt(lbl)}</option>`;
  }).join('');
  paySel.value = payMap.has(prevPay) ? prevPay : 'ALL';

  if (userSel) {
    const users = [...new Set([...(state.users || []).map(u => u.name), ...(state.expenseTransactions || []).map(t => t.user)].filter(Boolean))];
    userSel.innerHTML = `<option value="ALL">전체 사용자</option>` + users.map(u => `<option value="${escOpt(u)}">${escOpt(u)}</option>`).join('');
    userSel.value = users.includes(prevUser) ? prevUser : 'ALL';
  }
}

function renderExpRecentLogs() {
  const el = document.getElementById('expRecentLogs');
  if (!el) return;
  if (typeof syncRecentLogBoxDOM === 'function' && !syncRecentLogBoxDOM('exp')) {
    const summaryEl = document.getElementById('expFilterSummary');
    if (summaryEl) summaryEl.textContent = `총 ${(state.expenseTransactions || []).length}건`;
    if (el.innerHTML) el.innerHTML = '';
    return;
  }
  syncExpFilterDropdowns();

  const isLand = isExpLandscapeFilterMode();
  const fCat = document.getElementById('expFilterCat').value || 'ALL';
  const fPayType = (isLand && document.getElementById('expFilterPayType')) ? (document.getElementById('expFilterPayType').value || 'ALL') : 'ALL';
  const fPayInst = (isLand && document.getElementById('expFilterPayInst')) ? (document.getElementById('expFilterPayInst').value || 'ALL') : 'ALL';
  const fPay = document.getElementById('expFilterPay').value || 'ALL';
  const fUser = (document.getElementById('expFilterUser') && document.getElementById('expFilterUser').value) || 'ALL';
  const fDateMode = document.getElementById('expFilterDateMode').value || 'all';
  const fMemoEl = document.getElementById('expFilterMemo');
  const fMemo = (fMemoEl && fMemoEl.value || '').trim();
  const fMemoClr = document.getElementById('expFilterMemoClear');
  if (fMemoClr) fMemoClr.style.display = (fMemoEl && fMemoEl.value) ? '' : 'none';

  const curYM = ymKey(state.currentYear, state.currentMonth);
  const prevYMObj = getPrevYM(state.currentYear, state.currentMonth, 1);
  const prevYM = ymKey(prevYMObj.y, prevYMObj.m);

  const pickBtn = document.getElementById('expFilterDatePickBtn');
  if (pickBtn) pickBtn.style.display = fDateMode === 'custom' ? '' : 'none';
  if (fDateMode === 'custom') {
    const dtTxt = document.getElementById('expFilterDateText');
    if (dtTxt) dtTxt.textContent = expFilterCustomDate ? formatCompactDateDisplay(expFilterCustomDate) : '날짜 선택';
  }
  const moWrap = document.getElementById('expFilterMonthWrap');
  if (moWrap) moWrap.style.display = fDateMode === 'custom_month' ? 'inline-flex' : 'none';
  if (fDateMode === 'custom_month') {
    if (!expFilterCustomMonth) expFilterCustomMonth = curYM;
    const moTxt = document.getElementById('expFilterMonthText');
    if (moTxt) moTxt.textContent = typeof formatYMDisplay === 'function' ? formatYMDisplay(expFilterCustomMonth) : expFilterCustomMonth;
  }

  const hasActiveFilter = fCat !== 'ALL' || fPayType !== 'ALL' || fPayInst !== 'ALL' || fPay !== 'ALL' || fUser !== 'ALL' || fDateMode !== 'all' || Boolean(fMemo);
  document.getElementById('expFilterResetBtn').style.display = hasActiveFilter ? '' : 'none';

  const today = new Date();
  const sevenDaysAgo = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 6);
  const sevenIso = `${sevenDaysAgo.getFullYear()}-${pad2(sevenDaysAgo.getMonth() + 1)}-${pad2(sevenDaysAgo.getDate())}`;

  let list = (state.expenseTransactions || []).slice();
  if (typeof isMobileSimpleMode === 'function' && isMobileSimpleMode() && fDateMode === 'all') {
    const cut3m = new Date(today.getFullYear(), today.getMonth() - 3, today.getDate());
    const cut3mIso = `${cut3m.getFullYear()}-${pad2(cut3m.getMonth() + 1)}-${pad2(cut3m.getDate())}`;
    list = list.filter(tx => (tx.date || '') >= cut3mIso);
  }
  if (fCat !== 'ALL') list = list.filter(tx => tx.cat1 === fCat);
  if (fPayType !== 'ALL') list = list.filter(tx => tx.payType === fPayType);
  if (fPayInst !== 'ALL') list = list.filter(tx => tx.payInst === fPayInst);
  if (fPay !== 'ALL') list = list.filter(tx => `${tx.payInst} · ${tx.payProd}` === fPay);
  if (fUser !== 'ALL') list = list.filter(tx => (tx.user || '본인') === fUser);
  if (fDateMode === 'month') list = list.filter(tx => (tx.date || '').startsWith(curYM));
  else if (fDateMode === 'prev_month') list = list.filter(tx => (tx.date || '').startsWith(prevYM));
  else if (fDateMode === 'custom_month' && expFilterCustomMonth) list = list.filter(tx => (tx.date || '').startsWith(expFilterCustomMonth));
  else if (fDateMode === '7d') list = list.filter(tx => (tx.date || '') >= sevenIso);
  else if (fDateMode === 'custom' && expFilterCustomDate) list = list.filter(tx => tx.date === expFilterCustomDate);
  if (fMemo) list = list.filter(tx => matchesMemoKeyword(fMemo, [tx.memo, tx.cat1, tx.cat2, tx.cat3, tx.payInst, tx.payProd]));

  list.sort((a, b) => (a.date !== b.date ? b.date.localeCompare(a.date) : (b.createdAt || 0) - (a.createdAt || 0)));

  let chargeCnt = 0;
  const filteredSum = list.reduce((s, t) => {
    if (t.isVoucherCharge) { chargeCnt++; return s; }
    const net = Number(t.netAmount) || 0;
    const cInfo = typeof getExpenseCancellationInfo === 'function' ? getExpenseCancellationInfo(t) : { isCancelled: false, cancelAmount: 0 };
    return s + (cInfo.isCancelled ? Math.max(0, net - cInfo.cancelAmount) : net);
  }, 0);
  const summaryEl = document.getElementById('expFilterSummary');
  if (summaryEl) summaryEl.textContent = `${list.length}건 · 지출합계 ${fmtNum(filteredSum)}원${chargeCnt > 0 ? ` (충전 ${chargeCnt}건 제외)` : ''}`;

  if (!list.length) {
    el.innerHTML = '<div style="color:var(--text-muted); font-size:12.5px; padding:12px 4px; text-align:center;">조건에 맞는 지출 내역이 없습니다.</div>';
    return;
  }

  const logSt = typeof getRecentLogPanelState === 'function' ? getRecentLogPanelState('exp') : { limit: 20 };
  const visibleList = list.slice(0, logSt.limit);
  const todayIso = getTodayISO();
  const isSimpleMob = typeof isMobileSimpleMode === 'function' && isMobileSimpleMode();
  const escE = s => (typeof escapeHtml === 'function' ? escapeHtml(s) : String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'));
  el.innerHTML = visibleList.map(tx => {
    const instTag = tx.installment > 1 ? ` · ${tx.installment}개월${tx.interestFree ? '(무이자)' : ''}` : '';
    const benTag = tx.benefit > 0 ? ` · 혜택 +${fmtNum(tx.benefit)}원` : '';
    const discTag = tx.discountAmt > 0 ? ` · 할인 -${fmtNum(tx.discountAmt)}원` : '';
    const marketTag = tx.isTradMarket ? ' · 전통시장(40%)' : '';
    const overseasBadge = tx.isOverseas ? '<span class="overseas-pill">해외</span>' : '';
    const vChargeBadge = tx.isVoucherCharge ? `<span class="voucher-charge-pill">충전→${escE(tx.voucherItem || tx.voucherGroup)}</span>` : (tx.isOnnuriPay ? `<span class="voucher-charge-pill" style="background:rgba(13,148,136,0.14); color:var(--col-teal); border-color:rgba(13,148,136,0.35);">🎫 온누리차감</span>` : '');
    const vChargeSub = tx.isVoucherCharge
      ? ` · 액면 ${fmtNum(tx.voucherFaceValue || tx.netAmount)}원${(tx.voucherFaceValue || tx.netAmount) > tx.netAmount ? ` (차익 +${fmtNum((tx.voucherFaceValue || 0) - tx.netAmount)}원)` : ''}`
      : '';
    const fxLogTag = (tx.isOverseas && Number(tx.foreignAmt) > 0 && Number(tx.fxRate) > 0)
      ? ` · 외화 ${Number(tx.foreignAmt).toLocaleString('ko-KR', { maximumFractionDigits: 2 })} (환율 ${Number(tx.fxRate).toLocaleString('ko-KR', { maximumFractionDigits: 2 })})`
      : '';
    const cInfo = typeof getExpenseCancellationInfo === 'function' ? getExpenseCancellationInfo(tx) : { isCancelled: false };
    const cancelBadge = cInfo.isCancelled
      ? (cInfo.isFullCancel
        ? `<span class="cancel-pill">결제취소 ${cInfo.cancelDate}</span>`
        : `<span class="cancel-pill partial">부분취소 -${fmtNum(cInfo.cancelAmount)}원 (${cInfo.cancelDate})</span>`)
      : '';
    const proxyBadge = tx.isProxySettled
      ? `<span class="voucher-charge-pill" style="background:rgba(13,148,136,0.14); color:var(--col-teal); border-color:rgba(13,148,136,0.35);">정산완료</span>`
      : '';
    let cashbackBadge = '';
    if (tx.payType === '체크카드' && !tx.isVoucherCharge && !cInfo.isFullCancel) {
      const linkedCbs = typeof getLinkedCashbacksForExp === 'function' ? getLinkedCashbacksForExp(tx) : [];
      const bTypeTx = typeof resolveExpenseBenefitType === 'function' ? resolveExpenseBenefitType(tx) : 'discount';
      if (linkedCbs.length > 0) {
        const cbTot = linkedCbs.reduce((s, it) => s + (Number(it.amount) || 0), 0);
        cashbackBadge = `<span class="voucher-charge-pill" style="background:rgba(37,99,235,0.12); color:var(--col-asset); border-color:rgba(37,99,235,0.35);">💰 캐시백완료 +${fmtNum(cbTot)}원</span>`;
      } else if (Number(tx.benefit) > 0 && bTypeTx === 'discount') {
        const moCb = typeof findMonthlyCheckCardCashbackTx === 'function'
          ? findMonthlyCheckCardCashbackTx(tx.payInst, tx.payProd, (tx.date || '').slice(0, 7))
          : null;
        cashbackBadge = moCb
          ? `<span class="voucher-charge-pill" style="background:rgba(37,99,235,0.10); color:var(--col-asset); border-color:rgba(37,99,235,0.30);">💰 월캐시백완료</span>`
          : `<span class="voucher-charge-pill" style="background:rgba(217,119,6,0.12); color:#d97706; border-color:rgba(217,119,6,0.35);">💰 캐시백대기 +${fmtNum(tx.benefit)}원</span>`;
      }
    }
    const effNetAmt = cInfo.isCancelled ? Math.max(0, (Number(tx.netAmount) || 0) - cInfo.cancelAmount) : (Number(tx.netAmount) || 0);
    const amtHtml = cInfo.isFullCancel
      ? `<div class="log-amount cancelled-amt">-${fmtNum(tx.netAmount)}원</div>`
      : `<div class="log-amount" style="color:var(--col-expense);">-${fmtNum(effNetAmt)}원</div>`;
    return `
      <div class="log-row-item ${editingExpTxId === tx.id ? 'editing-row' : ''} ${cInfo.isFullCancel ? 'cancelled-row' : ''} ${tx.isExecuted ? 'is-executed' : ''}" data-edit-exptx="${tx.id}">
        <button type="button" class="exp-exec-dot-btn ${tx.isExecuted ? 'is-done' : ''}" data-exec-exptx="${tx.id}" title="${tx.isExecuted ? '실행 완료 (클릭하여 해제)' : '클릭하여 실행 완료 체크'}" aria-label="실행 여부 체크">✓</button>
        <div class="log-left">
          <div class="log-top-line">
            <span class="tx-badge" data-quick-exp-cat="${escE(tx.cat1)}" style="background:${getExpenseCatBadgeColor(tx.cat1)}; cursor:pointer;" title="클릭하여 '${escE(tx.cat1)}' 카테고리만 필터">${escE(tx.cat1)}</span>
            <span class="${tx.date === todayIso ? 'log-date-today' : ''}" style="font-size:11px; color:var(--text-muted); font-weight:700;">${escE(tx.date)}</span>
            <strong>${escE(tx.cat2)} › ${escE(tx.cat3)}</strong>
            <span style="font-size:11px; color:var(--text-muted);">(${escE(tx.user)})</span>${overseasBadge}${vChargeBadge}${proxyBadge}${cashbackBadge}${cancelBadge}
          </div>
          <div class="log-sub-line">${isSimpleMob
            ? `${escE(tx.payProd || tx.payInst)} · <strong class="ms-inline-amt ${cInfo.isFullCancel ? 'cancelled-amt' : ''}">-${fmtNum(cInfo.isFullCancel ? tx.netAmount : effNetAmt)}원</strong>${instTag}${fxLogTag}${discTag}${benTag}${marketTag}${vChargeSub}`
            : `${escE(tx.payInst)} · ${escE(tx.payProd)}${instTag}${fxLogTag}${discTag}${benTag}${marketTag}${vChargeSub}${tx.memo ? ` | ${escE(tx.memo)}` : ''}`}</div>
        </div>
        <div class="log-right">
          ${isSimpleMob
            ? `<div class="ms-log-memo">${tx.memo ? escE(tx.memo) : '<span style="color:var(--text-muted); font-weight:500;">적요 없음</span>'}</div>`
            : amtHtml}
          <button type="button" class="btn-copy" data-copy-exptx="${tx.id}">복사</button>
          <button type="button" class="btn-danger" data-del-exptx="${tx.id}">삭제</button>
        </div>
      </div>
    `;
  }).join('') + (typeof buildLoadMoreFooterHtml === 'function' ? buildLoadMoreFooterHtml('exp', visibleList.length, list.length) : '');

  if (typeof bindLoadMoreButton === 'function') bindLoadMoreButton(el, 'exp', renderExpRecentLogs);
  el.querySelectorAll('[data-quick-exp-cat]').forEach(badge => {
    badge.addEventListener('click', e => {
      e.stopPropagation();
      const catVal = badge.dataset.quickExpCat;
      const catSel = document.getElementById('expFilterCat');
      if (!catSel) return;
      catSel.value = (catSel.value === catVal) ? 'ALL' : catVal;
      if (typeof resetRecentLogLimit === 'function') resetRecentLogLimit('exp');
      renderExpRecentLogs();
    });
  });
  el.querySelectorAll('[data-edit-exptx]').forEach(row => {
    row.addEventListener('click', () => startEditExpTx(row.dataset.editExptx));
  });
  el.querySelectorAll('[data-exec-exptx]').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      const tx = (state.expenseTransactions || []).find(t => t && t.id === btn.dataset.execExptx);
      if (!tx) return;
      tx.isExecuted = !tx.isExecuted;
      saveState();
      renderExpRecentLogs();
    });
  });
  el.querySelectorAll('[data-copy-exptx]').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      const tx = (state.expenseTransactions || []).find(t => t.id === btn.dataset.copyExptx);
      if (!tx) return;
      editingExpTxId = null;
      document.getElementById('expEditBanner').style.display = 'none';
      closeExpCancelPanel();
      if (typeof closeExpProxySettlePanel === 'function') closeExpProxySettlePanel();
      if (typeof closeExpCashbackPanel === 'function') closeExpCashbackPanel();
      document.getElementById('expCancelEditBtn').style.display = 'none';
      document.getElementById('expSubmitBtn').textContent = '내역 저장하기';
      setExpDateValue(getTodayISO());
      syncUserDropdowns({ expUser: tx.user || (state.users[0] && state.users[0].name) || '본인' });
      refreshExpenseFormDropdowns({ cat1: tx.cat1, cat2: tx.cat2, cat3: tx.cat3, payType: tx.payType, payInst: tx.payInst, payProd: tx.payProd });
      setCommaVal('expAmountInput', tx.amount || '', false);
      document.getElementById('expInstVal').value = tx.installment || 1;
      expInterestFree = !!tx.interestFree;
      updateExpInstallmentLock();
      setExpDiscountUI(!!tx.discountApplied);
      if (tx.discountApplied) setCommaVal('expDiscountInput', tx.discountAmt || '', false);
      setExpBenefitMode(tx.benefitAuto !== false);
      if (!expBenefitAuto) setCommaVal('expBenefitInput', tx.benefit || 0, false);
      setExpOverseasUI(!!tx.isOverseas, false);
      if (tx.isOverseas) {
        setCommaVal('expForeignAmtInput', tx.foreignAmt || '', true);
        if (Number(tx.fxRate) > 0) setCommaVal('expFxRateInput', tx.fxRate, true);
      } else {
        if (document.getElementById('expForeignAmtInput')) document.getElementById('expForeignAmtInput').value = '';
      }
      const copyExclMatch = findCardPerfExclusionMatch(tx.payType, tx.payInst, tx.payProd, tx.cat1, tx.cat2, tx.cat3, !!tx.isOverseas);
      expPerfManualOverride = (tx.includePerf !== false) === Boolean(copyExclMatch);
      setExpPerfUI(tx.includePerf !== false, copyExclMatch, expPerfManualOverride);
      expIncludeTax = tx.includeTax !== false;
      setColorToggleBtn(document.getElementById('expTaxBtn'), expIncludeTax, '연말', '연말');
      expTradMarket = !!tx.isTradMarket;
      if (document.getElementById('expTradMarketBtn')) setColorToggleBtn(document.getElementById('expTradMarketBtn'), expTradMarket, '전통', '전통');
      setExpSyncBalUI(tx.syncAccountBalance !== false, true);
      setExpVoucherChargeUI(!!tx.isVoucherCharge, false, true);
      if (tx.isVoucherCharge) {
        refreshExpVoucherTargetDropdowns(tx.voucherGroup || '', tx.voucherItem || '');
        setCommaVal('expVoucherFaceInput', tx.voucherFaceValue > 0 ? tx.voucherFaceValue : '', false);
      } else if (document.getElementById('expVoucherFaceInput')) {
        document.getElementById('expVoucherFaceInput').value = '';
      }
      document.getElementById('expMemoInput').value = tx.memo || '';
      updateExpBenefitAndPreview();
      renderExpRecentLogs();
      window.scrollTo({ top: 0, behavior: 'smooth' });
      showToast('지출 내역이 입력폼에 복사되었습니다. 수정 후 저장하세요.');
    });
  });
  el.querySelectorAll('[data-del-exptx]').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      const id = btn.dataset.delExptx;
      const tx = (state.expenseTransactions || []).find(t => t.id === id);
      const linkedCbForDel = (tx && typeof getLinkedCashbacksForExp === 'function') ? getLinkedCashbacksForExp(tx) : [];
      const executeDelete = () => {
        if (tx) applyExpenseTransactionDelta(tx, -1);
        if (tx && linkedCbForDel.length && typeof deleteExpCheckCardCashback === 'function') {
          deleteExpCheckCardCashback(tx, true);
        }
        state.expenseTransactions = state.expenseTransactions.filter(t => t.id !== id);
        if (tx) recomputeCurBillCardBenefits(tx.payType, tx.payInst, tx.payProd, (tx.date || '').slice(0, 7));
        if (editingExpTxId === id) resetExpEditMode();
        if (typeof recomputeAllDerivedLedgers === 'function') {
          recomputeAllDerivedLedgers();
        } else {
          recomputeCardInstallmentDebt();
          if (typeof recomputePaymentCardHistoryFromLedger === 'function') recomputePaymentCardHistoryFromLedger();
          if (typeof recomputeNonSecAssetDetails === 'function') recomputeNonSecAssetDetails();
          if (typeof recomputeSecuritiesFromLedger === 'function') recomputeSecuritiesFromLedger();
          if (typeof syncPastMonthsAssetAndDebtHistory === 'function') syncPastMonthsAssetAndDebtHistory();
        }
        saveState();
        renderAll();
        showToast(linkedCbForDel.length ? '지출 내역과 연동된 캐시백 입금이 함께 삭제되었습니다.' : '지출 내역이 삭제되었습니다.');
      };
      if (tx && typeof openDeleteConfirmModal === 'function') {
        const instPart = (Number(tx.installment) || 1) > 1 ? ` (${tx.installment}개월 할부)` : '';
        const delRows = [
          { label: '날짜', value: tx.date || '-' },
          { label: '금액', value: `-${fmtNum(tx.netAmount ?? tx.amount)}원${instPart}`, highlight: true },
          { label: '카드사 · 상품명', value: `${tx.payInst || ''} · ${tx.payProd || ''}${tx.payType ? ` (${tx.payType})` : ''}`.trim() },
          { label: '분류', value: [tx.cat1, tx.cat2, tx.cat3].filter(Boolean).join(' › ') },
          { label: '적요 (메모)', value: (tx.memo || '').trim() || '-' }
        ];
        if (linkedCbForDel.length) {
          const cbSumDel = linkedCbForDel.reduce((s, it) => s + (Number(it.amount) || 0), 0);
          delRows.push({ label: '연동 캐시백 입금', value: `+${fmtNum(cbSumDel)}원 (함께 삭제 및 잔고 복원)` });
        }
        openDeleteConfirmModal({
          tag: '지출 삭제',
          title: '지출 내역을 삭제할까요?',
          rows: delRows
        }, executeDelete);
      } else {
        executeDelete();
      }
    });
  });
}

// Bind Expense Input & Filter Events
document.getElementById('expCat1').addEventListener('change', () => syncExpCat2());
document.getElementById('expCat2').addEventListener('change', () => syncExpCat3());
document.getElementById('expCat3').addEventListener('change', () => syncExpPerfAutoFromCard(true));
document.getElementById('expPayType').addEventListener('change', () => {
  const newPt = document.getElementById('expPayType').value;
  if (newPt === '포인트') {
    expIncludeTax = false;
    setColorToggleBtn(document.getElementById('expTaxBtn'), false, '연말', '연말');
  } else if (newPt === '상품권/선불' && !expOverseas) {
    expIncludeTax = true;
    setColorToggleBtn(document.getElementById('expTaxBtn'), true, '연말', '연말');
  }
  syncExpPayInst();
});
document.getElementById('expPayInst').addEventListener('change', () => syncExpPayProd());
document.getElementById('expPayProd').addEventListener('change', () => { updateExpInstallmentLock(); syncExpPerfAutoFromCard(true); });
document.getElementById('expAmountInput').addEventListener('input', () => { updateExpInstallmentLock(); updateExpBenefitAndPreview(); });

document.querySelectorAll('.quick-amt-btn[data-add-amt]').forEach(btn => {
  btn.addEventListener('click', () => {
    const inp = document.getElementById('expAmountInput');
    setCommaVal(inp, parseNum(inp.value) + (Number(btn.dataset.addAmt) || 0), false);
    updateExpInstallmentLock();
    updateExpBenefitAndPreview();
  });
});

document.getElementById('expInstDisplay').addEventListener('click', openInstWheelPicker);
document.getElementById('expInstFreeBtn').addEventListener('click', () => {
  if (document.getElementById('expInstFreeBtn').disabled) return;
  setExpInterestFreeUI(!expInterestFree, true);
  updateExpBenefitAndPreview();
});
document.getElementById('expBenefitAutoBtn').addEventListener('click', () => setExpBenefitMode(!expBenefitAuto));
document.getElementById('expBenefitInput').addEventListener('input', updateExpBenefitAndPreview);
document.getElementById('expDiscountToggleBtn').addEventListener('click', () => setExpDiscountUI(!expDiscountActive));
document.getElementById('expDiscountInput').addEventListener('input', updateExpBenefitAndPreview);
document.getElementById('expPerfBtn').addEventListener('click', () => {
  expPerfManualOverride = true;
  const matchedExcl = findCardPerfExclusionMatch(
    document.getElementById('expPayType').value,
    document.getElementById('expPayInst').value,
    document.getElementById('expPayProd').value,
    document.getElementById('expCat1').value,
    document.getElementById('expCat2').value,
    document.getElementById('expCat3').value,
    expOverseas
  );
  setExpPerfUI(!expIncludePerf, matchedExcl, true);
});
document.getElementById('expTaxBtn').addEventListener('click', () => setExpTaxUI(!expIncludeTax));
const expTradMarketBtnEl = document.getElementById('expTradMarketBtn');
if (expTradMarketBtnEl) expTradMarketBtnEl.addEventListener('click', () => setExpTradMarketUI(!expTradMarket));
const expOverseasBtnEl = document.getElementById('expOverseasBtn');
if (expOverseasBtnEl) expOverseasBtnEl.addEventListener('click', () => setExpOverseasUI(!expOverseas, true));
const expSyncBalBtnEl = document.getElementById('expSyncBalBtn');
if (expSyncBalBtnEl) expSyncBalBtnEl.addEventListener('click', () => setExpSyncBalUI(!expSyncAccountBalance));
const expVoucherChargeBtnEl = document.getElementById('expVoucherChargeBtn');
if (expVoucherChargeBtnEl) expVoucherChargeBtnEl.addEventListener('click', () => setExpVoucherChargeUI(!expVoucherCharge, true));
const expVoucherGroupEl = document.getElementById('expVoucherGroupSel');
if (expVoucherGroupEl) expVoucherGroupEl.addEventListener('change', () => syncExpVoucherItemDropdown());
const expVoucherItemEl = document.getElementById('expVoucherItemSel');
if (expVoucherItemEl) expVoucherItemEl.addEventListener('change', updateExpBenefitAndPreview);
const expVoucherFaceEl = document.getElementById('expVoucherFaceInput');
if (expVoucherFaceEl) expVoucherFaceEl.addEventListener('input', updateExpBenefitAndPreview);
const expForeignAmtInpEl = document.getElementById('expForeignAmtInput');
if (expForeignAmtInpEl) expForeignAmtInpEl.addEventListener('input', recalcKrwFromForeign);
const expFxRateInpEl = document.getElementById('expFxRateInput');
if (expFxRateInpEl) expFxRateInpEl.addEventListener('input', recalcKrwFromForeign);
const expMemoInpEl = document.getElementById('expMemoInput');
if (expMemoInpEl) expMemoInpEl.addEventListener('input', updateExpBenefitAndPreview);
document.getElementById('expCancelEditBtn').addEventListener('click', resetExpEditMode);
document.getElementById('expCancelEditTopBtn').addEventListener('click', resetExpEditMode);

const rerenderExpFilter = () => { if (typeof resetRecentLogLimit === 'function') resetRecentLogLimit('exp'); renderExpRecentLogs(); };
document.getElementById('expFilterCat').addEventListener('change', rerenderExpFilter);
const expFilterPayTypeEl = document.getElementById('expFilterPayType');
if (expFilterPayTypeEl) expFilterPayTypeEl.addEventListener('change', rerenderExpFilter);
const expFilterPayInstEl = document.getElementById('expFilterPayInst');
if (expFilterPayInstEl) expFilterPayInstEl.addEventListener('change', rerenderExpFilter);
document.getElementById('expFilterPay').addEventListener('change', rerenderExpFilter);
const expFilterUserEl = document.getElementById('expFilterUser');
if (expFilterUserEl) expFilterUserEl.addEventListener('change', rerenderExpFilter);
document.getElementById('expFilterDateMode').addEventListener('change', e => {
  if (typeof resetRecentLogLimit === 'function') resetRecentLogLimit('exp');
  if (e.target.value === 'custom' && !expFilterCustomDate) {
    expFilterCustomDate = getTodayISO();
    renderExpRecentLogs();
    openFullDatePicker(expFilterCustomDate, iso => { expFilterCustomDate = iso; rerenderExpFilter(); });
  } else if (e.target.value === 'custom_month') {
    const needOpen = !expFilterCustomMonth;
    if (!expFilterCustomMonth) expFilterCustomMonth = ymKey(state.currentYear, state.currentMonth);
    renderExpRecentLogs();
    if (needOpen && typeof openYearMonthPicker === 'function') {
      openYearMonthPicker(expFilterCustomMonth, ym => { expFilterCustomMonth = ym; rerenderExpFilter(); });
    }
  } else {
    renderExpRecentLogs();
  }
});
document.getElementById('expFilterDatePickBtn').addEventListener('click', () => {
  openFullDatePicker(expFilterCustomDate || getTodayISO(), iso => { expFilterCustomDate = iso; rerenderExpFilter(); });
});
const expMoPickBtn = document.getElementById('expFilterMonthPickBtn');
if (expMoPickBtn) {
  expMoPickBtn.addEventListener('click', () => {
    if (typeof openYearMonthPicker === 'function') {
      openYearMonthPicker(expFilterCustomMonth || ymKey(state.currentYear, state.currentMonth), ym => { expFilterCustomMonth = ym; rerenderExpFilter(); });
    }
  });
}
const expMoPrevBtn = document.getElementById('expFilterMonthPrev');
if (expMoPrevBtn) {
  expMoPrevBtn.addEventListener('click', () => {
    expFilterCustomMonth = shiftYMString(expFilterCustomMonth || ymKey(state.currentYear, state.currentMonth), -1);
    rerenderExpFilter();
  });
}
const expMoNextBtn = document.getElementById('expFilterMonthNext');
if (expMoNextBtn) {
  expMoNextBtn.addEventListener('click', () => {
    expFilterCustomMonth = shiftYMString(expFilterCustomMonth || ymKey(state.currentYear, state.currentMonth), 1);
    rerenderExpFilter();
  });
}
if (typeof bindRecentMemoSearchInput === 'function') {
  bindRecentMemoSearchInput('expFilterMemo', 'expFilterMemoClear', 'exp', renderExpRecentLogs);
}
document.getElementById('expFilterResetBtn').addEventListener('click', () => {
  document.getElementById('expFilterCat').value = 'ALL';
  if (document.getElementById('expFilterPayType')) document.getElementById('expFilterPayType').value = 'ALL';
  if (document.getElementById('expFilterPayInst')) document.getElementById('expFilterPayInst').value = 'ALL';
  document.getElementById('expFilterPay').value = 'ALL';
  if (document.getElementById('expFilterUser')) document.getElementById('expFilterUser').value = 'ALL';
  document.getElementById('expFilterDateMode').value = 'all';
  if (document.getElementById('expFilterMemo')) document.getElementById('expFilterMemo').value = '';
  expFilterCustomDate = '';
  expFilterCustomMonth = '';
  if (typeof resetRecentLogLimit === 'function') resetRecentLogLimit('exp');
  renderExpRecentLogs();
});
if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
  const expLandMql = window.matchMedia('(orientation: landscape) and (min-width: 720px)');
  const onExpLandChange = () => {
    if (document.getElementById('expRecentLogs')) renderExpRecentLogs();
  };
  if (typeof expLandMql.addEventListener === 'function') expLandMql.addEventListener('change', onExpLandChange);
  else if (typeof expLandMql.addListener === 'function') expLandMql.addListener(onExpLandChange);
}

document.getElementById('expEntryForm').addEventListener('submit', e => {
  e.preventDefault();
  const amt = parseNum(document.getElementById('expAmountInput').value);
  if (!(amt > 0)) { showToast('금액을 입력하세요.'); return; }
  const maxSafeAmt = typeof MAX_SAFE_KRW_INT !== 'undefined' ? MAX_SAFE_KRW_INT : 999999999999999;
  if (!Number.isSafeInteger(Math.round(amt)) || amt > maxSafeAmt) {
    showToast('입력 가능한 최대 금액(999조 원 이하 · 15자리)을 초과했습니다.', { type: 'warn' });
    return;
  }
  if (expVoucherCharge) {
    const vg = (document.getElementById('expVoucherGroupSel') && document.getElementById('expVoucherGroupSel').value) || '';
    const vi = (document.getElementById('expVoucherItemSel') && document.getElementById('expVoucherItemSel').value) || '';
    if (!vg || !vi) { showToast('충전할 상품권/선불 대상을 선택하세요.'); return; }
  }

  const discAmt = expDiscountActive ? (parseNum(document.getElementById('expDiscountInput').value) || 0) : 0;
  const netAmount = Math.max(0, amt - discAmt);

  const txObj = {
    id: editingExpTxId || `etx_${Date.now()}`,
    date: document.getElementById('expDateVal').value || getTodayISO(),
    user: document.getElementById('expUserSelect').value,
    cat1: document.getElementById('expCat1').value,
    cat2: document.getElementById('expCat2').value,
    cat3: document.getElementById('expCat3').value,
    payType: document.getElementById('expPayType').value,
    payInst: document.getElementById('expPayInst').value,
    payProd: document.getElementById('expPayProd').value,
    amount: amt,
    benefit: parseNum(document.getElementById('expBenefitInput').value) || 0,
    benefitAuto: expBenefitAuto,
    discountApplied: expDiscountActive,
    discountAmt: discAmt,
    netAmount,
    installment: Number(document.getElementById('expInstVal').value) || 1,
    interestFree: expInterestFree,
    includePerf: expIncludePerf,
    includeTax: expIncludeTax,
    isTradMarket: expTradMarket,
    ...(() => {
      const oCtx = resolveActiveOnnuriPayContext();
      return oCtx.active
        ? { isOnnuriPay: true, onnuriVoucherGroup: oCtx.group, onnuriVoucherItem: oCtx.item, installment: 1, interestFree: false }
        : { isOnnuriPay: false, onnuriVoucherGroup: '', onnuriVoucherItem: '' };
    })(),
    syncAccountBalance: document.getElementById('expPayType').value === '신용카드' ? false : expSyncAccountBalance,
    isVoucherCharge: expVoucherCharge,
    voucherGroup: expVoucherCharge ? ((document.getElementById('expVoucherGroupSel') && document.getElementById('expVoucherGroupSel').value) || '') : '',
    voucherItem: expVoucherCharge ? ((document.getElementById('expVoucherItemSel') && document.getElementById('expVoucherItemSel').value) || '') : '',
    voucherFaceValue: expVoucherCharge ? (() => { const f = parseNum(document.getElementById('expVoucherFaceInput') && document.getElementById('expVoucherFaceInput').value); return f > 0 ? f : netAmount; })() : 0,
    isOverseas: expOverseas || document.getElementById('expPayType').value === '외화계좌',
    foreignAmt: (expOverseas || document.getElementById('expPayType').value === '외화계좌') ? (parseNum(document.getElementById('expForeignAmtInput') && document.getElementById('expForeignAmtInput').value) || 0) : 0,
    fxRate: (expOverseas || document.getElementById('expPayType').value === '외화계좌') ? (parseNum(document.getElementById('expFxRateInput') && document.getElementById('expFxRateInput').value) || 0) : 0,
    fxCurrency: document.getElementById('expPayType').value === '외화계좌'
      ? ((typeof getLiveFxWallet === 'function' && getLiveFxWallet(document.getElementById('expPayInst').value, document.getElementById('expPayProd').value)?.currency)
        || (typeof inferCurrencyFromAccountName === 'function' ? inferCurrencyFromAccountName(document.getElementById('expPayProd').value) : 'USD'))
      : '',
    memo: document.getElementById('expMemoInput').value.trim(),
    createdAt: Date.now()
  };

  let prevTxForRecalc = null;
  if (editingExpTxId) {
    const idx = state.expenseTransactions.findIndex(t => t.id === editingExpTxId);
    if (idx >= 0) {
      prevTxForRecalc = state.expenseTransactions[idx];
      applyExpenseTransactionDelta(prevTxForRecalc, -1);
      txObj.createdAt = prevTxForRecalc.createdAt || Date.now();
      if (prevTxForRecalc.isExecuted) txObj.isExecuted = true;
      if (prevTxForRecalc.isCancelled) {
        txObj.isCancelled = true;
        txObj.cancelDate = prevTxForRecalc.cancelDate || prevTxForRecalc.date || txObj.date;
        txObj.cancelAmount = Math.min(txObj.netAmount, Math.max(0, Number(prevTxForRecalc.cancelAmount) || txObj.netAmount));
      }
      state.expenseTransactions[idx] = txObj;
    }
    applyExpenseTransactionDelta(txObj, +1);
    showToast('지출 내역이 수정되었습니다.');
  } else {
    state.expenseTransactions.push(txObj);
    applyExpenseTransactionDelta(txObj, +1);
    showToast('지출 내역이 저장되었습니다.');
  }

  recomputeCurBillCardBenefits(txObj.payType, txObj.payInst, txObj.payProd, (txObj.date || '').slice(0, 7));
  if (prevTxForRecalc && (prevTxForRecalc.payProd !== txObj.payProd || (prevTxForRecalc.date || '').slice(0, 7) !== (txObj.date || '').slice(0, 7))) {
    recomputeCurBillCardBenefits(prevTxForRecalc.payType, prevTxForRecalc.payInst, prevTxForRecalc.payProd, (prevTxForRecalc.date || '').slice(0, 7));
  }

  recomputeCardInstallmentDebt();
      if (typeof recomputePaymentCardHistoryFromLedger === 'function') recomputePaymentCardHistoryFromLedger();
      if (typeof recomputeNonSecAssetDetails === 'function') recomputeNonSecAssetDetails();
      if (typeof recomputeSecuritiesFromLedger === 'function') recomputeSecuritiesFromLedger();
      if (typeof syncPastMonthsAssetAndDebtHistory === 'function') syncPastMonthsAssetAndDebtHistory();
  saveState();
  resetExpEditMode();
  renderAll();
});

/* ================= EXPENSE CANCELLATION PANEL EVENTS (v36.48) ================= */
const expToggleCancelPanelBtnEl = document.getElementById('expToggleCancelPanelBtn');
if (expToggleCancelPanelBtnEl) {
  expToggleCancelPanelBtnEl.addEventListener('click', () => {
    if (!editingExpTxId) return;
    const tx = (state.expenseTransactions || []).find(t => t.id === editingExpTxId);
    if (!tx) return;
    const panel = document.getElementById('expCancelPanel');
    if (panel && panel.style.display !== 'none') closeExpCancelPanel();
    else openExpCancelPanel(tx);
  });
}
const expCloseCancelPanelBtnEl = document.getElementById('expCloseCancelPanelBtn');
if (expCloseCancelPanelBtnEl) expCloseCancelPanelBtnEl.addEventListener('click', closeExpCancelPanel);

const expCancelDateBtnEl = document.getElementById('expCancelDateBtn');
if (expCancelDateBtnEl) {
  expCancelDateBtnEl.addEventListener('click', () => {
    const cur = (document.getElementById('expCancelDateVal') && document.getElementById('expCancelDateVal').value) || getTodayISO();
    openFullDatePicker(cur, iso => setExpCancelDateValue(iso));
  });
}
const expCancelDateTodayBtnEl = document.getElementById('expCancelDateTodayBtn');
if (expCancelDateTodayBtnEl) expCancelDateTodayBtnEl.addEventListener('click', () => setExpCancelDateValue(getTodayISO()));

const expCancelFullAmtBtnEl = document.getElementById('expCancelFullAmtBtn');
if (expCancelFullAmtBtnEl) {
  expCancelFullAmtBtnEl.addEventListener('click', () => {
    if (!editingExpTxId) return;
    const tx = (state.expenseTransactions || []).find(t => t.id === editingExpTxId);
    if (!tx) return;
    setCommaVal('expCancelAmtInput', Number(tx.netAmount) || 0, false);
    updateExpCancelPreview();
  });
}
const expCancelAmtInputEl = document.getElementById('expCancelAmtInput');
if (expCancelAmtInputEl) expCancelAmtInputEl.addEventListener('input', updateExpCancelPreview);

const expApplyCancelBtnEl = document.getElementById('expApplyCancelBtn');
if (expApplyCancelBtnEl) {
  expApplyCancelBtnEl.addEventListener('click', () => {
    if (!editingExpTxId) return;
    const idx = (state.expenseTransactions || []).findIndex(t => t.id === editingExpTxId);
    if (idx < 0) return;
    const tx = state.expenseTransactions[idx];
    const net = Math.max(0, Number(tx.netAmount) || 0);
    const cDate = (document.getElementById('expCancelDateVal') && document.getElementById('expCancelDateVal').value) || getTodayISO();
    const rawAmt = parseNum(document.getElementById('expCancelAmtInput') && document.getElementById('expCancelAmtInput').value) || 0;
    const cAmt = Math.min(net, Math.max(0, rawAmt));
    if (!(cAmt > 0)) {
      showToast('취소 금액을 1원 이상 입력하세요.');
      return;
    }
    if (tx.date && cDate < tx.date) {
      showToast('취소 날짜는 원 결제일 이후로 선택하세요.');
      return;
    }

    // Reverse old delta, update cancellation state, apply new delta
    applyExpenseTransactionDelta(tx, -1);
    tx.isCancelled = true;
    tx.cancelDate = cDate;
    tx.cancelAmount = cAmt;
    applyExpenseTransactionDelta(tx, +1);

    recomputeCurBillCardBenefits(tx.payType, tx.payInst, tx.payProd, (tx.date || '').slice(0, 7));
    if (cDate.slice(0, 7) !== (tx.date || '').slice(0, 7)) {
      recomputeCurBillCardBenefits(tx.payType, tx.payInst, tx.payProd, cDate.slice(0, 7));
    }
    recomputeCardInstallmentDebt();
      if (typeof recomputePaymentCardHistoryFromLedger === 'function') recomputePaymentCardHistoryFromLedger();
      if (typeof recomputeNonSecAssetDetails === 'function') recomputeNonSecAssetDetails();
      if (typeof recomputeSecuritiesFromLedger === 'function') recomputeSecuritiesFromLedger();
      if (typeof syncPastMonthsAssetAndDebtHistory === 'function') syncPastMonthsAssetAndDebtHistory();
    saveState();
    resetExpEditMode();
    renderAll();
    const isFull = cAmt >= net;
    showToast(isFull
      ? `결제취소(${cDate})가 반영되었습니다.`
      : `부분취소(-${fmtNum(cAmt)}원 · ${cDate})가 반영되었습니다.`);
  });
}

const expUndoCancelBtnEl = document.getElementById('expUndoCancelBtn');
if (expUndoCancelBtnEl) {
  expUndoCancelBtnEl.addEventListener('click', () => {
    if (!editingExpTxId) return;
    const idx = (state.expenseTransactions || []).findIndex(t => t.id === editingExpTxId);
    if (idx < 0) return;
    const tx = state.expenseTransactions[idx];
    const prevCancelYM = (tx.cancelDate || '').slice(0, 7);

    applyExpenseTransactionDelta(tx, -1);
    tx.isCancelled = false;
    tx.cancelDate = '';
    tx.cancelAmount = 0;
    applyExpenseTransactionDelta(tx, +1);

    recomputeCurBillCardBenefits(tx.payType, tx.payInst, tx.payProd, (tx.date || '').slice(0, 7));
    if (prevCancelYM && prevCancelYM !== (tx.date || '').slice(0, 7)) {
      recomputeCurBillCardBenefits(tx.payType, tx.payInst, tx.payProd, prevCancelYM);
    }
    recomputeCardInstallmentDebt();
      if (typeof recomputePaymentCardHistoryFromLedger === 'function') recomputePaymentCardHistoryFromLedger();
      if (typeof recomputeNonSecAssetDetails === 'function') recomputeNonSecAssetDetails();
      if (typeof recomputeSecuritiesFromLedger === 'function') recomputeSecuritiesFromLedger();
      if (typeof syncPastMonthsAssetAndDebtHistory === 'function') syncPastMonthsAssetAndDebtHistory();
    saveState();
    resetExpEditMode();
    renderAll();
    showToast('결제취소가 해제되어 원래 결제 상태로 복구되었습니다.');
  });
}

const openSubBatchFromExpBtnEl = document.getElementById('openSubBatchFromExpBtn');
if (openSubBatchFromExpBtnEl) {
  openSubBatchFromExpBtnEl.addEventListener('click', () => {
    if (typeof openSubscriptionModal === 'function') openSubscriptionModal('batch');
  });
}


/* ================= PROXY PAYMENT SETTLEMENT ENGINE (v37.57 · 대리결제 분할·정산) ================= */
const LAST_PROXY_PAYOUT_ACCT_KEY = 'smartview_last_proxy_payout_acct';

function ensureProxySettleIncomeSubcat() {
  if (!state || !state.categories || !Array.isArray(state.categories.income)) return;
  const capIncCat = state.categories.income.find(c => c && (c.id === 'inc_4' || c.name === '양도·기타소득'));
  if (!capIncCat) return;
  if (!Array.isArray(capIncCat.subcategories)) capIncCat.subcategories = [];
  if (!capIncCat.subcategories.some(m => m && m.name === '결제정산')) {
    const etcAt = capIncCat.subcategories.findIndex(m => m && m.name === '기타/중고거래');
    const subObj = { id: `mid_prx_${Date.now().toString(36)}`, name: '결제정산', items: [] };
    if (etcAt >= 0) capIncCat.subcategories.splice(etcAt, 0, subObj);
    else capIncCat.subcategories.push(subObj);
  }
}

function resolveDefaultProxyUserName() {
  const users = Array.isArray(state.users) ? state.users.map(u => String((u && u.name) || '').trim()).filter(Boolean) : [];
  const exactProxy = users.find(u => u === '대리결제');
  if (exactProxy) return exactProxy;
  const likeProxy = users.find(u => /대리/.test(u));
  if (likeProxy) return likeProxy;
  const likeBiz = users.find(u => /회사|경비|정산/.test(u));
  if (likeBiz) return likeBiz;
  const likeEtc = users.find(u => u === '기타');
  if (likeEtc) return likeEtc;
  return '대리결제';
}

function getLinkedProxySettlementsForExp(tx) {
  if (!tx) return [];
  const list = state.incomeTransactions || [];
  return list.filter(it => {
    if (!it || !it.isProxySettlement) return false;
    if (it.sourceProxyExpId && it.sourceProxyExpId === tx.id) return true;
    if (tx.proxyGroupId && it.proxyGroupId && it.proxyGroupId === tx.proxyGroupId) return true;
    return false;
  });
}

function getEffectiveExpenseNetForProxy(tx) {
  if (!tx) return 0;
  const net = Math.max(0, Number(tx.netAmount) || 0);
  const cInfo = typeof getExpenseCancellationInfo === 'function' ? getExpenseCancellationInfo(tx) : { isCancelled: false, cancelAmount: 0 };
  if (cInfo.isCancelled) return Math.max(0, net - (Number(cInfo.cancelAmount) || 0));
  return net;
}

function calcProxySettleAmountByN(totalNet, splitN) {
  const tot = Math.max(0, Math.round(Number(totalNet) || 0));
  const n = Math.max(1, Math.min(99, Math.round(Number(splitN) || 1)));
  if (n <= 1) return { splitN: 1, myShare: 0, settleAmt: tot };
  const myShare = Math.round(tot / n);
  const settleAmt = Math.max(0, tot - myShare);
  return { splitN: n, myShare, settleAmt };
}

function setExpProxyDateValue(iso) {
  const val = iso || getTodayISO();
  const vEl = document.getElementById('expProxyDateVal');
  const dEl = document.getElementById('expProxyDateDisplay');
  if (vEl) vEl.value = val;
  if (dEl) dEl.textContent = formatCompactDateDisplay(val);
  updateExpProxySettlePreview();
}

function syncExpProxySplitPillUI(activeN) {
  document.querySelectorAll('.exp-proxy-split-btn').forEach(btn => {
    const n = Number(btn.dataset.proxyN) || 1;
    btn.classList.toggle('accent', n === activeN);
  });
}

function applyExpProxySplitN(nVal, updateAmtInput = true) {
  const n = Math.max(1, Math.min(99, Math.round(Number(nVal) || 1)));
  const nInp = document.getElementById('expProxySplitNInput');
  if (nInp && Number(nInp.value) !== n) nInp.value = String(n);
  syncExpProxySplitPillUI(n);
  if (updateAmtInput && editingExpTxId) {
    const tx = (state.expenseTransactions || []).find(t => t.id === editingExpTxId);
    if (tx) {
      const effNet = getEffectiveExpenseNetForProxy(tx);
      const { settleAmt } = calcProxySettleAmountByN(effNet, n);
      setCommaVal('expProxyAmtInput', settleAmt, false);
    }
  }
  updateExpProxySettlePreview();
}

function updateExpProxySettlePreview() {
  const box = document.getElementById('expProxyPreviewTxt');
  if (!box || !editingExpTxId) return;
  const tx = (state.expenseTransactions || []).find(t => t.id === editingExpTxId);
  if (!tx) return;

  const effNet = getEffectiveExpenseNetForProxy(tx);
  const splitN = Math.max(1, Math.min(99, Math.round(Number(document.getElementById('expProxySplitNInput')?.value) || 1)));
  const settleAmt = Math.max(0, parseNum(document.getElementById('expProxyAmtInput')?.value) || 0);
  const proxyUser = (document.getElementById('expProxyUserSel')?.value || resolveDefaultProxyUserName()).trim();
  const primaryUser = (state.users && state.users[0] && state.users[0].name) || '본인';
  const myUser = (tx.user && tx.user !== proxyUser) ? tx.user : primaryUser;
  const acctVal = (document.getElementById('expProxyAcctSel')?.value || '').trim();
  const acctLabel = acctVal ? acctVal.replace('|', ' ') : '입금계좌 미지정';
  const doSplit = !!document.getElementById('expProxySplitExpChk')?.checked;
  const settleDate = document.getElementById('expProxyDateVal')?.value || getTodayISO();
  const escP = s => (typeof escapeHtml === 'function' ? escapeHtml(s) : String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'));

  const lblEl = document.getElementById('expProxySplitExpLbl');
  if (lblEl) {
    lblEl.textContent = (splitN === 1 || settleAmt >= effNet)
      ? `원본 지출의 사용자를 [${proxyUser}]로 변경 (전액 대리결제 처리)`
      : `원본 지출을 [${myUser}] 내 몫과 [${proxyUser}] 대리결제 몫으로 자동 분할`;
  }

  if (!(settleAmt > 0)) {
    box.innerHTML = `<span style="color:var(--col-expense);">정산 실입금액을 1원 이상 입력하세요.</span>`;
    return;
  }

  let expLine = '';
  if (!doSplit) {
    expLine = `원본 지출 금액·사용자 유지 (${escP(tx.user || primaryUser)} · ${fmtNum(effNet)}원) · 정산완료 표시만 반영`;
  } else if (settleAmt >= effNet) {
    expLine = `<strong>[전액 대리결제]</strong> 원본 지출 사용자 → <strong style="color:var(--col-teal);">${escP(proxyUser)}</strong> 변경 (${fmtNum(effNet)}원 유지)`;
  } else {
    const myShare = effNet - settleAmt;
    expLine = `<strong>[지출 자동 분할]</strong> ${escP(myUser)} <strong>${fmtNum(myShare)}원</strong> + ${escP(proxyUser)} <strong style="color:var(--col-teal);">${fmtNum(settleAmt)}원</strong> (카드대금·실적·혜택 합계 동일)`;
  }

  const incLine = `<strong>[결제정산 입금]</strong> ${escP(settleDate)} · 양도·기타소득 › 결제정산 <strong style="color:var(--col-income);">+${fmtNum(settleAmt)}원</strong> (${escP(proxyUser)} · ${escP(acctLabel)} · 연말정산 제외)`;
  box.innerHTML = `<div>${expLine}</div><div style="margin-top:3px;">${incLine}</div>`;
}

function openExpProxySettlePanel(tx) {
  const panel = document.getElementById('expProxySettlePanel');
  if (!panel || !tx) return;
  if (tx.isVoucherCharge) {
    showToast('상품권·선불 충전 내역은 대리결제 정산 대상이 아닙니다.');
    return;
  }
  const cInfo = typeof getExpenseCancellationInfo === 'function' ? getExpenseCancellationInfo(tx) : { isCancelled: false, isFullCancel: false };
  if (cInfo.isFullCancel) {
    showToast('전액 결제취소된 내역은 대리결제 정산할 수 없습니다.');
    return;
  }

  closeExpCancelPanel();
  if (typeof closeExpCashbackPanel === 'function') closeExpCashbackPanel();
  ensureProxySettleIncomeSubcat();
  panel.style.display = '';

  const effNet = getEffectiveExpenseNetForProxy(tx);
  const escP = s => (typeof escapeHtml === 'function' ? escapeHtml(s) : String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'));

  // 1. Populate payout account dropdown (banks + CMA)
  const acctSel = document.getElementById('expProxyAcctSel');
  if (acctSel) {
    const liqAccts = typeof getRegisteredLiquidAccounts === 'function' ? getRegisteredLiquidAccounts(true) : [];
    let lastSavedAcct = '';
    try { lastSavedAcct = localStorage.getItem(LAST_PROXY_PAYOUT_ACCT_KEY) || ''; } catch (e) {}
    const hasLast = lastSavedAcct && liqAccts.some(a => `${a.bank}|${a.account}` === lastSavedAcct);
    const defaultAcct = hasLast
      ? lastSavedAcct
      : (() => {
          const cmaFirst = liqAccts.find(a => a.isSecurities && /CMA/i.test(a.account));
          if (cmaFirst) return `${cmaFirst.bank}|${cmaFirst.account}`;
          const nonCash = liqAccts.find(a => a.bank !== '현금');
          return nonCash ? `${nonCash.bank}|${nonCash.account}` : '';
        })();

    acctSel.innerHTML = `<option value="">입금 계좌 미지정</option>` + liqAccts.map(a => {
      const val = `${a.bank}|${a.account}`;
      const live = typeof getLiveCashBalanceForAccount === 'function' ? getLiveCashBalanceForAccount(a.bank, a.account) : null;
      const balTxt = live ? ` (잔고 ${fmtNum(live.balance)}원)` : '';
      return `<option value="${escP(val)}"${val === defaultAcct ? ' selected' : ''}>${escP(a.bank)} · ${escP(a.account)}${a.isSecurities ? ' [CMA]' : ''}${balTxt}</option>`;
    }).join('');
  }

  // 2. Populate proxy user dropdown
  const defaultProxyUser = resolveDefaultProxyUserName();
  const userSel = document.getElementById('expProxyUserSel');
  if (userSel) {
    const uNames = [...new Set([...(state.users || []).map(u => String((u && u.name) || '').trim()), defaultProxyUser].filter(Boolean))];
    userSel.innerHTML = uNames.map(u => `<option value="${escP(u)}"${u === defaultProxyUser ? ' selected' : ''}>${escP(u)}</option>`).join('');
    userSel.value = defaultProxyUser;
  }

  // 3. Existing linked settlements info
  const existingBox = document.getElementById('expProxyExistingBox');
  const linkedIncs = getLinkedProxySettlementsForExp(tx);
  const alreadySettledSum = linkedIncs.reduce((s, it) => s + (Number(it.amount) || 0), 0);
  if (existingBox) {
    if (linkedIncs.length > 0) {
      existingBox.style.display = '';
      const rem = Math.max(0, effNet - alreadySettledSum);
      const rowsTxt = linkedIncs.map(it => `${escP(it.date)} +${fmtNum(it.amount)}원 (${escP(it.bank ? `${it.bank} ${it.account}` : '계좌미지정')})`).join(' / ');
      existingBox.innerHTML = `<strong style="color:var(--col-teal);">✓ 기등록 결제정산 ${linkedIncs.length}건 (합계 +${fmtNum(alreadySettledSum)}원${tx.user === defaultProxyUser && rem > 0 ? ` · 미정산 잔액 ${fmtNum(rem)}원` : ''})</strong><br>${rowsTxt}`;
    } else {
      existingBox.style.display = 'none';
      existingBox.innerHTML = '';
    }
  }

  // 4. Default split mode & checkbox state
  const isAlreadyProxyUser = (tx.user || '') === defaultProxyUser;
  const splitChk = document.getElementById('expProxySplitExpChk');
  if (splitChk) {
    splitChk.checked = !isAlreadyProxyUser && !cInfo.isCancelled;
    splitChk.disabled = !!cInfo.isCancelled;
  }

  const memoInp = document.getElementById('expProxyMemoInput');
  if (memoInp) memoInp.value = '';

  const initN = isAlreadyProxyUser ? 1 : 2;
  setExpProxyDateValue(getTodayISO());
  applyExpProxySplitN(initN, true);

  // If already proxy user and partially settled previously, default remaining amount
  if (isAlreadyProxyUser && alreadySettledSum > 0 && effNet > alreadySettledSum) {
    setCommaVal('expProxyAmtInput', effNet - alreadySettledSum, false);
    updateExpProxySettlePreview();
  }
}

function closeExpProxySettlePanel() {
  const panel = document.getElementById('expProxySettlePanel');
  if (panel) panel.style.display = 'none';
}

const expToggleProxySettleBtnEl = document.getElementById('expToggleProxySettleBtn');
if (expToggleProxySettleBtnEl) {
  expToggleProxySettleBtnEl.addEventListener('click', () => {
    if (!editingExpTxId) return;
    const tx = (state.expenseTransactions || []).find(t => t.id === editingExpTxId);
    if (!tx) return;
    const panel = document.getElementById('expProxySettlePanel');
    if (panel && panel.style.display !== 'none') closeExpProxySettlePanel();
    else openExpProxySettlePanel(tx);
  });
}

const expCloseProxySettleBtnEl = document.getElementById('expCloseProxySettleBtn');
if (expCloseProxySettleBtnEl) expCloseProxySettleBtnEl.addEventListener('click', closeExpProxySettlePanel);

document.querySelectorAll('.exp-proxy-split-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    applyExpProxySplitN(Number(btn.dataset.proxyN) || 1, true);
  });
});

const expProxySplitNInputEl = document.getElementById('expProxySplitNInput');
if (expProxySplitNInputEl) {
  expProxySplitNInputEl.addEventListener('input', () => {
    const rawN = parseInt(expProxySplitNInputEl.value, 10);
    if (Number.isFinite(rawN) && rawN >= 1) {
      applyExpProxySplitN(Math.min(99, rawN), true);
    }
  });
}

const expProxyDateBtnEl = document.getElementById('expProxyDateBtn');
if (expProxyDateBtnEl) {
  expProxyDateBtnEl.addEventListener('click', () => {
    const cur = document.getElementById('expProxyDateVal')?.value || getTodayISO();
    openFullDatePicker(cur, iso => setExpProxyDateValue(iso));
  });
}
const expProxyDateTodayBtnEl = document.getElementById('expProxyDateTodayBtn');
if (expProxyDateTodayBtnEl) expProxyDateTodayBtnEl.addEventListener('click', () => setExpProxyDateValue(getTodayISO()));

const expProxyRecalcAmtBtnEl = document.getElementById('expProxyRecalcAmtBtn');
if (expProxyRecalcAmtBtnEl) {
  expProxyRecalcAmtBtnEl.addEventListener('click', () => {
    const curN = Math.max(1, Math.min(99, Math.round(Number(document.getElementById('expProxySplitNInput')?.value) || 1)));
    applyExpProxySplitN(curN, true);
  });
}

['expProxyAmtInput', 'expProxyAcctSel', 'expProxyUserSel', 'expProxySplitExpChk'].forEach(elId => {
  const el = document.getElementById(elId);
  if (!el) return;
  el.addEventListener(elId === 'expProxyAmtInput' ? 'input' : 'change', updateExpProxySettlePreview);
});

const expApplyProxySettleBtnEl = document.getElementById('expApplyProxySettleBtn');
if (expApplyProxySettleBtnEl) {
  expApplyProxySettleBtnEl.addEventListener('click', () => {
    if (!editingExpTxId) return;
    const idx = (state.expenseTransactions || []).findIndex(t => t.id === editingExpTxId);
    if (idx < 0) return;
    const tx = state.expenseTransactions[idx];
    if (tx.isVoucherCharge) {
      showToast('상품권·선불 충전 내역은 대리결제 정산 대상이 아닙니다.');
      return;
    }
    const cInfo = typeof getExpenseCancellationInfo === 'function' ? getExpenseCancellationInfo(tx) : { isCancelled: false, isFullCancel: false };
    if (cInfo.isFullCancel) {
      showToast('전액 취소된 지출은 정산할 수 없습니다.');
      return;
    }

    const effNet = getEffectiveExpenseNetForProxy(tx);
    const splitN = Math.max(1, Math.min(99, Math.round(Number(document.getElementById('expProxySplitNInput')?.value) || 1)));
    const settleAmt = Math.round(Math.max(0, parseNum(document.getElementById('expProxyAmtInput')?.value) || 0));
    if (!(settleAmt > 0)) {
      showToast('정산 실입금액을 1원 이상 입력하세요.');
      return;
    }

    const settleDate = document.getElementById('expProxyDateVal')?.value || getTodayISO();
    const acctVal = (document.getElementById('expProxyAcctSel')?.value || '').trim();
    const [payoutBank, payoutAcct] = acctVal ? acctVal.split('|') : ['', ''];
    const proxyUser = (document.getElementById('expProxyUserSel')?.value || resolveDefaultProxyUserName()).trim() || '대리결제';
    const doSplit = !!document.getElementById('expProxySplitExpChk')?.checked && !cInfo.isCancelled;
    const customMemo = (document.getElementById('expProxyMemoInput')?.value || '').trim();

    if (acctVal) {
      try { localStorage.setItem(LAST_PROXY_PAYOUT_ACCT_KEY, acctVal); } catch (e) {}
    }

    // Ensure proxyUser exists in state.users if user explicitly picked '대리결제'
    if (Array.isArray(state.users) && !state.users.some(u => u && u.name === proxyUser)) {
      state.users.push({ id: `usr_${Date.now().toString(36)}`, name: proxyUser, color: '#0d9488', note: '대리결제 정산용' });
    }
    ensureProxySettleIncomeSubcat();

    const primaryUser = (state.users && state.users[0] && state.users[0].name) || '본인';
    const baseMemo = String(tx.memo || '').trim();
    const baseLabel = baseMemo || [tx.cat2, tx.cat3].filter(Boolean).join(' ') || tx.cat1 || '대리결제';
    const groupId = tx.proxyGroupId || `prxg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const newIncId = `itx_prx_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    let sourceExpId = tx.id;
    let actionSummary = '';

    if (doSplit) {
      if (settleAmt >= effNet) {
        // 전액 대리결제: 원본 지출의 사용자만 대리결제로 전환 (금액/카드대금/실적/혜택 100% 보존)
        tx.user = proxyUser;
        tx.isProxyExpense = true;
        tx.isProxySettled = true;
        tx.proxySplitN = 1;
        tx.proxyGroupId = groupId;
        sourceExpId = tx.id;
        actionSummary = `원본 지출 → [${proxyUser}] 전액 전환`;
      } else {
        // N명 분할: 원본 지출을 내 몫(본인) + 대리결제 몫 2건으로 정확히 분할 (합계 100% 보존)
        const origNet = Math.max(0, Number(tx.netAmount) || 0);
        const origDisc = tx.discountApplied ? Math.max(0, Number(tx.discountAmt) || 0) : 0;
        const origBen = Math.max(0, Number(tx.benefit) || 0);
        const origForeign = tx.isOverseas ? Math.max(0, Number(tx.foreignAmt) || 0) : 0;

        const proxyNet = settleAmt;
        const myNet = origNet - proxyNet;
        const ratio = origNet > 0 ? (proxyNet / origNet) : 0;

        const proxyDisc = origDisc > 0 ? Math.round(origDisc * ratio) : 0;
        const myDisc = Math.max(0, origDisc - proxyDisc);
        const proxyAmt = proxyNet + proxyDisc;
        const myAmt = myNet + myDisc;

        const proxyBen = origBen > 0 ? Math.round(origBen * ratio) : 0;
        const myBen = Math.max(0, origBen - proxyBen);

        const proxyForeign = origForeign > 0 ? Number((origForeign * ratio).toFixed(2)) : 0;
        const myForeign = origForeign > 0 ? Number(Math.max(0, origForeign - proxyForeign).toFixed(2)) : 0;

        const myUser = (tx.user && tx.user !== proxyUser) ? tx.user : primaryUser;
        const { settleAmt: exactAutoAmt } = calcProxySettleAmountByN(origNet, splitN);
        const isExactSplit = splitN >= 2 && exactAutoAmt === proxyNet;
        const myTag = isExactSplit ? `(내 몫 1/${splitN})` : '(내 몫)';
        const proxyTag = isExactSplit ? `(대리결제 ${splitN - 1}/${splitN})` : '(대리결제)';

        applyExpenseTransactionDelta(tx, -1);

        const proxyTx = JSON.parse(JSON.stringify(tx));
        proxyTx.id = `etx_prx_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        proxyTx.user = proxyUser;
        proxyTx.amount = proxyAmt;
        proxyTx.discountAmt = proxyDisc;
        proxyTx.discountApplied = proxyDisc > 0;
        proxyTx.netAmount = proxyNet;
        proxyTx.benefit = proxyBen;
        proxyTx.benefitAuto = false;
        if (proxyTx.isOverseas) proxyTx.foreignAmt = proxyForeign;
        proxyTx.memo = baseMemo ? `${baseMemo} ${proxyTag}` : proxyTag;
        proxyTx.isProxyExpense = true;
        proxyTx.isProxySettled = true;
        proxyTx.proxySplitN = splitN;
        proxyTx.proxyGroupId = groupId;
        proxyTx.createdAt = (Number(tx.createdAt) || Date.now()) + 1;

        tx.user = myUser;
        tx.amount = myAmt;
        tx.discountAmt = myDisc;
        tx.discountApplied = myDisc > 0;
        tx.netAmount = myNet;
        tx.benefit = myBen;
        tx.benefitAuto = false;
        if (tx.isOverseas) tx.foreignAmt = myForeign;
        tx.memo = baseMemo ? `${baseMemo} ${myTag}` : myTag;
        tx.proxyGroupId = groupId;

        state.expenseTransactions.splice(idx + 1, 0, proxyTx);
        applyExpenseTransactionDelta(tx, +1);
        applyExpenseTransactionDelta(proxyTx, +1);
        sourceExpId = proxyTx.id;
        actionSummary = `지출 분할(${myUser} ${fmtNum(myNet)}원 / ${proxyUser} ${fmtNum(proxyNet)}원)`;
      }
    } else {
      tx.isProxySettled = true;
      tx.proxyGroupId = groupId;
      sourceExpId = tx.id;
      actionSummary = `기존 지출 정산완료 표시`;
    }

    const splitNote = splitN >= 2 ? ` (${splitN}명 분할)` : ' (전액)';
    const finalIncMemo = customMemo || `[대리결제 정산] ${baseLabel}${splitNote}`;

    if (!Array.isArray(state.incomeTransactions)) state.incomeTransactions = [];
    state.incomeTransactions.push({
      id: newIncId,
      date: settleDate,
      user: proxyUser,
      cat1: '양도·기타소득',
      cat2: '결제정산',
      bank: payoutBank || '',
      account: payoutAcct || '',
      amount: settleAmt,
      includeTax: false,
      isProxySettlement: true,
      sourceProxyExpId: sourceExpId,
      proxyGroupId: groupId,
      memo: finalIncMemo,
      createdAt: Date.now()
    });

    if (typeof recomputeAllDerivedLedgers === 'function') {
      recomputeAllDerivedLedgers();
    } else {
      recomputeCardInstallmentDebt();
      if (typeof recomputePaymentCardHistoryFromLedger === 'function') recomputePaymentCardHistoryFromLedger();
      if (typeof recomputeNonSecAssetDetails === 'function') recomputeNonSecAssetDetails();
      if (typeof recomputeSecuritiesFromLedger === 'function') recomputeSecuritiesFromLedger();
      if (typeof syncPastMonthsAssetAndDebtHistory === 'function') syncPastMonthsAssetAndDebtHistory();
    }

    saveState();
    resetExpEditMode();
    renderAll();

    const acctToast = payoutBank ? ` → ${payoutBank} ${payoutAcct}` : '';
    showToast(`대리결제 정산 완료: ${actionSummary} · 결제정산 +${fmtNum(settleAmt)}원${acctToast}`, { duration: 4200 });
  });
}


/* ================= CHECK CARD CASHBACK PANEL UI (v37.69 · 건별 캐시백 입금 연동) ================= */
function setExpCashbackDateValue(iso) {
  const val = iso || getTodayISO();
  const vEl = document.getElementById('expCashbackDateVal');
  const dEl = document.getElementById('expCashbackDateDisplay');
  if (vEl) vEl.value = val;
  if (dEl) dEl.textContent = formatCompactDateDisplay(val);
  updateExpCashbackPreview();
}

function updateExpCashbackPreview() {
  const box = document.getElementById('expCashbackPreviewTxt');
  if (!box || !editingExpTxId) return;
  const tx = (state.expenseTransactions || []).find(t => t.id === editingExpTxId);
  if (!tx) return;

  const cbAmt = Math.round(Math.max(0, parseNum(document.getElementById('expCashbackAmtInput')?.value) || 0));
  const cbDate = document.getElementById('expCashbackDateVal')?.value || getTodayISO();
  const acctVal = (document.getElementById('expCashbackAcctSel')?.value || '').trim();
  const [bName, aName] = acctVal ? acctVal.split('|') : ['', ''];
  const escC = s => (typeof escapeHtml === 'function' ? escapeHtml(s) : String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'));

  if (!(cbAmt > 0)) {
    box.innerHTML = `<span style="color:var(--col-expense);">캐시백 실입금액을 1원 이상 입력하세요.</span>`;
    return;
  }

  let acctLine = '입금 계좌 미지정 (수입 [카드캐시백]만 기록)';
  if (bName && aName) {
    const live = typeof getLiveCashBalanceForAccount === 'function' ? getLiveCashBalanceForAccount(bName, aName) : null;
    if (live) {
      const existing = typeof getLinkedCashbacksForExp === 'function' ? (getLinkedCashbacksForExp(tx)[0] || null) : null;
      const sameAcctPrev = (existing && existing.bank === bName && existing.account === aName) ? (Number(existing.amount) || 0) : 0;
      const nextBal = live.balance - sameAcctPrev + cbAmt;
      acctLine = `${escC(bName)} ${escC(aName)} 잔고 ${fmtNum(live.balance)}원 → <strong style="color:var(--col-income);">${fmtNum(nextBal)}원</strong>`;
    } else {
      acctLine = `${escC(bName)} ${escC(aName)} 계좌 연동 (기준점 미설정)`;
    }
  }
  const uName = tx.user || (state.users && state.users[0] && state.users[0].name) || '본인';
  box.innerHTML = `
    <div><strong>[카드캐시백 입금]</strong> ${escC(cbDate)} · 양도·기타소득 › 카드캐시백 <strong style="color:var(--col-income);">+${fmtNum(cbAmt)}원</strong> (${escC(uName)} · 연말정산 제외)</div>
    <div style="margin-top:3px;"><strong>[계좌 잔고 연동]</strong> ${acctLine}</div>
  `;
}

function openExpCashbackPanel(tx) {
  const panel = document.getElementById('expCashbackPanel');
  if (!panel || !tx) return;
  if (tx.payType !== '체크카드') {
    showToast('체크카드 지출 내역만 캐시백 입금 처리가 가능합니다.');
    return;
  }
  if (tx.isVoucherCharge) {
    showToast('상품권·선불 충전 내역은 캐시백 입금 대상이 아닙니다.');
    return;
  }
  const cInfo = typeof getExpenseCancellationInfo === 'function' ? getExpenseCancellationInfo(tx) : { isCancelled: false, isFullCancel: false };
  if (cInfo.isFullCancel) {
    showToast('전액 결제취소된 내역은 캐시백 입금할 수 없습니다.');
    return;
  }

  closeExpCancelPanel();
  if (typeof closeExpProxySettlePanel === 'function') closeExpProxySettlePanel();
  if (typeof ensureCheckCardCashbackIncomeSubcat === 'function') ensureCheckCardCashbackIncomeSubcat();
  panel.style.display = '';

  const escC = s => (typeof escapeHtml === 'function' ? escapeHtml(s) : String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'));
  const linked = typeof getLinkedCashbacksForExp === 'function' ? getLinkedCashbacksForExp(tx) : [];
  const existing = linked[0] || null;
  const usageYM = (tx.date || '').slice(0, 7);
  const monthlyCb = typeof findMonthlyCheckCardCashbackTx === 'function'
    ? findMonthlyCheckCardCashbackTx(tx.payInst, tx.payProd, usageYM)
    : null;

  const titleEl = document.getElementById('expCashbackPanelTitle');
  if (titleEl) {
    titleEl.textContent = existing
      ? `💰 체크카드 캐시백 완료 (${existing.date} · +${fmtNum(existing.amount)}원)`
      : `💰 체크카드 캐시백 입금 (${tx.payInst || ''} ${tx.payProd || ''})`;
  }

  const existBox = document.getElementById('expCashbackExistingBox');
  if (existBox) {
    const notes = [];
    if (existing) {
      notes.push(`<strong style="color:var(--col-asset);">✓ 캐시백 입금 완료:</strong> ${escC(existing.date)} · +${fmtNum(existing.amount)}원 (${escC(existing.bank ? `${existing.bank} ${existing.account}` : '계좌미지정')})`);
    }
    if (monthlyCb) {
      notes.push(`<span style="color:#d97706; font-weight:700;">※ ${escC(usageYM)} 월별 일괄 캐시백(+${fmtNum(monthlyCb.amount)}원 · ${escC(monthlyCb.date)})이 이미 등록되어 있습니다. 중복 입금에 유의하세요.</span>`);
    }
    if (notes.length) {
      existBox.style.display = '';
      existBox.innerHTML = notes.join('<br>');
    } else {
      existBox.style.display = 'none';
      existBox.innerHTML = '';
    }
  }

  const acctSel = document.getElementById('expCashbackAcctSel');
  if (acctSel) {
    const liqAccts = typeof getRegisteredLiquidAccounts === 'function' ? getRegisteredLiquidAccounts(true) : [];
    const defAcct = existing
      ? { bank: existing.bank || '', account: existing.account || '' }
      : (typeof getDefaultCheckCashbackAccount === 'function' ? getDefaultCheckCashbackAccount(tx.payInst, tx.payProd) : { bank: '', account: '' });
    const defVal = (defAcct.bank && defAcct.account) ? `${defAcct.bank}|${defAcct.account}` : '';
    acctSel.innerHTML = `<option value="">입금 계좌 미지정 (수입만 기록)</option>` + liqAccts.map(a => {
      const val = `${a.bank}|${a.account}`;
      const live = typeof getLiveCashBalanceForAccount === 'function' ? getLiveCashBalanceForAccount(a.bank, a.account) : null;
      const balTxt = live ? ` (잔고 ${fmtNum(live.balance)}원)` : '';
      return `<option value="${escC(val)}"${val === defVal ? ' selected' : ''}>${escC(a.bank)} · ${escC(a.account)}${a.isSecurities ? ' [CMA]' : ''}${balTxt}</option>`;
    }).join('');
  }

  const undoBtn = document.getElementById('expUndoCashbackBtn');
  if (undoBtn) undoBtn.style.display = existing ? '' : 'none';
  const applyBtn = document.getElementById('expApplyCashbackBtn');
  if (applyBtn) applyBtn.textContent = existing ? '캐시백 수정' : '캐시백 입금 반영';

  const defaultAmt = existing
    ? (Number(existing.amount) || 0)
    : Math.max(0, (Number(tx.benefit) || 0) - (cInfo.isCancelled ? (Number(cInfo.cancelBenefit) || 0) : 0));
  setCommaVal('expCashbackAmtInput', defaultAmt > 0 ? defaultAmt : '', false);
  const memoInp = document.getElementById('expCashbackMemoInput');
  if (memoInp) memoInp.value = existing ? (existing.memo || '') : '';
  setExpCashbackDateValue(existing ? existing.date : getTodayISO());
}

function closeExpCashbackPanel() {
  const panel = document.getElementById('expCashbackPanel');
  if (panel) panel.style.display = 'none';
}

const expToggleCashbackBtnEl = document.getElementById('expToggleCashbackBtn');
if (expToggleCashbackBtnEl) {
  expToggleCashbackBtnEl.addEventListener('click', () => {
    if (!editingExpTxId) return;
    const tx = (state.expenseTransactions || []).find(t => t.id === editingExpTxId);
    if (!tx) return;
    const panel = document.getElementById('expCashbackPanel');
    if (panel && panel.style.display !== 'none') closeExpCashbackPanel();
    else openExpCashbackPanel(tx);
  });
}

const expCloseCashbackBtnEl = document.getElementById('expCloseCashbackBtn');
if (expCloseCashbackBtnEl) expCloseCashbackBtnEl.addEventListener('click', closeExpCashbackPanel);

const expCashbackDateBtnEl = document.getElementById('expCashbackDateBtn');
if (expCashbackDateBtnEl) {
  expCashbackDateBtnEl.addEventListener('click', () => {
    const cur = document.getElementById('expCashbackDateVal')?.value || getTodayISO();
    openFullDatePicker(cur, iso => setExpCashbackDateValue(iso));
  });
}
const expCashbackDateTodayBtnEl = document.getElementById('expCashbackDateTodayBtn');
if (expCashbackDateTodayBtnEl) expCashbackDateTodayBtnEl.addEventListener('click', () => setExpCashbackDateValue(getTodayISO()));

const expCashbackAutoAmtBtnEl = document.getElementById('expCashbackAutoAmtBtn');
if (expCashbackAutoAmtBtnEl) {
  expCashbackAutoAmtBtnEl.addEventListener('click', () => {
    if (!editingExpTxId) return;
    const tx = (state.expenseTransactions || []).find(t => t.id === editingExpTxId);
    if (!tx) return;
    const cInfo = typeof getExpenseCancellationInfo === 'function' ? getExpenseCancellationInfo(tx) : { isCancelled: false, cancelBenefit: 0 };
    const autoAmt = Math.max(0, (Number(tx.benefit) || 0) - (cInfo.isCancelled ? (Number(cInfo.cancelBenefit) || 0) : 0));
    setCommaVal('expCashbackAmtInput', autoAmt > 0 ? autoAmt : '', false);
    updateExpCashbackPreview();
  });
}

['expCashbackAmtInput', 'expCashbackAcctSel'].forEach(elId => {
  const el = document.getElementById(elId);
  if (!el) return;
  el.addEventListener(elId === 'expCashbackAmtInput' ? 'input' : 'change', updateExpCashbackPreview);
});

const expApplyCashbackBtnEl = document.getElementById('expApplyCashbackBtn');
if (expApplyCashbackBtnEl) {
  expApplyCashbackBtnEl.addEventListener('click', () => {
    if (!editingExpTxId) return;
    const tx = (state.expenseTransactions || []).find(t => t.id === editingExpTxId);
    if (!tx) return;
    const cbAmt = Math.round(Math.max(0, parseNum(document.getElementById('expCashbackAmtInput')?.value) || 0));
    if (!(cbAmt > 0)) {
      showToast('캐시백 실입금액을 1원 이상 입력하세요.');
      return;
    }
    const cbDate = document.getElementById('expCashbackDateVal')?.value || getTodayISO();
    const acctVal = (document.getElementById('expCashbackAcctSel')?.value || '').trim();
    const [bName, aName] = acctVal ? acctVal.split('|') : ['', ''];
    const memoVal = String(document.getElementById('expCashbackMemoInput')?.value || '').trim();

    if (typeof saveExpCheckCardCashback === 'function') {
      saveExpCheckCardCashback({ expTx: tx, date: cbDate, bank: bName, account: aName, amount: cbAmt, memo: memoVal });
    }
    resetExpEditMode();
    renderAll();
    const acctMsg = bName ? ` → ${bName} ${aName}` : '';
    showToast(`체크카드 캐시백 +${fmtNum(cbAmt)}원 입금${acctMsg} 반영 완료`, { duration: 3600 });
  });
}

const expUndoCashbackBtnEl = document.getElementById('expUndoCashbackBtn');
if (expUndoCashbackBtnEl) {
  expUndoCashbackBtnEl.addEventListener('click', () => {
    if (!editingExpTxId) return;
    const tx = (state.expenseTransactions || []).find(t => t.id === editingExpTxId);
    if (!tx) return;
    if (typeof deleteExpCheckCardCashback === 'function' && deleteExpCheckCardCashback(tx)) {
      resetExpEditMode();
      renderAll();
      showToast('체크카드 캐시백 입금이 취소되고 계좌 잔고가 복원되었습니다.');
    }
  });
}
