/* js/01-state.js — 저장소 키, 카테고리 트리, 기본 데이터, state 로드/저장, 계좌·카드 자동분류 동기화 */

const STORAGE_KEY = 'smartview_v36_state';
const IDB_DB_NAME = 'smartview_v36_db';
const IDB_DB_VERSION = 1;
const IDB_STORE_NAME = 'app_state';
const IDB_STATE_KEY = 'primary_state';
const SAVE_DEBOUNCE_MS = 180;
const GEMINI_API_STORAGE_KEY = 'smartview_gemini_api_cfg';
const PROXY_URL_STORAGE_KEY = 'smartview_proxy_url';
const DATA_GO_KR_KEY_STORAGE = 'smartview_datagokr_api_key';

const SECTION_META = {
  income:  { key: 'income',  label: '소득현황', colorVar: 'var(--col-income)'  },
  expense: { key: 'expense', label: '소비현황', colorVar: 'var(--col-expense)' },
  asset:   { key: 'asset',   label: '자산현황', colorVar: 'var(--col-asset)'   },
  debt:    { key: 'debt',    label: '부채현황', colorVar: 'var(--col-debt)'    }
};

let reorderMode = false;
let activeInputType = 'expense'; // 'expense' | 'income' | 'securities' | 'assetdebt'
let editingExpTxId = null;
let expBenefitAuto = true;

const EXPENSE_CAT_TREE = {
  '식비': {
    '외식': ['점심식사', '저녁식사', '회식/모임', '배달음식'],
    '카페/간식': ['커피/음료', '베이커리', '편의점'],
    '장보기': ['대형마트', '온라인장보기', '식재료']
  },
  '주거/통신': {
    '공과금/관리': ['관리비', '전기/가스', '수도/난방'],
    '통신/구독': ['휴대폰요금', '인터넷/TV', 'OTT/구독']
  },
  '교통/차량': {
    '차량유지': ['주유/충전', '정비/세차', '주차/통행료', '보험/세금'],
    '대중교통': ['지하철/버스', '택시', 'KTX/항공']
  },
  '여가/취미': {
    '골프/운동': ['스크린골프', '필드라운딩', '헬스/PT', '용품구매'],
    '여행/문화': ['숙박/여행', '캠핑', '영화/공연', '도서']
  },
  '쇼핑': {
    '온라인': ['쇼핑몰', '상품권'],
    '오프라인': ['대형마트', '마트', '백화점', '편의점', '로드샵']
  },
  '생활/의료': {
    '생활': ['생활비', '잡비'],
    '의료': ['종합병원', '일반병원', '한의원', '약국']
  },
  '세금/납부': {
    '세금': ['국세', '지방세', '과태료'],
    '납부': ['연회비', '수수료', '연체료'],
    '경조': ['경사', '조사']
  }
};
let editingIncTxId = null;
let expIncludePerf = true;
let expIncludeTax = true;
let incIncludeTax = true;
let incFilterCustomDate = '';
let incFilterCustomMonth = '';

const INCOME_CAT_TREE = {
  '근로소득': ['정기급여', '상여/성과급', '초과/수당', '기타근로'],
  '금융소득': ['배당금', '채권이자', '예적금 이자', 'CMA/RP 이자'],
  '사업소득': ['임대월세', '전월세전환 가상수익', '부업/프리랜서', '관리비정산'],
  '양도·기타소득': ['증권 매매차익', '부동산 양도차익', '외화 환차익', '세금환급', '결제정산', '카드캐시백', '기타/중고거래'],
  '연금소득': ['국민연금(공적연금)', '연금저축', 'IRP/퇴직연금']
};

const ASSET_CAT_TREE = {
  '부동산': ['오피스텔', '아파트', '토지/분양권'],
  '증권 (주식/ETF)': ['국내주식/ETF', 'ISA', '해외주식'],
  '연금 (연금저축/IRP)': ['연금저축', 'IRP', '퇴직연금(DC)'],
  '예적금': ['정기예금', '적금', '청약저축'],
  '유동성 (입출금/CMA)': ['입출금통장', 'CMA/파킹통장', '현금'],
  '대체/기타자산': ['금현물', '디지털자산']
};

const DEBT_CAT_TREE = {
  '임대보증금': ['전세보증금', '월세보증금'],
  '일반대출': ['신용대출', '주택담보대출', '전세자금대출', '마이너스통장'],
  '카드할부': ['무이자할부', '유이자할부']
};
let editingDebtTxId = null;
let editingAssetTxId = null;
let editingSecTxId = null;
let editingGenLogId = null;

function getDefaultPaymentHierarchy() {
  return [];
}

const USER_COLOR_PALETTE = ['#2563eb', '#16a34a', '#f04452', '#d97706', '#7c3aed', '#0d9488', '#475569'];

function getDefaultUsers() {
  return [
    { id: 'usr_1', name: '본인', color: '#2563eb', note: '' }
  ];
}

function getDefaultInvestAccounts() {
  return [];
}

function getDefaultAccountHierarchy() {
  return [];
}

function getDefaultAssetDetails() {
  return [
    { catId: 'ast_re',   type: 'realestate', name: '부동산',            color: '#2563eb', items: [], accountMeta: {} },
    { catId: 'ast_sec',  type: 'securities', name: '증권 (주식/ETF)',   color: '#16a34a', baseItems: [], items: [], accountMeta: {} },
    { catId: 'ast_pen',  type: 'pension',    name: '연금 (연금저축/IRP)', color: '#7c3aed', baseItems: [], items: [], accountMeta: {} },
    { catId: 'ast_dep',  type: 'deposit',    name: '예적금',            color: '#d97706', items: [], accountMeta: {} },
    { catId: 'ast_cash', type: 'cash',       name: '유동성 (입출금/CMA)', color: '#0d9488', items: [], accountMeta: {} },
    { catId: 'ast_etc',  type: 'etc',        name: '대체/기타자산',     color: '#e11d48', items: [], accountMeta: {} }
  ];
}

function isInvestmentEtcSubName(name) {
  return /금현물|디지털자산|가상자산|코인|원자재|미술품|수집품/i.test(String(name || '').trim());
}

// v38.00: 증권 CMA 계좌 예수금은 유동성(입출금/CMA)으로 분리 집계 (연금 계좌 제외)
function isCmaSecuritiesAccount(accountName, groupCatId) {
  if (groupCatId === 'ast_pen') return false;
  return /CMA/i.test(String(accountName || ''));
}

function calcAssetGroupTotal(group) {
  if (!group || !group.items) return 0;
  if (group.type === 'realestate') return group.items.reduce((s, it) => s + (Number(it.currentValue) || 0), 0);
  if (group.type === 'deposit' || group.type === 'cash') return group.items.reduce((s, it) => s + (Number(it.balance) || 0), 0);
  const stockSum = Math.round(group.items.reduce((s, it) => s + (Number(it.qty) || 0) * (Number(it.curPrice) || 0), 0));
  const cashSum = Object.entries(group.accountMeta || {}).reduce((s, [k, m]) => {
    const acctName = k.includes('|') ? k.split('|').slice(1).join('|') : k;
    if (group.catId === 'ast_sec' && isCmaSecuritiesAccount(acctName, group.catId)) return s;
    return s + (Number(m && m.cash) || 0);
  }, 0);
  const npsSum = group.type === 'pension' ? (Number(group.nationalPensionTotal) || 0) : 0;
  const prepaidSum = group.type === 'etc'
    ? (group.prepaidItems || []).reduce((s, it) => s + Math.max(0, Number(it.balance) || 0), 0)
    : 0;
  const fxSum = group.type === 'etc'
    ? (group.fxItems || []).reduce((s, it) => s + Math.max(0, Number(it.evalKrw) || 0), 0)
    : 0;
  const mileageSum = group.type === 'etc'
    ? Math.max(0, Number(group.mileageTotalStats && group.mileageTotalStats.includedEvalKrw) || 0)
    : 0;
  const receivableSum = group.type === 'etc'
    ? (group.receivableItems || []).reduce((s, it) => s + (!it.isDisposed && Number(it.balance) > 0 ? Math.round(Number(it.balance) || 0) : 0), 0)
    : 0;
  return stockSum + cashSum + npsSum + prepaidSum + fxSum + mileageSum + receivableSum;
}

function getDefaultTaxCategoryRules() {
  return {
    insurance: [],
    medical: [],
    transit: [],
    culture: [],
    market: [],
    education: [],
    donation: [],
    rent: [],
    excluded: [],
    marketKeywords: ['시장', '전통시장', '온누리', '중앙시장']
  };
}

