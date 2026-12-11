/* js/01-state.js — 저장소 키, 카테고리 트리, 기본 데이터, state 로드/저장, 계좌·카드 자동분류 동기화 */

const STORAGE_KEY = 'smartview_v36_state';
const GEMINI_API_STORAGE_KEY = 'smartview_gemini_api_cfg';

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
  '금융소득': ['배당금', '예적금 이자', 'CMA/RP 이자'],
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
  '신용/담보대출': ['신용대출', '주택담보대출', '전세자금대출', '마이너스통장'],
  '카드할부': ['무이자할부', '유이자할부']
};
let editingDebtTxId = null;
let editingAssetTxId = null;
let editingSecTxId = null;
let editingGenLogId = null;

function getDefaultPaymentHierarchy() {
  return [
    {
      id: 'inst_shinhan',
      name: '신한카드',
      methods: [
        {
          id: 'm_sh_credit',
          name: '신용카드',
          isCredit: true,
          creditLimit: 6000000,
          creditUsed: 1865000,
          products: [
            {
              id: 'p_sh_mrlife',
              name: '신한 Mr.Life',
              perfTiers: [
                { step: 1, label: '1단계', amount: 300000 },
                { step: 2, label: '2단계', amount: 500000 },
                { step: 3, label: '3단계', amount: 1000000 }
              ],
              history:     { '2026-10': 580000, '2026-11': 612000, '2026-12': 645000, '2027-01': 590000 },
              perfHistory: { '2026-10': 510000, '2026-11': 542000, '2026-12': 580000, '2027-01': 520000 },
              benefitCategories: [
                { name: '월납요금(공과금)', limit: 10000, areas: [{ name: '전기/가스', amount: 6200, count: 2 }, { name: '통신요금', amount: 3800, count: 1 }] },
                { name: 'TIME할인(통합)', limit: 10000, areas: [{ name: '편의점', amount: 3500, count: 5 }, { name: '병원/약국', amount: 3200, count: 2 }, { name: '온라인쇼핑', amount: 1800, count: 3 }] },
                { name: '주말할인(통합)', limit: 10000, areas: [{ name: '대형마트', amount: 4200, count: 2 }, { name: '주유소', amount: 3000, count: 1 }] }
              ]
            },
            {
              id: 'p_sh_deep',
              name: '신한 Deep Oil',
              perfTiers: [{ step: 1, label: '1단계', amount: 300000 }, { step: 2, label: '2단계', amount: 700000 }],
              history:     { '2026-10': 340000, '2026-11': 365000, '2026-12': 320000, '2027-01': 310000 },
              perfHistory: { '2026-10': 305000, '2026-11': 318000, '2026-12': 265000, '2027-01': 290000 },
              benefitCategories: [
                { name: '차량서비스(통합)', limit: 15000, areas: [{ name: '주유', amount: 12000, count: 3 }, { name: '정비/주차', amount: 3000, count: 2 }] },
                { name: '생활서비스(통합)', limit: 15000, areas: [{ name: '편의점', amount: 2400, count: 4 }, { name: '커피', amount: 1800, count: 3 }] }
              ]
            }
          ]
        },
        {
          id: 'm_sh_check',
          name: '체크카드',
          isCredit: false,
          products: [
            {
              id: 'p_sh_sline',
              name: '신한 S-Line 체크',
              perfTiers: [{ step: 1, label: '1단계', amount: 300000 }],
              history:     { '2026-10': 210000, '2026-11': 245000, '2026-12': 275000, '2027-01': 230000 },
              perfHistory: { '2026-10': 205000, '2026-11': 240000, '2026-12': 268000, '2027-01': 225000 },
              benefitCategories: [
                { name: '생활적립(통합)', limit: 10000, areas: [{ name: '점심식사', amount: 3800, count: 8 }, { name: '대중교통', amount: 2400, count: 14 }] }
              ]
            }
          ]
        }
      ]
    },
    {
      id: 'inst_samsung',
      name: '삼성카드',
      methods: [
        {
          id: 'm_ss_credit',
          name: '신용카드',
          isCredit: true,
          creditLimit: 5000000,
          creditUsed: 1194000,
          products: [
            {
              id: 'p_ss_id',
              name: '삼성 iD ON',
              perfTiers: [{ step: 1, label: '1단계', amount: 300000 }, { step: 2, label: '2단계', amount: 600000 }],
              history:     { '2026-10': 490000, '2026-11': 530000, '2026-12': 684000, '2027-01': 510000 },
              perfHistory: { '2026-10': 460000, '2026-11': 495000, '2026-12': 635000, '2027-01': 485000 },
              benefitCategories: [
                { name: '맞춤자동할인(통합)', limit: 10000, areas: [{ name: '커피전문점', amount: 6200, count: 7 }, { name: '배달앱', amount: 3800, count: 2 }] },
                { name: '교통/통신/구독(통합)', limit: 20000, areas: [{ name: '대중교통', amount: 4500, count: 16 }, { name: '이동통신', amount: 5000, count: 1 }, { name: '스트리밍', amount: 3200, count: 2 }] }
              ]
            }
          ]
        }
      ]
    },
    {
      id: 'inst_hyundai',
      name: '현대카드',
      methods: [
        {
          id: 'm_hd_credit',
          name: '신용카드',
          isCredit: true,
          creditLimit: 4000000,
          creditUsed: 825000,
          products: [
            {
              id: 'p_hd_zero',
              name: '현대 ZERO Edition3',
              perfTiers: [],
              history:     { '2026-10': 410000, '2026-11': 398000, '2026-12': 445000, '2027-01': 380000 },
              perfHistory: { '2026-10': 410000, '2026-11': 398000, '2026-12': 445000, '2027-01': 380000 },
              benefitCategories: [
                { name: '무제한 기본할인', limit: 0, areas: [{ name: '국내외 전가맹점', amount: 3560, count: 11 }, { name: '생활필수영역', amount: 2900, count: 4 }] }
              ]
            }
          ]
        }
      ]
    },
    {
      id: 'inst_kakao',
      name: '카카오뱅크',
      methods: [
        {
          id: 'm_kk_account',
          name: '계좌이체/간편결제',
          isCredit: false,
          products: [
            {
              id: 'p_kk_main',
              name: '생활비 입출금통장',
              perfTiers: [],
              history:     { '2026-10': 290000, '2026-11': 300000, '2026-12': 245000, '2027-01': 260000 },
              perfHistory: { '2026-10': 290000, '2026-11': 300000, '2026-12': 245000, '2027-01': 260000 },
              benefitCategories: [
                { name: '예치 이자', limit: 0, areas: [{ name: '세이프박스', amount: 1850, count: 1 }] }
              ]
            }
          ]
        }
      ]
    }
  ];
}

