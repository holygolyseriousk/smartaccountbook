/* js/19-mobile-simple.js — 기기 자동 인식(스마트폰/태블릿/PC) · 설정 화면모드(자동/심플/상세) · 스마트폰 심플모드(입력 기본 · 현황 · 현금흐름 캘린더 · 카드실적/혜택 드릴다운 · 주식계좌/보유종목 드릴다운) (v38.06) */

const SCREEN_MODE_STORAGE_KEY = 'smartview_screen_mode_v1';
let _msExpandedCardKeys = new Set();
let _msExpandedInstKeys = new Set();
let _msExpandedVoucherGroups = new Set();
let _msLastStockAccountsByKey = new Map();
let _msBooted = false;

function msEsc(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function detectDeviceProfile() {
  const w = typeof window !== 'undefined' ? window.innerWidth : 1024;
  const h = typeof window !== 'undefined' ? window.innerHeight : 768;
  const sw = (typeof screen !== 'undefined' && screen.width) ? screen.width : w;
  const sh = (typeof screen !== 'undefined' && screen.height) ? screen.height : h;
  const shortSide = Math.min(sw, sh);
  const viewShort = Math.min(w, h);
  const isCoarse = typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  const hasTouch = isCoarse || (typeof navigator !== 'undefined' && (navigator.maxTouchPoints || 0) > 0);
  const ua = (typeof navigator !== 'undefined' && navigator.userAgent) ? navigator.userAgent : '';
  const isMobileUA = /Android.*Mobile|iPhone|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua);
  const isTabletUA = /iPad|Android(?!.*Mobile)|Tablet/i.test(ua) || (/Macintosh/i.test(ua) && hasTouch && (navigator.maxTouchPoints || 0) > 1);
  const isLandscape = w > h;

  let kind = 'desktop';
  if (isMobileUA || (hasTouch && shortSide < 600 && !isTabletUA) || (hasTouch && viewShort < 520 && !isTabletUA)) {
    kind = 'smartphone';
  } else if (isTabletUA || (hasTouch && shortSide >= 600 && shortSide <= 1100)) {
    kind = 'tablet';
  }

  const label = kind === 'smartphone'
    ? `스마트폰 (${isLandscape ? '가로' : '세로'})`
    : (kind === 'tablet'
      ? `태블릿 (${isLandscape ? '가로' : '세로'})`
      : 'PC / 데스크톱');

  return {
    kind,
    orientation: isLandscape ? 'landscape' : 'portrait',
    label,
    defaultSimple: kind === 'smartphone'
  };
}

function getScreenModePref() {
  try {
    const v = localStorage.getItem(SCREEN_MODE_STORAGE_KEY);
    if (v === 'simple' || v === 'detail' || v === 'auto') return v;
  } catch (e) {}
  return 'auto';
}

function setScreenModePref(mode) {
  const safe = (mode === 'simple' || mode === 'detail' || mode === 'auto') ? mode : 'auto';
  try {
    localStorage.setItem(SCREEN_MODE_STORAGE_KEY, safe);
  } catch (e) {}
  applyScreenModeUI(true);
}

function isMobileSimpleMode() {
  const pref = getScreenModePref();
  if (pref === 'simple') return true;
  if (pref === 'detail') return false;
  return detectDeviceProfile().defaultSimple;
}

function syncNavLabelsForScreenMode(isSimple) {
  const labels = isSimple
    ? { input: '입력', dashboard: '대시보드', expense: '현금흐름', invest: '계좌·카드', settings: '설정' }
    : { dashboard: '대시보드', expense: '수지분석', invest: '투자분석', input: '입력', settings: '설정' };
  document.querySelectorAll('.bottom-nav .nav-btn').forEach(btn => {
    const tab = btn.dataset.tab;
    const sp = btn.querySelector('span');
    if (sp && labels[tab]) sp.textContent = labels[tab];
  });
}

function syncHeaderModePill(isSimple) {
  const headerRight = document.querySelector('.header-right');
  if (!headerRight) return;
  let pill = document.getElementById('screenModeHeaderPill');
  if (!pill) {
    pill = document.createElement('button');
    pill.id = 'screenModeHeaderPill';
    pill.type = 'button';
    pill.className = 'screen-mode-header-pill';
    pill.addEventListener('click', () => {
      const next = isMobileSimpleMode() ? 'detail' : 'simple';
      setScreenModePref(next);
      if (typeof showToast === 'function') {
        showToast(next === 'simple'
          ? '스마트폰 심플 모드로 전환했습니다.'
          : '전체 상세 모드(태블릿·PC 화면)로 전환했습니다.');
      }
    });
    const verEl = headerRight.querySelector('.version-text');
    if (verEl) headerRight.insertBefore(pill, verEl);
    else headerRight.appendChild(pill);
  }
  const prof = detectDeviceProfile();
  if (isSimple) {
    pill.style.display = 'inline-flex';
    pill.textContent = '심플 · 상세보기';
    pill.title = '클릭하여 태블릿·PC 전체 상세 화면으로 전환';
  } else if (prof.kind === 'smartphone') {
    pill.style.display = 'inline-flex';
    pill.textContent = '상세 · 심플보기';
    pill.title = '클릭하여 스마트폰 심플 화면으로 복귀';
  } else {
    pill.style.display = 'none';
  }
}