function ensureTaxCategoryRules(targetState) {
  if (!targetState) return;
  const def = getDefaultTaxCategoryRules();
  if (!targetState.taxCategoryRules || typeof targetState.taxCategoryRules !== 'object') {
    targetState.taxCategoryRules = def;
  }
  const r = targetState.taxCategoryRules;
  ['insurance', 'medical', 'transit', 'culture', 'market', 'education', 'donation', 'rent', 'excluded'].forEach(k => {
    if (!Array.isArray(r[k])) r[k] = [];
  });
  // v36.66: 기존 excluded에 '보험료'가 매핑되어 있으면 최초 1회 insurance 버킷에도 자동 시드
  if (!r._insuranceSeeded && r.insurance.length === 0) {
    const insMatches = (r.excluded || []).filter(p => /보험료/.test(String(p || '')));
    if (insMatches.length) {
      r.insurance = insMatches.slice();
    }
    r._insuranceSeeded = true;
  }
  if (!Array.isArray(r.marketKeywords)) {
    r.marketKeywords = def.marketKeywords.slice();
  }
  if (!targetState.taxExtraInputs || typeof targetState.taxExtraInputs !== 'object') {
    targetState.taxExtraInputs = {};
  }
}


function getDefaultTaxRates() {
  return {
    domDividendTaxPct: 15.4,
    forDividendTaxPct: 15.0,
    lowDepositTaxPct: 1.4,
    finTaxThreshold: 20000000,
    mileageUnitKrw: 15,
    includeMileageInNetWorth: false
  };
}

function ensureTaxRates(targetState) {
  const def = getDefaultTaxRates();
  if (!targetState) return def;
  const cur = (targetState.taxRates && typeof targetState.taxRates === 'object') ? targetState.taxRates : {};
  const toNonNeg = (v, fb) => {
    const n = Number(v);
    return (v !== undefined && v !== null && v !== '' && Number.isFinite(n) && n >= 0) ? n : fb;
  };
  targetState.taxRates = {
    domDividendTaxPct: Math.min(100, toNonNeg(cur.domDividendTaxPct, def.domDividendTaxPct)),
    forDividendTaxPct: Math.min(100, toNonNeg(cur.forDividendTaxPct, def.forDividendTaxPct)),
    lowDepositTaxPct: Math.min(100, toNonNeg(cur.lowDepositTaxPct, def.lowDepositTaxPct)),
    finTaxThreshold: Math.max(0, Math.round(toNonNeg(cur.finTaxThreshold, def.finTaxThreshold))),
    mileageUnitKrw: Math.min(10000, toNonNeg(cur.mileageUnitKrw, def.mileageUnitKrw)),
    includeMileageInNetWorth: cur.includeMileageInNetWorth === true
  };
  return targetState.taxRates;
}


function ensureSubscriptionsState(targetState) {
  if (!targetState) return [];
  if (!Array.isArray(targetState.subscriptions)) targetState.subscriptions = [];
  if (!Array.isArray(targetState.subscriptionDismissed)) targetState.subscriptionDismissed = [];
  return targetState.subscriptions;
}

function normalizeSalaryHistoryEntry(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const cs = Math.max(0, Math.round(Number(raw.contractSalary) || 0));
  const rawN = Number(raw.divN);
  const divN = (Number.isFinite(rawN) && rawN >= 1 && rawN <= 24) ? Number(rawN.toFixed(2)) : 12;
  const status = raw.status === 'pending' ? 'pending' : 'confirmed';
  const rawExp = raw.expectedRaisePct;
  const expectedRaisePct = (rawExp !== null && rawExp !== undefined && rawExp !== '' && Number.isFinite(Number(rawExp)))
    ? Math.max(-99, Math.min(1000, Number(Number(rawExp).toFixed(2))))
    : null;
  const rawPct = Number(raw.bonusPct);
  const bonusPct = (Number.isFinite(rawPct) && rawPct >= 0) ? Math.min(2000, Number(rawPct.toFixed(2))) : 0;
  const bonusAmount = Math.max(0, Math.round(Number(raw.bonusAmount) || 0));
  const rawRetro = Math.round(Number(raw.retroMonths) || 0);
  const retroMonths = Math.max(0, Math.min(12, rawRetro));
  const memo = String(raw.memo || '').trim();
  if (!(cs > 0) && !(bonusPct > 0) && !(bonusAmount > 0) && expectedRaisePct === null && !memo) return null;
  return {
    contractSalary: cs,
    divN,
    status,
    expectedRaisePct,
    bonusPct,
    bonusAmount,
    retroMonths,
    memo,
    updatedAt: Number(raw.updatedAt) || Date.now()
  };
}

function ensureSalaryHistory(targetState) {
  if (!targetState) return {};
  const src = (targetState.salaryHistory && typeof targetState.salaryHistory === 'object' && !Array.isArray(targetState.salaryHistory))
    ? targetState.salaryHistory
    : {};
  const clean = {};
  Object.entries(src).forEach(([yk, val]) => {
    const yStr = String(yk || '').trim();
    if (!/^\d{4}$/.test(yStr)) return;
    const norm = normalizeSalaryHistoryEntry(val);
    if (norm) clean[yStr] = norm;
  });
  targetState.salaryHistory = clean;
  return targetState.salaryHistory;
}

function getDefaultState() {
  const now = new Date();
  const s = {
    currentYear: now.getFullYear(),
    currentMonth: now.getMonth() + 1,
    currentDay: now.getDate(),
    lastPriceSync: null,
    rentConversionRate: 0,
    taxRates: getDefaultTaxRates(),
    users: getDefaultUsers(),
    virtualIncomeTransactions: [],
    investAccounts: [],
    secTransactions: [],
    expenseTransactions: [],
    annualSalaryOverride: 0,
    salaryHistory: {},
    nationalPensionBase: { amount: 0, asOfDate: '', memo: '' },
    nationalPensionVoluntary: [],
    taxCategoryRules: getDefaultTaxCategoryRules(),
    taxExtraInputs: {},
    payrollRecords: [],
    incomeTransactions: [],
    debtTransactions: [],
    assetTransactions: [],
    leaseContracts: [],
    fxTransactions: [],
    cashflowRules: [],
    cashflowSkips: {},
    subscriptions: [],
    subscriptionDismissed: [],
    cashflowConfig: { cmaAccountKey: '', creditLineId: '' },
    fxRatesCache: {},
    fxRatesSyncedAt: '',
    logs: [],
    categories: {
      income: [
        { id: 'inc_1', name: '근로소득', history: {}, subcategories: [], reason: '' },
        { id: 'inc_2', name: '금융소득', history: {}, subcategories: [], reason: '' },
        { id: 'inc_3', name: '사업소득', history: {}, subcategories: [], reason: '' },
        { id: 'inc_4', name: '양도·기타소득', history: {}, subcategories: [], reason: '' },
        { id: 'inc_5', name: '연금소득', history: {}, subcategories: [], reason: '' }
      ],
      expense: [
        { id: 'exp_1', name: '식비',     history: {}, subcategories: [], reason: '' },
        { id: 'exp_2', name: '주거/통신', history: {}, subcategories: [], reason: '' },
        { id: 'exp_3', name: '교통/차량', history: {}, subcategories: [], reason: '' },
        { id: 'exp_4', name: '여가/취미', history: {}, subcategories: [], reason: '' },
        { id: 'exp_5', name: '쇼핑',      history: {}, subcategories: [], reason: '' },
        { id: 'exp_6', name: '생활/의료', history: {}, subcategories: [], reason: '' },
        { id: 'exp_7', name: '세금/납부', history: {}, subcategories: [], reason: '' }
      ],
      asset: [
        { id: 'ast_re',   name: '부동산',            history: {}, subcategories: [], reason: '' },
        { id: 'ast_sec',  name: '증권 (주식/ETF)',   history: {}, subcategories: [], reason: '' },
        { id: 'ast_pen',  name: '연금 (연금저축/IRP)', history: {}, subcategories: [], reason: '' },
        { id: 'ast_dep',  name: '예적금',            history: {}, subcategories: [], reason: '' },
        { id: 'ast_cash', name: '유동성 (입출금/CMA)', history: {}, subcategories: [], reason: '' },
        { id: 'ast_etc',  name: '대체/기타자산',     history: {}, subcategories: [], reason: '' }
      ],
      debt: [
        { id: 'dbt_1', name: '임대보증금', history: {}, subcategories: [], reason: '' },
        { id: 'dbt_2', name: '일반대출', history: {}, subcategories: [], reason: '' },
        { id: 'dbt_3', name: '카드할부', history: {}, subcategories: [], reason: '' }
      ]
    },
    paymentHierarchy: [],
    accountHierarchy: [],
    assetDetails: getDefaultAssetDetails()
  };
  return s;
}

