/* js/13-cashflow.js — 수지분석 › 현금흐름 (월간 일별 달력 · CMA/마통 워터폴 · 13~14일 카드대금 경고 · 키워드 반복 레이어) (v37.28 · 적금 회차별 실지출 전환 & 대출 상환 실계좌 연동) */

let cfLayerState = {
  confirmed: true,
  assetDebtProj: true,
  recurring: true,
  incomeProj: true,
  actualSpend: true,
  includeVoucherSpend: false
};
let cfRulesDrawerOpen = false;
let cfSelectedDateIso = '';
let cfSelectedFocusSec = 'all'; // 'all' | 'income' | 'proj_income' | 'expense' | 'proj_expense' | 'spend'

function ensureCashflowState(st) {
  if (!st) return;
  if (!Array.isArray(st.cashflowRules)) st.cashflowRules = [];
  if (!st.cashflowSkips || typeof st.cashflowSkips !== 'object') st.cashflowSkips = {};
  if (!st.cashflowConfig || typeof st.cashflowConfig !== 'object') st.cashflowConfig = { cmaAccountKey: '', creditLineId: '' };
}

function cfEsc(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function cfFmtShort(n) {
  const v = Math.round(Number(n) || 0);
  const abs = Math.abs(v);
  const sgn = v < 0 ? '-' : '';
  if (abs >= 100000000) return `${sgn}${(abs / 100000000).toFixed(1)}억`;
  if (abs >= 10000) {
    const man = abs / 10000;
    return `${sgn}${man >= 100 ? Math.round(man).toLocaleString('ko-KR') : Number(man.toFixed(1)).toLocaleString('ko-KR')}만`;
  }
  return `${sgn}${abs.toLocaleString('ko-KR')}`;
}

/* ---- CMA & 한도대출(마통) 기준 풀 탐지 ---- */
function getCashflowBasePool(asOfIso) {
  ensureCashflowState(state);
  const cutoff = asOfIso || (typeof getTodayISO === 'function' ? getTodayISO() : '2026-12-20');
  const cmaAccounts = [];

  // 1) Securities CMA cash strictly as of `cutoff` (v37.48: 미래 월 조회 시 미래 거래가 기준 잔고에 미리 섞이는 버그 수정)
  if (typeof computeSecuritiesCashByAccountAsOf === 'function') {
    const { secCashMap } = computeSecuritiesCashByAccountAsOf(cutoff);
    Object.entries(secCashMap || {}).forEach(([k, entry]) => {
      if (/CMA/i.test(k)) {
        cmaAccounts.push({
          key: k,
          label: `${entry.institution || ''} ${entry.account || ''}`.trim(),
          balance: Math.round(Number(entry.cash) || 0),
          source: 'sec_cma'
        });
      }
    });
  } else {
    (state.assetDetails || []).forEach(grp => {
      if (grp.catId !== 'ast_sec' && grp.type !== 'securities') return;
      const meta = grp.accountMeta || {};
      Object.entries(meta).forEach(([k, m]) => {
        if (/CMA/i.test(k)) {
          const [inst, acct] = k.split('|');
          cmaAccounts.push({
            key: k,
            label: `${inst || ''} ${acct || ''}`.trim(),
            balance: Math.round(Number(m && m.cash) || 0),
            source: 'sec_cma'
          });
        }
      });
    });
  }

  // 2) Linked liquid accounts (입출금/CMA)
  if (typeof computeLinkedCashAccountsAsOf === 'function') {
    const res = computeLinkedCashAccountsAsOf(cutoff, null);
    if (res && res.rowsMap) {
      res.rowsMap.forEach((row, k) => {
        if (/CMA/i.test(k) && !cmaAccounts.some(a => a.key === k)) {
          cmaAccounts.push({
            key: k,
            label: `${row.bank} ${row.account}`.trim(),
            balance: Math.round(Number(row.balance) || 0),
            source: 'cash_cma'
          });
        }
      });
      // Fallback: if no CMA exists, include all liquid cash accounts
      if (!cmaAccounts.length) {
        res.rowsMap.forEach((row, k) => {
          if (Math.round(Number(row.balance) || 0) !== 0 || row.hasSnapshot) {
            cmaAccounts.push({
              key: k,
              label: `${row.bank} ${row.account}`.trim(),
              balance: Math.round(Number(row.balance) || 0),
              source: 'cash_all'
            });
          }
        });
      }
    }
  }

  const cmaTotal = cmaAccounts.reduce((s, a) => s + a.balance, 0);

  // 3) Active credit_line (한도대출 / 마이너스통장)
  const clLoans = (state.debtTransactions || []).filter(tx =>
    tx && (tx.action || 'start') === 'start' && tx.repayType === 'credit_line'
  );
  let clInfo = null;
  clLoans.forEach(loan => {
    const sim = typeof simulateCreditLine === 'function'
      ? simulateCreditLine(loan, state.debtTransactions || [], cutoff)
      : { balance: Number(loan.amount) || 0, rate: Number(loan.rate) || 0, creditLimit: Number(loan.creditLimit) || 0, isClosed: false };
    if (sim.isClosed) return;
    const rem = Math.max(0, (Number(sim.creditLimit) || 0) - (Number(sim.balance) || 0));
    if (!clInfo || rem > clInfo.remainingLimit) {
      clInfo = {
        id: loan.id,
        label: `${loan.bank || ''} ${loan.account || '한도대출'}`.trim(),
        used: Math.round(Number(sim.balance) || 0),
        limit: Math.round(Number(sim.creditLimit) || 0),
        remainingLimit: Math.round(rem),
        rate: Number(sim.rate) || 0
      };
    }
  });

  return { cmaAccounts, cmaTotal, clInfo };
}

/* ---- 카드사별 결제일 조회 ---- */
function getCardIssuerBillDay(cardInst) {
  const instObj = (state.paymentHierarchy || []).find(i => i && i.name === cardInst);
  if (instObj) {
    if (Number(instObj.billDay) >= 1 && Number(instObj.billDay) <= 31) return Number(instObj.billDay);
    for (const m of (instObj.methods || [])) {
      if (m.name !== '신용카드') continue;
      for (const p of (m.products || [])) {
        if (Number(p.billDay) >= 1 && Number(p.billDay) <= 31) return Number(p.billDay);
      }
    }
  }
  // Default: 14일 (or 13일 for 신한/국민 if preferred, default 14일)
  return 14;
}

/* ---- 월별 카드사 청구예정액 집계 ---- */
function computeMonthlyCardBillsForCashflow(y, m) {
  const curYM = ymKey(y, m);
  const byInst = new Map();
  (state.expenseTransactions || []).forEach(tx => {
    if (!tx || tx.payType !== '신용카드' || !tx.payInst) return;
    const eff = typeof getExpenseMonthlyEffects === 'function'
      ? getExpenseMonthlyEffects(tx)
      : { billByYM: { [(tx.date || '').slice(0, 7)]: Number(tx.netAmount) || 0 } };
    const amt = Math.round(Number((eff.billByYM || {})[curYM]) || 0);
    if (!amt) return;
    byInst.set(tx.payInst, (byInst.get(tx.payInst) || 0) + amt);
  });

  // Check already-paid card bills for this month (assetTransactions isCardBillPayment)
  const paidInsts = new Map();
  (state.assetTransactions || []).forEach(tx => {
    if (!tx || !tx.isCardBillPayment || tx.billYM !== curYM || !tx.cardInst) return;
    paidInsts.set(tx.cardInst, {
      date: tx.date || '',
      amount: Math.round(Number(tx.amount) || 0),
      bank: tx.bank || '',
      account: tx.account || ''
    });
  });

  const bills = [];
  const maxD = typeof daysInMonth === 'function' ? daysInMonth(y, m) : new Date(y, m, 0).getDate();
  byInst.forEach((amt, inst) => {
    if (amt <= 0) return;
    const paid = paidInsts.get(inst) || null;
    const day = paid && paid.date && paid.date.startsWith(curYM)
      ? Number(paid.date.slice(8, 10))
      : Math.min(maxD, getCardIssuerBillDay(inst));
    bills.push({
      inst,
      day,
      date: `${curYM}-${pad2(day)}`,
      amount: amt,
      isPaid: !!paid,
      paidInfo: paid
    });
  });
  return bills.sort((a, b) => a.day - b.day || b.amount - a.amount);
}

/* ---- 최근 3개월 비고(메모) 키워드 반복 후보 자동 감지 ---- */
function detectRecurringKeywordCandidates() {
  ensureCashflowState(state);
  const curY = Number(state.currentYear) || new Date().getFullYear();
  const curM = Number(state.currentMonth) || (new Date().getMonth() + 1);
  const targetYMs = new Set();
  for (let i = 0; i < 4; i++) {
    const p = getPrevYM(curY, curM, i);
    targetYMs.add(ymKey(p.y, p.m));
  }

  const existingKws = new Set((state.cashflowRules || []).map(r => `${r.type}|${String(r.keyword || '').trim().toLowerCase()}`));
  const groups = new Map();

  const scan = (type, list, getAmt, getMemo, getDate, getUser) => {
    (list || []).forEach(tx => {
      if (!tx || tx.isVoucherCharge) return;
      const dt = getDate(tx) || '';
      const ym = dt.slice(0, 7);
      if (!targetYMs.has(ym)) return;
      const rawMemo = String(getMemo(tx) || '').trim();
      if (!rawMemo || rawMemo.length < 2) return;
      const kw = rawMemo.replace(/\s*\(\d+분할\)\s*$/g, '').trim();
      if (!kw || kw.length < 2) return;
      const key = `${type}|${kw.toLowerCase()}`;
      if (existingKws.has(key)) return;
      if (!groups.has(key)) {
        groups.set(key, { type, keyword: kw, months: new Set(), days: [], amounts: [], user: getUser(tx) || '본인' });
      }
      const g = groups.get(key);
      g.months.add(ym);
      const dNum = Number(dt.slice(8, 10)) || 1;
      g.days.push(dNum);
      const a = Math.round(Number(getAmt(tx)) || 0);
      if (a > 0) g.amounts.push(a);
    });
  };

  scan('expense', state.expenseTransactions, t => t.netAmount, t => t.memo, t => t.date, t => t.user);
  scan('income', state.incomeTransactions, t => t.amount, t => t.memo || t.cat2, t => t.date, t => t.user);

  const cands = [];
  groups.forEach(g => {
    if (g.months.size < 2 || !g.amounts.length) return;
    const avgAmt = Math.round(g.amounts.reduce((s, v) => s + v, 0) / g.amounts.length);
    const sortedDays = g.days.slice().sort((a, b) => a - b);
    const medDay = sortedDays[Math.floor(sortedDays.length / 2)] || 1;
    cands.push({
      type: g.type,
      keyword: g.keyword,
      label: g.keyword,
      dayOfMonth: medDay,
      amount: avgAmt,
      monthCount: g.months.size,
      user: g.user
    });
  });

  return cands.sort((a, b) => b.monthCount - a.monthCount || b.amount - a.amount).slice(0, 12);
}

/* ---- 월간 데일리 현금흐름 데이터 모델 생성 ---- */
function buildMonthlyCashflowModel(y, m, _overrideStartBalance = null) {
  ensureCashflowState(state);
  const curYM = ymKey(y, m);
  const maxD = typeof daysInMonth === 'function' ? daysInMonth(y, m) : new Date(y, m, 0).getDate();
  const todayIso = typeof getTodayISO === 'function' ? getTodayISO() : '2026-12-20';
  const primaryUser = (state.users && state.users[0] && state.users[0].name) || '본인';
  const passUser = (u) => typeof isUserSelected === 'function' ? isUserSelected(u || primaryUser) : true;

  const days = [];
  for (let d = 1; d <= maxD; d++) {
    const iso = `${curYM}-${pad2(d)}`;
    days.push({
      day: d,
      iso,
      isToday: iso === todayIso,
      isFuture: iso > todayIso,
      isPast: iso < todayIso,
      incomes: [],         // 실제 입금 (현금흐름 +)
      projIncomes: [],     // (예) 예상 수입 (+)
      expenses: [],        // 실제 출금 (통장/카드대금/현금 현금흐름 -)
      projExpenses: [],    // (예) 예상 지출 (카드결제예정 + 키워드 반복 -)
      actualSpends: [],    // 실사용액 (카드값 제외, 거래일 기준, 사용자 필터 연동)
      incomeSum: 0,
      projIncomeSum: 0,
      expenseSum: 0,
      projExpenseSum: 0,
      actualSpendSum: 0,
      endBalance: 0,
      clDrawNeeded: 0,
      dailyInterestEst: 0
    });
  }
  const byDay = (d) => days[Math.max(0, Math.min(maxD - 1, d - 1))];

  // 1) Actual incomes (incomeTransactions + dividends/interest)
  (state.incomeTransactions || []).forEach(tx => {
    if (!tx || !(tx.date || '').startsWith(curYM)) return;
    const d = Number(tx.date.slice(8, 10));
    const amt = Math.round(Number(tx.amount) || 0);
    if (!(amt > 0) || d < 1 || d > maxD) return;
    const item = {
      id: tx.id,
      date: tx.date,
      title: (tx.memo || '').trim() || tx.cat2 || tx.cat1 || '수입',
      sub: `${tx.cat1 || '수입'}${tx.bank ? ` · ${tx.bank}` : ''}`,
      amount: amt,
      user: tx.user || primaryUser,
      isProjected: tx.date > todayIso
    };
    const slot = byDay(d);
    if (tx.date > todayIso) {
      if (cfLayerState.incomeProj) { slot.projIncomes.push(item); slot.projIncomeSum += amt; }
    } else {
      slot.incomes.push(item);
      slot.incomeSum += amt;
    }
  });

  // Dividends / RP / CMA interest from secTransactions (v36.98: 연금/ISA 계좌내 배당은 CMA 잔고 미반영)
  (state.secTransactions || []).forEach(tx => {
    if (!tx || !(tx.date || '').startsWith(curYM)) return;
    const isPayout = typeof isPensionPayoutTx === 'function' && isPensionPayoutTx(tx);
    if (tx.txType !== 'dividend' && !isPayout) return;
    const d = Number(tx.date.slice(8, 10));
    const amt = Math.round(Number(tx.amount) || 0);
    if (!(amt > 0) || d < 1 || d > maxD) return;
    const acctStr = String(tx.account || '');
    const isLockedAcct = !isPayout && /연금|IRP|ISA|퇴직/i.test(acctStr);
    const slot = byDay(d);
    const item = {
      id: tx.id,
      date: tx.date,
      title: `${tx.itemName || tx.account || '증권'} ${tx.txType === 'dividend' ? '배당/이자' : '연금수령'}`,
      sub: `${tx.institution || ''} ${tx.account || ''}`.trim() + (isLockedAcct ? ' · 계좌내 적립(잔고 미반영)' : ''),
      amount: amt,
      user: tx.user || primaryUser,
      isProjected: tx.date > todayIso,
      affectsCash: !isLockedAcct
    };
    if (tx.date > todayIso) {
      if (cfLayerState.incomeProj) { slot.projIncomes.push(item); slot.projIncomeSum += amt; }
    } else {
      slot.incomes.push(item);
      slot.incomeSum += amt;
    }
  });

  // 1-B) Securities deposit/withdraw transfers (v37.48 방식 A: ISA·증권 계좌 입출금 상세 표시 및 예상 잔고 반영)
  (state.secTransactions || []).forEach(tx => {
    if (!tx || !(tx.date || '').startsWith(curYM)) return;
    if (tx.txType !== 'deposit' && tx.txType !== 'withdraw') return;
    if (tx.isAutoPair) return; // 증권↔증권 내부 이체 자동 페어 중복 방지
    if (typeof isPensionPayoutTx === 'function' && isPensionPayoutTx(tx)) return; // 연금수령은 위 1)에서 이미 집계
    const d = Number(tx.date.slice(8, 10));
    const amt = Math.round(Number(tx.amount) || 0);
    if (!(amt > 0) || d < 1 || d > maxD) return;

    const instStr = String(tx.institution || '').trim();
    const acctStr = String(tx.account || '').trim();
    const cBank = String(tx.counterBank || '').trim();
    const cAcct = String(tx.counterAccount || '').trim();
    const hasCounter = !!(cBank && cAcct);
    const isTargetCma = /CMA/i.test(`${instStr}|${acctStr}`);
    const isCounterCma = hasCounter && /CMA/i.test(`${cBank}|${cAcct}`);
    const isFuture = tx.date > todayIso;
    const pref = isFuture ? '(예) ' : '';
    const memoTxt = String(tx.memo || '').trim();
    const slot = byDay(d);

    // 방향 결정: CMA↔CMA 내부이체는 잔고 영향 없음, 비CMA(ISA·연금·주식) 입금은 출금(-), 출금은 입금(+)
    let dir = tx.txType === 'deposit' ? 'out' : 'in';
    let affectsCash = hasCounter;
    let title = '';
    let sub = '';

    if (isTargetCma && isCounterCma) {
      dir = tx.txType === 'deposit' ? 'in' : 'out';
      affectsCash = false;
      title = `${pref}CMA 내부이체 (${instStr} ${acctStr})`.trim();
      sub = `${cBank} ${cAcct} ↔ ${instStr} ${acctStr} · 잔고 미변동${memoTxt ? ` | ${memoTxt}` : ''}`;
    } else if (isTargetCma && !isCounterCma) {
      // 증권 CMA 기준 직접 입출금 (외부 은행 ↔ CMA)
      if (tx.txType === 'deposit') {
        dir = 'in';
        title = `${pref}증권이체 입금 → ${instStr} ${acctStr}`.trim();
        sub = (hasCounter ? `출금계좌: ${cBank} ${cAcct}` : '출처 계좌 미지정') + (memoTxt ? ` | ${memoTxt}` : '');
      } else {
        dir = 'out';
        title = `${pref}증권이체 출금 ← ${instStr} ${acctStr}`.trim();
        sub = (hasCounter ? `입금계좌: ${cBank} ${cAcct}` : '입금 계좌 미지정') + (memoTxt ? ` | ${memoTxt}` : '');
      }
      if (!hasCounter) {
        affectsCash = false;
        sub += ' · 잔고 미반영';
      }
    } else {
      // ISA · 연금 · 일반 주식계좌 입출금
      if (tx.txType === 'deposit') {
        dir = 'out';
        title = `${pref}증권이체 출금 → ${instStr} ${acctStr}`.trim();
        sub = (hasCounter ? `출금계좌: ${cBank} ${cAcct}` : '출처 계좌 미지정 · 잔고 미반영') + (memoTxt ? ` | ${memoTxt}` : '');
      } else {
        dir = 'in';
        title = `${pref}증권이체 입금 ← ${instStr} ${acctStr}`.trim();
        sub = (hasCounter ? `입금계좌: ${cBank} ${cAcct}` : '입금 계좌 미지정 · 잔고 미반영') + (memoTxt ? ` | ${memoTxt}` : '');
      }
      if (!hasCounter) affectsCash = false;
    }

    const cfItem = {
      id: tx.id,
      date: tx.date,
      title,
      sub,
      amount: amt,
      user: tx.user || primaryUser,
      kind: dir === 'out' ? 'sec_transfer_out' : 'sec_transfer_in',
      isProjected: isFuture,
      affectsCash
    };

    if (dir === 'out') {
      if (isFuture) {
        if (cfLayerState.confirmed) { slot.projExpenses.push(cfItem); slot.projExpenseSum += amt; }
      } else {
        slot.expenses.push(cfItem);
        slot.expenseSum += amt;
      }
    } else {
      if (isFuture) {
        if (cfLayerState.incomeProj) { slot.projIncomes.push(cfItem); slot.projIncomeSum += amt; }
      } else {
        slot.incomes.push(cfItem);
        slot.incomeSum += amt;
      }
    }
  });

  // 1-C) Card point cashback & voucher redeem cash inflows (v37.56: 포인트 계좌캐시백 · 상품권 환매 입금 현금흐름 반영)
  (state.assetTransactions || []).forEach(tx => {
    if (!tx || !tx.isVoucherRedeem || !(tx.date || '').startsWith(curYM)) return;
    const d = Number(tx.date.slice(8, 10));
    const recv = Math.round(Math.max(0, Number(tx.redeemReceived) || 0));
    if (!(recv > 0) || d < 1 || d > maxD) return;

    const pBank = String(tx.payoutBank || '').trim();
    const pAcct = String(tx.payoutAccount || '').trim();
    const hasPayout = !!(pBank && pAcct);
    const isPtCb = !!tx.isPointCashback || /포인트/.test(String(tx.bank || ''));
    const face = Math.round(Math.max(0, Number(tx.amount) || 0));
    const diff = recv - face;
    const isFuture = tx.date > todayIso;
    const pref = isFuture ? '(예) ' : '';
    const itemLabel = String(tx.account || tx.itemName || tx.bank || '').trim();
    const title = isPtCb
      ? `${pref}포인트 캐시백 입금 (${itemLabel})`
      : `${pref}상품권 환매 입금 (${tx.bank ? `${tx.bank} ` : ''}${itemLabel})`;
    const diffTxt = diff !== 0 ? ` · 차액 ${diff > 0 ? '+' : '-'}${fmtNum(Math.abs(diff))}원` : '';
    const memoTxt = String(tx.memo || '').trim();
    const acctTxt = hasPayout ? `입금계좌: ${pBank} ${pAcct}` : '입금계좌 미지정 · 잔고 미반영';
    const subParts = [acctTxt];
    if (face > 0) subParts.push(isPtCb ? `${fmtNum(face)}P` : `액면 ${fmtNum(face)}원`);
    const sub = subParts.join(' · ') + diffTxt + (memoTxt ? ` | ${memoTxt}` : '');

    const slot = byDay(d);
    const cfItem = {
      id: tx.id || `cf_vrd_${tx.date}_${d}_${recv}`,
      date: tx.date,
      title,
      sub,
      amount: recv,
      user: tx.owner || primaryUser,
      kind: isPtCb ? 'point_cashback' : 'voucher_redeem',
      isProjected: isFuture,
      affectsCash: hasPayout
    };

    if (isFuture) {
      if (cfLayerState.incomeProj) { slot.projIncomes.push(cfItem); slot.projIncomeSum += recv; }
    } else {
      slot.incomes.push(cfItem);
      slot.incomeSum += recv;
    }
  });

  // 1-D) 사용자별 월 정산 입금 (자산이동 입금 — 소득 미포함, 실제 통장 현금유입 반영) (v38.19)
  (state.assetTransactions || []).forEach(tx => {
    if (!tx || !tx.isUserSettlement || !(tx.date || '').startsWith(curYM)) return;
    if (typeof isReceivableAccount === 'function' && isReceivableAccount(tx.bank, tx.account)) return;
    const d = Number(tx.date.slice(8, 10));
    const amt = Math.round(Math.max(0, Number(tx.amount) || 0));
    if (!(amt > 0) || d < 1 || d > maxD) return;
    const isFuture = tx.date > todayIso;
    const pref = isFuture ? '(예) ' : '';
    const title = `${pref}정산입금 (${tx.settlementUser || '사용자'} ${tx.settlementYM || ''})`.trim();
    const acctTxt = (tx.bank && tx.account) ? `입금계좌: ${tx.bank} ${tx.account}` : '입금계좌 미지정';
    const ratioTxt = tx.settlementRatio !== undefined ? ` · 비율 ${tx.settlementRatio}%` : '';
    const memoTxt = String(tx.memo || '').trim();
    const sub = `${acctTxt}${ratioTxt}${memoTxt ? ` | ${memoTxt}` : ''}`;
    const slot = byDay(d);
    const cfItem = {
      id: tx.id || `cf_ust_${tx.date}_${d}_${amt}`,
      date: tx.date,
      title,
      sub,
      amount: amt,
      user: tx.owner || primaryUser,
      kind: 'user_settlement',
      isProjected: isFuture,
      affectsCash: !!(tx.bank && tx.account)
    };
    if (isFuture) {
      if (cfLayerState.incomeProj) { slot.projIncomes.push(cfItem); slot.projIncomeSum += amt; }
    } else {
      slot.incomes.push(cfItem);
      slot.incomeSum += amt;
    }
  });

  // 1-E) 미수금 정산(회수) 실제 통장/CMA 입금 (자산이동 입금 — 소득 미포함, 실제 통장 현금유입 반영) (v38.20.3)
  (state.assetTransactions || []).forEach(tx => {
    if (!tx || !tx.isReceivableSettlementIn || !(tx.date || '').startsWith(curYM)) return;
    const d = Number(tx.date.slice(8, 10));
    const amt = Math.round(Math.max(0, Number(tx.amount) || 0));
    if (!(amt > 0) || d < 1 || d > maxD) return;
    const isFuture = tx.date > todayIso;
    const pref = isFuture ? '(예) ' : '';
    const fromLabel = `${tx.receivableFromBank || ''} ${tx.receivableFromAccount || ''}`.trim() || '미수금';
    const title = `${pref}미수금 정산입금 (${fromLabel})`;
    const acctTxt = (tx.bank && tx.account) ? `입금계좌: ${tx.bank} ${tx.account}` : '입금계좌 미지정';
    const memoTxt = String(tx.memo || '').trim();
    const sub = `${acctTxt}${memoTxt ? ` | ${memoTxt}` : ''}`;
    const slot = byDay(d);
    const cfItem = {
      id: tx.id || `cf_rsi_${tx.date}_${d}_${amt}`,
      date: tx.date,
      title,
      sub,
      amount: amt,
      user: tx.owner || primaryUser,
      kind: 'receivable_settlement',
      isProjected: isFuture,
      affectsCash: !!(tx.bank && tx.account)
    };
    if (isFuture) {
      if (cfLayerState.incomeProj) { slot.projIncomes.push(cfItem); slot.projIncomeSum += amt; }
    } else {
      slot.incomes.push(cfItem);
      slot.incomeSum += amt;
    }
  });

  // 2) Card bill payments (13~14일 등 카드 결제일 기준 현금흐름)
  const cardBills = computeMonthlyCardBillsForCashflow(y, m);
  let bill1314Total = 0;
  let bill1314Unpaid = 0;
  cardBills.forEach(b => {
    const slot = byDay(b.day);
    if (b.day >= 10 && b.day <= 16) {
      bill1314Total += b.amount;
      if (!b.isPaid) bill1314Unpaid += b.amount;
    }
    const item = {
      id: `cbill_${curYM}_${b.inst}`,
      date: b.date,
      title: `${b.inst} 카드대금${b.isPaid ? ' (납부완료)' : ' (결제예정)'}`,
      sub: b.isPaid && b.paidInfo ? `${b.paidInfo.bank} ${b.paidInfo.account}`.trim() : `매월 ${b.day}일 결제일`,
      amount: b.amount,
      kind: 'card_bill',
      isPaid: b.isPaid,
      isProjected: !b.isPaid
    };
    if (b.isPaid) {
      slot.expenses.push(item);
      slot.expenseSum += b.amount;
    } else if (cfLayerState.confirmed) {
      slot.projExpenses.push(item);
      slot.projExpenseSum += b.amount;
    }
  });

  // 3) Expense transactions:
  //    - Cashflow layer: non-credit-card cash outflows (계좌이체, 체크카드, 현금)
  //    - Actual spend layer (실사용액): ALL real consumption (excluding isVoucherCharge), filtered by user!
  const matchedExpEntries = []; // { day, memo }
  const matchedSubIds = new Set();
  (state.expenseTransactions || []).forEach(tx => {
    if (!tx || !(tx.date || '').startsWith(curYM)) return;
    const d = Number(tx.date.slice(8, 10));
    const amt = Math.round(Number(tx.netAmount) || 0);
    if (!(amt > 0) || d < 1 || d > maxD) return;
    const slot = byDay(d);
    const memoStr = String(tx.memo || '').trim();
    if (memoStr) matchedExpEntries.push({ day: d, memo: memoStr.toLowerCase(), isVoucher: !!tx.isVoucherCharge });
    if (tx.sourceSubId && (!tx.subYM || tx.subYM === curYM)) matchedSubIds.add(tx.sourceSubId);

    // Actual spend (실사용액 — 충전포함 토글 · 사용자 필터 연동)
    if ((!tx.isVoucherCharge || cfLayerState.includeVoucherSpend) && cfLayerState.actualSpend && passUser(tx.user)) {
      const vTag = tx.isVoucherCharge ? `[충전→${tx.voucherItem || tx.voucherGroup || '상품권'}] ` : '';
      slot.actualSpends.push({
        id: tx.id,
        expTxId: tx.id,
        date: tx.date,
        title: memoStr || tx.cat3 || tx.cat2 || tx.cat1 || '지출',
        sub: `${vTag}${tx.cat1 || ''} · ${tx.isOnnuriPay ? '(온) ' : ''}${tx.payInst || ''} ${tx.payProd || ''} (${tx.user || primaryUser})`.trim(),
        amount: amt,
        user: tx.user || primaryUser,
        isVoucherCharge: !!tx.isVoucherCharge,
        isOnnuriPay: !!tx.isOnnuriPay,
        isExecuted: !!tx.isExecuted
      });
      slot.actualSpendSum += amt;
    }

    const chkLinked = (tx.payType === '체크카드' && typeof getCheckCardLinkedAccount === 'function')
      ? getCheckCardLinkedAccount(tx.payInst, tx.payProd)
      : null;
    const isDirectCash = !tx.isOnnuriPay && (
      (tx.payType === '체크카드' && tx.syncAccountBalance === true)
      || ((tx.payType === '계좌이체' || tx.payType === '현금') && tx.syncAccountBalance !== false)
    );
    if (isDirectCash) {
      const chkSub = tx.payType === '체크카드'
        ? (chkLinked ? `체크연동 ${chkLinked.bank} ${chkLinked.account} (${tx.payInst} ${tx.payProd})` : `체크카드 · ${tx.payInst || ''} ${tx.payProd || ''} (연결계좌 미지정)`)
        : `${tx.payType} · ${tx.payInst || ''} ${tx.payProd || ''}`.trim();
      const cfItem = {
        id: tx.id,
        expTxId: tx.id,
        date: tx.date,
        title: memoStr || tx.cat3 || tx.cat2 || tx.cat1 || '지출',
        sub: chkSub,
        amount: amt,
        kind: 'direct_exp',
        isProjected: tx.date > todayIso,
        isExecuted: !!tx.isExecuted,
        affectsCash: tx.payType === '체크카드' ? !!chkLinked : true
      };
      if (tx.date > todayIso) {
        if (cfLayerState.confirmed) { slot.projExpenses.push(cfItem); slot.projExpenseSum += amt; }
      } else {
        slot.expenses.push(cfItem);
        slot.expenseSum += amt;
      }
    }
  });

  // 3-B) National Pension voluntary/retroactive linked account outflows (v37.50)
  (state.nationalPensionVoluntary || []).forEach(v => {
    if (!v || !(v.date || '').startsWith(curYM)) return;
    const pBank = String(v.payBank || '').trim();
    const pAcct = String(v.payAccount || '').trim();
    if (!pBank || !pAcct) return;
    const d = Number(v.date.slice(8, 10));
    const amt = Math.round(Number(v.amount) || 0);
    if (!(amt > 0) || d < 1 || d > maxD) return;
    const isFuture = v.date > todayIso;
    const kLbl = typeof getNpsVoluntaryKindLabel === 'function' ? getNpsVoluntaryKindLabel(v.kind) : '임의납입';
    const memoTxt = String(v.memo || '').trim();
    const slot = byDay(d);
    const cfItem = {
      id: `cf_npsv_${v.id}`,
      date: v.date,
      title: `${isFuture ? '(예) ' : ''}국민연금 ${kLbl}`,
      sub: `출금계좌: ${pBank} ${pAcct}${memoTxt ? ` | ${memoTxt}` : ''}`,
      amount: amt,
      user: v.user || primaryUser,
      kind: 'nps_voluntary',
      isProjected: isFuture,
      affectsCash: true
    };
    if (isFuture) {
      if (cfLayerState.confirmed) { slot.projExpenses.push(cfItem); slot.projExpenseSum += amt; }
    } else {
      slot.expenses.push(cfItem);
      slot.expenseSum += amt;
    }
  });

  const matchedIncMemos = (state.incomeTransactions || [])
    .filter(tx => tx && (tx.date || '').startsWith(curYM))
    .map(tx => String(tx.memo || tx.cat2 || '').trim().toLowerCase())
    .filter(Boolean);

  // 4) Keyword recurring rules + Subscriptions layer (중복 자동 방지 · v37.43)
  if (cfLayerState.recurring) {
    const activeSubKeywords = new Set();
    (state.subscriptions || []).forEach(sub => {
      if (!sub || sub.active === false) return;
      const kw = String(sub.memoKeyword || sub.name || '').trim().toLowerCase();
      if (kw) activeSubKeywords.add(kw);
      if (sub.name) activeSubKeywords.add(String(sub.name).trim().toLowerCase());
      const skipKey = `${curYM}|sub_${sub.id}`;
      const isSkipped = !!state.cashflowSkips[skipKey];
      const d = Math.max(1, Math.min(maxD, Number(sub.dayOfMonth) || 1));
      const alreadyMatched = matchedSubIds.has(sub.id) || (kw && matchedExpEntries.some(e => (e.memo === kw && Math.abs(e.day - d) <= 5) || (e.memo.includes(kw) && (e.isVoucher ? e.day === d : Math.abs(e.day - d) <= 3))));
      if (alreadyMatched) return;
      const amt = Math.round(Number(sub.amount) || 0);
      if (!(amt > 0)) return;
      const iso = `${curYM}-${pad2(d)}`;
      const slot = byDay(d);
      const isCardSub = sub.payType === '신용카드';
      const affectsCash = !isCardSub && sub.payType !== '상품권/선불' && sub.payType !== '포인트' && sub.payType !== '외화계좌';
      slot.projExpenses.push({
        id: `sub_${sub.id}`,
        ruleId: sub.id,
        skipKey,
        isSkipped,
        date: iso,
        title: `(예) ${sub.name || sub.memoKeyword}`,
        sub: `월 구독 · 매월 ${d}일 · ${sub.payInst || ''} ${sub.payProd || ''}${isCardSub ? ' (신용카드·당일 잔고 미차감)' : ''}`.trim(),
        amount: amt,
        isProjected: true,
        isRule: true,
        affectsCash
      });
      if (!isSkipped) slot.projExpenseSum += amt;
    });

    (state.cashflowRules || []).forEach(rule => {
      if (rule && rule.type !== 'income') {
        const rKw = String(rule.keyword || '').trim().toLowerCase();
        if (rKw && activeSubKeywords.has(rKw)) return;
      }
      if (!rule || rule.active === false) return;
      const skipKey = `${curYM}|${rule.id}`;
      const isSkipped = !!state.cashflowSkips[skipKey];
      const kw = String(rule.keyword || '').trim().toLowerCase();
      const d = Math.max(1, Math.min(maxD, Number(rule.dayOfMonth) || 1));
      const amt = Math.round(Number(rule.amount) || 0);
      if (!(amt > 0)) return;
      const iso = `${curYM}-${pad2(d)}`;
      const slot = byDay(d);

      if (rule.type === 'income') {
        if (!cfLayerState.incomeProj) return;
        const alreadyMatched = kw && matchedIncMemos.some(mStr => mStr.includes(kw));
        if (alreadyMatched) return;
        slot.projIncomes.push({
          id: `rule_${rule.id}`,
          ruleId: rule.id,
          skipKey,
          isSkipped,
          date: iso,
          title: `(예) ${rule.label || rule.keyword}`,
          sub: `키워드 규칙 '${rule.keyword}' · 매월 ${d}일`,
          amount: amt,
          isProjected: true,
          isRule: true
        });
        if (!isSkipped) slot.projIncomeSum += amt;
      } else {
        const alreadyMatched = kw && matchedExpEntries.some(e => (e.memo === kw && Math.abs(e.day - d) <= 5) || (e.memo.includes(kw) && (e.isVoucher ? e.day === d : Math.abs(e.day - d) <= 3)));
        if (alreadyMatched) return;
        // 과거 동일 키워드 지출이 신용카드 결제였다면 당일 CMA 잔고에서 차감하지 않음 (v36.98)
        let isCardRule = rule.isCardPay === true;
        if (rule.isCardPay === undefined && kw) {
          const histMatches = (state.expenseTransactions || []).filter(t =>
            t && String(t.memo || '').toLowerCase().includes(kw)
          );
          if (histMatches.length > 0) {
            const cardCnt = histMatches.filter(t => t.payType === '신용카드').length;
            if (cardCnt * 2 >= histMatches.length) isCardRule = true;
          }
        }
        slot.projExpenses.push({
          id: `rule_${rule.id}`,
          ruleId: rule.id,
          skipKey,
          isSkipped,
          date: iso,
          title: `(예) ${rule.label || rule.keyword}`,
          sub: `키워드 규칙 '${rule.keyword}' · 매월 ${d}일` + (isCardRule ? ' · 신용카드(당일 잔고 미차감)' : ''),
          amount: amt,
          isProjected: true,
          isRule: true,
          affectsCash: !isCardRule
        });
        if (!isSkipped) slot.projExpenseSum += amt;
      }
    });
  }

  // 4-B) 자산·부채 예정 레이어 (예적금 만기 · 대출 월이자/만기상환 · 임대보증금 반환/재입금) (v36.94)
  if (cfLayerState.assetDebtProj) {
    // (a) 예금 · 적금 만기 반환 (원금 + 세후이자)
    const disposedAcctKeys = new Set();
    (state.assetTransactions || []).forEach(tx => {
      if (!tx || (tx.action || 'acquire') !== 'dispose') return;
      const cat = String(tx.category || '');
      if (!/예금|적금|예적금|청약/.test(cat)) return;
      disposedAcctKeys.add(`${tx.bank || ''}|${tx.account || tx.itemName || ''}`);
    });

    (state.assetTransactions || []).forEach(tx => {
      if (!tx || (tx.action || 'acquire') !== 'acquire') return;
      const cat = String(tx.category || '');
      if (!/예금|적금|예적금|청약/.test(cat)) return;

      // (a-1) 예금 가입 출금 & 적금 매월 지정일 납입(미체크=예상지출 / 체크=실지출) (v37.01)
      const startDt = String(tx.date || '').trim();
      const endDtRaw = String(tx.endDate || '').trim();
      const isInstTx = tx.depositType === 'installment' || /적금/.test(String(tx.account || tx.itemName || ''));
      const fBank = String(tx.fundingBank || '').trim();
      const fAcct = String(tx.fundingAccount || '').trim();
      const fKey = (fBank && fAcct) ? `${fBank}|${fAcct}` : String(tx.fundingAcctKey || '').trim();
      const fLabel = fKey ? fKey.replace('|', ' ') : '';
      const depTitle = `${tx.bank || ''} ${tx.account || tx.itemName || '예적금'}`.trim();

      if (isInstTx && startDt) {
        const [sy, sm, sdOrig] = startDt.split('-').map(Number);
        const totalR = typeof getInstallmentTotalRounds === 'function' ? getInstallmentTotalRounds(tx) : (Number(tx.totalRounds) || 12);
        const monthlyAmt = Math.round(Number(tx.monthlyAmount) || Number(tx.amount) || 0);
        const paidSet = Array.isArray(tx.paidRounds) ? tx.paidRounds.map(Number) : [];
        if (monthlyAmt > 0) {
          for (let rIdx = 1; rIdx <= totalR; rIdx++) {
            const payIso = typeof getInstallmentRoundDate === 'function' ? getInstallmentRoundDate(tx, rIdx) : `${curYM}-${pad2(Math.max(1, Math.min(maxD, sdOrig || 1)))}`;
            if (!payIso || !payIso.startsWith(curYM)) continue;
            const payD = Math.max(1, Math.min(maxD, Number(payIso.slice(8, 10)) || sdOrig || 1));
            const sSlot = byDay(payD);
            const isPaidRound = paidSet.includes(rIdx);
            const instItem = {
              id: `cf_inst_${tx.id}_r${rIdx}`,
              date: payIso,
              title: `${isPaidRound ? '' : '(예) '}${depTitle} ${rIdx}/${totalR}회차 납입`,
              sub: (fLabel ? `출금계좌: ${fLabel} · ` : '출금계좌 미지정 · ') + (isPaidRound ? '실지출 전환완료(회차 체크됨)' : '정기적금 월 납입 예정'),
              amount: monthlyAmt,
              isProjected: !isPaidRound,
              kind: 'installment_pay',
              assetTxId: tx.id,
              roundIdx: rIdx,
              totalRounds: totalR,
              isPaidRound,
              hasFundingAcct: !!fKey,
              fundingBank: fBank || (fKey ? fKey.split('|')[0] : ''),
              fundingAccount: fAcct || (fKey ? fKey.split('|')[1] : ''),
              affectsCash: !!fKey
            };
            if (isPaidRound) {
              sSlot.expenses.push(instItem);
              sSlot.expenseSum += monthlyAmt;
            } else {
              sSlot.projExpenses.push(instItem);
              sSlot.projExpenseSum += monthlyAmt;
            }
          }
        }
      } else {
        const startAmt = Math.round(Number(tx.amount) || 0);
        if (startDt && startDt.startsWith(curYM) && startAmt > 0) {
          const sd = Math.max(1, Math.min(maxD, Number(startDt.slice(8, 10)) || 1));
          const sSlot = byDay(sd);
          const isFutureStart = startDt > todayIso;
          const startItem = {
            id: `cf_dep_start_${tx.id}`,
            date: startDt,
            title: `${isFutureStart ? '(예) ' : ''}${depTitle} 가입 출금`,
            sub: fLabel ? `출금계좌: ${fLabel}` : '예금 신규 가입 출금',
            amount: startAmt,
            isProjected: isFutureStart,
            kind: 'deposit_start'
          };
          if (isFutureStart) {
            sSlot.projExpenses.push(startItem);
            sSlot.projExpenseSum += startAmt;
          } else {
            sSlot.expenses.push(startItem);
            sSlot.expenseSum += startAmt;
          }
        }
      }

      // (a-2) 예금·적금 만기 반환 (원금 + 세후이자)
      const endDt = String(tx.endDate || '').trim();
      if (!endDt || !endDt.startsWith(curYM)) return;
      const acctKey = `${tx.bank || ''}|${tx.account || tx.itemName || ''}`;
      if (disposedAcctKeys.has(acctKey)) return;

      const d = Math.max(1, Math.min(maxD, Number(endDt.slice(8, 10)) || 1));
      const baseAmt = Math.round(Number(tx.amount) || 0);
      if (!(baseAmt > 0)) return;
      const rate = Number(tx.rate) || 0;
      const depType = tx.depositType || (/적금/.test(tx.account || '') ? 'installment' : 'deposit');
      const isInstallment = depType === 'installment';

      // 가입기간(개월) 계산 (v36.97: 적금 실제 납입회차 paidRounds 반영)
      let months = Number(tx.totalRounds) || 12;
      if (!Number(tx.totalRounds) && tx.date && endDt > tx.date) {
        const [sy, sm] = String(tx.date).split('-').map(Number);
        const [ey, em] = String(endDt).split('-').map(Number);
        if (sy && sm && ey && em) {
          months = Math.max(1, (ey - sy) * 12 + (em - sm));
        }
      }

      const unitAmt = isInstallment ? Math.round(Number(tx.monthlyAmount) || baseAmt) : baseAmt;
      const hasPaidRounds = isInstallment && Array.isArray(tx.paidRounds);
      const paidRoundsList = hasPaidRounds
        ? tx.paidRounds.map(Number).filter(r => Number.isFinite(r) && r >= 1)
        : [];
      const paidCnt = hasPaidRounds ? paidRoundsList.length : months;

      // 적금은 체크된 납입회차(paidRounds) 기준 실제 납입 원금만 반영
      const principal = isInstallment ? (unitAmt * paidCnt) : baseAmt;
      if (!(principal > 0)) return;

      // 세후이자 계산 (적금: 납입한 각 회차의 만기까지 잔여 개월수 합산 / 예금: 단리)
      let netInterest = 0;
      if (rate > 0) {
        const _trCf = typeof getEffectiveTaxRates === 'function' ? getEffectiveTaxRates() : { domDividendTaxPct: 15.4, lowDepositTaxPct: 1.4 };
        const taxRate = tx.taxType === 'exempt' ? 0 : ((tx.taxType === 'low' || tx.taxType === 'preferential') ? (_trCf.lowDepositTaxPct / 100) : (_trCf.domDividendTaxPct / 100));
        let grossInt = 0;
        if (isInstallment) {
          const monthSum = hasPaidRounds
            ? paidRoundsList.reduce((acc, r) => acc + Math.max(1, months - r + 1), 0)
            : (months * (months + 1)) / 2;
          grossInt = unitAmt * (rate / 100) * (monthSum / 12);
        } else {
          grossInt = principal * (rate / 100) * (months / 12);
        }
        netInterest = Math.round(grossInt * (1 - taxRate));
      }

      const totalReturn = principal + Math.max(0, netInterest);
      const slot = byDay(d);
      const subText = isInstallment
        ? `월 ${fmtNum(unitAmt)}원 × ${paidCnt}/${months}회 납입 = 원금 ${fmtNum(principal)}원${netInterest > 0 ? ` + 세후이자 ${fmtNum(netInterest)}원` : ''} (${rate}%)`
        : `원금 ${fmtNum(principal)}원${netInterest > 0 ? ` + 세후이자 ${fmtNum(netInterest)}원` : ''} (${rate}%)`;
      slot.projIncomes.push({
        id: `cf_dep_${tx.id}`,
        date: endDt,
        title: `(예) ${tx.bank || ''} ${tx.account || '예적금'} 만기`,
        sub: subText,
        amount: totalReturn,
        isProjected: true,
        kind: 'deposit_maturity'
      });
      slot.projIncomeSum += totalReturn;
    });

    // (b) 대출 월 이자 · 만기 상환 & 임대보증금 반환/재입금
    const debtTxs = state.debtTransactions || [];
    const leaseHandledMonths = new Set();

    // First, future explicit debt repay/start entries for 임대보증금 (or 일반대출)
    debtTxs.forEach(tx => {
      if (!tx) return;
      const isLeaseDeposit = String(tx.category || '') === '임대보증금';
      const act = tx.action || 'start';
      const sDt = String(tx.startDate || '').trim();
      const eDt = String(tx.endDate || '').trim();
      const amt = Math.round(Number(tx.amount) || 0);

      if (isLeaseDeposit) {
        // Explicit repay on this month -> 보증금 반환 (-)
        if (act === 'repay' && sDt.startsWith(curYM) && amt > 0) {
          const d = Math.max(1, Math.min(maxD, Number(sDt.slice(8, 10)) || 1));
          const slot = byDay(d);
          leaseHandledMonths.add(`repay|${sDt}`);
          slot.projExpenses.push({
            id: `cf_ld_repay_${tx.id}`,
            date: sDt,
            title: `(예) 임대보증금 반환`,
            sub: `${tx.bank || ''} ${tx.account || ''}`.trim() || '기존 임대보증금 상환',
            amount: amt,
            isProjected: true,
            kind: 'lease_deposit_out'
          });
          slot.projExpenseSum += amt;
        }
        // Explicit future start on this month -> 신규/재계약 보증금 입금 (+)
        if (act === 'start' && sDt.startsWith(curYM) && sDt > todayIso && amt > 0) {
          const d = Math.max(1, Math.min(maxD, Number(sDt.slice(8, 10)) || 1));
          const slot = byDay(d);
          leaseHandledMonths.add(`start|${sDt}`);
          slot.projIncomes.push({
            id: `cf_ld_in_${tx.id}`,
            date: sDt,
            title: `(예) 임대보증금 입금`,
            sub: `${tx.bank || ''} ${tx.account || ''}`.trim() || '신규/재계약 보증금',
            amount: amt,
            isProjected: true,
            kind: 'lease_deposit_in'
          });
          slot.projIncomeSum += amt;
        }
        return;
      }

      // Non-lease-deposit loans (일반대출 · 한도대출 실행/상환/원리금 실계좌 연동 v37.28)
      if (act === 'repay') {
        const intPaid = Math.max(0, Math.round(Number(tx.interestPaid) || 0));
        const totOut = amt + intPaid;
        if (sDt.startsWith(curYM) && totOut > 0) {
          const d = Math.max(1, Math.min(maxD, Number(sDt.slice(8, 10)) || 1));
          const slot = byDay(d);
          const payAcctLbl = (tx.payBank && tx.payAccount) ? `${tx.payBank} ${tx.payAccount}` : '';
          const partNote = intPaid > 0 ? `원금 ${fmtNum(amt)} + 이자 ${fmtNum(intPaid)}원` : `원금 ${fmtNum(amt)}원`;
          const subTxt = (payAcctLbl ? `출금계좌: ${payAcctLbl} · ${partNote}` : `${tx.bank || ''} ${tx.account || ''} · ${partNote}`.trim()) + ((tx.memo || '').trim() ? ` · ${tx.memo.trim()}` : '');
          const isFutRep = sDt > todayIso;
          const canUndoSched = !!(tx.sourceSchedKey || (tx.repayMode === 'scheduled' && tx.targetDebtId && tx.schedYM));
          const repItem = {
            id: `cf_loan_rep_${tx.id}`,
            date: sDt,
            title: `${isFutRep ? '(예) ' : ''}${tx.bank || ''} ${tx.account || '대출'} ${tx.repayMode === 'scheduled' ? '정기납입' : '상환'}`,
            sub: subTxt || '대출 상환',
            amount: totOut,
            isProjected: isFutRep,
            kind: 'loan_repay',
            loanId: tx.targetDebtId || '',
            schedYM: tx.schedYM || curYM,
            canUndoSched,
            affectsCash: !!payAcctLbl
          };
          if (isFutRep) {
            slot.projExpenses.push(repItem);
            slot.projExpenseSum += totOut;
          } else {
            slot.expenses.push(repItem);
            slot.expenseSum += totOut;
          }
        }
        return;
      }
      if (act === 'draw') {
        if (sDt.startsWith(curYM) && sDt > todayIso && amt > 0) {
          const d = Math.max(1, Math.min(maxD, Number(sDt.slice(8, 10)) || 1));
          const slot = byDay(d);
          slot.projIncomes.push({
            id: `cf_loan_draw_${tx.id}`,
            date: sDt,
            title: `(예) ${tx.bank || ''} ${tx.account || '한도대출'} 출금(입금)`,
            sub: (tx.payBank && tx.payAccount ? `입금계좌: ${tx.payBank} ${tx.payAccount} · ` : '') + ((tx.memo || '').trim() || '예정 한도대출 실행'),
            amount: amt,
            isProjected: true,
            kind: 'loan_in'
          });
          slot.projIncomeSum += amt;
        }
        return;
      }
      if (act !== 'start') return;

      const rType = tx.repayType || 'bullet';
      const monthStartIso = `${curYM}-01`;
      const monthEndIso = `${curYM}-${pad2(maxD)}`;
      const effTerms = typeof resolveLoanEffectiveTermsAsOf === 'function'
        ? resolveLoanEffectiveTermsAsOf(tx, debtTxs, monthEndIso)
        : { rate: Number(tx.rate) || 0, endDate: eDt, isClosed: false };
      if (effTerms.isClosed) return;
      const effEndDt = effTerms.endDate || eDt;
      const effRate = effTerms.rate > 0 ? effTerms.rate : (Number(tx.rate) || 0);
      if (sDt && sDt > monthEndIso) return;
      if (effEndDt && effEndDt < monthStartIso) return;

      // Future loan execution -> cash inflow ((예)수입 +)
      if (sDt && sDt.startsWith(curYM) && sDt > todayIso && amt > 0) {
        const d = Math.max(1, Math.min(maxD, Number(sDt.slice(8, 10)) || 1));
        const slot = byDay(d);
        slot.projIncomes.push({
          id: `cf_loan_in_${tx.id}`,
          date: sDt,
          title: `(예) ${tx.bank || ''} ${tx.account || '대출'} 실행(입금)`,
          sub: `${tx.category || '대출'} · 연 ${effRate}%${tx.disburseBank ? ` → ${tx.disburseBank} ${tx.disburseAccount}` : ''}${effEndDt ? ` (만기 ${effEndDt})` : ''}`,
          amount: amt,
          isProjected: true,
          kind: 'loan_in'
        });
        slot.projIncomeSum += amt;
      }

      // Canonical scheduled monthly payment (v37.28: credit_line 원금가산 제외, 원리금/원금균등 분리정산, 실계좌 자동/수동 연동)
      const sched = typeof getLoanScheduledPaymentForMonth === 'function'
        ? getLoanScheduledPaymentForMonth(tx, y, m, debtTxs)
        : { hasPayment: false };

      if (sched.hasPayment && !sched.isPaid && sched.total > 0) {
        const payAcctLbl = (tx.payBank && tx.payAccount) ? `${tx.payBank} ${tx.payAccount}` : '';
        const isAutoDone = !!(sched.autoSyncCash && sched.payDate <= todayIso);
        const typeLbl = rType === 'equal' ? '원리금균등 상환' : (rType === 'principal' ? '원금균등 상환' : '이자');
        const detailTxt = (sched.principal > 0 && sched.interest > 0)
          ? `원금 ${fmtNum(sched.principal)} + 이자 ${fmtNum(sched.interest)}원`
          : `잔액 ${fmtNum(sched.remBalBefore)}원 · 연 ${sched.rate}%${sched.days > 0 ? ` · 일할 ${sched.days}일` : ''}`;
        const subTxt = `${payAcctLbl ? `출금계좌: ${payAcctLbl}${sched.autoSyncCash ? '(자동차감)' : ''}` : `출금계좌 미지정`} · ${detailTxt}`;
        const slot = byDay(sched.payDay);
        const pmtItem = {
          id: `cf_loan_pmt_${tx.id}_${curYM}`,
          date: sched.payDate,
          title: `${isAutoDone ? '' : '(예) '}${tx.bank || ''} ${tx.account || '대출'} ${typeLbl}`,
          sub: subTxt,
          amount: sched.total,
          isProjected: !isAutoDone,
          kind: 'loan_interest',
          loanId: tx.id,
          schedYM: curYM,
          principal: sched.principal,
          interest: sched.interest,
          payBank: tx.payBank || '',
          payAccount: tx.payAccount || '',
          isAutoSynced: isAutoDone,
          affectsCash: !isAutoDone && !!payAcctLbl
        };
        if (isAutoDone) {
          slot.expenses.push(pmtItem);
          slot.expenseSum += sched.total;
        } else {
          slot.projExpenses.push(pmtItem);
          slot.projExpenseSum += sched.total;
        }
      }

      if (rType === 'bullet' && effEndDt && effEndDt.startsWith(curYM) && (!sched.isPaid || (sched.paidTx && sched.paidTx.repayMode === 'scheduled'))) {
        const strictRepays = typeof getStrictLinkedRepaysForLoan === 'function' ? getStrictLinkedRepaysForLoan(tx, debtTxs) : [];
        const repaidSum = strictRepays.reduce((s, r) => s + (Number(r.amount) || 0), 0);
        const activeBal = Math.max(0, amt - repaidSum);
        if (activeBal > 0) {
          const stubInt = (sched.hasStub && Number(sched.stubInterest) > 0) ? Math.round(Number(sched.stubInterest)) : 0;
          const matTotal = activeBal + stubInt;
          const matSub = stubInt > 0
            ? `만기일시 원금 ${fmtNum(activeBal)} + 잔여이자 ${fmtNum(stubInt)}원 (${sched.stubDays}일 · 연 ${effRate}%)`
            : `만기일시 원금 상환 (${effRate}%)`;
          const d = Math.max(1, Math.min(maxD, Number(effEndDt.slice(8, 10)) || 1));
          const slot = byDay(d);
          slot.projExpenses.push({
            id: `cf_loan_mat_${tx.id}`,
            date: effEndDt,
            title: `(예) ${tx.bank || ''} ${tx.account || '대출'} 만기상환`,
            sub: matSub,
            amount: matTotal,
            isProjected: true,
            kind: 'loan_maturity',
            loanId: tx.id,
            schedYM: curYM
          });
          slot.projExpenseSum += matTotal;
        }
      }
    });

    // (c) Lease contracts fallback (if not already covered by debtTransactions 임대보증금)
    (state.leaseContracts || []).forEach(lc => {
      if (!lc || lc.status === 'ended') return;
      const dep = Math.round(Number(lc.deposit) || 0);
      const sDt = String(lc.startDate || '').trim();
      const eDt = String(lc.endDate || '').trim();
      if (dep > 0 && eDt.startsWith(curYM) && !leaseHandledMonths.has(`repay|${eDt}`)) {
        // Also check next day (e.g., endDate 01-24 vs repay 01-25)
        const nextDayNum = Math.min(maxD, (Number(eDt.slice(8, 10)) || 1) + 1);
        const nextIso = `${curYM}-${pad2(nextDayNum)}`;
        if (!leaseHandledMonths.has(`repay|${nextIso}`)) {
          const d = Math.max(1, Math.min(maxD, Number(eDt.slice(8, 10)) || 1));
          const slot = byDay(d);
          slot.projExpenses.push({
            id: `cf_lc_out_${lc.id}`,
            date: eDt,
            title: `(예) ${lc.propertyName || '임대'} 보증금 반환`,
            sub: `계약 종료일 (${eDt})`,
            amount: dep,
            isProjected: true,
            kind: 'lease_deposit_out'
          });
          slot.projExpenseSum += dep;
        }
      }
      if (dep > 0 && sDt.startsWith(curYM) && sDt > todayIso && !leaseHandledMonths.has(`start|${sDt}`)) {
        const d = Math.max(1, Math.min(maxD, Number(sDt.slice(8, 10)) || 1));
        const slot = byDay(d);
        slot.projIncomes.push({
          id: `cf_lc_in_${lc.id}`,
          date: sDt,
          title: `(예) ${lc.propertyName || '임대'} 보증금 입금`,
          sub: `계약 시작일 (${sDt})`,
          amount: dep,
          isProjected: true,
          kind: 'lease_deposit_in'
        });
        slot.projIncomeSum += dep;
      }
    });
  }

  // 5) CMA + 한도대출(마통) 2단 워터폴 일별 잔고 계산
  const pool = getCashflowBasePool(todayIso);
  const isCurrentMonth = curYM === todayIso.slice(0, 7);
  const todayDayNum = isCurrentMonth ? Number(todayIso.slice(8, 10)) : (curYM < todayIso.slice(0, 7) ? maxD : 0);

  // Cash-impacting net helper (v36.98: 연금/ISA 계좌내 배당 및 신용카드 반복예정 건은 CMA 잔고에서 제외)
  const cashSum = (arr) => (arr || []).reduce((s, x) => s + ((!x || x.isSkipped || x.affectsCash === false) ? 0 : (Number(x.amount) || 0)), 0);
  const dayActualCashNet = (d) => cashSum(d.incomes) - cashSum(d.expenses);
  const dayProjCashNet = (d) => cashSum(d.projIncomes) - cashSum(d.projExpenses);
  const dayTotalCashNet = (d) => dayActualCashNet(d) + dayProjCashNet(d);

  // Anchor day balance = pool.cmaTotal at today
  let minBalance = Infinity;
  let minBalanceDay = 1;
  let maxClDraw = 0;

  if (isCurrentMonth) {
    // Today's end balance = current CMA total + any remaining cash-impacting projected items on today
    const todayIdx = Math.max(0, Math.min(maxD - 1, todayDayNum - 1));
    days[todayIdx].endBalance = pool.cmaTotal + dayProjCashNet(days[todayIdx]);

    // Walk backwards from todayIdx - 1 down to 0
    for (let i = todayIdx - 1; i >= 0; i--) {
      const nextDay = days[i + 1];
      days[i].endBalance = (i + 1 === todayIdx ? pool.cmaTotal : nextDay.endBalance) - dayActualCashNet(nextDay);
    }

    // Walk forwards from todayIdx + 1 to maxD - 1
    for (let i = todayIdx + 1; i < maxD; i++) {
      days[i].endBalance = days[i - 1].endBalance + dayTotalCashNet(days[i]);
    }
  } else if (_overrideStartBalance !== null && Number.isFinite(_overrideStartBalance)) {
    let running = _overrideStartBalance;
    for (let i = 0; i < maxD; i++) {
      running += dayTotalCashNet(days[i]);
      days[i].endBalance = running;
    }
  } else {
    // Chain balance from current month (today) forward/backward (max 24 months)
    const todayY = Number(todayIso.slice(0, 4));
    const todayM = Number(todayIso.slice(5, 7));
    const diffMonths = (y * 12 + (m - 1)) - (todayY * 12 + (todayM - 1));
    let startBal = pool.cmaTotal;
    if (diffMonths > 0 && diffMonths <= 24) {
      let curModel = buildMonthlyCashflowModel(todayY, todayM, null);
      let carry = curModel.days[curModel.days.length - 1].endBalance;
      for (let step = 1; step < diffMonths; step++) {
        const totalM = (todayY * 12 + (todayM - 1)) + step;
        const sy = Math.floor(totalM / 12);
        const sm = (totalM % 12) + 1;
        curModel = buildMonthlyCashflowModel(sy, sm, carry);
        carry = curModel.days[curModel.days.length - 1].endBalance;
      }
      startBal = carry;
    } else if (diffMonths < 0 && diffMonths >= -24) {
      let curModel = buildMonthlyCashflowModel(todayY, todayM, null);
      const firstNet = dayTotalCashNet(curModel.days[0]);
      let prevEnd = curModel.days[0].endBalance - firstNet;
      for (let step = -1; step > diffMonths; step--) {
        const totalM = (todayY * 12 + (todayM - 1)) + step;
        const sy = Math.floor(totalM / 12);
        const sm = (totalM % 12) + 1;
        const tmp = buildMonthlyCashflowModel(sy, sm, 0);
        const mNet = tmp.days[tmp.days.length - 1].endBalance;
        prevEnd -= mNet;
      }
      const thisNet = days.reduce((s, dd) => s + dayTotalCashNet(dd), 0);
      startBal = prevEnd - thisNet;
    }
    let running = startBal;
    for (let i = 0; i < maxD; i++) {
      running += dayTotalCashNet(days[i]);
      days[i].endBalance = running;
    }
  }

  const clRate = pool.clInfo ? (Number(pool.clInfo.rate) || 0) : 0;
  days.forEach(d => {
    if (d.endBalance < minBalance) {
      minBalance = d.endBalance;
      minBalanceDay = d.day;
    }
    if (d.endBalance < 0) {
      d.clDrawNeeded = Math.abs(d.endBalance);
      d.dailyInterestEst = clRate > 0 ? Math.round((d.clDrawNeeded * (clRate / 100)) / 365) : 0;
      if (d.clDrawNeeded > maxClDraw) maxClDraw = d.clDrawNeeded;
    }
  });

  // 13~14일 결제일 기준 최저 잔고 체크
  const billDays = cardBills.length ? cardBills.map(b => b.day) : [13, 14];
  const maxBillDay = Math.min(maxD, Math.max(...billDays, 14));
  const billDayRow = byDay(maxBillDay);
  const billShortfall = billDayRow && billDayRow.endBalance < 0 ? Math.abs(billDayRow.endBalance) : 0;

  return {
    y, m, curYM, maxD, todayIso,
    days,
    pool,
    cardBills,
    bill1314Total,
    bill1314Unpaid,
    billShortfall,
    maxBillDay,
    minBalance: Number.isFinite(minBalance) ? minBalance : pool.cmaTotal,
    minBalanceDay,
    maxClDraw
  };
}

/* ---- 메인 현금흐름 캘린더 렌더링 ---- */
function renderCashflowCalendarTab() {
  const host = document.getElementById('expenseAnalysisContainer');
  if (!host) return;
  ensureCashflowState(state);

  const y = Number(state.currentYear) || new Date().getFullYear();
  const m = Number(state.currentMonth) || (new Date().getMonth() + 1);
  const model = buildMonthlyCashflowModel(y, m);
  const { pool, days, cardBills, bill1314Total, billShortfall, maxBillDay, minBalance, minBalanceDay, maxClDraw } = model;

  const firstDow = new Date(y, m - 1, 1).getDay(); // 0=Sun..6=Sat
  const clRem = pool.clInfo ? pool.clInfo.remainingLimit : 0;
  const clRate = pool.clInfo ? pool.clInfo.rate : 0;
  const clWarnShort = billShortfall > 0
    ? `부족 ${fmtNum(billShortfall)}원 (마통 완충 시 일 약 ${clRate > 0 ? fmtNum(Math.round(billShortfall * (clRate / 100) / 365)) : 0}원)`
    : `결제일(${maxBillDay}일) 기준 여유 ${fmtNum(Math.max(0, days[maxBillDay - 1] ? days[maxBillDay - 1].endBalance : 0))}원`;

  const monthTotInc = days.reduce((s, d) => s + d.incomeSum, 0);
  const monthTotProjInc = days.reduce((s, d) => s + d.projIncomeSum, 0);
  const monthTotExp = days.reduce((s, d) => s + d.expenseSum, 0);
  const monthTotProjExp = days.reduce((s, d) => s + d.projExpenseSum, 0);
  const monthTotSpend = days.reduce((s, d) => s + d.actualSpendSum, 0);

  // Build calendar cells
  const blankCells = Array.from({ length: firstDow }, () => `<div class="cf-cell cf-cell-empty"></div>`).join('');
  const dayCells = days.map(d => {
    const dow = (firstDow + d.day - 1) % 7;
    const dowCls = dow === 0 ? ' is-sun' : (dow === 6 ? ' is-sat' : '');
    const todayCls = d.isToday ? ' is-today' : '';
    const negCls = d.endBalance < 0 ? ' is-shortfall' : '';
    const isBillDay = cardBills.some(b => b.day === d.day && !b.isPaid);
    const billCls = isBillDay ? ' is-billday' : '';

    const incCnt = d.incomes.length;
    const pIncCnt = d.projIncomes.filter(x => !x.isSkipped).length;
    const expCnt = d.expenses.length;
    const pExpCnt = d.projExpenses.filter(x => !x.isSkipped).length;
    const spCnt = d.actualSpends.length;

    const cfBufAmt = Math.max(0, Number(state.cfBufferAmount) || 0);
    const isBelowBuf = cfBufAmt > 0 && d.endBalance >= 0 && d.endBalance < cfBufAmt;
    const balLabel = d.endBalance < 0
      ? `<span class="cf-bal-neg">마통 ${cfFmtShort(Math.abs(d.endBalance))}</span>`
      : (isBelowBuf
          ? `<span style="background:rgba(245,158,11,0.18); color:#d97706; border-radius:4px; padding:0 4px; font-weight:800; font-size:10.5px;" title="비상금 버퍼(${fmtNum(cfBufAmt)}원) 미달">주의 ${cfFmtShort(d.endBalance)}</span>`
          : `<span class="cf-bal-ok">${cfFmtShort(d.endBalance)}</span>`);

    // Row 2: 실수입 (녹색)
    const rowInc = d.incomeSum > 0
      ? `<div class="cf-row cf-row-inc" data-cf-open="${d.iso}" data-cf-sec="income">+${cfFmtShort(d.incomeSum)}<span class="cf-cnt">(${incCnt})</span></div>`
      : `<div class="cf-row cf-row-blank"></div>`;

    // Row 3: (예)수입 (녹색 이탤릭)
    const rowProjInc = d.projIncomeSum > 0
      ? `<div class="cf-row cf-row-inc is-proj" data-cf-open="${d.iso}" data-cf-sec="proj_income">(예)+${cfFmtShort(d.projIncomeSum)}<span class="cf-cnt">(${pIncCnt})</span></div>`
      : `<div class="cf-row cf-row-blank"></div>`;

    // Row 4: 지출 (빨간색 — 모바일은 실지출/(예)지출 우선 압축, PC는 각각 표시)
    const rowExpDesktop = `
      ${d.expenseSum > 0 ? `<div class="cf-row cf-row-exp cf-desk-only" data-cf-open="${d.iso}" data-cf-sec="expense">-${cfFmtShort(d.expenseSum)}<span class="cf-cnt">(${expCnt})</span></div>` : ''}
      ${d.projExpenseSum > 0 ? `<div class="cf-row cf-row-exp is-proj cf-desk-only" data-cf-open="${d.iso}" data-cf-sec="proj_expense">(예)-${cfFmtShort(d.projExpenseSum)}<span class="cf-cnt">(${pExpCnt})</span></div>` : ''}
      ${(d.expenseSum === 0 && d.projExpenseSum === 0) ? `<div class="cf-row cf-row-blank cf-desk-only"></div>` : ''}
    `;
    let rowExpMobile = `<div class="cf-row cf-row-blank cf-mob-only"></div>`;
    if (d.expenseSum > 0 && d.projExpenseSum > 0) {
      rowExpMobile = `<div class="cf-row cf-row-exp cf-mob-only" data-cf-open="${d.iso}" data-cf-sec="expense">-${cfFmtShort(d.expenseSum)}·예${cfFmtShort(d.projExpenseSum)}</div>`;
    } else if (d.expenseSum > 0) {
      rowExpMobile = `<div class="cf-row cf-row-exp cf-mob-only" data-cf-open="${d.iso}" data-cf-sec="expense">-${cfFmtShort(d.expenseSum)}<span class="cf-cnt">(${expCnt})</span></div>`;
    } else if (d.projExpenseSum > 0) {
      rowExpMobile = `<div class="cf-row cf-row-exp is-proj cf-mob-only" data-cf-open="${d.iso}" data-cf-sec="proj_expense">(예)-${cfFmtShort(d.projExpenseSum)}<span class="cf-cnt">(${pExpCnt})</span></div>`;
    }

    // Row 5: 실사용액 (기본 노출)
    const rowSpend = (cfLayerState.actualSpend && d.actualSpendSum > 0)
      ? `<div class="cf-row cf-row-spend" data-cf-open="${d.iso}" data-cf-sec="spend">실 ${cfFmtShort(d.actualSpendSum)}<span class="cf-cnt">(${spCnt})</span></div>`
      : `<div class="cf-row cf-row-blank"></div>`;

    return `
      <div class="cf-cell${dowCls}${todayCls}${negCls}${billCls}" data-cf-cell="${d.iso}">
        <div class="cf-cell-head" data-cf-open="${d.iso}" data-cf-sec="all">
          <span class="cf-day-num">${d.day}${isBillDay ? '<span class="cf-bill-dot" title="카드결제예정일"></span>' : ''}</span>
          <span class="cf-day-bal">${balLabel}</span>
        </div>
        <div class="cf-cell-rows">
          ${rowInc}
          ${rowProjInc}
          ${rowExpDesktop}
          ${rowExpMobile}
          ${rowSpend}
        </div>
      </div>
    `;
  }).join('');

  // Rules manager drawer HTML
  let rulesDrawerHtml = '';
  if (cfRulesDrawerOpen) {
    const cands = detectRecurringKeywordCandidates();
    const candChipsHtml = cands.length
      ? cands.map((c, idx) => `
          <button type="button" class="cf-cand-chip ${c.type === 'income' ? 'is-inc' : 'is-exp'}" data-cf-add-cand="${idx}">
            + [${c.type === 'income' ? '수입' : '지출'}] ${cfEsc(c.keyword)} · 매월 ${c.dayOfMonth}일 · ${cfFmtShort(c.amount)} (${c.monthCount}개월)
          </button>
        `).join('')
      : `<span style="font-size:11px; color:var(--text-muted);">최근 3~4개월 내 새로 추천할 반복 키워드가 없습니다.</span>`;

    const rulesListHtml = (state.cashflowRules || []).length
      ? (state.cashflowRules || []).map(r => `
          <div class="cf-rule-row">
            <span class="cf-rule-badge ${r.type === 'income' ? 'is-inc' : 'is-exp'}">${r.type === 'income' ? '수입' : '지출'}</span>
            <span class="cf-rule-main"><strong>${cfEsc(r.label || r.keyword)}</strong> <span style="color:var(--text-muted); font-size:11px;">(키워드: ${cfEsc(r.keyword)} · 매월 ${r.dayOfMonth}일)</span></span>
            <strong style="color:${r.type === 'income' ? 'var(--col-income)' : 'var(--col-expense)'}; white-space:nowrap;">${r.type === 'income' ? '+' : '-'}${fmtNum(r.amount)}원</strong>
            <button type="button" class="btn-mini" data-cf-toggle-rule="${r.id}">${r.active === false ? '꺼짐' : '켜짐'}</button>
            <button type="button" class="btn-mini" style="color:var(--col-expense);" data-cf-del-rule="${r.id}">삭제</button>
          </div>
        `).join('')
      : `<div style="font-size:11.5px; color:var(--text-muted); padding:6px 0;">등록된 키워드 반복 규칙이 없습니다. 위 자동 추천을 누르거나 아래에서 직접 추가해 보세요.</div>`;

    rulesDrawerHtml = `
      <div class="cf-rules-drawer">
        <div class="cf-rules-head">
          <span>🔁 비고(메모) 키워드 반복 레이어 관리</span>
          <button type="button" class="btn-mini" id="cfCloseRulesBtn">닫기 ✕</button>
        </div>
        <div class="cf-cand-box">
          <div style="font-size:11px; font-weight:800; color:var(--text-sub); margin-bottom:5px;">최근 내역 자동 감지 후보 (원클릭 등록)</div>
          <div class="cf-cand-list">${candChipsHtml}</div>
        </div>
        <div class="cf-rule-form">
          <select id="cfNewRuleType">
            <option value="expense">지출 (예상)</option>
            <option value="income">수입 (예상)</option>
          </select>
          <input type="text" id="cfNewRuleKeyword" placeholder="비고 키워드 (예: 다락)" />
          <input type="number" id="cfNewRuleDay" min="1" max="31" value="10" placeholder="일" style="width:64px;" />
          <input type="text" id="cfNewRuleAmt" inputmode="numeric" placeholder="예상금액(원)" />
          <button type="button" class="btn-mini accent" id="cfAddRuleBtn">+ 규칙 추가</button>
        </div>
        <div class="cf-rules-list">${rulesListHtml}</div>
      </div>
    `;
  }

  host.innerHTML = `
    <div class="cf-wrap">
      <!-- 상단 요약 KPI (CMA · 한도대출 · 13~14일 결제일 리스크) -->
      <div class="cf-kpi-grid">
        <div class="cf-kpi-card" style="--cf-col: var(--col-teal);">
          <div class="cf-kpi-lbl" style="display:flex; justify-content:space-between; align-items:center; gap:4px;">
            <span title="${cfEsc(pool.cmaAccounts.map(a => `${a.label}: ${fmtNum(a.balance)}원`).join(' / ') + ` (기준일 ${model.todayIso})`)}">기준 CMA 잔고 (${pool.cmaAccounts.length}개)</span>
            <span style="font-size:10px; color:var(--text-muted); font-weight:700;">비상금 버퍼</span>
          </div>
          <div class="cf-kpi-val" style="color:var(--col-teal);">${fmtNum(pool.cmaTotal)}원</div>
          <div class="cf-kpi-sub" style="display:flex; align-items:center; gap:4px; flex-wrap:wrap; margin-top:3px;">
            <input type="text" inputmode="numeric" id="cfBufferInput" value="${(Number(state.cfBufferAmount) || 0) > 0 ? fmtNum(state.cfBufferAmount) : ''}" placeholder="버퍼(예: 5,000,000)" style="width:112px; padding:2px 6px; font-size:11px; text-align:right; border:1px solid var(--border); border-radius:5px; background:var(--surface); color:var(--text);" />
            <button type="button" class="btn-mini accent" id="cfSaveBufferBtn" style="padding:2px 6px; font-size:10.5px;">적용</button>
            ${(Number(state.cfBufferAmount) || 0) > 0 ? `<button type="button" class="btn-mini" id="cfClearBufferBtn" style="padding:2px 5px; font-size:10.5px;">해제</button>` : ''}
          </div>
        </div>
        <div class="cf-kpi-card" style="--cf-col: ${billShortfall > 0 ? 'var(--col-expense)' : 'var(--col-asset)'};">
          <div class="cf-kpi-lbl">카드결제일 (${maxBillDay}일) 예정 대금</div>
          <div class="cf-kpi-val" style="color:${billShortfall > 0 ? 'var(--col-expense)' : 'var(--text)'};">${fmtNum(bill1314Total)}원</div>
          <div class="cf-kpi-sub" style="color:${billShortfall > 0 ? 'var(--col-expense)' : 'var(--col-income)'}; font-weight:700;">${clWarnShort}</div>
        </div>
        <div class="cf-kpi-card" style="--cf-col: var(--col-debt);">
          <div class="cf-kpi-lbl">한도대출 완충 여력</div>
          <div class="cf-kpi-val" style="color:var(--col-debt);">${pool.clInfo ? `${fmtNum(clRem)}원` : '미등록'}</div>
          <div class="cf-kpi-sub">${pool.clInfo ? `${cfEsc(pool.clInfo.label)} · 연 ${clRate.toFixed(2)}%${maxClDraw > 0 ? ` · 최대차입 ${cfFmtShort(maxClDraw)}` : ''}` : '부채에 한도대출 등록 시 자동 연동'}</div>
        </div>
        <div class="cf-kpi-card" style="--cf-col: ${minBalance < 0 ? 'var(--col-expense)' : ((Number(state.cfBufferAmount) || 0) > 0 && minBalance < Number(state.cfBufferAmount) ? '#d97706' : 'var(--col-income)')};">
          <div class="cf-kpi-lbl">${m}월 최저 예상 잔고 (${minBalanceDay}일)</div>
          <div class="cf-kpi-val" style="color:${minBalance < 0 ? 'var(--col-expense)' : ((Number(state.cfBufferAmount) || 0) > 0 && minBalance < Number(state.cfBufferAmount) ? '#d97706' : 'var(--col-income)')};">${fmtNum(minBalance)}원</div>
          <div class="cf-kpi-sub">${(Number(state.cfBufferAmount) || 0) > 0
            ? (minBalance < Number(state.cfBufferAmount)
                ? `<span style="color:#d97706; font-weight:700;">버퍼 대비 -${cfFmtShort(Number(state.cfBufferAmount) - minBalance)} 부족</span> · 월말잉여 ${cfFmtShort(Math.max(0, days[days.length - 1].endBalance - Number(state.cfBufferAmount)))}`
                : `<span style="color:var(--col-income); font-weight:700;">버퍼 안전 (+${cfFmtShort(minBalance - Number(state.cfBufferAmount))})</span> · 월말잉여 ${cfFmtShort(Math.max(0, days[days.length - 1].endBalance - Number(state.cfBufferAmount)))}`)
            : `실사용 ${cfFmtShort(monthTotSpend)} · 수입 ${cfFmtShort(monthTotInc + monthTotProjInc)} · 출금 ${cfFmtShort(monthTotExp + monthTotProjExp)}`}</div>
        </div>
      </div>

      <!-- 레이어 토글 · 연월 이동 · 규칙 관리 바 -->
      <div class="cf-toolbar">
        <div class="cf-layer-pills">
          <button type="button" class="cf-layer-pill ${cfLayerState.confirmed ? 'active' : ''}" data-cf-layer="confirmed">확정결제</button>
          <button type="button" class="cf-layer-pill ${cfLayerState.assetDebtProj ? 'active' : ''}" data-cf-layer="assetDebtProj">자산·부채 예정</button>
          <button type="button" class="cf-layer-pill ${cfLayerState.recurring ? 'active' : ''}" data-cf-layer="recurring">키워드 반복(예)</button>
          <button type="button" class="cf-layer-pill ${cfLayerState.incomeProj ? 'active' : ''}" data-cf-layer="incomeProj">수익 예정</button>
          <button type="button" class="cf-layer-pill ${cfLayerState.actualSpend ? 'active' : ''}" data-cf-layer="actualSpend">실사용액</button>
          <button type="button" class="cf-layer-pill ${cfLayerState.includeVoucherSpend ? 'active' : ''}" data-cf-layer="includeVoucherSpend" title="상품권·포인트 충전 내역을 실사용액 합계에 포함">충전포함</button>
        </div>
        <div class="cf-month-nav">
          <button type="button" class="cf-month-arrow" id="cfPrevMonthBtn" title="이전 달">◀</button>
          <button type="button" class="cf-month-label" id="cfPickMonthBtn" title="클릭하여 연·월 선택">${String(y).slice(-2)}.${pad2(m)}</button>
          <button type="button" class="cf-month-arrow" id="cfNextMonthBtn" title="다음 달">▶</button>
        </div>
        <div class="cf-toolbar-right">
          <span class="cf-legend-mini"><span style="color:var(--col-income);">● 수입</span> · <span style="color:var(--col-expense);">● 지출</span> · <span style="color:var(--text-muted);"><i>(예)</i> 예정</span></span>
          <button type="button" class="btn-mini accent" id="cfToggleRulesBtn">🔁 키워드 규칙 (${(state.cashflowRules || []).length})</button>
        </div>
      </div>

      ${rulesDrawerHtml}

      <!-- 월간 주간(일~토) 캘린더 -->
      <div class="cf-cal-box">
        <div class="cf-cal-head-row">
          <div class="cf-dow is-sun">일</div>
          <div class="cf-dow">월</div>
          <div class="cf-dow">화</div>
          <div class="cf-dow">수</div>
          <div class="cf-dow">목</div>
          <div class="cf-dow">금</div>
          <div class="cf-dow is-sat">토</div>
        </div>
        <div class="cf-cal-grid">
          ${blankCells}
          ${dayCells}
        </div>
      </div>
    </div>
  `;

  // Bind month navigation (syncs top-right currentYear/currentMonth/currentDay)
  const applyCashflowTargetYM = (ny, nm) => {
    const curDay = Math.max(1, Number(state.currentDay) || new Date().getDate());
    const maxDayNext = typeof daysInMonth === 'function' ? daysInMonth(ny, nm) : new Date(ny, nm, 0).getDate();
    state.currentYear = ny;
    state.currentMonth = nm;
    state.currentDay = Math.min(curDay, maxDayNext);
    if (typeof recomputeAllDerivedLedgers === 'function') recomputeAllDerivedLedgers();
    saveState();
    if (typeof renderAll === 'function') renderAll();
    else renderCashflowCalendarTab();
  };
  const prevMoBtn = document.getElementById('cfPrevMonthBtn');
  if (prevMoBtn) {
    prevMoBtn.addEventListener('click', () => {
      const prev = typeof getPrevYM === 'function' ? getPrevYM(y, m, 1) : (m === 1 ? { y: y - 1, m: 12 } : { y, m: m - 1 });
      applyCashflowTargetYM(prev.y, prev.m);
    });
  }
  const nextMoBtn = document.getElementById('cfNextMonthBtn');
  if (nextMoBtn) {
    nextMoBtn.addEventListener('click', () => {
      const ny = m === 12 ? y + 1 : y;
      const nm = m === 12 ? 1 : m + 1;
      applyCashflowTargetYM(ny, nm);
    });
  }
  const pickMoBtn = document.getElementById('cfPickMonthBtn');
  if (pickMoBtn && typeof openYearMonthPicker === 'function') {
    pickMoBtn.addEventListener('click', () => {
      openYearMonthPicker(ymKey(y, m), pickedYM => {
        const [py, pm] = String(pickedYM || '').split('-').map(Number);
        if (py && pm) applyCashflowTargetYM(py, pm);
      });
    });
  }

  // Bind CMA 비상금 버퍼 설정 (v37.05)
  const bufInp = document.getElementById('cfBufferInput');
  if (bufInp) {
    bufInp.addEventListener('input', () => {
      const fmt = formatCommaInputStr(bufInp.value, false);
      if (bufInp.value !== fmt) bufInp.value = fmt;
    });
    bufInp.addEventListener('keydown', e => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const sb = document.getElementById('cfSaveBufferBtn');
        if (sb) sb.click();
      }
    });
  }
  const saveBufBtn = document.getElementById('cfSaveBufferBtn');
  if (saveBufBtn) {
    saveBufBtn.addEventListener('click', () => {
      const v = Math.max(0, parseNum(bufInp ? bufInp.value : 0));
      state.cfBufferAmount = v;
      if (typeof saveState === 'function') saveState();
      renderCashflowCalendarTab();
      if (typeof showToast === 'function') showToast(v > 0 ? `비상금 버퍼가 ${fmtNum(v)}원으로 설정되었습니다.` : '비상금 버퍼가 해제되었습니다.');
    });
  }
  const clrBufBtn = document.getElementById('cfClearBufferBtn');
  if (clrBufBtn) {
    clrBufBtn.addEventListener('click', () => {
      state.cfBufferAmount = 0;
      if (typeof saveState === 'function') saveState();
      renderCashflowCalendarTab();
      if (typeof showToast === 'function') showToast('비상금 버퍼가 해제되었습니다.');
    });
  }

  // Bind layer toggles
  host.querySelectorAll('[data-cf-layer]').forEach(btn => {
    btn.addEventListener('click', () => {
      const k = btn.dataset.cfLayer;
      cfLayerState[k] = !cfLayerState[k];
      renderCashflowCalendarTab();
    });
  });

  // Bind rules drawer toggle
  const togRulesBtn = document.getElementById('cfToggleRulesBtn');
  if (togRulesBtn) {
    togRulesBtn.addEventListener('click', () => {
      cfRulesDrawerOpen = !cfRulesDrawerOpen;
      renderCashflowCalendarTab();
    });
  }
  const closeRulesBtn = document.getElementById('cfCloseRulesBtn');
  if (closeRulesBtn) {
    closeRulesBtn.addEventListener('click', () => {
      cfRulesDrawerOpen = false;
      renderCashflowCalendarTab();
    });
  }

  // Bind auto-detected candidate chips
  if (cfRulesDrawerOpen) {
    const cands = detectRecurringKeywordCandidates();
    host.querySelectorAll('[data-cf-add-cand]').forEach(btn => {
      btn.addEventListener('click', () => {
        const c = cands[Number(btn.dataset.cfAddCand)];
        if (!c) return;
        state.cashflowRules.push({
          id: `cfr_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          type: c.type,
          keyword: c.keyword,
          label: c.label,
          dayOfMonth: c.dayOfMonth,
          amount: c.amount,
          user: c.user || '본인',
          active: true
        });
        saveState();
        renderCashflowCalendarTab();
        showToast(`'${c.keyword}' 반복 규칙이 추가되었습니다.`);
      });
    });

    const amtInp = document.getElementById('cfNewRuleAmt');
    if (amtInp) {
      amtInp.addEventListener('input', () => {
        if (typeof formatCommaInputStr === 'function') {
          const f = formatCommaInputStr(amtInp.value, false);
          if (amtInp.value !== f) amtInp.value = f;
        }
      });
    }

    const addRuleBtn = document.getElementById('cfAddRuleBtn');
    if (addRuleBtn) {
      addRuleBtn.addEventListener('click', () => {
        const type = document.getElementById('cfNewRuleType').value || 'expense';
        const kw = (document.getElementById('cfNewRuleKeyword').value || '').trim();
        const day = Math.max(1, Math.min(31, Number(document.getElementById('cfNewRuleDay').value) || 1));
        const amt = typeof parseNum === 'function' ? parseNum(document.getElementById('cfNewRuleAmt').value) : Number(document.getElementById('cfNewRuleAmt').value) || 0;
        if (!kw) { showToast('비고 키워드를 입력하세요.'); return; }
        if (!(amt > 0)) { showToast('예상 금액을 입력하세요.'); return; }
        state.cashflowRules.push({
          id: `cfr_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          type,
          keyword: kw,
          label: kw,
          dayOfMonth: day,
          amount: Math.round(amt),
          user: '본인',
          active: true
        });
        saveState();
        renderCashflowCalendarTab();
        showToast(`'${kw}' 반복 규칙이 등록되었습니다.`);
      });
    }

    host.querySelectorAll('[data-cf-toggle-rule]').forEach(btn => {
      btn.addEventListener('click', () => {
        const r = (state.cashflowRules || []).find(x => x.id === btn.dataset.cfToggleRule);
        if (r) { r.active = r.active === false; saveState(); renderCashflowCalendarTab(); }
      });
    });
    host.querySelectorAll('[data-cf-del-rule]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.cashflowRules = (state.cashflowRules || []).filter(x => x.id !== btn.dataset.cfDelRule);
        saveState();
        renderCashflowCalendarTab();
      });
    });
  }

  // Bind day cell & row clicks -> open detail modal
  host.querySelectorAll('[data-cf-open]').forEach(el => {
    el.addEventListener('click', e => {
      e.stopPropagation();
      openCashflowDayModal(el.dataset.cfOpen, el.dataset.cfSec || 'all', model);
    });
  });
  host.querySelectorAll('[data-cf-cell]').forEach(cell => {
    cell.addEventListener('click', () => {
      openCashflowDayModal(cell.dataset.cfCell, 'all', model);
    });
  });
}