function renderScreenModeSettingsCard() {
  const tabSettings = document.getElementById('tab-settings');
  if (!tabSettings) return;
  let card = document.getElementById('screenModeSettingsCard');
  if (!card) {
    card = document.createElement('div');
    card.id = 'screenModeSettingsCard';
    card.className = 'screen-mode-settings-card';
    tabSettings.insertBefore(card, tabSettings.firstChild);
  }
  const pref = getScreenModePref();
  const prof = detectDeviceProfile();
  const isSimple = isMobileSimpleMode();

  card.innerHTML = `
    <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px;">
      <div>
        <div style="font-size:13px; font-weight:900; color:var(--text);">📱 화면 모드 · 기기 자동 인식</div>
        <div style="font-size:11px; color:var(--text-muted); margin-top:2px;">
          이 기기 전용 설정 (백업·동기화 시 태블릿/PC 설정에 영향 없음)
        </div>
      </div>
      <span class="cat-mgr-count" style="color:var(--col-teal); border-color:var(--col-teal); font-size:11px;">
        감지: ${msEsc(prof.label)} · ${isSimple ? '심플 적용' : '상세 적용'}
      </span>
    </div>
    <div style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:8px;">
      <div class="screen-mode-seg" role="group" aria-label="화면 모드 선택">
        <button type="button" data-sm-pref="auto" class="${pref === 'auto' ? 'active' : ''}">자동 (기기감지)</button>
        <button type="button" data-sm-pref="simple" class="${pref === 'simple' ? 'active' : ''}">심플 (스마트폰)</button>
        <button type="button" data-sm-pref="detail" class="${pref === 'detail' ? 'active' : ''}">상세 (태블릿·PC)</button>
      </div>
      <span style="font-size:10.5px; color:var(--text-muted);">
        심플: 입력(첫화면) · 대시보드 · 현금흐름 캘린더 · 계좌·카드 드릴다운
      </span>
    </div>
  `;

  card.querySelectorAll('[data-sm-pref]').forEach(btn => {
    btn.addEventListener('click', () => {
      const m = btn.dataset.smPref;
      setScreenModePref(m);
      if (typeof showToast === 'function') {
        const lbl = m === 'auto' ? '자동 (기기감지)' : (m === 'simple' ? '심플 (스마트폰)' : '상세 (태블릿·PC)');
        showToast(`화면 모드를 '${lbl}'(으)로 변경했습니다.`);
      }
    });
  });
}

function collectSimpleCardPerfData() {
  const y = Number(state.currentYear) || new Date().getFullYear();
  const m = Number(state.currentMonth) || (new Date().getMonth() + 1);
  const prevYMObj = getPrevYM(y, m, 1);
  const nextYMObj = typeof shiftYM === 'function' ? shiftYM(y, m, 1) : { y: m === 12 ? y + 1 : y, m: m === 12 ? 1 : m + 1 };
  const curYM = ymKey(y, m);

  let prevTotalUse = 0;
  let curTotalUse = 0;
  let nextTotalUse = 0;
  const cardRows = [];

  // v38.20.2: 월말 기준 예상 실적(기준일 이후 예정 거래 포함) 사전 집계
  const maxDayOfMo = typeof daysInMonth === 'function' ? daysInMonth(y, m) : new Date(y, m, 0).getDate();
  const monthEndIso = `${y}-${pad2(m)}-${pad2(maxDayOfMo)}`;
  const projPerfMap = new Map();
  const projBillPerfMap = new Map();
  (state.expenseTransactions || []).forEach(tx => {
    if (!tx || !tx.date || !tx.payInst || !tx.payType || !tx.payProd) return;
    if (tx.date > monthEndIso) return;
    const pKey = `${tx.payInst}|${tx.payType}|${tx.payProd}`;
    const eff = typeof getExpenseMonthlyEffects === 'function'
      ? getExpenseMonthlyEffects(tx, monthEndIso)
      : { perfByYM: {}, billPerfByYM: {} };
    const pf = Number((eff.perfByYM || {})[curYM]) || 0;
    const bpf = Number((eff.billPerfByYM || {})[curYM]) || 0;
    if (pf) projPerfMap.set(pKey, (projPerfMap.get(pKey) || 0) + pf);
    if (bpf) projBillPerfMap.set(pKey, (projBillPerfMap.get(pKey) || 0) + bpf);
  });

  (state.paymentHierarchy || []).forEach(inst => {
    if (!inst) return;
    (inst.methods || []).forEach(meth => {
      if (!meth) return;
      const mName = String(meth.name || '');
      const isCardMethod = meth.isCredit || /카드/.test(mName);
      if (!isCardMethod) return;
      (meth.products || []).forEach(prod => {
        if (!prod || prod.isHidden) return;
        const prevUse = typeof getHistoryValue === 'function' ? Math.round(Number(getHistoryValue(prod, prevYMObj.y, prevYMObj.m)) || 0) : 0;
        const curUse = typeof getHistoryValue === 'function' ? Math.round(Number(getHistoryValue(prod, y, m)) || 0) : 0;
        const nextUse = typeof getHistoryValue === 'function' ? Math.round(Number(getHistoryValue(prod, nextYMObj.y, nextYMObj.m)) || 0) : 0;
        const curPerf = typeof getPerfValue === 'function' ? Math.round(Number(getPerfValue(prod, y, m)) || 0) : curUse;
        const prevPerf = typeof getPerfValue === 'function' ? Math.round(Number(getPerfValue(prod, prevYMObj.y, prevYMObj.m)) || 0) : prevUse;
        const pKey = `${inst.name}|${mName}|${prod.name}`;
        const isBillBasis = typeof isPrevBillPerfBasis === 'function' ? isPrevBillPerfBasis(prod) : (prod.perfBasis === 'cur_bill' || prod.perfBasis === 'prev_bill');
        const rawProjPerf = Math.round(isBillBasis ? (projBillPerfMap.get(pKey) || 0) : (projPerfMap.get(pKey) || 0));
        const projPerf = Math.max(curPerf, rawProjPerf);
        const projExtraPerf = Math.max(0, projPerf - curPerf);
        prevTotalUse += prevUse;
        curTotalUse += curUse;
        nextTotalUse += nextUse;

        const tiers = Array.isArray(prod.perfTiers) ? prod.perfTiers : [];
        const curEv = typeof evalPerfTiers === 'function' ? evalPerfTiers(curPerf, tiers) : { hasTiers: false, pct: 100, tagCls: 'none', shortTag: '실적무관' };
        const tierStatus = typeof resolveCardTierStatus === 'function' ? resolveCardTierStatus(prod, y, m) : { label: '실적무관', cardTotalLimit: 0 };

        // 당월 혜택 적용 내역 집계 (기준일 이하)
        const _msCutoffIso = typeof getActiveCutoffDateISO === 'function' ? getActiveCutoffDateISO() : `${y}-${pad2(m)}-31`;
        const benTxs = (state.expenseTransactions || []).filter(tx => {
          if (!tx || tx.isCancelled) return false;
          if (!(tx.date || '').startsWith(curYM) || (tx.date && tx.date > _msCutoffIso)) return false;
          return tx.payInst === inst.name && tx.payProd === prod.name && (Number(tx.benefit) || 0) > 0;
        });
        const totalBenefit = benTxs.reduce((s, t) => s + (Number(t.benefit) || 0), 0);
        const sortedTiers = tiers.slice().sort((a, b) => (Number(a.amount) || 0) - (Number(b.amount) || 0));
        const nextTierObj = sortedTiers.find(t => (Number(t.amount) || 0) > curPerf);
        const targetAmt = sortedTiers.length
          ? Number((nextTierObj ? nextTierObj.amount : sortedTiers[sortedTiers.length - 1].amount) || 0)
          : 0;

        if (curUse > 0 || prevUse > 0 || nextUse > 0 || curPerf > 0 || tiers.length > 0 || totalBenefit > 0) {
          cardRows.push({
            key: `${mName}|${inst.name}|${prod.name}`,
            payType: mName,
            instName: inst.name,
            prodName: prod.name,
            prevUse,
            curUse,
            nextUse,
            curPerf,
            projPerf,
            projExtraPerf,
            prevPerf,
            targetAmt,
            curEv,
            tierStatus,
            totalBenefit: Math.round(totalBenefit),
            benTxs
          });
        }
      });
    });
  });

  cardRows.sort((a, b) => (b.curUse - a.curUse) || (b.curPerf - a.curPerf) || (b.prevUse - a.prevUse));
  return {
    y, m,
    prevLabel: `${prevYMObj.m}월`,
    curLabel: `${m}월`,
    nextLabel: `${nextYMObj.m}월`,
    prevTotalUse,
    curTotalUse,
    nextTotalUse,
    cardRows
  };
}