function normalizeLoadedState(parsed) {
  if (!parsed || typeof parsed !== 'object') return null;
  if (!parsed.assetDetails || !parsed.investAccounts || !Array.isArray(parsed.secTransactions)) return null;
  if (!Array.isArray(parsed.expenseTransactions)) parsed.expenseTransactions = [];
  if (!Array.isArray(parsed.incomeTransactions)) parsed.incomeTransactions = [];
  if (!Array.isArray(parsed.debtTransactions)) parsed.debtTransactions = [];
  if (!Array.isArray(parsed.virtualIncomeTransactions)) parsed.virtualIncomeTransactions = [];
  if (!Array.isArray(parsed.assetTransactions)) parsed.assetTransactions = [];
  if (!Array.isArray(parsed.leaseContracts)) parsed.leaseContracts = [];
  if (!Array.isArray(parsed.fxTransactions)) parsed.fxTransactions = [];
  if (!parsed.fxRatesCache || typeof parsed.fxRatesCache !== 'object') parsed.fxRatesCache = {};
  if (typeof parsed.fxRatesSyncedAt !== 'string') parsed.fxRatesSyncedAt = '';
  if (typeof parsed.rentConversionRate !== 'number') parsed.rentConversionRate = 0;
  if (!Array.isArray(parsed.accountHierarchy)) parsed.accountHierarchy = [];
  if (!Array.isArray(parsed.users) || !parsed.users.length) parsed.users = getDefaultUsers();
  if (!Array.isArray(parsed.payrollRecords)) parsed.payrollRecords = [];
  if (typeof parsed.annualSalaryOverride !== 'number') parsed.annualSalaryOverride = 0;
  if (!parsed.nationalPensionBase || typeof parsed.nationalPensionBase !== 'object') {
    parsed.nationalPensionBase = { amount: 0, asOfDate: '', memo: '' };
  }
  if (!Array.isArray(parsed.nationalPensionVoluntary)) parsed.nationalPensionVoluntary = [];
  if (typeof parsed.currentDay !== 'number' || parsed.currentDay < 1) {
    parsed.currentDay = new Date().getDate();
  }
  ensureTaxCategoryRules(parsed);
  ensureTaxRates(parsed);
  ensureSubscriptionsState(parsed);
  ensureSalaryHistory(parsed);
  if (!parsed.cashflowConfig || typeof parsed.cashflowConfig !== 'object') {
    parsed.cashflowConfig = { cmaAccountKey: '', creditLineId: '' };
  }
  if (!parsed.userSettlementRatios || typeof parsed.userSettlementRatios !== 'object') {
    parsed.userSettlementRatios = {};
  }
  return parsed;
}

let state = loadState();
/* ================= AUTO-SYNC APP DATE TO REAL TODAY (v37.30) ================= */
let _lastAutoSyncedRealDate = '';

function syncAppDateToTodayIfNeeded(force = false, opts = {}) {
  if (typeof state === 'undefined' || !state) return false;
  const now = new Date();
  const ny = now.getFullYear();
  const nm = now.getMonth() + 1;
  const nd = now.getDate();
  const mm = String(nm).padStart(2, '0');
  const dd = String(nd).padStart(2, '0');
  const realTodayIso = `${ny}-${mm}-${dd}`;

  if (!force && _lastAutoSyncedRealDate === realTodayIso) return false;
  _lastAutoSyncedRealDate = realTodayIso;

  const changed =
    Number(state.currentYear) !== ny ||
    Number(state.currentMonth) !== nm ||
    Number(state.currentDay) !== nd;

  const alignTempDateVars = () => {
    try { if (typeof tempYear !== 'undefined') tempYear = ny; } catch (e) {}
    try { if (typeof tempMonth !== 'undefined') tempMonth = nm; } catch (e) {}
    try { if (typeof tempDay !== 'undefined') tempDay = nd; } catch (e) {}
  };

  if (!changed) {
    if (force) alignTempDateVars();
    return false;
  }

  state.currentYear = ny;
  state.currentMonth = nm;
  state.currentDay = nd;
  alignTempDateVars();

  const doRecompute = opts.recompute !== false;
  const doSave = opts.save !== false;
  const doRender = opts.render !== false;

  if (doRecompute && typeof recomputeAllDerivedLedgers === 'function') {
    recomputeAllDerivedLedgers();
  }
  if (doSave && typeof saveState === 'function') {
    saveState();
  }
  if (doRender && typeof renderAll === 'function') {
    renderAll();
  }
  if (opts.toast && typeof showToast === 'function') {
    showToast(`날짜가 바뀌어 기준일을 오늘(${ny}.${mm}.${dd})로 자동 동기화했습니다.`);
  }
  return true;
}


function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const normalized = normalizeLoadedState(JSON.parse(raw));
      if (normalized) return normalized;
    }
  } catch (e) {}
  return getDefaultState();
}

function ensureCategoryHierarchy(targetState) {
  if (!targetState || !targetState.categories) return;
  // v36.45 Migration: rename '신용/담보대출' -> '일반대출' across saved categories, transactions, and account tags
  (targetState.categories.debt || []).forEach(cat => {
    if (cat.id === 'dbt_2' && cat.name === '신용/담보대출') {
      cat.name = '일반대출';
    }
  });
  (targetState.debtTransactions || []).forEach(tx => {
    if (tx && tx.category === '신용/담보대출') tx.category = '일반대출';
  });
  (targetState.accountHierarchy || []).forEach(inst => {
    (inst.products || []).forEach(prod => {
      if (Array.isArray(prod.hashtags)) {
        prod.hashtags = prod.hashtags.map(t => (t === '#신용/담보대출' || t === '신용/담보대출') ? '#일반대출' : t);
      }
    });
  });
  let uidSeq = 1;
  const mkId = prefix => `${prefix}_${Date.now()}_${uidSeq++}`;

  ['income', 'expense', 'asset', 'debt'].forEach(sec => {
    (targetState.categories[sec] || []).forEach(cat => {
      if (!Array.isArray(cat.subcategories)) {
        cat.subcategories = [];
        if (sec === 'expense' && EXPENSE_CAT_TREE[cat.name]) {
          Object.entries(EXPENSE_CAT_TREE[cat.name]).forEach(([midName, smallArr]) => {
            cat.subcategories.push({
              id: mkId('mid'),
              name: midName,
              items: (smallArr || []).map(sn => ({ id: mkId('sm'), name: sn }))
            });
          });
        } else if (sec === 'income' && INCOME_CAT_TREE[cat.name]) {
          (INCOME_CAT_TREE[cat.name] || []).forEach(midName => {
            cat.subcategories.push({ id: mkId('mid'), name: midName, items: [] });
          });
        } else if (sec === 'asset' && ASSET_CAT_TREE[cat.name]) {
          (ASSET_CAT_TREE[cat.name] || []).forEach(midName => {
            cat.subcategories.push({ id: mkId('mid'), name: midName, items: [] });
          });
        } else if (sec === 'debt' && DEBT_CAT_TREE[cat.name]) {
          (DEBT_CAT_TREE[cat.name] || []).forEach(midName => {
            cat.subcategories.push({ id: mkId('mid'), name: midName, items: [] });
          });
        }
      } else {
        cat.subcategories.forEach(mid => {
          if (!mid.id) mid.id = mkId('mid');
          if (!Array.isArray(mid.items)) mid.items = [];
          mid.items = mid.items.map(sm => (typeof sm === 'string' ? { id: mkId('sm'), name: sm } : (sm.id ? sm : { id: mkId('sm'), name: sm.name || '' })));
        });
      }
    });
  });
  // v36.86 / v37.57: Ensure '외화 환차익' & '결제정산' subcategories exist under '양도·기타소득' (inc_4)
  const capIncCat = (targetState.categories.income || []).find(c => c.id === 'inc_4' || c.name === '양도·기타소득');
  if (capIncCat && Array.isArray(capIncCat.subcategories)) {
    if (!capIncCat.subcategories.some(m => m && m.name === '외화 환차익')) {
      const insertAt = capIncCat.subcategories.findIndex(m => m && m.name === '세금환급');
      const fxSub = { id: mkId('mid'), name: '외화 환차익', items: [] };
      if (insertAt >= 0) capIncCat.subcategories.splice(insertAt, 0, fxSub);
      else capIncCat.subcategories.push(fxSub);
    }
    if (!capIncCat.subcategories.some(m => m && m.name === '결제정산')) {
      const etcAt = capIncCat.subcategories.findIndex(m => m && m.name === '기타/중고거래');
      const prxSub = { id: mkId('mid'), name: '결제정산', items: [] };
      if (etcAt >= 0) capIncCat.subcategories.splice(etcAt, 0, prxSub);
      else capIncCat.subcategories.push(prxSub);
    }
    if (!capIncCat.subcategories.some(m => m && m.name === '카드캐시백')) {
      const etcAt2 = capIncCat.subcategories.findIndex(m => m && m.name === '기타/중고거래');
      const cbkSub = { id: mkId('mid'), name: '카드캐시백', items: [] };
      if (etcAt2 >= 0) capIncCat.subcategories.splice(etcAt2, 0, cbkSub);
      else capIncCat.subcategories.push(cbkSub);
    }
  }
  ensureTaxCategoryRules(targetState);
}