const USER_COLOR_PALETTE = ['#2563eb', '#16a34a', '#f04452', '#d97706', '#7c3aed', '#0d9488', '#475569'];

function getDefaultUsers() {
  return [
    { id: 'usr_1', name: '본인', color: '#2563eb', note: '개인 기본 사용자' },
    { id: 'usr_2', name: '가족/공동', color: '#16a34a', note: '공동 생활비' },
    { id: 'usr_3', name: '회사/경비', color: '#d97706', note: '출장·업무 경비' },
    { id: 'usr_4', name: '기타', color: '#7c3aed', note: '기타 분류' }
  ];
}

/* Investment account registry for Securities Input & Ledger Replay */
function getDefaultInvestAccounts() {
  return [
    { institution: '신한투자증권', productName: '중개형 ISA',     account: '중개형 ISA',     groupCatId: 'ast_sec', isPension: false, feeRate: 0.015, sellTaxRate: 0.15, baseCash: 1250000, taxLimit: 0,       baseYtdDeposit: 0,       taxType: '' },
    { institution: '신한투자증권', productName: '종합위탁(일반)', account: '종합위탁(일반)', groupCatId: 'ast_sec', isPension: false, feeRate: 0.015, sellTaxRate: 0.15, baseCash: 840000,  taxLimit: 0,       baseYtdDeposit: 0,       taxType: '' },
    { institution: '신한투자증권', productName: '연금저축펀드',   account: '연금저축펀드',   groupCatId: 'ast_pen', isPension: true,  feeRate: 0.015, sellTaxRate: 0,    baseCash: 450000,  taxLimit: 6000000, baseYtdDeposit: 4800000, taxType: '연금저축 (단독 600만)' },
    { institution: '신한투자증권', productName: '개인형 IRP',     account: '개인형 IRP',     groupCatId: 'ast_pen', isPension: true,  feeRate: 0.015, sellTaxRate: 0,    baseCash: 320000,  taxLimit: 3000000, baseYtdDeposit: 2100000, taxType: 'IRP (합산 900만 한도)' },
    { institution: '신한투자증권', productName: 'DC형 퇴직연금',  account: 'DC형 퇴직연금',  groupCatId: 'ast_pen', isPension: true,  feeRate: 0.015, sellTaxRate: 0,    baseCash: 150000,  taxLimit: 0,       baseYtdDeposit: 0,       taxType: 'DC형 (개인추가납입 없음)' },
    { institution: '미래에셋증권', productName: '해외주식 계좌',  account: '해외주식 계좌',  groupCatId: 'ast_sec', isPension: false, isForeign: true, currency: 'USD', feeRate: 0.07, sellTaxRate: 0, baseCash: 500000, taxLimit: 0, baseYtdDeposit: 0, taxType: '' }
  ];
}