function collectSimpleStockAccountsData() {
  const groups = (state.assetDetails || []).filter(g => g && (g.catId === 'ast_sec' || g.catId === 'ast_pen'));
  const acctMap = new Map();

  groups.forEach(g => {
    const isPen = g.catId === 'ast_pen';
    const meta = g.accountMeta || {};
    Object.entries(meta).forEach(([k, info]) => {
      if (!info) return;
      const parts = k.split('|');
      const inst = parts[0] || '';
      const acct = parts.slice(1).join('|') || k;
      if (g.catId === 'ast_sec' && (typeof isCmaSecuritiesAccount === 'function' ? isCmaSecuritiesAccount(acct, g.catId) : /CMA/i.test(acct))) return;
      const cash = Math.max(0, Math.round(Number(info.cash) || 0));
      const aKey = `${g.catId}|${inst}|${acct}`;
      if (!acctMap.has(aKey)) {
        acctMap.set(aKey, { key: aKey, catId: g.catId, isPen, inst, acct, cash: 0, evalSum: 0, costSum: 0, items: [] });
      }
      acctMap.get(aKey).cash += cash;
    });

    (g.items || []).forEach(it => {
      if (!it || it.isDisposed) return;
      const qty = Number(it.qty) || 0;
      if (!(qty > 0)) return;
      const avgP = Number(it.avgPrice) || 0;
      const curP = Number(it.curPrice) || Number(it.currentPrice) || avgP;
      const evalAmt = Math.round(Number(it.evalAmt) || (qty * curP));
      const costAmt = Math.round(qty * avgP);
      const profit = evalAmt - costAmt;
      const roiPct = costAmt > 0 ? (profit / costAmt) * 100 : 0;
      const inst = it.institution || '';
      const acct = it.account || '기본계좌';
      const aKey = `${g.catId}|${inst}|${acct}`;
      if (!acctMap.has(aKey)) {
        acctMap.set(aKey, { key: aKey, catId: g.catId, isPen, inst, acct, cash: 0, evalSum: 0, costSum: 0, items: [] });
      }
      const entry = acctMap.get(aKey);
      entry.evalSum += evalAmt;
      entry.costSum += costAmt;
      entry.items.push({
        name: it.name || it.ticker || '종목',
        qty,
        avgPrice: avgP,
        curPrice: curP,
        evalAmt,
        costAmt,
        profit,
        roiPct
      });
    });
  });

  const accounts = [...acctMap.values()]
    .filter(a => a.evalSum > 0 || a.cash > 0)
    .map(a => {
      a.items.sort((x, y) => y.evalAmt - x.evalAmt);
      const totalVal = a.evalSum + a.cash;
      const profit = a.evalSum - a.costSum;
      const roiPct = a.costSum > 0 ? (profit / a.costSum) * 100 : 0;
      return { ...a, totalVal, profit, roiPct };
    })
    .sort((a, b) => b.totalVal - a.totalVal);

  const grandTotal = accounts.reduce((s, a) => s + a.totalVal, 0);
  const grandEval = accounts.reduce((s, a) => s + a.evalSum, 0);
  const grandCost = accounts.reduce((s, a) => s + a.costSum, 0);
  const grandProfit = grandEval - grandCost;
  const grandRoiPct = grandCost > 0 ? (grandProfit / grandCost) * 100 : 0;

  return { accounts, grandTotal, grandEval, grandProfit, grandRoiPct };
}