/* ================= ACCOUNT HIERARCHY & #HASHTAG AUTO-CLASSIFICATION ENGINE (v25) ================= */
function normalizeHashtags(raw) {
  const arr = Array.isArray(raw) ? raw : String(raw || '').split(/[\s,]+/);
  const seen = new Set();
  const out = [];
  arr.forEach(t => {
    const cleaned = String(t || '').trim().replace(/^#+/, '');
    if (!cleaned) return;
    const tag = `#${cleaned}`;
    if (!seen.has(tag)) { seen.add(tag); out.push(tag); }
  });
  return out;
}

function resolveProductClassification(hashtags, targetState = state) {
  const tags = normalizeHashtags(hashtags);
  if (!tags.length) return null;
  const catsObj = (targetState && targetState.categories) || {};

  // 1st priority: match against 자산 / 부채 중분류 (subcategories)
  for (const rawTag of tags) {
    const key = rawTag.replace(/^#/, '').trim();
    for (const sec of ['asset', 'debt']) {
      for (const cat of (catsObj[sec] || [])) {
        const mid = (cat.subcategories || []).find(m => m.name === key);
        if (mid) {
          const isPension = sec === 'asset' && (cat.id === 'ast_pen' || cat.name.includes('연금'));
          const isSecurities = sec === 'asset' && (cat.id === 'ast_sec' || isPension || cat.name.includes('증권'));
          return {
            section: sec,
            sectionLabel: sec === 'asset' ? '자산' : '부채',
            catId: cat.id,
            catName: cat.name,
            subName: mid.name,
            matchedTag: rawTag,
            isSecurities,
            isPension
          };
        }
      }
    }
  }

  // 2nd fallback: match against 자산 / 부채 대분류 name
  for (const rawTag of tags) {
    const key = rawTag.replace(/^#/, '').trim();
    for (const sec of ['asset', 'debt']) {
      for (const cat of (catsObj[sec] || [])) {
        if (cat.name === key || cat.name.startsWith(key)) {
          const isPension = sec === 'asset' && (cat.id === 'ast_pen' || cat.name.includes('연금'));
          const isSecurities = sec === 'asset' && (cat.id === 'ast_sec' || isPension || cat.name.includes('증권'));
          return {
            section: sec,
            sectionLabel: sec === 'asset' ? '자산' : '부채',
            catId: cat.id,
            catName: cat.name,
            subName: '',
            matchedTag: rawTag,
            isSecurities,
            isPension
          };
        }
      }
    }
  }
  return null;
}

function findAccountClassification(instName, acctName) {
  for (const inst of (state.accountHierarchy || [])) {
    if (inst.name !== instName) continue;
    for (const prod of (inst.products || [])) {
      for (const acc of (prod.accounts || [])) {
        if (acc.name === acctName || prod.name === acctName) {
          return {
            inst,
            prod,
            acc,
            cls: resolveProductClassification(prod.hashtags)
          };
        }
      }
    }
  }
  return null;
}

function syncAccountRegistryToApp(targetState = state) {
  if (!targetState) return;
  if (!Array.isArray(targetState.accountHierarchy)) {
    targetState.accountHierarchy = [];
  }

  // 1) Sync investAccounts (Securities & Pension accounts from non-card financial institutions)
  const prevInvMap = new Map();
  (targetState.investAccounts || []).forEach(a => {
    prevInvMap.set(`${a.institution}|${a.account}`, a);
  });

  const nextInvestAccounts = [];
  (targetState.accountHierarchy || []).forEach(inst => {
    if (inst.isCardCompany) return;
    (inst.products || []).forEach(prod => {
      const cls = resolveProductClassification(prod.hashtags, targetState);
      const prodTags = normalizeHashtags(prod.hashtags);
      const isFundProd = prodTags.some(t => t.includes('펀드')) || String(prod.name || '').includes('펀드');
      // v37.31: KRX 금현물 계좌는 g 단위·예수금·수수료 관리를 위해 증권(ast_sec) 계좌로 자동 편입 (ETF 상품명과 무관하게 계좌/상품 기준)
      const goldSpotRe = /(금현물|KRX\s*금|골드\s*현물|gold\s*spot)/i;
      const isGoldSpotProd = prodTags.some(t => goldSpotRe.test(t)) || goldSpotRe.test(String(prod.name || ''));
      (prod.accounts || []).forEach(acc => {
        const isFundAcc = isFundProd || String(acc.name || '').includes('펀드');
        const isGoldSpotAcc = isGoldSpotProd || goldSpotRe.test(String(acc.name || ''));
        const isSec = !!acc.isSecurities || !!(cls && cls.isSecurities) || isFundAcc || isGoldSpotAcc;
        if (!isSec) return;
        const isPen = !!(cls && cls.isPension) || Number(acc.taxLimit) > 0 || (acc.name || '').includes('연금') || (acc.name || '').includes('IRP');
        const isIsaAcc = /ISA/i.test(`${prod.name || ''} ${acc.name || ''} ${prodTags.join(' ')}`);
        const key = `${inst.name}|${acc.name}`;
        const prev = prevInvMap.get(key);
        const resolvedIsaType = acc.isaType === 'seomin'
          ? 'seomin'
          : (acc.isaType === 'general' ? 'general' : (prev && prev.isaType ? prev.isaType : (isIsaAcc ? 'general' : '')));
        const rawAnchor = acc.isaTaxAnchor !== undefined ? acc.isaTaxAnchor : (prev && prev.isaTaxAnchor ? prev.isaTaxAnchor : null);
        const resolvedIsaAnchor = (isIsaAcc && rawAnchor && typeof rawAnchor === 'object' && /^\d{4}-\d{2}-\d{2}$/.test(String(rawAnchor.date || '')) && Number.isFinite(Number(rawAnchor.amount)))
          ? { date: String(rawAnchor.date), amount: Math.round(Number(rawAnchor.amount)), memo: String(rawAnchor.memo || '').trim() }
          : null;
        nextInvestAccounts.push({
          institution: inst.name,
          account: acc.name,
          productName: prod.name,
          hashtags: normalizeHashtags(prod.hashtags),
          groupCatId: isPen ? 'ast_pen' : 'ast_sec',
          isPension: isPen,
          includeTaxCredit: isPen ? (acc.includeTaxCredit !== false) : false,
          isForeign: !!acc.isForeign,
          currency: acc.isForeign ? 'USD' : 'KRW',
          feeRate: Number(acc.feeRate) || 0,
          sellTaxRate: isGoldSpotAcc ? 0 : (Number(acc.sellTaxRate) || 0),
          baseCash: acc.baseCash !== undefined ? Number(acc.baseCash) : (prev ? Number(prev.baseCash || 0) : 0),
          taxLimit: Number(acc.taxLimit) || 0,
          baseYtdDeposit: acc.baseYtdDeposit !== undefined ? Number(acc.baseYtdDeposit) : (prev ? Number(prev.baseYtdDeposit || 0) : 0),
          taxType: acc.taxType || (Number(acc.taxLimit) > 0 ? `세액공제 한도 ${typeof fmtCompact === 'function' ? fmtCompact(Number(acc.taxLimit)) : `${Math.round(Number(acc.taxLimit) / 10000)}만`}` : ''),
          isaType: isIsaAcc ? resolvedIsaType : '',
          isaTaxAnchor: resolvedIsaAnchor
        });
      });
    });
  });

  if (nextInvestAccounts.length || (targetState.accountHierarchy || []).length) {
    targetState.investAccounts = nextInvestAccounts;
  }

  // 2) Sync Card Companies from accountHierarchy -> paymentHierarchy (preserving monthly usage/benefit data)
  const cardInsts = (targetState.accountHierarchy || []).filter(i => i.isCardCompany);
  if (cardInsts.length) {
    const prevPayInsts = targetState.paymentHierarchy || [];
    const _sy = targetState.currentYear || new Date().getFullYear();
    const _sm = targetState.currentMonth || (new Date().getMonth() + 1);
    const curKey = `${_sy}-${String(_sm).padStart(2, '0')}`;

    // Lookup maps to preserve existing payment history / creditUsed / area benefit amounts
    const prevInstByName = new Map();
    const prevMethodMap = new Map();
    const prevProdById = new Map();
    const prevProdByKey = new Map();
    prevPayInsts.forEach(pi => {
      prevInstByName.set(pi.name, pi);
      (pi.methods || []).forEach(m => {
        prevMethodMap.set(`${pi.name}|${m.name}`, m);
        (m.products || []).forEach(p => {
          if (p.id) prevProdById.set(p.id, p);
          prevProdByKey.set(`${pi.name}|${m.name}|${p.name}`, p);
          prevProdByKey.set(`${pi.name}|${p.name}`, p);
        });
      });
    });

    const nextCardPayInsts = cardInsts.map(ci => {
      const creditProds = [];
      const checkProds = [];

      (ci.products || []).forEach(cp => {
        const cType = cp.cardType === '체크카드' ? '체크카드' : '신용카드';
        const oldProd = prevProdById.get(cp.id) || prevProdByKey.get(`${ci.name}|${cType}|${cp.name}`) || prevProdByKey.get(`${ci.name}|${cp.name}`);

        const nextBCs = (cp.benefitCategories || []).map(svc => {
          const oldBC = oldProd && (oldProd.benefitCategories || []).find(ob => ob.name === svc.name || (svc.id && ob.id === svc.id));
          const targets = Array.isArray(svc.expenseTargets) ? svc.expenseTargets : [];
          const tLimits = (svc.targetLimits && typeof svc.targetLimits === 'object') ? JSON.parse(JSON.stringify(svc.targetLimits)) : {};
          const tDailyCounts = (svc.targetDailyCounts && typeof svc.targetDailyCounts === 'object') ? JSON.parse(JSON.stringify(svc.targetDailyCounts)) : {};
          const tMonthlyCounts = (svc.targetMonthlyCounts && typeof svc.targetMonthlyCounts === 'object') ? JSON.parse(JSON.stringify(svc.targetMonthlyCounts)) : {};
          let areas = [];
          if (targets.length) {
            areas = targets.map(tName => {
              const oldArea = oldBC && (oldBC.areas || []).find(oa => oa.name === tName);
              return {
                name: tName,
                amount: oldArea ? (Number(oldArea.amount) || 0) : 0,
                count: oldArea ? (Number(oldArea.count) || 0) : 0,
                perTxLimit: Number(tLimits[tName]) || 0,
                dailyCountLimit: Number(tDailyCounts[tName]) || 0,
                monthlyCountLimit: Number(tMonthlyCounts[tName]) || 0
              };
            });
          } else if (oldBC && Array.isArray(oldBC.areas) && oldBC.areas.length) {
            areas = JSON.parse(JSON.stringify(oldBC.areas));
          } else {
            areas = [{ name: '전가맹점/기타', amount: 0, count: 0, perTxLimit: 0, dailyCountLimit: 0, monthlyCountLimit: 0 }];
          }
          return {
            id: svc.id || `svc_${Date.now()}`,
            name: svc.name,
            benefitType: svc.benefitType === 'point' ? 'point' : (cp.benefitType === 'point' && !svc.benefitType ? 'point' : 'discount'),
            calcMode: svc.calcMode === 'fixed' ? 'fixed' : 'rate',
            limit: Number(svc.limit) || 0,
            discountRate: Number(svc.discountRate) || 0,
            fixedAmount: Number(svc.fixedAmount) || 0,
            useTierDiff: !!svc.useTierDiff,
            tierRules: Array.isArray(svc.tierRules) ? JSON.parse(JSON.stringify(svc.tierRules)) : [],
            expenseTargets: targets.slice(),
            targetLimits: tLimits,
            targetDailyCounts: tDailyCounts,
            targetMonthlyCounts: tMonthlyCounts,
            areas
          };
        });

        const builtProd = {
          id: cp.id,
          name: cp.name,
          cardType: cType,
          benefitType: cp.benefitType === 'point' ? 'point' : 'discount',
          perfBasis: (cp.perfBasis === 'cur_bill' || cp.perfBasis === 'prev_bill') ? 'cur_bill' : 'prev_perf',
          noPerfTotalLimit: Number(cp.noPerfTotalLimit) || 0,
          perfTiers: Array.isArray(cp.perfTiers) ? JSON.parse(JSON.stringify(cp.perfTiers)) : [],
          perfExcludedCats: Array.isArray(cp.perfExcludedCats) ? cp.perfExcludedCats.slice() : [],
          excludeFromRecommend: typeof cp.excludeFromRecommend === 'boolean' ? cp.excludeFromRecommend : undefined,
          isOnnuriCard: !!cp.isOnnuriCard,
          onnuriVoucherGroup: cp.onnuriVoucherGroup || '',
          onnuriVoucherItem: cp.onnuriVoucherItem || '',
          linkedBank: cType === '체크카드' ? (cp.linkedBank || '') : '',
          linkedAccount: cType === '체크카드' ? (cp.linkedAccount || '') : '',
          history: oldProd && oldProd.history ? JSON.parse(JSON.stringify(oldProd.history)) : { [curKey]: 0 },
          perfHistory: oldProd && oldProd.perfHistory ? JSON.parse(JSON.stringify(oldProd.perfHistory)) : { [curKey]: 0 },
          benefitCategories: nextBCs
        };
        if (cType === '체크카드') checkProds.push(builtProd);
        else creditProds.push(builtProd);
      });

      const methods = [];
      if (creditProds.length || !checkProds.length) {
        const oldCreditM = prevMethodMap.get(`${ci.name}|신용카드`);
        methods.push({
          id: (oldCreditM && oldCreditM.id) || `m_${ci.id}_credit`,
          name: '신용카드',
          isCredit: true,
          creditLimit: Number(ci.creditLimit) || 0,
          creditUsed: oldCreditM && oldCreditM.creditUsed !== undefined ? Number(oldCreditM.creditUsed) : 0,
          products: creditProds
        });
      }
      if (checkProds.length) {
        const oldCheckM = prevMethodMap.get(`${ci.name}|체크카드`);
        methods.push({
          id: (oldCheckM && oldCheckM.id) || `m_${ci.id}_check`,
          name: '체크카드',
          isCredit: false,
          products: checkProds
        });
      }

      const oldInst = prevInstByName.get(ci.name);
      return {
        id: (oldInst && oldInst.id) || ci.id,
        name: ci.name,
        isCardCompany: true,
        methods
      };
    });

    // Keep non-card payment methods (e.g., 카카오뱅크 생활비 입출금통장 계좌이체/간편결제) intact
    const cardNames = new Set(cardInsts.map(c => c.name));
    const nonCardPayInsts = prevPayInsts.filter(pi => {
      if (cardNames.has(pi.name) || pi.isCardCompany) return false;
      const hasOnlyCards = (pi.methods || []).every(m => m.name === '신용카드' || m.name === '체크카드');
      return !hasOnlyCards;
    });

    targetState.paymentHierarchy = [...nextCardPayInsts, ...nonCardPayInsts];
  }
  ensureCashAndTransferPaymentMethods(targetState);
}

function ensureCashAndTransferPaymentMethods(targetState = state) {
  if (!targetState) return;
  if (!Array.isArray(targetState.paymentHierarchy)) targetState.paymentHierarchy = [];

  const _ey = targetState.currentYear || new Date().getFullYear();
  const _em = targetState.currentMonth || (new Date().getMonth() + 1);
  const curKey = `${_ey}-${String(_em).padStart(2, '0')}`;
  const prevPayInsts = targetState.paymentHierarchy;
  const isCardMethodName = (nm) => nm === '신용카드' || nm === '체크카드';

  // Preserve existing history maps for non-card products
  const prevProdMap = new Map();
  prevPayInsts.forEach(pi => {
    (pi.methods || []).forEach(m => {
      (m.products || []).forEach(p => {
        prevProdMap.set(`${pi.name}|${m.name}|${p.name}`, p);
      });
    });
  });

  const makeNonCardProd = (instName, methodName, prodName, idFallback) => {
    const oldP = prevProdMap.get(`${instName}|${methodName}|${prodName}`);
    return {
      id: (oldP && oldP.id) || idFallback,
      name: prodName,
      cardType: methodName,
      isCashOrTransfer: true,
      benefitType: 'discount',
      perfBasis: 'prev_perf',
      noPerfTotalLimit: 0,
      perfTiers: [],
      perfExcludedCats: [],
      history: oldP && oldP.history ? JSON.parse(JSON.stringify(oldP.history)) : { [curKey]: 0 },
      perfHistory: oldP && oldP.perfHistory ? JSON.parse(JSON.stringify(oldP.perfHistory)) : { [curKey]: 0 },
      benefitCategories: (oldP && Array.isArray(oldP.benefitCategories)) ? JSON.parse(JSON.stringify(oldP.benefitCategories)) : []
    };
  };

  // 1) Keep existing card institutions in their exact user-configured order
  const cardPayInsts = prevPayInsts.filter(pi =>
    !!pi.isCardCompany || (pi.methods || []).some(m => isCardMethodName(m.name))
  );
  const cardInstNames = new Set(cardPayInsts.map(c => c.name));

  // 2) Always ensure '현금' (현금 › 현금 › 현금)
  const existingCashInst = prevPayInsts.find(pi => pi.name === '현금' && !pi.isCardCompany);
  const cashInst = {
    id: (existingCashInst && existingCashInst.id) || 'pay_cash_default',
    name: '현금',
    isCardCompany: false,
    isCash: true,
    methods: [{
      id: 'm_cash_default',
      name: '현금',
      isCredit: false,
      products: [makeNonCardProd('현금', '현금', '현금', 'p_cash_default')]
    }]
  };

  // 3) Auto-sync '계좌이체' from non-card liquid accounts (입출금통장 / CMA / 파킹통장) in accountHierarchy
  const exclRe = /외화|예적금|정기예금|적금|청약|대출|ISA|연금|IRP|펀드|보증금|사인간/i;
  const liqProdRe = /입출금|CMA|파킹|생활비|월급통장|보통예금|자유입출금/i;
  const liqAccRe = /입출금|CMA|파킹|생활비|우대통장|거래통장|보통예금|월급/i;

  const nonCardMap = new Map();
  nonCardMap.set('현금', cashInst);

  const addNonCardEntry = (instName, methodName, prodName, instIdFallback) => {
    if (!instName || !methodName || !prodName || cardInstNames.has(instName)) return;
    if (!nonCardMap.has(instName)) {
      const oldInst = prevPayInsts.find(pi => pi.name === instName && !pi.isCardCompany);
      nonCardMap.set(instName, {
        id: (oldInst && oldInst.id) || instIdFallback || `pay_nc_${instName}`,
        name: instName,
        isCardCompany: false,
        isCash: methodName === '현금',
        methods: []
      });
    }
    const instObj = nonCardMap.get(instName);
    let mObj = instObj.methods.find(m => m.name === methodName);
    if (!mObj) {
      mObj = {
        id: `m_${instObj.id}_${methodName}`,
        name: methodName,
        isCredit: false,
        products: []
      };
      instObj.methods.push(mObj);
    }
    if (!mObj.products.some(p => p.name === prodName)) {
      mObj.products.push(makeNonCardProd(instName, methodName, prodName, `p_${instObj.id}_${prodName}`));
    }
  };

  let syncedTransferCount = 0;
  (targetState.accountHierarchy || []).forEach(inst => {
    if (inst.isCardCompany || exclRe.test(String(inst.name || ''))) return;
    (inst.products || []).forEach(prod => {
      const tagsStr = normalizeHashtags(prod.hashtags).join(' ');
      const pName = String(prod.name || '');
      if (exclRe.test(tagsStr) || exclRe.test(pName)) return;
      const prodIsLiq = liqProdRe.test(tagsStr) || liqProdRe.test(pName);
      (prod.accounts || []).forEach(acc => {
        const aName = String(acc.name || '').trim();
        if (!aName || exclRe.test(aName) || acc.isReceivable) return;
        if (prodIsLiq || liqAccRe.test(aName)) {
          addNonCardEntry(inst.name, '계좌이체', aName, `pay_tr_${inst.id || inst.name}`);
          syncedTransferCount++;
        }
      });
    });
  });

  if (syncedTransferCount === 0) {
    addNonCardEntry('계좌이체', '계좌이체', '입출금통장', 'pay_transfer_default');
  }

  // 3-B) Auto-sync '상품권/선불' & '포인트' from 대체/기타자산 (ast_etc) subcategories/items + card issuers (v36.74)
  const etcCat = ((targetState.categories && targetState.categories.asset) || []).find(c => c.id === 'ast_etc' || c.name === '대체/기타자산');
  const etcSubs = (etcCat && Array.isArray(etcCat.subcategories)) ? etcCat.subcategories : [];
  let pointSubName = '포인트';
  let hasPointSub = false;
  etcSubs.forEach(sub => {
    const sName = String(sub && sub.name || '').trim();
    if (!sName || isInvestmentEtcSubName(sName) || /마일리지|미수금/i.test(sName)) return;
    const isPointSub = /포인트/.test(sName);
    if (isPointSub) {
      hasPointSub = true;
      pointSubName = sName;
    }
    const methodLabel = isPointSub ? '포인트' : '상품권/선불';
    const subItems = Array.isArray(sub.items) ? sub.items : [];
    if (subItems.length) {
      subItems.forEach(it => {
        const iName = String(it && it.name || it || '').trim();
        if (iName) addNonCardEntry(sName, methodLabel, iName, `pay_pp_${sName}`);
      });
    } else if (!isPointSub) {
      addNonCardEntry(sName, methodLabel, sName, `pay_pp_${sName}`);
    }
  });
  // Always auto-add each card issuer under 포인트 (so card-point earning & redemption work out of the box)
  if (hasPointSub || cardPayInsts.length > 0) {
    cardPayInsts.forEach(ci => {
      if (ci && ci.name) {
        addNonCardEntry(pointSubName, '포인트', ci.name, 'pay_pp_point');
      }
    });
  }

  // 3-C) Auto-sync '외화계좌' from foreign currency deposit accounts in accountHierarchy & fxTransactions (v36.86)
  const fxAcctRe = /외화|달러|엔화|유로|파운드|위안|바트|USD|JPY|EUR|GBP|CNY|HKD|SGD|THB|AUD|TWD|VND/i;
  (targetState.accountHierarchy || []).forEach(inst => {
    if (inst.isCardCompany) return;
    (inst.products || []).forEach(prod => {
      const tagsStr = normalizeHashtags(prod.hashtags).join(' ');
      const pName = String(prod.name || '');
      const prodIsFx = fxAcctRe.test(tagsStr) || fxAcctRe.test(pName);
      (prod.accounts || []).forEach(acc => {
        if (acc.isSecurities) return;
        const aName = String(acc.name || '').trim();
        if (!aName) return;
        if (prodIsFx || fxAcctRe.test(aName)) {
          addNonCardEntry(inst.name, '외화계좌', aName, `pay_fx_${inst.id || inst.name}`);
        }
      });
    });
  });
  (targetState.fxTransactions || []).forEach(tx => {
    if (tx && tx.bank && tx.account) {
      addNonCardEntry(String(tx.bank).trim(), '외화계좌', String(tx.account).trim(), `pay_fx_${tx.bank}`);
    }
  });

  // 4) Preserve any custom non-card payment instruments from prevPayInsts or historical expenseTransactions
  prevPayInsts.forEach(pi => {
    if (cardInstNames.has(pi.name) || pi.isCardCompany) return;
    (pi.methods || []).forEach(m => {
      if (isCardMethodName(m.name)) return;
      (m.products || []).forEach(p => {
        if (pi.name === '계좌이체' && m.name === '계좌이체' && p.name === '입출금통장' && syncedTransferCount > 0) return;
        addNonCardEntry(pi.name, m.name, p.name, pi.id);
      });
    });
  });

  (targetState.expenseTransactions || []).forEach(tx => {
    if (!tx || !tx.payInst || !tx.payType || !tx.payProd) return;
    if (isCardMethodName(tx.payType)) return;
    addNonCardEntry(tx.payInst, tx.payType, tx.payProd, `pay_tx_${tx.payInst}`);
  });

  targetState.paymentHierarchy = [...cardPayInsts, ...nonCardMap.values()];
}

/* ================= INDEXEDDB STORAGE ENGINE & COMPACT SERIALIZER (v36.79) ================= */
const storageRuntime = {
  engine: 'pending',      // 'pending' | 'indexeddb' | 'localstorage'
  ready: false,
  migratedFromLS: false,
  legacyLsExists: false,
  legacyLsBytes: 0,
  persisted: null,        // true | false | null
  lastSavedAt: null,      // ISO string
  lastSavedBytes: 0,      // UTF-16 byte size (chars * 2)
  lastSavedUtf8Bytes: 0,  // UTF-8 byte size
  lastError: '',
  quotaUsage: null,
  quotaTotal: null,
  dirty: false
};

let _idbHandle = null;
let _idbOpenPromise = null;
let _saveDebounceTimer = null;
let _saveInFlightPromise = null;
let _savePendingAgain = false;
let _lastStorageErrToastAt = 0;

const _EXP_COMPACT_OMIT_DEFAULTS = {
  discountApplied: false,
  discountAmt: 0,
  interestFree: false,
  includePerf: true,
  includeTax: true,
  benefitAuto: true,
  isTradMarket: false,
  isVoucherCharge: false,
  voucherGroup: '',
  voucherItem: '',
  voucherFaceValue: 0,
  isOverseas: false,
  foreignAmt: 0,
  fxRate: 0
};

function compactExpenseTxForStorage(tx) {
  if (!tx || typeof tx !== 'object') return tx;
  const out = {};
  const isCard = tx.payType === '신용카드' || tx.payType === '체크카드';
  for (const k in tx) {
    if (!Object.prototype.hasOwnProperty.call(tx, k)) continue;
    const v = tx[k];
    if (v === undefined) continue;
    if (Object.prototype.hasOwnProperty.call(_EXP_COMPACT_OMIT_DEFAULTS, k) && v === _EXP_COMPACT_OMIT_DEFAULTS[k]) {
      continue;
    }
    if (k === 'benefit' && v === 0) continue;
    if (k === 'installment' && v === 1) continue;
    if (k === 'syncAccountBalance' && v === false && isCard) continue;
    out[k] = v;
  }
  return out;
}

function buildCompactStateForStorage(targetState = state) {
  if (!targetState || typeof targetState !== 'object') return targetState;
  const shallow = Object.assign({}, targetState);
  if (Array.isArray(targetState.expenseTransactions)) {
    shallow.expenseTransactions = targetState.expenseTransactions.map(compactExpenseTxForStorage);
  }
  return shallow;
}

function serializeStateForStorage(targetState = state) {
  return JSON.stringify(buildCompactStateForStorage(targetState));
}

function measureUtf8Bytes(str) {
  if (!str) return 0;
  try {
    if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(str).length;
  } catch (e) {}
  try {
    return new Blob([str]).size;
  } catch (e) {}
  return str.length * 2;
}

function formatStorageBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${Math.round(n)} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(2)} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function formatStorageErrorMsg(err) {
  if (!err) return '알 수 없는 저장 오류';
  const name = err.name || '';
  const msg = err.message || String(err);
  if (name === 'QuotaExceededError' || /quota/i.test(msg)) {
    return '브라우저 저장 용량 한도 초과 (QuotaExceededError)';
  }
  if (name === 'SecurityError' || /denied|access/i.test(msg)) {
    return '브라우저 보안 설정으로 저장소 접근이 차단되었습니다.';
  }
  return name ? `${name}: ${msg}` : msg;
}

function notifyStorageError(errMsg, forceToast = false) {
  storageRuntime.lastError = errMsg || '저장에 실패했습니다.';
  const now = Date.now();
  if (forceToast || now - _lastStorageErrToastAt > 3500) {
    _lastStorageErrToastAt = now;
    if (typeof showToast === 'function') {
      showToast(`저장 실패: ${storageRuntime.lastError} — 설정 > 데이터 관리에서 .txt 백업을 권장합니다.`, { type: 'error', duration: 5600 });
    }
  }
  if (typeof refreshStorageStatusUI === 'function') {
    try { refreshStorageStatusUI(false); } catch (e) {}
  }
}

function openStateDB() {
  if (_idbHandle) return Promise.resolve(_idbHandle);
  if (_idbOpenPromise) return _idbOpenPromise;
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('IndexedDB not supported'));
  }
  _idbOpenPromise = new Promise((resolve, reject) => {
    let req;
    try {
      req = indexedDB.open(IDB_DB_NAME, IDB_DB_VERSION);
    } catch (e) {
      _idbOpenPromise = null;
      reject(e);
      return;
    }
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE_NAME)) {
        db.createObjectStore(IDB_STORE_NAME);
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      _idbHandle = db;
      _idbOpenPromise = null;
      db.onversionchange = () => {
        try { db.close(); } catch (e) {}
        if (_idbHandle === db) _idbHandle = null;
      };
      db.onclose = () => {
        if (_idbHandle === db) _idbHandle = null;
      };
      resolve(db);
    };
    req.onerror = () => {
      _idbOpenPromise = null;
      reject(req.error || new Error('IndexedDB open error'));
    };
    req.onblocked = () => {
      _idbOpenPromise = null;
      reject(new Error('IndexedDB open blocked by another tab'));
    };
  });
  return _idbOpenPromise;
}