/* Unified 3-Tier Account Registry: 금융사 → 상품(#자산/부채 중분류 해시태그) → 계좌(+증권 수수료 설정) */
function getDefaultAccountHierarchy() {
  return [
    {
      id: 'fin_shinhan_inv',
      name: '신한투자증권',
      products: [
        {
          id: 'fp_sh_isa',
          name: '중개형 ISA',
          hashtags: ['#ISA'],
          accounts: [
            { id: 'fa_sh_isa', name: '중개형 ISA', accountNo: '', isSecurities: true, isForeign: false, feeRate: 0.015, sellTaxRate: 0.15, taxLimit: 0, taxType: '', baseCash: 1250000, baseYtdDeposit: 0 }
          ]
        },
        {
          id: 'fp_sh_gen',
          name: '종합위탁(일반)',
          hashtags: ['#국내주식/ETF'],
          accounts: [
            { id: 'fa_sh_gen', name: '종합위탁(일반)', accountNo: '', isSecurities: true, isForeign: false, feeRate: 0.015, sellTaxRate: 0.15, taxLimit: 0, taxType: '', baseCash: 840000, baseYtdDeposit: 0 }
          ]
        },
        {
          id: 'fp_sh_pen',
          name: '연금저축펀드',
          hashtags: ['#연금저축'],
          accounts: [
            { id: 'fa_sh_pen', name: '연금저축펀드', accountNo: '', isSecurities: true, isForeign: false, feeRate: 0.015, sellTaxRate: 0, taxLimit: 6000000, taxType: '연금저축 (단독 600만)', baseCash: 450000, baseYtdDeposit: 4800000 }
          ]
        },
        {
          id: 'fp_sh_irp',
          name: '개인형 IRP',
          hashtags: ['#IRP'],
          accounts: [
            { id: 'fa_sh_irp', name: '개인형 IRP', accountNo: '', isSecurities: true, isForeign: false, feeRate: 0.015, sellTaxRate: 0, taxLimit: 3000000, taxType: 'IRP (합산 900만 한도)', baseCash: 320000, baseYtdDeposit: 2100000 }
          ]
        },
        {
          id: 'fp_sh_dc',
          name: 'DC형 퇴직연금',
          hashtags: ['#퇴직연금(DC)'],
          accounts: [
            { id: 'fa_sh_dc', name: 'DC형 퇴직연금', accountNo: '', isSecurities: true, isForeign: false, feeRate: 0.015, sellTaxRate: 0, taxLimit: 0, taxType: 'DC형 (개인추가납입 없음)', baseCash: 150000, baseYtdDeposit: 0 }
          ]
        },
        {
          id: 'fp_sh_cma',
          name: '발행어음형 CMA',
          hashtags: ['#CMA/파킹통장'],
          accounts: [
            { id: 'fa_sh_cma', name: '발행어음형 CMA', accountNo: '', isSecurities: false, isForeign: false, feeRate: 0, sellTaxRate: 0, taxLimit: 0, taxType: '', baseCash: 0, baseYtdDeposit: 0 }
          ]
        }
      ]
    },
    {
      id: 'fin_mirae',
      name: '미래에셋증권',
      products: [
        {
          id: 'fp_mr_us',
          name: '해외주식 계좌',
          hashtags: ['#해외주식'],
          accounts: [
            { id: 'fa_mr_us', name: '해외주식 계좌', accountNo: '', isSecurities: true, isForeign: true, feeRate: 0.07, sellTaxRate: 0, taxLimit: 0, taxType: '', baseCash: 500000, baseYtdDeposit: 0 }
          ]
        }
      ]
    },
    {
      id: 'fin_shinhan_bank',
      name: '신한은행',
      products: [
        {
          id: 'fp_shb_sal',
          name: '급여 입출금통장',
          hashtags: ['#입출금통장'],
          accounts: [
            { id: 'fa_shb_sal', name: '급여 입출금통장', accountNo: '', isSecurities: false, isForeign: false, feeRate: 0, sellTaxRate: 0, taxLimit: 0, taxType: '', baseCash: 0, baseYtdDeposit: 0 }
          ]
        },
        {
          id: 'fp_shb_dep',
          name: '쏠편한 정기예금',
          hashtags: ['#정기예금'],
          accounts: [
            { id: 'fa_shb_dep', name: '쏠편한 정기예금', accountNo: '', isSecurities: false, isForeign: false, feeRate: 0, sellTaxRate: 0, taxLimit: 0, taxType: '', baseCash: 0, baseYtdDeposit: 0 }
          ]
        },
        {
          id: 'fp_shb_loan',
          name: '직장인 신용대출',
          hashtags: ['#신용대출'],
          accounts: [
            { id: 'fa_shb_loan', name: '신용대출 계좌', accountNo: '', isSecurities: false, isForeign: false, feeRate: 0, sellTaxRate: 0, taxLimit: 0, taxType: '', baseCash: 0, baseYtdDeposit: 0 }
          ]
        }
      ]
    },
    {
      id: 'fin_kakao',
      name: '카카오뱅크',
      products: [
        {
          id: 'fp_kk_safe',
          name: '세이프박스',
          hashtags: ['#CMA/파킹통장'],
          accounts: [
            { id: 'fa_kk_safe', name: '세이프박스', accountNo: '', isSecurities: false, isForeign: false, feeRate: 0, sellTaxRate: 0, taxLimit: 0, taxType: '', baseCash: 0, baseYtdDeposit: 0 }
          ]
        },
        {
          id: 'fp_kk_dep',
          name: '정기예금 1호',
          hashtags: ['#정기예금'],
          accounts: [
            { id: 'fa_kk_dep', name: '정기예금 1호', accountNo: '', isSecurities: false, isForeign: false, feeRate: 0, sellTaxRate: 0, taxLimit: 0, taxType: '', baseCash: 0, baseYtdDeposit: 0 }
          ]
        }
      ]
    },
    {
      id: 'fin_woori',
      name: '우리은행',
      products: [
        {
          id: 'fp_wr_sav',
          name: '특판 자유적금',
          hashtags: ['#적금'],
          accounts: [
            { id: 'fa_wr_sav', name: '특판 자유적금', accountNo: '', isSecurities: false, isForeign: false, feeRate: 0, sellTaxRate: 0, taxLimit: 0, taxType: '', baseCash: 0, baseYtdDeposit: 0 }
          ]
        }
      ]
    },
    {
      id: 'fin_private',
      name: '사인간거래',
      isCardCompany: false,
      creditLimit: 0,
      products: [
        {
          id: 'fp_priv_rent',
          name: '임대보증금 거래',
          hashtags: ['#전세보증금'],
          accounts: [
            { id: 'fa_priv_1', name: '계좌이체', accountNo: '', isSecurities: false, isForeign: false, feeRate: 0, sellTaxRate: 0, taxLimit: 0, taxType: '', baseCash: 0, baseYtdDeposit: 0 },
            { id: 'fa_priv_2', name: '직접거래(차용증)', accountNo: '', isSecurities: false, isForeign: false, feeRate: 0, sellTaxRate: 0, taxLimit: 0, taxType: '', baseCash: 0, baseYtdDeposit: 0 }
          ]
        }
      ]
    },
    {
      id: 'fin_shinhan_card',
      name: '신한카드',
      isCardCompany: true,
      creditLimit: 6000000,
      products: [
        {
          id: 'p_sh_mrlife',
          name: '신한 Mr.Life',
          cardType: '신용카드',
          benefitType: 'discount',
          noPerfTotalLimit: 0,
          perfExcludedCats: ['상품권', '국세', '지방세', '과태료', '연회비', '수수료', '연체료'],
          perfTiers: [
            { step: 1, label: '1단계', amount: 300000, totalLimit: 10000 },
            { step: 2, label: '2단계', amount: 500000, totalLimit: 20000 },
            { step: 3, label: '3단계', amount: 1000000, totalLimit: 50000 }
          ],
          benefitCategories: [
            {
              id: 'svc_sh_1', name: '월납요금(공과금)', benefitType: 'discount', calcMode: 'rate', limit: 10000, discountRate: 10, fixedAmount: 0,
              useTierDiff: true,
              tierRules: [
                { step: 1, minAmount: 300000, limit: 3000, rate: 10, fixedAmount: 0 },
                { step: 2, minAmount: 500000, limit: 7000, rate: 10, fixedAmount: 0 },
                { step: 3, minAmount: 1000000, limit: 10000, rate: 10, fixedAmount: 0 }
              ],
              expenseTargets: ['전기/가스', '휴대폰요금', '인터넷/TV'], targetLimits: { '전기/가스': 5000, '휴대폰요금': 5000, '인터넷/TV': 5000 }, targetDailyCounts: { '전기/가스': 1, '휴대폰요금': 1, '인터넷/TV': 1 }
            },
            {
              id: 'svc_sh_2', name: 'TIME할인(통합)', benefitType: 'discount', calcMode: 'rate', limit: 10000, discountRate: 10, fixedAmount: 0,
              useTierDiff: true,
              tierRules: [
                { step: 1, minAmount: 300000, limit: 10000, rate: 10, fixedAmount: 0 },
                { step: 2, minAmount: 500000, limit: 20000, rate: 10, fixedAmount: 0 },
                { step: 3, minAmount: 1000000, limit: 30000, rate: 10, fixedAmount: 0 }
              ],
              expenseTargets: ['편의점', '커피/음료', '배달음식'], targetLimits: { '편의점': 1000, '커피/음료': 1000, '배달음식': 1000 }, targetDailyCounts: { '편의점': 1, '커피/음료': 1, '배달음식': 1 }
            },
            {
              id: 'svc_sh_3', name: '주말할인(통합)', benefitType: 'discount', calcMode: 'rate', limit: 10000, discountRate: 10, fixedAmount: 0,
              useTierDiff: true,
              tierRules: [
                { step: 1, minAmount: 300000, limit: 3000, rate: 10, fixedAmount: 0 },
                { step: 2, minAmount: 500000, limit: 7000, rate: 10, fixedAmount: 0 },
                { step: 3, minAmount: 1000000, limit: 10000, rate: 10, fixedAmount: 0 }
              ],
              expenseTargets: ['대형마트', '주유/충전'], targetLimits: { '대형마트': 5000, '주유/충전': 5000 }, targetDailyCounts: { '대형마트': 1, '주유/충전': 1 }
            }
          ]
        },
        {
          id: 'p_sh_deep',
          name: '신한 Deep Oil',
          cardType: '신용카드',
          benefitType: 'discount',
          noPerfTotalLimit: 0,
          perfExcludedCats: ['상품권', '국세', '지방세', '관리비', '연회비', '수수료', '연체료'],
          perfTiers: [
            { step: 1, label: '1단계', amount: 300000, totalLimit: 15000 },
            { step: 2, label: '2단계', amount: 700000, totalLimit: 30000 }
          ],
          benefitCategories: [
            {
              id: 'svc_shd_1', name: '차량서비스(통합)', benefitType: 'discount', calcMode: 'rate', limit: 15000, discountRate: 10, fixedAmount: 0,
              useTierDiff: true,
              tierRules: [
                { step: 1, minAmount: 300000, limit: 15000, rate: 10, fixedAmount: 0 },
                { step: 2, minAmount: 700000, limit: 30000, rate: 10, fixedAmount: 0 }
              ],
              expenseTargets: ['주유/충전', '정비/세차', '주차/통행료'], targetLimits: { '주유/충전': 5000, '정비/세차': 5000, '주차/통행료': 5000 }, targetDailyCounts: { '주유/충전': 1, '정비/세차': 1, '주차/통행료': 1 }
            },
            {
              id: 'svc_shd_2', name: '생활서비스(통합)', benefitType: 'discount', calcMode: 'rate', limit: 15000, discountRate: 5, fixedAmount: 0,
              useTierDiff: true,
              tierRules: [
                { step: 1, minAmount: 300000, limit: 15000, rate: 5, fixedAmount: 0 },
                { step: 2, minAmount: 700000, limit: 30000, rate: 5, fixedAmount: 0 }
              ],
              expenseTargets: ['편의점', '커피/음료'], targetLimits: { '편의점': 2000, '커피/음료': 2000 }, targetDailyCounts: { '편의점': 1, '커피/음료': 1 }
            }
          ]
        },
        {
          id: 'p_sh_sline',
          name: '신한 S-Line 체크',
          cardType: '체크카드',
          benefitType: 'point',
          perfExcludedCats: ['상품권', '국세', '지방세', '연회비', '수수료'],
          perfTiers: [{ step: 1, label: '1단계', amount: 300000 }],
          benefitCategories: [
            { id: 'svc_shs_1', name: '생활적립(통합)', benefitType: 'point', calcMode: 'rate', limit: 10000, discountRate: 5, fixedAmount: 0, expenseTargets: ['점심식사', '지하철/버스'], targetLimits: { '점심식사': 1000, '지하철/버스': 2000 }, targetDailyCounts: { '점심식사': 1 } }
          ]
        }
      ]
    },
    {
      id: 'fin_samsung_card',
      name: '삼성카드',
      isCardCompany: true,
      creditLimit: 5000000,
      products: [
        {
          id: 'p_ss_id',
          name: '삼성 iD ON',
          cardType: '신용카드',
          perfExcludedCats: ['상품권', '국세', '지방세', '과태료', '관리비', '연회비', '수수료', '연체료'],
          perfTiers: [
            { step: 1, label: '1단계', amount: 300000 },
            { step: 2, label: '2단계', amount: 600000 }
          ],
          benefitCategories: [
            { id: 'svc_ss_1', name: '맞춤자동할인(통합)', limit: 10000, discountRate: 30, expenseTargets: ['커피/음료', '배달음식', '베이커리'], targetLimits: { '커피/음료': 5000, '배달음식': 5000, '베이커리': 5000 }, targetDailyCounts: {} },
            { id: 'svc_ss_2', name: '교통/통신/구독(통합)', limit: 20000, discountRate: 10, expenseTargets: ['지하철/버스', '휴대폰요금', 'OTT/구독'], targetLimits: { '지하철/버스': 5000, '휴대폰요금': 5000, 'OTT/구독': 5000 }, targetDailyCounts: {} }
          ]
        }
      ]
    },
    {
      id: 'fin_hyundai_card',
      name: '현대카드',
      isCardCompany: true,
      creditLimit: 4000000,
      products: [
        {
          id: 'p_hd_zero',
          name: '현대 ZERO Edition3',
          cardType: '신용카드',
          perfExcludedCats: [],
          perfTiers: [],
          benefitCategories: [
            { id: 'svc_hd_1', name: '무제한 기본할인', limit: 0, discountRate: 1.5, expenseTargets: ['외식', '카페/간식', '장보기'], targetLimits: {}, targetDailyCounts: {} }
          ]
        }
      ]
    }
  ];
}