function collectSimpleVoucherBalancesData() {
  if (typeof computePrepaidAssetAccountsAsOf !== 'function') {
    return { groups: [], totalBalance: 0, totalItems: 0 };
  }
  const cutoffIso = typeof getActiveCutoffDateISO === 'function' ? getActiveCutoffDateISO() : getTodayISO();
  const res = computePrepaidAssetAccountsAsOf(cutoffIso, null);
  if (!res || !res.rowsMap) return { groups: [], totalBalance: 0, totalItems: 0 };

  const grpMap = new Map();
  res.rowsMap.forEach(row => {
    if (!row || !(row.balance > 0)) return;
    const gName = row.group || '기타 상품권';
    if (!grpMap.has(gName)) {
      grpMap.set(gName, { group: gName, isPoint: !!row.isPoint, balance: 0, items: [] });
    }
    const grp = grpMap.get(gName);
    grp.balance += row.balance;
    grp.items.push({ item: row.item, balance: row.balance });
  });

  const groups = [...grpMap.values()]
    .map(g => {
      g.items.sort((a, b) => b.balance - a.balance);
      return g;
    })
    .sort((a, b) => (a.isPoint !== b.isPoint ? (a.isPoint ? 1 : -1) : b.balance - a.balance));

  const totalBalance = groups.reduce((s, g) => s + g.balance, 0);
  const totalItems = groups.reduce((s, g) => s + g.items.length, 0);
  return { groups, totalBalance, totalItems };
}

function renderSimpleHomeView() {
  const tabDash = document.getElementById('tab-dashboard');
  if (!tabDash) return;
  let el = document.getElementById('simpleHomeView');
  if (!el) {
    el = document.createElement('div');
    el.id = 'simpleHomeView';
    el.className = 'ms-wrap';
    tabDash.insertBefore(el, tabDash.firstChild);
  }
  if (!isMobileSimpleMode()) return;

  const y = Number(state.currentYear) || new Date().getFullYear();
  const m = Number(state.currentMonth) || (new Date().getMonth() + 1);
  const totInc = typeof getSectionTotal === 'function' ? Math.round(getSectionTotal('income', y, m)) : 0;
  const totExp = typeof getSectionTotal === 'function' ? Math.round(getSectionTotal('expense', y, m)) : 0;
  const remain = totInc - totExp;
  const totAst = typeof getSectionTotal === 'function' ? Math.round(getSectionTotal('asset', y, m)) : 0;
  const totDebt = typeof getSectionTotal === 'function' ? Math.round(getSectionTotal('debt', y, m)) : 0;
  const netWorth = totAst - totDebt;

  const cashCat = (state.categories && state.categories.asset || []).find(c => c && c.id === 'ast_cash');
  const cashVal = cashCat && typeof getCatValue === 'function' ? Math.round(Number(getCatValue(cashCat, y, m)) || 0) : 0;

  const cardData = collectSimpleCardPerfData();
  const activeCards = cardData.cardRows.filter(c => c.curUse > 0 || c.curPerf > 0 || c.curEv.hasTiers);
  const cardInstMap = new Map();
  activeCards.forEach(c => {
    const iName = c.instName || '기타 카드사';
    if (!cardInstMap.has(iName)) cardInstMap.set(iName, { instName: iName, curUseSum: 0, curPerfSum: 0, items: [] });
    const grp = cardInstMap.get(iName);
    grp.curUseSum += c.curUse;
    grp.curPerfSum += c.curPerf;
    grp.items.push(c);
  });
  const cardInstGroups = [...cardInstMap.values()].sort((a, b) => (b.curUseSum - a.curUseSum) || (b.curPerfSum - a.curPerfSum));

  const cardBarsHtml = cardInstGroups.length
    ? cardInstGroups.map(g => {
        const prodsHtml = g.items.map(c => {
          const pct = Math.min(100, Math.max(0, Number(c.curEv.pct) || 0));
          const projTotalPct = c.targetAmt > 0
            ? Math.min(100, Math.max(pct, (c.projPerf / c.targetAmt) * 100))
            : (c.projPerf > 0 ? 100 : pct);
          const extraPct = Math.max(0, projTotalPct - pct);
          const fillCol = c.curEv.tagCls === 'warn' ? 'var(--col-expense)' : (c.curEv.tagCls === 'ok' ? 'var(--col-income)' : 'var(--col-teal)');
          const remainTxt = c.curEv.hasTiers && c.targetAmt > c.curPerf
            ? `${fmtCompact(c.targetAmt - c.curPerf)} 남음`
            : c.curEv.shortTag;
          const projHint = c.projExtraPerf > 0
            ? ` <span style="color:#d97706; font-weight:700;">(+예상 ${fmtCompact(c.projExtraPerf)})</span>`
            : '';
          return `
            <div style="margin-bottom:7px;">
              <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; font-size:11.5px; margin-bottom:2px;">
                <strong style="color:var(--text); white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${msEsc(c.prodName)}</strong>
                <span style="font-size:10.5px; font-weight:800; color:${fillCol}; white-space:nowrap;">${msEsc(remainTxt)}</span>
              </div>
              <div style="display:flex; justify-content:space-between; align-items:center; font-size:10.5px; color:var(--text-muted); font-variant-numeric:tabular-nums; margin-bottom:3px;">
                <span>실적 <strong style="color:var(--text-sub);">${fmtCompact(c.curPerf)}</strong>${projHint} / 사용 <strong style="color:var(--text-sub);">${fmtCompact(c.curUse)}</strong></span>
                ${c.totalBenefit > 0 ? `<span style="color:var(--col-income); font-weight:700;">혜택 +${fmtCompact(c.totalBenefit)}</span>` : ''}
              </div>
              <div class="ms-prog-track"><div class="ms-prog-fill" style="width:${pct.toFixed(1)}%; background:${fillCol};"></div>${extraPct > 0.1 ? `<div class="ms-prog-fill-proj" style="width:${extraPct.toFixed(1)}%;" title="월말 예상 추가 실적 +${fmtNum(c.projExtraPerf)}원"></div>` : ''}</div>
            </div>
          `;
        }).join('');
        return `
          <div class="ms-issuer-group">
            <div class="ms-issuer-head">
              <span>💳 ${msEsc(g.instName)} <span style="font-size:10.5px; color:var(--text-muted); font-weight:700;">(${g.items.length})</span></span>
              <span style="font-size:11px; color:var(--text-sub); font-variant-numeric:tabular-nums;">사용 ${fmtCompact(g.curUseSum)}</span>
            </div>
            ${prodsHtml}
          </div>
        `;
      }).join('')
    : `<div style="font-size:11.5px; color:var(--text-muted);">이번 달 사용·실적 카드 내역이 없습니다.</div>`;

  el.innerHTML = `
    <div class="ms-card">
      <div class="ms-card-head">
        <span class="ms-card-title">📊 ${y}년 ${m}월 수지 현황</span>
        <button type="button" class="btn-mini accent" id="msQuickGoInputBtn">+ 바로 입력</button>
      </div>
      <div class="ms-kpi-3">
        <div class="ms-kpi-box">
          <div class="ms-kpi-lbl">수입</div>
          <div class="ms-kpi-val" style="color:var(--col-income);">${fmtCompact(totInc)}</div>
        </div>
        <div class="ms-kpi-box">
          <div class="ms-kpi-lbl">지출</div>
          <div class="ms-kpi-val" style="color:var(--col-expense);">${fmtCompact(totExp)}</div>
        </div>
        <div class="ms-kpi-box">
          <div class="ms-kpi-lbl">잔여</div>
          <div class="ms-kpi-val" style="color:${remain >= 0 ? 'var(--col-asset)' : 'var(--col-expense)'};">${remain >= 0 ? '+' : ''}${fmtCompact(remain)}</div>
        </div>
      </div>
    </div>

    <div class="ms-card">
      <div class="ms-card-head">
        <span class="ms-card-title">🏦 자산 · 유동성 요약</span>
        <button type="button" class="btn-mini" id="msGoAcctBtn">계좌 상세 ▸</button>
      </div>
      <div class="ms-kpi-2">
        <div class="ms-kpi-box">
          <div class="ms-kpi-lbl">총 순자산</div>
          <div class="ms-kpi-val" style="color:var(--col-asset);">${fmtCompact(netWorth)}</div>
        </div>
        <div class="ms-kpi-box">
          <div class="ms-kpi-lbl">유동성 (입출금·CMA)</div>
          <div class="ms-kpi-val" style="color:var(--col-teal);">${fmtCompact(cashVal)}</div>
        </div>
      </div>
    </div>

    <div class="ms-card">
      <div class="ms-card-head">
        <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
          <span class="ms-card-title">💳 이번 달 카드 실적 요약</span>
          <span class="ms-perf-legend"><span><i class="ms-perf-legend-dot" style="background:var(--col-income);"></i>실적</span><span><i class="ms-perf-legend-dot" style="background:#f59e0b;"></i>월말예상</span></span>
        </div>
        <button type="button" class="btn-mini" id="msGoCardBtn">전체·혜택 ▸</button>
      </div>
      ${cardBarsHtml}
    </div>
  `;

  const goIn = el.querySelector('#msQuickGoInputBtn');
  if (goIn) goIn.addEventListener('click', () => document.querySelector('.nav-btn[data-tab="input"]')?.click());
  const goAc = el.querySelector('#msGoAcctBtn');
  if (goAc) goAc.addEventListener('click', () => document.querySelector('.nav-btn[data-tab="invest"]')?.click());
  const goCd = el.querySelector('#msGoCardBtn');
  if (goCd) goCd.addEventListener('click', () => document.querySelector('.nav-btn[data-tab="invest"]')?.click());
}