function idbReadRaw(db) {
  return new Promise((resolve, reject) => {
    try {
      const tx = db.transaction(IDB_STORE_NAME, 'readonly');
      const store = tx.objectStore(IDB_STORE_NAME);
      const req = store.get(IDB_STATE_KEY);
      req.onsuccess = () => {
        const val = req.result;
        if (typeof val === 'string') resolve(val);
        else if (val && typeof val.payload === 'string') resolve(val.payload);
        else resolve(null);
      };
      req.onerror = () => reject(req.error || new Error('IndexedDB read error'));
    } catch (e) {
      reject(e);
    }
  });
}

function idbWriteRawSyncStart(db, rawStr) {
  return new Promise((resolve, reject) => {
    try {
      const tx = db.transaction(IDB_STORE_NAME, 'readwrite');
      const store = tx.objectStore(IDB_STORE_NAME);
      const record = {
        payload: rawStr,
        updatedAt: Date.now(),
        appVersion: 'v38.20.4'
      };
      store.put(record, IDB_STATE_KEY);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error || new Error('IndexedDB write error'));
      tx.onabort = () => reject(tx.error || new Error('IndexedDB write aborted'));
    } catch (e) {
      reject(e);
    }
  });
}

async function writeStateToIDB(rawStr) {
  // Fast path: if DB handle is already open, start transaction synchronously before any await
  if (_idbHandle) {
    try {
      await idbWriteRawSyncStart(_idbHandle, rawStr);
      return true;
    } catch (e) {
      try { _idbHandle.close(); } catch (_) {}
      _idbHandle = null;
    }
  }
  const db = await openStateDB();
  try {
    await idbWriteRawSyncStart(db, rawStr);
    return true;
  } catch (e) {
    // Reconnect and retry once on transient connection errors
    try { db.close(); } catch (_) {}
    if (_idbHandle === db) _idbHandle = null;
    const dbRetry = await openStateDB();
    await idbWriteRawSyncStart(dbRetry, rawStr);
    return true;
  }
}