/* ---- 일자 상세 모달 ---- */
let _cfModalOpenSecs = new Set();
let _cfModalLastDateIso = '';

function openCashflowDayModal(dateIso, focusSec, cachedModel = null) {
  const modal = document.getElementById('cfDayDetailModal');
  if (!modal) return;
  const isSameOpenModal = modal.classList.contains('open') && _cfModalLastDateIso === dateIso;
  if (!isSameOpenModal) {
    _cfModalOpenSecs = new Set();
    _cfModalLastDateIso = dateIso;
  }
  const y = Number(dateIso.slice(0, 4));
  const m = Number(dateIso.slice(5, 7));
  const dNum = Number(dateIso.slice(8, 10));
  const model = cachedModel || buildMonthlyCashflowModel(y, m);
  const row = model.days[dNum - 1];
  if (!row) return;

  cfSelectedDateIso = dateIso;
  cfSelectedFocusSec = focusSec || 'all';

  document.getElementById('cfDayModalTitle').textContent = `${dateIso.replace(/-/g, '.')} 현금흐름 상세`;
  const balHtml = row.endBalance < 0
    ? `예상 잔고 <strong style="color:var(--col-expense);">-${fmtNum(Math.abs(row.endBalance))}원</strong> (한도대출 완충 필요 · 일 약 ${fmtNum(row.dailyInterestEst)}원)`
    : `예상 CMA 잔고 <strong style="color:var(--col-teal);">${fmtNum(row.endBalance)}원</strong>`;
  document.getElementById('cfDayModalSub').innerHTML = balHtml;

  const liquidAcctsForModal = typeof getRegisteredLiquidAccounts === 'function' ? getRegisteredLiquidAccounts(true) : [];
  const buildAcctMiniSelect = (attrName, idVal, curBank, curAcct) => {
    const curVal = (curBank && curAcct) ? `${curBank}|${curAcct}` : '';
    const opts = [`<option value="">출금통장 미연동</option>`]
      .concat(liquidAcctsForModal.map(a => {
        const v = `${a.bank}|${a.account}`;
        return `<option value="${cfEsc(v)}"${v === curVal ? ' selected' : ''}>${cfEsc(a.bank)} ${cfEsc(a.account)}</option>`;
      })).join('');
    return `<select ${attrName}="${cfEsc(idVal)}" style="max-width:140px; padding:2px 4px; font-size:10.5px; border:1px solid var(--border); border-radius:5px; background:var(--surface); color:var(--text);">${opts}</select>`;
  };

  const mkSection = (key, title, color, items, sign) => {
    const isFocus = focusSec === key;
    const sum = items.filter(x => !x.isSkipped).reduce((s, x) => s + (Number(x.amount) || 0), 0);
    const listHtml = items.length
      ? items.map(it => {
          let actionHtml = '';
          if (it.isRule) {
            actionHtml += `<button type="button" class="btn-mini" data-cf-skip-key="${cfEsc(it.skipKey)}">${it.isSkipped ? '복구' : '이번달 스킵'}</button>`;
          } else if (it.kind === 'installment_pay' && it.assetTxId) {
            if (it.isPaidRound) {
              actionHtml += `<button type="button" class="btn-mini" data-cf-inst-toggle="${cfEsc(it.assetTxId)}" data-cf-inst-round="${it.roundIdx}" data-cf-inst-paid="0">예정 복구</button>`;
            } else {
              if (!it.hasFundingAcct && liquidAcctsForModal.length) {
                actionHtml += buildAcctMiniSelect('data-cf-inst-acct', `${it.assetTxId}|${it.roundIdx}`, it.fundingBank, it.fundingAccount);
              }
              actionHtml += `<button type="button" class="btn-mini accent" data-cf-inst-toggle="${cfEsc(it.assetTxId)}" data-cf-inst-round="${it.roundIdx}" data-cf-inst-paid="1" data-cf-inst-date="${cfEsc(it.date)}">실지출 전환</button>`;
            }
          } else if (it.kind === 'loan_interest' && it.loanId && !it.isAutoSynced) {
            if (!it.payBank && liquidAcctsForModal.length) {
              actionHtml += buildAcctMiniSelect('data-cf-loan-acct', `${it.loanId}|${it.schedYM}`, it.payBank, it.payAccount);
            }
            actionHtml += `<button type="button" class="btn-mini accent" data-cf-loan-pay="${cfEsc(it.loanId)}" data-cf-loan-ym="${cfEsc(it.schedYM)}" data-cf-loan-date="${cfEsc(it.date)}">납입완료</button>`;
          } else if (it.kind === 'loan_repay' && it.canUndoSched && it.loanId && it.schedYM) {
            actionHtml += `<button type="button" class="btn-mini" data-cf-loan-undo="${cfEsc(it.loanId)}" data-cf-loan-ym="${cfEsc(it.schedYM)}">예정 복구</button>`;
          }
          const execRowCls = it.expTxId ? ` is-exec-clickable${it.isExecuted ? ' is-executed' : ''}` : '';
          const execRowAttr = it.expTxId ? ` data-cf-exec-exp="${cfEsc(it.expTxId)}" title="${it.isExecuted ? '실행 완료 (클릭하여 해제)' : '클릭하여 실행 완료 표시'}"` : '';
          return `
          <div class="cf-modal-row ${it.isSkipped ? 'is-skipped' : ''}${execRowCls}"${execRowAttr}>
            <div class="cf-modal-row-left">
              <div class="cf-modal-row-title">${it.isOnnuriPay ? '<span style="color:var(--col-teal); font-weight:900; margin-right:4px;">(온)</span>' : ''}${cfEsc(it.title)}</div>
              <div class="cf-modal-row-sub">${cfEsc(it.sub || '')}</div>
            </div>
            <div class="cf-modal-row-right" style="flex-wrap:wrap; justify-content:flex-end; gap:4px;">
              <strong style="color:${color};">${sign}${fmtNum(it.amount)}원</strong>
              ${actionHtml}
            </div>
          </div>
        `;
        }).join('')
      : `<div style="font-size:11.5px; color:var(--text-muted); padding:4px 0;">내역 없음</div>`;
    const isSecOpen = _cfModalOpenSecs.has(key);
    return {
      key,
      priority: isFocus ? 0 : 1,
      html: `
        <div class="cf-modal-sec ${isSecOpen ? '' : 'is-collapsed'} ${isFocus ? 'is-focus' : ''}" data-cf-modal-sec="${key}">
          <div class="cf-modal-sec-head is-collapsible" role="button" tabindex="0">
            <span style="color:${color}; font-weight:800; display:inline-flex; align-items:center; gap:5px; flex-wrap:wrap;"><span class="cf-modal-sec-chevron">${isSecOpen ? '▾' : '▸'}</span>■ ${title} (${items.length}건)${key === 'spend' ? ` <button type="button" class="btn-mini ${cfLayerState.includeVoucherSpend ? 'accent' : ''}" id="cfModalToggleVoucherBtn" style="padding:1px 6px; font-size:10px;">충전포함 ${cfLayerState.includeVoucherSpend ? 'ON' : 'OFF'}</button>` : ''}</span>
            <strong style="color:${color};">${sign}${fmtNum(sum)}원</strong>
          </div>
          <div class="cf-modal-sec-body">${listHtml}</div>
        </div>
      `
    };
  };

  const sections = [
    mkSection('proj_income', '(예) 예상 수입', 'var(--col-income)', row.projIncomes, '+'),
    mkSection('proj_expense', '(예) 예상 지출 (카드대금·반복)', 'var(--col-expense)', row.projExpenses, '-'),
    mkSection('income', '실수입 (입금)', 'var(--col-income)', row.incomes, '+'),
    mkSection('expense', '실지출 (통장·결제 출금)', 'var(--col-expense)', row.expenses, '-'),
    mkSection('spend', `실사용액 (${cfLayerState.includeVoucherSpend ? '충전 포함' : '충전 제외'} · 사용자 필터)`, 'var(--col-purple)', row.actualSpends, '-')
  ];

  const body = document.getElementById('cfDayModalBody');
  const prevScrollTop = isSameOpenModal ? body.scrollTop : 0;
  body.innerHTML = sections.map(s => s.html).join('');
  if (isSameOpenModal) body.scrollTop = prevScrollTop;

  const modalVoucherBtn = body.querySelector('#cfModalToggleVoucherBtn');
  if (modalVoucherBtn) {
    modalVoucherBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      cfLayerState.includeVoucherSpend = !cfLayerState.includeVoucherSpend;
      renderCashflowCalendarTab();
      openCashflowDayModal(dateIso, focusSec);
    });
  }

  body.querySelectorAll('.cf-modal-sec-head.is-collapsible').forEach(head => {
    const toggleSec = (e) => {
      if (e.target && e.target.closest('button, input, select, a')) return;
      const sec = head.closest('.cf-modal-sec');
      if (!sec) return;
      const collapsed = sec.classList.toggle('is-collapsed');
      const secKey = sec.dataset.cfModalSec;
      if (secKey) {
        if (collapsed) _cfModalOpenSecs.delete(secKey);
        else _cfModalOpenSecs.add(secKey);
      }
      const chev = head.querySelector('.cf-modal-sec-chevron');
      if (chev) chev.textContent = collapsed ? '▸' : '▾';
    };
    head.addEventListener('click', toggleSec);
    head.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleSec(e); }
    });
  });

  body.querySelectorAll('[data-cf-exec-exp]').forEach(rowEl => {
    rowEl.addEventListener('click', e => {
      if (e.target && e.target.closest('button, select, input, a')) return;
      const txId = rowEl.dataset.cfExecExp;
      const tx = (state.expenseTransactions || []).find(t => t && t.id === txId);
      if (!tx) return;
      tx.isExecuted = !tx.isExecuted;
      saveState();
      renderCashflowCalendarTab();
      openCashflowDayModal(dateIso, focusSec);
      if (typeof renderExpRecentLogs === 'function') renderExpRecentLogs();
    });
  });

  body.querySelectorAll('[data-cf-skip-key]').forEach(btn => {
    btn.addEventListener('click', () => {
      const sk = btn.dataset.cfSkipKey;
      ensureCashflowState(state);
      if (state.cashflowSkips[sk]) delete state.cashflowSkips[sk];
      else state.cashflowSkips[sk] = true;
      saveState();
      renderCashflowCalendarTab();
      openCashflowDayModal(dateIso, focusSec);
    });
  });

  // Bind installment round paid/unpaid toggle (실지출 전환 / 예정 복구) (v37.28)
  body.querySelectorAll('[data-cf-inst-toggle]').forEach(btn => {
    btn.addEventListener('click', () => {
      if (typeof toggleInstallmentRoundPaid !== 'function') return;
      const assetTxId = btn.dataset.cfInstToggle;
      const rIdx = Number(btn.dataset.cfInstRound) || 1;
      const forcePaid = btn.dataset.cfInstPaid === '1';
      const opts = { forcePaid, payDate: btn.dataset.cfInstDate || dateIso };
      const selEl = body.querySelector(`[data-cf-inst-acct="${assetTxId}|${rIdx}"]`);
      if (selEl && selEl.value) {
        const [fb, fa] = selEl.value.split('|');
        if (fb && fa) { opts.fundingBank = fb; opts.fundingAccount = fa; }
      }
      const res = toggleInstallmentRoundPaid(assetTxId, rIdx, opts);
      if (!res || !res.ok) {
        if (typeof showToast === 'function') showToast((res && res.error) || '처리 실패', { type: 'error' });
        return;
      }
      if (typeof renderAll === 'function') renderAll();
      else renderCashflowCalendarTab();
      openCashflowDayModal(dateIso, focusSec);
      if (typeof showToast === 'function') {
        const acctNote = res.fundingBank ? ` (${res.fundingBank} ${res.fundingAccount} 잔고 반영)` : ' (출금통장 미지정)';
        showToast(res.isPaid
          ? `적금 ${res.roundIdx}/${res.totalRounds}회차 실지출 전환 완료${acctNote}`
          : `적금 ${res.roundIdx}/${res.totalRounds}회차를 예정으로 복구했습니다.`);
      }
    });
  });

  // Bind loan scheduled payment confirm / undo (실계좌 연동) (v37.28)
  body.querySelectorAll('[data-cf-loan-pay]').forEach(btn => {
    btn.addEventListener('click', () => {
      if (typeof confirmLoanScheduledPayment !== 'function') return;
      const loanId = btn.dataset.cfLoanPay;
      const schedYM = btn.dataset.cfLoanYm;
      const opts = { payDate: btn.dataset.cfLoanDate || dateIso };
      const selEl = body.querySelector(`[data-cf-loan-acct="${loanId}|${schedYM}"]`);
      if (selEl && selEl.value) {
        const [pb, pa] = selEl.value.split('|');
        if (pb && pa) { opts.payBank = pb; opts.payAccount = pa; opts.updateLoanAcct = true; }
      }
      const res = confirmLoanScheduledPayment(loanId, schedYM, opts);
      if (!res || !res.ok) {
        if (typeof showToast === 'function') showToast((res && res.error) || '납입 처리 실패', { type: 'error' });
        return;
      }
      if (typeof renderAll === 'function') renderAll();
      else renderCashflowCalendarTab();
      openCashflowDayModal(dateIso, focusSec);
      if (typeof showToast === 'function') {
        const acctNote = res.payBank ? ` (${res.payBank} ${res.payAccount} -${fmtNum(res.total)}원)` : ' (출금통장 미지정)';
        showToast(`대출 정기납입 완료: 원금 ${fmtNum(res.principal)} + 이자 ${fmtNum(res.interest)}원${acctNote}`);
      }
    });
  });

  body.querySelectorAll('[data-cf-loan-undo]').forEach(btn => {
    btn.addEventListener('click', () => {
      if (typeof undoLoanScheduledPayment !== 'function') return;
      const ok = undoLoanScheduledPayment(btn.dataset.cfLoanUndo, btn.dataset.cfLoanYm);
      if (!ok) return;
      if (typeof renderAll === 'function') renderAll();
      else renderCashflowCalendarTab();
      openCashflowDayModal(dateIso, focusSec);
      if (typeof showToast === 'function') showToast('대출 정기납입을 예정으로 복구했습니다.');
    });
  });

  modal.classList.add('open');
}