function renderSimpleAcctCardView() {
  const tabInv = document.getElementById('tab-invest');
  if (!tabInv) return;
  let el = document.getElementById('simpleAcctCardView');
  if (!el) {
    el = document.createElement('div');
    el.id = 'simpleAcctCardView';
    el.className = 'ms-wrap';
    tabInv.insertBefore(el, tabInv.firstChild);
  }
  if (!isMobileSimpleMode()) return;

  const cardData = collectSimpleCardPerfData();
  const stockData = collectSimpleStockAccountsData();
  const voucherData = collectSimpleVoucherBalancesData();

  const cardsHtml = cardData.cardRows.length
    ? cardData.cardRows.map(c => {
        const isOpen = _msExpandedCardKeys.has(c.key);
        const pct = Math.min(100, Math.max(0, Number(c.curEv.pct) || 0));
        const projTotalPct = c.targetAmt > 0
          ? Math.min(100, Math.max(pct, (c.projPerf / c.targetAmt) * 100))
          : (c.projPerf > 0 ? 100 : pct);
        const extraPct = Math.max(0, projTotalPct - pct);
        const fillCol = c.curEv.tagCls === 'warn' ? 'var(--col-expense)' : (c.curEv.tagCls === 'ok' ? 'var(--col-income)' : 'var(--col-teal)');
        const limitTxt = c.tierStatus.cardTotalLimit > 0
          ? `월 통합한도 ${fmtCompact(c.tierStatus.cardTotalLimit)} (잔여 ${fmtCompact(Math.max(0, c.tierStatus.cardTotalLimit - c.totalBenefit))})`
          : '통합한도 제한 없음 / 개별규칙';
        const benListHtml = c.benTxs.length
          ? c.benTxs.slice(0, 12).map(tx => {
              const subCat = tx.cat3 || tx.cat2 || tx.cat1 || '';
              const badgeBg = typeof getExpenseCatBadgeColor === 'function' ? getExpenseCatBadgeColor(tx.cat1) : 'var(--col-teal)';
              const subBadgeHtml = subCat
                ? `<span style="display:inline-block; padding:1px 6px; border-radius:999px; font-size:10px; font-weight:800; color:#fff; background:${badgeBg}; margin-right:5px; vertical-align:1px;">${msEsc(subCat)}</span>`
                : '';
              const memoTxt = tx.memo || tx.cat3 || tx.cat2 || tx.cat1 || '';
              return `
              <div class="ms-stock-row">
                <div style="min-width:0; flex:1;">
                  <div style="font-weight:700; color:var(--text); white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${subBadgeHtml}${msEsc(memoTxt)}</div>
                  <div style="font-size:10px; color:var(--text-muted);">${msEsc(tx.date)} · 결제 ${fmtNum(tx.netAmount)}원</div>
                </div>
                <strong style="color:var(--col-income); white-space:nowrap;">+${fmtNum(tx.benefit)}원</strong>
              </div>
            `;
            }).join('')
          : `<div style="color:var(--text-muted); font-size:11px; padding:4px 0;">이번 달 적용된 카드 혜택 내역이 없습니다.</div>`;

        return `
          <div class="ms-drill-item">
            <button type="button" class="ms-drill-head" data-ms-toggle-card="${msEsc(c.key)}">
              <div style="display:flex; justify-content:space-between; align-items:center; width:100%; gap:6px;">
                <span style="font-size:12.5px; font-weight:900;">${msEsc(c.instName)} ${msEsc(c.prodName)} <span style="font-size:10px; color:var(--text-muted); font-weight:700;">${isOpen ? '▾' : '▸'}</span></span>
                <span style="font-size:11px; font-weight:800; color:${fillCol};">${msEsc(c.curEv.shortTag)}</span>
              </div>
              <div style="display:flex; justify-content:space-between; align-items:center; width:100%; font-size:11.5px; font-variant-numeric:tabular-nums;">
                <span>실적 <strong>${fmtNum(c.curPerf)}원</strong>${c.projExtraPerf > 0 ? ` <span style="color:#d97706; font-weight:700;">(+예상 ${fmtCompact(c.projExtraPerf)})</span>` : ''} / 사용 <strong>${fmtNum(c.curUse)}원</strong></span>
                <span style="color:var(--col-income); font-weight:800;">혜택 +${fmtCompact(c.totalBenefit)}</span>
              </div>
              <div class="ms-prog-track" style="width:100%;"><div class="ms-prog-fill" style="width:${pct.toFixed(1)}%; background:${fillCol};"></div>${extraPct > 0.1 ? `<div class="ms-prog-fill-proj" style="width:${extraPct.toFixed(1)}%;" title="월말 예상 추가 실적 +${fmtNum(c.projExtraPerf)}원"></div>` : ''}</div>
            </button>
            ${isOpen ? `
              <div class="ms-drill-body">
                <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px; font-size:11px; color:var(--text-sub); font-weight:700;">
                  <span>적용 등급: ${msEsc(c.tierStatus.label)}</span>
                  <span>${msEsc(limitTxt)}</span>
                </div>
                ${benListHtml}
              </div>
            ` : ''}
          </div>
        `;
      }).join('')
    : `<div style="font-size:12px; color:var(--text-muted); text-align:center; padding:12px 0;">표시할 카드 실적 데이터가 없습니다.</div>`;

  // 금융사별 그룹핑 (금융사 펼침 → 계좌목록 → 계좌 터치 시 보유종목 모달)
  _msLastStockAccountsByKey = new Map();
  const instMap = new Map();
  stockData.accounts.forEach(a => {
    _msLastStockAccountsByKey.set(a.key, a);
    const iName = a.inst || '기타 금융사';
    if (!instMap.has(iName)) {
      instMap.set(iName, { instName: iName, totalVal: 0, evalSum: 0, costSum: 0, cashSum: 0, accounts: [] });
    }
    const grp = instMap.get(iName);
    grp.totalVal += a.totalVal;
    grp.evalSum += a.evalSum;
    grp.costSum += a.costSum;
    grp.cashSum += a.cash;
    grp.accounts.push(a);
  });
  const instGroups = [...instMap.values()].sort((a, b) => b.totalVal - a.totalVal);

  const acctsHtml = instGroups.length
    ? instGroups.map(g => {
        const isOpen = _msExpandedInstKeys.has(g.instName);
        const gProfit = g.evalSum - g.costSum;
        const gRoi = g.costSum > 0 ? (gProfit / g.costSum) * 100 : 0;
        const gCol = gProfit >= 0 ? 'var(--col-income)' : 'var(--col-expense)';
        const acctRowsHtml = g.accounts.map(a => {
          const aCol = a.profit >= 0 ? 'var(--col-income)' : 'var(--col-expense)';
          return `
            <button type="button" class="ms-acct-link-btn" data-ms-open-acct-modal="${msEsc(a.key)}">
              <div style="min-width:0; flex:1;">
                <div style="font-size:12px; font-weight:800; color:var(--text);">${msEsc(a.acct)} <span style="font-size:10px; color:var(--text-muted); font-weight:700;">(${a.items.length}종목 ▸)</span></div>
                <div style="font-size:10.5px; color:var(--text-muted);">${a.isPen ? '연금계좌' : '증권계좌'}${a.cash > 0 ? ` · 예수금 ${fmtCompact(a.cash)}` : ''}</div>
              </div>
              <div style="text-align:right; font-variant-numeric:tabular-nums; white-space:nowrap;">
                <div style="font-size:12.5px; font-weight:900; color:var(--col-asset);">${fmtCompact(a.totalVal)}</div>
                <div style="font-size:10.5px; font-weight:800; color:${aCol};">${a.profit >= 0 ? '+' : ''}${fmtCompact(a.profit)} (${a.roiPct >= 0 ? '+' : ''}${a.roiPct.toFixed(1)}%)</div>
              </div>
            </button>
          `;
        }).join('');

        return `
          <div class="ms-drill-item">
            <button type="button" class="ms-drill-head" data-ms-toggle-inst="${msEsc(g.instName)}">
              <div style="display:flex; justify-content:space-between; align-items:center; width:100%; gap:6px;">
                <span style="font-size:13px; font-weight:900;">🏛 ${msEsc(g.instName)} <span style="font-size:10.5px; color:var(--text-muted); font-weight:700;">(${g.accounts.length}계좌 ${isOpen ? '▾' : '▸'})</span></span>
                <strong style="font-size:13.5px; color:var(--col-asset); font-variant-numeric:tabular-nums;">${fmtCompact(g.totalVal)}</strong>
              </div>
              <div style="display:flex; justify-content:space-between; align-items:center; width:100%; font-size:11px; color:var(--text-muted); font-variant-numeric:tabular-nums;">
                <span>${g.cashSum > 0 ? `예수금 합계 ${fmtCompact(g.cashSum)}` : '계좌 펼치기'}</span>
                <span style="color:${gCol}; font-weight:800;">${gProfit >= 0 ? '+' : ''}${fmtCompact(gProfit)} (${gRoi >= 0 ? '+' : ''}${gRoi.toFixed(1)}%)</span>
              </div>
            </button>
            ${isOpen ? `<div class="ms-drill-body">${acctRowsHtml}</div>` : ''}
          </div>
        `;
      }).join('')
    : `<div style="font-size:12px; color:var(--text-muted); text-align:center; padding:12px 0;">보유 중인 주식·연금 계좌가 없습니다.</div>`;

  const vouchersHtml = voucherData.groups.length
    ? voucherData.groups.map(g => {
        const isOpen = _msExpandedVoucherGroups.has(g.group);
        const rowsHtml = g.items.map(it => `
          <div class="ms-stock-row">
            <span style="font-size:12px; font-weight:700; color:var(--text); min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${msEsc(it.item)}</span>
            <strong style="font-size:12px; color:var(--col-teal); font-variant-numeric:tabular-nums; white-space:nowrap;">${fmtNum(it.balance)}원</strong>
          </div>
        `).join('');
        return `
          <div class="ms-drill-item">
            <button type="button" class="ms-drill-head" data-ms-toggle-voucher="${msEsc(g.group)}">
              <div style="display:flex; justify-content:space-between; align-items:center; width:100%; gap:6px;">
                <span style="font-size:12.5px; font-weight:900;">${g.isPoint ? '🪙' : '🎫'} ${msEsc(g.group)} <span style="font-size:10.5px; color:var(--text-muted); font-weight:700;">(${g.items.length}종 ${isOpen ? '▾' : '▸'})</span></span>
                <strong style="font-size:13px; color:var(--col-teal); font-variant-numeric:tabular-nums;">${fmtNum(g.balance)}원</strong>
              </div>
            </button>
            ${isOpen ? `<div class="ms-drill-body">${rowsHtml}</div>` : ''}
          </div>
        `;
      }).join('')
    : `<div style="font-size:12px; color:var(--text-muted); text-align:center; padding:10px 0;">남아있는 상품권 · 선불 잔액이 없습니다.</div>`;

  const gRoiCol = stockData.grandProfit >= 0 ? 'var(--col-income)' : 'var(--col-expense)';
  el.innerHTML = `
    <div class="ms-card">
      <div class="ms-card-head">
        <span class="ms-card-title">💳 카드 실적 · 혜택 현황</span>
        <span style="font-size:10.5px; color:var(--text-muted); font-weight:700;">상품명 터치 시 혜택 펼침</span>
      </div>
      <div class="ms-kpi-3" style="margin-bottom:10px;">
        <div class="ms-kpi-box">
          <div class="ms-kpi-lbl">전월 (${cardData.prevLabel})</div>
          <div class="ms-kpi-val" style="color:var(--text-sub);">${fmtCompact(cardData.prevTotalUse)}</div>
        </div>
        <div class="ms-kpi-box">
          <div class="ms-kpi-lbl">금월 (${cardData.curLabel})</div>
          <div class="ms-kpi-val" style="color:var(--col-expense);">${fmtCompact(cardData.curTotalUse)}</div>
        </div>
        <div class="ms-kpi-box">
          <div class="ms-kpi-lbl">익월 (${cardData.nextLabel})</div>
          <div class="ms-kpi-val" style="color:var(--col-asset);">${fmtCompact(cardData.nextTotalUse)}</div>
        </div>
      </div>
      ${cardsHtml}
    </div>

    <div class="ms-card">
      <div class="ms-card-head">
        <span class="ms-card-title">📈 주식 · 연금 계좌 현황</span>
        <span style="font-size:11px; font-weight:800; color:${gRoiCol};">${fmtCompact(stockData.grandTotal)} (${stockData.grandRoiPct >= 0 ? '+' : ''}${stockData.grandRoiPct.toFixed(1)}%)</span>
      </div>
      ${acctsHtml}
    </div>

    <div class="ms-card">
      <div class="ms-card-head">
        <span class="ms-card-title">🎫 기타자산 · 상품권 / 선불 잔액</span>
        <span style="font-size:11.5px; font-weight:900; color:var(--col-teal); font-variant-numeric:tabular-nums;">${fmtCompact(voucherData.totalBalance)}</span>
      </div>
      ${vouchersHtml}
    </div>
  `;

  el.querySelectorAll('[data-ms-toggle-card]').forEach(btn => {
    btn.addEventListener('click', () => {
      const k = btn.dataset.msToggleCard;
      if (_msExpandedCardKeys.has(k)) _msExpandedCardKeys.delete(k);
      else _msExpandedCardKeys.add(k);
      renderSimpleAcctCardView();
    });
  });
  el.querySelectorAll('[data-ms-toggle-inst]').forEach(btn => {
    btn.addEventListener('click', () => {
      const k = btn.dataset.msToggleInst;
      if (_msExpandedInstKeys.has(k)) _msExpandedInstKeys.delete(k);
      else _msExpandedInstKeys.add(k);
      renderSimpleAcctCardView();
    });
  });
  el.querySelectorAll('[data-ms-open-acct-modal]').forEach(btn => {
    btn.addEventListener('click', () => openSimpleAccountHoldingsModal(btn.dataset.msOpenAcctModal));
  });
  el.querySelectorAll('[data-ms-toggle-voucher]').forEach(btn => {
    btn.addEventListener('click', () => {
      const g = btn.dataset.msToggleVoucher;
      if (_msExpandedVoucherGroups.has(g)) _msExpandedVoucherGroups.delete(g);
      else _msExpandedVoucherGroups.add(g);
      renderSimpleAcctCardView();
    });
  });
}