function inspectLegacyLocalStorage() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      storageRuntime.legacyLsExists = true;
      storageRuntime.legacyLsBytes = raw.length * 2;
      return raw;
    }
  } catch (e) {}
  storageRuntime.legacyLsExists = false;
  storageRuntime.legacyLsBytes = 0;
  return null;
}

async function refreshStorageQuotaEstimate() {
  try {
    if (navigator.storage && typeof navigator.storage.persisted === 'function') {
      storageRuntime.persisted = await navigator.storage.persisted();
    }
  } catch (e) {}
  try {
    if (navigator.storage && typeof navigator.storage.estimate === 'function') {
      const est = await navigator.storage.estimate();
      if (est && typeof est.usage === 'number') storageRuntime.quotaUsage = est.usage;
      if (est && typeof est.quota === 'number') storageRuntime.quotaTotal = est.quota;
    }
  } catch (e) {}
  return getStorageStatusSnapshot();
}

async function requestPersistentStorageBestEffort() {
  try {
    if (navigator.storage && typeof navigator.storage.persisted === 'function') {
      const already = await navigator.storage.persisted();
      if (already) {
        storageRuntime.persisted = true;
        return true;
      }
      if (typeof navigator.storage.persist === 'function') {
        storageRuntime.persisted = await navigator.storage.persist();
        return storageRuntime.persisted;
      }
    }
  } catch (e) {}
  return false;
}