/* ---- 수지분석 서브탭(renderExpenseAnalysis) 안전 후킹 ---- */
(function initCashflowTabHook() {
  // v37.30: 오늘 날짜 자동 동기화는 IndexedDB 로드 직후(js/12-app-init.js) 및 통합복구 직후(js/11-settings-user-data.js)로 일원화됨

  const closeBtn = document.getElementById('closeCfDayModal');
  if (closeBtn) {
    closeBtn.addEventListener('click', () => {
      const m = document.getElementById('cfDayDetailModal');
      if (m) m.classList.remove('open');
    });
  }
  const modalBg = document.getElementById('cfDayDetailModal');
  if (modalBg) {
    modalBg.addEventListener('click', e => {
      if (e.target.id === 'cfDayDetailModal') modalBg.classList.remove('open');
    });
  }

  // Wrap renderExpenseAnalysis so 'cashflow' subtab renders our calendar without modifying 04-analysis.js
  if (typeof renderExpenseAnalysis === 'function') {
    const _origRenderExpenseAnalysis = renderExpenseAnalysis;
    renderExpenseAnalysis = function() {
      const activeBtn = document.querySelector('#analysisSubTabs .analysis-sub-btn.active');
      if (activeBtn && activeBtn.dataset.asub === 'cashflow') {
        if (typeof renderUserFilterBarInto === 'function') renderUserFilterBarInto('expUserFilterBar');
        renderCashflowCalendarTab();
        return;
      }
      return _origRenderExpenseAnalysis.apply(this, arguments);
    };
  }

  // Ensure clicking 'cashflow' subtab activates it and renders cleanly
  const cfBtn = document.querySelector('#analysisSubTabs .analysis-sub-btn[data-asub="cashflow"]');
  if (cfBtn) {
    cfBtn.addEventListener('click', () => {
      document.querySelectorAll('#analysisSubTabs .analysis-sub-btn').forEach(b => {
        b.classList.toggle('active', b === cfBtn);
      });
      if (typeof renderExpenseAnalysis === 'function') renderExpenseAnalysis();
    });
  }

  // v37.28: 예적금/적금 회차별 출금통장 잔고 연동 및 대출 실계좌 차감 로직을 js/02-ledger-utils.js 본체로 통합하여 중복 차감을 방지합니다.
})();