function renderMobileSimpleViews() {
  renderScreenModeSettingsCard();
  if (!isMobileSimpleMode()) return;
  renderSimpleHomeView();
  renderSimpleAcctCardView();
}

function applyScreenModeUI(shouldRerender = false) {
  const isSimple = isMobileSimpleMode();
  document.body.classList.toggle('mobile-simple-mode', isSimple);
  syncNavLabelsForScreenMode(isSimple);
  syncHeaderModePill(isSimple);
  renderScreenModeSettingsCard();
  if (isSimple) {
    renderSimpleHomeView();
    renderSimpleAcctCardView();
  }
  if (shouldRerender && typeof renderExpRecentLogs === 'function') {
    renderExpRecentLogs();
  }
}

function initMobileSimpleModeOnBoot() {
  applyScreenModeUI(false);

  // 심플 모드에서 '현금흐름'(data-tab="expense") 클릭 시 현금흐름 캘린더 자동 활성화
  const expNavBtn = document.querySelector('.bottom-nav .nav-btn[data-tab="expense"]');
  if (expNavBtn && !expNavBtn._msCashflowBound) {
    expNavBtn._msCashflowBound = true;
    expNavBtn.addEventListener('click', () => {
      if (!isMobileSimpleMode()) return;
      if (typeof activeAnalysisSubTab !== 'undefined') activeAnalysisSubTab = 'cashflow';
      if (typeof renderCashflowCalendarTab === 'function') renderCashflowCalendarTab();
    });
  }

  // 최초 부팅 시 스마트폰 심플 모드면 첫 화면을 '입력' 탭으로 자동 진입
  if (!_msBooted) {
    _msBooted = true;
    if (isMobileSimpleMode()) {
      const inputBtn = document.querySelector('.bottom-nav .nav-btn[data-tab="input"]');
      if (inputBtn) inputBtn.click();
    }
    window.addEventListener('resize', () => {
      if (getScreenModePref() === 'auto') applyScreenModeUI(false);
    });
    window.addEventListener('orientationchange', () => {
      if (getScreenModePref() === 'auto') setTimeout(() => applyScreenModeUI(false), 180);
    });
  }
}