function updateSavedSizeStats(rawStr) {
  storageRuntime.lastSavedBytes = rawStr ? rawStr.length * 2 : 0;
  storageRuntime.lastSavedUtf8Bytes = measureUtf8Bytes(rawStr);
  storageRuntime.lastSavedAt = new Date().toISOString();
  storageRuntime.lastError = '';
  storageRuntime.dirty = false;
}

async function initStorageEngine() {
  const legacyRaw = inspectLegacyLocalStorage();
  try {
    const db = await openStateDB();
    const idbRaw = await idbReadRaw(db);

    if (idbRaw) {
      try {
        const parsed = normalizeLoadedState(JSON.parse(idbRaw));
        if (parsed) {
          state = parsed;
          storageRuntime.engine = 'indexeddb';
          storageRuntime.migratedFromLS = false;
          storageRuntime.lastSavedBytes = idbRaw.length * 2;
          storageRuntime.lastSavedUtf8Bytes = measureUtf8Bytes(idbRaw);
          storageRuntime.lastError = '';
          storageRuntime.dirty = false;
          storageRuntime.ready = true;
          requestPersistentStorageBestEffort().then(() => refreshStorageQuotaEstimate()).catch(() => {});
          return { engine: 'indexeddb', migratedFromLS: false, error: '' };
        }
      } catch (parseErr) {
        storageRuntime.lastError = 'IndexedDB 데이터 파싱 실패 — 복구 시도 중';
      }
    }

    // IndexedDB empty (or corrupted) -> migrate existing localStorage data once with read-back verification
    if (legacyRaw) {
      let parsedLegacy = null;
      try {
        parsedLegacy = normalizeLoadedState(JSON.parse(legacyRaw));
      } catch (e) {}
      if (parsedLegacy) {
        state = parsedLegacy;
        const compactRaw = serializeStateForStorage(state);
        await writeStateToIDB(compactRaw);
        const readBack = await idbReadRaw(await openStateDB());
        if (readBack !== compactRaw) {
          throw new Error('IndexedDB 이관 무결성 검증(read-back) 실패');
        }
        storageRuntime.engine = 'indexeddb';
        storageRuntime.migratedFromLS = true;
        updateSavedSizeStats(compactRaw);
        storageRuntime.ready = true;
        requestPersistentStorageBestEffort().then(() => refreshStorageQuotaEstimate()).catch(() => {});
        return { engine: 'indexeddb', migratedFromLS: true, error: '' };
      }
    }

    // Fresh user (neither IDB nor valid localStorage)
    storageRuntime.engine = 'indexeddb';
    storageRuntime.migratedFromLS = false;
    const initRaw = serializeStateForStorage(state);
    await writeStateToIDB(initRaw);
    updateSavedSizeStats(initRaw);
    storageRuntime.ready = true;
    requestPersistentStorageBestEffort().then(() => refreshStorageQuotaEstimate()).catch(() => {});
    return { engine: 'indexeddb', migratedFromLS: false, error: '' };
  } catch (err) {
    // Fallback to localStorage if IndexedDB is blocked or unavailable
    storageRuntime.engine = 'localstorage';
    storageRuntime.migratedFromLS = false;
    storageRuntime.lastError = formatStorageErrorMsg(err);
    if (legacyRaw) {
      storageRuntime.lastSavedBytes = legacyRaw.length * 2;
      storageRuntime.lastSavedUtf8Bytes = measureUtf8Bytes(legacyRaw);
    }
    storageRuntime.ready = true;
    return { engine: 'localstorage', migratedFromLS: false, error: storageRuntime.lastError };
  }
}