function getDefaultAssetDetails() {
  const secBaseItems = [
    { institution: '신한투자증권', account: '중개형 ISA', name: '우리금융지주', ticker: '316140.KS', tags: ['#국내배당', '#금융'], qty: 1200, avgPrice: 14800, curPrice: 17200 },
    { institution: '신한투자증권', account: '중개형 ISA', name: '맥쿼리인프라', ticker: '088980.KS', tags: ['#국내배당', '#인프라'], qty: 1400, avgPrice: 11850, curPrice: 12100 },
    { institution: '신한투자증권', account: '중개형 ISA', name: 'TIGER 미국나스닥100타겟데일리커버드콜', ticker: '486290.KS', tags: ['#커버드콜', '#월배당'], qty: 2100, avgPrice: 10200, curPrice: 10850 },
    { institution: '신한투자증권', account: '종합위탁(일반)', name: '신한지주', ticker: '055550.KS', tags: ['#국내배당', '#금융'], qty: 320, avgPrice: 48500, curPrice: 54200 },
    { institution: '신한투자증권', account: '종합위탁(일반)', name: '미국 30년 국채 ETF', ticker: '453850.KS', tags: ['#채권', '#안전자산'], qty: 1100, avgPrice: 10400, curPrice: 9850 }
  ];
  const penBaseItems = [
    { institution: '신한투자증권', account: '연금저축펀드', name: 'SOL 미국배당다우존스', ticker: '446720.KS', tags: ['#미국배당', '#월배당'], qty: 1500, avgPrice: 11200, curPrice: 12050 },
    { institution: '신한투자증권', account: '연금저축펀드', name: 'KODEX 인도Nifty50', ticker: '453810.KS', tags: ['#신흥국', '#지수추종'], qty: 800, avgPrice: 12400, curPrice: 13850 },
    { institution: '신한투자증권', account: '개인형 IRP',   name: 'TIGER 미국S&P500', ticker: '360750.KS', tags: ['#지수추종', '#미국성장'], qty: 950, avgPrice: 16200, curPrice: 19400 },
    { institution: '신한투자증권', account: 'DC형 퇴직연금', name: '단기통안채 / RP', ticker: '', tags: ['#채권', '#안전자산'], qty: 1, avgPrice: 18500000, curPrice: 19120000 }
  ];

  return [
    {
      catId: 'ast_re',
      type: 'realestate',
      name: '부동산',
      color: '#2563eb',
      items: [
        { name: '판교 주거용 오피스텔', location: '경기 성남시 분당구', propType: '오피스텔 (임대)', buyPrice: 245000000, currentValue: 265000000, deposit: 150000000, monthlyRent: 500000, note: '임대차 갱신 완료' }
      ]
    },
    {
      catId: 'ast_sec',
      type: 'securities',
      name: '증권 (주식/ETF)',
      color: '#16a34a',
      baseItems: JSON.parse(JSON.stringify(secBaseItems)),
      items: JSON.parse(JSON.stringify(secBaseItems)),
      accountMeta: {}
    },
    {
      catId: 'ast_pen',
      type: 'pension',
      name: '연금 (연금저축/IRP)',
      color: '#7c3aed',
      baseItems: JSON.parse(JSON.stringify(penBaseItems)),
      items: JSON.parse(JSON.stringify(penBaseItems)),
      accountMeta: {}
    },
    {
      catId: 'ast_dep',
      type: 'deposit',
      name: '예적금',
      color: '#d97706',
      items: [
        { institution: '신한은행', account: '정기예금 계좌', product: '쏠편한 정기예금', period: '2026.01 ~ 2027.01 (12개월)', rate: 3.45, balance: 20000000 },
        { institution: '카카오뱅크', account: '정기예금 계좌', product: '정기예금 1호', period: '2026.04 ~ 2027.04 (12개월)', rate: 3.30, balance: 15000000 },
        { institution: '우리은행', account: '적금 계좌', product: '특판 자유적금', period: '2026.02 ~ 2027.02 (12개월)', rate: 4.10, balance: 7200000 }
      ]
    },
    {
      catId: 'ast_cash',
      type: 'cash',
      name: '유동성 (입출금/CMA)',
      color: '#0d9488',
      items: [
        { institution: '신한투자증권', account: 'CMA 계좌', product: '발행어음형 CMA', period: '수시입출금', rate: 3.15, balance: 18420000 },
        { institution: '카카오뱅크', account: '입출금 계좌', product: '세이프박스', period: '수시입출금', rate: 2.20, balance: 8500000 },
        { institution: '신한은행', account: '급여통장 계좌', product: '급여 입출금통장', period: '수시입출금', rate: 0.10, balance: 4250000 }
      ]
    },
    {
      catId: 'ast_etc',
      type: 'etc',
      name: '대체/기타자산',
      color: '#e11d48',
      items: [
        { name: 'KRX 금현물', account: '금현물계좌', ticker: '', tags: ['#원자재', '#안전자산'], qty: 45, avgPrice: 108000, curPrice: 124500 },
        { name: '주요 디지털자산', account: '거래소', ticker: '', tags: ['#디지털자산'], qty: 1, avgPrice: 4200000, curPrice: 5150000 }
      ]
    }
  ];
}

