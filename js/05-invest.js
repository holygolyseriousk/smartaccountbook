/* js/05-invest.js — 투자분석 (도넛·3개월 추이 차트, 자산군 카드, 자산 상세 모달) */

/* ================= 3. INVEST ANALYSIS ================= */
const FALLBACK_COLORS = ['#2563eb', '#16a34a', '#7c3aed', '#d97706', '#0d9488', '#e11d48', '#475569'];
let dragAssetIdx = null;

function buildDonutPieSVG(slices, totalVal) {
  const size = 146, cx = 73, cy = 73, r = 53, strokeW = 24, circ = 2 * Math.PI * r;
  let offset = 0;
  const segments = slices.map(s => {
    const pct = totalVal > 0 ? s.value / totalVal : 0;
    const dash = pct * circ;
    const seg = `<circle cx="${cx}" cy="${cy}" r="${r}" fill="transparent" stroke="${s.color}" stroke-width="${strokeW}" stroke-dasharray="${dash.toFixed(2)} ${(circ - dash).toFixed(2)}" stroke-dashoffset="${(-offset).toFixed(2)}" transform="rotate(-90 ${cx} ${cy})" style="cursor:pointer;" data-open-asset="${s.id}"><title>${s.name}: ${fmtNum(s.value)}원 (${(pct * 100).toFixed(1)}%)</title></circle>`;
    offset += dash;
    return seg;
  }).join('');

  return `
    <svg viewBox="0 0 ${size} ${size}" width="100%" height="100%" style="display:block;">
      <circle cx="${cx}" cy="${cy}" r="${r}" fill="transparent" stroke="var(--surface-3)" stroke-width="${strokeW}"/>
      ${segments}
      <text x="${cx}" y="${cy - 4}" text-anchor="middle" font-size="10" font-weight="700" fill="var(--text-muted)">총자산</text>
      <text x="${cx}" y="${cy + 13}" text-anchor="middle" font-size="13" font-weight="900" fill="var(--text)">${fmtCompact(totalVal)}</text>
    </svg>
  `;
}

function build3MonthAssetChartSVG(series) {
  const W = 310, H = 152, padL = 26, padR = 26, padT = 22, padB = 34;
  const plotW = W - padL - padR, plotH = H - padT - padB;
  const allVals = series.flatMap(s => [s.asset, s.net]);
  const minV = Math.min(...allVals), maxV = Math.max(...allVals);
  const allZero = minV === 0 && maxV === 0;
  const span = maxV - minV || Math.max(maxV * 0.2, 1);
  const yMin = Math.max(0, minV - span * 0.25), yMax = maxV + span * 0.22;
  const mapY = allZero
    ? () => padT + plotH * 0.56
    : (v => padT + plotH - ((v - yMin) / (yMax - yMin || 1)) * plotH);
  const mapX = i => padL + (plotW / Math.max(1, series.length - 1)) * i;

  const assetPts = series.map((s, i) => ({ x: mapX(i), y: mapY(s.asset), val: s.asset, label: s.label }));
  const netPts   = series.map((s, i) => ({ x: mapX(i), y: mapY(s.net),   val: s.net,   label: s.label }));
  const aPath = assetPts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
  const nPath = netPts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');

  const grid = [0, 0.5, 1].map(r => `<line x1="${padL}" y1="${(padT + plotH * r).toFixed(1)}" x2="${W - padR}" y2="${(padT + plotH * r).toFixed(1)}" stroke="var(--border)" stroke-dasharray="3 3" stroke-width="1"/>`).join('');
  const maxBottomLblY = H - 22; // X축 월 라벨(H - 6)과 최소 16px 간격 확보
  const minTopLblY = 11;
  const renderPts = (pts, color, dy, isBottom) => pts.map((p, i) => {
    const rawY = p.y + dy;
    const clampedY = isBottom ? Math.min(maxBottomLblY, rawY) : Math.max(minTopLblY, rawY);
    return `
    <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${i === pts.length - 1 ? 4.5 : 3.5}" fill="var(--surface)" stroke="${color}" stroke-width="2.5"/>
    <text x="${p.x.toFixed(1)}" y="${clampedY.toFixed(1)}" text-anchor="middle" font-size="10" font-weight="${i === pts.length - 1 ? '800' : '700'}" fill="${color}">${fmtCompact(p.val)}</text>
  `;
  }).join('');
  const xLabels = assetPts.map((p, i) => `<text x="${p.x.toFixed(1)}" y="${H - 6}" text-anchor="middle" font-size="11" font-weight="${i === assetPts.length - 1 ? '800' : '600'}" fill="${i === assetPts.length - 1 ? 'var(--text)' : 'var(--text-muted)'}">${p.label}</text>`).join('');

  return `<svg viewBox="0 0 ${W} ${H}" width="100%" height="auto" style="display:block; overflow:visible;">${grid}<path d="${aPath}" fill="none" stroke="var(--col-asset)" stroke-width="2.5"/><path d="${nPath}" fill="none" stroke="var(--col-income)" stroke-width="2.5"/>${renderPts(assetPts, 'var(--col-asset)', -10, false)}${renderPts(netPts, 'var(--col-income)', 16, true)}${xLabels}</svg>`;
}

function fmtManwon(val, withUnit = true) {
  const n = Math.round(Number(val) || 0);
  const man = n / 10000;
  const str = Number(man.toFixed(4)).toLocaleString('ko-KR', { maximumFractionDigits: 4 });
  return withUnit ? `${str}만원` : str;
}

function getPensionYtdDepositBreakdown(instName, acctName) {
  const curY = Number(state.currentYear) || new Date().getFullYear();
  const yStartIso = `${curY}-01-01`;
  const cutoffIso = typeof getActiveCutoffDateISO === 'function'
    ? getActiveCutoffDateISO()
    : `${curY}-${pad2(state.currentMonth || 12)}-${pad2(typeof daysInMonth === 'function' ? daysInMonth(curY, state.currentMonth || 12) : 31)}`;
  let grossDeposit = 0;
  let withdraw = 0;
  let depositCount = 0;
  (state.secTransactions || []).forEach(tx => {
    if (!tx || tx.institution !== instName || tx.account !== acctName) return;
    if (tx.txType !== 'deposit' && tx.txType !== 'withdraw') return;
    const dt = String(tx.date || '').trim();
    if (!dt || dt < yStartIso || dt > cutoffIso) return;
    const amt = Number(tx.amount) || 0;
    if (!(amt > 0)) return;
    if (tx.txType === 'deposit') {
      grossDeposit += amt;
      depositCount += 1;
    } else if (!(typeof isPensionPayoutTx === 'function' && isPensionPayoutTx(tx))) {
      withdraw += amt;
    }
  });
  return {
    year: curY,
    startIso: yStartIso,
    cutoffIso,
    grossDeposit: Math.round(grossDeposit),
    withdraw: Math.round(withdraw),
    netDeposit: Math.max(0, Math.round(grossDeposit - withdraw)),
    depositCount
  };
}

function calcPensionTaxSummary(group) {
  const metaMap = (group && group.accountMeta) || {};
  let totalTaxLimit = 9000000, totalYtd = 0, savYtd = 0, irpYtd = 0;
  Object.entries(metaMap).forEach(([k, info]) => {
    if (info && info.includeTaxCredit === false) return;
    const ytd = Number(info.ytdDeposit) || 0;
    totalYtd += ytd;
    if (k.includes('연금저축')) savYtd += ytd;
    else if (k.includes('IRP')) irpYtd += ytd;
  });
  return { totalTaxLimit, totalYtd, savYtd, irpYtd, savRem: Math.max(0, 6000000 - savYtd), totalRem: Math.max(0, totalTaxLimit - totalYtd) };
}

function pnlToneClass(val) {
  const n = Number(val) || 0;
  if (n > 0) return 'pnl-pos';
  if (n < 0) return 'pnl-neg';
  return 'pnl-zero';
}

function formatPnlBadgeHtml(gain, rate, showRate = true) {
  const g = Number(gain) || 0;
  const r = Number(rate) || 0;
  const cls = pnlToneClass(g);
  const sgn = g > 0 ? '+' : (g < 0 ? '-' : '');
  const amtTxt = `${sgn}${fmtCompact(Math.abs(g))}원`;
  if (!showRate) return `<span class="${cls}">${amtTxt}</span>`;
  return `<span class="${cls}">${amtTxt} (${sgn}${Math.abs(r).toFixed(2)}%)</span>`;
}

function summarizeAssetGroup(cat, group, totalAsset, y, m, prev) {
  const curVal = getCatValue(cat, y, m), prevVal = getCatValue(cat, prev.y, prev.m);
  const delta = formatDelta(curVal, prevVal);
  if (!group) return { countText: '요약', profitHtml: `<span class="${delta.cls}">${delta.amountText} ${delta.pctText}</span>`, tags: [], taxChip: '', subNote: '상세내역 미등록' };

  const items = group.items || [];
  if (group.type === 'realestate') {
    const curCutoff = ymKey(y, m);
    const actRe = items.filter(it => !it.isDisposed && (!it.acqDate || it.acqDate.slice(0, 7) <= curCutoff));
    const dispRe = items.filter(it => it.isDisposed);
    const buySum = actRe.reduce((s, it) => s + (Number(it.buyPrice) || 0), 0);
    const valSum = actRe.reduce((s, it) => s + (Number(it.currentValue) || 0), 0);
    const depSum = actRe.reduce((s, it) => s + (Number(it.deposit) || 0), 0);
    const dispBuySum = dispRe.reduce((s, it) => s + (Number(it.buyPrice) || 0), 0);
    const dispRealized = dispRe.reduce((s, it) => s + (Number(it.realizedGain) || 0), 0);
    const gain = (valSum - buySum) + dispRealized;
    const totalBuyDenom = buySum + dispBuySum;
    const rate = totalBuyDenom > 0 ? (gain / totalBuyDenom) * 100 : 0;
    return { countText: `${actRe.length}건`, profitHtml: formatPnlBadgeHtml(gain, rate, true), tags: [`보증금 ${fmtCompact(depSum)}`], taxChip: '', subNote: '' };
  }
  if (group.type === 'deposit' || group.type === 'cash') {
    const balSum = items.reduce((s, it) => s + (Number(it.balance) || 0), 0);
    const weightedRate = balSum > 0 ? items.reduce((s, it) => s + (Number(it.balance) || 0) * (Number(it.rate) || 0), 0) / balSum : 0;
    return { countText: `${items.length}개 상품`, profitHtml: `<span style="color:var(--col-income);">평균 연 ${weightedRate.toFixed(2)}%</span>`, tags: [...new Set(items.map(it => it.institution || it.bank))].slice(0, 3), taxChip: '', subNote: '' };
  }
  const costSum = Math.round(items.reduce((s, it) => s + (Number(it.qty) || 0) * (Number(it.avgPrice) || 0), 0));
  const evalSum = Math.round(items.reduce((s, it) => s + (Number(it.qty) || 0) * (Number(it.curPrice) || 0), 0));
  const cashSum = Object.entries(group.accountMeta || {}).reduce((s, [k, m]) => {
    const acctName = k.includes('|') ? k.split('|').slice(1).join('|') : k;
    if (group.catId === 'ast_sec' && (typeof isCmaSecuritiesAccount === 'function' ? isCmaSecuritiesAccount(acctName, group.catId) : /CMA/i.test(acctName))) return s;
    return s + (Number(m && m.cash) || 0);
  }, 0);
  const gain = evalSum - costSum, rate = costSum > 0 ? (gain / costSum) * 100 : 0;
  const tags = [...new Set(items.flatMap(it => it.tags || []))].slice(0, 2);
  let taxChip = '';
  if (group.type === 'pension') {
    taxChip = `세액공제 잔여 ${fmtManwon(calcPensionTaxSummary(group).totalRem)}`;
    if ((Number(group.nationalPensionTotal) || 0) > 0) {
      tags.unshift(`국민연금 ${fmtCompact(group.nationalPensionTotal)}`);
    }
  }
  else if (cashSum > 0) tags.unshift(`예수금 ${fmtCompact(cashSum)}`);
  if (group.type === 'etc') {
    const ppTs = group.prepaidTotalStats || {};
    const ppItems = (group.prepaidItems || []).filter(p => p.balance > 0);
    const fxTs = group.fxTotalStats || {};
    const fxActive = (group.fxItems || []).filter(f => (Number(f.evalKrw) || 0) > 0);
    const fxEval = Number(fxTs.evalKrw) || 0;
    const fxUnGain = Number(fxTs.unrealizedGain) || 0;
    const fxCost = Number(fxTs.costKrw) || 0;
    const vBal = Number(ppTs.voucherBalance) || 0;
    const pBal = Number(ppTs.pointBalance) || 0;
    const nGain = Number(ppTs.netVoucherGain) || 0;
    const milTs = group.mileageTotalStats || {};
    const milTotalM = Number(milTs.totalMiles) || 0;
    const milEval = Number(milTs.totalEvalKrw) || 0;
    const milSoonM = Number(milTs.totalExpiringSoonMiles) || 0;
    const milActive = (group.mileageItems || []).filter(m => (Number(m.validMiles) || 0) > 0);
    const recActive = (group.receivableItems || []).filter(r => !r.isDisposed && (Number(r.balance) || 0) > 0);
    const recTotal = Math.round(Number(group.receivableTotal) || 0);
    if (milTotalM > 0) tags.unshift(`마일 ${fmtCompact(milTotalM)}M${milTs.includeInNetWorth ? '' : '(참고)'}`);
    if (fxEval > 0) tags.unshift(`외화 ${fmtCompact(fxEval)}`);
    if (vBal > 0) tags.unshift(`상품권 ${fmtCompact(vBal)}`);
    if (pBal > 0) tags.unshift(`포인트 ${fmtCompact(pBal)}`);
    if (recTotal > 0) tags.unshift(`미수금 ${fmtCompact(recTotal)}`);
    const combGain = gain + fxUnGain;
    const combCost = costSum + fxCost;
    const combRate = combCost > 0 ? (combGain / combCost) * 100 : 0;
    const profitOut = (items.length > 0 || fxActive.length > 0)
      ? formatPnlBadgeHtml(combGain, combRate, true)
      : (nGain !== 0 ? `<span class="${pnlToneClass(nGain)}">차익 ${profitSign(nGain)}${fmtCompact(Math.abs(nGain))}원</span>` : ((Number(ppTs.earnedPoints) || 0) > 0 ? `<span style="color:var(--col-purple);">적립 +${fmtCompact(ppTs.earnedPoints)}P</span>` : (milEval > 0 ? `<span style="color:#0284c7;">마일 환산 ${fmtCompact(milEval)}원</span>` : '<span style="color:var(--text-muted);">잔액 관리</span>')));
    const cntParts = [];
    if (recActive.length) cntParts.push(`미수금 ${recActive.length}`);
    if (fxActive.length) cntParts.push(`외화 ${fxActive.length}`);
    if (milActive.length) cntParts.push(`마일 ${milActive.length}`);
    if (items.length) cntParts.push(`${items.length}종목`);
    if (ppItems.length) cntParts.push(`선불 ${ppItems.length}`);
    return {
      countText: cntParts.length ? cntParts.join(' · ') : `${(group.prepaidItems || []).length}개`,
      profitHtml: profitOut,
      tags: tags.slice(0, 3),
      taxChip: milSoonM > 0 ? `마일 소멸임박 ${fmtCompact(milSoonM)}M` : ((Number(fxTs.realizedGain) || 0) > 0 ? `환차익 +${fmtCompact(fxTs.realizedGain)}` : (nGain > 0 ? `누적차익 +${fmtCompact(nGain)}` : '')),
      subNote: ''
    };
  }
  return { countText: `${items.length}종목`, profitHtml: formatPnlBadgeHtml(gain, rate, true), tags: tags.slice(0, 3), taxChip, subNote: '' };
}

function renderInvestAnalysis() {
  if (typeof recomputeNonSecAssetDetails === 'function') recomputeNonSecAssetDetails();
  const { currentYear: y, currentMonth: m } = state;
  const prev = getPrevYM(y, m, 1);
  const totalAsset = getSectionTotal('asset', y, m);
  const totalDebt = getSectionTotal('debt', y, m);
  const netWorth = totalAsset - totalDebt;
  const debtRatio = totalAsset > 0 ? (totalDebt / totalAsset) * 100 : 0;

  const prevTotalAsset = getSectionTotal('asset', prev.y, prev.m);
  const prevNetWorth = prevTotalAsset - getSectionTotal('debt', prev.y, prev.m);
  const assetDelta = formatDelta(totalAsset, prevTotalAsset);
  const netDelta = formatDelta(netWorth, prevNetWorth);

  const cats = state.categories.asset || [];
  const details = state.assetDetails || [];

  const slices = cats.map((c, idx) => {
    const grp = details.find(d => d.catId === c.id);
    return { id: c.id, name: c.name, value: getCatValue(c, y, m), color: grp ? grp.color : FALLBACK_COLORS[idx % FALLBACK_COLORS.length], cat: c, group: grp, idx };
  });

  const legendHtml = slices.map(s => {
    const pct = totalAsset > 0 ? (s.value / totalAsset) * 100 : 0;
    return `<div class="pie-legend-item" data-open-asset="${s.id}"><div class="pie-legend-left"><span class="pie-dot" style="background:${s.color};"></span><span>${s.name}</span></div><div class="pie-legend-right"><span class="pie-legend-pct">${pct.toFixed(1)}%</span><span class="pie-legend-amt">${fmtCompact(s.value)}</span></div></div>`;
  }).join('');

  const series6 = getLastNMonths(y, m, 6).map(mo => {
    const a = getSectionTotal('asset', mo.y, mo.m), d = getSectionTotal('debt', mo.y, mo.m);
    return { label: mo.short, asset: a, net: a - d };
  });
  const diff6m = series6[series6.length - 1].asset - series6[0].asset;

  const cardsHtml = slices.map((s, idx) => {
    const sharePct = totalAsset > 0 ? (s.value / totalAsset) * 100 : 0;
    const info = summarizeAssetGroup(s.cat, s.group, totalAsset, y, m, prev);
    const ordBtns = reorderMode ? `
      <span class="order-controls" onclick="event.stopPropagation()">
        <button type="button" class="ord-btn" data-ast-move="-1" data-ast-idx="${idx}" ${idx === 0 ? 'disabled' : ''}>◀</button>
        <button type="button" class="ord-btn" data-ast-move="1" data-ast-idx="${idx}" ${idx === slices.length - 1 ? 'disabled' : ''}>▶</button>
      </span>
    ` : '';

    return `
      <div class="asset-summary-card" style="--asset-color:${s.color};" data-open-asset="${s.id}" data-ast-idx="${idx}" ${reorderMode ? 'draggable="true"' : ''}>
        <div class="asc-top">
          <div class="asc-title-group"><span class="asc-name">${s.name}</span><span class="asc-count">${info.countText}</span></div>
          <div class="asc-right-top">${ordBtns}<span class="asc-share">비중 ${sharePct.toFixed(1)}%</span></div>
        </div>
        <div class="asc-mid">
          <div class="asc-amount">${fmtNum(s.value)}<span style="font-size:12px; font-weight:700; color:var(--text-sub); margin-left:1px;">원</span></div>
          <div class="asc-profit">${info.profitHtml}</div>
        </div>
        <div class="asc-bottom">
          <div class="asc-tags">
            ${info.taxChip ? `<span class="asc-tag-chip tax-chip">${info.taxChip}</span>` : ''}
            ${info.tags.map(t => `<span class="asc-tag-chip">${t}</span>`).join('')}
          </div>
          <span class="asc-more">상세보기 ▸</span>
        </div>
      </div>
    `;
  }).join('');

  document.getElementById('investAnalysisContainer').innerHTML = `
    <div class="invest-top-grid">
      <div class="invest-kpi-col">
        <div class="kpi-card" style="--kpi-accent: var(--col-asset);"><div class="kpi-label">총자산</div><div class="kpi-val-row"><div class="kpi-val" style="color:var(--col-asset);">${fmtNum(totalAsset)}원</div><div class="kpi-sub ${assetDelta.cls}" style="font-size:11px;">${assetDelta.amountText}</div></div></div>
        <div class="kpi-card" style="--kpi-accent: var(--col-income);"><div class="kpi-label">순자산 (자산 - 부채)</div><div class="kpi-val-row"><div class="kpi-val" style="color:var(--col-income);">${fmtNum(netWorth)}원</div><div class="kpi-sub ${netDelta.cls}" style="font-size:11px;">${netDelta.amountText}</div></div></div>
        <div class="kpi-card" style="--kpi-accent: var(--col-debt);"><div class="kpi-label">부채비율 (총부채 ${fmtCompact(totalDebt)})</div><div class="kpi-val-row"><div class="kpi-val" style="color:var(--col-debt);">${debtRatio.toFixed(1)}%</div><div class="kpi-sub" style="font-size:11px;">${fmtNum(totalDebt)}원</div></div></div>
      </div>
      <div class="invest-panel pie-panel">
        <div class="invest-panel-head"><span>자산 포트폴리오</span><span class="invest-panel-sub">${typeof getActiveCutoffDateISO === 'function' ? getActiveCutoffDateISO().replace(/-/g, '.') : `${y}.${pad2(m)}`}</span></div>
        <div class="pie-wrap"><div class="pie-svg-box">${buildDonutPieSVG(slices, totalAsset)}</div><div class="pie-legend">${legendHtml}</div></div>
      </div>
      <div class="invest-panel trend-landscape-only">
        <div class="invest-panel-head"><span>최근 6개월 자산 변화</span><span class="invest-panel-sub ${profitClass(diff6m)}">6M ${profitSign(diff6m)}${fmtCompact(Math.abs(diff6m))}</span></div>
        <div class="trend3-wrap">
          <div class="trend3-legend"><span><i class="pie-dot" style="background:var(--col-asset); display:inline-block;"></i> 총자산</span><span><i class="pie-dot" style="background:var(--col-income); display:inline-block;"></i> 순자산</span></div>
          ${build3MonthAssetChartSVG(series6)}
        </div>
      </div>
    </div>

    <div class="asset-cards-header">
      <span>■ 자산 종류별 총괄 요약 (${slices.length}개 자산군)</span>
      <div class="exp-toolbar-btns">
        ${state.lastPriceSync ? `<span class="sync-status-text">최근동기화: ${state.lastPriceSync}</span>` : ''}
        <button type="button" class="btn-mini accent" id="syncAllTickersBtn">${typeof UI_ICON_SYNC_SVG !== 'undefined' ? UI_ICON_SYNC_SVG : ''} 증권·연금 웹 시세 동기화</button>
      </div>
    </div>
    <div class="asset-cards-grid">${cardsHtml}</div>
  `;

  document.getElementById('syncAllTickersBtn').addEventListener('click', () => syncAllTickerPrices(null));
  document.querySelectorAll('#investAnalysisContainer [data-open-asset]').forEach(el => {
    el.addEventListener('click', () => { if (!reorderMode) openAssetDetailModal(el.dataset.openAsset); });
  });
  document.querySelectorAll('#investAnalysisContainer [data-ast-move]').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      if (moveArrayItem(state.categories.asset, Number(btn.dataset.astIdx), Number(btn.dataset.astIdx) + Number(btn.dataset.astMove))) { saveState(); renderAll(); }
    });
  });
  if (reorderMode) {
    document.querySelectorAll('#investAnalysisContainer .asset-summary-card').forEach(card => {
      const idx = Number(card.dataset.astIdx);
      card.addEventListener('dragstart', e => { dragAssetIdx = idx; card.classList.add('dragging-item'); e.dataTransfer.effectAllowed = 'move'; });
      card.addEventListener('dragend', () => { card.classList.remove('dragging-item'); dragAssetIdx = null; });
      card.addEventListener('dragover', e => { if (dragAssetIdx !== null && dragAssetIdx !== idx) { e.preventDefault(); card.classList.add('drag-over-target'); } });
      card.addEventListener('dragleave', () => card.classList.remove('drag-over-target'));
      card.addEventListener('drop', e => {
        e.preventDefault(); card.classList.remove('drag-over-target');
        if (dragAssetIdx !== null && moveArrayItem(state.categories.asset, dragAssetIdx, idx)) { saveState(); renderAll(); }
      });
    });
  }
}

/* ================= ASSET DETAIL MODAL ================= */
let activeAssetModalId = null, activeHashtagFilter = 'ALL';
// v37.76: 앱 실행(세션) 중 다른 탭·모달을 다녀와도 펼침/접힘 상태를 유지하는 공통 Set 참조
const expandedAcctKeys = (typeof uiSessionState !== 'undefined' && uiSessionState.expandedPanels)
  ? uiSessionState.expandedPanels
  : new Set();

function openAssetDetailModal(catId) {
  activeAssetModalId = catId;
  activeHashtagFilter = 'ALL';
  renderAssetDetailModal();
  document.getElementById('assetDetailModal').classList.add('open');
}

function computeAccountCumulativeStats(instName, acctName, allowedItemNames = null) {
  const cutoffYM = ymKey(state.currentYear, state.currentMonth);
  let realizedGain = 0;
  let realizedCost = 0;
  let sellCount = 0;
  let divTotal = 0;
  let divCount = 0;

  (state.secTransactions || []).forEach(tx => {
    if (tx.institution !== instName || tx.account !== acctName) return;
    const txYM = (tx.date || '').slice(0, 7);
    if (txYM && txYM > cutoffYM) return;
    if (allowedItemNames && tx.itemName && !allowedItemNames.has(tx.itemName)) return;

    if (tx.txType === 'sell') {
      realizedGain += Number(tx._realizedGain) || 0;
      realizedCost += Number(tx._costBasis) || 0;
      sellCount += 1;
    } else if (tx.txType === 'dividend') {
      if (typeof isPureStockDividendTx === 'function' && !isPureStockDividendTx(tx)) return;
      const amt = Number(tx.amount) || 0;
      if (amt > 0) {
        divTotal += amt;
        divCount += 1;
      }
    }
  });

  const realizedRate = realizedCost > 0 ? (realizedGain / realizedCost) * 100 : 0;
  return {
    realizedGain: Math.round(realizedGain),
    realizedCost: Math.round(realizedCost),
    realizedRate,
    sellCount,
    divTotal: Math.round(divTotal),
    divCount
  };
}

function groupByInstAndAcct(items, accountMeta) {
  const instMap = new Map();
  // Seed accounts from accountMeta even if 0 holdings (so cash/예수금-only accounts appear)
  if (accountMeta) {
    Object.keys(accountMeta).forEach(k => {
      const [inst, acct] = k.split('|');
      if (!instMap.has(inst)) instMap.set(inst, new Map());
      if (!instMap.get(inst).has(acct)) instMap.get(inst).set(acct, []);
    });
  }
  items.forEach(it => {
    const inst = it.institution || it.bank || '기타 금융사';
    const acct = it.account || '기본 계좌';
    if (!instMap.has(inst)) instMap.set(inst, new Map());
    const acctMap = instMap.get(inst);
    if (!acctMap.has(acct)) acctMap.set(acct, []);
    acctMap.get(acct).push(it);
  });
  return instMap;
}

function bindCmaSyncTriggersInBody(body) {
  if (!body) return;
  body.querySelectorAll('.cma-sync-trigger').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      const [cInst, cAcct, curCashStr] = (btn.dataset.cmaSync || '').split('|');
      const curCash = Number(curCashStr) || 0;
      const slot = body.querySelector('#inlineCmaSyncSlot');
      if (!slot) return;
      const escC = s => String(s ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      slot.innerHTML = `
        <div class="etc-inline-drawer" style="border-left:3.5px solid var(--col-asset); margin-bottom:10px;">
          <div class="card-bill-pay-drawer-head">
            <span>🏦 CMA 잔고 맞춤 · 월간 이자 자동정산 (${escC(cInst)} · ${escC(cAcct)})</span>
            <button type="button" class="btn-mini" id="closeCmaSyncBtn">닫기 ✕</button>
          </div>
          <div class="tax-extra-editor-grid cols-4">
            <div class="tax-extra-field">
              <label>현재 앱상 예수금</label>
              <input type="text" value="${fmtNum(curCash)}원" readonly style="opacity:0.75;" />
            </div>
            <div class="tax-extra-field">
              <label>증권사 실제 CMA 잔고 (원)</label>
              <input type="text" inputmode="numeric" id="cmaTargetBalInp" value="${fmtNum(curCash)}" />
            </div>
            <div class="tax-extra-field">
              <label>이자 정산일</label>
              <input type="date" id="cmaSyncDateInp" value="${getTodayISO()}" style="text-align:left;" />
            </div>
            <div class="tax-extra-field">
              <label>메모 (선택)</label>
              <input type="text" id="cmaSyncMemoInp" placeholder="예: 12월 CMA 일복리 이자" style="text-align:left;" />
            </div>
          </div>
          <div id="cmaSyncDiffPreview" style="margin-top:6px; font-size:11.5px; font-weight:700; color:var(--text-muted);">실제 잔고를 입력하면 차액이 당월 RP/CMA 이자로 자동 계산됩니다.</div>
          <div class="tax-extra-actions" style="margin-top:7px;">
            <span style="font-size:10.5px; color:var(--text-muted);">금융소득 › CMA/RP 이자 + 종합과세 집계 + 유동성 CMA 잔고가 동시에 맞춰집니다.</span>
            <button type="button" class="btn-mini accent" id="cmaSyncSaveBtn" style="padding:5px 13px;">이자 정산 반영</button>
          </div>
        </div>
      `;
      slot.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      const tgtInp = slot.querySelector('#cmaTargetBalInp');
      const diffEl = slot.querySelector('#cmaSyncDiffPreview');
      const updDiff = () => {
        const v = parseNum(tgtInp.value) || 0;
        const d = v - curCash;
        if (d > 0) {
          diffEl.innerHTML = `자동 반영될 세후 RP/CMA 이자: <strong style="color:var(--col-income);">+${fmtNum(d)}원</strong> (예수금 ${fmtNum(curCash)} → ${fmtNum(v)}원)`;
        } else if (d < 0) {
          diffEl.innerHTML = `<span style="color:var(--col-expense);">실제 잔고가 앱 잔고보다 ${fmtNum(Math.abs(d))}원 적습니다. 출금/이체 누락을 먼저 확인하세요.</span>`;
        } else {
          diffEl.textContent = '현재 앱 잔고와 동일합니다. (차액 0원)';
        }
      };
      tgtInp.addEventListener('input', () => {
        const fmt = formatCommaInputStr(tgtInp.value, false);
        if (tgtInp.value !== fmt) tgtInp.value = fmt;
        updDiff();
      });
      updDiff();
      slot.querySelector('#closeCmaSyncBtn').addEventListener('click', () => { slot.innerHTML = ''; });
      slot.querySelector('#cmaSyncSaveBtn').addEventListener('click', () => {
        const res = reconcileCmaBalanceWithInterest(cInst, cAcct, parseNum(tgtInp.value), slot.querySelector('#cmaSyncDateInp').value, slot.querySelector('#cmaSyncMemoInp').value);
        if (res && res.ok) {
          renderAssetDetailModal();
          renderAll();
          showToast(`${cInst} ${cAcct} 이자 +${fmtNum(res.interestAmt)}원이 정산되어 잔고가 맞춰졌습니다.`);
        } else {
          showToast((res && res.error) || '잔고 맞춤 실패', { type: 'warn' });
        }
      });
    });
  });
}


/* ================= RECEIVABLE ACCOUNTS UI & SETTLEMENT DRAWERS (v38.20.3) ================= */
function buildReceivableAccountsSectionHtml(cutoffIso, contextKey = 'etc') {
  const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const cashRes = typeof computeLinkedCashAccountsAsOf === 'function'
    ? computeLinkedCashAccountsAsOf(cutoffIso, null)
    : { receivableRowsMap: new Map(), receivableTotal: 0 };
  const recMap = cashRes.receivableRowsMap || new Map();
  const regRec = typeof getRegisteredReceivableAccounts === 'function' ? getRegisteredReceivableAccounts() : [];

  const rows = [];
  const seen = new Set();
  recMap.forEach((r, k) => {
    seen.add(k);
    rows.push(r);
  });
  regRec.forEach(a => {
    const k = `${a.bank}|${a.account}`;
    if (seen.has(k)) return;
    seen.add(k);
    rows.push({
      bank: a.bank,
      account: a.account,
      product: a.account,
      balance: 0,
      period: '잔액 없음',
      hasSnapshot: false,
      rate: 0,
      recentFlows: [],
      isReceivable: true,
      isDisposed: false
    });
  });

  const totalAmt = Math.round(Number(cashRes.receivableTotal) || 0);
  if (!rows.length) return { html: '', totalAmt: 0, rows: [] };

  const cardsHtml = rows.map(r => {
    const key = `${r.bank}|${r.account}`;
    const flows = Array.isArray(r.recentFlows) ? r.recentFlows : [];
    const bal = Math.round(Number(r.balance) || 0);
    const evHtml = flows.length ? `
      <div class="cash-flows-box" data-rec-flows="${esc(key)}" style="display:none; margin-top:6px;">
        <div style="font-weight:800; color:var(--text-sub); margin-bottom:4px;">최근 미수금 입출금 · 정산 내역 (최신순)</div>
        ${flows.slice(0, 20).map(fl => {
          const delBtn = fl.settlementPairId
            ? `<button type="button" class="btn-mini" data-del-rec-settle="${esc(fl.settlementPairId)}" style="padding:1px 5px; font-size:10px; color:var(--col-expense);">정산취소</button>`
            : '';
          return `<div class="cash-flow-row">
            <span><strong style="color:var(--text-muted); margin-right:5px;">${esc(fl.date)}</strong>${esc(fl.label)}</span>
            <span style="display:inline-flex; align-items:center; gap:5px; white-space:nowrap;">
              <strong style="color:${fl.delta >= 0 ? '#d97706' : 'var(--col-income)'};">${fl.delta >= 0 ? '+' : '-'}${fmtNum(Math.abs(fl.delta))}원</strong>
              ${delBtn}
            </span>
          </div>`;
        }).join('')}
      </div>
    ` : '';

    return `
      <div class="receivable-acct-card">
        <div class="receivable-acct-top">
          <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
            <span class="auto-class-pill receivable">미수금</span>
            <strong style="font-size:12.5px; color:var(--text);">${esc(r.bank)} · ${esc(r.account)}</strong>
            <span style="font-size:10.5px; color:var(--text-muted);">${esc(r.period || '미수금')}</span>
            ${flows.length ? `<button type="button" class="btn-mini" data-toggle-rec-flows="${esc(key)}" style="padding:1px 6px; font-size:10px;">내역 ${flows.length}건 ▾</button>` : ''}
          </div>
          <div style="display:flex; align-items:center; gap:5px; flex-wrap:wrap;">
            <strong style="font-size:13.5px; font-variant-numeric:tabular-nums; color:${bal > 0 ? '#d97706' : 'var(--text-muted)'}; margin-right:3px;">${fmtNum(bal)}원</strong>
            <button type="button" class="btn-mini" data-open-rec-io="${esc(key)}" style="padding:2px 7px; font-size:10.5px;">+ 입출금</button>
            <button type="button" class="btn-mini accent" data-open-rec-settle="${esc(key)}|${Math.max(0, bal)}" ${bal <= 0 ? 'disabled style="opacity:0.45; padding:2px 7px; font-size:10.5px;"' : 'style="padding:2px 7px; font-size:10.5px; background:var(--col-income); border-color:var(--col-income);"'}>정산(회수)</button>
            <button type="button" class="btn-mini" data-open-rec-snap="${esc(key)}|${Math.max(0, bal)}" style="padding:2px 7px; font-size:10.5px;">잔고 갱신</button>
          </div>
        </div>
        ${evHtml}
      </div>
    `;
  }).join('');

  const subtitle = contextKey === 'cash'
    ? '유동성 합계 제외 · 대체/기타자산에 합산됨'
    : '입출금 목록 연동 · 유동성 제외 · 정산 시 실제 통장/CMA 입금';

  const html = `
    <div class="receivable-section-wrap" style="${contextKey === 'cash' ? 'margin-top:14px;' : 'margin-bottom:12px;'}">
      <div class="etc-section-head">
        <span>■ 미수금 계좌 <span style="font-size:10.5px; color:#d97706; font-weight:700;">(${subtitle})</span></span>
        <span style="font-size:12px; font-weight:900; color:#d97706; font-variant-numeric:tabular-nums;">합계 ${fmtNum(totalAmt)}원</span>
      </div>
      <div id="inlineReceivableSlot_${contextKey}"></div>
      <div class="receivable-cards-list">${cardsHtml}</div>
    </div>
  `;
  return { html, totalAmt, rows };
}

function bindReceivableAccountsHandlers(body, contextKey = 'etc') {
  const slot = body.querySelector(`#inlineReceivableSlot_${contextKey}`);
  if (!slot) return;
  const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  body.querySelectorAll('[data-toggle-rec-flows]').forEach(btn => {
    btn.addEventListener('click', () => {
      const k = btn.dataset.toggleRecFlows;
      const box = [...body.querySelectorAll('[data-rec-flows]')].find(el => el.dataset.recFlows === k);
      if (box) box.style.display = box.style.display === 'none' ? '' : 'none';
    });
  });

  body.querySelectorAll('[data-del-rec-settle]').forEach(btn => {
    btn.addEventListener('click', () => {
      const pairId = btn.dataset.delRecSettle;
      if (!pairId || !confirm('이 미수금 정산(회수) 내역을 취소하시겠습니까? 미수금 잔액과 입금 통장 잔고가 함께 원복됩니다.')) return;
      if (typeof deleteReceivableSettlement === 'function' && deleteReceivableSettlement(pairId)) {
        renderAll();
        renderAssetDetailModal();
        showToast('미수금 정산이 취소되고 잔고가 복원되었습니다.');
      }
    });
  });

  // 1) 미수금 직접 입출금(+미수 발생 / -미수 차감) 드로어
  body.querySelectorAll('[data-open-rec-io]').forEach(btn => {
    btn.addEventListener('click', () => {
      const [bank, account] = (btn.dataset.openRecIo || '').split('|');
      if (!bank || !account) return;
      let mode = 'acquire';
      const renderIo = () => {
        slot.innerHTML = `
          <div class="etc-inline-drawer" style="border-left:3.5px solid #d97706; margin-bottom:9px;">
            <div class="card-bill-pay-drawer-head">
              <span>📝 ${esc(bank)} · ${esc(account)} 미수금 입출금</span>
              <button type="button" class="btn-mini" id="closeRecIoBtn">닫기 ✕</button>
            </div>
            <div class="svc-seg" id="recIoModeSeg" style="margin-bottom:8px;">
              <button type="button" class="svc-seg-btn ${mode === 'acquire' ? 'active' : ''}" data-rec-io-mode="acquire">+ 입금 (미수 발생)</button>
              <button type="button" class="svc-seg-btn ${mode === 'dispose' ? 'active' : ''}" data-rec-io-mode="dispose">- 출금 (미수 차감)</button>
            </div>
            <div class="tax-extra-editor-grid cols-4">
              <div class="tax-extra-field">
                <label>날짜</label>
                <input type="date" id="recIoDateInp" value="${getTodayISO()}" style="text-align:left;" />
              </div>
              <div class="tax-extra-field">
                <label>금액 (원)</label>
                <input type="text" inputmode="numeric" id="recIoAmtInp" placeholder="예: 150,000" />
              </div>
              <div class="tax-extra-field" style="grid-column: span 2;">
                <label>메모</label>
                <input type="text" id="recIoMemoInp" placeholder="${mode === 'acquire' ? '예: 출장비 미지급, 가족 미정산' : '예: 일부 상계 차감'}" style="text-align:left;" />
              </div>
            </div>
            <div class="tax-extra-actions">
              <span style="font-size:10.5px; color:var(--text-muted); font-weight:600;">실제 통장으로 돈이 들어온 경우는 [정산(회수)] 버튼을 이용하세요.</span>
              <button type="button" class="btn-mini accent" id="saveRecIoBtn" style="padding:5px 12px;">저장하기</button>
            </div>
          </div>
        `;
        const aInp = slot.querySelector('#recIoAmtInp');
        if (aInp) {
          aInp.addEventListener('input', () => {
            const fmt = formatCommaInputStr(aInp.value, false);
            if (aInp.value !== fmt) aInp.value = fmt;
          });
          aInp.focus();
        }
        slot.querySelectorAll('#recIoModeSeg [data-rec-io-mode]').forEach(b => {
          b.addEventListener('click', () => { mode = b.dataset.recIoMode === 'dispose' ? 'dispose' : 'acquire'; renderIo(); });
        });
        slot.querySelector('#closeRecIoBtn').addEventListener('click', () => { slot.innerHTML = ''; });
        slot.querySelector('#saveRecIoBtn').addEventListener('click', () => {
          const dt = (slot.querySelector('#recIoDateInp') && slot.querySelector('#recIoDateInp').value) || getTodayISO();
          const amt = parseNum(slot.querySelector('#recIoAmtInp') && slot.querySelector('#recIoAmtInp').value);
          const memo = (slot.querySelector('#recIoMemoInp') && slot.querySelector('#recIoMemoInp').value || '').trim();
          if (!(amt > 0)) { showToast('금액을 입력하세요.'); return; }
          if (!Array.isArray(state.assetTransactions)) state.assetTransactions = [];
          const primaryUser = (state.users && state.users[0] && state.users[0].name) || '본인';
          state.assetTransactions.push({
            id: `atx_rec_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            action: mode,
            date: dt,
            owner: primaryUser,
            category: '유동성 (입출금/CMA)',
            bank,
            account,
            itemName: account,
            amount: Math.round(amt),
            rate: 0,
            memo: memo || (mode === 'acquire' ? '미수금 발생' : '미수금 차감'),
            createdAt: Date.now()
          });
          recomputeAllDerivedLedgers();
          saveState();
          renderAll();
          renderAssetDetailModal();
          showToast(`${bank} ${account} 미수금 ${mode === 'acquire' ? '+' : '-'}${fmtNum(amt)}원이 반영되었습니다.`);
        });
      };
      renderIo();
      slot.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  });

  // 2) 미수금 정산(회수) → 실제 입출금/CMA 계좌 입금 드로어
  body.querySelectorAll('[data-open-rec-settle]').forEach(btn => {
    btn.addEventListener('click', () => {
      const parts = (btn.dataset.openRecSettle || '').split('|');
      const bank = parts[0] || '';
      const account = parts[1] || '';
      const curBal = Math.max(0, Number(parts[2]) || 0);
      if (!bank || !account) return;
      const liquidAccts = typeof getRegisteredLiquidAccounts === 'function' ? getRegisteredLiquidAccounts(true, false) : [];
      if (!liquidAccts.length) {
        showToast('입금받을 입출금/CMA 계좌가 없습니다.', { type: 'warn' });
        return;
      }
      const optsHtml = liquidAccts.map(a => {
        const val = `${a.bank}|${a.account}`;
        const live = typeof getLiveCashBalanceForAccount === 'function' ? getLiveCashBalanceForAccount(a.bank, a.account) : null;
        const balHint = live ? ` (잔고 ${fmtNum(live.balance)}원)` : '';
        return `<option value="${esc(val)}">${esc(a.bank)} · ${esc(a.account)}${a.isSecurities ? ' [CMA]' : ''}${balHint}</option>`;
      }).join('');

      slot.innerHTML = `
        <div class="etc-inline-drawer" style="border-left:3.5px solid var(--col-income); margin-bottom:9px;">
          <div class="card-bill-pay-drawer-head">
            <span>🤝 ${esc(bank)} · ${esc(account)} 미수금 정산(회수) · 현재 ${fmtNum(curBal)}원</span>
            <button type="button" class="btn-mini" id="closeRecSettleBtn">닫기 ✕</button>
          </div>
          <div class="tax-extra-editor-grid cols-4">
            <div class="tax-extra-field">
              <label>회수(입금)일</label>
              <input type="date" id="recSettleDateInp" value="${getTodayISO()}" style="text-align:left;" />
            </div>
            <div class="tax-extra-field" style="grid-column: span 2;">
              <label>실제 입금 통장 / CMA 계좌 (유동성 + 반영)</label>
              <select id="recSettleTargetSel">${optsHtml}</select>
            </div>
            <div class="tax-extra-field">
              <label>회수 금액 (원 · 부분정산 가능)</label>
              <input type="text" inputmode="numeric" id="recSettleAmtInp" value="${curBal > 0 ? fmtNum(curBal) : ''}" />
            </div>
            <div class="tax-extra-field" style="grid-column: span 4;">
              <label>메모</label>
              <input type="text" id="recSettleMemoInp" value="${esc(`${bank} ${account} 미수금 정산 회수`)}" style="text-align:left;" />
            </div>
          </div>
          <div class="tax-extra-actions">
            <span style="font-size:10.5px; color:var(--text-muted); font-weight:600;">미수금 잔액에서 차감되고 선택한 실제 계좌 잔고에 +입금됩니다. (소득·저축률·연말정산 미포함)</span>
            <button type="button" class="btn-mini accent" id="saveRecSettleBtn" style="padding:5px 12px; background:var(--col-income); border-color:var(--col-income);">정산(회수) 반영</button>
          </div>
        </div>
      `;
      const aInp = slot.querySelector('#recSettleAmtInp');
      if (aInp) {
        aInp.addEventListener('input', () => {
          const fmt = formatCommaInputStr(aInp.value, false);
          if (aInp.value !== fmt) aInp.value = fmt;
        });
      }
      slot.querySelector('#closeRecSettleBtn').addEventListener('click', () => { slot.innerHTML = ''; });
      slot.querySelector('#saveRecSettleBtn').addEventListener('click', () => {
        const dt = (slot.querySelector('#recSettleDateInp') && slot.querySelector('#recSettleDateInp').value) || getTodayISO();
        const tVal = (slot.querySelector('#recSettleTargetSel') && slot.querySelector('#recSettleTargetSel').value) || '';
        const [tBank, tAcct] = tVal.split('|');
        const amt = parseNum(slot.querySelector('#recSettleAmtInp') && slot.querySelector('#recSettleAmtInp').value);
        const memo = (slot.querySelector('#recSettleMemoInp') && slot.querySelector('#recSettleMemoInp').value || '').trim();
        if (!tBank || !tAcct || !(amt > 0)) { showToast('입금 계좌와 회수 금액을 확인하세요.'); return; }
        if (typeof saveReceivableSettlement === 'function') {
          saveReceivableSettlement({ bank, account, date: dt, targetBank: tBank, targetAccount: tAcct, amount: amt, memo });
        }
        renderAll();
        renderAssetDetailModal();
        showToast(`${bank} ${account} 미수금 ${fmtNum(amt)}원이 ${tBank} ${tAcct} 계좌로 정산 입금되었습니다.`);
      });
      slot.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  });

  // 3) 미수금 잔고 기준점 갱신 드로어
  body.querySelectorAll('[data-open-rec-snap]').forEach(btn => {
    btn.addEventListener('click', () => {
      const parts = (btn.dataset.openRecSnap || '').split('|');
      const bank = parts[0] || '';
      const account = parts[1] || '';
      const curBal = Math.max(0, Number(parts[2]) || 0);
      if (!bank || !account) return;
      slot.innerHTML = `
        <div class="etc-inline-drawer" style="border-left:3.5px solid #d97706; margin-bottom:9px;">
          <div class="card-bill-pay-drawer-head">
            <span>📌 ${esc(bank)} · ${esc(account)} 미수금 잔고 기준점 갱신</span>
            <button type="button" class="btn-mini" id="closeRecSnapBtn">닫기 ✕</button>
          </div>
          <div class="tax-extra-editor-grid cols-4">
            <div class="tax-extra-field">
              <label>기준일</label>
              <input type="date" id="recSnapDateInp" value="${getTodayISO()}" style="text-align:left;" />
            </div>
            <div class="tax-extra-field">
              <label>현재 미수금 잔액 (원)</label>
              <input type="text" inputmode="numeric" id="recSnapBalInp" value="${curBal > 0 ? fmtNum(curBal) : ''}" placeholder="0" />
            </div>
            <div class="tax-extra-field" style="grid-column: span 2;">
              <label>메모</label>
              <input type="text" id="recSnapMemoInp" value="미수금 잔고 기준점 갱신" style="text-align:left;" />
            </div>
          </div>
          <div class="tax-extra-actions">
            <span style="font-size:10.5px; color:var(--text-muted); font-weight:600;">기준일 시점의 미수금 잔액으로 재설정합니다.</span>
            <button type="button" class="btn-mini accent" id="saveRecSnapBtn" style="padding:5px 12px;">잔고 기준점 저장</button>
          </div>
        </div>
      `;
      const bInp = slot.querySelector('#recSnapBalInp');
      if (bInp) {
        bInp.addEventListener('input', () => {
          const fmt = formatCommaInputStr(bInp.value, false);
          if (bInp.value !== fmt) bInp.value = fmt;
        });
        bInp.focus();
      }
      slot.querySelector('#closeRecSnapBtn').addEventListener('click', () => { slot.innerHTML = ''; });
      slot.querySelector('#saveRecSnapBtn').addEventListener('click', () => {
        const dt = (slot.querySelector('#recSnapDateInp') && slot.querySelector('#recSnapDateInp').value) || getTodayISO();
        const bal = parseNum(slot.querySelector('#recSnapBalInp') && slot.querySelector('#recSnapBalInp').value);
        const memo = (slot.querySelector('#recSnapMemoInp') && slot.querySelector('#recSnapMemoInp').value || '').trim();
        if (typeof saveCashBalanceSnapshot === 'function') {
          saveCashBalanceSnapshot({ bank, account, date: dt, balance: bal, rate: 0, memo: memo || '미수금 잔고 기준점 갱신' });
        }
        renderAll();
        renderAssetDetailModal();
        showToast(`${bank} ${account} 미수금 잔고가 ${fmtNum(bal)}원(${dt})으로 갱신되었습니다.`);
      });
      slot.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  });
}

function renderAssetDetailModal() {
  const cat = (state.categories.asset || []).find(c => c.id === activeAssetModalId);
  const group = (state.assetDetails || []).find(d => d.catId === activeAssetModalId);
  if (!cat) return;

  const accent = group ? group.color : 'var(--col-asset)';
  document.getElementById('assetModalWindow').style.setProperty('--modal-accent', accent);
  document.getElementById('assetModalTag').textContent = '자산 상세내역';
  document.getElementById('assetModalTitle').textContent = cat.name;

  const body = document.getElementById('assetModalBody');
  const hasAlwaysVisibleUI = group && (group.type === 'pension' || group.type === 'cash' || group.type === 'etc');
  const hasDisposed = group && Array.isArray(group.disposedItems) && group.disposedItems.length > 0;
  if (!group || (!hasAlwaysVisibleUI && !hasDisposed && (!group.items || !group.items.length) && (!group.accountMeta || !Object.keys(group.accountMeta).length))) {
    body.innerHTML = `<div style="padding:20px; text-align:center; color:var(--text-muted);">등록된 상세 내역이 없습니다.</div>`;
    return;
  }

  const items = group.items || [];

  if (group.type === 'realestate') {
    const curCutoff = ymKey(state.currentYear, state.currentMonth);
    const activeItems = items.filter(it => !it.isDisposed && (!it.acqDate || it.acqDate.slice(0, 7) <= curCutoff));
    const disposedReItems = items.filter(it => it.isDisposed);
    const totalVal = activeItems.reduce((s, it) => s + (Number(it.currentValue) || 0), 0);
    const totalBuy = activeItems.reduce((s, it) => s + (Number(it.buyPrice) || 0), 0);
    const totalDep = activeItems.reduce((s, it) => s + (Number(it.deposit) || 0), 0);
    const dispBuy = disposedReItems.reduce((s, it) => s + (Number(it.buyPrice) || 0), 0);
    const dispGain = disposedReItems.reduce((s, it) => s + (Number(it.realizedGain) || 0), 0);
    const gain = (totalVal - totalBuy) + dispGain;
    const denomBuy = totalBuy + dispBuy;
    const rate = denomBuy > 0 ? (gain / denomBuy) * 100 : 0;
    const hasDgKey = typeof loadDataGoKrApiKey === 'function' && !!loadDataGoKrApiKey();

    body.innerHTML = `
      <div class="modal-toolbar-row">
        <span class="sync-status-text">${hasDgKey ? '국토부 실거래가 API 연동됨 · 물건별 [시세·설정]에서 시세 수정 또는 실거래가 조회' : '물건별 [시세·설정]에서 직접 시세 수정 또는 공공데이터 API 키 설정 후 실거래가 조회'}</span>
        <div style="display:flex; gap:5px; flex-wrap:wrap;">
          <button type="button" class="btn-mini" id="reOpenApiCfgBtn">API 키 설정</button>
          <button type="button" class="btn-mini accent" id="syncAllRePricesBtn">${typeof UI_ICON_SYNC_SVG !== 'undefined' ? UI_ICON_SYNC_SVG : ''} 실거래가 일괄 동기화</button>
        </div>
      </div>
      <div class="detail-summary-strip">
        <div class="detail-stat"><div class="detail-stat-label">총 현재시세</div><div class="detail-stat-val">${fmtNum(totalVal)}원</div></div>
        <div class="detail-stat"><div class="detail-stat-label">총 매입가</div><div class="detail-stat-val">${fmtNum(totalBuy)}원</div></div>
        <div class="detail-stat"><div class="detail-stat-label">평가손익 (수익률)</div><div class="detail-stat-val ${profitClass(gain)}">${profitSign(gain)}${fmtNum(Math.abs(gain))}원 (${profitSign(rate)}${Math.abs(rate).toFixed(1)}%)</div></div>
        <div class="detail-stat"><div class="detail-stat-label">임대보증금 합계</div><div class="detail-stat-val">${fmtNum(totalDep)}원</div></div>
      </div>
      <div id="inlineReEditorSlot"></div>
      <div class="detail-table-wrap" style="border:1px solid var(--border);">
        <table class="detail-table">
          <thead><tr><th>물건명 / 소재지</th><th>유형</th><th>매입가</th><th>현재시세</th><th>평가손익 (수익률)</th><th>보증금 / 임대계약</th><th>관리</th></tr></thead>
          <tbody>${items.map((it, rIdx) => {
            const isFutureRe = !!(it.acqDate && it.acqDate.slice(0, 7) > curCutoff);
            const isDispRe = !!it.isDisposed;
            const g = (Number(it.currentValue) || 0) - (Number(it.buyPrice) || 0);
            const r = (Number(it.buyPrice) || 0) > 0 ? (g / Number(it.buyPrice)) * 100 : 0;
            const molitMeta = it.lawdCd ? ` · 코드 ${it.lawdCd}${it.areaSqm ? `/${it.areaSqm}㎡` : ''}` : '';
            const syncTag = it.lastRealPriceDate ? `<div class="td-sub" style="color:var(--col-teal);">실거래 ${it.lastRealPriceDate}</div>` : '';
            const bizBadge = it.bizTaxType === 'general'
              ? ' <span class="lease-biz-pill general">일반과세(VAT)</span>'
              : (it.bizTaxType === 'simplified'
                  ? ' <span class="lease-biz-pill simp">간이과세</span>'
                  : ((it.bizClosedDate || Number(it.vatClawbackAmt) > 0)
                      ? ` <span class="lease-biz-pill closed">일반임대 전환${it.bizClosedDate ? ` ${it.bizClosedDate.slice(2, 7)}` : ''}</span>`
                      : ''));
            const actL = it._activeLease || null;
            const dDay = it._leaseDDay;
            const dDayPill = (actL && dDay !== null)
              ? (dDay < 0
                  ? `<span class="lease-dday-pill overdue">만기경과 D+${Math.abs(dDay)}</span>`
                  : (dDay <= 180 ? `<span class="lease-dday-pill warn">D-${dDay}</span>` : `<span class="lease-dday-pill">D-${dDay}</span>`))
              : '';
            const pendBadge = Number(it._pendingRentCount) > 0
              ? ` <span class="lease-dday-pill overdue">수납대기 ${it._pendingRentCount}</span>`
              : '';
            const leaseSubLine = actL
              ? `<div class="td-sub" style="margin-top:2px;">${escapeHtml(actL.leaseType)}${actL.tenantName ? ` · ${escapeHtml(actL.tenantName)}` : ''}${actL.endDate ? ` · ~${escapeHtml(actL.endDate.slice(2))}` : ''} ${dDayPill}${pendBadge}</div>`
              : (Number(it._leaseCount) > 0 ? `<div class="td-sub">종료 계약 ${it._leaseCount}건</div>` : `<div class="td-sub">계약 미등록</div>`);
            return `<tr class="${isDispRe ? 'disposed-row' : ''}">
              <td><div class="td-main">${escapeHtml(it.name)}${bizBadge}${isFutureRe ? ' <span class="future-pill">예정</span>' : ''}${isDispRe ? ' <span class="disposed-pill">처분완료</span>' : ''}</div><div class="td-sub">${escapeHtml(it.location || '')}${molitMeta}${it.note ? ` · ${escapeHtml(it.note)}` : ''}</div></td>
              <td>${escapeHtml(it.propType || '부동산')}</td>
              <td>${fmtNum(it.buyPrice)}원</td>
              <td class="td-main">${fmtNum(it.currentValue)}원${syncTag}</td>
              <td class="${profitClass(g)}" style="font-weight:800;">${profitSign(g)}${fmtNum(Math.abs(g))}원 (${profitSign(r)}${Math.abs(r).toFixed(1)}%)</td>
              <td><div>${fmtNum(it.deposit)}원 / 월 ${fmtNum(it.monthlyRent || 0)}원</div>${leaseSubLine}</td>
              <td>
                <div style="display:inline-flex; gap:4px; flex-wrap:wrap; justify-content:flex-end;">
                  <button type="button" class="btn-mini accent" data-lease-re-idx="${rIdx}">계약관리${Number(it._pendingRentCount) > 0 ? `(${it._pendingRentCount})` : ''}</button>
                  <button type="button" class="btn-copy" data-edit-re-idx="${rIdx}">시세·설정</button>
                  <button type="button" class="btn-danger" data-del-re-idx="${rIdx}">삭제</button>
                </div>
              </td>
            </tr>`;
          }).join('')}</tbody>
        </table>
      </div>
    `;

    const apiBtn = document.getElementById('reOpenApiCfgBtn');
    if (apiBtn) apiBtn.addEventListener('click', () => { if (typeof openApiSettingsModal === 'function') openApiSettingsModal(); });
    const syncAllReBtn = document.getElementById('syncAllRePricesBtn');
    if (syncAllReBtn) syncAllReBtn.addEventListener('click', () => syncAllRealEstatePrices(group));

    body.querySelectorAll('[data-lease-re-idx]').forEach(btn => {
      btn.addEventListener('click', () => {
        openInlineLeaseManager(body, group, Number(btn.dataset.leaseReIdx));
      });
    });

    body.querySelectorAll('[data-edit-re-idx]').forEach(btn => {
      btn.addEventListener('click', () => {
        openInlineRealEstateEditor(body, group, Number(btn.dataset.editReIdx));
      });
    });

    body.querySelectorAll('[data-del-re-idx]').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.delReIdx);
        const targetItem = group.items[idx];
        if (!targetItem) return;
        if (!confirm(`'${targetItem.name}' 부동산 항목을 삭제하시겠습니까?`)) return;
        group.items.splice(idx, 1);

        if (targetItem.sourceAssetTxId) {
          state.assetTransactions = (state.assetTransactions || []).filter(t => t.id !== targetItem.sourceAssetTxId);
        }

        syncRealEstateCategoryTotal(group);
        saveState();
        renderAssetDetailModal();
        renderAll();
        showToast(`'${targetItem.name}' 항목이 삭제되었습니다.`);
      });
    });
    return;
  }

  if (group.type === 'deposit' || group.type === 'cash') {
    const isCashGroup = group.type === 'cash';
    const disposedList = Array.isArray(group.disposedItems) ? group.disposedItems : [];
    const maturedCount = disposedList.length;
    const hideMatured = !isCashGroup && (typeof uiSessionState !== 'undefined' ? !!uiSessionState.hideMaturedDeposits : true);
    const visibleItems = (!isCashGroup && hideMatured) ? items.slice() : [...items, ...disposedList];
    const totalBal = items.reduce((s, it) => s + Math.max(0, Number(it.balance) || 0), 0);
    const avgRate = totalBal > 0 ? items.reduce((s, it) => s + Math.max(0, it.balance) * (Number(it.rate) || 0), 0) / totalBal : 0;
    const estNetInterest = items.reduce((s, it) => s + (Number(it.netInterest) || Math.round(Math.max(0, it.balance) * ((Number(it.rate) || 0) / 100) * 0.846)), 0);
    const totalLinkedIn = isCashGroup ? items.reduce((s, it) => s + (Number(it.linkedIn) || 0), 0) : 0;
    const totalLinkedOut = isCashGroup ? items.reduce((s, it) => s + (Number(it.linkedOut) || 0), 0) : 0;
    const grouped = groupByInstAndAcct(visibleItems, null);
    const taxLabels = { normal: '과세', low: '저율', exempt: '비과세' };
    let groupedHtml = '';
    const colGroupHtml = `<colgroup><col style="width:32%;"><col style="width:24%;"><col style="width:12%;"><col style="width:16%;"><col style="width:16%;"></colgroup>`;
    const singleHeaderHtml = `
      <div class="detail-table-wrap" style="border:1px solid var(--border); border-radius:9px; margin-bottom:8px;">
        <table class="detail-table" style="table-layout:fixed; min-width:520px;">
          ${colGroupHtml}
          <thead><tr><th>${isCashGroup ? '계좌 / 상품명' : '상품명'}</th><th>${isCashGroup ? '기준일 · 연동 현황' : '가입기간 / 유형'}</th><th>적용이율</th><th>${isCashGroup ? '현재 잔액' : '잔액'}</th><th>${isCashGroup ? '잔고 관리' : '만기 세후이자'}</th></tr></thead>
        </table>
      </div>
    `;
    grouped.forEach((acctMap, instName) => {
      const instAllItems = [...acctMap.values()].flat();
      const instActiveItems = instAllItems.filter(it => !it.isDisposed);
      const instBal = instActiveItems.reduce((s, it) => s + (Number(it.balance) || 0), 0);
      const instMaturedCnt = instAllItems.length - instActiveItems.length;
      const instStateKey = `ast|${group.catId}|inst|${instName}`;
      const isInstExp = typeof isUiPanelExpanded === 'function' ? isUiPanelExpanded(instStateKey) : expandedAcctKeys.has(instStateKey);
      const instCntBadge = `<span class="cat-mgr-count" style="margin-left:5px;">${isCashGroup ? `${instAllItems.length}계좌` : `유지 ${instActiveItems.length}건${instMaturedCnt > 0 ? ` · 만기 ${instMaturedCnt}` : ''}`}</span>`;

      let acctsHtml = '';
      acctMap.forEach((acctItems, acctName) => {
        const acctBal = acctItems.filter(it => !it.isDisposed).reduce((s, it) => s + (Number(it.balance) || 0), 0);
        const primaryItem = acctItems[0];
        const flowsList = (isCashGroup && primaryItem && Array.isArray(primaryItem.recentFlows)) ? primaryItem.recentFlows : [];
        const flowStateKey = `ast_cash|flows|${instName}|${acctName}`;
        const isFlowOpen = typeof isUiPanelExpanded === 'function' ? isUiPanelExpanded(flowStateKey) : false;
        const flowsHtml = flowsList.length
          ? `<div class="cash-flows-box" data-cash-flows="${escapeHtml(instName)}|${escapeHtml(acctName)}" style="${isFlowOpen ? '' : 'display:none;'}">
              <div style="font-weight:800; color:var(--text-sub); margin-bottom:4px;">최근 연동 입출금 내역 (최대 10건 · 기준일 이후)</div>
              ${flowsList.map(fl => `
                <div class="cash-flow-row">
                  <span><strong style="color:var(--text-muted); margin-right:6px;">${fl.date}</strong>${fl.label}</span>
                  <strong style="color:${fl.delta >= 0 ? 'var(--col-income)' : 'var(--col-expense)'}; white-space:nowrap;">${fl.delta >= 0 ? '+' : '-'}${fmtNum(Math.abs(fl.delta))}원</strong>
                </div>
              `).join('')}
            </div>`
          : '';
        acctsHtml += `
          <div class="group-acct-block">
            <div class="group-acct-head">
              <span>계좌: ${escapeHtml(acctName)}${isCashGroup && flowsList.length ? ` <button type="button" class="btn-mini" data-toggle-cash-flows="${escapeHtml(instName)}|${escapeHtml(acctName)}" style="margin-left:5px; padding:1px 6px; font-size:10px;">연동내역 ${flowsList.length}건 ▾</button>` : ''}</span>
              <span style="color:${acctBal < 0 ? 'var(--col-expense)' : 'inherit'};">소계 ${fmtNum(acctBal)}원</span>
            </div>
            <div class="detail-table-wrap"><table class="detail-table" style="table-layout:fixed; min-width:520px;">${colGroupHtml}<tbody>
              ${acctItems.map(it => {
                const isDisp = !!it.isDisposed;
                const dBadge = isDisp ? `<span class="disposed-pill ${it.disposeLabel === '만기상환' ? 'matured' : ''}">${it.disposeLabel || '처분완료'}</span>` : '';
                const isInst = group.type === 'deposit' && it.depositType === 'installment' && !!it.sourceAssetTxId;
                const roundInfo = isInst ? ` (${(it.paidRounds || []).length}/${it.totalRounds || 12}회)` : '';
                const typeTag = group.type === 'deposit'
                  ? `<span class="cat-mgr-count">${it.depositType === 'installment' ? '적금' : '예금'} · ${taxLabels[it.taxType || 'normal'] || '과세'}${roundInfo}</span>`
                  : (it.isCmaLinked
                      ? `<span class="cat-mgr-count" style="color:var(--col-asset); border-color:var(--col-asset);">증권 CMA</span>`
                      : (it.hasSnapshot ? `<span class="cat-mgr-count" style="color:var(--col-teal); border-color:var(--col-teal);">기준점</span>` : ''));
                const instHint = isInst ? `<span style="font-size:10px; color:var(--col-teal); font-weight:700; white-space:nowrap;">회차체크▸</span>` : '';
                const netInt = Number(it.netInterest) || Math.round((isDisp ? (it.origPrincipal || 0) : Math.max(0, it.balance)) * ((Number(it.rate) || 0) / 100) * 0.846);
                const lastColHtml = isCashGroup
                  ? (it.isCmaLinked
                      ? `<td><button type="button" class="btn-mini accent cma-sync-trigger" data-cma-sync="${escapeHtml(instName)}|${escapeHtml(acctName)}|${Math.round(Number(it.balance) || 0)}" style="padding:2px 8px; font-size:11px;" title="실제 CMA 잔고 입력 시 차액을 RP/CMA 이자로 자동 정산">잔고맞춤·이자</button></td>`
                      : `<td><button type="button" class="btn-mini accent" data-open-cash-snap="${escapeHtml(instName)}|${escapeHtml(acctName)}|${Math.max(0, Number(it.balance) || 0)}|${Number(it.rate) || 0}" style="padding:2px 8px; font-size:11px;">잔고 갱신</button></td>`)
                  : `<td style="color:var(--col-asset); font-weight:700;">${fmtNum(netInt)}원</td>`;
                const periodSub = (isCashGroup && (it.linkedIn > 0 || it.linkedOut > 0))
                  ? `<div style="font-size:10px; color:var(--text-muted); margin-top:2px;">입금 +${fmtCompact(it.linkedIn)} · 출금 -${fmtCompact(it.linkedOut)}</div>`
                  : ((!isCashGroup && it.payoutBank && it.payoutAccount)
                      ? `<div style="font-size:10px; color:var(--col-teal); font-weight:700; margin-top:2px;">→ ${escapeHtml(it.payoutBank)} ${escapeHtml(it.payoutAccount)} 입금연동</div>`
                      : '');
                const metaRow = (typeTag || dBadge || instHint)
                  ? `<div class="dep-prod-meta">${typeTag}${dBadge}${instHint}</div>`
                  : '';
                return `<tr class="${isDisp ? 'disposed-row' : ''}${isInst ? ' stock-row-clickable' : ''}"${isInst ? ` data-open-inst-tx="${it.sourceAssetTxId}" title="클릭하여 적금 회차별 납입 체크"` : ''}><td class="td-main dep-prod-cell"><div>${escapeHtml(it.product)}</div>${metaRow}</td><td>${escapeHtml(it.period)}${periodSub}</td><td style="color:var(--col-income); font-weight:800;">연 ${Number(it.rate || 0).toFixed(2)}%</td><td class="td-main" style="color:${it.balance < 0 ? 'var(--col-expense)' : 'inherit'};">${fmtNum(it.balance)}원</td>${lastColHtml}</tr>`;
              }).join('')}
            </tbody></table></div>
            ${flowsHtml}
          </div>
        `;
      });
      groupedHtml += `
        <div class="group-inst-card is-collapsible ${isInstExp ? '' : 'collapsed'}" data-inst-state-key="${escapeHtml(instStateKey)}">
          <div class="group-inst-head" title="클릭하여 금융사 내역 접기/펼치기">
            <span><span class="inst-collapse-caret">▼</span>■ ${escapeHtml(instName)}${instCntBadge}</span>
            <span>총 잔액 ${fmtNum(instBal)}원</span>
          </div>
          <div class="group-inst-body">${acctsHtml}</div>
        </div>
      `;
    });

    const cashCutoffIso = typeof getActiveCutoffDateISO === 'function' ? getActiveCutoffDateISO() : getTodayISO();
    const cashRecSection = isCashGroup ? buildReceivableAccountsSectionHtml(cashCutoffIso, 'cash') : { html: '', totalAmt: 0, rows: [] };
    let cashSyncHeaderHtml = '';
    if (isCashGroup && typeof getRegisteredLiquidAccounts === 'function') {
      const regAccts = getRegisteredLiquidAccounts(false, true);
      const secCmaAccts = getRegisteredLiquidAccounts(true, false).filter(a => a.isSecurities);
      const existingKeys = new Set([
        ...visibleItems.map(it => `${it.institution || it.bank}|${it.account}`),
        ...cashRecSection.rows.filter(r => r.hasSnapshot || r.balance > 0 || (r.recentFlows && r.recentFlows.length > 0)).map(r => `${r.bank}|${r.account}`)
      ]);
      const unreg = regAccts.filter(a => !existingKeys.has(`${a.bank}|${a.account}`));
      const secCmaRefHtml = secCmaAccts.length
        ? `<div class="cash-unreg-strip" style="border-style:solid;">
            <span>📌 증권 CMA 예수금은 <strong>유동성 (입출금/CMA)</strong>에 자동 합산되며, 증권 총액에서는 제외되어 중복 합산되지 않습니다.</span>
          </div>`
        : '';
      cashSyncHeaderHtml = `
        <div class="cash-sync-banner">
          <span>🔄 양방향 통장 연동 활성 · 기준일 이후 <strong>수입(+) · 계좌이체/현금(-) · 증권이체(±) · 카드대금(-)</strong> 자동 반영</span>
          <button type="button" class="btn-mini accent" id="openNewCashSnapBtn">+ 잔고 기준점 등록/갱신</button>
        </div>
        <div id="inlineCashSnapSlot"></div>
        <div id="inlineCmaSyncSlot"></div>
        ${unreg.length ? `
          <div class="cash-unreg-strip">
            <span>잔고 미설정 통장 (클릭해 시작 잔액 입력):</span>
            ${unreg.map(a => `<button type="button" class="cash-unreg-chip" data-open-cash-snap="${escapeHtml(a.bank)}|${escapeHtml(a.account)}|0|0">+ ${escapeHtml(a.bank)} ${escapeHtml(a.account)}${a.isReceivable ? ' [미수금]' : ''}</button>`).join('')}
          </div>
        ` : ''}
        ${secCmaRefHtml}
      `;
    }

    const toolbarHtml = `
      <div class="modal-toolbar-row">
        <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
          ${!isCashGroup
            ? `<label class="filter-matured-toggle" title="만기상환·만기해지·중도해지 예적금 숨기기">
                <input type="checkbox" id="depHideMaturedChk" ${hideMatured ? 'checked' : ''} />
                <span>만기 상품 숨기기${maturedCount > 0 ? ` (${maturedCount}건)` : ''}</span>
              </label>`
            : `<span class="sync-status-text">금융사를 눌러 계좌별 잔액을 펼치거나 접을 수 있습니다.</span>`}
        </div>
        <div style="display:flex; gap:5px; flex-wrap:wrap;">
          <button type="button" class="btn-mini" id="depExpandInstsBtn">금융사 전체 펼치기</button>
          <button type="button" class="btn-mini" id="depCollapseInstsBtn">금융사 전체 접기</button>
        </div>
      </div>
    `;

    body.innerHTML = `
      <div class="detail-summary-strip">
        <div class="detail-stat"><div class="detail-stat-label">총 잔액</div><div class="detail-stat-val">${fmtNum(totalBal)}원</div></div>
        ${isCashGroup
          ? `<div class="detail-stat"><div class="detail-stat-label">기준일 이후 연동 입금</div><div class="detail-stat-val" style="color:var(--col-income);">+${fmtNum(totalLinkedIn)}원</div></div>
             <div class="detail-stat"><div class="detail-stat-label">기준일 이후 연동 출금</div><div class="detail-stat-val" style="color:var(--col-expense);">-${fmtNum(totalLinkedOut)}원</div></div>`
          : `<div class="detail-stat"><div class="detail-stat-label">가중평균 이율</div><div class="detail-stat-val" style="color:var(--col-income);">연 ${avgRate.toFixed(2)}%</div></div>
             <div class="detail-stat"><div class="detail-stat-label">예상 세후이자 합계</div><div class="detail-stat-val" style="color:var(--col-asset);">${fmtNum(estNetInterest)}원</div></div>`}
      </div>
      ${toolbarHtml}
      ${cashSyncHeaderHtml}
      <div id="inlineInstRoundsSlot"></div>
      ${visibleItems.length ? `${singleHeaderHtml}${groupedHtml}` : `<div style="padding:18px 8px; text-align:center; color:var(--text-muted); font-size:12.5px;">${(!isCashGroup && hideMatured && maturedCount > 0) ? `현재 유지 중인 예적금이 없습니다. (만기 상품 ${maturedCount}건 숨김 중 — 위 토글을 해제하면 확인할 수 있습니다)` : `등록된 ${isCashGroup ? '통장 잔고' : '예적금'} 내역이 없습니다.`}</div>`}
      ${isCashGroup ? cashRecSection.html : ''}
    `;

    if (isCashGroup) {
      bindCmaSyncTriggersInBody(body);
      bindReceivableAccountsHandlers(body, 'cash');
    }
    // Bind collapsible institution headers + expand/collapse all + hide matured toggle
    body.querySelectorAll('.group-inst-card.is-collapsible > .group-inst-head').forEach(hdr => {
      hdr.addEventListener('click', e => {
        if (e.target && e.target.closest('button, a, input, label')) return;
        const card = hdr.parentElement;
        if (!card) return;
        const nowCollapsed = card.classList.toggle('collapsed');
        const k = card.dataset.instStateKey;
        if (k && typeof setUiPanelExpanded === 'function') setUiPanelExpanded(k, !nowCollapsed);
      });
    });
    const expInstsBtn = body.querySelector('#depExpandInstsBtn');
    if (expInstsBtn) {
      expInstsBtn.addEventListener('click', () => {
        body.querySelectorAll('.group-inst-card.is-collapsible').forEach(c => {
          c.classList.remove('collapsed');
          if (c.dataset.instStateKey && typeof setUiPanelExpanded === 'function') setUiPanelExpanded(c.dataset.instStateKey, true);
        });
      });
    }
    const colInstsBtn = body.querySelector('#depCollapseInstsBtn');
    if (colInstsBtn) {
      colInstsBtn.addEventListener('click', () => {
        body.querySelectorAll('.group-inst-card.is-collapsible').forEach(c => {
          c.classList.add('collapsed');
          if (c.dataset.instStateKey && typeof setUiPanelExpanded === 'function') setUiPanelExpanded(c.dataset.instStateKey, false);
        });
      });
    }
    const depHideChk = body.querySelector('#depHideMaturedChk');
    if (depHideChk) {
      depHideChk.addEventListener('change', () => {
        if (typeof uiSessionState !== 'undefined') uiSessionState.hideMaturedDeposits = !!depHideChk.checked;
        renderAssetDetailModal();
        if (typeof renderAssetRecentLogs === 'function') renderAssetRecentLogs();
      });
    }

    if (group.type === 'deposit') {
      body.querySelectorAll('[data-open-inst-tx]').forEach(row => {
        row.addEventListener('click', () => openInlineInstallmentRoundsEditor(body, row.dataset.openInstTx));
      });
    }
    if (isCashGroup) {
      const openCashSnapEditor = (presetBank = '', presetAcct = '', presetBal = 0, presetRate = 0) => {
        const slot = body.querySelector('#inlineCashSnapSlot');
        if (!slot || typeof getRegisteredLiquidAccounts !== 'function') return;
        const regAccts = getRegisteredLiquidAccounts(false, true);
        const defB = presetBank || (regAccts[0] ? regAccts[0].bank : '현금');
        const defA = presetAcct || (regAccts[0] ? regAccts[0].account : '현금');
        const opts = regAccts.map(a => {
          const val = `${a.bank}|${a.account}`;
          const sel = (a.bank === defB && a.account === defA) ? 'selected' : '';
          return `<option value="${val.replace(/"/g, '&quot;')}" ${sel}>${a.bank} · ${a.account}${a.isReceivable ? ' [미수금]' : ''}</option>`;
        }).join('');
        slot.innerHTML = `
          <div class="cash-snap-editor">
            <div class="card-bill-pay-drawer-head">
              <span>🏦 통장 잔고 기준점 설정 / 갱신</span>
              <button type="button" class="btn-mini" id="closeCashSnapBtn">닫기 ✕</button>
            </div>
            <div class="tax-extra-editor-grid cols-4">
              <div class="tax-extra-field" style="grid-column: span 2;">
                <label>대상 계좌</label>
                <select id="cashSnapAcctSel">${opts}</select>
              </div>
              <div class="tax-extra-field">
                <label>기준일</label>
                <input type="date" id="cashSnapDateInp" value="${getTodayISO()}" style="text-align:left;" />
              </div>
              <div class="tax-extra-field">
                <label>현재 실제 잔액 (원)</label>
                <input type="text" inputmode="numeric" id="cashSnapBalInp" value="${presetBal > 0 ? fmtNum(presetBal) : ''}" placeholder="예: 5,000,000" />
              </div>
            </div>
            <div class="tax-extra-actions">
              <span style="font-size:10.5px; color:var(--text-muted); font-weight:600;">저장 시점 기준의 정확한 잔고로 재설정되며, 이후 입력되는 거래부터 자동 ± 연동됩니다.</span>
              <button type="button" class="btn-mini accent" id="saveCashSnapBtn" style="padding:5px 12px;">잔고 기준점 저장</button>
            </div>
          </div>
        `;
        const bInp = slot.querySelector('#cashSnapBalInp');
        if (bInp) {
          bInp.addEventListener('input', () => {
            const fmt = formatCommaInputStr(bInp.value, false);
            if (bInp.value !== fmt) bInp.value = fmt;
          });
          bInp.focus();
        }
        const cBtn = slot.querySelector('#closeCashSnapBtn');
        if (cBtn) cBtn.addEventListener('click', () => { slot.innerHTML = ''; });
        const sBtn = slot.querySelector('#saveCashSnapBtn');
        if (sBtn) {
          sBtn.addEventListener('click', () => {
            const acctVal = (slot.querySelector('#cashSnapAcctSel') && slot.querySelector('#cashSnapAcctSel').value) || '';
            const [bName, aName] = acctVal.split('|');
            const dt = (slot.querySelector('#cashSnapDateInp') && slot.querySelector('#cashSnapDateInp').value) || getTodayISO();
            const bal = parseNum(slot.querySelector('#cashSnapBalInp') && slot.querySelector('#cashSnapBalInp').value);
            if (!bName || !aName) { showToast('대상 계좌를 선택하세요.'); return; }
            if (typeof saveCashBalanceSnapshot === 'function') {
              saveCashBalanceSnapshot({ bank: bName, account: aName, date: dt, balance: bal, rate: Number(presetRate) || 0 });
            }
            renderAll();
            renderAssetDetailModal();
            showToast(`${bName} ${aName} 잔고 기준점이 ${fmtNum(bal)}원(${dt})으로 설정되었습니다.`);
          });
        }
      };

      const newSnapBtn = body.querySelector('#openNewCashSnapBtn');
      if (newSnapBtn) newSnapBtn.addEventListener('click', () => openCashSnapEditor());
      body.querySelectorAll('[data-open-cash-snap]').forEach(btn => {
        btn.addEventListener('click', () => {
          const [b, a, bal, rt] = (btn.dataset.openCashSnap || '').split('|');
          openCashSnapEditor(b, a, Number(bal) || 0, Number(rt) || 0);
        });
      });
      body.querySelectorAll('[data-toggle-cash-flows]').forEach(btn => {
        btn.addEventListener('click', () => {
          const k = btn.dataset.toggleCashFlows;
          const box = [...body.querySelectorAll('[data-cash-flows]')].find(el => el.dataset.cashFlows === k);
          if (box) {
            const willOpen = box.style.display === 'none';
            box.style.display = willOpen ? '' : 'none';
            if (typeof setUiPanelExpanded === 'function') setUiPanelExpanded(`ast_cash|flows|${k}`, willOpen);
          }
        });
      });
    }
    return;
  }

  if (group.type === 'etc') {
    if (typeof window._etcHideZeroPrepaid !== 'boolean') {
      const ppCheck = (group.prepaidItems || []);
      window._etcHideZeroPrepaid = ppCheck.some(p => p.balance !== 0 || p.linkedCount > 0);
    }
    const cutoffIso = typeof getActiveCutoffDateISO === 'function' ? getActiveCutoffDateISO() : getTodayISO();
    const ppData = typeof computePrepaidAssetAccountsAsOf === 'function'
      ? computePrepaidAssetAccountsAsOf(cutoffIso, null)
      : { rowsMap: new Map(), statsByGroup: [], totalStats: { balance: 0, voucherBalance: 0, pointBalance: 0, discountGain: 0, redeemGain: 0, netVoucherGain: 0, earnedPoints: 0 } };
    const ppAll = [...ppData.rowsMap.values()];
    const ppStats = ppData.statsByGroup || [];
    const ppTotal = ppData.totalStats || {};
    const hideZero = !!window._etcHideZeroPrepaid;

    const allTags = [...new Set(items.flatMap(it => it.tags || []))];
    const filtered = activeHashtagFilter === 'ALL' ? items : items.filter(it => (it.tags || []).includes(activeHashtagFilter));
    const sumCost = filtered.reduce((s, it) => s + (Number(it.qty) || 0) * (Number(it.avgPrice) || 0), 0);
    const sumEval = filtered.reduce((s, it) => s + (Number(it.qty) || 0) * (Number(it.curPrice) || 0), 0);
    const sumGain = sumEval - sumCost, sumRate = sumCost > 0 ? (sumGain / sumCost) * 100 : 0;
    const fxData = typeof computeFxWalletsAsOf === 'function'
      ? computeFxWalletsAsOf(cutoffIso, null)
      : { rowsMap: new Map(), totalEvalKrw: 0, totalCostKrw: 0, totalUnrealizedGain: 0, totalRealizedGain: 0, hasAny: false };
    const fxAll = [...fxData.rowsMap.values()];
    const fxEvalTotal = Math.round(Number(fxData.totalEvalKrw) || 0);
    const fxCostTotal = Math.round(Number(fxData.totalCostKrw) || 0);
    const fxUnGain = Math.round(Number(fxData.totalUnrealizedGain) || 0);
    const fxRealGain = Math.round(Number(fxData.totalRealizedGain) || 0);
    const fxUnRate = fxCostTotal > 0 ? (fxUnGain / fxCostTotal) * 100 : 0;
    const milData = typeof computeMileageWalletsAsOf === 'function'
      ? computeMileageWalletsAsOf(cutoffIso, null)
      : { rowsMap: new Map(), totalMiles: 0, totalEvalKrw: 0, includedEvalKrw: 0, totalExpiredMiles: 0, totalExpiringSoonMiles: 0, unitKrw: 15, includeInNetWorth: false, hasAny: false };
    const milAll = [...milData.rowsMap.values()];
    const milIncludedKrw = Math.round(Number(milData.includedEvalKrw) || 0);
    const etcRecSection = buildReceivableAccountsSectionHtml(cutoffIso, 'etc');
    const recEvalTotal = Math.round(Number(etcRecSection.totalAmt) || 0);
    const grandTotal = Math.round(sumEval) + Math.round(Number(ppTotal.balance) || 0) + fxEvalTotal + milIncludedKrw + recEvalTotal;

    // Subcategory cumulative discount cards
    const discCardsHtml = ppStats.map(gs => {
      if (gs.isPoint) {
        return `<div class="etc-discount-card point-card">
          <div class="etc-discount-card-title"><span>${gs.group}</span><span class="cat-mgr-count" style="color:var(--col-purple);">포인트</span></div>
          <div class="etc-discount-card-main" style="color:var(--col-purple);">잔액 ${fmtNum(gs.balance)}P</div>
          <div class="etc-discount-card-sub">누적적립 +${fmtNum(gs.earnedPoints)}P · 사용 ${fmtCompact(gs.usedAmt)}${(gs.cashbackAmt || 0) > 0 ? ` · 캐시백 ${fmtCompact(gs.cashbackAmt)}` : ''}</div>
        </div>`;
      }
      const nCol = gs.netGain > 0 ? 'var(--col-income)' : (gs.netGain < 0 ? 'var(--col-expense)' : 'var(--text-muted)');
      const isDeptCard = /백화점/.test(String(gs.group || ''));
      const deptCardPriceLink = isDeptCard
        ? `<a href="https://wooh.co.kr/" target="_blank" rel="noopener noreferrer" class="btn-mini" onclick="event.stopPropagation()" style="padding:1px 6px; font-size:10px; text-decoration:none; color:var(--col-teal); border-color:var(--col-teal); line-height:1.3;" title="우현상품권 홈페이지(새 창)에서 백화점상품권 시세 보기">시세보기 ↗</a>`
        : '';
      return `<div class="etc-discount-card">
        <div class="etc-discount-card-title"><span style="display:inline-flex; align-items:center; gap:5px; flex-wrap:wrap;"><span>${gs.group}</span>${deptCardPriceLink}</span><span class="cat-mgr-count">잔액 ${fmtCompact(gs.balance)}</span></div>
        <div class="etc-discount-card-main" style="color:${nCol};">순차익 ${gs.netGain >= 0 ? '+' : '-'}${fmtNum(Math.abs(gs.netGain))}원</div>
        <div class="etc-discount-card-sub">할인 +${fmtCompact(gs.discountGain)} · 환매 ${gs.redeemGain >= 0 ? '+' : '-'}${fmtCompact(Math.abs(gs.redeemGain))}</div>
      </div>`;
    }).join('');

    // Group prepaid items by subcategory
    const byGroup = new Map();
    ppAll.forEach(p => {
      if (hideZero && p.balance === 0 && p.linkedCount === 0 && !p.hasSnapshot) return;
      if (!byGroup.has(p.group)) byGroup.set(p.group, []);
      byGroup.get(p.group).push(p);
    });

    let ppHtml = '';
    byGroup.forEach((rows, gName) => {
      const gIsPt = rows[0] && rows[0].isPoint;
      const gIsDept = /백화점/.test(String(gName || ''));
      const gBal = rows.reduce((s, r) => s + Math.max(0, r.balance), 0);
      const rowsHtml = rows.map(r => {
        const unit = r.isPoint ? 'P' : '원';
        const flows = Array.isArray(r.recentFlows) ? r.recentFlows : [];
        const flowsHtml = flows.length
          ? `<div class="cash-flows-box" data-pp-flows="${r.key.replace(/"/g, '&quot;')}" style="display:none;">
              <div style="font-weight:800; color:var(--text-sub); margin-bottom:4px;">최근 연동 내역 (최대 12건)</div>
              ${flows.map(fl => `<div class="cash-flow-row">
                <span><strong style="color:var(--text-muted); margin-right:6px;">${fl.date}</strong>${fl.label}</span>
                <strong style="color:${fl.delta >= 0 ? 'var(--col-income)' : 'var(--col-expense)'}; white-space:nowrap;">${fl.delta >= 0 ? '+' : '-'}${fmtNum(Math.abs(fl.delta))}${unit}</strong>
              </div>`).join('')}
            </div>`
          : '';
        const metaSub = [
          r.anchorDate ? `기준 ${r.anchorDate.slice(2).replace(/-/g, '.')}` : '미설정',
          r.linkedCount > 0 ? `연동 ${r.linkedCount}건` : '',
          !r.isPoint && r.discountGain !== 0 ? `할인 ${r.discountGain >= 0 ? '+' : '-'}${fmtCompact(Math.abs(r.discountGain))}` : '',
          !r.isPoint && r.redeemGain !== 0 ? `환매 ${r.redeemGain >= 0 ? '+' : '-'}${fmtCompact(Math.abs(r.redeemGain))}` : '',
          r.isPoint && r.earnedPoints > 0 ? `적립 +${fmtCompact(r.earnedPoints)}P` : '',
          r.isPoint && (r.cashbackAmt || 0) > 0 ? `캐시백 ${fmtCompact(r.cashbackAmt)}` : ''
        ].filter(Boolean).join(' · ');

        return `
          <div class="group-acct-block" style="margin-bottom:4px;">
            <div class="group-acct-head" style="flex-wrap:wrap; gap:6px;">
              <span>
                <strong>${r.item}</strong>${(!gIsDept && /백화점/.test(String(r.item || ''))) ? ` <a href="https://wooh.co.kr/" target="_blank" rel="noopener noreferrer" class="btn-mini" onclick="event.stopPropagation()" style="margin-left:4px; padding:1px 6px; font-size:10px; text-decoration:none; color:var(--col-teal); border-color:var(--col-teal); line-height:1.3;" title="우현상품권 홈페이지(새 창)에서 백화점상품권 시세 보기">시세보기 ↗</a>` : ''}
                <span style="font-size:10.5px; color:var(--text-muted); margin-left:6px; font-weight:600;">${metaSub}</span>
                ${flows.length ? `<button type="button" class="btn-mini" data-toggle-pp-flows="${r.key.replace(/"/g, '&quot;')}" style="margin-left:5px; padding:1px 6px; font-size:10px;">내역 ${flows.length}건 ▾</button>` : ''}
              </span>
              <span style="display:inline-flex; align-items:center; gap:5px; flex-wrap:wrap;">
                <strong style="color:${r.balance < 0 ? 'var(--col-expense)' : (r.isPoint ? 'var(--col-purple)' : 'var(--col-teal)')}; font-variant-numeric:tabular-nums;">${fmtNum(r.balance)}${unit}</strong>
                ${r.isPoint
                  ? `<button type="button" class="btn-mini" style="color:var(--col-purple); border-color:var(--col-purple); padding:2px 7px; font-size:10.5px;" data-open-pp-redeem="${r.key.replace(/"/g, '&quot;')}">계좌캐시백</button>`
                  : `<button type="button" class="btn-mini" style="color:var(--col-teal); border-color:var(--col-teal); padding:2px 7px; font-size:10.5px;" data-open-pp-redeem="${r.key.replace(/"/g, '&quot;')}">환매/매도</button>`}
                <button type="button" class="btn-mini accent" style="padding:2px 7px; font-size:10.5px;" data-open-pp-snap="${r.key.replace(/"/g, '&quot;')}">잔고 갱신</button>
              </span>
            </div>
            ${flowsHtml}
          </div>
        `;
      }).join('');
      const deptGroupPriceLink = gIsDept
        ? `<a href="https://wooh.co.kr/" target="_blank" rel="noopener noreferrer" class="btn-mini" onclick="event.stopPropagation()" style="padding:1px 7px; font-size:10.5px; text-decoration:none; color:var(--col-teal); border-color:var(--col-teal); line-height:1.3;" title="우현상품권 홈페이지(새 창)에서 백화점상품권 시세 보기">시세보기 ↗</a>`
        : '';
      const ppGrpKey = `ast_etc|pp_grp|${gName}`;
      const isPpGrpExp = typeof isUiPanelExpanded === 'function' ? isUiPanelExpanded(ppGrpKey) : false;
      ppHtml += `<div class="group-inst-card is-collapsible ${isPpGrpExp ? '' : 'collapsed'}" data-inst-state-key="${escapeHtml(ppGrpKey)}" style="margin-bottom:8px;">
        <div class="group-inst-head" style="${gIsPt ? 'border-left:3px solid var(--col-purple);' : ''}" title="클릭하여 펼치기/접기">
          <span style="display:inline-flex; align-items:center; gap:6px; flex-wrap:wrap;"><span><span class="inst-collapse-caret">▼</span>■ ${escapeHtml(gName)} <span class="cat-mgr-count" style="margin-left:3px;">${rows.length}개</span></span>${deptGroupPriceLink}</span>
          <span style="color:${gIsPt ? 'var(--col-purple)' : 'inherit'};">소계 ${fmtNum(gBal)}${gIsPt ? 'P' : '원'}</span>
        </div>
        <div class="group-inst-body">${rowsHtml}</div>
      </div>`;
    });

    const invHtml = items.length ? `
      <div class="etc-section-head">
        <span>■ 투자성 기타자산 (금현물 · 디지털자산 등)</span>
        <span style="font-size:11px; color:var(--text-muted);">평가 ${fmtNum(sumEval)}원 (<span class="${profitClass(sumGain)}">${profitSign(sumGain)}${fmtNum(Math.abs(sumGain))}원 · ${profitSign(sumRate)}${Math.abs(sumRate).toFixed(2)}%</span>)</span>
      </div>
      <div class="hashtag-filter-bar"><span class="hashtag-filter-label">테마 해시태그</span><button type="button" class="htag-btn ${activeHashtagFilter === 'ALL' ? 'active' : ''}" data-htag="ALL">전체 (${items.length})</button>${allTags.map(t => `<button type="button" class="htag-btn ${activeHashtagFilter === t ? 'active' : ''}" data-htag="${t}">${t}</button>`).join('')}</div>
      <div class="detail-table-wrap" style="border:1px solid var(--border);"><table class="detail-table"><thead><tr><th>종목명 / 구분</th><th>수량</th><th>평단가</th><th>현재가</th><th>평가금액</th><th>수익</th><th>수익률</th></tr></thead><tbody>${buildHoldingsRowsHtml(filtered, group)}</tbody></table></div>
    ` : '';

    const escFx = s => String(s ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const fxCardsHtml = fxAll.length ? fxAll.map(w => {
      const fBalTxt = typeof formatFxAmount === 'function' ? formatFxAmount(w.currency, w.foreignQty) : `${fmtNum(w.foreignQty)} ${w.currency}`;
      const avgRateTxt = typeof formatFxRateDisplay === 'function' ? formatFxRateDisplay(w.currency, w.avgRatePerUnit) : fmtNum(w.avgRatePerUnit);
      const curRateTxt = typeof formatFxRateDisplay === 'function' ? formatFxRateDisplay(w.currency, w.curRatePerUnit) : fmtNum(w.curRatePerUnit);
      const unCol = pnlToneClass(w.unrealizedGain);
      const realTxt = w.realizedGain !== 0
        ? ` · 실현환차손익 <strong class="${pnlToneClass(w.realizedGain)}">${profitSign(w.realizedGain)}${fmtNum(Math.abs(w.realizedGain))}원</strong>`
        : '';
      const evHtml = w.events.length ? `
        <div class="cash-flows-box" data-fx-flows="${escFx(w.key)}" style="display:none;">
          <div style="font-weight:800; color:var(--text-sub); margin-bottom:4px;">외화 거래 · 결제 내역 (총 ${w.events.length}건 · 최신순)</div>
          ${w.events.slice(0, 50).map(ev => {
            const isOut = ev.kind === 'sell' || ev.kind === 'spend';
            const sign = ev.kind === 'snapshot' ? '=' : (isOut ? '-' : '+');
            const fAmtDisp = typeof formatFxAmount === 'function' ? formatFxAmount(ev.currency, ev.foreignAmt) : `${ev.foreignAmt}`;
            const gainChip = ev.kind === 'sell' && ev.realizedGain !== 0
              ? ` <span class="${pnlToneClass(ev.realizedGain)}" style="font-weight:800;">(환차손익 ${profitSign(ev.realizedGain)}${fmtNum(Math.abs(ev.realizedGain))}원)</span>`
              : '';
            const delBtn = (ev.kind === 'buy' || ev.kind === 'sell' || ev.kind === 'snapshot')
              ? `<button type="button" class="btn-mini" data-del-fx-tx="${escFx(ev.id)}" style="padding:1px 5px; font-size:10px; color:var(--col-expense);">삭제</button>`
              : '';
            return `<div class="cash-flow-row">
              <span><strong style="color:var(--text-muted); margin-right:5px;">${ev.date}</strong>${escFx(ev.label)}${gainChip}</span>
              <span style="display:inline-flex; align-items:center; gap:5px; white-space:nowrap;">
                <strong style="color:${ev.kind === 'snapshot' ? 'var(--col-teal)' : (isOut ? 'var(--col-expense)' : 'var(--col-income)')};">${sign}${fAmtDisp}</strong>
                <span style="font-size:10.5px; color:var(--text-muted);">(${fmtNum(ev.krwAmt)}원)</span>
                ${delBtn}
              </span>
            </div>`;
          }).join('')}
        </div>
      ` : '';
      return `
        <div class="fx-wallet-card">
          <div class="fx-wallet-top">
            <div class="fx-wallet-title">
              <span class="fx-cur-badge">${escFx(w.currency)}</span>
              <strong>${escFx(w.bank)} · ${escFx(w.account)}</strong>
              ${w.events.length ? `<button type="button" class="btn-mini" data-toggle-fx-flows="${escFx(w.key)}" style="padding:1px 6px; font-size:10px;">내역 ${w.events.length}건 ▾</button>` : ''}
            </div>
            <div class="fx-wallet-actions">
              <button type="button" class="btn-mini accent" data-open-fx-trade="buy|${escFx(w.key)}">+ 매수</button>
              <button type="button" class="btn-mini" data-open-fx-trade="sell|${escFx(w.key)}" ${w.foreignQty > 0 ? '' : 'disabled'}>- 매도</button>
              <button type="button" class="btn-mini" data-open-fx-trade="snapshot|${escFx(w.key)}">기준점</button>
            </div>
          </div>
          <div class="fx-wallet-nums">
            <div><span class="fx-lbl">보유 외화</span><strong class="fx-big">${fBalTxt}</strong></div>
            <div><span class="fx-lbl">원화 평가액</span><strong>${fmtNum(w.evalKrw)}원</strong></div>
            <div><span class="fx-lbl">평가손익</span><strong class="${unCol}">${profitSign(w.unrealizedGain)}${fmtNum(Math.abs(w.unrealizedGain))}원 (${profitSign(w.unrealizedRate)}${Math.abs(w.unrealizedRate).toFixed(2)}%)</strong></div>
          </div>
          <div class="fx-wallet-sub">평균 매수환율 <strong>${avgRateTxt}</strong> · 현재환율 <strong>${curRateTxt}</strong>${realTxt}</div>
          ${evHtml}
        </div>
      `;
    }).join('') : `<div style="padding:10px 8px; text-align:center; font-size:11.5px; color:var(--text-muted);">등록된 외화계좌가 없습니다. [+ 외화 매수/매도]로 바로 시작하거나 설정에서 외화예금 계좌를 등록하세요.</div>`;

    body.innerHTML = `
      <div class="detail-summary-strip">
        <div class="detail-stat"><div class="detail-stat-label">총 대체/기타자산</div><div class="detail-stat-val">${fmtNum(grandTotal)}원</div></div>
        ${etcRecSection.rows.length ? `<div class="detail-stat"><div class="detail-stat-label">미수금 잔액</div><div class="detail-stat-val" style="color:#d97706;">${fmtNum(recEvalTotal)}원</div></div>` : ''}
        <div class="detail-stat"><div class="detail-stat-label">보유 외화 평가</div><div class="detail-stat-val" style="color:#0891b2;">${fmtNum(fxEvalTotal)}원</div></div>
        <div class="detail-stat"><div class="detail-stat-label">선불 · 상품권 잔액</div><div class="detail-stat-val" style="color:var(--col-teal);">${fmtNum(ppTotal.voucherBalance || 0)}원</div></div>
        <div class="detail-stat"><div class="detail-stat-label">카드 포인트 잔액</div><div class="detail-stat-val" style="color:var(--col-purple);">${fmtNum(ppTotal.pointBalance || 0)}P</div></div>
      </div>

      ${etcRecSection.html}

      <div class="etc-section-head">
        <span>■ 외화 지갑 (USD · JPY · EUR) <span style="font-size:10.5px; color:var(--text-muted); font-weight:600;">${state.fxRatesSyncedAt ? `환율 ${state.fxRatesSyncedAt}` : '매도 환차익 → 양도·기타소득 자동반영'}</span></span>
        <div style="display:flex; gap:5px; flex-wrap:wrap;">
          <button type="button" class="btn-mini" id="etcSyncFxRatesBtn">${typeof UI_ICON_SYNC_SVG !== 'undefined' ? UI_ICON_SYNC_SVG : ''} 환율 동기화</button>
          <button type="button" class="btn-mini accent" id="openNewFxTradeBtn">+ 외화 매수/매도</button>
        </div>
      </div>
      ${(fxEvalTotal > 0 || fxRealGain !== 0) ? `
        <div class="fx-summary-strip">
          <span>평가손익 <strong class="${pnlToneClass(fxUnGain)}">${profitSign(fxUnGain)}${fmtNum(Math.abs(fxUnGain))}원 (${profitSign(fxUnRate)}${Math.abs(fxUnRate).toFixed(2)}%)</strong></span>
          <span>누적 실현 환차손익 <strong class="${pnlToneClass(fxRealGain)}">${profitSign(fxRealGain)}${fmtNum(Math.abs(fxRealGain))}원</strong></span>
          <span style="color:var(--text-muted);">현지결제는 <strong>입력→지출 [외화계좌]</strong></span>
        </div>
      ` : ''}
      <div id="inlineFxEditorSlot"></div>
      <div class="fx-wallets-wrap">${fxCardsHtml}</div>

      <div class="etc-section-head" style="margin-top:12px;">
        <span>■ 항공사 마일리지 <span style="font-size:10.5px; color:var(--text-muted); font-weight:600;">(기준 ${milData.unitKrw}원/M · 선입선출 유효기간 · ${milData.includeInNetWorth ? '순자산 합산 ON' : '참고용 · 순자산 미합산'})</span></span>
        <div style="display:flex; gap:5px; align-items:center; flex-wrap:wrap;">
          <label class="etc-zero-toggle" title="켜면 마일리지 원화 환산가치가 대체/기타자산 및 총자산·순자산에 합산됩니다"><input type="checkbox" id="etcIncludeMileageChk" ${milData.includeInNetWorth ? 'checked' : ''} /> 순자산 합산</label>
          <button type="button" class="btn-mini accent" id="openNewMileageBtn">+ 마일리지 적립/사용</button>
        </div>
      </div>
      ${milData.totalMiles > 0 ? `
        <div class="fx-summary-strip">
          <span>총 유효 마일 <strong style="color:#0284c7;">${fmtNum(milData.totalMiles)}M</strong></span>
          <span>환산가치 <strong>${fmtNum(milData.totalEvalKrw)}원</strong> <span style="font-size:10.5px; color:var(--text-muted);">(${milData.includeInNetWorth ? '순자산 포함' : '순자산 미포함'})</span></span>
          ${milData.totalExpiringSoonMiles > 0 ? `<span style="color:var(--col-expense); font-weight:800;">1년내 소멸임박 ${fmtNum(milData.totalExpiringSoonMiles)}M</span>` : `<span style="color:var(--text-muted);">단가 변경: 설정 › 세율·기준비율</span>`}
        </div>
      ` : ''}
      <div id="inlineMileageEditorSlot"></div>
      <div class="fx-wallets-wrap">${milAll.length ? milAll.map(mw => {
        const expPillsHtml = mw.expiryByYear.length
          ? mw.expiryByYear.map(yb => `<span class="cat-mgr-count" style="margin-right:4px; margin-top:2px;${yb.isSoon ? ' color:var(--col-expense); border-color:var(--col-expense); font-weight:800;' : ''}">${escFx(yb.shortLabel)} ${fmtNum(yb.miles)}M</span>`).join('')
          : '<span style="color:var(--text-muted);">유효 잔여 마일 없음</span>';
        const nextExpHtml = mw.nextExpiryDate
          ? (mw.nextExpiryDDay !== null && mw.nextExpiryDDay <= 365
              ? `<strong style="color:var(--col-expense);">${mw.nextExpiryDate.slice(2).replace(/-/g, '.')} (D-${mw.nextExpiryDDay})</strong>`
              : `<strong>${mw.nextExpiryDate.slice(2).replace(/-/g, '.')} (${fmtCompact(mw.nextExpiryMiles)}M)</strong>`)
          : `<strong style="color:var(--text-muted);">${mw.validMiles > 0 ? '무기한' : '-'}</strong>`;
        const expiredNote = mw.expiredMiles > 0 ? ` · <span style="color:var(--text-muted);">소멸완료 ${fmtNum(mw.expiredMiles)}M</span>` : '';
        const evHtml = mw.events.length ? `
          <div class="cash-flows-box" data-mil-flows="${escFx(mw.key)}" style="display:none;">
            <div style="font-weight:800; color:var(--text-sub); margin-bottom:4px;">마일리지 적립 · 사용 내역 (총 ${mw.events.length}건 · 최신순)</div>
            ${mw.events.slice(0, 50).map(ev => {
              const isUse = ev.kind === 'use';
              const expTag = !isUse
                ? (ev.expDate ? ` · 만기 ${ev.expDate.slice(2).replace(/-/g, '.')}` : ' · 무기한')
                : '';
              const remTag = !isUse
                ? (ev.isExpired
                    ? ` <span style="font-size:10px; color:var(--col-expense); font-weight:700;">(소멸 ${fmtNum(ev.remMiles)}M)</span>`
                    : (ev.remMiles < ev.miles
                        ? ` <span style="font-size:10px; color:var(--text-muted);">(잔여 ${fmtNum(ev.remMiles)}M)</span>`
                        : ''))
                : '';
              return `<div class="cash-flow-row">
                <span><strong style="color:var(--text-muted); margin-right:5px;">${ev.date}</strong>${escFx(ev.memo)}${expTag}${remTag}</span>
                <span style="display:inline-flex; align-items:center; gap:5px; white-space:nowrap;">
                  <strong style="color:${isUse ? 'var(--col-expense)' : '#0284c7'};">${isUse ? '-' : '+'}${fmtNum(ev.miles)}M</strong>
                  <span style="font-size:10.5px; color:var(--text-muted);">(${fmtCompact(Math.round(ev.miles * mw.unitKrw))}원)</span>
                  <button type="button" class="btn-mini" data-del-mil-tx="${escFx(ev.id)}" style="padding:1px 5px; font-size:10px; color:var(--col-expense);">삭제</button>
                </span>
              </div>`;
            }).join('')}
          </div>
        ` : '';
        return `
          <div class="fx-wallet-card" style="border-left:3px solid #0284c7;">
            <div class="fx-wallet-top">
              <div class="fx-wallet-title">
                <span class="fx-cur-badge" style="background:color-mix(in srgb, #0284c7 14%, transparent); color:#0284c7;">마일</span>
                <strong>${escFx(mw.airline)}</strong>
                ${mw.events.length ? `<button type="button" class="btn-mini" data-toggle-mil-flows="${escFx(mw.key)}" style="padding:1px 6px; font-size:10px;">내역 ${mw.events.length}건 ▾</button>` : ''}
              </div>
              <div class="fx-wallet-actions">
                <button type="button" class="btn-mini accent" data-open-mil-tx="acquire|${escFx(mw.airline)}">+ 적립</button>
                <button type="button" class="btn-mini" data-open-mil-tx="dispose|${escFx(mw.airline)}" ${mw.validMiles > 0 ? '' : 'disabled'}>- 사용</button>
              </div>
            </div>
            <div class="fx-wallet-nums">
              <div><span class="fx-lbl">유효 보유 마일</span><strong class="fx-big" style="color:#0284c7;">${fmtNum(mw.validMiles)}M</strong></div>
              <div><span class="fx-lbl">환산가치 (${mw.unitKrw}원/M)</span><strong>${fmtNum(mw.evalKrw)}원</strong></div>
              <div><span class="fx-lbl">가장 빠른 만료</span>${nextExpHtml}</div>
            </div>
            <div class="fx-wallet-sub" style="display:flex; flex-wrap:wrap; align-items:center; gap:3px;">
              <span>연도별 잔여:</span> ${expPillsHtml}${expiredNote}
            </div>
            ${evHtml}
          </div>
        `;
      }).join('') : `<div style="padding:10px 8px; text-align:center; font-size:11.5px; color:var(--text-muted);">등록된 항공사 마일리지가 없습니다. [+ 마일리지 적립/사용]으로 보유 마일과 만료일을 등록해 보세요.</div>`}</div>

      <div class="etc-section-head" style="margin-top:12px;">
        <span>■ 중분류별 누적 할인 · 환매차익 · 적립 요약 <span style="font-size:10.5px; color:var(--text-muted); font-weight:600;">(소득 미포함 · 누적 순차익 ${profitSign(ppTotal.netVoucherGain || 0)}${fmtNum(Math.abs(ppTotal.netVoucherGain || 0))}원)</span></span>
      </div>
      <div class="etc-discount-grid">${discCardsHtml || '<div style="font-size:12px; color:var(--text-muted);">등록된 항목이 없습니다.</div>'}</div>

      <div class="cash-sync-banner">
        <span>🔄 충전은 <strong>입력 → 지출 [충전]</strong> · 사용은 <strong>결제수단 [상품권/선불 · 포인트]</strong> · 포인트 적립은 <strong>카드 [대금출금]</strong></span>
        <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">
          <label class="etc-zero-toggle"><input type="checkbox" id="etcHideZeroChk" ${hideZero ? 'checked' : ''} /> 0원 항목 숨기기</label>
          <button type="button" class="btn-mini accent" id="openNewPrepaidSnapBtn">+ 잔고 기준점</button>
        </div>
      </div>
      <div id="inlinePrepaidEditorSlot"></div>
      ${ppHtml || `<div style="padding:14px 8px; text-align:center; color:var(--text-muted); font-size:12px;">표시할 상품권·포인트 항목이 없습니다. ${hideZero ? "'0원 항목 숨기기'를 해제해 시작 잔액을 입력해 보세요." : ''}</div>`}
      ${invHtml}
    `;

    body.querySelectorAll('.group-inst-card.is-collapsible > .group-inst-head').forEach(hdr => {
      hdr.addEventListener('click', e => {
        if (e.target && e.target.closest('button, a, input, label')) return;
        const card = hdr.parentElement;
        if (!card) return;
        const nowCollapsed = card.classList.toggle('collapsed');
        const k = card.dataset.instStateKey;
        if (k && typeof setUiPanelExpanded === 'function') setUiPanelExpanded(k, !nowCollapsed);
      });
    });

    const chkEl = body.querySelector('#etcHideZeroChk');
    if (chkEl) {
      chkEl.addEventListener('change', () => {
        window._etcHideZeroPrepaid = chkEl.checked;
        renderAssetDetailModal();
      });
    }

    const openPrepaidSnapDrawer = (presetGroup = '', presetItem = '') => {
      const slot = body.querySelector('#inlinePrepaidEditorSlot');
      if (!slot) return;
      const catOpts = ppAll.map(p => {
        const sel = (p.group === presetGroup && p.item === presetItem) ? 'selected' : '';
        return `<option value="${p.key.replace(/"/g, '&quot;')}" ${sel}>${p.group} › ${p.item} (현재 ${fmtNum(p.balance)}${p.isPoint ? 'P' : '원'})</option>`;
      }).join('');
      const targetObj = ppAll.find(p => p.group === presetGroup && p.item === presetItem) || ppAll[0];
      slot.innerHTML = `
        <div class="etc-inline-drawer">
          <div class="card-bill-pay-drawer-head">
            <span>🎟️ 상품권 · 포인트 잔고 기준점 설정 / 갱신</span>
            <button type="button" class="btn-mini" id="closePpDrawerBtn">닫기 ✕</button>
          </div>
          <div class="tax-extra-editor-grid cols-4">
            <div class="tax-extra-field" style="grid-column: span 2;">
              <label>대상 상품권 / 포인트</label>
              <select id="ppSnapTargetSel">${catOpts}</select>
            </div>
            <div class="tax-extra-field">
              <label>기준일</label>
              <input type="date" id="ppSnapDateInp" value="${getTodayISO()}" style="text-align:left;" />
            </div>
            <div class="tax-extra-field">
              <label>현재 실제 잔액 (원/P)</label>
              <input type="text" inputmode="numeric" id="ppSnapBalInp" value="${targetObj && targetObj.balance > 0 ? fmtNum(targetObj.balance) : ''}" placeholder="예: 150,000" />
            </div>
          </div>
          <div class="tax-extra-actions">
            <span style="font-size:10.5px; color:var(--text-muted); font-weight:600;">기준점 이후 입력되는 충전·사용·환매·포인트적립만 잔액에 자동 ± 반영됩니다. (누적 차익은 유지)</span>
            <button type="button" class="btn-mini accent" id="savePpSnapBtn" style="padding:5px 12px;">기준점 저장</button>
          </div>
        </div>
      `;
      const bInp = slot.querySelector('#ppSnapBalInp');
      if (bInp) {
        bInp.addEventListener('input', () => { const f = formatCommaInputStr(bInp.value, false); if (bInp.value !== f) bInp.value = f; });
        bInp.focus();
      }
      slot.querySelector('#closePpDrawerBtn').addEventListener('click', () => { slot.innerHTML = ''; });
      slot.querySelector('#savePpSnapBtn').addEventListener('click', () => {
        const val = slot.querySelector('#ppSnapTargetSel').value || '';
        const [gg, ii] = val.split('|');
        const dt = slot.querySelector('#ppSnapDateInp').value || getTodayISO();
        const bal = parseNum(slot.querySelector('#ppSnapBalInp').value);
        if (!gg || !ii) return;
        savePrepaidBalanceSnapshot({ group: gg, item: ii, date: dt, balance: bal });
        renderAll();
        renderAssetDetailModal();
        showToast(`${gg} › ${ii} 잔고 기준점이 ${fmtNum(bal)}으로 설정되었습니다.`);
      });
    };

    const openPrepaidRedeemDrawer = (presetGroup, presetItem) => {
      const slot = body.querySelector('#inlinePrepaidEditorSlot');
      if (!slot) return;
      const targetObj = ppAll.find(p => p.group === presetGroup && p.item === presetItem) || ppAll.find(p => !p.isPoint) || ppAll[0];
      if (!targetObj) return;
      const isPointMode = !!targetObj.isPoint;
      const bankAccts = typeof getRegisteredLiquidAccounts === 'function' ? getRegisteredLiquidAccounts(true) : [];
      const defBank = (isPointMode && typeof getDefaultCardBillAccount === 'function')
        ? getDefaultCardBillAccount(targetObj.item)
        : null;
      const defBankKey = defBank ? `${defBank.bank}|${defBank.account}` : '';
      const bankOpts = `<option value="">입금 계좌 선택 안함</option>` + bankAccts.map(a => {
        const val = `${a.bank}|${a.account}`;
        const sel = (isPointMode && val === defBankKey) ? 'selected' : '';
        const live = typeof getLiveCashBalanceForAccount === 'function' ? getLiveCashBalanceForAccount(a.bank, a.account) : null;
        return `<option value="${val.replace(/"/g, '&quot;')}" ${sel}>${a.bank} · ${a.account}${a.isSecurities ? ' [CMA]' : ''}${live ? ` (잔고 ${fmtNum(live.balance)}원)` : ''}</option>`;
      }).join('');
      const targetPool = ppAll.filter(p => !!p.isPoint === isPointMode);
      const targetOpts = targetPool.map(p => {
        const sel = (p.key === targetObj.key) ? 'selected' : '';
        const u = p.isPoint ? 'P' : '원';
        return `<option value="${p.key.replace(/"/g, '&quot;')}" ${sel}>${p.group} › ${p.item} (잔액 ${fmtNum(p.balance)}${u})</option>`;
      }).join('');
      const initBalStr = targetObj.balance > 0 ? fmtNum(targetObj.balance) : '';
      slot.innerHTML = `
        <div class="etc-inline-drawer ${isPointMode ? '' : 'redeem-drawer'}">
          <div class="card-bill-pay-drawer-head">
            <span>${isPointMode ? '💰 카드 포인트 계좌캐시백 (현금 입금)' : '💸 상품권 환매 / 매도 (현금화)'}</span>
            <button type="button" class="btn-mini" id="closePpRedeemBtn">닫기 ✕</button>
          </div>
          <div class="tax-extra-editor-grid cols-4">
            <div class="tax-extra-field">
              <label>${isPointMode ? '대상 카드사 포인트' : '환매 대상 상품권'}</label>
              <select id="ppRedeemTargetSel">${targetOpts}</select>
            </div>
            <div class="tax-extra-field">
              <label>${isPointMode ? '캐시백 입금일' : '환매일'}</label>
              <input type="date" id="ppRedeemDateInp" value="${getTodayISO()}" style="text-align:left;" />
            </div>
            <div class="tax-extra-field">
              <label>${isPointMode ? '차감 포인트 (P)' : '차감 액면가 (원)'}</label>
              <input type="text" inputmode="numeric" id="ppRedeemFaceInp" value="${initBalStr}" placeholder="${isPointMode ? '30,000' : '100,000'}" />
            </div>
            <div class="tax-extra-field">
              <label>${isPointMode ? '계좌 입금액 (원 · 1:1 자동)' : '실입금 현금 (원)'}</label>
              <input type="text" inputmode="numeric" id="ppRedeemRecvInp" value="${isPointMode ? initBalStr : ''}" placeholder="${isPointMode ? '30,000' : '예: 92,000'}" />
            </div>
          </div>
          <div class="tax-extra-editor-grid" style="margin-top:7px;">
            <div class="tax-extra-field">
              <label>입금 통장 / CMA 계좌 (잔고 + 연동)</label>
              <select id="ppRedeemBankSel">${bankOpts}</select>
            </div>
            <div class="tax-extra-field">
              <label>메모 (선택)</label>
              <input type="text" id="ppRedeemMemoInp" placeholder="${isPointMode ? '예: 카드 포인트 계좌 캐시백 입금' : '예: 컬쳐랜드 현금화 (수수료 8%)'}" style="text-align:left;" />
            </div>
          </div>
          <div id="ppRedeemPreviewTxt" style="font-size:11.5px; font-weight:700; color:var(--text-sub); margin-top:7px;"></div>
          <div class="tax-extra-actions">
            <span style="font-size:10.5px; color:var(--text-muted); font-weight:600;">${isPointMode ? '포인트 잔고에서 차감되고 선택한 통장/CMA 잔고에 입금됩니다. (소득 중복 집계 안 됨)' : '환매차액(실입금 - 액면가)은 소득에 잡히지 않고 대체/기타자산 순차익에 반영됩니다.'}</span>
            <button type="button" class="btn-mini accent" id="savePpRedeemBtn" style="padding:5px 12px;">${isPointMode ? '계좌캐시백 반영' : '환매/매도 반영'}</button>
          </div>
        </div>
      `;
      const tSel = slot.querySelector('#ppRedeemTargetSel');
      const fEl = slot.querySelector('#ppRedeemFaceInp');
      const rEl = slot.querySelector('#ppRedeemRecvInp');
      const pTxt = slot.querySelector('#ppRedeemPreviewTxt');
      let recvManualEdited = !isPointMode;
      const updPrev = () => {
        const fv = parseNum(fEl.value);
        const rv = parseNum(rEl.value);
        const diff = rv - fv;
        if (isPointMode) {
          pTxt.innerHTML = fv > 0
            ? `포인트 <strong style="color:var(--col-purple);">-${fmtNum(fv)}P</strong> 차감 → 선택 계좌 <strong style="color:var(--col-teal);">+${fmtNum(rv)}원</strong> 입금${diff !== 0 ? ` (<span style="color:${diff > 0 ? 'var(--col-income)' : 'var(--col-expense)'};">차액 ${diff > 0 ? '+' : '-'}${fmtNum(Math.abs(diff))}원</span>)` : ' (1:1 자산 이동)'}`
            : '';
        } else {
          const pct = fv > 0 ? ((diff / fv) * 100).toFixed(2) : '0.00';
          pTxt.innerHTML = fv > 0
            ? `환매 차액: <strong style="color:${diff >= 0 ? 'var(--col-income)' : 'var(--col-expense)'};">${diff >= 0 ? '+' : '-'}${fmtNum(Math.abs(diff))}원 (${diff >= 0 ? '+' : ''}${pct}%)</strong> · 선택 통장으로 <strong>+${fmtNum(rv)}원</strong> 입금`
            : '';
        }
      };
      fEl.addEventListener('input', () => {
        const fmt = formatCommaInputStr(fEl.value, false);
        if (fEl.value !== fmt) fEl.value = fmt;
        if (isPointMode && !recvManualEdited) rEl.value = fmt;
        updPrev();
      });
      rEl.addEventListener('input', () => {
        const fmt = formatCommaInputStr(rEl.value, false);
        if (rEl.value !== fmt) rEl.value = fmt;
        if (isPointMode) recvManualEdited = true;
        updPrev();
      });
      if (tSel && isPointMode) {
        tSel.addEventListener('change', () => {
          const selObj = ppAll.find(p => p.key === tSel.value);
          if (selObj) {
            const bStr = selObj.balance > 0 ? fmtNum(selObj.balance) : '';
            fEl.value = bStr;
            recvManualEdited = false;
            rEl.value = bStr;
            updPrev();
          }
        });
      }
      (isPointMode ? fEl : rEl).focus();
      updPrev();
      slot.querySelector('#closePpRedeemBtn').addEventListener('click', () => { slot.innerHTML = ''; });
      slot.querySelector('#savePpRedeemBtn').addEventListener('click', () => {
        const tVal = tSel.value || '';
        const [gg, ii] = tVal.split('|');
        const dt = slot.querySelector('#ppRedeemDateInp').value || getTodayISO();
        const fv = parseNum(fEl.value);
        const rv = parseNum(rEl.value);
        const bVal = slot.querySelector('#ppRedeemBankSel').value || '';
        const [pb, pa] = bVal ? bVal.split('|') : ['', ''];
        const memo = (slot.querySelector('#ppRedeemMemoInp').value || '').trim();
        if (!gg || !ii || !(fv > 0)) {
          showToast(isPointMode ? '카드사와 차감 포인트를 입력하세요.' : '상품권과 액면가를 입력하세요.');
          return;
        }
        if (isPointMode && !(rv > 0)) {
          showToast('계좌 입금액을 입력하세요.');
          return;
        }
        saveVoucherRedeem({ group: gg, item: ii, date: dt, faceValue: fv, cashReceived: rv, payoutBank: pb, payoutAccount: pa, isPointCashback: isPointMode, memo });
        renderAll();
        renderAssetDetailModal();
        showToast(isPointMode
          ? `${ii} ${fmtNum(fv)}P 계좌캐시백 완료 (${pb ? `${pb} ` : ''}+${fmtNum(rv)}원 입금)`
          : `${ii} ${fmtNum(fv)}원 환매 완료 (실입금 ${fmtNum(rv)}원${pb ? ` → ${pb}` : ''})`);
      });
    };

    const newSnapBtn = body.querySelector('#openNewPrepaidSnapBtn');
    if (newSnapBtn) newSnapBtn.addEventListener('click', () => openPrepaidSnapDrawer());
    body.querySelectorAll('[data-open-pp-snap]').forEach(btn => {
      btn.addEventListener('click', () => {
        const [gg, ii] = (btn.dataset.openPpSnap || '').split('|');
        openPrepaidSnapDrawer(gg, ii);
      });
    });
    body.querySelectorAll('[data-open-pp-redeem]').forEach(btn => {
      btn.addEventListener('click', () => {
        const [gg, ii] = (btn.dataset.openPpRedeem || '').split('|');
        openPrepaidRedeemDrawer(gg, ii);
      });
    });
    body.querySelectorAll('[data-toggle-pp-flows]').forEach(btn => {
      btn.addEventListener('click', () => {
        const k = btn.dataset.togglePpFlows;
        const box = body.querySelector(`[data-pp-flows="${k.replace(/"/g, '\"')}"]`);
        if (box) box.style.display = box.style.display === 'none' ? '' : 'none';
      });
    });

    // FX Wallet Drawer & Events (v36.86)
    const openFxTradeDrawer = (mode = 'buy', presetKey = '') => {
      const slot = body.querySelector('#inlineFxEditorSlot');
      if (!slot) return;
      const curList = Object.values(typeof FX_CURRENCY_META !== 'undefined' ? FX_CURRENCY_META : {});
      const targetW = fxAll.find(w => w.key === presetKey) || fxAll[0] || null;
      const curCode = (targetW && targetW.currency) || 'USD';
      const curMeta = typeof getFxCurrencyMeta === 'function' ? getFxCurrencyMeta(curCode) : { code: 'USD', unit: 1, defaultPerUnit: 1420 };
      const initPerUnit = (targetW && targetW.curRatePerUnit > 0) ? targetW.curRatePerUnit : (Number(state.fxRatesCache && state.fxRatesCache[curCode]) || curMeta.defaultPerUnit);
      const initDispRate = (initPerUnit * curMeta.unit).toFixed(2);

      // Build KRW counter-account options (liquid bank accounts + CMA)
      const krwOpts = [{ val: '', label: '원화 통장 미연동 (외화만 기록)' }];
      if (typeof getRegisteredLiquidAccounts === 'function') {
        getRegisteredLiquidAccounts(true).forEach(a => {
          const val = `${a.bank}|${a.account}`;
          if (!krwOpts.some(o => o.val === val)) krwOpts.push({ val, label: `${a.bank} · ${a.account}` });
        });
      }

      const acctOptsHtml = fxAll.map(w => `<option value="${escFx(w.key)}" ${targetW && w.key === targetW.key ? 'selected' : ''}>${escFx(w.bank)} · ${escFx(w.account)} (${w.currency})</option>`).join('')
        + `<option value="__CUSTOM__">+ 새 외화계좌 직접 입력</option>`;

      const modeTitle = mode === 'sell' ? '외화 매도 · 재환전 (외화 → 원화)' : (mode === 'snapshot' ? '보유 외화 기준점 설정' : '외화 매수 · 환전 (원화 → 외화)');
      slot.innerHTML = `
        <div class="etc-inline-drawer" style="border-left:3.5px solid #0891b2; margin-bottom:9px;">
          <div class="card-bill-pay-drawer-head">
            <span>💱 ${modeTitle}</span>
            <button type="button" class="btn-mini" id="closeFxDrawerBtn">닫기 ✕</button>
          </div>
          <div class="svc-seg" id="fxModeSeg" style="margin-bottom:8px;">
            <button type="button" class="svc-seg-btn ${mode === 'buy' ? 'active' : ''}" data-fx-mode="buy">매수 (원화→외화)</button>
            <button type="button" class="svc-seg-btn ${mode === 'sell' ? 'active' : ''}" data-fx-mode="sell">매도/재환전 (외화→원화)</button>
            <button type="button" class="svc-seg-btn ${mode === 'snapshot' ? 'active' : ''}" data-fx-mode="snapshot">보유 기준점</button>
          </div>
          <div class="tax-extra-editor-grid cols-4">
            <div class="tax-extra-field" style="grid-column: span 2;">
              <label>대상 외화계좌</label>
              <select id="fxAcctSel">${acctOptsHtml}</select>
            </div>
            <div class="tax-extra-field">
              <label>통화</label>
              <select id="fxCurSel">
                ${curList.map(c => `<option value="${c.code}" ${c.code === curCode ? 'selected' : ''}>${c.code} (${c.name}${c.unit === 100 ? '·100단위' : ''})</option>`).join('')}
              </select>
            </div>
            <div class="tax-extra-field">
              <label>거래일</label>
              <input type="date" id="fxDateInp" value="${getTodayISO()}" style="text-align:left;" />
            </div>
            <div class="tax-extra-field" id="fxCustomBankWrap" style="${fxAll.length ? 'display:none;' : ''}">
              <label>은행명</label>
              <input type="text" id="fxCustomBankInp" placeholder="예: 신한은행" style="text-align:left;" />
            </div>
            <div class="tax-extra-field" id="fxCustomAcctWrap" style="${fxAll.length ? 'display:none;' : ''}">
              <label>외화계좌명</label>
              <input type="text" id="fxCustomAcctInp" placeholder="예: 유로계좌" style="text-align:left;" />
            </div>
            <div class="tax-extra-field">
              <label id="fxForeignLbl">외화 금액 (${curCode})</label>
              <input type="text" inputmode="decimal" id="fxForeignInp" placeholder="0" />
            </div>
            <div class="tax-extra-field">
              <label id="fxRateLbl">적용 환율 (${curMeta.unit === 100 ? `원/100${curCode}` : '원'})</label>
              <input type="text" inputmode="decimal" id="fxRateInp" value="${initDispRate}" />
            </div>
            <div class="tax-extra-field">
              <label id="fxKrwLbl">${mode === 'sell' ? '입금 원화 (원)' : (mode === 'snapshot' ? '매입 원가 (원)' : '결제 원화 (원)')}</label>
              <input type="text" inputmode="numeric" id="fxKrwInp" placeholder="0" />
            </div>
            <div class="tax-extra-field" id="fxCounterWrap" style="${mode === 'snapshot' ? 'display:none;' : ''}">
              <label>${mode === 'sell' ? '원화 입금통장 (연동)' : '원화 출금통장 (연동)'}</label>
              <select id="fxCounterSel">${krwOpts.map(o => `<option value="${escFx(o.val)}">${escFx(o.label)}</option>`).join('')}</select>
            </div>
            <div class="tax-extra-field" style="grid-column: span 2;">
              <label>메모 (선택)</label>
              <input type="text" id="fxMemoInp" placeholder="예: 여행 환전, 환율 우대 90% 등" style="text-align:left;" />
            </div>
          </div>
          <div id="fxTradePreview" style="margin-top:6px; font-size:11px; font-weight:700; color:var(--col-teal);"></div>
          <div class="tax-extra-actions" style="margin-top:8px;">
            <span style="font-size:10.5px; color:var(--text-muted);">매도 시 평균 매수환율 대비 실현 환차익이 <strong>양도·기타소득 › 외화 환차익</strong>에 자동 합산됩니다.</span>
            <button type="button" class="btn-mini accent" id="fxSaveTradeBtn" style="padding:5px 14px;">저장하기</button>
          </div>
        </div>
      `;

      let activeMode = mode;
      const acctSel = slot.querySelector('#fxAcctSel');
      const curSel = slot.querySelector('#fxCurSel');
      const fInp = slot.querySelector('#fxForeignInp');
      const rInp = slot.querySelector('#fxRateInp');
      const kInp = slot.querySelector('#fxKrwInp');
      const prevEl = slot.querySelector('#fxTradePreview');

      const getActiveWallet = () => fxAll.find(w => w.key === acctSel.value) || null;
      const syncLabelsAndPreview = () => {
        const c = curSel.value || 'USD';
        const cm = getFxCurrencyMeta(c);
        slot.querySelector('#fxForeignLbl').textContent = `외화 금액 (${c})`;
        slot.querySelector('#fxRateLbl').textContent = `적용 환율 (${cm.unit === 100 ? `원/100${c}` : '원'})`;
        const isCust = acctSel.value === '__CUSTOM__';
        slot.querySelector('#fxCustomBankWrap').style.display = isCust ? '' : 'none';
        slot.querySelector('#fxCustomAcctWrap').style.display = isCust ? '' : 'none';

        const fAmt = parseNum(fInp.value) || 0;
        const krwAmt = parseNum(kInp.value) || 0;
        const w = getActiveWallet();
        if (activeMode === 'sell' && w && fAmt > 0 && krwAmt > 0) {
          const estCost = Math.round(fAmt * (w.avgRatePerUnit || 0));
          const estGain = krwAmt - estCost;
          prevEl.innerHTML = `보유 ${formatFxAmount(w.currency, w.foreignQty)} (평균 ${formatFxRateDisplay(w.currency, w.avgRatePerUnit)}) → 매도 원가 ${fmtNum(estCost)}원 · <span class="${pnlToneClass(estGain)}">예상 실현 환차손익 ${profitSign(estGain)}${fmtNum(Math.abs(estGain))}원</span>${estGain > 0 ? ' (외화 환차익 자동반영)' : ''}`;
        } else if (w) {
          prevEl.textContent = `현재 보유: ${formatFxAmount(w.currency, w.foreignQty)} · 평균환율 ${formatFxRateDisplay(w.currency, w.avgRatePerUnit)}`;
        } else {
          prevEl.textContent = '';
        }
      };

      const recalcKrw = () => {
        const cm = getFxCurrencyMeta(curSel.value);
        const fAmt = parseNum(fInp.value) || 0;
        const dispR = parseNum(rInp.value) || 0;
        if (fAmt > 0 && dispR > 0) {
          kInp.value = fmtNum(Math.round(fAmt * (dispR / cm.unit)));
        }
        syncLabelsAndPreview();
      };
      const recalcRate = () => {
        const cm = getFxCurrencyMeta(curSel.value);
        const fAmt = parseNum(fInp.value) || 0;
        const krw = parseNum(kInp.value) || 0;
        if (fAmt > 0 && krw > 0) {
          rInp.value = ((krw / fAmt) * cm.unit).toFixed(2);
        }
        syncLabelsAndPreview();
      };

      slot.querySelectorAll('#fxModeSeg .svc-seg-btn').forEach(b => {
        b.addEventListener('click', () => openFxTradeDrawer(b.dataset.fxMode, acctSel.value === '__CUSTOM__' ? '' : acctSel.value));
      });
      slot.querySelector('#closeFxDrawerBtn').addEventListener('click', () => { slot.innerHTML = ''; });
      acctSel.addEventListener('change', () => {
        const w = getActiveWallet();
        if (w) {
          curSel.value = w.currency;
          const cm = getFxCurrencyMeta(w.currency);
          const pr = w.curRatePerUnit > 0 ? w.curRatePerUnit : cm.defaultPerUnit;
          rInp.value = (pr * cm.unit).toFixed(2);
        }
        recalcKrw();
      });
      curSel.addEventListener('change', () => {
        const cm = getFxCurrencyMeta(curSel.value);
        const pr = Number(state.fxRatesCache && state.fxRatesCache[cm.code]) || cm.defaultPerUnit;
        rInp.value = (pr * cm.unit).toFixed(2);
        recalcKrw();
      });
      fInp.addEventListener('input', () => {
        const fmt = formatCommaInputStr(fInp.value, true);
        if (fInp.value !== fmt) fInp.value = fmt;
        recalcKrw();
      });
      rInp.addEventListener('input', () => {
        const fmt = formatCommaInputStr(rInp.value, true);
        if (rInp.value !== fmt) rInp.value = fmt;
        recalcKrw();
      });
      kInp.addEventListener('input', () => {
        const fmt = formatCommaInputStr(kInp.value, false);
        if (kInp.value !== fmt) kInp.value = fmt;
        recalcRate();
      });
      syncLabelsAndPreview();

      slot.querySelector('#fxSaveTradeBtn').addEventListener('click', () => {
        let bank = '', account = '';
        if (acctSel.value === '__CUSTOM__') {
          bank = (slot.querySelector('#fxCustomBankInp').value || '').trim();
          account = (slot.querySelector('#fxCustomAcctInp').value || '').trim();
        } else {
          [bank, account] = (acctSel.value || '').split('|');
        }
        if (!bank || !account) { showToast('외화 은행명과 계좌명을 입력하세요.'); return; }
        const currency = curSel.value || 'USD';
        const cm = getFxCurrencyMeta(currency);
        const foreignAmt = parseNum(fInp.value) || 0;
        const krwAmt = parseNum(kInp.value) || 0;
        const dispRate = parseNum(rInp.value) || 0;
        const ratePerUnit = (foreignAmt > 0 && krwAmt > 0) ? (krwAmt / foreignAmt) : (dispRate / cm.unit);
        if (activeMode !== 'snapshot' && !(foreignAmt > 0 && krwAmt > 0)) {
          showToast('외화 금액과 원화 금액을 입력하세요.');
          return;
        }
        if (activeMode === 'snapshot' && foreignAmt < 0) {
          showToast('올바른 보유 외화 수량을 입력하세요.');
          return;
        }
        const [cBank, cAcct] = (activeMode !== 'snapshot' ? (slot.querySelector('#fxCounterSel').value || '') : '').split('|');
        const dt = (slot.querySelector('#fxDateInp').value || '').trim() || getTodayISO();
        const primaryUser = (state.users && state.users[0] && state.users[0].name) || '본인';
        if (!Array.isArray(state.fxTransactions)) state.fxTransactions = [];

        state.fxTransactions.push({
          id: `fx_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          action: activeMode,
          date: dt,
          user: primaryUser,
          bank,
          account,
          currency,
          foreignAmt,
          krwAmt: krwAmt || Math.round(foreignAmt * ratePerUnit),
          ratePerUnit,
          counterBank: cBank || '',
          counterAccount: cAcct || '',
          memo: (slot.querySelector('#fxMemoInp').value || '').trim(),
          createdAt: Date.now()
        });

        recomputeAllDerivedLedgers();
        saveState();
        renderAssetDetailModal();
        renderAll();
        showToast(activeMode === 'sell'
          ? `${formatFxAmount(currency, foreignAmt)} 매도 완료! 실현 환차익이 반영되었습니다.`
          : (activeMode === 'snapshot' ? `${bank} ${account} 외화 기준점이 저장되었습니다.` : `${formatFxAmount(currency, foreignAmt)} 외화 매수가 반영되었습니다.`));
      });
    };

    const syncFxBtn = body.querySelector('#etcSyncFxRatesBtn');
    if (syncFxBtn) {
      syncFxBtn.addEventListener('click', async () => {
        syncFxBtn.disabled = true;
        const prev = syncFxBtn.textContent;
        syncFxBtn.textContent = '동기화중…';
        try {
          await fetchAllFxRates();
          renderAssetDetailModal();
          renderAll();
          showToast('최신 외화 환율(USD·JPY·EUR 등)이 동기화되었습니다.');
        } catch (e) {
          showToast(`환율 조회 실패: ${e.message || e}`, { type: 'warn' });
        } finally {
          syncFxBtn.disabled = false;
          syncFxBtn.textContent = prev;
        }
      });
    }
    const newFxBtn = body.querySelector('#openNewFxTradeBtn');
    if (newFxBtn) newFxBtn.addEventListener('click', () => openFxTradeDrawer('buy', ''));
    body.querySelectorAll('[data-open-fx-trade]').forEach(btn => {
      btn.addEventListener('click', () => {
        const raw = btn.dataset.openFxTrade || '';
        const idx = raw.indexOf('|');
        openFxTradeDrawer(raw.slice(0, idx), raw.slice(idx + 1));
      });
    });
    body.querySelectorAll('[data-toggle-fx-flows]').forEach(btn => {
      btn.addEventListener('click', () => {
        const k = btn.dataset.toggleFxFlows;
        const box = [...body.querySelectorAll('[data-fx-flows]')].find(el => el.dataset.fxFlows === k);
        if (box) box.style.display = box.style.display === 'none' ? '' : 'none';
      });
    });
    body.querySelectorAll('[data-del-fx-tx]').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.delFxTx;
        if (!confirm('이 외화 환전 내역을 삭제하시겠습니까?')) return;
        state.fxTransactions = (state.fxTransactions || []).filter(t => t && t.id !== id);
        recomputeAllDerivedLedgers();
        saveState();
        renderAssetDetailModal();
        renderAll();
        showToast('외화 거래 내역이 삭제되었습니다.');
      });
    });

    // Airline Mileage Drawer & Toggle Events (v37.59)
    const milIncChkEl = body.querySelector('#etcIncludeMileageChk');
    if (milIncChkEl) {
      milIncChkEl.addEventListener('change', () => {
        if (typeof ensureTaxRates === 'function') ensureTaxRates(state);
        state.taxRates.includeMileageInNetWorth = !!milIncChkEl.checked;
        recomputeAllDerivedLedgers();
        saveState();
        renderAssetDetailModal();
        renderAll();
        showToast(milIncChkEl.checked
          ? `마일리지 환산가치(${fmtNum(milData.totalEvalKrw)}원)가 총자산·순자산에 합산됩니다.`
          : '마일리지 환산가치가 총자산·순자산 합산에서 제외되었습니다. (참고용 표시)');
      });
    }

    const openMileageDrawer = (mode = 'acquire', presetAirline = '') => {
      const slot = body.querySelector('#inlineMileageEditorSlot');
      if (!slot) return;
      const isUse = mode === 'dispose';
      const defaultAirlines = ['대한항공', '아시아나항공'];
      const knownAirlines = [...new Set([...defaultAirlines, ...milAll.map(w => w.airline)].filter(Boolean))];
      const selAir = (presetAirline && knownAirlines.includes(presetAirline))
        ? presetAirline
        : (presetAirline ? '__CUSTOM__' : (knownAirlines[0] || '대한항공'));
      const todayStr = getTodayISO();
      const defExp = typeof getDefaultMileageExpiryDate === 'function' ? getDefaultMileageExpiryDate(todayStr) : '';
      const curUnit = Number(milData.unitKrw) || 0;

      slot.innerHTML = `
        <div class="etc-inline-drawer" style="border-left:3.5px solid #0284c7; margin-bottom:9px;">
          <div class="card-bill-pay-drawer-head">
            <span>✈️ 항공사 마일리지 ${isUse ? '사용 (-M · FIFO 차감)' : '적립 · 보유분 등록 (+M)'}</span>
            <button type="button" class="btn-mini" id="closeMilDrawerBtn">닫기 ✕</button>
          </div>
          <div class="svc-seg" id="milModeSeg" style="margin-bottom:8px;">
            <button type="button" class="svc-seg-btn ${!isUse ? 'active' : ''}" data-mil-mode="acquire">적립 / 보유분 등록 (+M)</button>
            <button type="button" class="svc-seg-btn ${isUse ? 'active' : ''}" data-mil-mode="dispose">마일리지 사용 (-M)</button>
          </div>
          <div class="tax-extra-editor-grid cols-4">
            <div class="tax-extra-field">
              <label>항공사</label>
              <select id="milAirlineSel">
                ${knownAirlines.map(a => `<option value="${escFx(a)}" ${selAir === a ? 'selected' : ''}>${escFx(a)}</option>`).join('')}
                <option value="__CUSTOM__" ${selAir === '__CUSTOM__' ? 'selected' : ''}>+ 직접 입력</option>
              </select>
            </div>
            <div class="tax-extra-field" id="milCustomAirWrap" style="${selAir === '__CUSTOM__' ? '' : 'display:none;'}">
              <label>항공사명 직접입력</label>
              <input type="text" id="milCustomAirInp" value="${selAir === '__CUSTOM__' ? escFx(presetAirline) : ''}" placeholder="예: ANA, 델타항공" style="text-align:left;" />
            </div>
            <div class="tax-extra-field">
              <label>${isUse ? '사용일' : '적립일'}</label>
              <input type="date" id="milDateInp" value="${todayStr}" style="text-align:left;" />
            </div>
            <div class="tax-extra-field">
              <label>${isUse ? '사용 마일 (M)' : '적립 마일 (M)'}</label>
              <input type="text" inputmode="numeric" id="milAmtInp" placeholder="예: 3,500" />
            </div>
            ${!isUse ? `
              <div class="tax-extra-field">
                <label style="display:flex; justify-content:space-between; align-items:center;">
                  <span>유효기간 만료일</span>
                  <span style="display:inline-flex; gap:3px;">
                    <button type="button" id="milExp10YBtn" style="border:none; background:transparent; color:#0284c7; font-size:10px; font-weight:800; cursor:pointer; padding:0;">+10년말</button>
                    <button type="button" id="milExpNoneBtn" style="border:none; background:transparent; color:var(--text-muted); font-size:10px; font-weight:700; cursor:pointer; padding:0;">무기한</button>
                  </span>
                </label>
                <input type="date" id="milExpDateInp" value="${defExp}" style="text-align:left;" />
              </div>
            ` : ''}
            <div class="tax-extra-field" style="grid-column: span ${isUse ? 2 : 3};">
              <label>메모 (선택)</label>
              <input type="text" id="milMemoInp" placeholder="${isUse ? '예: 도쿄 왕복 보너스 발권, 좌석 승급' : '예: 법인카드 12월 적립, 2028년 소멸예정 보유분'}" style="text-align:left;" />
            </div>
          </div>
          <div id="milTradePreview" style="margin-top:6px; font-size:11px; font-weight:700; color:#0284c7;"></div>
          <div class="tax-extra-actions" style="margin-top:8px;">
            <span style="font-size:10.5px; color:var(--text-muted);">${isUse ? '유효기간이 가장 빨리 도래하는 적립분부터 선입선출(FIFO)로 자동 차감됩니다.' : '기존 18만 마일은 대한항공 앱의 소멸예정 연도별로 나눠 넣으면 만료일까지 정확히 추적됩니다.'}</span>
            <button type="button" class="btn-mini accent" id="milSaveBtn" style="padding:5px 14px;">저장하기</button>
          </div>
        </div>
      `;

      const airSel = slot.querySelector('#milAirlineSel');
      const custWrap = slot.querySelector('#milCustomAirWrap');
      const custInp = slot.querySelector('#milCustomAirInp');
      const dtInp = slot.querySelector('#milDateInp');
      const amtInp = slot.querySelector('#milAmtInp');
      const expInp = slot.querySelector('#milExpDateInp');
      const prevEl = slot.querySelector('#milTradePreview');
      let expManuallyEdited = false;

      const getAirName = () => airSel.value === '__CUSTOM__' ? (custInp.value || '').trim() : airSel.value;
      const updatePrev = () => {
        const m = parseNum(amtInp.value) || 0;
        const krw = Math.round(m * curUnit);
        const airNm = getAirName() || '대한항공';
        const curW = milAll.find(w => w.airline === airNm);
        if (m <= 0) {
          prevEl.textContent = curW ? `현재 ${airNm} 유효 보유: ${fmtNum(curW.validMiles)}M (환산 ${fmtNum(curW.evalKrw)}원)` : '';
          return;
        }
        if (isUse) {
          const curM = curW ? curW.validMiles : 0;
          const afterM = Math.max(0, curM - m);
          prevEl.innerHTML = `<span style="color:var(--col-expense);">-${fmtNum(m)}M 사용</span> (환산 약 ${fmtNum(krw)}원) · 사용 후 잔여 <strong>${fmtNum(afterM)}M</strong>${curM < m ? ' <span style="color:var(--col-expense);">(보유 마일 초과)</span>' : ''}`;
        } else {
          const expTxt = (expInp && expInp.value) ? `만료 ${expInp.value}` : '유효기간 무기한';
          prevEl.innerHTML = `<span style="color:#0284c7;">+${fmtNum(m)}M 적립</span> (환산 약 <strong>${fmtNum(krw)}원</strong> · ${curUnit}원/M 기준 · ${expTxt})`;
        }
      };

      slot.querySelectorAll('#milModeSeg .svc-seg-btn').forEach(b => {
        b.addEventListener('click', () => openMileageDrawer(b.dataset.milMode, getAirName()));
      });
      slot.querySelector('#closeMilDrawerBtn').addEventListener('click', () => { slot.innerHTML = ''; });
      airSel.addEventListener('change', () => {
        custWrap.style.display = airSel.value === '__CUSTOM__' ? '' : 'none';
        if (airSel.value === '__CUSTOM__') custInp.focus();
        updatePrev();
      });
      if (custInp) custInp.addEventListener('input', updatePrev);
      dtInp.addEventListener('change', () => {
        if (!isUse && expInp && !expManuallyEdited && typeof getDefaultMileageExpiryDate === 'function') {
          expInp.value = getDefaultMileageExpiryDate(dtInp.value);
        }
        updatePrev();
      });
      if (expInp) {
        expInp.addEventListener('change', () => { expManuallyEdited = true; updatePrev(); });
      }
      const btn10Y = slot.querySelector('#milExp10YBtn');
      if (btn10Y && expInp) {
        btn10Y.addEventListener('click', () => {
          expInp.value = typeof getDefaultMileageExpiryDate === 'function' ? getDefaultMileageExpiryDate(dtInp.value) : '';
          expManuallyEdited = false;
          updatePrev();
        });
      }
      const btnNone = slot.querySelector('#milExpNoneBtn');
      if (btnNone && expInp) {
        btnNone.addEventListener('click', () => {
          expInp.value = '';
          expManuallyEdited = true;
          updatePrev();
        });
      }
      amtInp.addEventListener('input', () => {
        const fmt = formatCommaInputStr(amtInp.value, false);
        if (amtInp.value !== fmt) amtInp.value = fmt;
        updatePrev();
      });
      amtInp.focus();
      updatePrev();

      slot.querySelector('#milSaveBtn').addEventListener('click', () => {
        const airNm = getAirName();
        const mVal = parseNum(amtInp.value) || 0;
        const dt = (dtInp.value || '').trim() || getTodayISO();
        const expDt = (!isUse && expInp) ? (expInp.value || '').trim() : '';
        const memo = (slot.querySelector('#milMemoInp').value || '').trim();
        if (!airNm) { showToast('항공사명을 입력하세요.'); return; }
        if (!(mVal > 0)) { showToast('마일리지 수량(M)을 입력하세요.'); return; }
        saveMileageTransaction({ action: mode, airline: airNm, date: dt, endDate: expDt, miles: mVal, memo });
        renderAssetDetailModal();
        renderAll();
        showToast(isUse
          ? `${airNm} ${fmtNum(mVal)}M 사용이 FIFO 만료순으로 차감되었습니다.`
          : `${airNm} ${fmtNum(mVal)}M 적립이 저장되었습니다.${expDt ? ` (만료 ${expDt})` : ' (무기한)'}`);
      });
    };

    const newMilBtn = body.querySelector('#openNewMileageBtn');
    if (newMilBtn) newMilBtn.addEventListener('click', () => openMileageDrawer('acquire', ''));
    body.querySelectorAll('[data-open-mil-tx]').forEach(btn => {
      btn.addEventListener('click', () => {
        const raw = btn.dataset.openMilTx || '';
        const idx = raw.indexOf('|');
        openMileageDrawer(raw.slice(0, idx), raw.slice(idx + 1));
      });
    });
    body.querySelectorAll('[data-toggle-mil-flows]').forEach(btn => {
      btn.addEventListener('click', () => {
        const k = btn.dataset.toggleMilFlows;
        const box = [...body.querySelectorAll('[data-mil-flows]')].find(el => el.dataset.milFlows === k);
        if (box) box.style.display = box.style.display === 'none' ? '' : 'none';
      });
    });
    body.querySelectorAll('[data-del-mil-tx]').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.delMilTx;
        if (!confirm('이 마일리지 내역을 삭제하시겠습니까?')) return;
        state.assetTransactions = (state.assetTransactions || []).filter(t => t && t.id !== id);
        recomputeAllDerivedLedgers();
        saveState();
        renderAssetDetailModal();
        renderAll();
        showToast('마일리지 내역이 삭제되었습니다.');
      });
    });

    bindReceivableAccountsHandlers(body, 'etc');
    if (items.length) {
      bindHashtagButtons(body);
      bindStockTagEditors(body, group);
    }
    return;
  }

  // SECURITIES & PENSION
  const allTags = [...new Set(items.flatMap(it => it.tags || []))];
  const filtered = activeHashtagFilter === 'ALL' ? items : items.filter(it => (it.tags || []).includes(activeHashtagFilter));
  const sumCost = Math.round(filtered.reduce((s, it) => s + (Number(it.qty) || 0) * (Number(it.avgPrice) || 0), 0));
  const sumEval = Math.round(filtered.reduce((s, it) => s + (Number(it.qty) || 0) * (Number(it.curPrice) || 0), 0));
  const isSecCmaKey = (acctNm) => group.catId === 'ast_sec' && (typeof isCmaSecuritiesAccount === 'function' ? isCmaSecuritiesAccount(acctNm, group.catId) : /CMA/i.test(String(acctNm || '')));
  const totalCash = activeHashtagFilter === 'ALL'
    ? Object.entries(group.accountMeta || {}).reduce((s, [k, m]) => {
        const acctNm = k.includes('|') ? k.split('|').slice(1).join('|') : k;
        if (isSecCmaKey(acctNm)) return s;
        return s + (Number(m && m.cash) || 0);
      }, 0)
    : 0;
  const npsTotal = (group.type === 'pension' && activeHashtagFilter === 'ALL') ? (Number(group.nationalPensionTotal) || 0) : 0;
  const sumGain = sumEval - sumCost, sumRate = sumCost > 0 ? (sumGain / sumCost) * 100 : 0;

  let pensionBannerHtml = '';
  if (group.type === 'pension') {
    const tax = calcPensionTaxSummary(group);
    pensionBannerHtml = `
      <div class="tax-credit-banner">
        <div class="tax-banner-head">
          <span>📌 ${state.currentYear}년 연말정산 세액공제 잔여 입금한도 (통합 ${fmtManwon(tax.totalTaxLimit)} 기준)</span>
          <span style="color:var(--col-purple);">통합 잔여 ${fmtManwon(tax.totalRem)}</span>
        </div>
        <div class="tax-banner-sub">
          <span>올해 총 납입: <strong>${fmtManwon(tax.totalYtd)}</strong> / ${fmtManwon(tax.totalTaxLimit)}</span>
          <span>연금저축 잔여(600만 한도): <strong>${fmtManwon(tax.savRem)}</strong></span>
          <span>IRP 납입액: <strong>${fmtManwon(tax.irpYtd)}</strong></span>
        </div>
      </div>
    `;
  }

  const grouped = groupByInstAndAcct(filtered, activeHashtagFilter === 'ALL' ? group.accountMeta : null);
  let groupedHtml = '';
  grouped.forEach((acctMap, instName) => {
    const instItems = [...acctMap.values()].flat();
    let instCash = 0;
    if (activeHashtagFilter === 'ALL' && group.accountMeta) {
      acctMap.forEach((_, acctName) => {
        if (isSecCmaKey(acctName)) return;
        const mInfo = group.accountMeta[`${instName}|${acctName}`];
        if (mInfo) instCash += Number(mInfo.cash) || 0;
      });
    }
    const instEval = Math.round(instItems.reduce((s, it) => s + (Number(it.qty) || 0) * (Number(it.curPrice) || 0), 0)) + instCash;
    const instCost = Math.round(instItems.reduce((s, it) => s + (Number(it.qty) || 0) * (Number(it.avgPrice) || 0), 0));
    const instGain = (instEval - instCash) - instCost;
    const instRate = instCost > 0 ? (instGain / instCost) * 100 : 0;

    let acctsHtml = '';
    acctMap.forEach((acctItems, acctName) => {
      const metaKey = `${instName}|${acctName}`;
      const mInfo = (group.accountMeta && group.accountMeta[metaKey]) || null;
      const rawAcctCash = (activeHashtagFilter === 'ALL' && mInfo) ? (Number(mInfo.cash) || 0) : 0;
      const isMovedCmaCash = isSecCmaKey(acctName);
      const acctCash = isMovedCmaCash ? 0 : rawAcctCash;
      const acctStockEval = Math.round(acctItems.reduce((s, it) => s + (Number(it.qty) || 0) * (Number(it.curPrice) || 0), 0));
      const acctCost = Math.round(acctItems.reduce((s, it) => s + (Number(it.qty) || 0) * (Number(it.avgPrice) || 0), 0));
      const acctGain = acctStockEval - acctCost;
      const acctRate = acctCost > 0 ? (acctGain / acctCost) * 100 : 0;
      const acctTone = pnlToneClass(acctGain);

      let acctTaxBadge = '';
      if (group.type === 'pension' && mInfo) {
        if (mInfo.includeTaxCredit === false) {
          const ytdAmt = Math.round(Number(mInfo.ytdDeposit) || 0);
          const bd = getPensionYtdDepositBreakdown(instName, acctName);
          const detailTip = bd.withdraw > 0
            ? ` (총 입금 ${fmtNum(bd.grossDeposit)}원 − 출금 ${fmtNum(bd.withdraw)}원)`
            : (bd.depositCount > 0 ? ` (입금 ${bd.depositCount}건)` : '');
          const tipStr = `${bd.year}.01.01 ~ ${bd.cutoffIso.replace(/-/g, '.')} 납입액${detailTip}`;
          acctTaxBadge = `<span class="acct-tax-pill" title="${escapeHtml(tipStr)}">공제 제외 · 납입 ${fmtNum(ytdAmt)}원</span>`;
        } else if (mInfo.taxLimit > 0) {
          const rem = Math.max(0, mInfo.taxLimit - mInfo.ytdDeposit);
          acctTaxBadge = `<span class="acct-tax-pill ${rem === 0 ? 'done' : ''}">납입 ${fmtManwon(mInfo.ytdDeposit, false)} / 한도 ${fmtManwon(mInfo.taxLimit)} · <strong>잔여 ${fmtManwon(rem)}</strong></span>`;
        } else if (mInfo.taxType) {
          acctTaxBadge = `<span class="acct-tax-pill done">${mInfo.taxType}</span>`;
        }
      } else if (mInfo && /ISA/i.test(`${acctName} ${mInfo.taxType || ''}`)) {
        acctTaxBadge = mInfo.isaType === 'seomin'
          ? `<span class="acct-tax-pill done">ISA 서민형 · 400만</span>`
          : `<span class="acct-tax-pill">ISA 일반형 · 200만</span>`;
      }
      const isCmaAcct = /CMA|RP/i.test(`${acctName} ${(mInfo && mInfo.productName) || ''}`);
      const cmaSyncBtn = (activeHashtagFilter === 'ALL' && mInfo && isCmaAcct)
        ? `<button type="button" class="btn-mini accent cma-sync-trigger" data-cma-sync="${instName.replace(/"/g, '&quot;')}|${acctName.replace(/"/g, '&quot;')}|${Math.round(rawAcctCash)}" style="padding:1.5px 7px; font-size:10px;" title="실제 CMA 잔고 입력 시 차액을 RP/CMA 이자로 자동 정산">잔고맞춤·이자</button>`
        : '';
      const cashPill = (activeHashtagFilter === 'ALL' && mInfo)
        ? (isMovedCmaCash
            ? `<span class="acct-cash-pill" style="opacity:0.82;" title="CMA 예수금은 대시보드·투자분석의 유동성(입출금/CMA)에 합산됩니다">유동성 합산 ${fmtNum(rawAcctCash)}원</span>${cmaSyncBtn}`
            : `<span class="acct-cash-pill">예수금 ${fmtNum(acctCash)}원</span>${cmaSyncBtn}`)
        : '';
      const cntBadge = `<span class="cat-mgr-count">${acctItems.length}종목</span>`;
      const escInstAttr = String(instName ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      const escAcctAttr = String(acctName ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      const acctAnalysisBtn = `<button type="button" class="btn-mini acct-analysis-trigger" data-open-acct-analysis="1" data-acct-inst="${escInstAttr}" data-acct-name="${escAcctAttr}" title="계좌별 연도별 배당·이자·매매수익 분석 보기">📊 분석</button>`;

      const allowedNames = activeHashtagFilter === 'ALL' ? null : new Set(acctItems.map(it => it.name));
      const acctCum = computeAccountCumulativeStats(instName, acctName, allowedNames);
      const realizedTone = pnlToneClass(acctCum.realizedGain);
      const realizedText = acctCum.sellCount > 0
        ? `${profitSign(acctCum.realizedGain)}${fmtNum(Math.abs(acctCum.realizedGain))}원 (${profitSign(acctCum.realizedRate)}${Math.abs(acctCum.realizedRate).toFixed(2)}%)`
        : '0원 (0.00%)';
      const divText = acctCum.divTotal > 0 ? `+${fmtNum(acctCum.divTotal)}원` : '0원';

      const acctStateKey = `${activeAssetModalId}|${instName}|${acctName}`;
      const isExpanded = expandedAcctKeys.has(acctStateKey);
      acctsHtml += `
        <div class="group-acct-block ${isExpanded ? '' : 'collapsed'}" data-acct-state-key="${acctStateKey.split('"').join('&quot;')}">
          <div class="group-acct-head" title="클릭하여 종목 펼치기/접기">
            <div class="acct-head-left">
              <span class="acct-caret">▼</span>
              <span>계좌: ${acctName}</span>
              ${cntBadge}
              ${acctAnalysisBtn}
              ${cashPill}
              ${acctTaxBadge}
            </div>
            <div class="acct-tablet-metrics is-clickable" data-open-acct-analysis="1" data-acct-inst="${escInstAttr}" data-acct-name="${escAcctAttr}" title="클릭하여 계좌별 연도별 배당·이자·매매수익 분석 열기">
              <span class="acct-metric-pill">
                <span class="am-lbl">누적매매</span>
                <span class="${realizedTone}">${realizedText}</span>
              </span>
              <span class="acct-metric-pill div-pill">
                <span class="am-lbl">누적배당</span>
                <span class="am-div-val ${acctCum.divTotal > 0 ? '' : 'zero'}">${divText}</span>
              </span>
            </div>
            <div class="acct-head-right">
              <span>${fmtNum(acctStockEval + acctCash)}원</span>
              ${acctItems.length ? `<span class="${acctTone}" style="margin-left:6px;">(${profitSign(acctGain)}${fmtNum(Math.abs(acctGain))}원 · ${profitSign(acctRate)}${Math.abs(acctRate).toFixed(2)}%)</span>` : ''}
            </div>
          </div>
          <div class="group-acct-body">
            ${acctItems.length ? `
              <div class="detail-table-wrap"><table class="detail-table"><thead><tr><th>종목명 / 티커 · 테마</th><th>수량</th><th>평단가</th><th>현재가</th><th>평가금액</th><th>수익</th><th>수익률</th></tr></thead><tbody>${buildHoldingsRowsHtml(acctItems, group)}</tbody></table></div>
            ` : `<div style="padding:8px 12px; font-size:11.5px; color:var(--text-muted);">보유 종목 없음 (예수금 ${fmtNum(acctCash)}원)</div>`}
          </div>
        </div>
      `;
    });

    const secInstKey = `ast|${group.catId}|inst|${instName}`;
    const isSecInstExp = typeof isUiPanelExpanded === 'function' ? isUiPanelExpanded(secInstKey) : expandedAcctKeys.has(secInstKey);
    groupedHtml += `
      <div class="group-inst-card is-collapsible ${isSecInstExp ? '' : 'collapsed'}" data-inst-state-key="${escapeHtml(secInstKey)}">
        <div class="group-inst-head" title="클릭하여 금융사 접기/펼치기">
          <span><span class="inst-collapse-caret">▼</span>■ ${escapeHtml(instName)} <span class="cat-mgr-count" style="margin-left:4px;">${acctMap.size}계좌</span></span>
          <div class="group-inst-actions">
            <span>총 ${fmtNum(instEval)}원</span>
            ${instItems.length ? `<span class="${pnlToneClass(instGain)}" style="margin-left:4px;">(${profitSign(instGain)}${fmtNum(Math.abs(instGain))}원 · ${profitSign(instRate)}${Math.abs(instRate).toFixed(2)}%)</span>` : ''}
          </div>
        </div>
        <div class="group-inst-body">${acctsHtml}</div>
      </div>
    `;
  });

  body.innerHTML = `
    <div class="modal-toolbar-row">
      <span class="sync-status-text">${state.lastPriceSync ? `최근 시세 동기화: ${state.lastPriceSync}` : '계좌를 눌러 종목을 펼치거나 접을 수 있습니다.'}</span>
      <div style="display:flex; gap:5px; flex-wrap:wrap;">
        <button type="button" class="btn-mini acct-analysis-trigger" id="modalGroupAnalysisBtn" title="${group.type === 'pension' ? '연금 전체 통합 분석 (대상 계좌·국민연금 선택 지원)' : '증권 전체 통합 분석 (대상 계좌 선택 지원)'}">📊 ${group.type === 'pension' ? '연금 전체 분석' : '증권 전체 분석'}</button>
        <button type="button" class="btn-mini" id="modalExpandAcctsBtn">계좌 전체 펼치기</button>
        <button type="button" class="btn-mini" id="modalCollapseAcctsBtn">계좌 전체 접기</button>
        <button type="button" class="btn-mini accent" id="modalSyncTickerBtn">${typeof UI_ICON_SYNC_SVG !== 'undefined' ? UI_ICON_SYNC_SVG : ''} 티커 시세 웹 동기화</button>
      </div>
    </div>
    <div id="inlineCmaSyncSlot"></div>
    ${pensionBannerHtml}
    <div class="hashtag-filter-bar">
      <span class="hashtag-filter-label">테마 해시태그</span>
      <button type="button" class="htag-btn ${activeHashtagFilter === 'ALL' ? 'active' : ''}" data-htag="ALL">전체 (${items.length})</button>
      ${allTags.map(t => `<button type="button" class="htag-btn ${activeHashtagFilter === t ? 'active' : ''}" data-htag="${t}">${t} (${items.filter(it => (it.tags || []).includes(t)).length})</button>`).join('')}
    </div>
    <div class="detail-summary-strip">
      <div class="detail-stat"><div class="detail-stat-label">${activeHashtagFilter === 'ALL' ? (group.type === 'pension' ? '총 평가+예수금+국민연금' : '총 평가+예수금') : `${activeHashtagFilter} 평가금액`}</div><div class="detail-stat-val">${fmtNum(sumEval + totalCash + npsTotal)}원</div></div>
      <div class="detail-stat"><div class="detail-stat-label">매입금액 (평잔합계)</div><div class="detail-stat-val">${fmtNum(sumCost)}원</div></div>
      <div class="detail-stat"><div class="detail-stat-label">평가수익</div><div class="detail-stat-val ${pnlToneClass(sumGain)}">${profitSign(sumGain)}${fmtNum(Math.abs(sumGain))}원</div></div>
      <div class="detail-stat"><div class="detail-stat-label">수익률</div><div class="detail-stat-val ${pnlToneClass(sumRate)}">${profitSign(sumRate)}${Math.abs(sumRate).toFixed(2)}%</div></div>
    </div>
    ${group.type === 'pension' ? buildNationalPensionCardHtml(group) : ''}
    ${groupedHtml}
  `;

  if (group.type === 'pension') {
    bindNationalPensionEvents(body, group);
  }

  body.querySelectorAll('.group-inst-card.is-collapsible > .group-inst-head').forEach(hdr => {
    hdr.addEventListener('click', e => {
      if (e.target && e.target.closest('button, a, input, label')) return;
      const card = hdr.parentElement;
      if (!card) return;
      const nowCollapsed = card.classList.toggle('collapsed');
      const k = card.dataset.instStateKey;
      if (k) {
        if (nowCollapsed) expandedAcctKeys.delete(k);
        else expandedAcctKeys.add(k);
      }
    });
  });
  body.querySelectorAll('.group-acct-head').forEach(hdr => {
    hdr.addEventListener('click', e => {
      if (e.target && e.target.closest('button, a, input, label')) return;
      const blk = hdr.parentElement;
      if (!blk) return;
      const nowCollapsed = blk.classList.toggle('collapsed');
      const k = blk.dataset.acctStateKey;
      if (k) {
        if (nowCollapsed) expandedAcctKeys.delete(k);
        else expandedAcctKeys.add(k);
      }
    });
  });
  const grpAnalysisBtn = document.getElementById('modalGroupAnalysisBtn');
  if (grpAnalysisBtn) {
    grpAnalysisBtn.addEventListener('click', () => {
      openGroupAnalysisModal(group.catId);
    });
  }
  const expAcctsBtn = document.getElementById('modalExpandAcctsBtn');
  if (expAcctsBtn) {
    expAcctsBtn.addEventListener('click', () => {
      body.querySelectorAll('.group-inst-card.is-collapsible').forEach(c => {
        c.classList.remove('collapsed');
        if (c.dataset.instStateKey) expandedAcctKeys.add(c.dataset.instStateKey);
      });
      body.querySelectorAll('.group-acct-block').forEach(b => {
        b.classList.remove('collapsed');
        if (b.dataset.acctStateKey) expandedAcctKeys.add(b.dataset.acctStateKey);
      });
    });
  }
  const colAcctsBtn = document.getElementById('modalCollapseAcctsBtn');
  if (colAcctsBtn) {
    colAcctsBtn.addEventListener('click', () => {
      body.querySelectorAll('.group-inst-card.is-collapsible').forEach(c => {
        c.classList.add('collapsed');
        if (c.dataset.instStateKey) expandedAcctKeys.delete(c.dataset.instStateKey);
      });
      body.querySelectorAll('.group-acct-block').forEach(b => {
        b.classList.add('collapsed');
        if (b.dataset.acctStateKey) expandedAcctKeys.delete(b.dataset.acctStateKey);
      });
    });
  }
  document.getElementById('modalSyncTickerBtn').addEventListener('click', () => syncAllTickerPrices(group.catId));
  body.querySelectorAll('[data-cma-sync]').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      const [cInst, cAcct, curCashStr] = (btn.dataset.cmaSync || '').split('|');
      const curCash = Number(curCashStr) || 0;
      const slot = body.querySelector('#inlineCmaSyncSlot');
      if (!slot) return;
      const escC = s => String(s ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      slot.innerHTML = `
        <div class="etc-inline-drawer" style="border-left:3.5px solid var(--col-asset); margin-bottom:10px;">
          <div class="card-bill-pay-drawer-head">
            <span>🏦 CMA 잔고 맞춤 · 월간 이자 자동정산 (${escC(cInst)} · ${escC(cAcct)})</span>
            <button type="button" class="btn-mini" id="closeCmaSyncBtn">닫기 ✕</button>
          </div>
          <div class="tax-extra-editor-grid cols-4">
            <div class="tax-extra-field">
              <label>현재 앱 계산 잔고</label>
              <input type="text" value="${fmtNum(curCash)}원" readonly style="background:var(--surface-2); color:var(--text-muted);" />
            </div>
            <div class="tax-extra-field">
              <label>실제 증권사 CMA 잔고 (원)</label>
              <input type="text" inputmode="numeric" id="cmaTargetBalInp" value="${fmtNum(curCash)}" />
            </div>
            <div class="tax-extra-field">
              <label>이자 정산일</label>
              <input type="date" id="cmaSyncDateInp" value="${getTodayISO()}" style="text-align:left;" />
            </div>
            <div class="tax-extra-field">
              <label>메모 (선택)</label>
              <input type="text" id="cmaSyncMemoInp" placeholder="예: 12월 CMA 일복리 이자" style="text-align:left;" />
            </div>
          </div>
          <div id="cmaSyncDiffPreview" style="margin-top:6px; font-size:11.5px; font-weight:700; color:var(--text-muted);">실제 잔고를 입력하면 차액이 당월 RP/CMA 이자로 자동 계산됩니다.</div>
          <div class="tax-extra-actions" style="margin-top:7px;">
            <span style="font-size:10.5px; color:var(--text-muted);">금융소득 › CMA/RP 이자 + 종합과세 집계 + 예수금이 동시에 맞춰집니다.</span>
            <button type="button" class="btn-mini accent" id="cmaSyncSaveBtn" style="padding:5px 13px;">이자 정산 반영</button>
          </div>
        </div>
      `;
      slot.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      const tgtInp = slot.querySelector('#cmaTargetBalInp');
      const diffEl = slot.querySelector('#cmaSyncDiffPreview');
      const updDiff = () => {
        const v = parseNum(tgtInp.value) || 0;
        const d = v - curCash;
        if (d > 0) {
          diffEl.innerHTML = `자동 반영될 세후 RP/CMA 이자: <strong style="color:var(--col-income);">+${fmtNum(d)}원</strong> (예수금 ${fmtNum(curCash)} → ${fmtNum(v)}원)`;
        } else if (d < 0) {
          diffEl.innerHTML = `<span style="color:var(--col-expense);">실제 잔고가 앱 잔고보다 ${fmtNum(Math.abs(d))}원 적습니다. 출금/이체 누락을 먼저 확인하세요.</span>`;
        } else {
          diffEl.textContent = '현재 앱 잔고와 동일합니다. (차액 0원)';
        }
      };
      tgtInp.addEventListener('input', () => {
        const fmt = formatCommaInputStr(tgtInp.value, false);
        if (tgtInp.value !== fmt) tgtInp.value = fmt;
        updDiff();
      });
      slot.querySelector('#closeCmaSyncBtn').addEventListener('click', () => { slot.innerHTML = ''; });
      slot.querySelector('#cmaSyncSaveBtn').addEventListener('click', () => {
        const res = reconcileCmaBalanceWithInterest(cInst, cAcct, parseNum(tgtInp.value), slot.querySelector('#cmaSyncDateInp').value, slot.querySelector('#cmaSyncMemoInp').value);
        if (res && res.ok) {
          renderAssetDetailModal();
          renderAll();
          showToast(`${cInst} ${cAcct} 이자 +${fmtNum(res.interestAmt)}원이 정산되어 잔고가 맞춰졌습니다.`);
        } else {
          showToast((res && res.error) || '잔고 맞춤 실패', { type: 'warn' });
        }
      });
    });
  });
  body.querySelectorAll('[data-open-acct-analysis]').forEach(el => {
    el.addEventListener('click', e => {
      e.stopPropagation();
      if (typeof openAccountAnalysisModal === 'function') {
        openAccountAnalysisModal(group.catId, el.dataset.acctInst || '', el.dataset.acctName || '');
      }
    });
  });
  bindHashtagButtons(body);
  bindStockTagEditors(body, group);
  bindManualEvalEditors(body, group);
  bindStockRowClickers(body, group);
  if (typeof activeAcctModalTarget !== 'undefined' && activeAcctModalTarget
      && document.getElementById('acctAnalysisModal')
      && document.getElementById('acctAnalysisModal').classList.contains('open')) {
    renderAccountAnalysisModal();
  }
}

function safeNormalizeTags(raw) {
  if (typeof normalizeHashtags === 'function') return normalizeHashtags(raw);
  const parts = String(raw || '').split(/[\s,]+/).map(s => s.trim()).filter(Boolean);
  const out = [];
  parts.forEach(p => {
    const tag = p.startsWith('#') ? p : `#${p}`;
    if (tag.length > 1 && !out.includes(tag)) out.push(tag);
  });
  return out;
}

function canonicalTickerKey(itemObj) {
  if (!itemObj) return '';
  const rawT = String(itemObj.ticker || '').trim().toUpperCase();
  if (rawT) {
    return rawT.replace(/\.(KS|KQ)$/i, '');
  }
  const rawN = String(itemObj.name || '').trim().replace(/\s+/g, '').toLowerCase();
  return rawN ? `NAME:${rawN}` : '';
}

function updateStockHashtagsEverywhere(itemObj, newTagsRaw) {
  if (!itemObj) return;
  const tags = safeNormalizeTags(newTagsRaw);
  itemObj.tags = tags;

  const targetTickerKey = canonicalTickerKey(itemObj);
  const sameItem = (other) => {
    if (!other) return false;
    if (other.institution === itemObj.institution && other.account === itemObj.account && other.name === itemObj.name) {
      return true;
    }
    const otherKey = canonicalTickerKey(other);
    return !!(targetTickerKey && otherKey && targetTickerKey === otherKey);
  };

  let syncedCount = 0;
  (state.assetDetails || []).forEach(grp => {
    (grp.baseItems || []).forEach(b => {
      if (sameItem(b)) {
        b.tags = tags.slice();
      }
    });
    (grp.items || []).forEach(it => {
      if (sameItem(it)) {
        it.tags = tags.slice();
        syncedCount += 1;
      }
    });
  });

  (state.secTransactions || []).forEach(tx => {
    const txAsItem = { name: tx.itemName, ticker: tx.ticker, institution: tx.institution, account: tx.account };
    if (sameItem(txAsItem)) {
      tx.tags = tags.slice();
    }
  });

  saveState();
  renderAssetDetailModal();
  const scopeNote = targetTickerKey ? ` (동일 티커/종목 ${syncedCount}건 동기화)` : '';
  showToast(tags.length ? `해시태그 적용: ${tags.join(' ')}${scopeNote}` : `해시태그가 초기화되었습니다.${scopeNote}`);
}

function buildHoldingsRowsHtml(rows, groupObj) {
  const allGrpItems = (groupObj && groupObj.items) || [];
  return rows.map(it => {
    let gIdx = allGrpItems.indexOf(it);
    if (gIdx < 0 && allGrpItems.length) {
      gIdx = allGrpItems.findIndex(x =>
        (x.name || '') === (it.name || '') &&
        (x.institution || '') === (it.institution || '') &&
        (x.account || '') === (it.account || '')
      );
    }
    const isFund = !!it.isFund || (typeof parseKrFundCode === 'function' && !!parseKrFundCode(it.ticker));
    const hasTicker = !!(it.ticker && String(it.ticker).trim());
    const cost = Math.round((Number(it.qty) || 0) * (Number(it.avgPrice) || 0));
    const ev = Math.round((Number(it.qty) || 0) * (Number(it.curPrice) || 0));
    const gain = ev - cost, rate = cost > 0 ? (gain / cost) * 100 : 0;
    const cls = pnlToneClass(gain);
    const tagsHtml = (it.tags || []).map(t => `<span class="inline-htag">${t}</span>`).join('');
    const tagBtnHtml = (groupObj && gIdx >= 0)
      ? `<button type="button" class="btn-mini" style="padding:2px 7px; font-size:10.5px;" data-edit-stock-tag="${gIdx}" title="해시태그 추가/수정">${(it.tags && it.tags.length) ? '태그수정' : '+ 태그'}</button>`
      : '';
    const canAnalyze = !!(groupObj && (groupObj.type === 'securities' || groupObj.type === 'pension') && gIdx >= 0);
    const evalBtnHtml = (canAnalyze && !hasTicker)
      ? `<button type="button" class="btn-mini accent" style="padding:2px 7px; font-size:10.5px; margin-left:3px;" data-edit-manual-eval="${gIdx}" title="비티커 종목 총 평가금액 직접 수정">평가액 수정</button>`
      : '';
    const qtyCellTxt = isFund ? `${fmtNum(Math.round((Number(it.qty) || 0) * 1000))}좌` : fmtNum(it.qty);
    const avgCellTxt = isFund
      ? `${Number(it.avgPrice || 0).toLocaleString('ko-KR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}원`
      : `${fmtNum(it.avgPrice)}원`;
    const curCellTxt = isFund
      ? `${Number(it.curPrice || 0).toLocaleString('ko-KR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}원`
      : `${fmtNum(it.curPrice)}원`;
    const tickerOrManualBadge = hasTicker
      ? `<span class="ticker-badge">${it.ticker}</span>`
      : `<span class="ticker-badge" style="color:var(--col-purple); border-color:color-mix(in srgb, var(--col-purple) 35%, var(--border));">수동평가</span>`;
    return `
      <tr${canAnalyze ? ` class="stock-row-clickable" data-open-stock-idx="${gIdx}" title="클릭하여 종목 상세분석 보기"` : ''}>
        <td>
          <div class="td-main">${escapeHtml(it.name)}${canAnalyze ? ' <span style="font-size:10px; color:var(--col-asset); font-weight:700;">분석▸</span>' : ''}</div>
          <div class="td-sub">${tickerOrManualBadge}${tagsHtml}${tagBtnHtml}${evalBtnHtml}</div>
        </td>
        <td>${qtyCellTxt}</td>
        <td>${avgCellTxt}</td>
        <td>${curCellTxt}</td>
        <td class="td-main">${fmtNum(ev)}원</td>
        <td class="${cls}">${profitSign(gain)}${fmtNum(Math.abs(gain))}원</td>
        <td class="${cls}">${profitSign(rate)}${Math.abs(rate).toFixed(2)}%</td>
      </tr>
    `;
  }).join('');
}

function collectStockTagPool(currentTarget) {
  const DEFAULT_POOL = ['#월배당', '#미국배당', '#국내배당', '#커버드콜', '#지수추종', '#채권', '#인프라', '#금현물', '#성장주'];
  const pool = new Set(DEFAULT_POOL);
  (state.assetDetails || []).forEach(grp => {
    [...(grp.items || []), ...(grp.baseItems || [])].forEach(it => {
      (it.tags || []).forEach(t => {
        const n = safeNormalizeTags(t)[0];
        if (n) pool.add(n);
      });
    });
  });
  (state.secTransactions || []).forEach(tx => {
    (tx.tags || []).forEach(t => {
      const n = safeNormalizeTags(t)[0];
      if (n) pool.add(n);
    });
  });
  if (currentTarget && Array.isArray(currentTarget.tags)) {
    currentTarget.tags.forEach(t => {
      const n = safeNormalizeTags(t)[0];
      if (n) pool.add(n);
    });
  }
  return [...pool];
}

function openInlineStockTagEditor(container, groupObj, itemIdx) {
  const target = groupObj && Array.isArray(groupObj.items) ? groupObj.items[itemIdx] : null;
  if (!target) return;

  const existingBox = container.querySelector('#inlineStockTagEditorBox');
  if (existingBox) existingBox.remove();

  const pool = collectStockTagPool(target);
  const selectedSet = new Set(safeNormalizeTags(target.tags || []));

  const box = document.createElement('div');
  box.id = 'inlineStockTagEditorBox';
  box.style.cssText = 'margin-bottom:10px; padding:10px 12px; background:var(--surface-2); border:1px solid var(--col-asset); display:flex; flex-direction:column; gap:8px;';

  const renderBoxInner = () => {
    const activeList = [...selectedSet];
    const chipsHtml = pool.map(tag => {
      const isSel = selectedSet.has(tag);
      const escTag = tag.split('"').join('&quot;');
      return `<button type="button" class="htag-btn ${isSel ? 'active' : ''}" data-pool-tag="${escTag}">${tag}</button>`;
    }).join('');

    box.innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px;">
        <span style="font-size:12px; font-weight:800; color:var(--text);">'${escapeHtml(target.name)}' 태그 선택 및 풀 관리</span>
        <span style="font-size:11px; color:var(--text-muted); font-weight:700;">태그 버튼을 눌러 토글하거나 새 태그를 풀에 추가하세요</span>
      </div>
      <div style="display:flex; flex-wrap:wrap; gap:5px; align-items:center;">
        ${chipsHtml || '<span style="font-size:11px; color:var(--text-muted);">등록된 태그 풀이 없습니다.</span>'}
      </div>
      <div style="display:flex; flex-wrap:wrap; align-items:center; gap:6px;">
        <input type="text" id="inlineStockTagInput" value="${activeList.join(' ').split('"').join('&quot;')}" placeholder="새 태그 입력 (예: #AI #배당성장)" style="flex:1; min-width:170px; height:32px; padding:4px 8px; border:1px solid var(--border-strong); background:var(--surface); color:var(--text); font-size:12px;" />
        <button type="button" class="btn-mini" id="inlineStockTagAddPoolBtn" style="padding:6px 10px;">+ 풀에 추가</button>
        <button type="button" class="btn-mini accent" id="inlineStockTagSaveBtn" style="padding:6px 11px;">저장</button>
        <button type="button" class="btn-mini" id="inlineStockTagClearBtn" style="padding:6px 9px;">비우기</button>
        <button type="button" class="btn-mini" id="inlineStockTagCancelBtn" style="padding:6px 9px;">취소</button>
      </div>
    `;

    box.querySelectorAll('[data-pool-tag]').forEach(btn => {
      btn.addEventListener('click', e => {
        e.preventDefault();
        e.stopPropagation();
        const t = btn.dataset.poolTag;
        if (selectedSet.has(t)) selectedSet.delete(t);
        else selectedSet.add(t);
        renderBoxInner();
      });
    });

    const inp = box.querySelector('#inlineStockTagInput');
    box.querySelector('#inlineStockTagAddPoolBtn').addEventListener('click', e => {
      e.preventDefault();
      e.stopPropagation();
      const rawAdd = inp ? inp.value : '';
      const parsed = safeNormalizeTags(rawAdd);
      if (!parsed.length) {
        showToast('추가할 태그를 입력하세요.');
        if (inp) inp.focus();
        return;
      }
      parsed.forEach(t => {
        if (!pool.includes(t)) pool.push(t);
        selectedSet.add(t);
      });
      renderBoxInner();
      showToast(`태그 풀에 추가됨: ${parsed.join(' ')}`);
    });

    box.querySelector('#inlineStockTagSaveBtn').addEventListener('click', e => {
      e.preventDefault();
      e.stopPropagation();
      const typedTags = safeNormalizeTags(inp ? inp.value : '');
      updateStockHashtagsEverywhere(target, typedTags);
    });

    box.querySelector('#inlineStockTagClearBtn').addEventListener('click', e => {
      e.preventDefault();
      e.stopPropagation();
      updateStockHashtagsEverywhere(target, '');
    });

    box.querySelector('#inlineStockTagCancelBtn').addEventListener('click', e => {
      e.preventDefault();
      e.stopPropagation();
      box.remove();
    });

    if (inp) {
      inp.addEventListener('keydown', e => {
        if (e.key === 'Enter') {
          e.preventDefault();
          e.stopPropagation();
          updateStockHashtagsEverywhere(target, safeNormalizeTags(inp.value));
        }
      });
    }
  };

  renderBoxInner();
  box.addEventListener('click', e => e.stopPropagation());
  const strip = container.querySelector('.detail-summary-strip');
  if (strip && strip.parentNode) strip.parentNode.insertBefore(box, strip);
  else container.prepend(box);
}

function bindStockTagEditors(container, groupObj) {
  if (!groupObj || !Array.isArray(groupObj.items)) return;
  container.querySelectorAll('[data-edit-stock-tag]').forEach(btn => {
    btn.addEventListener('click', e => {
      e.preventDefault();
      e.stopPropagation();
      const idx = Number(btn.dataset.editStockTag);
      openInlineStockTagEditor(container, groupObj, idx);
    });
  });
}

/* ================= MANUAL EVALUATION EDITOR FOR NON-TICKER HOLDINGS (v36.58) ================= */
function saveManualEvalForHolding(target, nextEvalAmt) {
  if (!target) return false;
  const qty = Number(target.qty) || 0;
  if (!(qty > 0)) { showToast('보유 수량이 0인 종목은 평가액을 수정할 수 없습니다.'); return false; }
  const cleanEval = Math.max(0, Math.round(Number(nextEvalAmt) || 0));
  const unitPrice = Number((cleanEval / qty).toFixed(4));
  const hKey = `${target.institution}|${target.account}|${target.name}`;

  target.curPrice = unitPrice;
  if (!state.secPriceCache || typeof state.secPriceCache !== 'object') state.secPriceCache = {};
  state.secPriceCache[hKey] = unitPrice;

  // Keep matching baseItems in sync as well
  (state.assetDetails || []).forEach(grp => {
    if (grp.catId !== 'ast_sec' && grp.catId !== 'ast_pen') return;
    (grp.baseItems || []).forEach(b => {
      if (b.institution === target.institution && b.account === target.account && b.name === target.name) {
        b.curPrice = unitPrice;
      }
    });
    (grp.items || []).forEach(it => {
      if (it.institution === target.institution && it.account === target.account && it.name === target.name) {
        it.curPrice = unitPrice;
      }
    });
  });

  recomputeAllDerivedLedgers();
  saveState();
  if (document.getElementById('assetDetailModal') && document.getElementById('assetDetailModal').classList.contains('open')) {
    renderAssetDetailModal();
  }
  if (activeStockModalTarget && document.getElementById('stockAnalysisModal') && document.getElementById('stockAnalysisModal').classList.contains('open')) {
    const refreshedGrp = (state.assetDetails || []).find(g => g.catId === activeStockModalTarget.group.catId);
    const refreshedIt = refreshedGrp && (refreshedGrp.items || []).find(
      it => it.institution === target.institution && it.account === target.account && it.name === target.name
    );
    if (refreshedIt) activeStockModalTarget = { group: refreshedGrp, item: refreshedIt };
    renderStockAnalysisModal();
  }
  renderAll();

  const cost = Math.round(qty * (Number(target.avgPrice) || 0));
  const gain = cleanEval - cost;
  showToast(`'${target.name}' 평가금액 ${fmtNum(cleanEval)}원 (${profitSign(gain)}${fmtNum(Math.abs(gain))}원) 반영 완료`);
  return true;
}

function openInlineManualEvalEditor(container, groupObj, itemIdx) {
  const target = groupObj && Array.isArray(groupObj.items) ? groupObj.items[itemIdx] : null;
  if (!target) return;

  const existingBox = container.querySelector('#inlineManualEvalEditorBox');
  if (existingBox) existingBox.remove();

  const qty = Number(target.qty) || 0;
  const cost = Math.round(qty * (Number(target.avgPrice) || 0));
  const curEval = Math.round(qty * (Number(target.curPrice) || 0));

  const box = document.createElement('div');
  box.id = 'inlineManualEvalEditorBox';
  box.style.cssText = 'margin-bottom:10px; padding:11px 13px; background:var(--surface-2); border:1px solid var(--col-purple); border-left:4px solid var(--col-purple); border-radius:10px; display:flex; flex-direction:column; gap:8px;';

  box.innerHTML = `
    <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px;">
      <strong style="font-size:12.5px; color:var(--text);">${typeof UI_ICON_EDIT_SVG !== 'undefined' ? UI_ICON_EDIT_SVG : ''} '${escapeHtml(target.name)}' 총 평가금액 수동 입력 (${escapeHtml(target.institution)} · ${escapeHtml(target.account)})</strong>
      <span style="font-size:11px; color:var(--text-muted); font-weight:700;">보유 ${fmtNum(qty)}단위 · 누적 매입원금 ${fmtNum(cost)}원</span>
    </div>
    <div style="display:flex; flex-wrap:wrap; align-items:center; gap:6px;">
      <input type="text" inputmode="numeric" id="inlineManualEvalInput" value="${fmtNum(curEval)}" placeholder="총 평가금액 (원)" style="flex:1; min-width:170px; height:34px; padding:4px 10px; border:1px solid var(--border-strong); background:var(--surface); color:var(--text); font-size:13px; font-weight:800; text-align:right; font-variant-numeric:tabular-nums;" />
      <button type="button" class="btn-mini accent" id="inlineManualEvalSaveBtn" style="padding:7px 12px;">평가액 저장</button>
      <button type="button" class="btn-mini" id="inlineManualEvalResetCostBtn" style="padding:7px 10px;" title="평가금액을 누적 매입원금과 동일하게 맞춤">원금으로 초기화</button>
      <button type="button" class="btn-mini" id="inlineManualEvalCancelBtn" style="padding:7px 9px;">취소</button>
    </div>
    <div id="inlineManualEvalPreview" style="font-size:11.5px; color:var(--text-sub); font-variant-numeric:tabular-nums;"></div>
  `;

  const inp = box.querySelector('#inlineManualEvalInput');
  const prevEl = box.querySelector('#inlineManualEvalPreview');

  const updatePreview = () => {
    const val = parseNum(inp.value) || 0;
    const g = val - cost;
    const r = cost > 0 ? (g / cost) * 100 : 0;
    const unit = qty > 0 ? Math.round(val / qty) : 0;
    prevEl.innerHTML = `예상 평가손익: <strong class="${pnlToneClass(g)}">${profitSign(g)}${fmtNum(Math.abs(g))}원 (${profitSign(r)}${Math.abs(r).toFixed(2)}%)</strong> · 1단위 환산가: <strong>${fmtNum(unit)}원</strong>`;
  };
  updatePreview();

  inp.addEventListener('input', () => {
    const fmt = formatCommaInputStr(inp.value, false);
    if (inp.value !== fmt) inp.value = fmt;
    updatePreview();
  });
  inp.addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      saveManualEvalForHolding(target, parseNum(inp.value));
    }
  });

  box.querySelector('#inlineManualEvalSaveBtn').addEventListener('click', e => {
    e.preventDefault();
    e.stopPropagation();
    saveManualEvalForHolding(target, parseNum(inp.value));
  });
  box.querySelector('#inlineManualEvalResetCostBtn').addEventListener('click', e => {
    e.preventDefault();
    e.stopPropagation();
    inp.value = fmtNum(cost);
    updatePreview();
  });
  box.querySelector('#inlineManualEvalCancelBtn').addEventListener('click', e => {
    e.preventDefault();
    e.stopPropagation();
    box.remove();
  });

  box.addEventListener('click', e => e.stopPropagation());
  const strip = container.querySelector('.detail-summary-strip');
  if (strip && strip.parentNode) strip.parentNode.insertBefore(box, strip);
  else container.prepend(box);
  inp.focus();
  inp.select();
}

function bindManualEvalEditors(container, groupObj) {
  if (!groupObj || !Array.isArray(groupObj.items)) return;
  container.querySelectorAll('[data-edit-manual-eval]').forEach(btn => {
    btn.addEventListener('click', e => {
      e.preventDefault();
      e.stopPropagation();
      const idx = Number(btn.dataset.editManualEval);
      openInlineManualEvalEditor(container, groupObj, idx);
    });
  });
}


function bindHashtagButtons(container) {
  container.querySelectorAll('[data-htag]').forEach(btn => {
    btn.addEventListener('click', () => { activeHashtagFilter = btn.dataset.htag; renderAssetDetailModal(); });
  });
}

document.getElementById('closeAssetModal').addEventListener('click', () => document.getElementById('assetDetailModal').classList.remove('open'));
document.getElementById('assetDetailModal').addEventListener('click', e => { if (e.target.id === 'assetDetailModal') e.target.classList.remove('open'); });


/* ================= STOCK DETAIL ANALYSIS MODAL (v36.25: FIFO 연환산·누적수익·최근5회·배당분석) ================= */
let activeStockModalTarget = null;

function parseIsoDateMs(iso) {
  if (!iso) return NaN;
  const parts = String(iso).split('-').map(Number);
  if (parts.length < 3 || !parts[0] || !parts[1] || !parts[2]) return NaN;
  return new Date(parts[0], parts[1] - 1, parts[2]).getTime();
}

function diffDaysSafe(startIso, endIso) {
  const s = parseIsoDateMs(startIso);
  const e = parseIsoDateMs(endIso);
  if (!Number.isFinite(s) || !Number.isFinite(e)) return 1;
  return Math.max(1, Math.round((e - s) / 86400000));
}

function computeStockFifoAnalysis(itemObj, groupObj) {
  const inst = itemObj.institution || '';
  const acct = itemObj.account || '';
  const name = itemObj.name || '';
  const curPrice = Number(itemObj.curPrice) || 0;
  const curQty = Number(itemObj.qty) || 0;
  const curAvg = Number(itemObj.avgPrice) || 0;

  const cutoffYM = ymKey(state.currentYear, state.currentMonth);
  const todayIso = getTodayISO();
  const monthEndIso = `${state.currentYear}-${pad2(state.currentMonth)}-${pad2(daysInMonth(state.currentYear, state.currentMonth))}`;
  const refDateIso = todayIso.slice(0, 7) === cutoffYM ? todayIso : monthEndIso;

  // All transactions for this exact account + stock up to cutoffYM
  const allStockTxs = (state.secTransactions || [])
    .filter(tx => tx.institution === inst && tx.account === acct && tx.itemName === name
      && (tx.txType === 'buy' || tx.txType === 'sell' || tx.txType === 'dividend')
      && (!(tx.date || '') || (tx.date || '').slice(0, 7) <= cutoffYM))
    .slice()
    .sort((a, b) => (a.date !== b.date ? (a.date || '').localeCompare(b.date || '') : (a.createdAt || 0) - (b.createdAt || 0)));

  // Check if there are baseItems for this stock
  const baseHolding = ((groupObj && groupObj.baseItems) || []).find(
    b => b.institution === inst && b.account === acct && b.name === name
  );

  // FIFO lot queue: [{ date, qty, unitCost }]
  const lots = [];
  let firstInvestDate = '';
  let totalBuyAmount = 0;
  let totalRealizedGain = 0;
  let totalDividend = 0;
  let totalInterest = 0;
  let weightedCapitalYears = 0; // sum(lotCost * (holdDays / 365))
  let totalWeightedDaysNum = 0;
  let totalWeightedCostDen = 0;

  if (baseHolding && Number(baseHolding.qty) > 0) {
    const bQty = Number(baseHolding.qty) || 0;
    const bAvg = Number(baseHolding.avgPrice) || 0;
    const bDate = (allStockTxs[0] && allStockTxs[0].date) || `${state.currentYear}-01-01`;
    lots.push({ date: bDate, qty: bQty, unitCost: bAvg });
    totalBuyAmount += Math.round(bQty * bAvg);
    firstInvestDate = bDate;
  }

  // Dividend aggregations
  const divByYear = new Map(); // year -> { total, count }
  const curYearStr = String(state.currentYear);
  const curYearQuarters = [
    { q: 1, label: '1분기 (1~3월)', total: 0, units: [], count: 0 },
    { q: 2, label: '2분기 (4~6월)', total: 0, units: [], count: 0 },
    { q: 3, label: '3분기 (7~9월)', total: 0, units: [], count: 0 },
    { q: 4, label: '4분기 (10~12월)', total: 0, units: [], count: 0 }
  ];

  allStockTxs.forEach(tx => {
    const d = tx.date || refDateIso;
    if (tx.txType === 'buy') {
      if (!firstInvestDate || d < firstInvestDate) firstInvestDate = d;
      const qty = Number(tx.qty) || 0;
      const tradeAmt = Number(tx.amount) || Math.round(qty * (Number(tx.price) || 0));
      const fee = Number(tx.fee) || 0;
      const buyTotal = tradeAmt + fee;
      const unitCost = qty > 0 ? (buyTotal / qty) : 0;
      if (qty > 0) {
        lots.push({ date: d, qty, unitCost });
        totalBuyAmount += buyTotal;
      }
    } else if (tx.txType === 'sell') {
      let remToSell = Number(tx.qty) || 0;
      const tradeAmt = Number(tx.amount) || Math.round(remToSell * (Number(tx.price) || 0));
      const fee = Number(tx.fee) || 0;
      const tax = Number(tx.tax) || 0;
      const netProceeds = Math.max(0, tradeAmt - fee - tax);
      const netUnitSell = remToSell > 0 ? (netProceeds / remToSell) : 0;

      while (remToSell > 0 && lots.length > 0) {
        const lot = lots[0];
        const take = Math.min(remToSell, lot.qty);
        const lotCost = take * lot.unitCost;
        const lotProceeds = take * netUnitSell;
        totalRealizedGain += (lotProceeds - lotCost);

        const holdDays = diffDaysSafe(lot.date, d);
        weightedCapitalYears += lotCost * (holdDays / 365);
        totalWeightedDaysNum += lotCost * holdDays;
        totalWeightedCostDen += lotCost;

        lot.qty -= take;
        remToSell -= take;
        if (lot.qty <= 1e-9) lots.shift();
      }
    } else if (tx.txType === 'dividend') {
      const amt = Number(tx.amount) || 0;
      if (amt > 0) {
        const isPureDiv = typeof isPureStockDividendTx === 'function' ? isPureStockDividendTx(tx) : true;
        if (!isPureDiv) {
          totalInterest += amt;
          return;
        }
        totalDividend += amt;
        const yr = d.slice(0, 4);
        if (yr) {
          const prevY = divByYear.get(yr) || { year: yr, total: 0, count: 0 };
          prevY.total += amt;
          prevY.count += 1;
          divByYear.set(yr, prevY);
        }
        if (yr === curYearStr) {
          const mo = Number(d.slice(5, 7)) || 1;
          const qIdx = Math.min(3, Math.max(0, Math.floor((mo - 1) / 3)));
          const qObj = curYearQuarters[qIdx];
          qObj.total += amt;
          qObj.count += 1;
          // Unit dividend per share (use divUnit if stored, else compute from divQty)
          let unitVal = Number(tx.divUnit) || 0;
          if (!(unitVal > 0) && Number(tx.divQty) > 0) {
            unitVal = tx.isForeign
              ? Number((Number(tx.rawAmount || 0) / Number(tx.divQty)).toFixed(4))
              : Math.round(amt / Number(tx.divQty));
          }
          if (unitVal > 0) {
            qObj.units.push({ val: unitVal, isForeign: !!tx.isForeign });
          }
        }
      }
    }
  });

  // Remaining open FIFO lots -> unrealized cost & holding period up to refDateIso
  let openCostFifo = 0;
  let openQtyFifo = 0;
  lots.forEach(lot => {
    const lotCost = lot.qty * lot.unitCost;
    openCostFifo += lotCost;
    openQtyFifo += lot.qty;
    const holdDays = diffDaysSafe(lot.date, refDateIso);
    weightedCapitalYears += lotCost * (holdDays / 365);
    totalWeightedDaysNum += lotCost * holdDays;
    totalWeightedCostDen += lotCost;
  });

  const curEval = Math.round(curQty * curPrice);
  const curCost = Math.round(curQty * curAvg);
  const unrealizedGain = curEval - curCost;
  const unrealizedRate = curCost > 0 ? (unrealizedGain / curCost) * 100 : 0;

  const totalCumulativeGain = Math.round(unrealizedGain + totalRealizedGain + totalDividend + totalInterest);
  const denomCost = totalBuyAmount > 0 ? totalBuyAmount : curCost;
  const totalCumulativeRate = denomCost > 0 ? (totalCumulativeGain / denomCost) * 100 : 0;

  // FIFO Capital-Time Weighted Annualized Return
  const avgHoldDays = totalWeightedCostDen > 0 ? Math.round(totalWeightedDaysNum / totalWeightedCostDen) : 0;
  const fifoAnnualizedRate = weightedCapitalYears > 0
    ? (totalCumulativeGain / weightedCapitalYears) * 100
    : 0;

  const totalElapsedDays = firstInvestDate ? diffDaysSafe(firstInvestDate, refDateIso) : 0;

  // Recent 5 transactions (newest first)
  const recent5 = allStockTxs.slice().reverse().slice(0, 5);

  // Yearly dividend list (newest year first)
  const yearlyDividends = [...divByYear.values()].sort((a, b) => b.year.localeCompare(a.year));

  return {
    firstInvestDate,
    totalElapsedDays,
    refDateIso,
    curQty,
    curAvg,
    curPrice,
    curCost,
    curEval,
    unrealizedGain,
    unrealizedRate,
    totalRealizedGain: Math.round(totalRealizedGain),
    totalDividend: Math.round(totalDividend),
    totalInterest: Math.round(totalInterest),
    totalCumulativeGain,
    totalCumulativeRate,
    fifoAnnualizedRate,
    avgHoldDays,
    totalBuyAmount: Math.round(totalBuyAmount),
    recent5,
    yearlyDividends,
    curYearQuarters,
    hasDividends: totalDividend > 0
  };
}

function openStockAnalysisModal(groupObj, itemIdx) {
  const item = groupObj && Array.isArray(groupObj.items) ? groupObj.items[itemIdx] : null;
  if (!item) return;
  activeStockModalTarget = { group: groupObj, item };
  renderStockAnalysisModal();
  const modal = document.getElementById('stockAnalysisModal');
  if (modal) modal.classList.add('open');
}

function renderStockAnalysisModal() {
  if (!activeStockModalTarget) return;
  const { group, item } = activeStockModalTarget;
  const data = computeStockFifoAnalysis(item, group);
  const accent = (group && group.color) || 'var(--col-asset)';

  const win = document.getElementById('stockAnalysisModalWindow');
  if (win) win.style.setProperty('--modal-accent', accent);
  const tagEl = document.getElementById('stockModalTag');
  if (tagEl) tagEl.textContent = group.type === 'pension' ? '연금 종목분석' : '증권 종목분석';
  const titleEl = document.getElementById('stockModalTitle');
  if (titleEl) titleEl.textContent = `${item.name}${item.ticker ? ` (${item.ticker})` : ''}`;

  const body = document.getElementById('stockAnalysisModalBody');
  if (!body) return;

  const tagsHtml = (item.tags || []).map(t => `<span class="inline-htag">${t}</span>`).join(' ');
  const firstDateTxt = data.firstInvestDate
    ? `${data.firstInvestDate}`
    : '기록 없음';
  const elapsedTxt = data.totalElapsedDays > 0
    ? `투자 ${fmtNum(data.totalElapsedDays)}일 (${(data.totalElapsedDays / 365).toFixed(1)}년)`
    : '최초 매수일 미기록';

  const cumTone = pnlToneClass(data.totalCumulativeGain);
  const cumSign = profitSign(data.totalCumulativeGain);
  const annTone = pnlToneClass(data.fifoAnnualizedRate);
  const annSign = profitSign(data.fifoAnnualizedRate);
  const evalTone = pnlToneClass(data.unrealizedGain);
  const evalSign = profitSign(data.unrealizedGain);

  // Recent 5 transactions table
  const recentRowsHtml = data.recent5.length
    ? data.recent5.map(tx => {
        const isTrade = tx.txType === 'buy' || tx.txType === 'sell';
        let detailTxt = '';
        if (isTrade) {
          detailTxt = `${fmtNum(tx.qty)}주 × ${tx.isForeign ? `$${tx.rawPrice}` : `${fmtNum(tx.price)}원`}`;
          if (tx.txType === 'sell' && typeof tx._realizedGain === 'number') {
            const g = tx._realizedGain;
            const r = Number(tx._realizedRate) || 0;
            detailTxt += ` <span class="${pnlToneClass(g)}">(${profitSign(g)}${fmtNum(Math.abs(g))}원 · ${profitSign(r)}${Math.abs(r).toFixed(1)}%)</span>`;
          }
        } else {
          const kMeta = typeof getSecIncomeKindMeta === 'function' ? getSecIncomeKindMeta(tx) : { label: '주식배당', isDividend: true };
          const parts = [];
          if (kMeta.isDividend && tx.recordDate) parts.push(`기준 ${tx.recordDate}`);
          if (kMeta.isDividend && tx.divQty > 0 && tx.divUnit > 0) {
            parts.push(`${fmtNum(tx.divQty)}주 × ${tx.isForeign ? `$${tx.divUnit}` : `${fmtNum(tx.divUnit)}원`}`);
          }
          if (tx.isForeign && Number(tx.fxRate) > 0) {
            parts.push(`환율 ${fmtNum(tx.fxRate)}원`);
          }
          detailTxt = parts.length ? parts.join(' · ') : (tx.memo || kMeta.label);
        }
        const bCls = typeof getSecTxBadgeClass === 'function' ? getSecTxBadgeClass(tx) : tx.txType;
        const bLbl = typeof getSecTxBadgeLabel === 'function' ? getSecTxBadgeLabel(tx) : (TX_LABELS[tx.txType] || tx.txType);
        return `
          <tr>
            <td><span class="tx-badge ${bCls}">${bLbl}</span></td>
            <td style="text-align:left; color:var(--text-muted); font-weight:700;">${tx.date || '-'}</td>
            <td style="text-align:left;">${detailTxt}</td>
            <td class="td-main">${fmtNum(tx.amount)}원</td>
          </tr>
        `;
      }).join('')
    : `<tr><td colspan="4" style="text-align:center; color:var(--text-muted); padding:12px;">기록된 거래 내역이 없습니다.</td></tr>`;

  // Dividend section (only if hasDividends)
  let dividendSectionHtml = '';
  if (data.hasDividends) {
    const baseCostForYield = data.curCost > 0 ? data.curCost : data.totalBuyAmount;
    const yearlyRowsHtml = data.yearlyDividends.map(yItem => {
      const yCostYield = baseCostForYield > 0 ? (yItem.total / baseCostForYield) * 100 : 0;
      const yEvalYield = data.curEval > 0 ? (yItem.total / data.curEval) * 100 : 0;
      return `
        <tr>
          <td class="td-main">${yItem.year}년</td>
          <td>${yItem.count}회</td>
          <td class="td-main" style="color:var(--col-purple);">+${fmtNum(yItem.total)}원</td>
          <td style="color:var(--col-income); font-weight:800;">${yCostYield.toFixed(2)}%</td>
          <td style="color:var(--text-sub);">${yEvalYield.toFixed(2)}%</td>
        </tr>
      `;
    }).join('');

    const qCardsHtml = data.curYearQuarters.map(q => {
      let unitStr = '-';
      if (q.units.length) {
        const isFx = q.units[0].isForeign;
        const sumUnit = q.units.reduce((s, u) => s + u.val, 0);
        unitStr = isFx ? `$${Number(sumUnit.toFixed(3))}` : `${fmtNum(sumUnit)}원`;
      } else if (q.total > 0 && data.curQty > 0) {
        unitStr = `약 ${fmtNum(Math.round(q.total / data.curQty))}원`;
      }
      return `
        <div class="stock-q-card ${q.total > 0 ? 'has-div' : ''}">
          <div class="stock-q-lbl">${q.label}</div>
          <div class="stock-q-unit">${unitStr}</div>
          <div class="stock-q-sub">${q.total > 0 ? `총 ${fmtNum(q.total)}원 (${q.count}회)` : '배당 없음'}</div>
        </div>
      `;
    }).join('');

    dividendSectionHtml = `
      <div class="stock-sec-block">
        <div class="stock-sec-title">
          <span>■ 연도별 배당 총액 · 배당률</span>
          <span style="font-size:11px; color:var(--col-purple);">누적 배당 +${fmtNum(data.totalDividend)}원</span>
        </div>
        <div class="detail-table-wrap" style="border:1px solid var(--border); border-radius:10px;">
          <table class="detail-table" style="min-width:420px;">
            <thead>
              <tr>
                <th>연도</th>
                <th>지급횟수</th>
                <th>연간 배당총액</th>
                <th>매입원가 배당률</th>
                <th>현재가 배당률</th>
              </tr>
            </thead>
            <tbody>${yearlyRowsHtml}</tbody>
          </table>
        </div>
      </div>

      <div class="stock-sec-block">
        <div class="stock-sec-title">
          <span>■ ${state.currentYear}년 분기별 주당 배당단가</span>
          <span style="font-size:11px; color:var(--text-muted);">분기 합산 주당 단가 기준</span>
        </div>
        <div class="stock-q-grid">${qCardsHtml}</div>
      </div>
    `;
  }

  const isNoTickerItem = !(item.ticker && String(item.ticker).trim());
  const isFundItem = !!item.isFund || (typeof parseKrFundCode === 'function' && !!parseKrFundCode(item.ticker));
  const stockQtyDisp = isFundItem ? `${fmtNum(Math.round(data.curQty * 1000))}좌` : `${fmtNum(data.curQty)}주`;
  const stockPriceDisp = isFundItem
    ? `${Number(data.curAvg || 0).toLocaleString('ko-KR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} / ${Number(data.curPrice || 0).toLocaleString('ko-KR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}원`
    : `${fmtNum(data.curAvg)} / ${fmtNum(data.curPrice)}원`;

  body.innerHTML = `
    <div class="stock-hero-meta">
      <div>
        <strong>${item.institution}</strong> · ${item.account}
        ${tagsHtml ? `<span style="margin-left:6px;">${tagsHtml}</span>` : ''}
      </div>
      <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
        ${isNoTickerItem ? `<button type="button" class="btn-mini accent" id="stockModalManualEvalBtn">${typeof UI_ICON_EDIT_SVG !== 'undefined' ? UI_ICON_EDIT_SVG : ''} 평가액 수정</button>` : ''}
        <span style="font-size:11px; color:var(--text-muted);">기준일 ${data.refDateIso}</span>
      </div>
    </div>
    <div id="stockModalManualEvalSlot"></div>

    <div class="stock-kpi-grid">
      <div class="stock-kpi-card">
        <div class="stock-kpi-lbl">최초 투자시작일</div>
        <div class="stock-kpi-val">${firstDateTxt}</div>
        <div class="stock-kpi-sub">${elapsedTxt}</div>
      </div>
      <div class="stock-kpi-card">
        <div class="stock-kpi-lbl">${data.totalInterest > 0 && data.totalDividend === 0 ? '누적 총수익 (평가+실현+이자)' : (data.totalInterest > 0 ? '누적 총수익 (평가+실현+배당+이자)' : '누적 총수익 (평가+실현+배당)')}</div>
        <div class="stock-kpi-val ${cumTone}">${cumSign}${fmtNum(Math.abs(data.totalCumulativeGain))}원</div>
        <div class="stock-kpi-sub">평가 ${evalSign}${fmtCompact(Math.abs(data.unrealizedGain))} · 실현 ${profitSign(data.totalRealizedGain)}${fmtCompact(Math.abs(data.totalRealizedGain))}${data.totalDividend > 0 || data.totalInterest === 0 ? ` · 배당 +${fmtCompact(data.totalDividend)}` : ''}${data.totalInterest > 0 ? ` · 이자 +${fmtCompact(data.totalInterest)}` : ''}</div>
      </div>
      <div class="stock-kpi-card">
        <div class="stock-kpi-lbl">누적 수익률 (총투입 대비)</div>
        <div class="stock-kpi-val ${cumTone}">${cumSign}${Math.abs(data.totalCumulativeRate).toFixed(2)}%</div>
        <div class="stock-kpi-sub">총 매입누계 ${fmtCompact(data.totalBuyAmount || data.curCost)}원</div>
      </div>
      <div class="stock-kpi-card">
        <div class="stock-kpi-lbl">연간환산수익률 (FIFO 선입선출)</div>
        <div class="stock-kpi-val ${annTone}">${annSign}${Math.abs(data.fifoAnnualizedRate).toFixed(2)}%</div>
        <div class="stock-kpi-sub">평균 보유 ${fmtNum(data.avgHoldDays)}일 (가중)</div>
      </div>
    </div>

    <div class="detail-summary-strip">
      <div class="detail-stat"><div class="detail-stat-label">${isFundItem ? '보유좌수' : '보유수량'}</div><div class="detail-stat-val">${stockQtyDisp}</div></div>
      <div class="detail-stat"><div class="detail-stat-label">${isFundItem ? '평단 / 현재 기준가' : '평균단가 / 현재가'}</div><div class="detail-stat-val">${stockPriceDisp}</div></div>
      <div class="detail-stat"><div class="detail-stat-label">현재 평가금액</div><div class="detail-stat-val">${fmtNum(data.curEval)}원</div></div>
      <div class="detail-stat"><div class="detail-stat-label">보유 평가손익</div><div class="detail-stat-val ${evalTone}">${evalSign}${fmtNum(Math.abs(data.unrealizedGain))}원 (${evalSign}${Math.abs(data.unrealizedRate).toFixed(2)}%)</div></div>
    </div>

    <div class="stock-sec-block">
      <div class="stock-sec-title">
        <span>■ 최근 5회 거래 내역 (매수 · 매도 · 배당/이자)</span>
        <span style="font-size:11px; color:var(--text-muted);">최신순 최대 5건</span>
      </div>
      <div class="detail-table-wrap" style="border:1px solid var(--border); border-radius:10px;">
        <table class="detail-table" style="min-width:460px;">
          <thead>
            <tr>
              <th>구분</th>
              <th style="text-align:left;">거래일</th>
              <th style="text-align:left;">세부 내역</th>
              <th>금액</th>
            </tr>
          </thead>
          <tbody>${recentRowsHtml}</tbody>
        </table>
      </div>
    </div>

    ${dividendSectionHtml}
  `;

  const smEvalBtn = body.querySelector('#stockModalManualEvalBtn');
  if (smEvalBtn) {
    smEvalBtn.addEventListener('click', () => {
      const idx = (group && Array.isArray(group.items)) ? group.items.indexOf(item) : -1;
      const slot = body.querySelector('#stockModalManualEvalSlot');
      if (idx >= 0 && slot) {
        openInlineManualEvalEditor(slot, group, idx);
      }
    });
  }
}

function bindStockRowClickers(container, groupObj) {
  if (!groupObj || !Array.isArray(groupObj.items)) return;
  container.querySelectorAll('[data-open-stock-idx]').forEach(row => {
    row.addEventListener('click', e => {
      if (e.target && e.target.closest('button')) return;
      const idx = Number(row.dataset.openStockIdx);
      openStockAnalysisModal(groupObj, idx);
    });
  });
}

const closeStockModalBtn = document.getElementById('closeStockAnalysisModal');
if (closeStockModalBtn) {
  closeStockModalBtn.addEventListener('click', () => {
    document.getElementById('stockAnalysisModal').classList.remove('open');
  });
}
const stockModalBackdrop = document.getElementById('stockAnalysisModal');
if (stockModalBackdrop) {
  stockModalBackdrop.addEventListener('click', e => {
    if (e.target.id === 'stockAnalysisModal') {
      stockModalBackdrop.classList.remove('open');
    }
  });
}




/* ================= ACCOUNT DETAIL ANALYSIS MODAL (v37.38) ================= */
let activeAcctModalTarget = null; // { catId, instName, acctName }
let acctModalShowAllStocks = false;
let acctModalSortKey = 'totalGain';
let acctModalSortDir = 'desc';
let acctModalExcludeSoldOut = false;
let acctModalIsaCalibOpen = false;
let acctModalExpandedThemeKeys = new Set();
let acctModalExcludedKeys = new Set();
let acctModalReturnGroupCatId = null;

const ACCT_THEME_SEL_STORAGE_KEY = 'smartview_acct_theme_sel_v1';
const ACCT_GROUP_EXCL_STORAGE_KEY = 'smartview_group_excl_accts_v1';
const ACCT_MODAL_LEGACY_NPS_KEY = 'smartview_acct_modal_inc_nps_v1';

function loadGroupExcludedKeys(catId) {
  try {
    const raw = localStorage.getItem(ACCT_GROUP_EXCL_STORAGE_KEY);
    if (raw) {
      const map = JSON.parse(raw);
      if (map && Array.isArray(map[catId])) {
        return new Set(map[catId].filter(k => typeof k === 'string' && k.trim()));
      }
    }
    // v37.52 -> v37.53 migration: preserve previous 국민연금 제외 toggle state if present
    if (catId === 'ast_pen') {
      const legacyNps = localStorage.getItem(ACCT_MODAL_LEGACY_NPS_KEY);
      if (legacyNps === '0' || legacyNps === 'false') {
        return new Set(['__NPS__']);
      }
    }
    return new Set();
  } catch (e) {
    return new Set();
  }
}

function saveGroupExcludedKeys(catId, keySet) {
  if (!catId) return;
  try {
    const raw = localStorage.getItem(ACCT_GROUP_EXCL_STORAGE_KEY);
    const map = raw ? JSON.parse(raw) : {};
    map[catId] = [...(keySet || [])].filter(k => typeof k === 'string' && k.trim());
    localStorage.setItem(ACCT_GROUP_EXCL_STORAGE_KEY, JSON.stringify(map));
  } catch (e) {}
}
const ACCT_THEME_COLORS = ['#2563eb', '#7c3aed', '#0d9488', '#d97706', '#e11d48', '#16a34a', '#0284c7', '#c026d3', '#ea580c', '#4f46e5'];

function loadAcctThemePref(acctKey) {
  try {
    const raw = localStorage.getItem(ACCT_THEME_SEL_STORAGE_KEY);
    if (!raw) return { tags: [], includeCash: false };
    const map = JSON.parse(raw);
    const entry = map && map[acctKey];
    if (!entry || typeof entry !== 'object') return { tags: [], includeCash: false };
    return {
      tags: Array.isArray(entry.tags) ? entry.tags.filter(t => typeof t === 'string' && t.trim()) : [],
      includeCash: !!entry.includeCash
    };
  } catch (e) {
    return { tags: [], includeCash: false };
  }
}

function saveAcctThemePref(acctKey, pref) {
  try {
    const raw = localStorage.getItem(ACCT_THEME_SEL_STORAGE_KEY);
    const map = raw ? JSON.parse(raw) : {};
    map[acctKey] = {
      tags: Array.isArray(pref && pref.tags) ? pref.tags : [],
      includeCash: !!(pref && pref.includeCash)
    };
    localStorage.setItem(ACCT_THEME_SEL_STORAGE_KEY, JSON.stringify(map));
  } catch (e) {}
}

function computeAccountThemeAllocation(activeHoldings, selectedTags, cashAmt = 0, includeCash = false, npsAmt = 0) {
  const holdings = Array.isArray(activeHoldings) ? activeHoldings : [];
  const selTags = Array.isArray(selectedTags) ? selectedTags : [];
  const buckets = new Map();
  selTags.forEach((tag, idx) => {
    buckets.set(tag, {
      key: `tag:${tag}`,
      label: tag,
      shortLabel: tag,
      priority: idx + 1,
      color: ACCT_THEME_COLORS[idx % ACCT_THEME_COLORS.length],
      amount: 0,
      items: [],
      isOther: false,
      isCash: false
    });
  });

  const otherItems = [];
  let otherAmt = 0;
  let stockEvalSum = 0;
  const overlaps = [];
  let overlapEvalSum = 0;

  holdings.forEach(h => {
    const ev = Math.max(0, Math.round(Number(h.evalAmt) || 0));
    stockEvalSum += ev;
    const hTags = Array.isArray(h.tags) ? h.tags : [];
    const matched = selTags.filter(t => hTags.includes(t));
    if (!matched.length) {
      otherAmt += ev;
      otherItems.push(h);
    } else {
      const winner = matched[0];
      const b = buckets.get(winner);
      if (b) {
        b.amount += ev;
        b.items.push(h);
      }
      if (matched.length >= 2) {
        overlapEvalSum += ev;
        overlaps.push({
          name: h.name,
          evalAmt: ev,
          assignedTag: winner,
          otherTags: matched.slice(1)
        });
      }
    }
  });

  const cashIncludedAmt = (includeCash && Number(cashAmt) > 0) ? Math.round(Number(cashAmt)) : 0;
  const npsIncludedAmt = Number(npsAmt) > 0 ? Math.round(Number(npsAmt)) : 0;
  const totalBase = stockEvalSum + cashIncludedAmt + npsIncludedAmt;

  const slices = [];
  selTags.forEach(tag => {
    const b = buckets.get(tag);
    if (!b) return;
    b.items.sort((a, bItem) => (Number(bItem.evalAmt) || 0) - (Number(a.evalAmt) || 0));
    b.pct = totalBase > 0 ? (b.amount / totalBase) * 100 : 0;
    slices.push(b);
  });

  if (otherItems.length > 0 || otherAmt > 0) {
    otherItems.sort((a, bItem) => (Number(bItem.evalAmt) || 0) - (Number(a.evalAmt) || 0));
    slices.push({
      key: '__other__',
      label: '기타 (미선택·미지정)',
      shortLabel: '기타',
      priority: null,
      color: '#94a3b8',
      amount: otherAmt,
      items: otherItems,
      pct: totalBase > 0 ? (otherAmt / totalBase) * 100 : 0,
      isOther: true,
      isCash: false
    });
  }

  if (npsIncludedAmt > 0) {
    slices.push({
      key: '__nps__',
      label: '국민연금 (공적연금)',
      shortLabel: '국민연금',
      priority: null,
      color: '#7c3aed',
      amount: npsIncludedAmt,
      items: [],
      pct: totalBase > 0 ? (npsIncludedAmt / totalBase) * 100 : 0,
      isOther: false,
      isCash: false,
      isNps: true
    });
  }

  if (cashIncludedAmt > 0) {
    slices.push({
      key: '__cash__',
      label: '예수금',
      shortLabel: '예수금',
      priority: null,
      color: '#64748b',
      amount: cashIncludedAmt,
      items: [],
      pct: totalBase > 0 ? (cashIncludedAmt / totalBase) * 100 : 0,
      isOther: false,
      isCash: true,
      isNps: false
    });
  }

  return {
    totalBase,
    stockEvalSum,
    cashIncludedAmt,
    npsIncludedAmt,
    slices,
    overlaps,
    overlapEvalSum
  };
}

function escAcctHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function computeAccountAnalysis(instName, acctName, groupObj) {
  const cutoffYM = ymKey(state.currentYear, state.currentMonth);
  const todayIso = getTodayISO();
  const monthEndIso = `${state.currentYear}-${pad2(state.currentMonth)}-${pad2(daysInMonth(state.currentYear, state.currentMonth))}`;
  const refDateIso = todayIso.slice(0, 7) === cutoffYM ? todayIso : monthEndIso;
  const curYearStr = String(state.currentYear);

  const metaKey = `${instName}|${acctName}`;
  const mInfo = (groupObj && groupObj.accountMeta && groupObj.accountMeta[metaKey]) || null;
  const invAcc = (state.investAccounts || []).find(a => a.institution === instName && a.account === acctName) || null;
  const isForeignAcct = !!(invAcc && invAcc.isForeign);
  const isPensionAcct = !!((groupObj && groupObj.type === 'pension') || (mInfo && mInfo.isPension) || (invAcc && invAcc.isPension));
  const isGoldSpotAcct = typeof isGoldSpotInvestAccount === 'function' ? isGoldSpotInvestAccount(invAcc, null) : false;
  const isTaxExemptAcct = typeof isTaxExemptInvestAccount === 'function' ? isTaxExemptInvestAccount(invAcc, null) : isPensionAcct;
  const isIsaAcct = (typeof classifySecAccountTaxBucket === 'function'
    ? classifySecAccountTaxBucket(invAcc, { account: acctName, productName: (invAcc && invAcc.productName) || '' }) === 'isa'
    : /ISA/i.test(`${acctName} ${(invAcc && invAcc.productName) || ''}`));
  const isaTypeRaw = (invAcc && invAcc.isaType) || (mInfo && mInfo.isaType) || '';
  const isaType = isaTypeRaw === 'seomin' ? 'seomin' : 'general';

  const allAcctTxs = (state.secTransactions || [])
    .filter(tx => tx && tx.institution === instName && tx.account === acctName
      && (!(tx.date || '') || (tx.date || '').slice(0, 7) <= cutoffYM))
    .slice()
    .sort((a, b) => (a.date !== b.date ? (a.date || '').localeCompare(b.date || '') : (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0)));

  const yearMap = new Map();
  const ensureYear = (yr) => {
    const key = yr || curYearStr;
    if (!yearMap.has(key)) {
      yearMap.set(key, {
        year: key,
        deposit: 0, withdraw: 0,
        buyAmt: 0, buyCount: 0,
        sellAmt: 0, sellCount: 0,
        realizedGain: 0, realizedCost: 0,
        dividend: 0, divCount: 0,
        interest: 0, intCount: 0,
        divTax: 0, fee: 0, sellTax: 0
      });
    }
    return yearMap.get(key);
  };

  const curYearQuarters = [
    { q: 1, label: '1분기 (1~3월)', dividend: 0, interest: 0, realizedGain: 0, divCount: 0, sellCount: 0 },
    { q: 2, label: '2분기 (4~6월)', dividend: 0, interest: 0, realizedGain: 0, divCount: 0, sellCount: 0 },
    { q: 3, label: '3분기 (7~9월)', dividend: 0, interest: 0, realizedGain: 0, divCount: 0, sellCount: 0 },
    { q: 4, label: '4분기 (10~12월)', dividend: 0, interest: 0, realizedGain: 0, divCount: 0, sellCount: 0 }
  ];

  const stockMap = new Map();
  const ensureStock = (name) => {
    const k = name || '__ACCT_COMMON__';
    if (!stockMap.has(k)) {
      stockMap.set(k, {
        name: name || '(계좌 공통 이자·배당)',
        isCommon: !name,
        ticker: '',
        isFund: false,
        holdingIdx: -1,
        curQty: 0,
        curCost: 0,
        curEval: 0,
        unrealizedGain: 0,
        realizedGain: 0,
        dividend: 0,
        interest: 0,
        buyAmt: 0,
        sellCount: 0,
        divCount: 0
      });
    }
    return stockMap.get(k);
  };

  // Seed active holdings in this account
  const grpItems = (groupObj && Array.isArray(groupObj.items)) ? groupObj.items : [];
  let curStockEval = 0;
  let curStockCost = 0;
  let activeCount = 0;
  const activeHoldings = [];
  const tagCatalogMap = new Map();

  grpItems.forEach((it, idx) => {
    if (!it || it.institution !== instName || it.account !== acctName) return;
    const qty = Number(it.qty) || 0;
    const avg = Number(it.avgPrice) || 0;
    const cur = Number(it.curPrice) || 0;
    const cost = Math.round(qty * avg);
    const ev = Math.round(qty * cur);
    curStockEval += ev;
    curStockCost += cost;
    activeCount += 1;

    const normTags = typeof normalizeHashtags === 'function'
      ? normalizeHashtags(it.tags)
      : (Array.isArray(it.tags) ? [...new Set(it.tags.map(t => String(t || '').trim()).filter(Boolean))] : []);
    activeHoldings.push({
      name: it.name || '',
      ticker: it.ticker || '',
      evalAmt: ev,
      costAmt: cost,
      gainAmt: ev - cost,
      tags: normTags,
      holdingIdx: idx
    });
    normTags.forEach(t => {
      if (!tagCatalogMap.has(t)) tagCatalogMap.set(t, { tag: t, totalEval: 0, count: 0 });
      const entry = tagCatalogMap.get(t);
      entry.totalEval += Math.max(0, ev);
      entry.count += 1;
    });

    const st = ensureStock(it.name);
    st.ticker = it.ticker || st.ticker;
    st.isFund = !!it.isFund || (typeof parseKrFundCode === 'function' && !!parseKrFundCode(it.ticker));
    st.holdingIdx = idx;
    st.curQty = qty;
    st.curCost = cost;
    st.curEval = ev;
    st.unrealizedGain = ev - cost;
  });

  const acctTagCatalog = [...tagCatalogMap.values()].sort((a, b) =>
    (b.totalEval - a.totalEval) || (b.count - a.count) || a.tag.localeCompare(b.tag, 'ko')
  );

  // Base items (if any migrated holdings exist)
  let baseCostSum = 0;
  ((groupObj && groupObj.baseItems) || []).forEach(b => {
    if (!b || b.institution !== instName || b.account !== acctName) return;
    const bq = Number(b.qty) || 0;
    const ba = Number(b.avgPrice) || 0;
    if (bq > 0 && ba > 0) baseCostSum += Math.round(bq * ba);
  });

  let firstDate = '';
  let totalDeposit = 0;
  let totalWithdraw = 0;
  let totalBuyAmt = 0;
  let totalBuyFee = 0;
  let totalBuyCount = 0;
  let totalSellAmt = 0;
  let totalSellFee = 0;
  let totalSellTax = 0;
  let totalSellCount = 0;
  let totalRealizedGain = 0;
  let totalRealizedCost = 0;
  let totalDividend = 0;
  let totalDivCount = 0;
  let totalInterest = 0;
  let totalIntCount = 0;
  let totalDivTax = 0;
  let totalDivGross = 0;

  allAcctTxs.forEach(tx => {
    const d = String(tx.date || '').trim();
    if (d && (!firstDate || d < firstDate)) firstDate = d;
    const yr = d.slice(0, 4) || curYearStr;
    const mo = Number(d.slice(5, 7)) || 1;
    const qIdx = Math.min(3, Math.max(0, Math.floor((mo - 1) / 3)));
    const yRow = ensureYear(yr);

    if (tx.txType === 'deposit') {
      const amt = Number(tx.amount) || 0;
      totalDeposit += amt;
      yRow.deposit += amt;
      return;
    }
    if (tx.txType === 'withdraw') {
      const amt = Number(tx.amount) || 0;
      totalWithdraw += amt;
      yRow.withdraw += amt;
      return;
    }
    if (tx.txType === 'buy') {
      const tradeAmt = Number(tx.amount) || Math.round((Number(tx.qty) || 0) * (Number(tx.price) || 0));
      const fee = Number(tx.fee) || 0;
      totalBuyAmt += tradeAmt;
      totalBuyFee += fee;
      totalBuyCount += 1;
      yRow.buyAmt += tradeAmt;
      yRow.buyCount += 1;
      yRow.fee += fee;
      if (tx.itemName) {
        const st = ensureStock(tx.itemName);
        st.buyAmt += tradeAmt + fee;
        if (tx.ticker && !st.ticker) st.ticker = tx.ticker;
      }
      return;
    }
    if (tx.txType === 'sell') {
      const tradeAmt = Number(tx.amount) || Math.round((Number(tx.qty) || 0) * (Number(tx.price) || 0));
      const fee = Number(tx.fee) || 0;
      const tax = Number(tx.tax) || 0;
      const rg = Number(tx._realizedGain) || 0;
      const rc = Number(tx._costBasis) || 0;
      totalSellAmt += tradeAmt;
      totalSellFee += fee;
      totalSellTax += tax;
      totalSellCount += 1;
      totalRealizedGain += rg;
      totalRealizedCost += rc;
      yRow.sellAmt += tradeAmt;
      yRow.sellCount += 1;
      yRow.fee += fee;
      yRow.sellTax += tax;
      yRow.realizedGain += rg;
      yRow.realizedCost += rc;
      if (yr === curYearStr) {
        curYearQuarters[qIdx].realizedGain += rg;
        curYearQuarters[qIdx].sellCount += 1;
      }
      if (tx.itemName) {
        const st = ensureStock(tx.itemName);
        st.realizedGain += rg;
        st.sellCount += 1;
        if (tx.ticker && !st.ticker) st.ticker = tx.ticker;
      }
      return;
    }
    if (tx.txType === 'dividend') {
      const amt = Number(tx.amount) || 0;
      const dTax = Math.max(0, Number(tx.tax) || 0);
      const dGross = Number(tx.grossAmount) > 0 ? Number(tx.grossAmount) : (amt + dTax);
      const isPureDiv = typeof isPureStockDividendTx === 'function' ? isPureStockDividendTx(tx) : true;
      if (amt > 0 || dTax > 0) {
        totalDivTax += dTax;
        totalDivGross += dGross;
        yRow.divTax += dTax;
      }
      if (amt > 0) {
        if (isPureDiv) {
          totalDividend += amt;
          totalDivCount += 1;
          yRow.dividend += amt;
          yRow.divCount += 1;
          if (yr === curYearStr) {
            curYearQuarters[qIdx].dividend += amt;
            curYearQuarters[qIdx].divCount += 1;
          }
          const st = ensureStock(tx.itemName || '');
          st.dividend += amt;
          st.divCount += 1;
          if (tx.ticker && !st.ticker) st.ticker = tx.ticker;
        } else {
          totalInterest += amt;
          totalIntCount += 1;
          yRow.interest += amt;
          yRow.intCount += 1;
          if (yr === curYearStr) {
            curYearQuarters[qIdx].interest += amt;
          }
          const st = ensureStock(tx.itemName || '');
          st.interest += amt;
        }
      }
    }
  });

  const cash = mInfo ? Math.round(Number(mInfo.cash) || 0) : 0;
  const totalBalance = curStockEval + cash;
  const unrealizedGain = curStockEval - curStockCost;
  const unrealizedRate = curStockCost > 0 ? (unrealizedGain / curStockCost) * 100 : 0;
  const netDeposit = totalDeposit - totalWithdraw;
  const totalBuyCost = totalBuyAmt + totalBuyFee + baseCostSum;
  const totalFeesAndTaxes = totalBuyFee + totalSellFee + totalSellTax + totalDivTax;
  const realizedRate = totalRealizedCost > 0 ? (totalRealizedGain / totalRealizedCost) * 100 : 0;
  const totalConfirmedProfit = Math.round(totalRealizedGain + totalDividend + totalInterest);
  const totalCumulativeGain = Math.round(unrealizedGain + totalConfirmedProfit);

  let roiBase = 0;
  let roiBaseLabel = '투입원금 대비';
  if (netDeposit > 0) {
    roiBase = netDeposit;
    roiBaseLabel = '순입금 대비';
  } else if (totalBuyCost > 0) {
    roiBase = totalBuyCost;
    roiBaseLabel = '매입누계 대비';
  } else if (curStockCost > 0) {
    roiBase = curStockCost;
    roiBaseLabel = '보유원가 대비';
  }
  const totalCumulativeRate = roiBase > 0 ? (totalCumulativeGain / roiBase) * 100 : 0;
  const elapsedDays = firstDate ? diffDaysSafe(firstDate, refDateIso) : 0;

  const yearlyAsc = [...yearMap.values()]
    .map(r => ({
      ...r,
      dividend: Math.round(r.dividend),
      interest: Math.round(r.interest),
      netDeposit: Math.round(r.deposit - r.withdraw),
      divIntTotal: Math.round(r.dividend + r.interest),
      realizedGain: Math.round(r.realizedGain),
      realizedRate: r.realizedCost > 0 ? (r.realizedGain / r.realizedCost) * 100 : 0,
      confirmedProfit: Math.round(r.dividend + r.interest + r.realizedGain)
    }))
    .sort((a, b) => a.year.localeCompare(b.year));

  // v37.40: 연도별 배당성장률 (전년 대비 YoY) 및 배당 연평균 성장률 (CAGR) 계산
  const yearlyByKey = new Map(yearlyAsc.map(r => [r.year, r]));
  let seenAnyPrevDiv = false;
  yearlyAsc.forEach((r, idx) => {
    const prevYrKey = String(Number(r.year) - 1);
    const prevRow = yearlyByKey.get(prevYrKey) || null;
    const prevDiv = prevRow ? prevRow.dividend : 0;
    r.prevYearKey = prevYrKey;
    r.prevYearDividend = prevDiv;
    if (prevDiv > 0 && r.dividend > 0) {
      r.divGrowthPct = ((r.dividend - prevDiv) / prevDiv) * 100;
      r.divGrowthStatus = 'yoy';
    } else if (prevDiv > 0 && r.dividend === 0) {
      if (r.year < curYearStr) {
        r.divGrowthPct = -100;
        r.divGrowthStatus = 'yoy';
      } else {
        r.divGrowthPct = null;
        r.divGrowthStatus = 'none';
      }
    } else if (r.dividend > 0 && (idx > 0 || seenAnyPrevDiv)) {
      r.divGrowthPct = null;
      r.divGrowthStatus = 'new';
    } else {
      r.divGrowthPct = null;
      r.divGrowthStatus = 'none';
    }
    if (r.dividend > 0) seenAnyPrevDiv = true;
  });

  const posDivYears = yearlyAsc.filter(r => r.dividend > 0);
  let divCagrMeta = null;
  if (posDivYears.length >= 2) {
    const firstD = posDivYears[0];
    const lastD = posDivYears[posDivYears.length - 1];
    const spanYears = Number(lastD.year) - Number(firstD.year);
    if (spanYears > 0 && firstD.dividend > 0 && lastD.dividend > 0) {
      divCagrMeta = {
        pct: (Math.pow(lastD.dividend / firstD.dividend, 1 / spanYears) - 1) * 100,
        fromYear: firstD.year,
        toYear: lastD.year,
        fromDiv: firstD.dividend,
        toDiv: lastD.dividend,
        spanYears
      };
    }
  }

  const yearlyRows = yearlyAsc.slice().reverse();

  const stockContribs = [...stockMap.values()]
    .map(s => ({
      ...s,
      divInt: Math.round(s.dividend + s.interest),
      totalGain: Math.round(s.unrealizedGain + s.realizedGain + s.dividend + s.interest)
    }))
    .sort((a, b) => (b.totalGain !== a.totalGain ? b.totalGain - a.totalGain : b.curEval - a.curEval));

  const recent10 = allAcctTxs.slice().reverse().slice(0, 10);

  // v37.41: ISA 계좌 전용 손익통산 · 비과세 한도 추정 계산
  let isaNetting = null;
  if (isIsaAcct) {
    const bondItemSet = new Set();
    const etfFundItemSet = new Set();
    const bondNameRe = /(캐피탈|국고채|국채|회사채|금융채|단기채|전단채|특수채|지방채|산금채|중금채|카드\d|증권\d|금융\d|할부\d|은행\d)/i;
    const isEtfOrFundName = (nm, ticker, isFundFlag) => {
      if (isFundFlag) return true;
      if (ticker && typeof parseKrFundCode === 'function' && parseKrFundCode(ticker)) return true;
      if (typeof isEtfStockName === 'function' && isEtfStockName(nm)) return true;
      return /(ETF|ETN|펀드)/i.test(String(nm || ''));
    };

    grpItems.forEach(it => {
      if (!it || it.institution !== instName || it.account !== acctName || !it.name) return;
      const tagsStr = Array.isArray(it.tags) ? it.tags.join(' ') : '';
      const isEF = isEtfOrFundName(it.name, it.ticker, it.isFund);
      if (isEF) etfFundItemSet.add(it.name);
      if (!isEF && (tagsStr.includes('채권') || bondNameRe.test(it.name))) {
        bondItemSet.add(it.name);
      }
    });
    allAcctTxs.forEach(tx => {
      const nm = String(tx.itemName || '').trim();
      if (!nm) return;
      const isEF = isEtfOrFundName(nm, tx.ticker, tx.isFund);
      if (isEF) etfFundItemSet.add(nm);
      const incKind = tx.txType === 'dividend' && typeof getSecIncomeKind === 'function'
        ? getSecIncomeKind(tx)
        : (tx.incomeKind || 'dividend');
      if (!isEF && (incKind === 'bond_interest' || bondNameRe.test(nm))) {
        bondItemSet.add(nm);
      }
    });

    let rpInt = 0;
    let depInt = 0;
    let bondCommonInt = 0;
    let stockDiv = 0;
    let etfDiv = 0;
    let stockTradeNet = 0;
    let stockSellCnt = 0;
    let etfTradeNet = 0;
    let etfSellCnt = 0;
    const bondItemMap = new Map(); // name -> { rawInt, realized }
    const ensureBondItem = (nm) => {
      if (!bondItemMap.has(nm)) bondItemMap.set(nm, { rawInt: 0, realized: 0 });
      return bondItemMap.get(nm);
    };

    allAcctTxs.forEach(tx => {
      const nm = String(tx.itemName || '').trim();
      if (tx.txType === 'dividend') {
        const amt = Number(tx.amount) || 0;
        if (!(amt > 0)) return;
        const incKind = typeof getSecIncomeKind === 'function' ? getSecIncomeKind(tx) : (tx.incomeKind || 'dividend');
        if (incKind === 'rp_interest') {
          rpInt += amt;
        } else if (incKind === 'deposit_interest') {
          depInt += amt;
        } else if (incKind === 'bond_interest' || (nm && bondItemSet.has(nm))) {
          if (nm) ensureBondItem(nm).rawInt += amt;
          else bondCommonInt += amt;
        } else {
          if (nm && etfFundItemSet.has(nm)) etfDiv += amt;
          else stockDiv += amt;
        }
      } else if (tx.txType === 'sell') {
        const rg = Number(tx._realizedGain) || 0;
        if (nm && bondItemSet.has(nm)) {
          ensureBondItem(nm).realized += rg;
        } else if (nm && etfFundItemSet.has(nm)) {
          etfTradeNet += rg;
          etfSellCnt += 1;
        } else {
          stockTradeNet += rg;
          stockSellCnt += 1;
        }
      }
    });

    let bondIntRaw = bondCommonInt;
    let bondIntEst = bondCommonInt;
    let bondRealizedSum = 0;
    bondItemMap.forEach(b => {
      bondIntRaw += b.rawInt;
      bondRealizedSum += b.realized;
      // 단기채 경과이자 상쇄 반영: 실현손실(음수)만 이자에서 차감, 할인채 상환차익(양수)은 비과세 제외
      bondIntEst += Math.max(0, b.rawInt + Math.min(0, b.realized));
    });
    const bondAdjAmt = Math.max(0, Math.round(bondIntRaw - bondIntEst));

    rpInt = Math.round(rpInt);
    depInt = Math.round(depInt);
    bondIntRaw = Math.round(bondIntRaw);
    bondIntEst = Math.round(bondIntEst);
    bondRealizedSum = Math.round(bondRealizedSum);
    stockDiv = Math.round(stockDiv);
    etfDiv = Math.round(etfDiv);
    stockTradeNet = Math.round(stockTradeNet);
    etfTradeNet = Math.round(etfTradeNet);

    // 국내 상장주식 매매: 순이익(+)은 비과세 제외, 순손실(-)만 손익통산 차감
    const stockTradeTaxable = Math.min(0, stockTradeNet);
    const interestTotal = rpInt + bondIntEst + depInt;
    const dividendTotal = stockDiv + etfDiv;
    const tradeNetting = stockTradeTaxable + etfTradeNet;
    const ledgerRawNet = interestTotal + dividendTotal + tradeNetting;
    const ledgerTaxableNet = Math.max(0, ledgerRawNet);

    // v37.42: 증권사 확정 과표 기준점 보정 (기준일까지 확정치 고정 + 기준일 초과 거래만 가계부 추정 가산)
    const rawAnchorSrc = (invAcc && invAcc.isaTaxAnchor) || (mInfo && mInfo.isaTaxAnchor) || null;
    const isaTaxAnchor = (rawAnchorSrc && typeof rawAnchorSrc === 'object'
      && /^\d{4}-\d{2}-\d{2}$/.test(String(rawAnchorSrc.date || ''))
      && Number.isFinite(Number(rawAnchorSrc.amount)))
      ? { date: String(rawAnchorSrc.date), amount: Math.round(Number(rawAnchorSrc.amount)), memo: String(rawAnchorSrc.memo || '').trim() }
      : null;
    const anchorActive = !!(isaTaxAnchor && isaTaxAnchor.date <= refDateIso);
    const anchorInFuture = !!(isaTaxAnchor && isaTaxAnchor.date > refDateIso);

    let postAnchorDelta = 0;
    let postAnchorCount = 0;
    if (anchorActive) {
      let postRp = 0, postDep = 0, postBondCommon = 0, postStockDiv = 0, postEtfDiv = 0;
      let postStockTrade = 0, postEtfTrade = 0;
      const postBondMap = new Map();
      const ensurePostBond = (nm) => {
        if (!postBondMap.has(nm)) postBondMap.set(nm, { rawInt: 0, realized: 0 });
        return postBondMap.get(nm);
      };
      allAcctTxs.forEach(tx => {
        const dStr = String(tx.date || '').trim();
        if (!dStr || dStr <= isaTaxAnchor.date) return;
        const nm = String(tx.itemName || '').trim();
        if (tx.txType === 'dividend') {
          const amt = Number(tx.amount) || 0;
          if (!(amt > 0)) return;
          postAnchorCount += 1;
          const incKind = typeof getSecIncomeKind === 'function' ? getSecIncomeKind(tx) : (tx.incomeKind || 'dividend');
          if (incKind === 'rp_interest') postRp += amt;
          else if (incKind === 'deposit_interest') postDep += amt;
          else if (incKind === 'bond_interest' || (nm && bondItemSet.has(nm))) {
            if (nm) ensurePostBond(nm).rawInt += amt;
            else postBondCommon += amt;
          } else {
            if (nm && etfFundItemSet.has(nm)) postEtfDiv += amt;
            else postStockDiv += amt;
          }
        } else if (tx.txType === 'sell') {
          const rg = Number(tx._realizedGain) || 0;
          if (nm && bondItemSet.has(nm)) {
            ensurePostBond(nm).realized += rg;
            postAnchorCount += 1;
          } else if (nm && etfFundItemSet.has(nm)) {
            postEtfTrade += rg;
            postAnchorCount += 1;
          } else {
            postStockTrade += rg;
            if (rg < 0) postAnchorCount += 1;
          }
        }
      });
      let postBondEst = postBondCommon;
      postBondMap.forEach(b => {
        postBondEst += Math.max(0, b.rawInt + Math.min(0, b.realized));
      });
      postAnchorDelta = Math.round(postRp + postDep + postBondEst + postStockDiv + postEtfDiv + Math.min(0, postStockTrade) + postEtfTrade);
    }

    const rawNetProfit = anchorActive ? (isaTaxAnchor.amount + postAnchorDelta) : ledgerRawNet;
    const taxableNet = Math.max(0, rawNetProfit);
    const anchorDiffVsLedger = anchorActive ? (taxableNet - ledgerTaxableNet) : 0;

    const taxFreeLimit = isaType === 'seomin' ? 4000000 : 2000000;
    const usedPct = taxFreeLimit > 0 ? (taxableNet / taxFreeLimit) * 100 : 0;
    const remaining = Math.max(0, taxFreeLimit - taxableNet);
    const excess = Math.max(0, taxableNet - taxFreeLimit);
    const estIsaTax = Math.round(excess * 0.099);
    const domRatePct = typeof getEffectiveTaxRates === 'function' ? (getEffectiveTaxRates().domDividendTaxPct || 15.4) : 15.4;
    const estNormalTax = Math.round(taxableNet * (domRatePct / 100));
    const estTaxSaved = Math.max(0, estNormalTax - estIsaTax);

    isaNetting = {
      isaType,
      isaTypeLabel: isaType === 'seomin' ? '서민형' : '일반형',
      taxFreeLimit,
      rpInt, depInt,
      bondIntRaw, bondIntEst, bondAdjAmt, bondRealizedSum,
      interestTotal,
      stockDiv, etfDiv, dividendTotal,
      stockTradeNet, stockTradeTaxable, stockSellCnt,
      etfTradeNet, etfSellCnt, tradeNetting,
      ledgerRawNet, ledgerTaxableNet,
      isaTaxAnchor, anchorActive, anchorInFuture,
      postAnchorDelta, postAnchorCount, anchorDiffVsLedger,
      rawNetProfit, taxableNet,
      usedPct, remaining, excess,
      estIsaTax, domRatePct, estNormalTax, estTaxSaved
    };
  }

  return {
    instName, acctName,
    productName: (invAcc && invAcc.productName) || (mInfo && mInfo.productName) || '',
    isForeignAcct, isPensionAcct, isGoldSpotAcct, isTaxExemptAcct,
    isIsaAcct, isaType, isaNetting,
    taxLimit: mInfo ? (Number(mInfo.taxLimit) || 0) : 0,
    ytdDeposit: mInfo ? (Number(mInfo.ytdDeposit) || 0) : 0,
    includeTaxCredit: mInfo ? (mInfo.includeTaxCredit !== false) : false,
    taxType: (mInfo && mInfo.taxType) || '',
    refDateIso, firstDate, elapsedDays,
    txCount: allAcctTxs.length,
    activeCount, cash, totalBalance,
    curStockEval: Math.round(curStockEval),
    curStockCost: Math.round(curStockCost),
    unrealizedGain: Math.round(unrealizedGain),
    unrealizedRate,
    totalDeposit: Math.round(totalDeposit),
    totalWithdraw: Math.round(totalWithdraw),
    netDeposit: Math.round(netDeposit),
    totalBuyAmt: Math.round(totalBuyAmt),
    totalBuyCount,
    totalSellAmt: Math.round(totalSellAmt),
    totalSellCount,
    totalRealizedGain: Math.round(totalRealizedGain),
    totalRealizedCost: Math.round(totalRealizedCost),
    realizedRate,
    totalDividend: Math.round(totalDividend),
    totalDivCount,
    totalInterest: Math.round(totalInterest),
    totalIntCount,
    totalDivTax: Math.round(totalDivTax),
    totalDivGross: Math.round(totalDivGross),
    totalBuyFee: Math.round(totalBuyFee),
    totalSellFee: Math.round(totalSellFee),
    totalSellTax: Math.round(totalSellTax),
    totalFeesAndTaxes: Math.round(totalFeesAndTaxes),
    totalConfirmedProfit,
    totalCumulativeGain,
    roiBase: Math.round(roiBase),
    roiBaseLabel,
    totalCumulativeRate,
    yearlyRows,
    divCagrMeta,
    curYearQuarters,
    stockContribs,
    recent10,
    activeHoldings,
    acctTagCatalog
  };
}


/* ---- v37.52~v37.53: 연금 / 증권 전체 통합 분석 엔진 (대상 계좌·국민연금 자유 선택 지원) ---- */
function computeGroupAnalysis(groupObj, excludedKeySet = null) {
  const exclSet = excludedKeySet instanceof Set ? excludedKeySet : new Set(Array.isArray(excludedKeySet) ? excludedKeySet : []);
  const isKeySelected = (k) => !exclSet.has(k);

  const cutoffYM = ymKey(state.currentYear, state.currentMonth);
  const todayIso = getTodayISO();
  const monthEndIso = `${state.currentYear}-${pad2(state.currentMonth)}-${pad2(daysInMonth(state.currentYear, state.currentMonth))}`;
  const refDateIso = todayIso.slice(0, 7) === cutoffYM ? todayIso : monthEndIso;
  const curYearStr = String(state.currentYear);

  const isPensionAcct = !!(groupObj && (groupObj.type === 'pension' || groupObj.catId === 'ast_pen'));
  const targetCatId = (groupObj && groupObj.catId) || (isPensionAcct ? 'ast_pen' : 'ast_sec');
  const invAccts = (state.investAccounts || []).filter(a => a && (a.groupCatId === targetCatId || (isPensionAcct && a.isPension)));
  const invAcctMap = new Map(invAccts.map(a => [`${a.institution}|${a.account}`, a]));

  const metaMap = (groupObj && groupObj.accountMeta) || {};
  const grpItems = (groupObj && Array.isArray(groupObj.items)) ? groupObj.items : [];

  const allGroupTxsRaw = (state.secTransactions || [])
    .filter(tx => {
      if (!tx) return false;
      if ((tx.date || '') && (tx.date || '').slice(0, 7) > cutoffYM) return false;
      const k = `${tx.institution}|${tx.account}`;
      const accInfo = (state.investAccounts || []).find(a => a && a.institution === tx.institution && a.account === tx.account);
      const txGrpId = tx.groupCatId || (accInfo ? accInfo.groupCatId : 'ast_sec');
      return txGrpId === targetCatId || (isPensionAcct && !tx.groupCatId && invAcctMap.has(k));
    })
    .slice()
    .sort((a, b) => (a.date !== b.date ? (a.date || '').localeCompare(b.date || '') : (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0)));

  // Build full account breakdown map (all accounts visible so user can toggle ON/OFF)
  const acctBreakMap = new Map();
  const ensureAcctRow = (inst, acct) => {
    const k = `${inst}|${acct}`;
    if (!acctBreakMap.has(k)) {
      const m = metaMap[k];
      acctBreakMap.set(k, {
        key: k,
        instName: inst,
        acctName: acct,
        evalAmt: 0,
        costAmt: 0,
        cash: m ? Math.round(Number(m.cash) || 0) : 0,
        itemCount: 0,
        isNps: false
      });
    }
    return acctBreakMap.get(k);
  };

  Object.keys(metaMap).forEach(k => {
    const [inst, acct] = k.split('|');
    if (inst && acct) ensureAcctRow(inst, acct);
  });

  const yearMap = new Map();
  const ensureYear = (yr) => {
    const key = yr || curYearStr;
    if (!yearMap.has(key)) {
      yearMap.set(key, {
        year: key,
        deposit: 0, withdraw: 0, npsDeposit: 0,
        buyAmt: 0, buyCount: 0,
        sellAmt: 0, sellCount: 0,
        realizedGain: 0, realizedCost: 0,
        dividend: 0, divCount: 0,
        interest: 0, intCount: 0,
        divTax: 0, fee: 0, sellTax: 0
      });
    }
    return yearMap.get(key);
  };

  const curYearQuarters = [
    { q: 1, label: '1분기 (1~3월)', dividend: 0, interest: 0, realizedGain: 0, divCount: 0, sellCount: 0 },
    { q: 2, label: '2분기 (4~6월)', dividend: 0, interest: 0, realizedGain: 0, divCount: 0, sellCount: 0 },
    { q: 3, label: '3분기 (7~9월)', dividend: 0, interest: 0, realizedGain: 0, divCount: 0, sellCount: 0 },
    { q: 4, label: '4분기 (10~12월)', dividend: 0, interest: 0, realizedGain: 0, divCount: 0, sellCount: 0 }
  ];

  const stockMap = new Map();
  const ensureStock = (name) => {
    const k = name || '__ACCT_COMMON__';
    if (!stockMap.has(k)) {
      stockMap.set(k, {
        name: name || '(계좌 공통 이자·배당)',
        isCommon: !name,
        ticker: '',
        isFund: false,
        holdingIdx: -1,
        maxHoldingEval: -1,
        curQty: 0,
        curCost: 0,
        curEval: 0,
        unrealizedGain: 0,
        realizedGain: 0,
        dividend: 0,
        interest: 0,
        buyAmt: 0,
        sellCount: 0,
        divCount: 0,
        acctSet: new Set()
      });
    }
    return stockMap.get(k);
  };

  let curStockEval = 0;
  let curStockCost = 0;
  let activeCount = 0;
  const activeHoldings = [];
  const tagCatalogMap = new Map();

  grpItems.forEach((it, idx) => {
    if (!it) return;
    const qty = Number(it.qty) || 0;
    const avg = Number(it.avgPrice) || 0;
    const cur = Number(it.curPrice) || 0;
    const cost = Math.round(qty * avg);
    const ev = Math.round(qty * cur);
    const aKey = `${it.institution || ''}|${it.account || ''}`;

    const aRow = ensureAcctRow(it.institution || '', it.account || '');
    aRow.evalAmt += ev;
    aRow.costAmt += cost;
    aRow.itemCount += 1;

    if (!isKeySelected(aKey)) return;

    curStockEval += ev;
    curStockCost += cost;
    activeCount += 1;

    const normTags = typeof normalizeHashtags === 'function'
      ? normalizeHashtags(it.tags)
      : (Array.isArray(it.tags) ? [...new Set(it.tags.map(t => String(t || '').trim()).filter(Boolean))] : []);
    activeHoldings.push({
      name: it.name || '',
      ticker: it.ticker || '',
      instName: it.institution || '',
      acctName: it.account || '',
      evalAmt: ev,
      costAmt: cost,
      gainAmt: ev - cost,
      tags: normTags,
      holdingIdx: idx
    });
    normTags.forEach(t => {
      if (!tagCatalogMap.has(t)) tagCatalogMap.set(t, { tag: t, totalEval: 0, count: 0 });
      const entry = tagCatalogMap.get(t);
      entry.totalEval += Math.max(0, ev);
      entry.count += 1;
    });

    const st = ensureStock(it.name);
    st.ticker = it.ticker || st.ticker;
    st.isFund = st.isFund || !!it.isFund || (typeof parseKrFundCode === 'function' && !!parseKrFundCode(it.ticker));
    if (ev >= st.maxHoldingEval) {
      st.holdingIdx = idx;
      st.maxHoldingEval = ev;
    }
    st.curQty += qty;
    st.curCost += cost;
    st.curEval += ev;
    st.unrealizedGain += (ev - cost);
    if (it.account) st.acctSet.add(it.account);
  });

  const acctTagCatalog = [...tagCatalogMap.values()].sort((a, b) =>
    (b.totalEval - a.totalEval) || (b.count - a.count) || a.tag.localeCompare(b.tag, 'ko')
  );

  let baseCostSum = 0;
  ((groupObj && groupObj.baseItems) || []).forEach(b => {
    if (!b) return;
    if (!isKeySelected(`${b.institution || ''}|${b.account || ''}`)) return;
    const bq = Number(b.qty) || 0;
    const ba = Number(b.avgPrice) || 0;
    if (bq > 0 && ba > 0) baseCostSum += Math.round(bq * ba);
  });

  // Filter transactions strictly to selected accounts; deduplicate internal pairs only when BOTH legs are selected
  const selectedTxs = allGroupTxsRaw.filter(tx => isKeySelected(`${tx.institution || ''}|${tx.account || ''}`));
  const selectedTxIdSet = new Set(selectedTxs.map(t => t.id).filter(Boolean));

  let firstDate = '';
  let totalDeposit = 0;
  let totalWithdraw = 0;
  let totalBuyAmt = 0;
  let totalBuyFee = 0;
  let totalBuyCount = 0;
  let totalSellAmt = 0;
  let totalSellFee = 0;
  let totalSellTax = 0;
  let totalSellCount = 0;
  let totalRealizedGain = 0;
  let totalRealizedCost = 0;
  let totalDividend = 0;
  let totalDivCount = 0;
  let totalInterest = 0;
  let totalIntCount = 0;
  let totalDivTax = 0;
  let totalDivGross = 0;

  selectedTxs.forEach(tx => {
    const d = String(tx.date || '').trim();
    if (d && (!firstDate || d < firstDate)) firstDate = d;
    const yr = d.slice(0, 4) || curYearStr;
    const mo = Number(d.slice(5, 7)) || 1;
    const qIdx = Math.min(3, Math.max(0, Math.floor((mo - 1) / 3)));
    const yRow = ensureYear(yr);

    const isInternalPair = (tx.txType === 'deposit' || tx.txType === 'withdraw')
      && tx.linkedPairId && selectedTxIdSet.has(tx.linkedPairId);

    if (tx.txType === 'deposit') {
      if (!isInternalPair) {
        const amt = Number(tx.amount) || 0;
        totalDeposit += amt;
        yRow.deposit += amt;
      }
      return;
    }
    if (tx.txType === 'withdraw') {
      if (!isInternalPair) {
        const amt = Number(tx.amount) || 0;
        totalWithdraw += amt;
        yRow.withdraw += amt;
      }
      return;
    }
    if (tx.txType === 'buy') {
      const tradeAmt = Number(tx.amount) || Math.round((Number(tx.qty) || 0) * (Number(tx.price) || 0));
      const fee = Number(tx.fee) || 0;
      totalBuyAmt += tradeAmt;
      totalBuyFee += fee;
      totalBuyCount += 1;
      yRow.buyAmt += tradeAmt;
      yRow.buyCount += 1;
      yRow.fee += fee;
      if (tx.itemName) {
        const st = ensureStock(tx.itemName);
        st.buyAmt += tradeAmt + fee;
        if (tx.ticker && !st.ticker) st.ticker = tx.ticker;
        if (tx.account) st.acctSet.add(tx.account);
      }
      return;
    }
    if (tx.txType === 'sell') {
      const tradeAmt = Number(tx.amount) || Math.round((Number(tx.qty) || 0) * (Number(tx.price) || 0));
      const fee = Number(tx.fee) || 0;
      const tax = Number(tx.tax) || 0;
      const rg = Number(tx._realizedGain) || 0;
      const rc = Number(tx._costBasis) || 0;
      totalSellAmt += tradeAmt;
      totalSellFee += fee;
      totalSellTax += tax;
      totalSellCount += 1;
      totalRealizedGain += rg;
      totalRealizedCost += rc;
      yRow.sellAmt += tradeAmt;
      yRow.sellCount += 1;
      yRow.fee += fee;
      yRow.sellTax += tax;
      yRow.realizedGain += rg;
      yRow.realizedCost += rc;
      if (yr === curYearStr) {
        curYearQuarters[qIdx].realizedGain += rg;
        curYearQuarters[qIdx].sellCount += 1;
      }
      if (tx.itemName) {
        const st = ensureStock(tx.itemName);
        st.realizedGain += rg;
        st.sellCount += 1;
        if (tx.ticker && !st.ticker) st.ticker = tx.ticker;
        if (tx.account) st.acctSet.add(tx.account);
      }
      return;
    }
    if (tx.txType === 'dividend') {
      const amt = Number(tx.amount) || 0;
      const dTax = Math.max(0, Number(tx.tax) || 0);
      const dGross = Number(tx.grossAmount) > 0 ? Number(tx.grossAmount) : (amt + dTax);
      const isPureDiv = typeof isPureStockDividendTx === 'function' ? isPureStockDividendTx(tx) : true;
      if (amt > 0 || dTax > 0) {
        totalDivTax += dTax;
        totalDivGross += dGross;
        yRow.divTax += dTax;
      }
      if (amt > 0) {
        if (isPureDiv) {
          totalDividend += amt;
          totalDivCount += 1;
          yRow.dividend += amt;
          yRow.divCount += 1;
          if (yr === curYearStr) {
            curYearQuarters[qIdx].dividend += amt;
            curYearQuarters[qIdx].divCount += 1;
          }
          const st = ensureStock(tx.itemName || '');
          st.dividend += amt;
          st.divCount += 1;
          if (tx.ticker && !st.ticker) st.ticker = tx.ticker;
          if (tx.account) st.acctSet.add(tx.account);
        } else {
          totalInterest += amt;
          totalIntCount += 1;
          yRow.interest += amt;
          yRow.intCount += 1;
          if (yr === curYearStr) {
            curYearQuarters[qIdx].interest += amt;
          }
          const st = ensureStock(tx.itemName || '');
          st.interest += amt;
          if (tx.account) st.acctSet.add(tx.account);
        }
      }
    }
  });

  const cash = Math.round(
    Object.entries(metaMap).reduce((s, [k, m]) => s + (isKeySelected(k) ? (Number(m && m.cash) || 0) : 0), 0)
  );
  const npsMeta = (isPensionAcct && groupObj && groupObj.nationalPensionMeta)
    ? groupObj.nationalPensionMeta
    : { baseAmt: 0, baseAsOf: '', baseMemo: '', payrollTotal: 0, voluntaryTotal: 0, records: [] };
  const npsTotalRaw = isPensionAcct ? Math.round(Number(groupObj && groupObj.nationalPensionTotal) || 0) : 0;
  const includeNps = isPensionAcct && npsTotalRaw > 0 && isKeySelected('__NPS__');
  const npsApplied = includeNps ? npsTotalRaw : 0;
  const npsSummary = {
    total: npsTotalRaw,
    applied: npsApplied,
    included: includeNps,
    baseAmt: Math.round(Number(npsMeta.baseAmt) || 0),
    payrollTotal: Math.round(Number(npsMeta.payrollTotal) || 0),
    voluntaryTotal: Math.round(Number(npsMeta.voluntaryTotal) || 0),
    recordCount: Array.isArray(npsMeta.records) ? npsMeta.records.length : 0
  };

  const privateDeposit = Math.round(totalDeposit);
  const privateWithdraw = Math.round(totalWithdraw);
  const privateNetDeposit = privateDeposit - privateWithdraw;

  if (npsApplied > 0) {
    totalDeposit += npsApplied;
    (npsMeta.records || []).forEach(r => {
      const rd = String(r.payDate || `${r.payYM || curYearStr}-25`).trim();
      const amt = Math.round(Number(r.totalAmt) || 0);
      if (!rd || !(amt > 0)) return;
      if (!firstDate || rd < firstDate) firstDate = rd;
      const yr = rd.slice(0, 4) || curYearStr;
      const yRow = ensureYear(yr);
      yRow.deposit += amt;
      yRow.npsDeposit += amt;
    });
  }

  const totalBalance = curStockEval + cash + npsApplied;
  const unrealizedGain = curStockEval - curStockCost;
  const unrealizedRate = curStockCost > 0 ? (unrealizedGain / curStockCost) * 100 : 0;
  const netDeposit = Math.round(totalDeposit - totalWithdraw);
  const totalBuyCost = totalBuyAmt + totalBuyFee + baseCostSum;
  const totalFeesAndTaxes = totalBuyFee + totalSellFee + totalSellTax + totalDivTax;
  const realizedRate = totalRealizedCost > 0 ? (totalRealizedGain / totalRealizedCost) * 100 : 0;
  const totalConfirmedProfit = Math.round(totalRealizedGain + totalDividend + totalInterest);
  const totalCumulativeGain = Math.round(unrealizedGain + totalConfirmedProfit);

  let privateRoiBase = 0;
  let privateRoiBaseLabel = '투입원금 대비';
  if (privateNetDeposit > 0) {
    privateRoiBase = privateNetDeposit;
    privateRoiBaseLabel = '순입금 대비';
  } else if (totalBuyCost > 0) {
    privateRoiBase = totalBuyCost;
    privateRoiBaseLabel = '매입누계 대비';
  } else if (curStockCost > 0) {
    privateRoiBase = curStockCost;
    privateRoiBaseLabel = '보유원가 대비';
  }
  const privateCumulativeRate = privateRoiBase > 0 ? (totalCumulativeGain / privateRoiBase) * 100 : 0;

  const roiBase = npsApplied > 0 ? (privateRoiBase + npsApplied) : privateRoiBase;
  const roiBaseLabel = npsApplied > 0 ? '국민연금 포함 원금 대비' : privateRoiBaseLabel;
  const totalCumulativeRate = roiBase > 0 ? (totalCumulativeGain / roiBase) * 100 : 0;
  const elapsedDays = firstDate ? diffDaysSafe(firstDate, refDateIso) : 0;

  const yearlyAsc = [...yearMap.values()]
    .map(r => ({
      ...r,
      dividend: Math.round(r.dividend),
      interest: Math.round(r.interest),
      netDeposit: Math.round(r.deposit - r.withdraw),
      divIntTotal: Math.round(r.dividend + r.interest),
      realizedGain: Math.round(r.realizedGain),
      realizedRate: r.realizedCost > 0 ? (r.realizedGain / r.realizedCost) * 100 : 0,
      confirmedProfit: Math.round(r.dividend + r.interest + r.realizedGain)
    }))
    .sort((a, b) => a.year.localeCompare(b.year));

  const yearlyByKey = new Map(yearlyAsc.map(r => [r.year, r]));
  let seenAnyPrevDiv = false;
  yearlyAsc.forEach((r, idx) => {
    const prevYrKey = String(Number(r.year) - 1);
    const prevRow = yearlyByKey.get(prevYrKey) || null;
    const prevDiv = prevRow ? prevRow.dividend : 0;
    r.prevYearKey = prevYrKey;
    r.prevYearDividend = prevDiv;
    if (prevDiv > 0 && r.dividend > 0) {
      r.divGrowthPct = ((r.dividend - prevDiv) / prevDiv) * 100;
      r.divGrowthStatus = 'yoy';
    } else if (prevDiv > 0 && r.dividend === 0) {
      if (r.year < curYearStr) {
        r.divGrowthPct = -100;
        r.divGrowthStatus = 'yoy';
      } else {
        r.divGrowthPct = null;
        r.divGrowthStatus = 'none';
      }
    } else if (r.dividend > 0 && (idx > 0 || seenAnyPrevDiv)) {
      r.divGrowthPct = null;
      r.divGrowthStatus = 'new';
    } else {
      r.divGrowthPct = null;
      r.divGrowthStatus = 'none';
    }
    if (r.dividend > 0) seenAnyPrevDiv = true;
  });

  const posDivYears = yearlyAsc.filter(r => r.dividend > 0);
  let divCagrMeta = null;
  if (posDivYears.length >= 2) {
    const firstD = posDivYears[0];
    const lastD = posDivYears[posDivYears.length - 1];
    const spanYears = Number(lastD.year) - Number(firstD.year);
    if (spanYears > 0 && firstD.dividend > 0 && lastD.dividend > 0) {
      divCagrMeta = {
        pct: (Math.pow(lastD.dividend / firstD.dividend, 1 / spanYears) - 1) * 100,
        fromYear: firstD.year,
        toYear: lastD.year,
        fromDiv: firstD.dividend,
        toDiv: lastD.dividend,
        spanYears
      };
    }
  }

  const yearlyRows = yearlyAsc.slice().reverse();

  const stockContribs = [...stockMap.values()]
    .map(s => ({
      ...s,
      acctCount: s.acctSet ? s.acctSet.size : 0,
      divInt: Math.round(s.dividend + s.interest),
      totalGain: Math.round(s.unrealizedGain + s.realizedGain + s.dividend + s.interest)
    }))
    .sort((a, b) => (b.totalGain !== a.totalGain ? b.totalGain - a.totalGain : b.curEval - a.curEval));

  const recentPool = selectedTxs
    .filter(tx => !(tx.isAutoPair && tx.linkedPairId && selectedTxIdSet.has(tx.linkedPairId)))
    .map(tx => ({ ...tx, _isNpsRec: false }));
  if (npsApplied > 0 && Array.isArray(npsMeta.records)) {
    npsMeta.records.forEach(r => {
      recentPool.push({
        id: r.id,
        txType: 'deposit',
        date: r.payDate || `${r.payYM || curYearStr}-25`,
        institution: '국민연금공단',
        account: '국민연금',
        amount: Math.round(Number(r.totalAmt) || 0),
        memo: r.source === 'voluntary'
          ? `국민연금 ${r.kindLabel || '임의납입'}${r.memo ? ` · ${r.memo}` : ''}`
          : `국민연금 급여자동 (${r.payYM || ''})`,
        createdAt: Number(r.createdAt) || 0,
        _isNpsRec: true,
        _npsSource: r.source || 'payroll',
        _npsKindLabel: r.kindLabel || ''
      });
    });
  }
  recentPool.sort((a, b) => (b.date !== a.date ? (b.date || '').localeCompare(a.date || '') : (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0)));
  const recent10 = recentPool.slice(0, 10);

  // Build full acctBreakdown (always includes unselected accounts + NPS so user can toggle freely)
  const acctBreakdown = [...acctBreakMap.values()]
    .map(a => {
      const tot = a.evalAmt + a.cash;
      const gain = a.evalAmt - a.costAmt;
      const rate = a.costAmt > 0 ? (gain / a.costAmt) * 100 : 0;
      const isSelected = isKeySelected(a.key);
      return { ...a, totalBalance: tot, gain, rate, isSelected };
    })
    .filter(a => a.totalBalance > 0 || a.itemCount > 0)
    .sort((a, b) => b.totalBalance - a.totalBalance);

  if (isPensionAcct && npsTotalRaw > 0) {
    acctBreakdown.unshift({
      key: '__NPS__',
      instName: '국민연금공단',
      acctName: '국민연금 (공적연금)',
      evalAmt: npsTotalRaw,
      costAmt: npsTotalRaw,
      cash: 0,
      totalBalance: npsTotalRaw,
      gain: 0,
      rate: 0,
      itemCount: npsSummary.recordCount,
      isNps: true,
      isSelected: includeNps
    });
  }

  const totalAccountCount = acctBreakdown.length;
  const selectedAccountCount = acctBreakdown.filter(a => a.isSelected).length;
  const privateAccountCount = acctBreakdown.filter(a => !a.isNps).length;
  const selectedPrivateCount = acctBreakdown.filter(a => !a.isNps && a.isSelected).length;

  const taxSummary = isPensionAcct ? calcPensionTaxSummary(groupObj) : null;

  return {
    isGroupAggregate: true,
    groupName: (groupObj && groupObj.name) || (isPensionAcct ? '연금 (연금저축/IRP)' : '증권 (주식/ETF)'),
    instName: '__ALL__',
    acctName: '__ALL__',
    accountCount: privateAccountCount,
    totalAccountCount,
    selectedAccountCount,
    selectedPrivateCount,
    productName: '',
    isForeignAcct: false,
    isPensionAcct,
    isGoldSpotAcct: false,
    isTaxExemptAcct: isPensionAcct,
    isIsaAcct: false,
    isaType: 'general',
    isaNetting: null,
    taxLimit: taxSummary ? taxSummary.totalTaxLimit : 0,
    ytdDeposit: taxSummary ? taxSummary.totalYtd : 0,
    taxSummary,
    includeTaxCredit: isPensionAcct,
    taxType: '',
    npsSummary,
    acctBreakdown,
    refDateIso, firstDate, elapsedDays,
    txCount: selectedTxs.length + (npsApplied > 0 ? npsSummary.recordCount : 0),
    activeCount, cash, totalBalance,
    curStockEval: Math.round(curStockEval),
    curStockCost: Math.round(curStockCost),
    unrealizedGain: Math.round(unrealizedGain),
    unrealizedRate,
    totalDeposit: Math.round(totalDeposit),
    totalWithdraw: Math.round(totalWithdraw),
    netDeposit,
    privateNetDeposit,
    privateCumulativeRate,
    totalBuyAmt: Math.round(totalBuyAmt),
    totalBuyCount,
    totalSellAmt: Math.round(totalSellAmt),
    totalSellCount,
    totalRealizedGain: Math.round(totalRealizedGain),
    totalRealizedCost: Math.round(totalRealizedCost),
    realizedRate,
    totalDividend: Math.round(totalDividend),
    totalDivCount,
    totalInterest: Math.round(totalInterest),
    totalIntCount,
    totalDivTax: Math.round(totalDivTax),
    totalDivGross: Math.round(totalDivGross),
    totalBuyFee: Math.round(totalBuyFee),
    totalSellFee: Math.round(totalSellFee),
    totalSellTax: Math.round(totalSellTax),
    totalFeesAndTaxes: Math.round(totalFeesAndTaxes),
    totalConfirmedProfit,
    totalCumulativeGain,
    roiBase: Math.round(roiBase),
    roiBaseLabel,
    totalCumulativeRate,
    yearlyRows,
    divCagrMeta,
    curYearQuarters,
    stockContribs,
    recent10,
    activeHoldings,
    acctTagCatalog
  };
}
function buildAccountYearlyChartSVG(yearlyRows) {
  if (!yearlyRows || !yearlyRows.length) return '';
  const rows = yearlyRows.slice().reverse(); // oldest -> newest
  const n = rows.length;
  const W = Math.max(420, n * 96 + 44);
  const H = 190;
  const padL = 22, padR = 22, padT = 26, padB = 30;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const colW = plotW / n;

  const maxPos = Math.max(...rows.flatMap(r => [r.divIntTotal, Math.max(0, r.realizedGain)]), 10000);
  const maxNeg = Math.max(...rows.map(r => Math.max(0, -r.realizedGain)), 0);
  const span = maxPos + maxNeg || 10000;
  const zeroY = padT + (maxPos / span) * plotH;

  const bw = Math.min(26, Math.max(12, colW * 0.28));
  const barsHtml = rows.map((r, i) => {
    const cx = padL + colW * i + colW / 2;
    const divH = r.divIntTotal > 0 ? Math.max(2, (r.divIntTotal / span) * plotH) : 0;
    const rgH = Math.abs(r.realizedGain) > 0 ? Math.max(2, (Math.abs(r.realizedGain) / span) * plotH) : 0;
    const divX = (cx - bw - 2).toFixed(1);
    const rgX = (cx + 2).toFixed(1);
    const divY = (zeroY - divH).toFixed(1);
    const rgIsNeg = r.realizedGain < 0;
    const rgY = rgIsNeg ? zeroY.toFixed(1) : (zeroY - rgH).toFixed(1);
    const rgCol = r.realizedGain > 0 ? 'var(--up)' : (r.realizedGain < 0 ? 'var(--down)' : 'var(--border)');
    const divGrowthTip = (typeof r.divGrowthPct === 'number') ? ` (배당성장 ${profitSign(r.divGrowthPct)}${Math.abs(r.divGrowthPct).toFixed(1)}%)` : '';
    const tip = `${r.year}년 · 배당/이자 +${fmtNum(r.divIntTotal)}원${divGrowthTip} · 실현수익 ${profitSign(r.realizedGain)}${fmtNum(Math.abs(r.realizedGain))}원 · 합계 ${profitSign(r.confirmedProfit)}${fmtNum(Math.abs(r.confirmedProfit))}원`;

    const divLbl = r.divIntTotal > 0
      ? `<text x="${(cx - bw / 2 - 2).toFixed(1)}" y="${Math.max(11, zeroY - divH - 4).toFixed(1)}" text-anchor="middle" font-size="9.5" font-weight="800" fill="var(--col-purple)">${fmtCompact(r.divIntTotal)}</text>`
      : '';
    const rgLbl = r.realizedGain !== 0
      ? `<text x="${(cx + bw / 2 + 2).toFixed(1)}" y="${(rgIsNeg ? Math.min(H - 18, zeroY + rgH + 11) : Math.max(11, zeroY - rgH - 4)).toFixed(1)}" text-anchor="middle" font-size="9.5" font-weight="800" fill="${rgCol}">${r.realizedGain > 0 ? '+' : '-'}${fmtCompact(Math.abs(r.realizedGain))}</text>`
      : '';

    return `
      <g>
        <title>${escAcctHtml(tip)}</title>
        ${divH > 0 ? `<rect x="${divX}" y="${divY}" width="${bw.toFixed(1)}" height="${divH.toFixed(1)}" rx="3" fill="var(--col-purple)" fill-opacity="0.86"/>` : ''}
        ${rgH > 0 ? `<rect x="${rgX}" y="${rgY}" width="${bw.toFixed(1)}" height="${rgH.toFixed(1)}" rx="3" fill="${rgCol}" fill-opacity="0.86"/>` : ''}
        ${divLbl}
        ${rgLbl}
        <text x="${cx.toFixed(1)}" y="${H - 6}" text-anchor="middle" font-size="11" font-weight="800" fill="var(--text-sub)">${r.year}년</text>
      </g>
    `;
  }).join('');

  return `
    <div class="acct-year-chart-box">
      <div class="acct-year-chart-legend">
        <div class="acct-year-legend-items">
          <span><span class="acct-year-dot" style="background:var(--col-purple);"></span>배당 · 이자 (세후)</span>
          <span><span class="acct-year-dot" style="background:var(--up);"></span>실현이익 (+)</span>
          ${maxNeg > 0 ? `<span><span class="acct-year-dot" style="background:var(--down);"></span>실현손실 (-)</span>` : ''}
        </div>
        <span style="color:var(--text-muted); font-size:10.5px;">연도별 확정수익 추이</span>
      </div>
      <div style="overflow-x:auto;">
        <svg viewBox="0 0 ${W} ${H}" width="100%" height="auto" style="display:block; max-height:195px; overflow:visible;">
          <line x1="${padL}" y1="${zeroY.toFixed(1)}" x2="${W - padR}" y2="${zeroY.toFixed(1)}" stroke="var(--border-strong)" stroke-width="1"/>
          ${barsHtml}
        </svg>
      </div>
    </div>
  `;
}

function updateAccountIsaTypeInRegistry(instName, acctName, nextIsaType) {
  const safeType = nextIsaType === 'seomin' ? 'seomin' : 'general';
  let found = false;
  (state.accountHierarchy || []).forEach(inst => {
    if (inst.isCardCompany || inst.name !== instName) return;
    (inst.products || []).forEach(prod => {
      (prod.accounts || []).forEach(acc => {
        if (acc.name === acctName) {
          acc.isaType = safeType;
          found = true;
        }
      });
    });
  });
  (state.investAccounts || []).forEach(inv => {
    if (inv.institution === instName && inv.account === acctName) {
      inv.isaType = safeType;
      found = true;
    }
  });
  if (typeof syncAccountRegistryToApp === 'function') syncAccountRegistryToApp(state);
  if (typeof recomputeSecuritiesFromLedger === 'function') recomputeSecuritiesFromLedger();
  if (typeof saveState === 'function') saveState();
  return found;
}

function updateAccountIsaTaxAnchorInRegistry(instName, acctName, anchorObjOrNull) {
  const cleanAnchor = (anchorObjOrNull && typeof anchorObjOrNull === 'object'
    && /^\d{4}-\d{2}-\d{2}$/.test(String(anchorObjOrNull.date || ''))
    && Number.isFinite(Number(anchorObjOrNull.amount)))
    ? { date: String(anchorObjOrNull.date), amount: Math.round(Number(anchorObjOrNull.amount)), memo: String(anchorObjOrNull.memo || '').trim() }
    : null;
  let found = false;
  (state.accountHierarchy || []).forEach(inst => {
    if (inst.isCardCompany || inst.name !== instName) return;
    (inst.products || []).forEach(prod => {
      (prod.accounts || []).forEach(acc => {
        if (acc.name === acctName) {
          if (cleanAnchor) acc.isaTaxAnchor = cleanAnchor;
          else delete acc.isaTaxAnchor;
          found = true;
        }
      });
    });
  });
  (state.investAccounts || []).forEach(inv => {
    if (inv.institution === instName && inv.account === acctName) {
      if (cleanAnchor) inv.isaTaxAnchor = cleanAnchor;
      else delete inv.isaTaxAnchor;
      found = true;
    }
  });
  if (typeof syncAccountRegistryToApp === 'function') syncAccountRegistryToApp(state);
  if (typeof recomputeSecuritiesFromLedger === 'function') recomputeSecuritiesFromLedger();
  if (typeof saveState === 'function') saveState();
  return found;
}

function formatSignedCommaIntStr(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return '';
  const neg = s.startsWith('-');
  const digits = s.replace(/[^\d]/g, '');
  if (!digits) return neg ? '-' : '';
  return (neg ? '-' : '') + Number(digits).toLocaleString('ko-KR');
}

function parseSignedIntVal(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return NaN;
  const neg = s.startsWith('-');
  const digits = s.replace(/[^\d]/g, '');
  if (!digits) return NaN;
  const num = Number(digits);
  return neg ? -num : num;
}

function openAccountAnalysisModal(catId, instName, acctName, fromGroupCatId = null) {
  if (!instName || !acctName) return;
  activeAcctModalTarget = { catId, instName, acctName, isGroupAggregate: false };
  acctModalReturnGroupCatId = fromGroupCatId || null;
  acctModalShowAllStocks = false;
  acctModalSortKey = 'totalGain';
  acctModalSortDir = 'desc';
  acctModalExcludeSoldOut = false;
  acctModalIsaCalibOpen = false;
  acctModalExpandedThemeKeys.clear();
  renderAccountAnalysisModal();
  const modal = document.getElementById('acctAnalysisModal');
  if (modal) modal.classList.add('open');
}

function openGroupAnalysisModal(catId) {
  if (!catId) return;
  activeAcctModalTarget = { catId, instName: '__ALL__', acctName: '__ALL__', isGroupAggregate: true };
  acctModalReturnGroupCatId = null;
  acctModalExcludedKeys = loadGroupExcludedKeys(catId);
  acctModalShowAllStocks = false;
  acctModalSortKey = 'totalGain';
  acctModalSortDir = 'desc';
  acctModalExcludeSoldOut = false;
  acctModalIsaCalibOpen = false;
  acctModalExpandedThemeKeys.clear();
  renderAccountAnalysisModal();
  const modal = document.getElementById('acctAnalysisModal');
  if (modal) modal.classList.add('open');
}

function renderAccountAnalysisModal() {
  if (!activeAcctModalTarget) return;
  const { catId, instName, acctName, isGroupAggregate } = activeAcctModalTarget;
  const group = (state.assetDetails || []).find(d => d.catId === catId) || null;
  if (!group) return;

  const data = isGroupAggregate
    ? computeGroupAnalysis(group, acctModalExcludedKeys)
    : computeAccountAnalysis(instName, acctName, group);
  const accent = (group && group.color) || 'var(--col-asset)';
  const win = document.getElementById('acctAnalysisModalWindow');
  if (win) win.style.setProperty('--modal-accent', accent);
  const tagEl = document.getElementById('acctModalTag');
  if (tagEl) {
    tagEl.textContent = isGroupAggregate
      ? (data.isPensionAcct ? '연금 전체분석' : '증권 전체분석')
      : (data.isPensionAcct ? '연금 계좌분석' : '증권 계좌분석');
  }
  const titleEl = document.getElementById('acctModalTitle');
  if (titleEl) {
    titleEl.textContent = isGroupAggregate
      ? `${data.groupName} 전체`
      : `${instName} · ${acctName}`;
  }

  const body = document.getElementById('acctAnalysisModalBody');
  if (!body) return;
  const prevScrollTop = body.scrollTop || 0;

  const badgeChips = [];
  if (isGroupAggregate) {
    const isAllSel = data.selectedAccountCount === data.totalAccountCount;
    const selLabel = isAllSel
      ? `전체 ${data.totalAccountCount}개 계좌`
      : `선택 ${data.selectedAccountCount} / ${data.totalAccountCount}개 계좌`;
    badgeChips.push(`<span class="inline-htag"${!isAllSel ? ' style="border-color:var(--col-asset); color:var(--col-asset);"' : ''}>${selLabel}</span>`);
    if (data.isPensionAcct && data.npsSummary && data.npsSummary.applied > 0) {
      badgeChips.push(`<span class="inline-htag" style="border-color:var(--col-purple); color:var(--col-purple);">국민연금 포함</span>`);
    }
  } else {
    if (data.isForeignAcct) badgeChips.push(`<span class="inline-htag">해외/USD</span>`);
    if (data.isGoldSpotAcct) badgeChips.push(`<span class="inline-htag">금현물 · 비과세</span>`);
    else if (data.isPensionAcct) badgeChips.push(`<span class="inline-htag">${data.includeTaxCredit ? '세액공제 포함' : '세액공제 제외'}</span>`);
    else if (data.isIsaAcct) badgeChips.push(`<span class="inline-htag">ISA ${data.isaType === 'seomin' ? '서민형 (400만)' : '일반형 (200만)'}</span>`);
    else if (data.isTaxExemptAcct) badgeChips.push(`<span class="inline-htag">비과세</span>`);
    if (data.productName && data.productName !== data.acctName) {
      badgeChips.push(`<span class="acct-badge">${escAcctHtml(data.productName)}</span>`);
    }
  }

  const cumTone = pnlToneClass(data.totalCumulativeGain);
  const cumSign = profitSign(data.totalCumulativeGain);
  const evalTone = pnlToneClass(data.unrealizedGain);
  const evalSign = profitSign(data.unrealizedGain);
  const rgTone = pnlToneClass(data.totalRealizedGain);
  const rgSign = profitSign(data.totalRealizedGain);
  const elapsedTxt = data.elapsedDays > 0
    ? `${fmtNum(data.elapsedDays)}일 (${(data.elapsedDays / 365).toFixed(1)}년) · 총 ${data.txCount}건`
    : `총 ${data.txCount}건`;
  const feeTaxParts = [];
  if (data.totalBuyFee + data.totalSellFee > 0) feeTaxParts.push(`수수료 ${fmtCompact(data.totalBuyFee + data.totalSellFee)}`);
  if (data.totalSellTax > 0) feeTaxParts.push(`거래세 ${fmtCompact(data.totalSellTax)}`);
  if (data.totalDivTax > 0) feeTaxParts.push(`배당세 ${fmtCompact(data.totalDivTax)}`);

  // 1) Yearly table rows
  const yearlyRowsHtml = data.yearlyRows.length
    ? data.yearlyRows.map(r => {
        const rTone = pnlToneClass(r.realizedGain);
        const rSign = profitSign(r.realizedGain);
        const cTone = pnlToneClass(r.confirmedProfit);
        const cSign = profitSign(r.confirmedProfit);
        const ndTone = pnlToneClass(r.netDeposit);
        const ndSign = profitSign(r.netDeposit);
        const rgTxt = r.sellCount > 0
          ? `${rSign}${fmtNum(Math.abs(r.realizedGain))}원 <span style="font-size:10px; opacity:0.85;">(${rSign}${Math.abs(r.realizedRate).toFixed(1)}%)</span>`
          : '-';
        const divTxt = r.dividend > 0
          ? `+${fmtNum(r.dividend)}원 <span style="font-size:10px; color:var(--text-muted);">(${r.divCount}회)</span>`
          : '-';
        let divGrowthHtml = '<span class="pnl-zero">-</span>';
        let divGrowthTitle = '';
        if (typeof r.divGrowthPct === 'number') {
          const gDiff = r.dividend - r.prevYearDividend;
          const gTone = pnlToneClass(r.divGrowthPct);
          const gSign = profitSign(r.divGrowthPct);
          divGrowthHtml = `<span class="${gTone}">${gSign}${Math.abs(r.divGrowthPct).toFixed(1)}%</span>`;
          divGrowthTitle = ` title="${r.prevYearKey}년 ${fmtNum(r.prevYearDividend)}원 → ${r.year}년 ${fmtNum(r.dividend)}원 (${profitSign(gDiff)}${fmtNum(Math.abs(gDiff))}원)"`;
        } else if (r.divGrowthStatus === 'new') {
          divGrowthHtml = `<span class="acct-div-growth-new">신규</span>`;
          divGrowthTitle = ` title="${r.prevYearKey}년 배당 없음 → ${r.year}년 배당 개시"`;
        }
        const intTxt = r.interest > 0
          ? `+${fmtNum(r.interest)}원 <span style="font-size:10px; color:var(--text-muted);">(${r.intCount}회)</span>`
          : '-';
        const ndTxt = (r.deposit > 0 || r.withdraw > 0)
          ? `<span class="${ndTone}">${ndSign}${fmtCompact(Math.abs(r.netDeposit))}</span>`
          : '-';
        return `
          <tr>
            <td class="td-main">${r.year}년</td>
            <td style="color:${r.dividend > 0 ? 'var(--col-purple)' : 'var(--text-muted)'}; font-weight:${r.dividend > 0 ? '800' : '600'};"${r.divTax > 0 ? ` title="원천징수 배당세 ${fmtNum(r.divTax)}원 차감 후"` : ''}>${divTxt}</td>
            <td${divGrowthTitle}>${divGrowthHtml}</td>
            <td style="color:${r.interest > 0 ? 'var(--col-teal)' : 'var(--text-muted)'}; font-weight:${r.interest > 0 ? '700' : '600'};">${intTxt}</td>
            <td class="${r.sellCount > 0 ? rTone : 'pnl-zero'}">${rgTxt}</td>
            <td>${ndTxt}</td>
            <td class="${cTone}" style="font-weight:800;">${r.confirmedProfit !== 0 ? `${cSign}${fmtNum(Math.abs(r.confirmedProfit))}원` : '0원'}</td>
          </tr>
        `;
      }).join('') + `
        <tr class="acct-total-row">
          <td>합계</td>
          <td style="color:var(--col-purple);">${data.totalDividend > 0 ? `+${fmtNum(data.totalDividend)}원` : '0원'}</td>
          <td${data.divCagrMeta ? ` title="${data.divCagrMeta.fromYear}년(${fmtNum(data.divCagrMeta.fromDiv)}원) → ${data.divCagrMeta.toYear}년(${fmtNum(data.divCagrMeta.toDiv)}원) · ${data.divCagrMeta.spanYears}년 연평균(CAGR)"` : ''}>${data.divCagrMeta ? `<span class="${pnlToneClass(data.divCagrMeta.pct)}" style="font-size:11px;">연평균 ${profitSign(data.divCagrMeta.pct)}${Math.abs(data.divCagrMeta.pct).toFixed(1)}%</span>` : '<span class="pnl-zero">-</span>'}</td>
          <td style="color:var(--col-teal);">${data.totalInterest > 0 ? `+${fmtNum(data.totalInterest)}원` : '0원'}</td>
          <td class="${rgTone}">${rgSign}${fmtNum(Math.abs(data.totalRealizedGain))}원${data.totalRealizedCost > 0 ? ` <span style="font-size:10px;">(${rgSign}${Math.abs(data.realizedRate).toFixed(1)}%)</span>` : ''}</td>
          <td class="${pnlToneClass(data.netDeposit)}">${profitSign(data.netDeposit)}${fmtCompact(Math.abs(data.netDeposit))}</td>
          <td class="${pnlToneClass(data.totalConfirmedProfit)}">${profitSign(data.totalConfirmedProfit)}${fmtNum(Math.abs(data.totalConfirmedProfit))}원</td>
        </tr>
      `
    : `<tr><td colspan="7" style="text-align:center; color:var(--text-muted); padding:12px;">기록된 계좌 거래 내역이 없습니다.</td></tr>`;

  // 2) Current year quarterly cards
  const qCardsHtml = data.curYearQuarters.map(q => {
    const qTot = Math.round(q.dividend + q.interest + q.realizedGain);
    const lines = [];
    if (q.dividend > 0) lines.push(`배당 +${fmtCompact(q.dividend)} (${q.divCount}회)`);
    if (q.interest > 0) lines.push(`이자 +${fmtCompact(q.interest)}`);
    if (q.sellCount > 0 || q.realizedGain !== 0) lines.push(`매매 ${profitSign(q.realizedGain)}${fmtCompact(Math.abs(q.realizedGain))} (${q.sellCount}회)`);
    return `
      <div class="acct-q-card ${qTot !== 0 || lines.length ? 'has-val' : ''}">
        <div class="stock-q-lbl">${q.label}</div>
        <div class="acct-q-main ${qTot !== 0 ? pnlToneClass(qTot) : 'pnl-zero'}">${qTot !== 0 ? `${profitSign(qTot)}${fmtCompact(Math.abs(qTot))}원` : '-'}</div>
        <div class="acct-q-lines">${lines.length ? lines.join('<br/>') : '내역 없음'}</div>
      </div>
    `;
  }).join('');

  // 3) Per-stock contribution rows (v37.40: 매도완료 제외 토글 + 컬럼별 오름/내림차순 정렬)
  const soldOutCount = data.stockContribs.filter(s => !s.isCommon && s.holdingIdx < 0).length;
  const filteredStocks = acctModalExcludeSoldOut
    ? data.stockContribs.filter(s => s.isCommon || s.holdingIdx >= 0)
    : data.stockContribs;
  const sortMul = acctModalSortDir === 'asc' ? 1 : -1;
  const sortedStocks = filteredStocks.slice().sort((a, b) => {
    if (acctModalSortKey === 'name') {
      if (a.isCommon !== b.isCommon) return a.isCommon ? 1 : -1;
      return a.name.localeCompare(b.name, 'ko-KR') * sortMul;
    }
    const av = Number(a[acctModalSortKey]) || 0;
    const bv = Number(b[acctModalSortKey]) || 0;
    if (av !== bv) return (av - bv) * sortMul;
    return (b.totalGain - a.totalGain) || (b.curEval - a.curEval);
  });
  const maxShow = acctModalShowAllStocks ? sortedStocks.length : 12;
  const visStocks = sortedStocks.slice(0, maxShow);
  const buildSortTh = (key, label) => {
    const isAct = acctModalSortKey === key;
    const arrow = isAct ? (acctModalSortDir === 'asc' ? '▲' : '▼') : '⇅';
    return `<th class="acct-th-sortable ${isAct ? 'active' : ''}" data-acct-sort-key="${key}" title="클릭하여 '${label}' 기준 오름차순/내림차순 정렬">${label}<span class="acct-sort-arrow">${arrow}</span></th>`;
  };
  const stockRowsHtml = visStocks.length
    ? visStocks.map(s => {
        const clickable = s.holdingIdx >= 0;
        const statusTxt = s.isCommon
          ? '공통'
          : (s.holdingIdx >= 0 ? `${fmtNum(s.curEval)}원` : '전량매도');
        const pillHtml = (!s.isCommon && s.holdingIdx < 0) ? `<span class="acct-soldout-pill">매도완료</span>` : '';
        const evalCell = s.holdingIdx >= 0
          ? `<span class="${pnlToneClass(s.unrealizedGain)}">${profitSign(s.unrealizedGain)}${fmtCompact(Math.abs(s.unrealizedGain))}</span>`
          : '-';
        const rgCell = s.sellCount > 0
          ? `<span class="${pnlToneClass(s.realizedGain)}">${profitSign(s.realizedGain)}${fmtCompact(Math.abs(s.realizedGain))}</span>`
          : '-';
        const diCell = s.divInt > 0
          ? `<span style="color:var(--col-purple); font-weight:700;">+${fmtCompact(s.divInt)}</span>`
          : '-';
        return `
          <tr ${clickable ? `class="acct-row-clickable" data-acct-open-stock-idx="${s.holdingIdx}" title="클릭하여 '${escAcctHtml(s.name)}' 개별 종목분석 열기"` : ''}>
            <td class="td-main" style="text-align:left;">${escAcctHtml(s.name)}${pillHtml}${(isGroupAggregate && s.acctCount > 1) ? ` <span class="cat-mgr-count" style="font-size:9.5px;">${s.acctCount}계좌</span>` : ''}${s.ticker ? ` <span class="ticker-badge">${escAcctHtml(s.ticker)}</span>` : ''}</td>
            <td style="color:${s.holdingIdx >= 0 ? 'var(--text)' : 'var(--text-muted)'};">${statusTxt}</td>
            <td>${evalCell}</td>
            <td>${rgCell}</td>
            <td>${diCell}</td>
            <td class="${pnlToneClass(s.totalGain)}" style="font-weight:800;">${profitSign(s.totalGain)}${fmtNum(Math.abs(s.totalGain))}원</td>
          </tr>
        `;
      }).join('')
    : `<tr><td colspan="6" style="text-align:center; color:var(--text-muted); padding:12px;">${acctModalExcludeSoldOut && soldOutCount > 0 ? '보유 중인 종목이 없습니다. (상단 토글을 끄면 매도완료 종목을 볼 수 있습니다)' : '종목별 내역이 없습니다.'}</td></tr>`;

  // 4) Recent 10 transactions
  const recentRowsHtml = data.recent10.length
    ? data.recent10.map(tx => {
        const isTrade = tx.txType === 'buy' || tx.txType === 'sell';
        const bCls = tx._isNpsRec
          ? (tx._npsSource === 'voluntary' ? 'deposit' : 'dividend')
          : (typeof getSecTxBadgeClass === 'function' ? getSecTxBadgeClass(tx) : tx.txType);
        const bLbl = tx._isNpsRec
          ? (tx._npsSource === 'voluntary' ? (tx._npsKindLabel || '임의납입') : '국민연금')
          : (typeof getSecTxBadgeLabel === 'function' ? getSecTxBadgeLabel(tx) : (TX_LABELS[tx.txType] || tx.txType));
        const acctPrefix = (isGroupAggregate && !tx._isNpsRec && tx.account)
          ? `<span style="font-size:10px; color:var(--text-muted); font-weight:700; margin-right:4px;">[${escAcctHtml(tx.account)}]</span>`
          : '';
        let detailTxt = '';
        if (tx._isNpsRec) {
          detailTxt = escAcctHtml(tx.memo || '국민연금 적립');
        } else if (isTrade) {
          const unitTxt = tx.isFund
            ? `${fmtNum(tx.fundUnits || Math.round((Number(tx.qty) || 0) * 1000))}좌`
            : `${fmtNum(tx.qty)}주 × ${tx.isForeign ? `$${tx.rawPrice}` : `${fmtNum(tx.price)}원`}`;
          detailTxt = `${acctPrefix}<strong>${escAcctHtml(tx.itemName || '-')}</strong> · ${unitTxt}`;
          if (tx.txType === 'sell' && typeof tx._realizedGain === 'number') {
            const g = tx._realizedGain;
            detailTxt += ` <span class="${pnlToneClass(g)}">(${profitSign(g)}${fmtCompact(Math.abs(g))})</span>`;
          }
        } else if (tx.txType === 'dividend') {
          const kMeta = typeof getSecIncomeKindMeta === 'function' ? getSecIncomeKindMeta(tx) : { label: '주식배당' };
          const dTax = tx.isForeign ? (Number(tx.rawTax) || 0) : (Number(tx.tax) || 0);
          detailTxt = `${acctPrefix}${escAcctHtml(tx.itemName || kMeta.label)}${tx.isForeign && tx.rawAmount ? ` ($${tx.rawAmount})` : ''}${dTax > 0 ? ` · <span style="color:var(--col-expense);">세금 -${tx.isForeign ? `$${dTax}` : `${fmtNum(dTax)}원`}</span>` : ''}`;
        } else {
          const dir = tx.txType === 'deposit' ? '←' : '→';
          const cp = (tx.counterBank || tx.counterAccount) ? ` ${dir} ${escAcctHtml(tx.counterBank || '')} ${escAcctHtml(tx.counterAccount || '')}` : '';
          detailTxt = `${acctPrefix}${escAcctHtml(tx.memo || (tx.txType === 'deposit' ? '입금' : '출금'))}${cp}`;
        }
        return `
          <tr>
            <td><span class="tx-badge ${bCls}">${bLbl}</span></td>
            <td style="text-align:left; color:var(--text-muted); font-weight:700;">${tx.date || '-'}</td>
            <td style="text-align:left;">${detailTxt}</td>
            <td class="td-main">${fmtNum(tx.amount)}원</td>
          </tr>
        `;
      }).join('')
    : `<tr><td colspan="4" style="text-align:center; color:var(--text-muted); padding:12px;">기록된 거래 내역이 없습니다.</td></tr>`;

  const taxLimitNote = isGroupAggregate
    ? (data.isPensionAcct && data.taxSummary
      ? ` · ${state.currentYear}년 세액공제 납입 ${fmtManwon(data.taxSummary.totalYtd, false)} / ${fmtManwon(data.taxSummary.totalTaxLimit)} (잔여 ${fmtManwon(data.taxSummary.totalRem)})`
      : '')
    : ((data.isPensionAcct && data.taxLimit > 0 && data.includeTaxCredit)
      ? ` · 연말정산 납입 ${fmtManwon(data.ytdDeposit, false)} / 한도 ${fmtManwon(data.taxLimit)}`
      : (data.isPensionAcct && !data.includeTaxCredit
        ? ` · 공제 제외 · ${state.currentYear}년 납입 ${fmtNum(data.ytdDeposit)}원`
        : ''));

  // v37.41: ISA 손익통산 · 비과세 한도 추정 카드 HTML
  let isaNettingCardHtml = '';
  if (data.isIsaAcct && data.isaNetting) {
    const n = data.isaNetting;
    const barPct = Math.min(100, Math.max(0, n.usedPct));
    const gaugeCol = n.excess > 0 ? 'var(--col-expense)' : (n.usedPct >= 85 ? 'var(--col-debt)' : 'var(--col-teal)');
    const statusTxt = n.excess > 0
      ? `비과세 한도 초과 (+${fmtNum(n.excess)}원 → 9.9% 분리과세)`
      : `비과세 한도 내 (${fmtNum(n.remaining)}원 여유)`;
    const bondTip = n.bondAdjAmt > 0
      ? ` title="원장 채권이자 ${fmtNum(n.bondIntRaw)}원 − 경과이자·차손 보정 ${fmtNum(n.bondAdjAmt)}원"`
      : '';
    const bondSub = n.bondAdjAmt > 0
      ? ` <span style="font-size:10px; color:var(--text-muted); font-weight:600;">(원장 ${fmtCompact(n.bondIntRaw)} − 보정 ${fmtCompact(n.bondAdjAmt)})</span>`
      : '';
    const stockTradeNote = n.stockTradeNet > 0
      ? `<span class="acct-isa-excl-pill">비과세 제외</span>`
      : (n.stockTradeNet < 0 ? `<span class="acct-isa-excl-pill" style="color:var(--down); border-color:color-mix(in srgb, var(--down) 30%, var(--border));">손실 통산</span>` : '');
    const stockTradeValHtml = n.stockSellCnt > 0
      ? `<span style="color:${n.stockTradeNet > 0 ? 'var(--text-muted)' : pnlToneClass(n.stockTradeNet) === 'pnl-neg' ? 'var(--down)' : 'var(--text-muted)'}; font-weight:700;">${profitSign(n.stockTradeNet)}${fmtNum(Math.abs(n.stockTradeNet))}원</span>${stockTradeNote}`
      : '<span class="pnl-zero">-</span>';
    const etfTradeValHtml = n.etfSellCnt > 0
      ? `<span class="${pnlToneClass(n.etfTradeNet)}">${profitSign(n.etfTradeNet)}${fmtNum(Math.abs(n.etfTradeNet))}원</span>`
      : '<span class="pnl-zero">-</span>';

    const anchorDateShort = n.isaTaxAnchor ? n.isaTaxAnchor.date.slice(2).replace(/-/g, '.') : '';
    const statusPillHtml = n.anchorActive
      ? `<span class="acct-isa-est-pill anchored" title="증권사 확정 과표 기준점(${n.isaTaxAnchor.date}) + 이후 거래 자동 합산">증권사 보정 · ${anchorDateShort}</span>`
      : `<span class="acct-isa-est-pill">가계부 추정치</span>`;
    const calibBtnLabel = n.isaTaxAnchor ? `${typeof UI_ICON_EDIT_SVG !== 'undefined' ? UI_ICON_EDIT_SVG : ''} 과표 보정 (${anchorDateShort})` : `${typeof UI_ICON_EDIT_SVG !== 'undefined' ? UI_ICON_EDIT_SVG : ''} 과표 보정`;
    const calibDateDef = (n.isaTaxAnchor && n.isaTaxAnchor.date) || data.refDateIso;
    const calibAmtDef = n.isaTaxAnchor ? formatSignedCommaIntStr(n.isaTaxAnchor.amount) : '';
    const calibMemoDef = n.isaTaxAnchor ? (n.isaTaxAnchor.memo || '') : '';
    const calibDrawerHtml = acctModalIsaCalibOpen ? `
      <div class="acct-isa-calib-drawer" id="acctIsaCalibDrawer">
        <div style="font-size:11.5px; font-weight:800; color:var(--col-teal); margin-bottom:7px;">
          ${typeof UI_ICON_EDIT_SVG !== 'undefined' ? UI_ICON_EDIT_SVG : ''} 증권사 확정 과표 기준점 입력 <span style="font-size:10.5px; font-weight:600; color:var(--text-muted);">(기준일까지 증권사 수치로 고정 · 이후 거래 자동 합산)</span>
        </div>
        <div class="acct-isa-calib-grid">
          <div class="acct-isa-calib-field">
            <label for="acctIsaCalibDateInp">기준일</label>
            <input type="date" id="acctIsaCalibDateInp" value="${escAcctHtml(calibDateDef)}" />
          </div>
          <div class="acct-isa-calib-field">
            <label for="acctIsaCalibAmtInp">증권사 확정 과표 합계 (원 · 손실 시 -)</label>
            <input type="text" inputmode="text" id="acctIsaCalibAmtInp" value="${escAcctHtml(calibAmtDef)}" placeholder="예: 3,959,343" style="text-align:right;" />
          </div>
          <div class="acct-isa-calib-field">
            <label for="acctIsaCalibMemoInp">메모 (선택)</label>
            <input type="text" id="acctIsaCalibMemoInp" value="${escAcctHtml(calibMemoDef)}" placeholder="예: 신한 SOL 손익 및 예상세액" />
          </div>
        </div>
        <div class="acct-isa-calib-actions">
          <span style="font-size:10.5px; color:var(--text-muted); font-weight:600;">ETF 과표기준가·비과세 분배금 차이를 한 번에 맞춥니다.</span>
          <div style="display:flex; gap:5px; flex-wrap:wrap;">
            ${n.isaTaxAnchor ? `<button type="button" class="btn-mini" id="clearAcctIsaCalibBtn" style="color:var(--col-expense); border-color:color-mix(in srgb, var(--col-expense) 40%, var(--border));">보정 해제</button>` : ''}
            <button type="button" class="btn-mini" id="cancelAcctIsaCalibBtn">취소</button>
            <button type="button" class="btn-mini accent" id="saveAcctIsaCalibBtn">확정 과표 저장</button>
          </div>
        </div>
      </div>
    ` : '';

    const kpi1Lbl = n.anchorActive ? '손익통산 과표 (증권사 보정)' : '손익통산 과표 (추정)';
    const kpi1Sub = n.anchorActive
      ? (n.rawNetProfit < 0
        ? `누적 순손실 ${fmtNum(n.rawNetProfit)}원`
        : `확정 ${fmtCompact(n.isaTaxAnchor.amount)}${n.postAnchorDelta !== 0 ? ` + 이후 ${profitSign(n.postAnchorDelta)}${fmtCompact(Math.abs(n.postAnchorDelta))}` : ' (이후 변동 0)'}`)
      : (n.rawNetProfit < 0
        ? `누적 순손실 ${fmtNum(n.rawNetProfit)}원`
        : `이자 ${fmtCompact(n.interestTotal)} + 배당 ${fmtCompact(n.dividendTotal)}${n.tradeNetting !== 0 ? ` + 통산 ${profitSign(n.tradeNetting)}${fmtCompact(Math.abs(n.tradeNetting))}` : ''}`);

    const tableTailHtml = n.anchorActive ? `
              <tr>
                <td colspan="2" style="text-align:left; color:var(--text-muted); font-size:11px;">가계부 원장 단순 추정 합계 (참고)</td>
                <td style="color:var(--text-muted); font-size:10.5px;">보정차 ${profitSign(n.anchorDiffVsLedger)}${fmtNum(Math.abs(n.anchorDiffVsLedger))}원</td>
                <td style="color:var(--text-muted);">${fmtNum(n.ledgerTaxableNet)}원</td>
              </tr>
              <tr class="acct-isa-anchor-row">
                <td colspan="2" style="text-align:left;">증권사 확정 과표 기준점 (${n.isaTaxAnchor.date})${n.isaTaxAnchor.memo ? ` <span style="font-size:10px; color:var(--text-muted); font-weight:600;">· ${escAcctHtml(n.isaTaxAnchor.memo)}</span>` : ''}</td>
                <td style="color:var(--col-teal); font-size:10.5px;">확정 반영</td>
                <td style="color:var(--col-teal);">${n.isaTaxAnchor.amount < 0 ? '-' : ''}${fmtNum(Math.abs(n.isaTaxAnchor.amount))}원</td>
              </tr>
              <tr class="acct-isa-anchor-row">
                <td colspan="2" style="text-align:left;">기준일(${n.isaTaxAnchor.date}) 이후 추가 추정 (${n.postAnchorCount}건)</td>
                <td style="color:var(--text-muted); font-size:10.5px;">자동 가산</td>
                <td class="${n.postAnchorDelta !== 0 ? pnlToneClass(n.postAnchorDelta) : 'pnl-zero'}">${n.postAnchorDelta !== 0 ? `${profitSign(n.postAnchorDelta)}${fmtNum(Math.abs(n.postAnchorDelta))}원` : '0원'}</td>
              </tr>
              <tr class="acct-total-row">
                <td colspan="2" style="text-align:left;">ISA 손익통산 최종 반영 (증권사 보정)</td>
                <td style="color:var(--text-muted); font-size:11px;">한도 ${fmtCompact(n.taxFreeLimit)}원</td>
                <td style="color:${gaugeCol};">${fmtNum(n.taxableNet)}원</td>
              </tr>
    ` : `
              <tr class="acct-total-row">
                <td colspan="2" style="text-align:left;">ISA 손익통산 합계 (추정)</td>
                <td style="color:var(--text-muted); font-size:11px;">한도 ${fmtCompact(n.taxFreeLimit)}원</td>
                <td style="color:${gaugeCol};">${fmtNum(n.taxableNet)}원</td>
              </tr>
    `;

    const isaNoteHtml = n.anchorActive
      ? `※ <strong>${n.isaTaxAnchor.date}</strong>까지 증권사 확정 과표(<strong>${n.isaTaxAnchor.amount < 0 ? '-' : ''}${fmtNum(Math.abs(n.isaTaxAnchor.amount))}원</strong>)로 고정하고, 이후 발생한 배당·이자·매매 손익만 가계부 추정치로 자동 가산합니다.`
      : (n.anchorInFuture
        ? `※ 저장된 증권사 확정 과표 기준점(${n.isaTaxAnchor.date}) 이전 시점을 조회 중이므로 가계부 추정치를 표시합니다.`
        : `※ ETF 과표기준가·비과세 분배금으로 증권사 수치와 차이가 날 수 있습니다. 우측 상단 <strong>${typeof UI_ICON_EDIT_SVG !== 'undefined' ? UI_ICON_EDIT_SVG : ''} 과표 보정</strong>에 증권사 확정 과표를 입력하면 이후 거래부터 정확히 추적됩니다.`);

    isaNettingCardHtml = `
      <div class="acct-isa-card">
        <div class="acct-isa-head">
          <span class="acct-isa-title">
            <span>🛡️ ISA 손익통산 · 비과세 한도</span>
            ${statusPillHtml}
          </span>
          <div class="acct-isa-head-right">
            <button type="button" id="toggleAcctIsaCalibBtn" class="acct-isa-calib-btn ${acctModalIsaCalibOpen ? 'active' : ''}" title="증권사 앱의 ISA 확정 과표와 기준일을 입력해 보정합니다">${calibBtnLabel}</button>
            <div class="acct-isa-type-seg" role="group" aria-label="ISA 유형 선택">
              <button type="button" class="acct-isa-type-btn ${n.isaType === 'general' ? 'active' : ''}" data-set-isa-type="general">일반형 200만</button>
              <button type="button" class="acct-isa-type-btn ${n.isaType === 'seomin' ? 'active' : ''}" data-set-isa-type="seomin">서민형 400만</button>
            </div>
          </div>
        </div>
        ${calibDrawerHtml}

        <div class="acct-isa-gauge-top">
          <span>과세대상 순이익 (${n.anchorActive ? '보정' : '추정'}) / ${n.isaTypeLabel} ${fmtCompact(n.taxFreeLimit)}원</span>
          <span style="color:${gaugeCol};">${n.usedPct.toFixed(1)}% (${fmtNum(n.taxableNet)}원)</span>
        </div>
        <div class="acct-isa-gauge-track">
          <div class="acct-isa-gauge-fill" style="width:${barPct.toFixed(1)}%; background:${gaugeCol};"></div>
        </div>
        <div class="acct-isa-gauge-sub">
          <span style="color:${gaugeCol};">${statusTxt}</span>
          <span>초과분 9.9% 분리과세 (종소세·건보료 제외)</span>
        </div>

        <div class="acct-isa-kpis">
          <div class="acct-isa-kpi">
            <div class="acct-isa-kpi-lbl">${kpi1Lbl}</div>
            <div class="acct-isa-kpi-val" style="color:var(--col-teal);">${fmtNum(n.taxableNet)}원</div>
            <div class="acct-isa-kpi-sub">${kpi1Sub}</div>
          </div>
          <div class="acct-isa-kpi">
            <div class="acct-isa-kpi-lbl">ISA 예상세액 (9.9%)</div>
            <div class="acct-isa-kpi-val" style="color:${n.estIsaTax > 0 ? 'var(--col-expense)' : 'var(--col-income)'};">${fmtNum(n.estIsaTax)}원</div>
            <div class="acct-isa-kpi-sub">${n.excess > 0 ? `초과 ${fmtNum(n.excess)}원 × 9.9%` : '비과세 한도 내 0원'}</div>
          </div>
          <div class="acct-isa-kpi">
            <div class="acct-isa-kpi-lbl">일반계좌(${n.domRatePct}%) 대비 절세</div>
            <div class="acct-isa-kpi-val" style="color:var(--col-income);">+${fmtNum(n.estTaxSaved)}원</div>
            <div class="acct-isa-kpi-sub">일반 과세 시 약 ${fmtNum(n.estNormalTax)}원</div>
          </div>
        </div>

        <div class="detail-table-wrap" style="border:1px solid var(--border); border-radius:9px;">
          <table class="detail-table" style="min-width:420px;">
            <thead>
              <tr>
                <th>구분</th>
                <th style="text-align:left;">세부 항목</th>
                <th>금액 (원장)</th>
                <th>ISA 과표 반영</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td class="td-main" rowspan="3" style="vertical-align:middle;">이자소득</td>
                <td style="text-align:left;">RP · CMA 이자</td>
                <td>${n.rpInt > 0 ? `+${fmtNum(n.rpInt)}원` : '0원'}</td>
                <td>${fmtNum(n.rpInt)}원</td>
              </tr>
              <tr>
                <td style="text-align:left;"${bondTip}>채권 이자 (경과이자 보정)${bondSub}</td>
                <td${bondTip}>${n.bondIntEst > 0 ? `+${fmtNum(n.bondIntEst)}원` : '0원'}</td>
                <td${bondTip}>${fmtNum(n.bondIntEst)}원</td>
              </tr>
              <tr>
                <td style="text-align:left;">예탁금이용료</td>
                <td>${n.depInt > 0 ? `+${fmtNum(n.depInt)}원` : '0원'}</td>
                <td>${fmtNum(n.depInt)}원</td>
              </tr>
              <tr>
                <td class="td-main" rowspan="2" style="vertical-align:middle;">배당소득</td>
                <td style="text-align:left;">상장주식 배당</td>
                <td style="color:var(--col-purple); font-weight:700;">${n.stockDiv > 0 ? `+${fmtNum(n.stockDiv)}원` : '0원'}</td>
                <td>${fmtNum(n.stockDiv)}원</td>
              </tr>
              <tr>
                <td style="text-align:left;">ETF · ETN · 펀드 분배금</td>
                <td style="color:var(--col-purple); font-weight:700;">${n.etfDiv > 0 ? `+${fmtNum(n.etfDiv)}원` : '0원'}</td>
                <td>${fmtNum(n.etfDiv)}원</td>
              </tr>
              <tr>
                <td class="td-main" rowspan="2" style="vertical-align:middle;">매매통산</td>
                <td style="text-align:left;">국내 상장주식 매매</td>
                <td>${stockTradeValHtml}</td>
                <td class="${n.stockTradeTaxable < 0 ? 'pnl-neg' : 'pnl-zero'}">${n.stockTradeTaxable < 0 ? `${fmtNum(n.stockTradeTaxable)}원` : '0원 (제외)'}</td>
              </tr>
              <tr>
                <td style="text-align:left;">ETF · ETN · 펀드 매매</td>
                <td>${etfTradeValHtml}</td>
                <td class="${n.etfTradeNet !== 0 ? pnlToneClass(n.etfTradeNet) : 'pnl-zero'}">${n.etfTradeNet !== 0 ? `${profitSign(n.etfTradeNet)}${fmtNum(Math.abs(n.etfTradeNet))}원` : '0원'}</td>
              </tr>
              ${tableTailHtml}
            </tbody>
          </table>
        </div>
        <div class="acct-isa-note">
          ${isaNoteHtml}
        </div>
      </div>
    `;
  }

  // v37.51~v37.52: 계좌(및 연금/증권 전체) 해시태그 테마별 구성비 카드 (방안 1: 선택 순서 우선 · 합계 100%)
  const acctThemeKey = isGroupAggregate ? `__GROUP__|${catId}` : `${instName}|${acctName}`;
  const themePref = loadAcctThemePref(acctThemeKey);
  const availTagSet = new Set((data.acctTagCatalog || []).map(x => x.tag));
  const selectedThemeTags = (themePref.tags || []).filter(t => availTagSet.has(t));
  const includeThemeCash = !!themePref.includeCash && Number(data.cash) > 0;
  const themeNpsAmt = (isGroupAggregate && data.isPensionAcct && data.npsSummary) ? (Number(data.npsSummary.applied) || 0) : 0;
  let themeAllocCardHtml = '';

  if (data.activeCount > 0 || themeNpsAmt > 0) {
    const chipsHtml = (data.acctTagCatalog || []).map(entry => {
      const selIdx = selectedThemeTags.indexOf(entry.tag);
      const isActive = selIdx >= 0;
      const chipCol = isActive ? ACCT_THEME_COLORS[selIdx % ACCT_THEME_COLORS.length] : '';
      return `
        <button type="button" class="acct-theme-chip ${isActive ? 'active' : ''}" data-acct-theme-tag="${escAcctHtml(entry.tag)}"${isActive ? ` style="--chip-col:${chipCol};"` : ''} title="${isActive ? `클릭하여 '${escAcctHtml(entry.tag)}' 선택 해제 (현재 ${selIdx + 1}순위)` : `클릭하여 '${escAcctHtml(entry.tag)}' 추가 (${selectedThemeTags.length + 1}순위)`}">
          ${isActive ? `<span class="acct-theme-prio">${selIdx + 1}</span>` : ''}
          <span>${escAcctHtml(entry.tag)}</span>
          <span class="acct-theme-chip-cnt">(${entry.count})</span>
        </button>
      `;
    }).join('');

    let themeBodyHtml = '';
    if (!(data.acctTagCatalog && data.acctTagCatalog.length)) {
      themeBodyHtml = `<div class="acct-theme-empty">보유 종목에 등록된 해시태그가 없습니다. 계좌 보유 종목 목록에서 태그를 추가하면 테마별 비중을 확인할 수 있습니다.</div>`;
    } else if (!selectedThemeTags.length) {
      themeBodyHtml = `<div class="acct-theme-empty">위 해시태그를 원하는 순서대로 선택하면 <strong>선택 순서 우선(합계 100%)</strong>으로 테마별 구성비와 <strong>기타</strong> 비중을 보여줍니다.</div>`;
    } else {
      const alloc = computeAccountThemeAllocation(data.activeHoldings, selectedThemeTags, data.cash, includeThemeCash, themeNpsAmt);
      const barSegsHtml = alloc.slices
        .filter(sl => sl.pct > 0)
        .map(sl => {
          const innerTxt = sl.pct >= 11 ? `${escAcctHtml(sl.shortLabel)} ${sl.pct.toFixed(0)}%` : (sl.pct >= 6.5 ? `${sl.pct.toFixed(0)}%` : '');
          return `<div class="acct-theme-seg" style="width:${sl.pct.toFixed(2)}%; background:${sl.color};" title="${escAcctHtml(sl.label)}: ${fmtNum(sl.amount)}원 (${sl.pct.toFixed(1)}%)">${innerTxt}</div>`;
        }).join('');

      let overlapNoteHtml = '';
      if (alloc.overlaps.length > 0) {
        const ovTip = alloc.overlaps
          .map(o => `${o.name} (${fmtCompact(o.evalAmt)}원) → ${o.assignedTag} 귀속 (중복: ${o.otherTags.join(', ')})`)
          .join('\n');
        overlapNoteHtml = `<div class="acct-theme-overlap-note" title="${escAcctHtml(ovTip)}">ⓘ 선택 태그 중복 ${alloc.overlaps.length}종목 (${fmtCompact(alloc.overlapEvalSum)}원) — 먼저 선택한 태그에 우선 귀속 (합계 100% · 마우스/터치로 상세 확인)</div>`;
      }

      const rowsHtml = alloc.slices.map(sl => {
        const canExpand = sl.items && sl.items.length > 0;
        const isOpen = canExpand && acctModalExpandedThemeKeys.has(sl.key);
        const subItemsHtml = isOpen
          ? `<div class="acct-theme-sublist">${sl.items.map(it => {
              const itemPct = alloc.totalBase > 0 ? (Math.max(0, it.evalAmt) / alloc.totalBase) * 100 : 0;
              const tagsStr = it.tags && it.tags.length ? it.tags.join(' ') : '';
              return `
                <div class="acct-theme-subitem ${it.holdingIdx >= 0 ? 'is-clickable' : ''}"${it.holdingIdx >= 0 ? ` data-acct-open-stock-idx="${it.holdingIdx}"` : ''}>
                  <span class="acct-theme-sub-name">${escAcctHtml(it.name)}${(isGroupAggregate && it.acctName) ? `<span class="acct-theme-sub-tags">[${escAcctHtml(it.acctName)}]</span>` : ''}${tagsStr ? `<span class="acct-theme-sub-tags">${escAcctHtml(tagsStr)}</span>` : ''}</span>
                  <span style="white-space:nowrap; font-weight:700; color:var(--text-sub);">${fmtNum(it.evalAmt)}원 <span style="color:var(--text-muted); font-weight:600;">(${itemPct.toFixed(1)}%)</span></span>
                </div>
              `;
            }).join('')}</div>`
          : '';
        return `
          <div class="acct-theme-row-wrap">
            <div class="acct-theme-row ${canExpand ? 'is-clickable' : ''}"${canExpand ? ` data-acct-theme-expand="${escAcctHtml(sl.key)}"` : ''}>
              <div class="acct-theme-row-left">
                ${sl.priority ? `<span class="acct-theme-prio" style="--chip-col:${sl.color};">${sl.priority}</span>` : `<span class="acct-theme-dot" style="background:${sl.color};"></span>`}
                <span class="acct-theme-row-name">${escAcctHtml(sl.label)}</span>
                ${(sl.isCash || sl.isNps) ? '' : `<span class="acct-theme-row-cnt">${sl.items.length}종목</span>`}
              </div>
              <div class="acct-theme-row-right">
                <span class="acct-theme-row-pct" style="color:${sl.isOther || sl.isCash ? 'var(--text-sub)' : sl.color};">${sl.pct.toFixed(1)}%</span>
                <span class="acct-theme-row-amt">${fmtNum(sl.amount)}원</span>
                <span class="acct-theme-caret">${canExpand ? (isOpen ? '▲' : '▼') : ''}</span>
              </div>
            </div>
            ${subItemsHtml}
          </div>
        `;
      }).join('');

      themeBodyHtml = `
        <div class="acct-theme-stack-bar">${barSegsHtml}</div>
        ${overlapNoteHtml}
        <div class="acct-theme-rows">${rowsHtml}</div>
      `;
    }

    const baseDispAmt = data.curStockEval + themeNpsAmt + (includeThemeCash ? data.cash : 0);
    const baseParts = ['보유종목'];
    if (themeNpsAmt > 0) baseParts.push('국민연금');
    if (includeThemeCash) baseParts.push('예수금');
    themeAllocCardHtml = `
      <div class="acct-theme-card">
        <div class="acct-theme-head">
          <span class="acct-theme-title">
            <span>■ 해시태그 테마별 구성비</span>
            <span style="font-size:11px; color:var(--text-muted); font-weight:700;">(${baseParts.join('+')} ${fmtCompact(baseDispAmt)}원 기준)</span>
          </span>
          <div class="acct-theme-controls">
            ${data.cash > 0 ? `<button type="button" id="toggleAcctThemeCashBtn" class="btn-mini ${includeThemeCash ? 'accent' : ''}" style="padding:2.5px 8px; font-size:10.5px;">예수금 포함</button>` : ''}
            ${(data.acctTagCatalog && data.acctTagCatalog.length > 0 && !selectedThemeTags.length) ? `<button type="button" id="autoPickAcctThemesBtn" class="btn-mini accent" style="padding:2.5px 8px; font-size:10.5px;">상위 ${Math.min(3, data.acctTagCatalog.length)}개 선택</button>` : ''}
            ${selectedThemeTags.length > 0 ? `<button type="button" id="clearAcctThemesBtn" class="btn-mini" style="padding:2.5px 8px; font-size:10.5px;">초기화</button>` : ''}
          </div>
        </div>
        ${chipsHtml ? `<div class="acct-theme-chips">${chipsHtml}</div>` : ''}
        ${themeBodyHtml}
      </div>
    `;
  }

  // v37.53: 전체 분석 전용 계좌별 자산 구성 & 대상 계좌 선택 토글 카드 (국민연금 포함/제외 통합)
  let groupAcctsCardHtml = '';
  if (isGroupAggregate && Array.isArray(data.acctBreakdown) && data.acctBreakdown.length) {
    const allSel = data.selectedAccountCount === data.totalAccountCount;
    const hasNpsRow = data.isPensionAcct && data.npsSummary && data.npsSummary.total > 0;
    const isPrivateOnlySel = hasNpsRow && !data.npsSummary.included && data.selectedPrivateCount === data.accountCount;

    const cardsHtml = data.acctBreakdown.map(a => {
      const share = (a.isSelected && data.totalBalance > 0) ? (a.totalBalance / data.totalBalance) * 100 : 0;
      const gTone = pnlToneClass(a.gain);
      const gSign = profitSign(a.gain);
      const subTxt = a.isNps
        ? `기존 ${fmtCompact(data.npsSummary.baseAmt)} + 급여 ${fmtCompact(data.npsSummary.payrollTotal)}${data.npsSummary.voluntaryTotal > 0 ? ` + 임의 ${fmtCompact(data.npsSummary.voluntaryTotal)}` : ''}`
        : `${escAcctHtml(a.instName)} · ${a.itemCount}종목${a.costAmt > 0 ? ` · <span class="${gTone}">${gSign}${fmtCompact(Math.abs(a.gain))} (${gSign}${Math.abs(a.rate).toFixed(1)}%)</span>` : ''}`;
      const stateCls = a.isSelected ? 'is-selected' : 'is-excluded';
      const rightBadge = a.isSelected
        ? `<span style="color:${a.isNps ? 'var(--col-purple)' : 'var(--col-asset)'};">${share.toFixed(1)}%</span>`
        : `<span class="acct-group-excl-pill">제외</span>`;
      const drillBtnHtml = a.isNps
        ? ''
        : `<button type="button" class="acct-group-drill-btn" data-drill-acct-inst="${escAcctHtml(a.instName)}" data-drill-acct-name="${escAcctHtml(a.acctName)}" title="'${escAcctHtml(a.acctName)}' 개별 계좌분석 열기">분석 ▸</button>`;
      return `
        <div class="acct-group-mini-card ${a.isNps ? 'is-nps ' : ''}${stateCls}" data-toggle-group-acct="${escAcctHtml(a.key)}" title="클릭하여 '${escAcctHtml(a.acctName)}' 분석 대상 포함/제외 전환">
          <div class="acct-group-mini-top">
            <span class="acct-group-mini-title-wrap">
              <span class="acct-group-chk" aria-hidden="true">${a.isSelected ? '✓' : ''}</span>
              <span style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escAcctHtml(a.acctName)}</span>
            </span>
            ${rightBadge}
          </div>
          <div class="acct-group-mini-val">${fmtNum(a.totalBalance)}원</div>
          <div class="acct-group-mini-foot">
            <div class="acct-group-mini-sub">${subTxt}</div>
            ${drillBtnHtml}
          </div>
        </div>
      `;
    }).join('');
    groupAcctsCardHtml = `
      <div class="acct-group-accts-card">
        <div class="stock-sec-title" style="margin-bottom:2px;">
          <span>■ 계좌별 자산 구성 <span style="font-size:11px; color:var(--text-muted); font-weight:700;">(선택 ${data.selectedAccountCount} / ${data.totalAccountCount}개 · 클릭해 포함/제외)</span></span>
          <div class="acct-group-head-actions">
            <button type="button" id="groupSelectAllAcctsBtn" class="btn-mini ${allSel ? 'accent' : ''}" style="padding:2px 8px; font-size:10.5px;">전체 선택</button>
            ${hasNpsRow ? `<button type="button" id="groupSelectPrivateOnlyBtn" class="btn-mini ${isPrivateOnlySel ? 'accent' : ''}" style="padding:2px 8px; font-size:10.5px;">사적연금만</button>` : ''}
          </div>
        </div>
        <div class="acct-group-accts-list">${cardsHtml}</div>
      </div>
    `;
  }

  const backToGroupBtnHtml = (!isGroupAggregate && acctModalReturnGroupCatId)
    ? `<button type="button" id="acctBackToGroupBtn" class="acct-back-group-btn">← 전체 분석</button>`
    : '';

  body.innerHTML = `
    <div class="stock-hero-meta">
      <div style="display:flex; align-items:center; gap:5px; flex-wrap:wrap;">
        ${backToGroupBtnHtml}
        ${isGroupAggregate ? `<strong>${escAcctHtml(data.groupName)}</strong> 전체` : `<strong>${escAcctHtml(instName)}</strong> · ${escAcctHtml(acctName)}`}
        ${badgeChips.join(' ')}
        <span style="font-size:11px; color:var(--text-muted);">${taxLimitNote}</span>
      </div>
      <span style="font-size:11px; color:var(--text-muted);">기준일 ${data.refDateIso}</span>
    </div>

    <div class="stock-kpi-grid">
      <div class="stock-kpi-card">
        <div class="stock-kpi-lbl">최초 거래일</div>
        <div class="stock-kpi-val">${data.firstDate || '기록 없음'}</div>
        <div class="stock-kpi-sub">${elapsedTxt}</div>
      </div>
      <div class="stock-kpi-card">
        <div class="stock-kpi-lbl">누적 총수익 (평가+실현+배당+이자)</div>
        <div class="stock-kpi-val ${cumTone}">${cumSign}${fmtNum(Math.abs(data.totalCumulativeGain))}원</div>
        <div class="stock-kpi-sub">평가 ${evalSign}${fmtCompact(Math.abs(data.unrealizedGain))} · 확정 ${profitSign(data.totalConfirmedProfit)}${fmtCompact(Math.abs(data.totalConfirmedProfit))}</div>
      </div>
      <div class="stock-kpi-card">
        <div class="stock-kpi-lbl">누적 배당·이자 / 매매수익</div>
        <div class="stock-kpi-val" style="color:var(--col-purple);">+${fmtNum(data.totalDividend + data.totalInterest)}원</div>
        <div class="stock-kpi-sub">실현 <span class="${rgTone}">${rgSign}${fmtCompact(Math.abs(data.totalRealizedGain))}</span> (${data.totalSellCount}회) · 배당 ${data.totalDivCount}회</div>
      </div>
      <div class="stock-kpi-card">
        <div class="stock-kpi-lbl">누적 수익률 (${data.roiBaseLabel})</div>
        <div class="stock-kpi-val ${cumTone}">${cumSign}${Math.abs(data.totalCumulativeRate).toFixed(2)}%</div>
        <div class="stock-kpi-sub">기준원금 ${fmtCompact(data.roiBase)}원${(isGroupAggregate && data.npsSummary && data.npsSummary.applied > 0) ? ` · 사적만 ${profitSign(data.privateCumulativeRate)}${Math.abs(data.privateCumulativeRate).toFixed(2)}%` : ''}</div>
      </div>
    </div>

    <div class="detail-summary-strip">
      <div class="detail-stat"><div class="detail-stat-label">${(isGroupAggregate && data.npsSummary && data.npsSummary.applied > 0) ? '현재 총잔고 (평가+예수금+국민연금)' : '현재 총잔고 (평가+예수금)'}</div><div class="detail-stat-val">${fmtNum(data.totalBalance)}원</div></div>
      <div class="detail-stat"><div class="detail-stat-label">${(isGroupAggregate && data.isPensionAcct) ? `사적연금 평가손익 (${data.activeCount}종목)` : `평가손익 (${data.activeCount}종목)`}</div><div class="detail-stat-val ${evalTone}">${evalSign}${fmtNum(Math.abs(data.unrealizedGain))}원 (${evalSign}${Math.abs(data.unrealizedRate).toFixed(2)}%)</div></div>
      <div class="detail-stat"><div class="detail-stat-label">${(isGroupAggregate && data.npsSummary && data.npsSummary.applied > 0) ? '순입금 (사적+국민연금)' : '순입금 (입금 − 출금)'}</div><div class="detail-stat-val">${profitSign(data.netDeposit)}${fmtNum(Math.abs(data.netDeposit))}원</div></div>
      <div class="detail-stat"><div class="detail-stat-label">누적 비용 (수수료·세금)</div><div class="detail-stat-val" style="color:var(--text-sub);">${fmtNum(data.totalFeesAndTaxes)}원</div></div>
    </div>
    ${(data.totalDeposit > 0 || data.totalWithdraw > 0 || feeTaxParts.length) ? `<div style="font-size:10.5px; color:var(--text-muted); margin:-4px 2px 10px; font-weight:600; font-variant-numeric:tabular-nums;">${(isGroupAggregate && data.npsSummary && data.npsSummary.applied > 0) ? `사적연금 순입금 ${fmtNum(data.privateNetDeposit)}원 + 국민연금 ${fmtNum(data.npsSummary.applied)}원 · ` : `입금 ${fmtNum(data.totalDeposit)}원 · 출금 ${fmtNum(data.totalWithdraw)}원 · `}예수금 ${fmtNum(data.cash)}원${feeTaxParts.length ? ` · ${feeTaxParts.join(' / ')}` : ''}${data.totalDivTax > 0 ? ' (배당금은 세후 기준)' : ''}</div>` : ''}

    ${groupAcctsCardHtml}

    ${isaNettingCardHtml}

    ${themeAllocCardHtml}

    <div class="stock-sec-block">
      <div class="stock-sec-title">
        <span>■ 연도별 배당 · 이자 · 매매수익</span>
        <span style="font-size:11px; color:var(--col-purple);">누적 확정수익 ${profitSign(data.totalConfirmedProfit)}${fmtNum(Math.abs(data.totalConfirmedProfit))}원</span>
      </div>
      ${buildAccountYearlyChartSVG(data.yearlyRows)}
      <div class="detail-table-wrap" style="border:1px solid var(--border); border-radius:10px;">
        <table class="detail-table" style="min-width:580px;">
          <thead>
            <tr>
              <th>연도</th>
              <th>주식배당 (세후)</th>
              <th>배당성장률</th>
              <th>이자 (RP/채권)</th>
              <th>매매 실현수익</th>
              <th>순입금</th>
              <th>연간 확정수익</th>
            </tr>
          </thead>
          <tbody>${yearlyRowsHtml}</tbody>
        </table>
      </div>
    </div>

    <div class="stock-sec-block">
      <div class="stock-sec-title">
        <span>■ ${state.currentYear}년 분기별 확정수익 (배당 · 이자 · 매매)</span>
        <span style="font-size:11px; color:var(--text-muted);">당해 연도 분기 합산</span>
      </div>
      <div class="acct-q-grid">${qCardsHtml}</div>
    </div>

    <div class="stock-sec-block">
      <div class="stock-sec-title">
        <span>■ 종목별 누적 기여도 <span style="font-size:11px; color:var(--text-muted); font-weight:600;">(${acctModalExcludeSoldOut ? `보유 ${sortedStocks.length}건` : `전체 ${sortedStocks.length}건${soldOutCount > 0 ? ` · 매도완료 ${soldOutCount}` : ''}`})</span></span>
        <div class="acct-contrib-controls">
          <span style="font-size:10.5px; color:var(--text-muted); font-weight:600;">항목 클릭 정렬 · 보유종목 상세</span>
          <button type="button" id="toggleAcctExcludeSoldBtn" class="acct-sold-toggle ${acctModalExcludeSoldOut ? 'active' : ''}" title="전량 매도완료된 종목을 목록에서 숨기거나 다시 표시합니다">
            <span class="acct-sold-toggle-dot"></span>
            <span>매도완료 제외${soldOutCount > 0 ? ` (${soldOutCount})` : ''}</span>
          </button>
        </div>
      </div>
      <div class="detail-table-wrap" style="border:1px solid var(--border); border-radius:10px;">
        <table class="detail-table" style="min-width:500px;">
          <thead>
            <tr>
              ${buildSortTh('name', '종목명')}
              ${buildSortTh('curEval', '현재 평가액')}
              ${buildSortTh('unrealizedGain', '평가손익')}
              ${buildSortTh('realizedGain', '실현수익')}
              ${buildSortTh('divInt', '배당/이자')}
              ${buildSortTh('totalGain', '총 기여수익')}
            </tr>
          </thead>
          <tbody>${stockRowsHtml}</tbody>
        </table>
      </div>
      ${sortedStocks.length > 12 ? `<div style="text-align:center; margin-top:6px;"><button type="button" class="btn-mini" id="toggleAcctAllStocksBtn">${acctModalShowAllStocks ? '상위 12종목만 보기' : `전체 ${sortedStocks.length}종목 보기`}</button></div>` : ''}
    </div>

    <div class="stock-sec-block">
      <div class="stock-sec-title">
        <span>■ 최근 10회 거래 내역 (매수 · 매도 · 배당/이자 · 입출금)</span>
        <span style="font-size:11px; color:var(--text-muted);">최신순 최대 10건</span>
      </div>
      <div class="detail-table-wrap" style="border:1px solid var(--border); border-radius:10px;">
        <table class="detail-table" style="min-width:460px;">
          <thead>
            <tr>
              <th>구분</th>
              <th style="text-align:left;">거래일</th>
              <th style="text-align:left;">세부 내역</th>
              <th>금액</th>
            </tr>
          </thead>
          <tbody>${recentRowsHtml}</tbody>
        </table>
      </div>
    </div>
  `;

  body.querySelectorAll('[data-toggle-group-acct]').forEach(card => {
    card.addEventListener('click', () => {
      const k = card.dataset.toggleGroupAcct;
      if (!k) return;
      if (acctModalExcludedKeys.has(k)) acctModalExcludedKeys.delete(k);
      else acctModalExcludedKeys.add(k);
      saveGroupExcludedKeys(catId, acctModalExcludedKeys);
      renderAccountAnalysisModal();
    });
  });
  const selAllAcctsBtn = body.querySelector('#groupSelectAllAcctsBtn');
  if (selAllAcctsBtn) {
    selAllAcctsBtn.addEventListener('click', () => {
      acctModalExcludedKeys.clear();
      saveGroupExcludedKeys(catId, acctModalExcludedKeys);
      renderAccountAnalysisModal();
    });
  }
  const selPrivOnlyBtn = body.querySelector('#groupSelectPrivateOnlyBtn');
  if (selPrivOnlyBtn) {
    selPrivOnlyBtn.addEventListener('click', () => {
      acctModalExcludedKeys = new Set(['__NPS__']);
      saveGroupExcludedKeys(catId, acctModalExcludedKeys);
      renderAccountAnalysisModal();
    });
  }
  const backGroupBtn = body.querySelector('#acctBackToGroupBtn');
  if (backGroupBtn && acctModalReturnGroupCatId) {
    backGroupBtn.addEventListener('click', () => {
      openGroupAnalysisModal(acctModalReturnGroupCatId);
    });
  }
  body.querySelectorAll('[data-drill-acct-inst]').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      const dInst = btn.dataset.drillAcctInst;
      const dAcct = btn.dataset.drillAcctName;
      if (dInst && dAcct) openAccountAnalysisModal(catId, dInst, dAcct, catId);
    });
  });

  body.querySelectorAll('[data-acct-theme-tag]').forEach(btn => {
    btn.addEventListener('click', () => {
      const tag = btn.dataset.acctThemeTag;
      if (!tag) return;
      const nextTags = selectedThemeTags.slice();
      const pos = nextTags.indexOf(tag);
      if (pos >= 0) nextTags.splice(pos, 1);
      else nextTags.push(tag);
      saveAcctThemePref(acctThemeKey, { tags: nextTags, includeCash: !!themePref.includeCash });
      renderAccountAnalysisModal();
    });
  });
  const autoPickThemeBtn = body.querySelector('#autoPickAcctThemesBtn');
  if (autoPickThemeBtn) {
    autoPickThemeBtn.addEventListener('click', () => {
      const topTags = (data.acctTagCatalog || []).slice(0, 3).map(x => x.tag);
      saveAcctThemePref(acctThemeKey, { tags: topTags, includeCash: !!themePref.includeCash });
      renderAccountAnalysisModal();
    });
  }
  const clearThemesBtn = body.querySelector('#clearAcctThemesBtn');
  if (clearThemesBtn) {
    clearThemesBtn.addEventListener('click', () => {
      acctModalExpandedThemeKeys.clear();
      saveAcctThemePref(acctThemeKey, { tags: [], includeCash: !!themePref.includeCash });
      renderAccountAnalysisModal();
    });
  }
  const toggleThemeCashBtn = body.querySelector('#toggleAcctThemeCashBtn');
  if (toggleThemeCashBtn) {
    toggleThemeCashBtn.addEventListener('click', () => {
      saveAcctThemePref(acctThemeKey, { tags: selectedThemeTags, includeCash: !themePref.includeCash });
      renderAccountAnalysisModal();
    });
  }
  body.querySelectorAll('[data-acct-theme-expand]').forEach(row => {
    row.addEventListener('click', () => {
      const k = row.dataset.acctThemeExpand;
      if (!k) return;
      if (acctModalExpandedThemeKeys.has(k)) acctModalExpandedThemeKeys.delete(k);
      else acctModalExpandedThemeKeys.add(k);
      renderAccountAnalysisModal();
    });
  });

  const toggleIsaCalibBtn = body.querySelector('#toggleAcctIsaCalibBtn');
  if (toggleIsaCalibBtn) {
    toggleIsaCalibBtn.addEventListener('click', () => {
      acctModalIsaCalibOpen = !acctModalIsaCalibOpen;
      renderAccountAnalysisModal();
      if (acctModalIsaCalibOpen) {
        const amtEl = document.getElementById('acctIsaCalibAmtInp');
        if (amtEl) amtEl.focus();
      }
    });
  }
  const isaCalibAmtInp = body.querySelector('#acctIsaCalibAmtInp');
  if (isaCalibAmtInp) {
    isaCalibAmtInp.addEventListener('input', () => {
      const fmt = formatSignedCommaIntStr(isaCalibAmtInp.value);
      if (isaCalibAmtInp.value !== fmt) isaCalibAmtInp.value = fmt;
    });
  }
  const cancelIsaCalibBtn = body.querySelector('#cancelAcctIsaCalibBtn');
  if (cancelIsaCalibBtn) {
    cancelIsaCalibBtn.addEventListener('click', () => {
      acctModalIsaCalibOpen = false;
      renderAccountAnalysisModal();
    });
  }
  const saveIsaCalibBtn = body.querySelector('#saveAcctIsaCalibBtn');
  if (saveIsaCalibBtn) {
    saveIsaCalibBtn.addEventListener('click', () => {
      const dateStr = (body.querySelector('#acctIsaCalibDateInp') && body.querySelector('#acctIsaCalibDateInp').value || '').trim();
      const amtVal = parseSignedIntVal(body.querySelector('#acctIsaCalibAmtInp') && body.querySelector('#acctIsaCalibAmtInp').value);
      const memoStr = (body.querySelector('#acctIsaCalibMemoInp') && body.querySelector('#acctIsaCalibMemoInp').value || '').trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
        showToast('기준일을 올바르게 선택해 주세요.');
        return;
      }
      if (!Number.isFinite(amtVal)) {
        showToast('증권사 확정 과표 금액을 숫자로 입력해 주세요.');
        return;
      }
      updateAccountIsaTaxAnchorInRegistry(instName, acctName, { date: dateStr, amount: amtVal, memo: memoStr });
      acctModalIsaCalibOpen = false;
      renderAccountAnalysisModal();
      showToast(`ISA 확정 과표 기준점(${dateStr} · ${amtVal < 0 ? '-' : ''}${fmtNum(Math.abs(amtVal))}원)이 저장되었습니다.`);
    });
  }
  const clearIsaCalibBtn = body.querySelector('#clearAcctIsaCalibBtn');
  if (clearIsaCalibBtn) {
    clearIsaCalibBtn.addEventListener('click', () => {
      if (!confirm('저장된 증권사 확정 과표 기준점을 해제하고 가계부 추정치로 되돌릴까요?')) return;
      updateAccountIsaTaxAnchorInRegistry(instName, acctName, null);
      acctModalIsaCalibOpen = false;
      renderAccountAnalysisModal();
      showToast('ISA 확정 과표 기준점이 해제되었습니다.');
    });
  }
  body.querySelectorAll('[data-set-isa-type]').forEach(btn => {
    btn.addEventListener('click', () => {
      const nextT = btn.dataset.setIsaType === 'seomin' ? 'seomin' : 'general';
      if (data.isaType === nextT) return;
      updateAccountIsaTypeInRegistry(instName, acctName, nextT);
      if (typeof renderAssetDetailModal === 'function' && document.getElementById('assetDetailModal') && document.getElementById('assetDetailModal').classList.contains('open')) {
        renderAssetDetailModal();
      } else {
        renderAccountAnalysisModal();
      }
      if (typeof renderSettings === 'function') renderSettings();
      showToast(`'${acctName}' 계좌가 ISA ${nextT === 'seomin' ? '서민형 (비과세 400만)' : '일반형 (비과세 200만)'}으로 저장되었습니다.`);
    });
  });
  body.querySelectorAll('[data-acct-sort-key]').forEach(th => {
    th.addEventListener('click', () => {
      const k = th.dataset.acctSortKey;
      if (!k) return;
      if (acctModalSortKey === k) {
        acctModalSortDir = acctModalSortDir === 'desc' ? 'asc' : 'desc';
      } else {
        acctModalSortKey = k;
        acctModalSortDir = k === 'name' ? 'asc' : 'desc';
      }
      renderAccountAnalysisModal();
    });
  });
  const toggleSoldBtn = body.querySelector('#toggleAcctExcludeSoldBtn');
  if (toggleSoldBtn) {
    toggleSoldBtn.addEventListener('click', () => {
      acctModalExcludeSoldOut = !acctModalExcludeSoldOut;
      renderAccountAnalysisModal();
    });
  }
  body.querySelectorAll('[data-acct-open-stock-idx]').forEach(row => {
    row.addEventListener('click', () => {
      const idx = Number(row.dataset.acctOpenStockIdx);
      if (idx >= 0) openStockAnalysisModal(group, idx);
    });
  });
  const toggleAllBtn = body.querySelector('#toggleAcctAllStocksBtn');
  if (toggleAllBtn) {
    toggleAllBtn.addEventListener('click', () => {
      acctModalShowAllStocks = !acctModalShowAllStocks;
      renderAccountAnalysisModal();
    });
  }
  if (prevScrollTop > 0) {
    body.scrollTop = prevScrollTop;
  }
}

const closeAcctModalBtn = document.getElementById('closeAcctAnalysisModal');
if (closeAcctModalBtn) {
  closeAcctModalBtn.addEventListener('click', () => {
    document.getElementById('acctAnalysisModal').classList.remove('open');
  });
}
const acctModalBackdrop = document.getElementById('acctAnalysisModal');
if (acctModalBackdrop) {
  acctModalBackdrop.addEventListener('click', e => {
    if (e.target.id === 'acctAnalysisModal') {
      acctModalBackdrop.classList.remove('open');
    }
  });
}


/* ================= REAL ESTATE PRICE EDITOR & MOLIT SYNC (v36.34) ================= */
function syncRealEstateCategoryTotal(reGroup) {
  if (!reGroup) return;
  const curKey = ymKey(state.currentYear, state.currentMonth);
  const activeItems = (reGroup.items || []).filter(it => !it.acqDate || it.acqDate.slice(0, 7) <= curKey);
  const totalVal = activeItems.reduce((s, it) => s + (Number(it.currentValue) || 0), 0);
  const reCat = (state.categories.asset || []).find(c => c.id === 'ast_re' || c.name === '부동산');
  if (reCat) {
    reCat.history = reCat.history || {};
    reCat.history[curKey] = totalVal;
  }
}

async function syncAllRealEstatePrices(reGroup) {
  if (!reGroup || !Array.isArray(reGroup.items)) return;
  if (!loadDataGoKrApiKey()) {
    showToast('먼저 설정 → API 설정에서 공공데이터포털 서비스 키를 등록하세요.');
    if (typeof openApiSettingsModal === 'function') openApiSettingsModal();
    return;
  }
  const targets = reGroup.items.filter(it => String(it.lawdCd || '').trim().length === 5);
  if (!targets.length) {
    showToast('지역코드가 설정된 물건이 없습니다. 각 물건의 [시세·설정]에서 지역코드와 단지명을 먼저 저장하세요.');
    return;
  }

  const btn = document.getElementById('syncAllRePricesBtn');
  if (btn) { btn.disabled = true; btn.textContent = '조회 중...'; }
  showToast(`국토부 실거래가 동기화 중... (${targets.length}건)`);

  let okCnt = 0;
  try {
    await Promise.all(targets.map(async it => {
      try {
        const res = await fetchMolitRealEstateTrades({
          propType: it.propType || '아파트',
          lawdCd: it.lawdCd,
          complexName: it.complexName || it.name,
          areaSqm: Number(it.areaSqm) || 0,
          months: 6
        });
        if (res && res.latestPrice > 0) {
          it.currentValue = res.latestPrice;
          const t0 = res.trades[0];
          it.lastRealPriceDate = `${t0.year}.${pad2(t0.month)}.${pad2(t0.day)}`;
          okCnt++;
        }
      } catch (e) {}
    }));

    if (okCnt > 0) {
      syncRealEstateCategoryTotal(reGroup);
      saveState();
      renderAssetDetailModal();
      renderAll();
      showToast(`실거래가 동기화 완료: ${okCnt}/${targets.length}건 반영`);
    } else {
      showToast('최근 6개월 내 일치하는 실거래 내역을 찾지 못했습니다. [시세·설정]에서 단지명·면적을 확인하세요.');
    }
  } finally {
    if (btn) { btn.disabled = false; btn.innerHTML = `${typeof UI_ICON_SYNC_SVG !== 'undefined' ? UI_ICON_SYNC_SVG : ''} 실거래가 일괄 동기화`; }
  }
}

function openInlineRealEstateEditor(container, reGroup, itemIdx) {
  const it = reGroup && Array.isArray(reGroup.items) ? reGroup.items[itemIdx] : null;
  const slot = container.querySelector('#inlineReEditorSlot');
  if (!it || !slot) return;

  const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const presets = typeof LAWD_CD_PRESETS !== 'undefined' ? LAWD_CD_PRESETS : [];
  const curType = /오피스텔/i.test(String(it.propType || it.name || '')) ? '오피스텔' : '아파트';
  const curLawd = String(it.lawdCd || '');
  const curComplex = String(it.complexName || it.name || '');
  const curArea = Number(it.areaSqm) > 0 ? String(it.areaSqm) : '';

  const presetOpts = `<option value="">주요 지역 선택 (또는 우측 직접입력)</option>` +
    presets.map(p => `<option value="${p.code}" ${curLawd === p.code ? 'selected' : ''}>${p.label} (${p.code})</option>`).join('');

  slot.innerHTML = `
    <div id="inlineReEditorBox" class="cat-editor-box" style="border-left:4px solid var(--col-teal); margin-bottom:11px;">
      <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:8px; flex-wrap:wrap;">
        <strong style="font-size:13px; color:var(--text);">${typeof UI_ICON_EDIT_SVG !== 'undefined' ? UI_ICON_EDIT_SVG : ''} '${esc(it.name)}' 시세 수정 · 실거래가 조회</strong>
        <button type="button" class="btn-mini" id="reEditCloseBtn">닫기</button>
      </div>

      <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(140px, 1fr)); gap:8px; margin-bottom:9px;">
        <div class="field">
          <label>현재시세 (원 · 직접 수정 가능)</label>
          <input type="text" inputmode="numeric" id="reEditCurValInput" value="${fmtNum(Number(it.currentValue) || 0)}" style="text-align:right; font-weight:800; font-variant-numeric:tabular-nums;" />
        </div>
        <div class="field">
          <label>월세 (원 · 선택)</label>
          <input type="text" inputmode="numeric" id="reEditRentInput" value="${Number(it.monthlyRent) > 0 ? fmtNum(it.monthlyRent) : ''}" placeholder="0" style="text-align:right; font-variant-numeric:tabular-nums;" />
        </div>
        <div class="field">
          <label>부동산 유형</label>
          <select id="reEditTypeSelect">
            <option value="아파트" ${curType === '아파트' ? 'selected' : ''}>아파트</option>
            <option value="오피스텔" ${curType === '오피스텔' ? 'selected' : ''}>오피스텔</option>
          </select>
        </div>
        <div class="field">
          <label>현재 임대 사업자 구분 (신규계약 기본값)</label>
          <select id="reEditBizTaxSelect">
            <option value="none" ${(!it.bizTaxType || it.bizTaxType === 'none') ? 'selected' : ''}>비사업자 · 면세 (부가세 없음)</option>
            <option value="general" ${it.bizTaxType === 'general' ? 'selected' : ''}>일반과세자 (부가세 10%)</option>
            <option value="simplified" ${it.bizTaxType === 'simplified' ? 'selected' : ''}>간이과세자</option>
          </select>
        </div>
      </div>

      <div style="padding:8px 9px; background:var(--surface); border:1px solid var(--border); border-radius:9px; margin-bottom:9px;">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; flex-wrap:wrap; margin-bottom:6px;">
          <span style="font-size:11.5px; font-weight:800; color:var(--col-debt);">■ 사업자 폐업 · 일반임대 전환 이력 (선택 · 과거 계약 부가세 보존)</span>
          ${Number(it.vatClawbackAmt) > 0
            ? ((state.expenseTransactions || []).some(t => t && t.sourceReVatClawbackProp === it.name)
                ? '<span style="font-size:10.5px; font-weight:800; color:var(--col-teal);">✓ 환입액 지출 반영됨</span>'
                : '<button type="button" class="btn-mini" id="reRecordClawbackExpBtn" style="font-size:10.5px;">환입액 지출로 반영</button>')
            : ''}
        </div>
        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(135px, 1fr)); gap:6px;">
          <div class="field">
            <label>폐업 · 일반임대 전환일</label>
            <input type="date" id="reEditBizClosedDate" value="${esc(it.bizClosedDate || '')}" />
          </div>
          <div class="field">
            <label>부가세 환입 납부액 (원)</label>
            <input type="text" inputmode="numeric" id="reEditVatClawbackInput" value="${Number(it.vatClawbackAmt) > 0 ? fmtNum(it.vatClawbackAmt) : ''}" placeholder="0" style="text-align:right; font-variant-numeric:tabular-nums;" />
          </div>
          <div class="field">
            <label>전환 메모 (선택)</label>
            <input type="text" id="reEditBizNoteInput" value="${esc(it.bizHistoryNote || '')}" placeholder="예: 일반임대사업자 폐업·환입 완료" />
          </div>
        </div>
        <div style="margin-top:5px; font-size:10.5px; color:var(--text-muted); line-height:1.4;">
          물건 상태를 <strong>비사업자</strong>로 바꿔도 이미 등록된 과거 사업자 계약의 부가세는 유지됩니다. 이미 카드/계좌 지출로 등록된 부가세 환입 내역이 있다면 <strong>[환입액 지출로 반영]</strong>을 누르지 마세요.
        </div>
      </div>

      <div style="padding:8px 9px; background:var(--surface); border:1px solid var(--border); border-radius:9px; margin-bottom:9px;">
        <div style="font-size:11.5px; font-weight:800; color:var(--col-teal); margin-bottom:6px;">■ 국토부 실거래가 자동 조회 조건 (최근 6개월)</div>
        <div style="display:grid; grid-template-columns:1.3fr 0.7fr; gap:6px; margin-bottom:6px;">
          <div class="field">
            <label>지역 빠른 선택</label>
            <select id="reEditLawdPreset">${presetOpts}</select>
          </div>
          <div class="field">
            <label>법정동코드 (5자리)</label>
            <input type="text" inputmode="numeric" maxlength="5" id="reEditLawdInput" value="${esc(curLawd)}" placeholder="예: 41135" />
          </div>
        </div>
        <div style="display:grid; grid-template-columns:1.3fr 0.7fr auto; gap:6px; align-items:end;">
          <div class="field">
            <label>단지명 / 건물명 (부분 일치)</label>
            <input type="text" id="reEditComplexInput" value="${esc(curComplex)}" placeholder="예: 판교역효성해링턴" />
          </div>
          <div class="field">
            <label>전용면적 (㎡ · 선택)</label>
            <input type="text" inputmode="decimal" id="reEditAreaInput" value="${esc(curArea)}" placeholder="예: 84.9" style="text-align:right;" />
          </div>
          <button type="button" class="btn-primary" id="reFetchMolitBtn" style="height:34px; padding:0 12px; font-size:12px; background:var(--col-teal); border-color:var(--col-teal); white-space:nowrap;">실거래가 조회</button>
        </div>
        <div id="reMolitResultBox" style="margin-top:8px; font-size:11.5px; color:var(--text-muted);"></div>
      </div>

      <div style="display:flex; justify-content:flex-end; gap:6px;">
        <button type="button" class="btn-outline" id="reEditCancelBtn" style="padding:7px 12px; font-size:12px;">취소</button>
        <button type="button" class="btn-primary" id="reEditSaveBtn" style="padding:7px 14px; font-size:12px; background:var(--col-asset); border-color:var(--col-asset);">시세·설정 저장</button>
      </div>
    </div>
  `;

  const curValInp = slot.querySelector('#reEditCurValInput');
  const rentInp = slot.querySelector('#reEditRentInput');
  const clawInp = slot.querySelector('#reEditVatClawbackInput');
  [curValInp, rentInp, clawInp].forEach(inp => {
    if (!inp) return;
    inp.addEventListener('input', () => {
      const fmt = formatCommaInputStr(inp.value, false);
      if (inp.value !== fmt) inp.value = fmt;
    });
  });

  const lawdPreset = slot.querySelector('#reEditLawdPreset');
  const lawdInp = slot.querySelector('#reEditLawdInput');
  if (lawdPreset && lawdInp) {
    lawdPreset.addEventListener('change', () => {
      if (lawdPreset.value) lawdInp.value = lawdPreset.value;
    });
  }

  let fetchedLatestDate = it.lastRealPriceDate || '';

  const fetchBtn = slot.querySelector('#reFetchMolitBtn');
  const resBox = slot.querySelector('#reMolitResultBox');
  if (fetchBtn && resBox) {
    fetchBtn.addEventListener('click', async () => {
      const propType = slot.querySelector('#reEditTypeSelect').value;
      const lawdCd = (lawdInp.value || '').trim();
      const complexName = (slot.querySelector('#reEditComplexInput').value || '').trim();
      const areaSqm = parseNum(slot.querySelector('#reEditAreaInput').value) || 0;

      fetchBtn.disabled = true;
      fetchBtn.textContent = '조회중...';
      resBox.innerHTML = `<span style="color:var(--col-asset); font-weight:700;">최근 6개월 국토부 실거래가를 조회하는 중...</span>`;
      try {
        const res = await fetchMolitRealEstateTrades({ propType, lawdCd, complexName, areaSqm, months: 6 });
        if (!res.count) {
          resBox.innerHTML = `<span style="color:var(--col-expense); font-weight:700;">최근 6개월 일치하는 실거래 내역이 없습니다. (지역 전체 ${res.totalInRegion}건 중 단지명·면적 조건 미일치)</span>`;
          return;
        }
        const top5 = res.trades.slice(0, 5);
        const latestStr = `${top5[0].year}.${pad2(top5[0].month)}.${pad2(top5[0].day)}`;
        resBox.innerHTML = `
          <div style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:6px; margin-bottom:6px; padding:6px 8px; background:var(--surface-2); border-radius:7px;">
            <span>일치 <strong>${res.count}건</strong> · 최근가 <strong style="color:var(--col-teal);">${fmtNum(res.latestPrice)}원</strong> · 평균 <strong>${fmtNum(res.avgPrice)}원</strong></span>
            <div style="display:flex; gap:4px;">
              <button type="button" class="btn-mini accent" id="reApplyLatestBtn">최근가 적용</button>
              <button type="button" class="btn-mini" id="reApplyAvgBtn">평균가 적용</button>
            </div>
          </div>
          <div style="display:flex; flex-direction:column; gap:3px; font-variant-numeric:tabular-nums;">
            ${top5.map(t => `<div style="display:flex; justify-content:space-between; gap:8px; padding:3px 6px; background:var(--surface-2); border-radius:5px; font-size:11px;">
              <span>${t.year}.${pad2(t.month)}.${pad2(t.day)} · <strong>${esc(t.name)}</strong> (${t.area}㎡ · ${t.floor}층)</span>
              <strong style="color:var(--text);">${fmtNum(t.amountMan * 10000)}원</strong>
            </div>`).join('')}
          </div>
        `;
        const applyLatestBtn = resBox.querySelector('#reApplyLatestBtn');
        if (applyLatestBtn) {
          applyLatestBtn.addEventListener('click', () => {
            curValInp.value = fmtNum(res.latestPrice);
            fetchedLatestDate = latestStr;
            showToast(`최근 실거래가 ${fmtNum(res.latestPrice)}원이 입력되었습니다. [시세·설정 저장]을 눌러 반영하세요.`);
          });
        }
        const applyAvgBtn = resBox.querySelector('#reApplyAvgBtn');
        if (applyAvgBtn) {
          applyAvgBtn.addEventListener('click', () => {
            curValInp.value = fmtNum(res.avgPrice);
            fetchedLatestDate = `${latestStr}(평균)`;
            showToast(`평균 실거래가 ${fmtNum(res.avgPrice)}원이 입력되었습니다. [시세·설정 저장]을 눌러 반영하세요.`);
          });
        }
      } catch (err) {
        resBox.innerHTML = `<span style="color:var(--col-expense); font-weight:700;">조회 실패: ${esc(err.message)}</span>`;
      } finally {
        fetchBtn.disabled = false;
        fetchBtn.textContent = '실거래가 조회';
      }
    });
  }

  const closeEditor = () => { slot.innerHTML = ''; };
  slot.querySelector('#reEditCloseBtn').addEventListener('click', closeEditor);
  slot.querySelector('#reEditCancelBtn').addEventListener('click', closeEditor);

  const clawExpBtn = slot.querySelector('#reRecordClawbackExpBtn');
  if (clawExpBtn) {
    clawExpBtn.addEventListener('click', () => {
      if (!confirm(`'${it.name}'의 부가세 환입 납부액 ${fmtNum(it.vatClawbackAmt)}원을 지출(세금/납부 › 국세)에 추가하시겠습니까?\n(이미 카드/계좌 지출로 등록되어 있다면 취소를 눌러 중복을 피하세요.)`)) return;
      const res = recordPropertyVatClawbackAsExpense(it.name);
      if (res && res.ok) {
        renderAssetDetailModal();
        renderAll();
        openInlineRealEstateEditor(container, reGroup, itemIdx);
        showToast(`부가세 환입 ${fmtNum(res.amount)}원이 지출(국세)에 반영되었습니다.`);
      } else {
        showToast((res && res.error) || '지출 반영 실패');
      }
    });
  }

  slot.querySelector('#reEditSaveBtn').addEventListener('click', () => {
    const nextVal = parseNum(curValInp.value);
    if (!(nextVal >= 0)) { showToast('올바른 현재시세를 입력하세요.'); return; }
    const prevBiz = it.bizTaxType || 'none';
    const nextBiz = (slot.querySelector('#reEditBizTaxSelect') && slot.querySelector('#reEditBizTaxSelect').value) || 'none';
    it.currentValue = nextVal;
    it.monthlyRent = parseNum(rentInp.value) || 0;
    it.propType = slot.querySelector('#reEditTypeSelect').value || '부동산';
    it.bizTaxType = nextBiz;
    it.bizClosedDate = (slot.querySelector('#reEditBizClosedDate') && slot.querySelector('#reEditBizClosedDate').value || '').trim();
    it.vatClawbackAmt = clawInp ? (parseNum(clawInp.value) || 0) : 0;
    it.bizHistoryNote = (slot.querySelector('#reEditBizNoteInput') && slot.querySelector('#reEditBizNoteInput').value || '').trim();
    it.lawdCd = (lawdInp.value || '').replace(/[^0-9]/g, '').slice(0, 5);
    it.complexName = (slot.querySelector('#reEditComplexInput').value || '').trim();
    it.areaSqm = parseNum(slot.querySelector('#reEditAreaInput').value) || 0;
    if (fetchedLatestDate) it.lastRealPriceDate = fetchedLatestDate;

    syncRealEstateCategoryTotal(reGroup);
    if (typeof syncRealEstateItemsWithLeases === 'function') syncRealEstateItemsWithLeases();
    saveState();
    renderAssetDetailModal();
    renderAll();
    if (prevBiz !== 'none' && nextBiz === 'none') {
      showToast(`'${it.name}'이 비사업자(일반임대)로 변경되었습니다. 과거 사업자 계약의 부가세 이력은 그대로 보존됩니다.`, { duration: 3600 });
    } else {
      showToast(`'${it.name}' 시세(${fmtNum(nextVal)}원) 및 설정이 저장되었습니다.`);
    }
  });
}


/* ================= REAL ESTATE LEASE CONTRACT MANAGER UI (v36.80) ================= */
function openInlineLeaseManager(container, reGroup, itemIdx, editorState = null) {
  const it = reGroup && Array.isArray(reGroup.items) ? reGroup.items[itemIdx] : null;
  const slot = container.querySelector('#inlineReEditorSlot');
  if (!it || !slot) return;

  const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const propName = it.name;
  const propBizType = it.bizTaxType || 'none';
  const curYM = ymKey(state.currentYear, state.currentMonth);
  const todayIso = getTodayISO();

  const allLeases = (state.leaseContracts || [])
    .filter(l => l && l.propertyName === propName)
    .slice()
    .sort((a, b) => {
      const rank = s => s === 'active' ? 0 : (s === 'renewed' ? 1 : 2);
      if (rank(a.status) !== rank(b.status)) return rank(a.status) - rank(b.status);
      return (b.startDate || '').localeCompare(a.startDate || '');
    });

  // Detect legacy manual 보증금 debts not yet linked to any leaseContract
  const legacyDepDebts = (state.debtTransactions || []).filter(t =>
    t && t.category === '임대보증금' && (t.action || 'start') === 'start' && !t.sourceLeaseId &&
    ((t.propertyName || '').trim() === propName || (reGroup.items.length === 1 && !(t.propertyName || '').trim()))
  );

  // Build bank/account dropdown options (cash accounts + 현금)
  const acctOptions = [{ val: '현금|현금', label: '현금 · 현금 (통장 미연동)' }];
  (state.accountHierarchy || []).forEach(inst => {
    if (inst.isCardCompany) return;
    (inst.products || []).forEach(prod => {
      (prod.accounts || []).forEach(acc => {
        const val = `${inst.name}|${acc.name}`;
        if (!acctOptions.some(o => o.val === val)) {
          acctOptions.push({ val, label: `${inst.name} · ${acc.name}` });
        }
      });
    });
  });

  // Pending / current-month collection items across this property's active leases
  const schedItems = [];
  allLeases.forEach(l => {
    if (l.status !== 'active') return;
    getLeaseScheduleItems(l, curYM).forEach(s => {
      if (!s.paid || s.ym === curYM) schedItems.push(s);
    });
  });
  schedItems.sort((a, b) => (Number(a.paid) - Number(b.paid)) || (b.dueDate || '').localeCompare(a.dueDate || ''));

  const schedHtml = schedItems.length ? `
    <div class="lease-section-box">
      <div class="lease-section-head">
        <span>■ 임대료 수납 확인 (기준 ${curYM}까지)</span>
        <span style="font-size:11px; color:var(--text-muted);">[수납확인] 클릭 시 사업소득 › 임대월세에 자동 반영</span>
      </div>
      <div class="lease-sched-list">
        ${schedItems.slice(0, 12).map(s => {
          const vatTxt = s.vat > 0 ? ` (공급 ${fmtCompact(s.supply)} + VAT ${fmtCompact(s.vat)})` : '';
          const mgmtTxt = s.mgmt > 0 ? ` + 관리비 ${fmtCompact(s.mgmt)}` : '';
          return `
            <div class="lease-sched-row ${s.paid ? 'paid' : 'pending'}">
              <div class="lease-sched-info">
                <span class="lease-status-pill ${s.paid ? 'paid' : 'pending'}">${s.paid ? '수납완료' : '수납대기'}</span>
                <strong>${esc(s.label)}</strong>
                <span>${esc(s.leaseType)}${s.tenantName ? ` · ${esc(s.tenantName)}` : ''}</span>
                <span style="font-weight:800; color:${s.paid ? 'var(--col-income)' : 'var(--text)'};">${fmtNum(s.totalCollect)}원${vatTxt}${mgmtTxt}</span>
              </div>
              <div class="lease-sched-actions">
                ${s.paid
                  ? `<button type="button" class="btn-mini" data-lease-undo="${s.leaseId}" data-lease-key="${s.targetKey}">수납취소</button>`
                  : `<button type="button" class="btn-mini accent" data-lease-confirm="${s.leaseId}" data-lease-key="${s.targetKey}">✓ 수납확인</button>`}
              </div>
            </div>
          `;
        }).join('')}
      </div>
    </div>
  ` : '';

  const leaseCardsHtml = allLeases.length ? allLeases.map(l => {
    const lBiz = resolveLeaseBizTaxType(l, propBizType);
    const bill = calcLeaseBillingAmounts(l);
    const stats = computeLeaseContractStats(l);
    const dDay = l.endDate ? calcLeaseDDay(l.endDate, todayIso) : null;
    const statusLabel = l.status === 'active' ? '진행중' : (l.status === 'renewed' ? '갱신완료' : '종료');
    const statusCls = l.status === 'active' ? 'active' : (l.status === 'renewed' ? 'renewed' : 'ended');
    const contractBizPill = lBiz === 'general'
      ? '<span class="lease-biz-pill general">일반과세(VAT)</span>'
      : (lBiz === 'simplified' ? '<span class="lease-biz-pill simp">간이과세</span>' : '<span class="lease-biz-pill none">비사업자</span>');
    const dDayBadge = (l.status === 'active' && dDay !== null)
      ? (dDay < 0 ? `<span class="lease-dday-pill overdue">만기경과 D+${Math.abs(dDay)}</span>`
        : (dDay <= 180 ? `<span class="lease-dday-pill warn">갱신통지 구간 · D-${dDay}</span>` : `<span class="lease-dday-pill">만기 D-${dDay}</span>`))
      : '';
    const lTiming = l.payTiming === 'postpaid' ? '후불' : '선불';
    const rentDesc = l.leaseType === '전세'
      ? `전세 보증금 ${fmtNum(l.deposit)}원 (전환율 ${Number(l.conversionRate || 0).toFixed(2)}%)`
      : (l.rentCycle === 'lump_sum'
        ? `일시정산(${lTiming}) ${fmtNum(bill.totalRent)}원${bill.vat > 0 ? ` (VAT ${fmtNum(bill.vat)}원)` : ''}${l.deposit > 0 ? ` · 보증금 ${fmtNum(l.deposit)}원` : ''}`
        : `보증금 ${fmtNum(l.deposit)}원 / 월 ${fmtNum(bill.totalRent)}원${bill.vat > 0 ? ` (공급 ${fmtCompact(bill.supply)}+VAT ${fmtCompact(bill.vat)})` : ''}${bill.mgmt > 0 ? ` + 관리비 ${fmtCompact(bill.mgmt)}` : ''} · 매월 ${l.payDay || Number((l.startDate || '').slice(8, 10)) || 1}일 (${lTiming})`);
    const feeParts = [];
    if (Number(l.brokerageFee) > 0) feeParts.push(`중개 ${fmtNum(l.brokerageFee)}원`);
    if (Number(l.platformFee) > 0) feeParts.push(`플랫폼 ${fmtNum(l.platformFee)}원`);
    if (Number(l.otherFee) > 0) feeParts.push(`기타 ${fmtNum(l.otherFee)}원`);
    const feeLine = stats.totalFees > 0
      ? `<div class="lease-card-meta">계약비용 <strong>${fmtNum(stats.totalFees)}원</strong> (${feeParts.join(' · ')}) · ${stats.feeRecorded ? '<span style="color:var(--col-teal); font-weight:700;">지출 반영됨</span>' : `<button type="button" class="btn-mini" data-lease-fee-exp="${l.id}" style="padding:1px 6px; font-size:10px;">지출로 반영</button>`}</div>`
      : '';
    return `
      <div class="lease-card ${statusCls}">
        <div class="lease-card-head">
          <div class="lease-card-title">
            <span class="lease-status-pill ${statusCls}">${statusLabel}</span>
            <span class="lease-type-pill">${esc(l.leaseType || '임대')}</span>
            ${contractBizPill}
            <strong>${esc(l.tenantName || '임차인 미기재')}</strong>
            ${l.platform ? `<span class="cat-mgr-count">${esc(l.platform)}</span>` : ''}
            ${l.renewalType && l.renewalType !== '신규' ? `<span class="cat-mgr-count">${esc(l.renewalType)}</span>` : ''}
            ${dDayBadge}
          </div>
          <div class="lease-card-btns">
            ${l.status === 'active' ? `<button type="button" class="btn-mini accent" data-lease-renew="${l.id}">재계약</button>` : ''}
            ${l.status === 'active' ? `<button type="button" class="btn-mini" data-lease-end="${l.id}">퇴거·종료</button>` : ''}
            <button type="button" class="btn-mini" data-lease-edit="${l.id}">수정</button>
            <button type="button" class="btn-mini" style="color:var(--col-expense);" data-lease-del="${l.id}">삭제</button>
          </div>
        </div>
        <div class="lease-card-meta">기간 <strong>${l.startDate || '-'} ~ ${l.endDate || '-'}</strong>${l.depositReturnDate ? ` (보증금 반환 ${l.depositReturnDate})` : ''} · 입금 ${esc(l.depositBank || '현금')} ${esc(l.depositAcct || '현금')}</div>
        <div class="lease-card-meta">${rentDesc}</div>
        ${feeLine}
        <div class="lease-card-stats">
          <span>누적 수납 <strong>${fmtNum(stats.collectedGross)}원</strong> (${stats.collectedCount}회)</span>
          ${stats.collectedVat > 0 ? `<span>부가세 예수금 <strong style="color:var(--col-debt);">${fmtNum(stats.collectedVat)}원</strong></span>` : ''}
          <span>계약 순수익 <strong style="color:${stats.netCashProfit >= 0 ? 'var(--col-income)' : 'var(--col-expense)'};">${fmtNum(stats.netCashProfit)}원</strong></span>
        </div>
        ${l.memo ? `<div class="lease-card-memo">${esc(l.memo)}</div>` : ''}
      </div>
    `;
  }).join('') : `<div style="padding:12px 8px; text-align:center; font-size:12px; color:var(--text-muted);">등록된 임대차 계약이 없습니다. 아래 [+ 신규 임대계약]으로 등록해 보세요.</div>`;

  // Form editor state (null = collapsed, or { mode: 'new'|'edit'|'renew', lease })
  let formHtml = '';
  if (editorState) {
    const f = editorState.lease || {};
    const isRenew = editorState.mode === 'renew';
    const isEdit = editorState.mode === 'edit';
    const formTitle = isRenew ? '재계약 (갱신) 등록' : (isEdit ? '임대차 계약 수정' : '신규 임대차 계약 등록');
    const curLType = f.leaseType || '월세';
    const curCycle = f.rentCycle || (curLType === '단기임대' ? 'lump_sum' : 'monthly');
    const curPayTiming = f.payTiming === 'postpaid' ? 'postpaid' : 'prepaid';
    const defStartDate = f.startDate || todayIso;
    const defEndDate = f.endDate || (typeof addDaysToIso === 'function' && typeof addMonthsToIso === 'function'
      ? addDaysToIso(addMonthsToIso(defStartDate, 12), -1)
      : (typeof getOneYearLaterISO === 'function' ? getOneYearLaterISO(defStartDate) : todayIso));
    const defPayDay = Number(f.payDay) || Number(defStartDate.slice(8, 10)) || 1;
    const curContractBiz = isEdit ? resolveLeaseBizTaxType(f, propBizType) : ((f.bizTaxType !== undefined && f.bizTaxType !== '') ? f.bizTaxType : propBizType);
    const curContractVatAllowed = curContractBiz === 'general' || curContractBiz === 'simplified';
    const curVat = curContractVatAllowed ? (f.vatMode || (curContractBiz === 'general' ? 'excluded' : 'none')) : 'none';
    const curAcctVal = `${f.depositBank || '현금'}|${f.depositAcct || '현금'}`;
    if (!acctOptions.some(o => o.val === curAcctVal)) {
      acctOptions.push({ val: curAcctVal, label: `${f.depositBank || '현금'} · ${f.depositAcct || '현금'}` });
    }
    const defConv = f.conversionRate !== undefined ? Number(f.conversionRate) : (Number(state.rentConversionRate) || 6);
    const curUser = f.user || (state.users && state.users[0] && state.users[0].name) || '본인';
    const userOpts = (state.users || [{ name: '본인' }]).map(u => `<option value="${esc(u.name)}" ${curUser === u.name ? 'selected' : ''}>${esc(u.name)}</option>`).join('');

    formHtml = `
      <div class="lease-form-box" id="leaseFormBox">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
          <strong style="font-size:12.5px; color:var(--col-asset);">${typeof UI_ICON_EDIT_SVG !== 'undefined' ? UI_ICON_EDIT_SVG : ''} ${formTitle}</strong>
          <button type="button" class="btn-mini" id="leaseFormCancelTopBtn">취소</button>
        </div>
        ${isRenew ? `<div style="font-size:11px; color:var(--col-teal); font-weight:700; margin-bottom:7px;">직전 계약은 '갱신완료' 처리되고 기존 보증금은 새 계약으로 자동 승계됩니다.</div>` : ''}
        <div class="lease-form-grid">
          <div class="field">
            <label>계약 방식</label>
            <select id="lfLeaseType">
              <option value="전세" ${curLType === '전세' ? 'selected' : ''}>전세</option>
              <option value="반전세" ${curLType === '반전세' ? 'selected' : ''}>반전세</option>
              <option value="월세" ${curLType === '월세' ? 'selected' : ''}>월세</option>
              <option value="단기임대" ${curLType === '단기임대' ? 'selected' : ''}>단기임대 (에어비앤비·33m2 등)</option>
            </select>
          </div>
          <div class="field">
            <label>갱신 구분</label>
            <select id="lfRenewalType">
              <option value="신규" ${(f.renewalType || '신규') === '신규' ? 'selected' : ''}>신규 계약</option>
              <option value="합의갱신" ${f.renewalType === '합의갱신' ? 'selected' : ''}>합의 갱신</option>
              <option value="갱신요구권" ${f.renewalType === '갱신요구권' ? 'selected' : ''}>계약갱신요구권</option>
              <option value="묵시적갱신" ${f.renewalType === '묵시적갱신' ? 'selected' : ''}>묵시적 갱신</option>
            </select>
          </div>
          <div class="field">
            <label>임차인 / 게스트명</label>
            <input type="text" id="lfTenantName" value="${esc(f.tenantName || '')}" placeholder="예: 홍길동" />
          </div>
          <div class="field" id="lfPlatformWrap" style="${curLType === '단기임대' ? '' : 'display:none;'}">
            <label>플랫폼 (단기임대)</label>
            <input type="text" id="lfPlatform" value="${esc(f.platform || '')}" placeholder="예: 에어비앤비, 33m2, 리브애니웨어" />
          </div>
          <div class="field">
            <label>계약 시작일</label>
            <input type="date" id="lfStartDate" value="${esc(defStartDate)}" />
          </div>
          <div class="field">
            <label>계약 만기일</label>
            <input type="date" id="lfEndDate" value="${esc(defEndDate)}" />
          </div>
          <div class="field">
            <label>보증금 (원 · 부채 자동연동)</label>
            <input type="text" inputmode="numeric" id="lfDeposit" value="${Number(f.deposit) > 0 ? fmtNum(f.deposit) : ''}" placeholder="0" style="text-align:right;" />
          </div>
          <div class="field">
            <label>전월세전환율 (연 %)</label>
            <input type="text" inputmode="decimal" id="lfConvRate" value="${defConv}" style="text-align:right;" />
          </div>
          <div class="field" id="lfCycleWrap" style="${curLType === '전세' ? 'display:none;' : ''}">
            <label>정산 주기</label>
            <select id="lfRentCycle">
              <option value="monthly" ${curCycle === 'monthly' ? 'selected' : ''}>매월 정기 수납</option>
              <option value="lump_sum" ${curCycle === 'lump_sum' ? 'selected' : ''}>계약 1회 일시정산 (단기)</option>
            </select>
          </div>
          <div class="field" id="lfRentWrap" style="${curLType === '전세' ? 'display:none;' : ''}">
            <label id="lfRentLabel">${curCycle === 'lump_sum' ? '임대료 총액 (원)' : '월세 (원)'}</label>
            <input type="text" inputmode="numeric" id="lfMonthlyRent" value="${Number(f.monthlyRent) > 0 ? fmtNum(f.monthlyRent) : ''}" placeholder="0" style="text-align:right;" />
          </div>
          <div class="field">
            <label>계약 당시 과세 구분</label>
            <select id="lfBizTaxType">
              <option value="none" ${curContractBiz === 'none' ? 'selected' : ''}>비사업자 · 면세 (일반임대)</option>
              <option value="general" ${curContractBiz === 'general' ? 'selected' : ''}>일반과세자 (VAT 10%)</option>
              <option value="simplified" ${curContractBiz === 'simplified' ? 'selected' : ''}>간이과세자</option>
            </select>
          </div>
          <div class="field" id="lfVatWrap" style="${(curContractVatAllowed && curLType !== '전세') ? '' : 'display:none;'}">
            <label>부가세 청구 방식</label>
            <select id="lfVatMode">
              <option value="excluded" ${curVat === 'excluded' ? 'selected' : ''}>부가세 별도 (+10% 청구)</option>
              <option value="included" ${curVat === 'included' ? 'selected' : ''}>부가세 포함 (역산 분리)</option>
              <option value="none" ${curVat === 'none' ? 'selected' : ''}>부가세 미적용</option>
            </select>
          </div>
          <div class="field" id="lfTimingWrap" style="${curLType === '전세' ? 'display:none;' : ''}">
            <label>납입 방식</label>
            <select id="lfPayTiming">
              <option value="prepaid" ${curPayTiming === 'prepaid' ? 'selected' : ''}>선불 (계약 시작일 기준 · 기본)</option>
              <option value="postpaid" ${curPayTiming === 'postpaid' ? 'selected' : ''}>후불 (1개월 이용 후 납입)</option>
            </select>
          </div>
          <div class="field" id="lfPayDayWrap" style="${(curLType === '전세' || curCycle === 'lump_sum') ? 'display:none;' : ''}">
            <label>매월 납입일 (1~31)</label>
            <input type="number" min="1" max="31" id="lfPayDay" value="${defPayDay}" style="text-align:right;" />
          </div>
          <div class="field" id="lfMgmtWrap" style="${curLType === '전세' ? 'display:none;' : ''}">
            <label>고정 관리비 정산 (원 · 선택)</label>
            <input type="text" inputmode="numeric" id="lfFixedMgmt" value="${Number(f.fixedMgmtFee) > 0 ? fmtNum(f.fixedMgmtFee) : ''}" placeholder="0" style="text-align:right;" />
          </div>
          <div class="field">
            <label>입금 계좌 (수납확인 시 반영)</label>
            <select id="lfDepositAcct">
              ${acctOptions.map(o => `<option value="${esc(o.val)}" ${o.val === curAcctVal ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label>사용자</label>
            <select id="lfUser">${userOpts}</select>
          </div>
        </div>

        <div class="lease-fee-fieldset">
          <div style="font-size:11px; font-weight:800; color:var(--text-sub); margin-bottom:6px;">■ 계약 기준 부대비용 · 수수료 (원 · 선택)</div>
          <div class="lease-form-grid cols-3">
            <div class="field">
              <label>중개보수 (복비)</label>
              <input type="text" inputmode="numeric" id="lfBrokerageFee" value="${Number(f.brokerageFee) > 0 ? fmtNum(f.brokerageFee) : ''}" placeholder="0" style="text-align:right;" />
            </div>
            <div class="field">
              <label>플랫폼 수수료</label>
              <input type="text" inputmode="numeric" id="lfPlatformFee" value="${Number(f.platformFee) > 0 ? fmtNum(f.platformFee) : ''}" placeholder="0" style="text-align:right;" />
            </div>
            <div class="field">
              <label>청소·수선·기타비용</label>
              <input type="text" inputmode="numeric" id="lfOtherFee" value="${Number(f.otherFee) > 0 ? fmtNum(f.otherFee) : ''}" placeholder="0" style="text-align:right;" />
            </div>
          </div>
        </div>

        <div class="field" style="margin-top:7px;">
          <label>특약 · 메모 (선택)</label>
          <input type="text" id="lfMemo" value="${esc(f.memo || '')}" placeholder="예: 5% 인상 합의, 퇴실청소비 별도, 원상복구 특약 등" />
        </div>
        <div id="lfVatPreview" style="margin-top:6px; font-size:11px; color:var(--col-teal); font-weight:700;"></div>
        <div style="display:flex; justify-content:flex-end; gap:6px; margin-top:9px;">
          <button type="button" class="btn-outline" id="leaseFormCancelBtn" style="padding:6px 12px; font-size:12px;">취소</button>
          <button type="button" class="btn-primary" id="leaseFormSaveBtn" style="padding:6px 14px; font-size:12px; background:var(--col-asset); border-color:var(--col-asset);">${isEdit ? '계약 수정 저장' : (isRenew ? '재계약 저장' : '임대계약 저장')}</button>
        </div>
      </div>
    `;
  }

  slot.innerHTML = `
    <div id="inlineLeaseMgrBox" class="cat-editor-box" style="border-left:4px solid var(--col-asset); margin-bottom:11px;">
      <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:8px; flex-wrap:wrap;">
        <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
          <strong style="font-size:13px; color:var(--text);">📋 '${esc(propName)}' 임대차 계약관리</strong>
          <span class="lease-biz-pill ${propBizType === 'general' ? 'general' : (propBizType === 'simplified' ? 'simp' : 'none')}">현재 ${getBizTaxLabel(propBizType)}</span>
        </div>
        <div style="display:flex; gap:5px; flex-wrap:wrap;">
          ${legacyDepDebts.length ? `<button type="button" class="btn-mini" id="leaseImportLegacyBtn">기존 보증금 가져오기(${legacyDepDebts.length})</button>` : ''}
          <button type="button" class="btn-mini accent" id="leaseOpenNewFormBtn">+ 신규 임대계약</button>
          <button type="button" class="btn-mini" id="leaseMgrCloseBtn">닫기</button>
        </div>
      </div>
      ${(it.bizClosedDate || Number(it.vatClawbackAmt) > 0 || it.bizHistoryNote) ? `
        <div class="lease-transition-banner">
          <span>📌 사업자 전환 이력:${it.bizClosedDate ? ` 폐업·전환일 <strong>${esc(it.bizClosedDate)}</strong>` : ''}${Number(it.vatClawbackAmt) > 0 ? ` · 부가세 환입 <strong>${fmtNum(it.vatClawbackAmt)}원</strong>` : ''}${it.bizHistoryNote ? ` · ${esc(it.bizHistoryNote)}` : ''}</span>
        </div>
      ` : ''}
      <div style="font-size:11px; color:var(--text-muted); margin-bottom:8px;">계약마다 <strong>계약 당시 과세 구분(사업자·부가세 / 일반임대)</strong>을 독립 저장하므로, 중도 폐업·전환 시에도 과거 계약과 현재 계약이 정확히 분리 관리됩니다.</div>
      ${formHtml}
      ${schedHtml}
      <div class="lease-cards-wrap">${leaseCardsHtml}</div>
    </div>
  `;

  // Bind close & new form
  slot.querySelector('#leaseMgrCloseBtn').addEventListener('click', () => { slot.innerHTML = ''; });
  slot.querySelector('#leaseOpenNewFormBtn').addEventListener('click', () => {
    openInlineLeaseManager(container, reGroup, itemIdx, {
      mode: 'new',
      lease: {
        leaseType: Number(it.monthlyRent) > 0 ? '월세' : '전세',
        deposit: Number(it.deposit) || 0,
        monthlyRent: Number(it.monthlyRent) || 0,
        bizTaxType: propBizType,
        vatMode: propBizType === 'general' ? 'excluded' : 'none',
        conversionRate: Number(state.rentConversionRate) || 6
      }
    });
  });

  // Import legacy manual 보증금 debt into a draft lease contract
  const impBtn = slot.querySelector('#leaseImportLegacyBtn');
  if (impBtn && legacyDepDebts.length) {
    impBtn.addEventListener('click', () => {
      const ld = legacyDepDebts[0];
      openInlineLeaseManager(container, reGroup, itemIdx, {
        mode: 'new',
        legacyDebtId: ld.id,
        lease: {
          leaseType: Number(it.monthlyRent) > 0 ? '반전세' : '전세',
          tenantName: ld.creditor || '',
          startDate: ld.startDate || todayIso,
          endDate: ld.endDate || todayIso,
          deposit: Number(ld.amount) || 0,
          conversionRate: Number(ld.rate) || Number(state.rentConversionRate) || 6,
          monthlyRent: Number(it.monthlyRent) || 0,
          depositBank: ld.bank || '현금',
          depositAcct: ld.account || '현금',
          user: ld.debtor || '본인',
          memo: ld.memo || ''
        }
      });
      showToast('기존 보증금 부채 내역을 계약 양식에 불러왔습니다. 확인 후 저장하면 자동 연동됩니다.');
    });
  }

  // Bind schedule confirm / undo buttons
  slot.querySelectorAll('[data-lease-confirm]').forEach(btn => {
    btn.addEventListener('click', () => {
      const res = confirmLeaseRentCollection(btn.dataset.leaseConfirm, btn.dataset.leaseKey);
      if (res && res.ok) {
        renderAssetDetailModal();
        renderAll();
        openInlineLeaseManager(container, reGroup, itemIdx);
        showToast(`수납 ${fmtNum(res.totalCollect)}원이 사업소득에 반영되었습니다.${res.vat > 0 ? ` (VAT ${fmtNum(res.vat)}원)` : ''}`);
      } else {
        showToast((res && res.error) || '수납 처리 실패');
      }
    });
  });
  slot.querySelectorAll('[data-lease-undo]').forEach(btn => {
    btn.addEventListener('click', () => {
      if (!confirm('해당 회차의 수납 확인(수입 기록)을 취소하시겠습니까?')) return;
      if (undoLeaseRentCollection(btn.dataset.leaseUndo, btn.dataset.leaseKey)) {
        renderAssetDetailModal();
        renderAll();
        openInlineLeaseManager(container, reGroup, itemIdx);
        showToast('수납 확인이 취소되었습니다.');
      }
    });
  });

  // Bind contract fee -> expense button
  slot.querySelectorAll('[data-lease-fee-exp]').forEach(btn => {
    btn.addEventListener('click', () => {
      if (!confirm('이 계약의 수수료·부대비용을 지출 내역(세금/납부 › 수수료)에 반영하시겠습니까?')) return;
      const res = recordLeaseFeeAsExpense(btn.dataset.leaseFeeExp);
      if (res && res.ok) {
        renderAssetDetailModal();
        renderAll();
        openInlineLeaseManager(container, reGroup, itemIdx);
        showToast(`계약 비용 ${fmtNum(res.amount)}원이 지출에 반영되었습니다.`);
      } else {
        showToast((res && res.error) || '지출 반영 실패');
      }
    });
  });

  // Bind card actions: renew, end, edit, delete
  slot.querySelectorAll('[data-lease-renew]').forEach(btn => {
    btn.addEventListener('click', () => {
      const prev = (state.leaseContracts || []).find(l => l && l.id === btn.dataset.leaseRenew);
      if (!prev) return;
      let nextStart = prev.endDate || todayIso;
      if (prev.startDate && prev.endDate && typeof addDaysToIso === 'function') {
        const prevStartDay = Number(prev.startDate.slice(8, 10));
        const prevEndDay = Number(prev.endDate.slice(8, 10));
        // If previous contract ended on day-before (e.g. 3/13 ~ 3/12), start renewed contract on next day (3/13)
        if (prevEndDay !== prevStartDay) {
          nextStart = addDaysToIso(prev.endDate, 1);
        }
      }
      const nextEnd = (typeof addDaysToIso === 'function' && typeof addMonthsToIso === 'function')
        ? addDaysToIso(addMonthsToIso(nextStart, 24), -1)
        : nextStart;
      openInlineLeaseManager(container, reGroup, itemIdx, {
        mode: 'renew',
        parentId: prev.id,
        lease: {
          ...prev,
          id: '',
          status: 'active',
          renewalType: '합의갱신',
          startDate: nextStart,
          endDate: nextEnd,
          depositReturnDate: '',
          bizTaxType: propBizType,
          vatMode: propBizType === 'general' ? (prev.vatMode && prev.vatMode !== 'none' ? prev.vatMode : 'excluded') : 'none',
          brokerageFee: 0,
          platformFee: 0,
          otherFee: 0,
          memo: prev.memo ? `${prev.memo} (갱신)` : '재계약'
        }
      });
    });
  });

  slot.querySelectorAll('[data-lease-end]').forEach(btn => {
    btn.addEventListener('click', () => {
      const target = (state.leaseContracts || []).find(l => l && l.id === btn.dataset.leaseEnd);
      if (!target) return;
      const retDt = prompt(`'${target.tenantName || propName}' 계약의 퇴거·보증금 반환일을 입력하세요 (YYYY-MM-DD):`, target.endDate || todayIso);
      if (!retDt || !/^\d{4}-\d{2}-\d{2}$/.test(retDt.trim())) {
        if (retDt !== null) showToast('YYYY-MM-DD 형식으로 입력하세요.');
        return;
      }
      target.status = 'ended';
      target.depositReturnDate = retDt.trim();
      syncLeaseDepositDebt(target);
      recomputeAllDerivedLedgers();
      saveState();
      renderAssetDetailModal();
      renderAll();
      openInlineLeaseManager(container, reGroup, itemIdx);
      showToast(`계약 종료(${retDt.trim()}) 및 보증금 반환이 반영되었습니다.`);
    });
  });

  slot.querySelectorAll('[data-lease-edit]').forEach(btn => {
    btn.addEventListener('click', () => {
      const target = (state.leaseContracts || []).find(l => l && l.id === btn.dataset.leaseEdit);
      if (!target) return;
      openInlineLeaseManager(container, reGroup, itemIdx, { mode: 'edit', lease: { ...target } });
    });
  });

  slot.querySelectorAll('[data-lease-del]').forEach(btn => {
    btn.addEventListener('click', () => {
      const target = (state.leaseContracts || []).find(l => l && l.id === btn.dataset.leaseDel);
      if (!target) return;
      if (!confirm(`'${target.tenantName || target.leaseType}' 계약을 삭제하시겠습니까?
(연동된 임대보증금 부채도 함께 삭제되며, 이미 수납 확인된 수입 기록은 보존됩니다.)`)) return;
      state.leaseContracts = (state.leaseContracts || []).filter(l => l && l.id !== target.id);
      state.debtTransactions = (state.debtTransactions || []).filter(t => !(t && t.sourceLeaseId === target.id));
      recomputeAllDerivedLedgers();
      saveState();
      renderAssetDetailModal();
      renderAll();
      openInlineLeaseManager(container, reGroup, itemIdx);
      showToast('임대차 계약이 삭제되었습니다.');
    });
  });

  // Bind form interactions if form is open
  if (editorState) {
    const typeSel = slot.querySelector('#lfLeaseType');
    const cycleSel = slot.querySelector('#lfRentCycle');
    const timingSel = slot.querySelector('#lfPayTiming');
    const startInp = slot.querySelector('#lfStartDate');
    const endInp = slot.querySelector('#lfEndDate');
    const payDayInp = slot.querySelector('#lfPayDay');
    const bizTaxSel = slot.querySelector('#lfBizTaxType');
    const vatSel = slot.querySelector('#lfVatMode');
    const depInp = slot.querySelector('#lfDeposit');
    const rentInp = slot.querySelector('#lfMonthlyRent');
    const mgmtInp = slot.querySelector('#lfFixedMgmt');
    const brkInp = slot.querySelector('#lfBrokerageFee');
    const pltInp = slot.querySelector('#lfPlatformFee');
    const othInp = slot.querySelector('#lfOtherFee');
    let payDayManuallyEdited = editorState.mode === 'edit';

    [depInp, rentInp, mgmtInp, brkInp, pltInp, othInp].forEach(inp => {
      if (!inp) return;
      inp.addEventListener('input', () => {
        const fmt = formatCommaInputStr(inp.value, false);
        if (inp.value !== fmt) inp.value = fmt;
        updateLeaseFormPreview();
      });
    });

    if (payDayInp) {
      payDayInp.addEventListener('input', () => {
        payDayManuallyEdited = true;
        updateLeaseFormPreview();
      });
    }
    if (startInp) {
      startInp.addEventListener('change', () => {
        const sd = (startInp.value || '').trim();
        if (sd && !payDayManuallyEdited && payDayInp) {
          const dayNum = Number(sd.slice(8, 10));
          if (dayNum >= 1 && dayNum <= 31) payDayInp.value = dayNum;
        }
        updateLeaseFormPreview();
      });
    }
    if (endInp) endInp.addEventListener('change', updateLeaseFormPreview);

    const syncLeaseFormVis = () => {
      const lt = typeSel.value;
      const cy = cycleSel.value;
      const cBiz = bizTaxSel ? bizTaxSel.value : 'none';
      const cVatAllowed = cBiz === 'general' || cBiz === 'simplified';
      const isJeonse = lt === '전세';
      slot.querySelector('#lfPlatformWrap').style.display = lt === '단기임대' ? '' : 'none';
      slot.querySelector('#lfCycleWrap').style.display = isJeonse ? 'none' : '';
      slot.querySelector('#lfRentWrap').style.display = isJeonse ? 'none' : '';
      slot.querySelector('#lfVatWrap').style.display = (cVatAllowed && !isJeonse) ? '' : 'none';
      const tWrap = slot.querySelector('#lfTimingWrap');
      if (tWrap) tWrap.style.display = isJeonse ? 'none' : '';
      slot.querySelector('#lfPayDayWrap').style.display = (isJeonse || cy === 'lump_sum') ? 'none' : '';
      slot.querySelector('#lfMgmtWrap').style.display = isJeonse ? 'none' : '';
      slot.querySelector('#lfRentLabel').textContent = cy === 'lump_sum' ? '임대료 총액 (원)' : '월세 (원)';
      updateLeaseFormPreview();
    };

    const updateLeaseFormPreview = () => {
      const prevEl = slot.querySelector('#lfVatPreview');
      if (!prevEl) return;
      const cBiz = bizTaxSel ? bizTaxSel.value : 'none';
      const isJeonse = typeSel.value === '전세';
      const curTiming = timingSel ? timingSel.value : 'prepaid';
      const draftLease = {
        id: '__preview__',
        propertyName: propName,
        leaseType: typeSel.value,
        startDate: (startInp && startInp.value) || '',
        endDate: (endInp && endInp.value) || '',
        rentCycle: isJeonse ? 'monthly' : (cycleSel.value || 'monthly'),
        payTiming: curTiming,
        payDay: Math.max(1, Math.min(31, Number(payDayInp && payDayInp.value) || 1)),
        bizTaxType: cBiz,
        monthlyRent: isJeonse ? 0 : (parseNum(rentInp.value) || 0),
        fixedMgmtFee: isJeonse ? 0 : (parseNum(mgmtInp.value) || 0),
        vatMode: vatSel ? vatSel.value : 'none'
      };
      const bill = calcLeaseBillingAmounts(draftLease, cBiz);
      const fees = (parseNum(brkInp.value) || 0) + (parseNum(pltInp.value) || 0) + (parseNum(othInp.value) || 0);
      const parts = [];
      if (bill.totalCollect > 0) {
        const sched = getLeaseScheduleItems(draftLease, '9999-12');
        const tLbl = curTiming === 'postpaid' ? '후불' : '선불';
        if (sched.length) {
          const firstDt = sched[0].dueDate;
          const lastDt = sched[sched.length - 1].dueDate;
          parts.push(`${tLbl} 총 ${sched.length}회 (${firstDt}${sched.length > 1 ? ` ~ ${lastDt}` : ''})`);
        }
        parts.push(`회당 수납액 ${fmtNum(bill.totalCollect)}원${bill.vat > 0 ? ` (공급 ${fmtNum(bill.supply)} + 부가세 ${fmtNum(bill.vat)})` : ''}`);
      }
      if (fees > 0) parts.push(`계약 부대비용 합계 ${fmtNum(fees)}원`);
      prevEl.textContent = parts.join(' · ');
    };

    typeSel.addEventListener('change', () => {
      if (typeSel.value === '단기임대') cycleSel.value = 'lump_sum';
      else cycleSel.value = 'monthly';
      syncLeaseFormVis();
    });
    cycleSel.addEventListener('change', syncLeaseFormVis);
    if (timingSel) timingSel.addEventListener('change', updateLeaseFormPreview);
    if (bizTaxSel) {
      bizTaxSel.addEventListener('change', () => {
        if (vatSel) {
          if (bizTaxSel.value === 'general' && vatSel.value === 'none') vatSel.value = 'excluded';
          else if (bizTaxSel.value === 'none') vatSel.value = 'none';
        }
        syncLeaseFormVis();
      });
    }
    if (vatSel) vatSel.addEventListener('change', updateLeaseFormPreview);
    syncLeaseFormVis();

    const cancelForm = () => openInlineLeaseManager(container, reGroup, itemIdx, null);
    slot.querySelector('#leaseFormCancelBtn').addEventListener('click', cancelForm);
    slot.querySelector('#leaseFormCancelTopBtn').addEventListener('click', cancelForm);

    slot.querySelector('#leaseFormSaveBtn').addEventListener('click', () => {
      const startDate = (slot.querySelector('#lfStartDate').value || '').trim();
      const endDate = (slot.querySelector('#lfEndDate').value || '').trim();
      if (!startDate || !endDate) { showToast('계약 시작일과 만기일을 입력하세요.'); return; }
      if (endDate < startDate) { showToast('계약 만기일은 시작일 이후여야 합니다.'); return; }

      const lt = typeSel.value;
      const isJeonse = lt === '전세';
      const depAmt = parseNum(depInp.value) || 0;
      const rentAmt = isJeonse ? 0 : (parseNum(rentInp.value) || 0);
      if (depAmt <= 0 && rentAmt <= 0) { showToast('보증금 또는 월세(임대료) 중 하나 이상 입력하세요.'); return; }

      const [depBank, depAcct] = (slot.querySelector('#lfDepositAcct').value || '현금|현금').split('|');
      const convRate = Number(parseNum(slot.querySelector('#lfConvRate').value)) || 0;
      const isEdit = editorState.mode === 'edit' && editorState.lease && editorState.lease.id;

      const leaseObj = {
        id: isEdit ? editorState.lease.id : `lease_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        propertyName: propName,
        leaseType: lt,
        status: isEdit ? (editorState.lease.status || 'active') : 'active',
        user: (slot.querySelector('#lfUser').value || '본인'),
        tenantName: (slot.querySelector('#lfTenantName').value || '').trim(),
        platform: lt === '단기임대' ? (slot.querySelector('#lfPlatform').value || '').trim() : '',
        startDate,
        endDate,
        depositReturnDate: isEdit ? (editorState.lease.depositReturnDate || '') : '',
        deposit: depAmt,
        conversionRate: convRate,
        rentCycle: isJeonse ? 'monthly' : (cycleSel.value || 'monthly'),
        payTiming: (timingSel && timingSel.value === 'postpaid') ? 'postpaid' : 'prepaid',
        monthlyRent: rentAmt,
        bizTaxType: bizTaxSel ? bizTaxSel.value : propBizType,
        vatMode: ((bizTaxSel ? (bizTaxSel.value === 'general' || bizTaxSel.value === 'simplified') : false) && !isJeonse && vatSel) ? vatSel.value : 'none',
        fixedMgmtFee: isJeonse ? 0 : (parseNum(mgmtInp.value) || 0),
        payDay: Math.max(1, Math.min(31, Number(slot.querySelector('#lfPayDay').value) || Number(startDate.slice(8, 10)) || 1)),
        depositBank: depBank || '현금',
        depositAcct: depAcct || '현금',
        renewalType: slot.querySelector('#lfRenewalType').value || '신규',
        parentContractId: editorState.parentId || (isEdit ? (editorState.lease.parentContractId || '') : ''),
        brokerageFee: parseNum(brkInp.value) || 0,
        platformFee: parseNum(pltInp.value) || 0,
        otherFee: parseNum(othInp.value) || 0,
        memo: (slot.querySelector('#lfMemo').value || '').trim(),
        createdAt: isEdit ? (editorState.lease.createdAt || Date.now()) : Date.now()
      };

      if (!Array.isArray(state.leaseContracts)) state.leaseContracts = [];

      // If renewing, close previous contract and handover deposit
      if (editorState.mode === 'renew' && editorState.parentId) {
        const prev = state.leaseContracts.find(l => l && l.id === editorState.parentId);
        if (prev) {
          prev.status = 'renewed';
          prev.depositReturnDate = startDate;
          syncLeaseDepositDebt(prev);
        }
      }

      // If imported from legacy manual 보증금 debt, replace it cleanly so there is no duplicate deposit
      if (editorState.legacyDebtId) {
        state.debtTransactions = (state.debtTransactions || []).filter(t => t && t.id !== editorState.legacyDebtId);
      }

      if (isEdit) {
        const idx = state.leaseContracts.findIndex(l => l && l.id === leaseObj.id);
        if (idx >= 0) state.leaseContracts[idx] = leaseObj;
        else state.leaseContracts.push(leaseObj);
      } else {
        state.leaseContracts.push(leaseObj);
      }

      syncLeaseDepositDebt(leaseObj);
      recomputeAllDerivedLedgers();
      saveState();
      renderAssetDetailModal();
      renderAll();
      openInlineLeaseManager(container, reGroup, itemIdx, null);
      showToast(isEdit ? '임대차 계약이 수정되었습니다.' : (editorState.mode === 'renew' ? '재계약이 등록되고 보증금이 승계되었습니다.' : '임대차 계약이 등록되었습니다.'));
    });
  }
}

/* ================= NATIONAL PENSION (국민연금) CARD, BASE & VOLUNTARY EDITOR (v37.50) ================= */
function buildNationalPensionCardHtml(penGroup) {
  const meta = (penGroup && penGroup.nationalPensionMeta) || {
    baseAmt: 0, baseAsOf: '', baseMemo: '',
    payrollTotal: 0, payrollCount: 0,
    voluntaryTotal: 0, voluntaryCount: 0,
    records: []
  };
  const total = Number(penGroup && penGroup.nationalPensionTotal) || 0;
  const recs = Array.isArray(meta.records) ? meta.records.slice().reverse() : [];
  const payrollCount = meta.payrollCount !== undefined ? meta.payrollCount : recs.filter(r => r.source !== 'voluntary').length;
  const voluntaryCount = meta.voluntaryCount !== undefined ? meta.voluntaryCount : recs.filter(r => r.source === 'voluntary').length;
  const voluntaryTotal = Number(meta.voluntaryTotal) || 0;
  const stateKey = 'ast_pen|국민연금공단|국민연금';
  const isExpanded = expandedAcctKeys.has(stateKey);
  const npsCurY = Number(state.currentYear) || new Date().getFullYear();
  const npsYStartIso = `${npsCurY}-01-01`;
  const npsCutoffIso = typeof getActiveCutoffDateISO === 'function'
    ? getActiveCutoffDateISO()
    : `${npsCurY}-${pad2(state.currentMonth || 12)}-${pad2(typeof daysInMonth === 'function' ? daysInMonth(npsCurY, state.currentMonth || 12) : 31)}`;
  let npsYtdTotal = 0;
  let npsYtdPayTotal = 0;
  let npsYtdEmp = 0;
  let npsYtdComp = 0;
  let npsYtdPayCnt = 0;
  let npsYtdVolTotal = 0;
  let npsYtdVolCnt = 0;
  (meta.records || []).forEach(r => {
    const rd = String(r.payDate || `${r.payYM || ''}-25`).trim();
    if (!rd || rd < npsYStartIso || rd > npsCutoffIso) return;
    const tAmt = Number(r.totalAmt) || 0;
    npsYtdTotal += tAmt;
    if (r.source === 'voluntary') {
      npsYtdVolTotal += tAmt;
      npsYtdVolCnt += 1;
    } else {
      npsYtdPayTotal += tAmt;
      npsYtdEmp += Number(r.empAmt) || 0;
      npsYtdComp += Number(r.companyAmt) || 0;
      npsYtdPayCnt += 1;
    }
  });
  npsYtdTotal = Math.round(npsYtdTotal);
  npsYtdPayTotal = Math.round(npsYtdPayTotal);
  npsYtdEmp = Math.round(npsYtdEmp);
  npsYtdComp = Math.round(npsYtdComp);
  npsYtdVolTotal = Math.round(npsYtdVolTotal);
  const npsAsOfNote = (meta.baseAsOf && String(meta.baseAsOf).startsWith(`${npsCurY}-`))
    ? ` · 기준일(${meta.baseAsOf}) 이후 급여분`
    : '';
  const npsTipParts = [];
  if (npsYtdPayCnt > 0) npsTipParts.push(`급여 ${npsYtdPayCnt}건(본인 ${fmtNum(npsYtdEmp)}원 + 회사 ${fmtNum(npsYtdComp)}원)`);
  if (npsYtdVolCnt > 0) npsTipParts.push(`임의·추납 ${npsYtdVolCnt}건(${fmtNum(npsYtdVolTotal)}원 · 본인 100%)`);
  const npsYtdTip = `${npsCurY}.01.01 ~ ${npsCutoffIso.replace(/-/g, '.')} 납입액${npsTipParts.length ? ` · ${npsTipParts.join(' / ')}` : ''}${npsAsOfNote}`;

  const rowsHtml = recs.length
    ? recs.map(r => {
        if (r.source === 'voluntary') {
          const kLbl = r.kindLabel || (typeof getNpsVoluntaryKindLabel === 'function' ? getNpsVoluntaryKindLabel(r.kind) : '임의납입');
          const acctNote = (r.payBank && r.payAccount) ? ` · ${r.payBank} ${r.payAccount}` : '';
          const memoNote = r.memo ? ` · ${r.memo}` : '';
          return `
            <tr style="background:color-mix(in srgb, var(--col-teal) 5%, var(--surface));">
              <td style="text-align:left; font-weight:700; color:var(--text-muted);">${escapeHtml(r.payDate)}</td>
              <td style="text-align:left;">
                <span class="cat-mgr-count" style="color:var(--col-teal); border-color:var(--col-teal); margin-right:4px;">${escapeHtml(kLbl)}</span>
                <span>${escapeHtml(r.user)}</span>
                ${(acctNote || memoNote) ? `<span style="font-size:10.5px; color:var(--text-muted);">${escapeHtml(acctNote + memoNote)}</span>` : ''}
                <span style="display:inline-flex; gap:3px; margin-left:6px; vertical-align:middle;">
                  <button type="button" class="btn-mini" data-edit-nps-vol="${escapeHtml(r.id)}" style="padding:1px 6px; font-size:10px;">수정</button>
                  <button type="button" class="btn-mini" data-del-nps-vol="${escapeHtml(r.id)}" style="padding:1px 6px; font-size:10px; color:var(--col-expense); border-color:color-mix(in srgb, var(--col-expense) 40%, var(--border));">삭제</button>
                </span>
              </td>
              <td>${fmtNum(r.empAmt)}원</td>
              <td style="color:var(--text-muted);">0원</td>
              <td class="td-main" style="color:var(--col-teal);">+${fmtNum(r.totalAmt)}원</td>
            </tr>
          `;
        }
        return `
          <tr>
            <td style="text-align:left; font-weight:700; color:var(--text-muted);">${escapeHtml(r.payDate)}</td>
            <td style="text-align:left;">${escapeHtml(r.payYM)} 급여 (${escapeHtml(r.user)})</td>
            <td>${fmtNum(r.empAmt)}원</td>
            <td>${fmtNum(r.companyAmt)}원</td>
            <td class="td-main" style="color:var(--col-income);">+${fmtNum(r.totalAmt)}원</td>
          </tr>
        `;
      }).join('')
    : `<tr><td colspan="5" style="text-align:center; color:var(--text-muted); padding:10px;">적립된 국민연금 내역이 없습니다.</td></tr>`;

  const sumFormulaHtml = `기존 ${fmtCompact(meta.baseAmt)} + 급여 ${fmtCompact(meta.payrollTotal)}${voluntaryTotal > 0 ? ` + 임의 ${fmtCompact(voluntaryTotal)}` : ''} = <strong>${fmtNum(total)}원</strong>`;

  const npsInstKey = 'ast|ast_pen|inst|국민연금공단';
  const isNpsInstExp = typeof isUiPanelExpanded === 'function' ? isUiPanelExpanded(npsInstKey) : expandedAcctKeys.has(npsInstKey);
  return `
    <div class="group-inst-card is-collapsible ${isNpsInstExp ? '' : 'collapsed'}" data-inst-state-key="${npsInstKey}" style="border-color:color-mix(in srgb, var(--col-purple) 45%, var(--border-strong));">
      <div class="group-inst-head" title="클릭하여 국민연금 카드 접기/펼치기">
        <span><span class="inst-collapse-caret">▼</span>■ 국민연금 (공적연금)</span>
        <div class="group-inst-actions">
          <button type="button" class="btn-mini accent" id="openNpsVolEditorBtn" style="background:var(--col-teal); border-color:var(--col-teal); color:#fff;">+ 임의·추납 입력</button>
          <button type="button" class="btn-mini" id="openNpsBaseEditorBtn">기존 적립분 입력/수정</button>
          <span style="color:var(--col-purple);">총 ${fmtNum(total)}원</span>
        </div>
      </div>
      <div class="group-inst-body">
      <div id="npsBaseEditorSlot"></div>
      <div id="npsVolEditorSlot"></div>
      <div class="group-acct-block ${isExpanded ? '' : 'collapsed'}" data-acct-state-key="${stateKey}">
        <div class="group-acct-head" title="클릭하여 월별 적립내역 펼치기/접기">
          <div class="acct-head-left">
            <span class="acct-caret">▼</span>
            <span>국민연금 적립금</span>
            <span class="cat-mgr-count">급여자동 ${payrollCount}건</span>
            ${voluntaryCount > 0 ? `<span class="cat-mgr-count" style="color:var(--col-teal); border-color:var(--col-teal);">임의·추납 ${voluntaryCount}건</span>` : ''}
            <span class="acct-tax-pill" title="${escapeHtml(npsYtdTip)}">공제 제외 · 납입 ${fmtNum(npsYtdTotal)}원</span>
          </div>
          <div class="acct-head-right">
            <span>${sumFormulaHtml}</span>
          </div>
        </div>
        <div class="group-acct-body">
          <div style="padding:6px 11px; font-size:11px; color:var(--text-muted); background:var(--surface-2); border-bottom:1px solid var(--border); display:flex; justify-content:space-between; flex-wrap:wrap; gap:6px;">
            <span>기존 일괄 적립분: <strong style="color:var(--text);">${fmtNum(meta.baseAmt)}원</strong>${meta.baseAsOf ? ` (${escapeHtml(meta.baseAsOf)} 기준)` : ''}${meta.baseMemo ? ` · ${escapeHtml(meta.baseMemo)}` : ''}</span>
            <span>급여 본인×2(회사 50% 합산) · 임의·추납 본인 100%(연말정산 소득공제 자동 반영)</span>
          </div>
          <div class="detail-table-wrap">
            <table class="detail-table" style="min-width:460px;">
              <thead>
                <tr>
                  <th style="text-align:left;">지급일(납입일)</th>
                  <th style="text-align:left;">구분 / 내역</th>
                  <th>본인 부담</th>
                  <th>회사 부담</th>
                  <th>총 적립액</th>
                </tr>
              </thead>
              <tbody>${rowsHtml}</tbody>
            </table>
          </div>
        </div>
      </div>
      </div>
    </div>
  `;
}

function bindNationalPensionEvents(container, penGroup) {
  const openBtn = container.querySelector('#openNpsBaseEditorBtn');
  const openVolBtn = container.querySelector('#openNpsVolEditorBtn');
  const slot = container.querySelector('#npsBaseEditorSlot');
  const volSlot = container.querySelector('#npsVolEditorSlot');

  if (openBtn && slot) {
    openBtn.addEventListener('click', e => {
      e.stopPropagation();
      const npsCard = openBtn.closest('.group-inst-card.is-collapsible');
      if (npsCard) {
        npsCard.classList.remove('collapsed');
        if (npsCard.dataset.instStateKey) expandedAcctKeys.add(npsCard.dataset.instStateKey);
      }
      if (volSlot) volSlot.innerHTML = '';
      const base = (state.nationalPensionBase && typeof state.nationalPensionBase === 'object')
        ? state.nationalPensionBase
        : { amount: 0, asOfDate: '', memo: '' };
      slot.innerHTML = `
        <div class="cat-editor-box" style="margin:8px 10px; border-left:4px solid var(--col-purple);">
          <div style="font-size:12px; font-weight:800; color:var(--col-purple); margin-bottom:7px;">${typeof UI_ICON_EDIT_SVG !== 'undefined' ? UI_ICON_EDIT_SVG : ''} 국민연금 기존 적립분 일괄 입력</div>
          <div style="display:grid; grid-template-columns:1fr 1fr; gap:7px; margin-bottom:7px;">
            <div class="field">
              <label>기존 누적 적립 총액 (원 · 본인+회사 합산)</label>
              <input type="text" inputmode="numeric" id="npsBaseAmtInput" value="${Number(base.amount) > 0 ? fmtNum(base.amount) : ''}" placeholder="예: 35,000,000" style="text-align:right; font-weight:800;" />
            </div>
            <div class="field">
              <label>기준일 (선택 · 이 날짜 이후 급여부터 자동 합산)</label>
              <input type="date" id="npsBaseDateInput" value="${base.asOfDate || ''}" />
            </div>
          </div>
          <div class="field" style="margin-bottom:8px;">
            <input type="text" id="npsBaseMemoInput" value="${String(base.memo || '').replace(/"/g, '&quot;')}" placeholder="메모 (예: 국민연금공단 조회 기준)" />
          </div>
          <div style="display:flex; justify-content:flex-end; gap:6px;">
            <button type="button" class="btn-outline" id="npsBaseCancelBtn" style="padding:6px 11px; font-size:12px;">취소</button>
            <button type="button" class="btn-primary" id="npsBaseSaveBtn" style="padding:6px 13px; font-size:12px; background:var(--col-purple); border-color:var(--col-purple);">저장</button>
          </div>
        </div>
      `;
      const amtInp = slot.querySelector('#npsBaseAmtInput');
      if (amtInp) {
        amtInp.addEventListener('input', () => {
          const fmt = formatCommaInputStr(amtInp.value, false);
          if (amtInp.value !== fmt) amtInp.value = fmt;
        });
      }
      slot.querySelector('#npsBaseCancelBtn').addEventListener('click', () => { slot.innerHTML = ''; });
      slot.querySelector('#npsBaseSaveBtn').addEventListener('click', () => {
        const nextAmt = parseNum(amtInp.value) || 0;
        if (typeof isSafeKrwAmount === 'function' && !isSafeKrwAmount(nextAmt)) {
          showToast('입력 가능한 최대 금액(999조 원 이하 · 15자리)을 초과했습니다.', { type: 'warn' });
          return;
        }
        state.nationalPensionBase = {
          amount: nextAmt,
          asOfDate: (slot.querySelector('#npsBaseDateInput').value || '').trim(),
          memo: (slot.querySelector('#npsBaseMemoInput').value || '').trim()
        };
        recomputeAllDerivedLedgers();
        saveState();
        renderAssetDetailModal();
        renderAll();
        showToast('국민연금 기존 적립분이 반영되었습니다.');
      });
    });
  }

  const openNpsVolEditor = (editId = null) => {
    if (!volSlot) return;
    const npsCard = volSlot.closest('.group-inst-card.is-collapsible');
    if (npsCard) {
      npsCard.classList.remove('collapsed');
      if (npsCard.dataset.instStateKey) expandedAcctKeys.add(npsCard.dataset.instStateKey);
    }
    if (slot) slot.innerHTML = '';
    if (!Array.isArray(state.nationalPensionVoluntary)) state.nationalPensionVoluntary = [];
    const target = editId ? state.nationalPensionVoluntary.find(x => x && x.id === editId) : null;
    const users = (state.users && state.users.length) ? state.users.map(u => u.name) : ['본인'];
    const defUser = (target && target.user && users.includes(target.user)) ? target.user : users[0];
    const defDate = (target && target.date) || (typeof getActiveCutoffDateISO === 'function' ? getActiveCutoffDateISO() : getTodayISO());
    const defKind = (target && target.kind) || 'voluntary';
    const defAcctKey = (target && target.payBank && target.payAccount) ? `${target.payBank}|${target.payAccount}` : '';
    const liquidAccts = typeof getRegisteredLiquidAccounts === 'function' ? getRegisteredLiquidAccounts(true) : [];
    const acctOptsHtml = `<option value="">계좌 미연동 (통장 잔고 변동 없음)</option>` + liquidAccts.map(a => {
      const k = `${a.bank}|${a.account}`;
      return `<option value="${escapeHtml(k)}" ${k === defAcctKey ? 'selected' : ''}>${escapeHtml(a.bank)} ${escapeHtml(a.account)}${a.isSecurities ? ' (CMA)' : ''}</option>`;
    }).join('');
    const userOptsHtml = users.map(u => `<option value="${escapeHtml(u)}" ${u === defUser ? 'selected' : ''}>${escapeHtml(u)}</option>`).join('');

    volSlot.innerHTML = `
      <div class="cat-editor-box" style="margin:8px 10px; border-left:4px solid var(--col-teal);">
        <div style="font-size:12px; font-weight:800; color:var(--col-teal); margin-bottom:7px;">
          ${target ? `${typeof UI_ICON_EDIT_SVG !== 'undefined' ? UI_ICON_EDIT_SVG : ''} 국민연금 임의·추납 내역 수정` : '+ 국민연금 임의·추납 납입 입력'}
          <span style="font-size:10.5px; font-weight:600; color:var(--text-muted); margin-left:4px;">(국민연금 잔액 1배 합산 · 납입연도 연말정산 100% 소득공제 반영)</span>
        </div>
        <div style="display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); gap:7px; margin-bottom:7px;">
          <div class="field">
            <label for="npsVolDateInp">납입일</label>
            <input type="date" id="npsVolDateInp" value="${escapeHtml(defDate)}" />
          </div>
          <div class="field">
            <label for="npsVolKindSel">구분</label>
            <select id="npsVolKindSel">
              <option value="voluntary" ${defKind === 'voluntary' ? 'selected' : ''}>임의납입 (임의·임의계속가입)</option>
              <option value="retroactive" ${defKind === 'retroactive' ? 'selected' : ''}>추납 (추후납부)</option>
              <option value="regional" ${defKind === 'regional' ? 'selected' : ''}>지역가입 납입</option>
            </select>
          </div>
          <div class="field">
            <label for="npsVolAmtInp">납입 금액 (원 · 본인 100%)</label>
            <input type="text" inputmode="numeric" id="npsVolAmtInp" value="${target && Number(target.amount) > 0 ? fmtNum(target.amount) : ''}" placeholder="예: 1,500,000" style="text-align:right; font-weight:800;" />
          </div>
          <div class="field">
            <label for="npsVolUserSel">사용자</label>
            <select id="npsVolUserSel">${userOptsHtml}</select>
          </div>
        </div>
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:7px; margin-bottom:8px;">
          <div class="field">
            <label for="npsVolAcctSel">출금 계좌 연동 (선택)</label>
            <select id="npsVolAcctSel">${acctOptsHtml}</select>
          </div>
          <div class="field">
            <label for="npsVolMemoInp">메모 (선택)</label>
            <input type="text" id="npsVolMemoInp" value="${escapeHtml((target && target.memo) || '')}" placeholder="예: 군복무·경력단절 추납, 임의납입" />
          </div>
        </div>
        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
          <span style="font-size:10.5px; color:var(--text-muted); font-weight:600;">과거 납입분으로 통장 잔고에 이미 반영된 건은 [계좌 미연동]으로 두세요.</span>
          <div style="display:flex; gap:6px;">
            <button type="button" class="btn-outline" id="npsVolCancelBtn" style="padding:6px 11px; font-size:12px;">취소</button>
            <button type="button" class="btn-primary" id="npsVolSaveBtn" style="padding:6px 13px; font-size:12px; background:var(--col-teal); border-color:var(--col-teal);">${target ? '수정 저장' : '납입 저장'}</button>
          </div>
        </div>
      </div>
    `;

    const vAmtInp = volSlot.querySelector('#npsVolAmtInp');
    if (vAmtInp) {
      vAmtInp.addEventListener('input', () => {
        const fmt = formatCommaInputStr(vAmtInp.value, false);
        if (vAmtInp.value !== fmt) vAmtInp.value = fmt;
      });
      vAmtInp.focus();
    }
    volSlot.querySelector('#npsVolCancelBtn').addEventListener('click', () => { volSlot.innerHTML = ''; });
    volSlot.querySelector('#npsVolSaveBtn').addEventListener('click', () => {
      const dt = (volSlot.querySelector('#npsVolDateInp').value || '').trim();
      const kind = volSlot.querySelector('#npsVolKindSel').value || 'voluntary';
      const amt = Math.round(parseNum(vAmtInp.value) || 0);
      const user = volSlot.querySelector('#npsVolUserSel').value || '본인';
      const acctVal = volSlot.querySelector('#npsVolAcctSel').value || '';
      const [payBank, payAccount] = acctVal ? acctVal.split('|') : ['', ''];
      const memo = (volSlot.querySelector('#npsVolMemoInp').value || '').trim();

      if (!/^\d{4}-\d{2}-\d{2}$/.test(dt)) {
        showToast('납입일을 올바르게 선택해 주세요.');
        return;
      }
      if (!(amt > 0)) {
        showToast('납입 금액을 입력하세요.');
        return;
      }
      if (typeof isSafeKrwAmount === 'function' && !isSafeKrwAmount(amt)) {
        showToast('입력 가능한 최대 금액(999조 원 이하 · 15자리)을 초과했습니다.', { type: 'warn' });
        return;
      }

      if (target) {
        target.date = dt;
        target.kind = kind;
        target.amount = amt;
        target.user = user;
        target.payBank = payBank || '';
        target.payAccount = payAccount || '';
        target.memo = memo;
      } else {
        state.nationalPensionVoluntary.push({
          id: `npsv_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          date: dt,
          kind,
          amount: amt,
          user,
          payBank: payBank || '',
          payAccount: payAccount || '',
          memo,
          createdAt: Date.now()
        });
      }
      expandedAcctKeys.add('ast_pen|국민연금공단|국민연금');
      recomputeAllDerivedLedgers();
      saveState();
      renderAssetDetailModal();
      renderAll();
      const kLbl = typeof getNpsVoluntaryKindLabel === 'function' ? getNpsVoluntaryKindLabel(kind) : '임의납입';
      showToast(`국민연금 ${kLbl}(${fmtNum(amt)}원 · ${dt.slice(0, 4)}년 연말정산 반영)이 ${target ? '수정' : '저장'}되었습니다.`);
    });
  };

  if (openVolBtn && volSlot) {
    openVolBtn.addEventListener('click', e => {
      e.stopPropagation();
      openNpsVolEditor(null);
    });
  }

  container.querySelectorAll('[data-edit-nps-vol]').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      openNpsVolEditor(btn.dataset.editNpsVol);
    });
  });

  container.querySelectorAll('[data-del-nps-vol]').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      const id = btn.dataset.delNpsVol;
      const target = (state.nationalPensionVoluntary || []).find(x => x && x.id === id);
      if (!target) return;
      const kLbl = typeof getNpsVoluntaryKindLabel === 'function' ? getNpsVoluntaryKindLabel(target.kind) : '임의납입';
      const doDelete = () => {
        state.nationalPensionVoluntary = (state.nationalPensionVoluntary || []).filter(x => x && x.id !== id);
        recomputeAllDerivedLedgers();
        saveState();
        renderAssetDetailModal();
        renderAll();
        showToast(`국민연금 ${kLbl}(${fmtNum(target.amount)}원) 내역이 삭제되었습니다.`);
      };
      if (typeof openDeleteConfirmModal === 'function') {
        openDeleteConfirmModal({
          tag: '국민연금 삭제',
          title: `국민연금 ${kLbl} 내역을 삭제할까요?`,
          rows: [
            { label: '납입일', value: target.date || '-' },
            { label: '금액', value: `${fmtNum(target.amount)}원`, highlight: true },
            { label: '구분 · 사용자', value: `${kLbl} (${target.user || '본인'})` },
            { label: '출금 계좌', value: (target.payBank && target.payAccount) ? `${target.payBank} ${target.payAccount}` : '계좌 미연동' },
            { label: '메모', value: target.memo || '-' }
          ]
        }, doDelete);
      } else if (confirm(`국민연금 ${kLbl} (${target.date} · ${fmtNum(target.amount)}원) 내역을 삭제할까요?`)) {
        doDelete();
      }
    });
  });
}


/* ================= INSTALLMENT SAVINGS ROUNDS CHECKER (v36.41) ================= */
function openInlineInstallmentRoundsEditor(container, txId) {
  const tx = (state.assetTransactions || []).find(t => t.id === txId);
  const slot = container.querySelector('#inlineInstRoundsSlot');
  if (!tx || !slot) return;

  const totalR = Number(tx.totalRounds) || calcInstallmentRoundsCount(tx.date, tx.endDate);
  const mAmt = Number(tx.monthlyAmount) || Number(tx.amount) || 0;
  if (!Array.isArray(tx.paidRounds)) tx.paidRounds = [1];

  const renderBox = () => {
    const paidSet = new Set(tx.paidRounds.map(Number).filter(n => n >= 1 && n <= totalR));
    const paidCnt = paidSet.size;
    const totalPaid = mAmt * paidCnt;
    const targetTotal = mAmt * totalR;
    const startParts = (tx.date || getTodayISO()).split('-').map(Number);
    const sy = startParts[0] || state.currentYear;
    const sm = startParts[1] || state.currentMonth;

    const badgesHtml = Array.from({ length: totalR }, (_, idx) => {
      const rNo = idx + 1;
      const mo = shiftYM(sy, sm, idx);
      const ymLbl = `${String(mo.y).slice(2)}.${pad2(mo.m)}`;
      const isPaid = paidSet.has(rNo);
      return `
        <button type="button" class="inst-round-badge ${isPaid ? 'paid' : ''}" data-toggle-round="${rNo}">
          <span>${rNo}회차</span>
          <span class="ir-ym">${ymLbl}${isPaid ? ' ✓' : ''}</span>
        </button>
      `;
    }).join('');

    slot.innerHTML = `
      <div class="cat-editor-box" style="border-left:4px solid var(--col-teal); margin-bottom:10px;">
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:6px;">
          <strong style="font-size:13px; color:var(--text);">■ ${escapeHtml(tx.itemName || tx.account || '적금')} 월 납입 회차 체크</strong>
          <div style="display:flex; gap:5px; flex-wrap:wrap;">
            <button type="button" class="btn-mini" id="instCheckToTodayBtn">기준일까지 체크</button>
            <button type="button" class="btn-mini accent" id="instCheckAllBtn">전체 납입</button>
            <button type="button" class="btn-mini" id="instCloseRoundsBtn">닫기</button>
          </div>
        </div>
        <div style="font-size:11.5px; color:var(--text-sub); display:flex; gap:10px; flex-wrap:wrap; font-variant-numeric:tabular-nums;">
          <span>월 납입금: <strong>${fmtNum(mAmt)}원</strong></span>
          <span>납입 진행: <strong style="color:var(--col-teal);">${paidCnt} / ${totalR}회차</strong></span>
          <span>총 납입액(자산반영): <strong style="color:var(--col-asset);">${fmtNum(totalPaid)}원</strong> / ${fmtNum(targetTotal)}원</span>
        </div>
        <div class="inst-rounds-grid">${badgesHtml}</div>
      </div>
    `;

    const commitRounds = (nextArr) => {
      tx.totalRounds = totalR;
      tx.monthlyAmount = mAmt;
      tx.paidRounds = [...new Set(nextArr)].sort((a, b) => a - b);
      recomputeAllDerivedLedgers();
      saveState();
      renderAssetDetailModal();
      renderAll();
      // Re-open the inline editor so user can keep clicking rounds smoothly
      const newBody = document.getElementById('assetModalBody');
      if (newBody) openInlineInstallmentRoundsEditor(newBody, txId);
    };

    slot.querySelectorAll('[data-toggle-round]').forEach(btn => {
      btn.addEventListener('click', () => {
        const rNo = Number(btn.dataset.toggleRound);
        const nextSet = new Set(tx.paidRounds.map(Number));
        if (nextSet.has(rNo)) nextSet.delete(rNo);
        else nextSet.add(rNo);
        commitRounds([...nextSet]);
      });
    });

    slot.querySelector('#instCheckAllBtn').addEventListener('click', () => {
      commitRounds(Array.from({ length: totalR }, (_, i) => i + 1));
    });

    slot.querySelector('#instCheckToTodayBtn').addEventListener('click', () => {
      const cutYM = ymKey(state.currentYear, state.currentMonth);
      const arr = [];
      for (let i = 0; i < totalR; i++) {
        const mo = shiftYM(sy, sm, i);
        if (ymKey(mo.y, mo.m) <= cutYM) arr.push(i + 1);
      }
      commitRounds(arr.length ? arr : [1]);
    });

    slot.querySelector('#instCloseRoundsBtn').addEventListener('click', () => {
      slot.innerHTML = '';
    });
  };

  renderBox();
}


/* ================= 수지분석(수입·지출·연말정산) 기본 접힘 & 세션 상태 유지 훅 (v37.76) ================= */
(function initExpenseAnalysisSessionCollapseHook() {
  if (typeof renderExpenseAnalysis !== 'function' || window._expAnalysisSessionHooked) return;
  window._expAnalysisSessionHooked = true;

  const collectPersistTargets = (root) => {
    const list = [];
    if (!root) return list;
    root.querySelectorAll('.inst-block[data-inc-cat-block]').forEach(el => {
      list.push({ el, key: `inc|cat|${el.dataset.incCatBlock}` });
    });
    root.querySelectorAll('.exp-group-accordion').forEach((el, idx) => {
      const headEl = el.querySelector('.exp-group-head');
      const titleTxt = headEl ? String(headEl.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 28) : String(idx);
      list.push({ el, key: `exp|grp|${idx}|${titleTxt}` });
    });
    root.querySelectorAll('.inst-block[data-inst-id]').forEach(el => {
      list.push({ el, key: `exp|inst|${el.dataset.instId}` });
    });
    root.querySelectorAll('[data-prod-toggle]').forEach((row, idx) => {
      const parent = row.parentElement;
      if (!parent) return;
      const instBlk = parent.closest('.inst-block[data-inst-id]');
      const instId = instBlk ? instBlk.dataset.instId : 'p';
      const nmEl = row.querySelector('.prod-name, .product-name, strong, span');
      const prodTxt = nmEl ? String(nmEl.textContent || '').trim().slice(0, 30) : String(idx);
      list.push({ el: parent, key: `exp|prod|${instId}|${idx}|${prodTxt}` });
    });
    root.querySelectorAll('.tax-card[data-tax-card-id]').forEach(el => {
      list.push({ el, key: `tax|card|${el.dataset.taxCardId}` });
    });
    return list;
  };

  const applySavedCollapseStates = (root) => {
    if (!root || typeof isUiPanelExpanded !== 'function') return;
    collectPersistTargets(root).forEach(({ el, key }) => {
      el.dataset.uiPersistKey = key;
      const wantOpen = isUiPanelExpanded(key);
      el.classList.toggle('collapsed', !wantOpen);
      if (el.classList.contains('tax-card') && el.dataset.taxCardId && typeof taxCardCollapsedSet !== 'undefined' && taxCardCollapsedSet instanceof Set) {
        if (wantOpen) taxCardCollapsedSet.delete(el.dataset.taxCardId);
        else taxCardCollapsedSet.add(el.dataset.taxCardId);
      }
    });
  };

  const snapshotCurrentCollapseStates = (root) => {
    if (!root || typeof setUiPanelExpanded !== 'function') return;
    root.querySelectorAll('[data-ui-persist-key]').forEach(el => {
      const k = el.dataset.uiPersistKey;
      if (!k) return;
      setUiPanelExpanded(k, !el.classList.contains('collapsed'));
    });
  };

  const _origRenderExpAnalysis = renderExpenseAnalysis;
  renderExpenseAnalysis = function() {
    const res = _origRenderExpAnalysis.apply(this, arguments);
    const root = document.getElementById('expenseAnalysisContainer');
    if (root) {
      applySavedCollapseStates(root);
      if (!root._uiSessionClickBound) {
        root._uiSessionClickBound = true;
        root.addEventListener('click', () => {
          setTimeout(() => snapshotCurrentCollapseStates(root), 0);
        });
      }
    }
    return res;
  };
})();