function saveToLocalStorageFallback(rawStr, forceToast = false) {
  try {
    localStorage.setItem(STORAGE_KEY, rawStr);
    updateSavedSizeStats(rawStr);
    storageRuntime.legacyLsExists = true;
    storageRuntime.legacyLsBytes = rawStr.length * 2;
    if (typeof refreshStorageStatusUI === 'function') {
      try { refreshStorageStatusUI(false); } catch (e) {}
    }
    return { ok: true, engine: 'localstorage', bytes: storageRuntime.lastSavedBytes, error: '' };
  } catch (e) {
    const errMsg = formatStorageErrorMsg(e);
    notifyStorageError(errMsg, forceToast);
    return { ok: false, engine: 'localstorage', bytes: 0, error: errMsg };
  }
}

function flushSaveState(opts = {}) {
  if (_saveDebounceTimer) {
    clearTimeout(_saveDebounceTimer);
    _saveDebounceTimer = null;
  }

  const forceToast = !!(opts && opts.forceToast);

  if (storageRuntime.engine === 'localstorage') {
    const rawStr = serializeStateForStorage(state);
    return Promise.resolve(saveToLocalStorageFallback(rawStr, forceToast));
  }

  if (_saveInFlightPromise) {
    _savePendingAgain = true;
    return _saveInFlightPromise;
  }

  const runLoop = async () => {
    let lastResult = { ok: true, engine: 'indexeddb', bytes: storageRuntime.lastSavedBytes, error: '' };
    do {
      _savePendingAgain = false;
      const rawStr = serializeStateForStorage(state);
      try {
        await writeStateToIDB(rawStr);
        updateSavedSizeStats(rawStr);
        lastResult = { ok: true, engine: 'indexeddb', bytes: storageRuntime.lastSavedBytes, error: '' };
        if (typeof refreshStorageStatusUI === 'function') {
          try { refreshStorageStatusUI(false); } catch (e) {}
        }
      } catch (err) {
        const errMsg = formatStorageErrorMsg(err);
        notifyStorageError(errMsg, forceToast);
        lastResult = { ok: false, engine: 'indexeddb', bytes: 0, error: errMsg };
        break;
      }
    } while (_savePendingAgain);
    return lastResult;
  };

  _saveInFlightPromise = runLoop().finally(() => {
    _saveInFlightPromise = null;
  });
  return _saveInFlightPromise;
}

function saveState() {
  storageRuntime.dirty = true;
  if (typeof notifyCloudSyncLocalChange === 'function') {
    try { notifyCloudSyncLocalChange(); } catch (e) {}
  }
  if (storageRuntime.engine === 'localstorage') {
    const rawStr = serializeStateForStorage(state);
    saveToLocalStorageFallback(rawStr, false);
    return;
  }
  if (_saveDebounceTimer) clearTimeout(_saveDebounceTimer);
  _saveDebounceTimer = setTimeout(() => {
    _saveDebounceTimer = null;
    flushSaveState({ forceToast: false });
  }, SAVE_DEBOUNCE_MS);
}

async function clearLegacyLocalStorageCopy() {
  if (storageRuntime.engine !== 'indexeddb') {
    return { ok: false, freedBytes: 0, error: 'IndexedDB 저장 모드가 아닙니다.' };
  }
  try {
    // Ensure latest state is safely persisted and readable in IndexedDB before clearing legacy copy
    if (storageRuntime.dirty || _saveDebounceTimer || _saveInFlightPromise) {
      const fl = await flushSaveState({ forceToast: true });
      if (!fl.ok) return { ok: false, freedBytes: 0, error: fl.error || 'IndexedDB 저장 확인 실패' };
    }
    const db = await openStateDB();
    const checkRaw = await idbReadRaw(db);
    if (!checkRaw || !normalizeLoadedState(JSON.parse(checkRaw))) {
      const fl2 = await flushSaveState({ forceToast: true });
      if (!fl2.ok) return { ok: false, freedBytes: 0, error: 'IndexedDB 검증에 실패해 구버전 사본을 유지합니다.' };
    }
    const freedBytes = storageRuntime.legacyLsBytes || 0;
    localStorage.removeItem(STORAGE_KEY);
    inspectLegacyLocalStorage();
    return { ok: true, freedBytes, error: '' };
  } catch (e) {
    return { ok: false, freedBytes: 0, error: formatStorageErrorMsg(e) };
  }
}

function getStorageStatusSnapshot() {
  const txCount =
    ((state && state.expenseTransactions) ? state.expenseTransactions.length : 0) +
    ((state && state.incomeTransactions) ? state.incomeTransactions.length : 0) +
    ((state && state.secTransactions) ? state.secTransactions.length : 0) +
    ((state && state.assetTransactions) ? state.assetTransactions.length : 0) +
    ((state && state.debtTransactions) ? state.debtTransactions.length : 0) +
    ((state && state.payrollRecords) ? state.payrollRecords.length : 0) +
    ((state && state.leaseContracts) ? state.leaseContracts.length : 0) +
    ((state && state.fxTransactions) ? state.fxTransactions.length : 0);

  let bytes = storageRuntime.lastSavedBytes;
  if (!bytes && state) {
    try {
      const s = serializeStateForStorage(state);
      bytes = s.length * 2;
      storageRuntime.lastSavedBytes = bytes;
      storageRuntime.lastSavedUtf8Bytes = measureUtf8Bytes(s);
    } catch (e) {}
  }

  return {
    engine: storageRuntime.engine,
    ready: storageRuntime.ready,
    migratedFromLS: storageRuntime.migratedFromLS,
    legacyLsExists: storageRuntime.legacyLsExists,
    legacyLsBytes: storageRuntime.legacyLsBytes,
    persisted: storageRuntime.persisted,
    lastSavedAt: storageRuntime.lastSavedAt,
    bytes,
    utf8Bytes: storageRuntime.lastSavedUtf8Bytes,
    txCount,
    lastError: storageRuntime.lastError,
    quotaUsage: storageRuntime.quotaUsage,
    quotaTotal: storageRuntime.quotaTotal,
    dirty: storageRuntime.dirty
  };
}


/* ================= RUNTIME UI SESSION STATE (v37.76) =================
   앱 실행(세션) 동안 모든 접이식 카드·금융사·계좌의 펼침/접힘 상태와
   예적금·부채 만기 상품 숨기기 토글을 메모리에 기억합니다.
   다른 탭·모달을 다녀와도 상태가 유지되며, 앱 새로고침/재실행 시 기본(전체 접힘)으로 초기화됩니다.
*/
const uiSessionState = {
  expandedPanels: new Set(),
  hideMaturedDeposits: true,
  hideMaturedDebts: true
};

function isUiPanelExpanded(key) {
  return !!(key && uiSessionState.expandedPanels.has(String(key)));
}

function setUiPanelExpanded(key, expanded) {
  if (!key) return;
  const k = String(key);
  if (expanded) uiSessionState.expandedPanels.add(k);
  else uiSessionState.expandedPanels.delete(k);
}

function toggleUiPanelExpanded(key) {
  if (!key) return false;
  const next = !isUiPanelExpanded(key);
  setUiPanelExpanded(key, next);
  return next;
}
