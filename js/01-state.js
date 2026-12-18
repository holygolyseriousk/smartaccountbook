/* js/01-state.js — 저장소 키, 카테고리 트리, 기본 데이터, state 로드/저장, 계좌·카드 자동분류 동기화 */

const STORAGE_KEY = 'smartview_v36_state';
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

const INCOME_CAT_TREE = {
  '근로소득': ['정기급여', '상여/성과급', '초과/수당', '기타근로'],
  '금융소득': ['배당금', '채권이자', '예적금 이자', 'CMA/RP 이자'],
  '사업소득': ['임대월세', '전월세전환 가상수익', '부업/프리랜서', '관리비정산'],
  '양도·기타소득': ['증권 매매차익', '부동산 양도차익', '세금환급', '기타/중고거래'],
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

function calcAssetGroupTotal(group) {
  if (!group || !group.items) return 0;
  if (group.type === 'realestate') return group.items.reduce((s, it) => s + (Number(it.currentValue) || 0), 0);
  if (group.type === 'deposit' || group.type === 'cash') return group.items.reduce((s, it) => s + (Number(it.balance) || 0), 0);
  const stockSum = Math.round(group.items.reduce((s, it) => s + (Number(it.qty) || 0) * (Number(it.curPrice) || 0), 0));
  const cashSum = Object.values(group.accountMeta || {}).reduce((s, m) => s + (Number(m.cash) || 0), 0);
  const npsSum = group.type === 'pension' ? (Number(group.nationalPensionTotal) || 0) : 0;
  const prepaidSum = group.type === 'etc'
    ? (group.prepaidItems || []).reduce((s, it) => s + Math.max(0, Number(it.balance) || 0), 0)
    : 0;
  return stockSum + cashSum + npsSum + prepaidSum;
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

function getDefaultState() {
  const now = new Date();
  const s = {
    currentYear: now.getFullYear(),
    currentMonth: now.getMonth() + 1,
    currentDay: now.getDate(),
    lastPriceSync: null,
    rentConversionRate: 0,
    users: getDefaultUsers(),
    virtualIncomeTransactions: [],
    investAccounts: [],
    secTransactions: [],
    expenseTransactions: [],
    annualSalaryOverride: 0,
    nationalPensionBase: { amount: 0, asOfDate: '', memo: '' },
    taxCategoryRules: getDefaultTaxCategoryRules(),
    taxExtraInputs: {},
    payrollRecords: [],
    incomeTransactions: [],
    debtTransactions: [],
    assetTransactions: [],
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

let state = loadState();

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed.assetDetails && parsed.investAccounts && Array.isArray(parsed.secTransactions)) { if (!Array.isArray(parsed.expenseTransactions)) parsed.expenseTransactions = []; if (!Array.isArray(parsed.incomeTransactions)) parsed.incomeTransactions = []; if (!Array.isArray(parsed.debtTransactions)) parsed.debtTransactions = []; if (!Array.isArray(parsed.virtualIncomeTransactions)) parsed.virtualIncomeTransactions = []; if (!Array.isArray(parsed.assetTransactions)) parsed.assetTransactions = []; if (typeof parsed.rentConversionRate !== 'number') parsed.rentConversionRate = 0; if (!Array.isArray(parsed.accountHierarchy)) parsed.accountHierarchy = []; if (!Array.isArray(parsed.users) || !parsed.users.length) parsed.users = getDefaultUsers(); if (!Array.isArray(parsed.payrollRecords)) parsed.payrollRecords = []; if (typeof parsed.annualSalaryOverride !== 'number') parsed.annualSalaryOverride = 0; if (!parsed.nationalPensionBase || typeof parsed.nationalPensionBase !== 'object') parsed.nationalPensionBase = { amount: 0, asOfDate: '', memo: '' }; if (typeof parsed.currentDay !== 'number' || parsed.currentDay < 1) parsed.currentDay = new Date().getDate(); ensureTaxCategoryRules(parsed); return parsed; }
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
      (prod.accounts || []).forEach(acc => {
        const isFundAcc = isFundProd || String(acc.name || '').includes('펀드');
        const isSec = !!acc.isSecurities || !!(cls && cls.isSecurities) || isFundAcc;
        if (!isSec) return;
        const isPen = !!(cls && cls.isPension) || Number(acc.taxLimit) > 0 || (acc.name || '').includes('연금') || (acc.name || '').includes('IRP');
        const key = `${inst.name}|${acc.name}`;
        const prev = prevInvMap.get(key);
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
          sellTaxRate: Number(acc.sellTaxRate) || 0,
          baseCash: acc.baseCash !== undefined ? Number(acc.baseCash) : (prev ? Number(prev.baseCash || 0) : 0),
          taxLimit: Number(acc.taxLimit) || 0,
          baseYtdDeposit: acc.baseYtdDeposit !== undefined ? Number(acc.baseYtdDeposit) : (prev ? Number(prev.baseYtdDeposit || 0) : 0),
          taxType: acc.taxType || (Number(acc.taxLimit) > 0 ? `세액공제 한도 ${typeof fmtCompact === 'function' ? fmtCompact(Number(acc.taxLimit)) : `${Math.round(Number(acc.taxLimit) / 10000)}만`}` : '')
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
          let areas = [];
          if (targets.length) {
            areas = targets.map(tName => {
              const oldArea = oldBC && (oldBC.areas || []).find(oa => oa.name === tName);
              return {
                name: tName,
                amount: oldArea ? (Number(oldArea.amount) || 0) : 0,
                count: oldArea ? (Number(oldArea.count) || 0) : 0,
                perTxLimit: Number(tLimits[tName]) || 0,
                dailyCountLimit: Number(tDailyCounts[tName]) || 0
              };
            });
          } else if (oldBC && Array.isArray(oldBC.areas) && oldBC.areas.length) {
            areas = JSON.parse(JSON.stringify(oldBC.areas));
          } else {
            areas = [{ name: '전가맹점/기타', amount: 0, count: 0, perTxLimit: 0, dailyCountLimit: 0 }];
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
        if (!aName || exclRe.test(aName)) return;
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
    if (!sName || isInvestmentEtcSubName(sName)) return;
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

function saveState() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (e) {}
}