function openSimpleAccountHoldingsModal(acctKey) {
  const acct = _msLastStockAccountsByKey.get(acctKey);
  if (!acct) return;
  let overlay = document.getElementById('msAccountDetailModal');
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.id = 'msAccountDetailModal';
    overlay.className = 'modal-backdrop';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.style.zIndex = '390';
    overlay.innerHTML = `
      <div class="modal-window detail-modal" style="max-width:520px; width:94%;">
        <div class="modal-header">
          <div class="modal-title-wrap">
            <span id="msAcctModalTag" class="modal-tag">계좌 상세</span>
            <span id="msAcctModalTitle" class="modal-title">보유 종목</span>
          </div>
          <button type="button" class="modal-close" id="closeMsAcctModal" aria-label="닫기">&times;</button>
        </div>
        <div class="modal-body" id="msAcctModalBody" style="max-height:74vh; overflow-y:auto;"></div>
      </div>
    `;
    document.body.appendChild(overlay);
    overlay.querySelector('#closeMsAcctModal').addEventListener('click', () => overlay.classList.remove('open'));
    overlay.addEventListener('click', e => { if (e.target === overlay) overlay.classList.remove('open'); });
  }
  const tagEl = document.getElementById('msAcctModalTag');
  const titleEl = document.getElementById('msAcctModalTitle');
  const bodyEl = document.getElementById('msAcctModalBody');
  if (tagEl) tagEl.textContent = acct.isPen ? '연금계좌' : '증권계좌';
  if (titleEl) titleEl.textContent = `${acct.inst} ${acct.acct}`;
  const roiCol = acct.profit >= 0 ? 'var(--col-income)' : 'var(--col-expense)';
  const itemsHtml = acct.items.length
    ? acct.items.map(it => {
        const iCol = it.profit >= 0 ? 'var(--col-income)' : 'var(--col-expense)';
        return `
          <div class="ms-stock-row">
            <div style="min-width:0; flex:1;">
              <div style="font-size:12.5px; font-weight:800; color:var(--text);">${msEsc(it.name)}</div>
              <div style="font-size:11px; color:var(--text-muted); font-variant-numeric:tabular-nums;">
                수량 ${fmtNum(it.qty)}주 · 평단 ${fmtNum(Math.round(it.avgPrice))} → 현재가 ${fmtNum(Math.round(it.curPrice))}
              </div>
            </div>
            <div style="text-align:right; font-variant-numeric:tabular-nums; white-space:nowrap;">
              <div style="font-size:12.5px; font-weight:900; color:var(--text);">${fmtNum(it.evalAmt)}원</div>
              <div style="font-size:11px; font-weight:800; color:${iCol};">${it.profit >= 0 ? '+' : ''}${fmtCompact(it.profit)} (${it.roiPct >= 0 ? '+' : ''}${it.roiPct.toFixed(1)}%)</div>
            </div>
          </div>
        `;
      }).join('')
    : `<div style="padding:14px 0; text-align:center; color:var(--text-muted); font-size:12px;">보유 종목이 없습니다.</div>`;

  if (bodyEl) {
    bodyEl.innerHTML = `
      <div class="ms-kpi-2" style="margin-bottom:10px;">
        <div class="ms-kpi-box">
          <div class="ms-kpi-lbl">총 평가액 (예수금 포함)</div>
          <div class="ms-kpi-val" style="color:var(--col-asset);">${fmtNum(acct.totalVal)}원</div>
        </div>
        <div class="ms-kpi-box">
          <div class="ms-kpi-lbl">평가손익 (수익률)</div>
          <div class="ms-kpi-val" style="color:${roiCol};">${acct.profit >= 0 ? '+' : ''}${fmtCompact(acct.profit)} (${acct.roiPct >= 0 ? '+' : ''}${acct.roiPct.toFixed(1)}%)</div>
        </div>
      </div>
      ${acct.cash > 0 ? `<div style="font-size:11.5px; color:var(--text-sub); margin-bottom:8px; padding:6px 9px; background:var(--surface-2); border-radius:8px; font-weight:700;">예수금: ${fmtNum(acct.cash)}원</div>` : ''}
      <div>${itemsHtml}</div>
    `;
  }
  overlay.classList.add('open');
}