function calcAssetGroupTotal(group) {
  if (!group || !group.items) return 0;
  if (group.type === 'realestate') return group.items.reduce((s, it) => s + (Number(it.currentValue) || 0), 0);
  if (group.type === 'deposit' || group.type === 'cash') return group.items.reduce((s, it) => s + (Number(it.balance) || 0), 0);
  const stockSum = group.items.reduce((s, it) => s + (Number(it.qty) || 0) * (Number(it.curPrice) || 0), 0);
  const cashSum = Object.values(group.accountMeta || {}).reduce((s, m) => s + (Number(m.cash) || 0), 0);
  return stockSum + cashSum;
}

function getDefaultState() {
  const assetDetails = getDefaultAssetDetails();
  const investAccounts = getDefaultInvestAccounts();
  const s = {
    currentYear: 2026,
    currentMonth: 12,
    lastPriceSync: null,
    rentConversionRate: 4.5,
    users: getDefaultUsers(),
    virtualIncomeTransactions: [],
    investAccounts,
    secTransactions: [
      { id: 'stx_init1', txType: 'deposit', date: '2026-12-05', institution: '신한투자증권', account: '연금저축펀드', groupCatId: 'ast_pen', itemName: '', ticker: '', tags: [], qty: 0, price: 0, amount: 500000, memo: '12월 연말정산 추가납입', createdAt: 1 },
      { id: 'stx_init2', txType: 'buy',     date: '2026-12-08', institution: '신한투자증권', account: '중개형 ISA',   groupCatId: 'ast_sec', itemName: '우리금융지주', ticker: '316140.KS', tags: ['#국내배당', '#금융'], qty: 50, price: 17000, rawPrice: 17000, amount: 850000, fee: 128, rawFee: 128, tax: 0, rawTax: 0, memo: '배당락 전 추가매수', createdAt: 2 }
    ],
    expenseTransactions: [
      {
        id: 'etx_init1',
        date: '2026-12-10',
        user: '본인',
        cat1: '식비',
        cat2: '외식',
        cat3: '점심식사',
        payType: '신용카드',
        payInst: '신한카드',
        payProd: '신한 Mr.Life',
        amount: 15000,
        benefit: 150,
        benefitAuto: true,
        discountApplied: false,
        discountAmt: 0,
        netAmount: 15000,
        installment: 1,
        interestFree: false,
        includePerf: true,
        includeTax: true,
        memo: '팀원들과 점심식사',
        createdAt: 1
      },
      {
        id: 'etx_init2',
        date: '2026-11-15',
        user: '본인',
        cat1: '여가/취미',
        cat2: '골프/운동',
        cat3: '용품구매',
        payType: '신용카드',
        payInst: '삼성카드',
        payProd: '삼성 iD ON',
        amount: 900000,
        benefit: 9000,
        benefitAuto: true,
        discountApplied: false,
        discountAmt: 0,
        netAmount: 900000,
        installment: 3,
        interestFree: true,
        includePerf: true,
        includeTax: true,
        memo: '드라이버 샤프트 교체 (3개월 무이자)',
        createdAt: 2
      },
      {
        id: 'etx_init3',
        date: '2026-12-07',
        user: '가족/공동',
        cat1: '식비',
        cat2: '장보기',
        cat3: '대형마트',
        payType: '신용카드',
        payInst: '신한카드',
        payProd: '신한 Mr.Life',
        amount: 148000,
        benefit: 5000,
        benefitAuto: true,
        discountApplied: false,
        discountAmt: 0,
        netAmount: 148000,
        installment: 1,
        interestFree: false,
        includePerf: true,
        includeTax: true,
        memo: '주말 대형마트 장보기',
        createdAt: 3
      },
      {
        id: 'etx_init4',
        date: '2026-12-09',
        user: '회사/경비',
        cat1: '교통/차량',
        cat2: '차량유지',
        cat3: '주유/충전',
        payType: '신용카드',
        payInst: '신한카드',
        payProd: '신한 Deep Oil',
        amount: 72000,
        benefit: 5000,
        benefitAuto: true,
        discountApplied: false,
        discountAmt: 0,
        netAmount: 72000,
        installment: 1,
        interestFree: false,
        includePerf: true,
        includeTax: false,
        memo: '외근 이동 주유비',
        createdAt: 4
      },
      {
        id: 'etx_init5',
        date: '2026-11-22',
        user: '가족/공동',
        cat1: '식비',
        cat2: '외식',
        cat3: '저녁식사',
        payType: '신용카드',
        payInst: '삼성카드',
        payProd: '삼성 iD ON',
        amount: 96000,
        benefit: 2880,
        benefitAuto: true,
        discountApplied: false,
        discountAmt: 0,
        netAmount: 96000,
        installment: 1,
        interestFree: false,
        includePerf: true,
        includeTax: true,
        memo: '가족 저녁 외식',
        createdAt: 5
      }
    ],
    annualSalaryOverride: 0,
    payrollRecords: [
      {
        id: 'pay_init_11',
        payDate: '2026-11-25',
        payYM: '2026-11',
        user: '본인',
        bank: '신한은행',
        account: '급여 입출금통장',
        earnings: [
          { name: '기본급', amount: 4650000, taxable: true },
          { name: '직무수당', amount: 650000, taxable: true },
          { name: '식대', amount: 200000, taxable: false },
          { name: '차량유지비', amount: 200000, taxable: false }
        ],
        deductions: {
          incomeTax: 312000,
          localIncomeTax: 31200,
          nationalPension: 238500,
          healthInsurance: 187500,
          longTermCare: 24272,
          employmentInsurance: 36250
        },
        otherDeductions: [],
        grossPay: 5700000,
        taxablePay: 5300000,
        nonTaxablePay: 400000,
        totalDeductions: 829722,
        netPay: 4870278,
        linkedIncomeTxId: 'itx_pay_11',
        memo: '2026년 11월 정기급여',
        createdAt: 1
      },
      {
        id: 'pay_init_12',
        payDate: '2026-12-25',
        payYM: '2026-12',
        user: '본인',
        bank: '신한은행',
        account: '급여 입출금통장',
        earnings: [
          { name: '기본급', amount: 4650000, taxable: true },
          { name: '직무수당', amount: 650000, taxable: true },
          { name: '식대', amount: 200000, taxable: false },
          { name: '차량유지비', amount: 200000, taxable: false }
        ],
        deductions: {
          incomeTax: 312000,
          localIncomeTax: 31200,
          nationalPension: 238500,
          healthInsurance: 187500,
          longTermCare: 24272,
          employmentInsurance: 36250
        },
        otherDeductions: [],
        grossPay: 5700000,
        taxablePay: 5300000,
        nonTaxablePay: 400000,
        totalDeductions: 829722,
        netPay: 4870278,
        linkedIncomeTxId: 'itx_pay_12',
        memo: '2026년 12월 정기급여',
        createdAt: 2
      }
    ],
    incomeTransactions: [
      {
        id: 'itx_pay_11',
        linkedPayrollId: 'pay_init_11',
        date: '2026-11-25',
        user: '본인',
        cat1: '근로소득',
        cat2: '정기급여',
        bank: '신한은행',
        account: '급여 입출금통장',
        amount: 4870278,
        includeTax: true,
        memo: '[급여명세서 2026-11] 세전 5,700,000원 / 공제 829,722원',
        createdAt: 1
      },
      {
        id: 'itx_pay_12',
        linkedPayrollId: 'pay_init_12',
        date: '2026-12-25',
        user: '본인',
        cat1: '근로소득',
        cat2: '정기급여',
        bank: '신한은행',
        account: '급여 입출금통장',
        amount: 4870278,
        includeTax: true,
        memo: '[급여명세서 2026-12] 세전 5,700,000원 / 공제 829,722원',
        createdAt: 2
      },
      {
        id: 'itx_init1',
        date: '2026-12-10',
        user: '본인',
        cat1: '근로소득',
        cat2: '상여/성과급',
        bank: '신한은행',
        account: '급여 입출금통장',
        amount: 501552,
        includeTax: true,
        memo: '연말 상여금 및 초과근무 수당 반영',
        createdAt: 3
      }
    ],
    debtTransactions: [
      {
        id: 'dtx_init1',
        action: 'start',
        startDate: '2025-12-01',
        endDate: '2028-12-01',
        debtor: '본인',
        creditor: '신한은행',
        category: '신용/담보대출',
        propertyName: '',
        bank: '신한은행',
        account: '급여 입출금통장',
        amount: 32000000,
        rate: 4.35,
        repayType: 'equal',
        memo: '직장인 신용대출 원리금균등',
        createdAt: 1
      },
      {
        id: 'dtx_init2',
        action: 'start',
        startDate: '2026-10-15',
        endDate: '2028-10-14',
        debtor: '본인',
        creditor: '임차인',
        category: '임대보증금',
        propertyName: '판교 주거용 오피스텔',
        bank: '사인간거래',
        account: '계좌이체',
        amount: 150000000,
        rate: 4.5,
        repayType: 'bullet',
        memo: '임대차 갱신 보증금 (전월세전환율 4.5%)',
        createdAt: 2
      }
    ],
    assetTransactions: [
      {
        id: 'atx_init1',
        action: 'acquire',
        date: '2026-12-05',
        owner: '본인',
        itemName: '특판 자유적금 12월 납입',
        category: '예적금',
        bank: '우리은행',
        account: '특판 자유적금',
        amount: 600000,
        rate: 4.1,
        memo: '월 정기 적금 불입',
        createdAt: 1
      }
    ],
    logs: [],
    categories: {
      income: [
        { id: 'inc_1', name: '근로소득', ref: 4246830, history: { '2026-07': 4780000, '2026-08': 4820000, '2026-09': 5150000, '2026-10': 4850000, '2026-11': 4870278, '2026-12': 5371830 }, reason: '연말 정기 상여 및 초과근무 수당이 반영되어 전월 대비 크게 증가했습니다.' },
        { id: 'inc_2', name: '금융소득', ref: 800000,  history: { '2026-07': 420000,  '2026-08': 380000,  '2026-09': 610000,  '2026-10': 450000,  '2026-11': 520000,  '2026-12': 890000  }, reason: '분기 배당금 및 월배당 ETF 분배금 수령액이 집중되면서 증가했습니다.' },
        { id: 'inc_3', name: '사업소득', ref: 500000,  history: { '2026-07': 500000,  '2026-08': 500000,  '2026-09': 500000,  '2026-10': 500000,  '2026-11': 500000,  '2026-12': 500000  }, reason: '고정 임대 월세 수입으로 전월과 변동 없이 안정적으로 유지되었습니다.' },
        { id: 'inc_4', name: '양도·기타소득', ref: 0, history: { '2026-07': 0,       '2026-08': 0,       '2026-09': 0,       '2026-10': 0,       '2026-11': 0,       '2026-12': 0       }, reason: '증권·부동산 양도차익 및 비정기 기타수입을 관리하는 항목입니다.' },
        { id: 'inc_5', name: '연금소득', ref: 0,       history: { '2026-07': 0,       '2026-08': 0,       '2026-09': 0,       '2026-10': 0,       '2026-11': 0,       '2026-12': 0       }, reason: '공적연금 및 연금저축·IRP 수령액을 분리 관리하는 항목입니다.' }
      ],
      expense: [
        { id: 'exp_1', name: '식비',     ref: 900000,  history: { '2026-07': 780000,  '2026-08': 840000,  '2026-09': 910000,  '2026-10': 790000,  '2026-11': 810000,  '2026-12': 934000  }, reason: '연말 모임 및 외식 빈도가 늘어나며 전월 대비 지출이 상승했습니다.' },
        { id: 'exp_2', name: '주거/통신', ref: 750000, history: { '2026-07': 680000,  '2026-08': 740000,  '2026-09': 690000,  '2026-10': 670000,  '2026-11': 710000,  '2026-12': 765000  }, reason: '동절기 난방비 및 관리비 계절 요인으로 소폭 증가했습니다.' },
        { id: 'exp_3', name: '교통/차량', ref: 450000, history: { '2026-07': 390000,  '2026-08': 420000,  '2026-09': 510000,  '2026-10': 380000,  '2026-11': 440000,  '2026-12': 385000  }, reason: '전월 차량 소모품 정비 비용이 빠지면서 이번 달 지출이 감소했습니다.' },
        { id: 'exp_4', name: '여가/취미', ref: 500000, history: { '2026-07': 450000,  '2026-08': 520000,  '2026-09': 480000,  '2026-10': 610000,  '2026-11': 490000,  '2026-12': 430000  }, reason: '야외 활동이 줄어들며 전월 대비 절감되었습니다.' },
        { id: 'exp_5', name: '쇼핑',      ref: 300000, history: { '2026-07': 0,       '2026-08': 0,       '2026-09': 0,       '2026-10': 0,       '2026-11': 0,       '2026-12': 0       }, reason: '온라인(쇼핑몰·상품권) 및 오프라인 쇼핑 지출 항목입니다.' },
        { id: 'exp_6', name: '생활/의료', ref: 200000, history: { '2026-07': 0,       '2026-08': 0,       '2026-09': 0,       '2026-10': 0,       '2026-11': 0,       '2026-12': 0       }, reason: '생활비·잡비 및 병원·한의원·약국 의료비 지출 항목입니다.' },
        { id: 'exp_7', name: '세금/납부', ref: 200000, history: { '2026-07': 0,       '2026-08': 0,       '2026-09': 0,       '2026-10': 0,       '2026-11': 0,       '2026-12': 0       }, reason: '국세·지방세·과태료, 연회비·수수료 및 경조사비 지출 항목입니다.' }
      ],
      asset: [
        { id: 'ast_re',   name: '부동산',            ref: 0, history: { '2026-07': 260000000, '2026-08': 260000000, '2026-09': 262000000, '2026-10': 262000000, '2026-11': 265000000, '2026-12': 265000000 }, reason: '최근 실거래가 시세 반영으로 보합·완만한 상승세를 유지했습니다.' },
        { id: 'ast_sec',  name: '증권 (주식/ETF)',   ref: 0, history: { '2026-07': 78500000,  '2026-08': 81200000,  '2026-09': 83100000,  '2026-10': 84600000,  '2026-11': 86800000,  '2026-12': 89000000  }, reason: '배당 재투자 및 보유 배당·커버드콜 ETF 평가이익 상승이 반영되었습니다.' },
        { id: 'ast_pen',  name: '연금 (연금저축/IRP)', ref: 0, history: { '2026-07': 59800000,  '2026-08': 61500000,  '2026-09': 63200000,  '2026-10': 64900000,  '2026-11': 66400000,  '2026-12': 68000000  }, reason: '연말 세액공제 한도 추가 납입 및 해외지수 ETF 상승으로 증가했습니다.' },
        { id: 'ast_dep',  name: '예적금',            ref: 0, history: { '2026-07': 38600000,  '2026-08': 39200000,  '2026-09': 39800000,  '2026-10': 40400000,  '2026-11': 41600000,  '2026-12': 42200000  }, reason: '월 적금 불입액(60만원)이 정상 납입되어 잔액이 증가했습니다.' },
        { id: 'ast_cash', name: '유동성 (입출금/CMA)', ref: 0, history: { '2026-07': 25800000,  '2026-08': 26900000,  '2026-09': 28100000,  '2026-10': 29200000,  '2026-11': 29800000,  '2026-12': 31170000  }, reason: '잉여 현금흐름 유입과 CMA 이자 누적으로 대기자금이 늘었습니다.' },
        { id: 'ast_etc',  name: '대체/기타자산',     ref: 0, history: { '2026-07': 9100000,   '2026-08': 9450000,   '2026-09': 9800000,   '2026-10': 10100000,  '2026-11': 10350000,  '2026-12': 10752500  }, reason: '금현물 시세 상승 및 디지털자산 평가액 회복이 반영되었습니다.' }
      ],
      debt: [
        { id: 'dbt_1', name: '임대보증금', ref: 0, history: { '2026-07': 150000000, '2026-08': 150000000, '2026-09': 150000000, '2026-10': 150000000, '2026-11': 150000000, '2026-12': 150000000 }, reason: '오피스텔 임대 보증금으로 변동 없이 유지되고 있습니다.' },
        { id: 'dbt_2', name: '신용/담보대출', ref: 0, history: { '2026-07': 35000000,  '2026-08': 34400000,  '2026-09': 33800000,  '2026-10': 33200000,  '2026-11': 32600000,  '2026-12': 32000000  }, reason: '매월 원금 분할상환으로 대출 잔액이 60만원씩 축소되었습니다.' },
        { id: 'dbt_3', name: '카드할부', ref: 0, history: { '2026-07': 1850000,   '2026-08': 1500000,   '2026-09': 1200000,   '2026-10': 1450000,   '2026-11': 1100000,   '2026-12': 820000    }, reason: '기존 무이자 할부 회차 종료로 잔여 할부 원금이 감소했습니다.' }
      ]
    },
    paymentHierarchy: getDefaultPaymentHierarchy(),
    accountHierarchy: getDefaultAccountHierarchy(),
    assetDetails
  };
  return s;
}

let state = loadState();

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed.assetDetails && parsed.investAccounts && Array.isArray(parsed.secTransactions)) { if (!Array.isArray(parsed.expenseTransactions)) parsed.expenseTransactions = []; if (!Array.isArray(parsed.incomeTransactions)) parsed.incomeTransactions = []; if (!Array.isArray(parsed.debtTransactions)) parsed.debtTransactions = []; if (!Array.isArray(parsed.virtualIncomeTransactions)) parsed.virtualIncomeTransactions = []; if (!Array.isArray(parsed.assetTransactions)) parsed.assetTransactions = []; if (typeof parsed.rentConversionRate !== 'number') parsed.rentConversionRate = 4.5; if (!Array.isArray(parsed.accountHierarchy)) parsed.accountHierarchy = getDefaultAccountHierarchy(); if (!Array.isArray(parsed.users) || !parsed.users.length) parsed.users = getDefaultUsers(); if (!Array.isArray(parsed.payrollRecords)) parsed.payrollRecords = []; if (typeof parsed.annualSalaryOverride !== 'number') parsed.annualSalaryOverride = 0; return parsed; }
    }
  } catch (e) {}
  return getDefaultState();
}

function ensureCategoryHierarchy(targetState) {
  if (!targetState || !targetState.categories) return;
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
    targetState.accountHierarchy = getDefaultAccountHierarchy();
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
      (prod.accounts || []).forEach(acc => {
        const isSec = !!acc.isSecurities || !!(cls && cls.isSecurities);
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
          taxType: acc.taxType || (Number(acc.taxLimit) > 0 ? `세액공제 한도 ${fmtCompact(Number(acc.taxLimit))}` : '')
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
    const curKey = ymKey(targetState.currentYear || 2026, targetState.currentMonth || 12);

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
          perfBasis: cp.perfBasis === 'cur_bill' ? 'cur_bill' : 'prev_perf',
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
}

function saveState() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (e) {}
}
