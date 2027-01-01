/* js/18-rebalance.js — 투자분석 › 리밸런싱 (자산군별 · 종목 태그별 목표비중 · 여윳돈 추가투입 & 전체 매수/매도 계산기) (v37.94) */

function ensureRebalanceConfig(st) {
  const target = st || state;
  if (!target.rebalanceConfig || typeof target.rebalanceConfig !== 'object') {
    target.rebalanceConfig = {};
  }
  const c = target.rebalanceConfig;
  if (c.mode !== 'asset' && c.mode !== 'tag') c.mode = 'asset';
  if (c.calcMode !== 'deposit' && c.calcMode !== 'full') c.calcMode = 'deposit';
  if (typeof c.includeRealEstate !== 'boolean') c.includeRealEstate = false;
  if (c.tagScope !== 'all' && c.tagScope !== 'sec' && c.tagScope !== 'pen') c.tagScope = 'all';
  if (typeof c.extraCash !== 'number' || !Number.isFinite(c.extraCash) || c.extraCash < 0) c.extraCash = 2000000;
  if (!c.assetTargets || typeof c.assetTargets !== 'object') c.assetTargets = {};
  if (!c.tagTargets || typeof c.tagTargets !== 'object') c.tagTargets = {};
  return c;
}

function rebEsc(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

const REB_PALETTE = ['#2563eb', '#7c3aed', '#0ea5e9', '#0d9488', '#f59e0b', '#e11d48', '#16a34a', '#64748b', '#db2777', '#ea580c'];

function collectRebalanceAssetItems(includeRealEstate) {
  const y = Number(state.currentYear) || new Date().getFullYear();
  const m = Number(state.currentMonth) || (new Date().getMonth() + 1);
  const defs = [
    { key: 'ast_sec', name: '증권 (주식/ETF)', color: '#2563eb' },
    { key: 'ast_pen', name: '연금 (연금저축/IRP)', color: '#7c3aed' },
    { key: 'ast_dep', name: '예적금', color: '#0ea5e9' },
    { key: 'ast_cash', name: '유동성 (입출금/CMA)', color: '#0d9488' },
    { key: 'ast_etc', name: '대체/기타자산', color: '#f59e0b' }
  ];
  if (includeRealEstate) {
    defs.push({ key: 'ast_re', name: '부동산', color: '#64748b' });
  }
  const cats = state.categories && Array.isArray(state.categories.asset) ? state.categories.asset : [];
  return defs.map(d => {
    const cat = cats.find(c => c && c.id === d.key);
    const val = cat && typeof getCatValue === 'function' ? Math.max(0, Math.round(Number(getCatValue(cat, y, m)) || 0)) : 0;
    return { key: d.key, name: d.name, color: d.color, currentValue: val };
  }).filter(x => x.currentValue > 0 || x.key === 'ast_sec' || x.key === 'ast_pen' || x.key === 'ast_cash');
}

function collectRebalanceTagItems(tagScope) {
  const groups = (state.assetDetails || []).filter(g => {
    if (!g) return false;
    if (tagScope === 'sec') return g.catId === 'ast_sec';
    if (tagScope === 'pen') return g.catId === 'ast_pen';
    return g.catId === 'ast_sec' || g.catId === 'ast_pen';
  });

  const bucketMap = new Map();
  let cashSum = 0;

  groups.forEach(g => {
    const meta = g.accountMeta || {};
    Object.values(meta).forEach(info => {
      if (!info) return;
      const c = Number(info.cash) || 0;
      if (c > 0) cashSum += c;
    });
    (g.items || []).forEach(it => {
      if (!it || it.isDisposed) return;
      const qty = Number(it.qty) || 0;
      const price = Number(it.currentPrice) || Number(it.avgPrice) || 0;
      const val = Math.max(0, Math.round(
        Number(it.evalAmt) || Number(it.currentValue) || (qty * price) || 0
      ));
      if (!(val > 0)) return;
      const tags = Array.isArray(it.tags) ? it.tags.map(t => String(t || '').trim()).filter(Boolean) : [];
      const tagKey = tags.length ? tags[0] : '#미분류';
      bucketMap.set(tagKey, (bucketMap.get(tagKey) || 0) + val);
    });
  });

  if (cashSum > 0) {
    bucketMap.set('#현금(예수금)', (bucketMap.get('#현금(예수금)') || 0) + Math.round(cashSum));
  }

  return [...bucketMap.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([k, val], idx) => ({
      key: k,
      name: k,
      color: REB_PALETTE[idx % REB_PALETTE.length],
      currentValue: val
    }));
}

function computeRebalancePlan(items, targetsMap, calcMode, extraCash) {
  const totalCur = items.reduce((s, it) => s + it.currentValue, 0);
  const addCash = Math.max(0, Math.round(Number(extraCash) || 0));
  const totalAfter = calcMode === 'deposit' ? (totalCur + addCash) : (totalCur + addCash);

  const targetSum = items.reduce((s, it) => s + Math.max(0, Number(targetsMap[it.key]) || 0), 0);

  // Raw target amounts
  const rows = items.map(it => {
    const curPct = totalCur > 0 ? (it.currentValue / totalCur) * 100 : 0;
    const tgtPct = Math.max(0, Number(targetsMap[it.key]) || 0);
    const normW = targetSum > 0 ? (tgtPct / targetSum) : 0;
    const idealAfterAmt = Math.round(totalAfter * normW);
    const rawDiff = idealAfterAmt - it.currentValue;
    return {
      ...it,
      curPct,
      tgtPct,
      idealAfterAmt,
      rawDiff,
      actionAmt: 0,
      afterAmt: it.currentValue,
      afterPct: curPct
    };
  });

  if (calcMode === 'full') {
    rows.forEach(r => {
      r.actionAmt = r.rawDiff;
      r.afterAmt = Math.max(0, r.currentValue + r.actionAmt);
      r.afterPct = totalAfter > 0 ? (r.afterAmt / totalAfter) * 100 : 0;
    });
  } else {
    // Deposit-only mode (no selling): allocate addCash proportionally to positive deficits
    const posDeficits = rows.map(r => Math.max(0, r.rawDiff));
    const sumDef = posDeficits.reduce((s, v) => s + v, 0);
    let allocated = 0;
    rows.forEach((r, idx) => {
      if (addCash > 0 && sumDef > 0 && posDeficits[idx] > 0) {
        const share = Math.round((addCash * posDeficits[idx]) / sumDef);
        r.actionAmt = share;
        allocated += share;
      } else {
        r.actionAmt = 0;
      }
    });
    // Adjust rounding remainder on the largest deficit row
    if (addCash > 0 && sumDef > 0 && allocated !== addCash) {
      let maxIdx = -1, maxDef = -1;
      posDeficits.forEach((d, idx) => { if (d > maxDef) { maxDef = d; maxIdx = idx; } });
      if (maxIdx >= 0) rows[maxIdx].actionAmt = Math.max(0, rows[maxIdx].actionAmt + (addCash - allocated));
    }
    rows.forEach(r => {
      r.afterAmt = r.currentValue + r.actionAmt;
      r.afterPct = totalAfter > 0 ? (r.afterAmt / totalAfter) * 100 : 0;
    });
  }

  return { rows, totalCur, totalAfter, addCash, targetSum };
}

function initTargetsFromCurrent(items, targetsMap) {
  const tot = items.reduce((s, it) => s + it.currentValue, 0);
  if (tot <= 0) return;
  let sum = 0;
  items.forEach((it, idx) => {
    if (idx === items.length - 1) {
      targetsMap[it.key] = Math.max(0, Number((100 - sum).toFixed(1)));
    } else {
      const p = Number(((it.currentValue / tot) * 100).toFixed(1));
      targetsMap[it.key] = p;
      sum += p;
    }
  });
}

function renderRebalanceTab() {
  const container = document.getElementById('rebalanceAnalysisContainer');
  if (!container) return;
  const cfg = ensureRebalanceConfig(state);

  const items = cfg.mode === 'tag'
    ? collectRebalanceTagItems(cfg.tagScope)
    : collectRebalanceAssetItems(cfg.includeRealEstate);

  const targetsMap = cfg.mode === 'tag' ? cfg.tagTargets : cfg.assetTargets;
  const hasAnyTarget = items.some(it => Number(targetsMap[it.key]) > 0);
  if (!hasAnyTarget && items.length) {
    initTargetsFromCurrent(items, targetsMap);
  }

  const plan = computeRebalancePlan(items, targetsMap, cfg.calcMode, cfg.extraCash);
  const sumDiff = Number((100 - plan.targetSum).toFixed(1));
  const isSumOk = Math.abs(sumDiff) < 0.11;
  const sumBadgeHtml = isSumOk
    ? `<span class="cat-level-pill" style="color:var(--col-income);">목표 합계 100% ✓</span>`
    : `<span class="cat-level-pill" style="color:var(--col-expense);">목표 합계 ${plan.targetSum.toFixed(1)}% (${sumDiff > 0 ? `${sumDiff}% 부족` : `${Math.abs(sumDiff)}% 초과`})</span>`;

  const totalBuy = plan.rows.reduce((s, r) => s + (r.actionAmt > 0 ? r.actionAmt : 0), 0);
  const totalSell = plan.rows.reduce((s, r) => s + (r.actionAmt < 0 ? Math.abs(r.actionAmt) : 0), 0);

  const rowsHtml = plan.rows.length
    ? plan.rows.map(r => {
        const gapPct = r.curPct - r.tgtPct;
        const gapTxt = `${gapPct >= 0 ? '+' : ''}${gapPct.toFixed(1)}%p`;
        const gapCol = Math.abs(gapPct) < 1 ? 'var(--text-muted)' : (gapPct > 0 ? 'var(--col-expense)' : 'var(--col-asset)');
        let actionBadge = `<span style="color:var(--text-muted); font-weight:700;">유지</span>`;
        if (r.actionAmt > 0) {
          actionBadge = `<strong style="color:var(--col-income);">+${fmtNum(r.actionAmt)}원 매수</strong>`;
        } else if (r.actionAmt < 0) {
          actionBadge = `<strong style="color:var(--col-expense);">-${fmtNum(Math.abs(r.actionAmt))}원 매도</strong>`;
        }
        return `
          <tr>
            <td class="td-main" style="text-align:left;">
              <span style="display:inline-flex; align-items:center; gap:6px;">
                <span style="width:9px; height:9px; border-radius:999px; background:${r.color}; flex-shrink:0;"></span>
                <span>${rebEsc(r.name)}</span>
              </span>
            </td>
            <td style="text-align:right; font-variant-numeric:tabular-nums;">${fmtNum(r.currentValue)}원</td>
            <td style="text-align:right; font-weight:700;">${r.curPct.toFixed(1)}%</td>
            <td style="text-align:center;">
              <div style="display:inline-flex; align-items:center; gap:3px;">
                <input type="number" step="0.5" min="0" max="100" data-reb-target="${rebEsc(r.key)}" value="${Number(r.tgtPct) || 0}" style="width:58px; padding:3px 5px; text-align:right; border:1px solid var(--border); border-radius:6px; background:var(--surface); color:var(--text); font-weight:700;" />
                <span style="font-size:11px; color:var(--text-muted);">%</span>
              </div>
            </td>
            <td style="text-align:right; color:${gapCol}; font-weight:700;">${gapTxt}</td>
            <td style="text-align:right; font-variant-numeric:tabular-nums;">${actionBadge}</td>
            <td style="text-align:right; font-weight:700; color:var(--col-teal);">${r.afterPct.toFixed(1)}%</td>
          </tr>
        `;
      }).join('')
    : `<tr><td colspan="7" style="text-align:center; padding:18px; color:var(--text-muted);">표시할 보유 자산 데이터가 없습니다.</td></tr>`;

  // Stacked visual comparison bar (Current vs Target)
  const buildBarHtml = (valKey) => plan.rows.map(r => {
    const w = valKey === 'cur' ? r.curPct : (plan.targetSum > 0 ? (r.tgtPct / plan.targetSum) * 100 : 0);
    if (w < 0.5) return '';
    return `<div style="width:${w.toFixed(2)}%; background:${r.color}; height:100%;" title="${rebEsc(r.name)} ${w.toFixed(1)}%"></div>`;
  }).join('');

  container.innerHTML = `
    <div style="display:flex; flex-direction:column; gap:12px;">
      <!-- 상단 요약 KPI -->
      <div class="kpi-grid">
        <div class="kpi-card" style="--kpi-accent: var(--col-asset);">
          <div class="kpi-label">현재 평가액 (${cfg.mode === 'tag' ? '증권·연금 태그 기준' : (cfg.includeRealEstate ? '부동산 포함' : '금융자산 기준')})</div>
          <div class="kpi-val-row">
            <div class="kpi-val" style="color:var(--col-asset);">${fmtNum(plan.totalCur)}원</div>
            <div class="kpi-sub">${plan.rows.length}개 항목</div>
          </div>
        </div>
        <div class="kpi-card" style="--kpi-accent: var(--col-teal);">
          <div class="kpi-label">${cfg.calcMode === 'deposit' ? '여윳돈 투입 후 총액' : '리밸런싱 후 총액'}</div>
          <div class="kpi-val-row">
            <div class="kpi-val" style="color:var(--col-teal);">${fmtNum(plan.totalAfter)}원</div>
            <div class="kpi-sub">추가투입 +${fmtNum(plan.addCash)}원</div>
          </div>
        </div>
        <div class="kpi-card" style="--kpi-accent: var(--col-income);">
          <div class="kpi-label">권장 실행 요약 (${cfg.calcMode === 'deposit' ? '매도 없음' : '전체 조정'})</div>
          <div class="kpi-val-row">
            <div class="kpi-val" style="color:var(--col-income);">매수 +${fmtCompact(totalBuy)}원</div>
            <div class="kpi-sub">${totalSell > 0 ? `매도 -${fmtCompact(totalSell)}원` : '세금·수수료 부담 없음'}</div>
          </div>
        </div>
      </div>

      <!-- 컨트롤 패널 -->
      <div class="tax-card">
        <div style="padding:12px 14px; display:flex; flex-direction:column; gap:10px;">
          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
            <div style="display:inline-flex; gap:4px; background:var(--surface-2); padding:3px; border-radius:8px; border:1px solid var(--border);">
              <button type="button" class="btn-mini ${cfg.mode === 'asset' ? 'accent' : ''}" data-reb-mode="asset">자산군별</button>
              <button type="button" class="btn-mini ${cfg.mode === 'tag' ? 'accent' : ''}" data-reb-mode="tag">종목 태그별</button>
            </div>
            <div style="display:inline-flex; gap:4px; background:var(--surface-2); padding:3px; border-radius:8px; border:1px solid var(--border);">
              <button type="button" class="btn-mini ${cfg.calcMode === 'deposit' ? 'accent' : ''}" data-reb-calc="deposit">여윳돈 추가 투입</button>
              <button type="button" class="btn-mini ${cfg.calcMode === 'full' ? 'accent' : ''}" data-reb-calc="full">전체 매수/매도</button>
            </div>
            ${cfg.mode === 'asset'
              ? `<label style="display:inline-flex; align-items:center; gap:5px; font-size:11.5px; font-weight:700; cursor:pointer;">
                   <input type="checkbox" id="rebIncludeReChk" ${cfg.includeRealEstate ? 'checked' : ''} /> 부동산 포함
                 </label>`
              : `<div style="display:inline-flex; gap:4px;">
                   <button type="button" class="btn-mini ${cfg.tagScope === 'all' ? 'accent' : ''}" data-reb-scope="all">증권+연금</button>
                   <button type="button" class="btn-mini ${cfg.tagScope === 'sec' ? 'accent' : ''}" data-reb-scope="sec">증권만</button>
                   <button type="button" class="btn-mini ${cfg.tagScope === 'pen' ? 'accent' : ''}" data-reb-scope="pen">연금만</button>
                 </div>`
            }
          </div>

          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; padding-top:8px; border-top:1px dashed var(--border);">
            <div style="display:inline-flex; align-items:center; gap:6px; flex-wrap:wrap; font-size:12px; font-weight:700;">
              <span>💰 추가 투입 여윳돈</span>
              <input type="text" inputmode="numeric" id="rebExtraCashInp" value="${fmtNum(cfg.extraCash)}" style="width:120px; padding:4px 8px; text-align:right; border:1px solid var(--border); border-radius:6px; background:var(--surface); color:var(--text); font-weight:800;" />
              <span>원</span>
              <button type="button" class="btn-mini" data-reb-add-cash="500000">+50만</button>
              <button type="button" class="btn-mini" data-reb-add-cash="1000000">+100만</button>
              <button type="button" class="btn-mini" data-reb-add-cash="5000000">+500만</button>
              <button type="button" class="btn-mini" id="rebClearCashBtn">0원</button>
            </div>
            <div style="display:inline-flex; align-items:center; gap:6px; flex-wrap:wrap;">
              ${sumBadgeHtml}
              <button type="button" class="btn-mini" id="rebResetToCurBtn">현재비중 복사</button>
              <button type="button" class="btn-mini accent" id="rebNormalize100Btn">100% 자동맞춤</button>
            </div>
          </div>

          <!-- 현재 vs 목표 비중 비교 바 -->
          <div style="display:flex; flex-direction:column; gap:5px; padding-top:4px;">
            <div style="display:flex; align-items:center; gap:8px; font-size:11px; font-weight:700; color:var(--text-muted);">
              <span style="width:52px;">현재 비중</span>
              <div style="flex:1; height:10px; border-radius:999px; overflow:hidden; display:flex; background:var(--surface-2);">${buildBarHtml('cur')}</div>
            </div>
            <div style="display:flex; align-items:center; gap:8px; font-size:11px; font-weight:700; color:var(--text-muted);">
              <span style="width:52px;">목표 비중</span>
              <div style="flex:1; height:10px; border-radius:999px; overflow:hidden; display:flex; background:var(--surface-2);">${buildBarHtml('tgt')}</div>
            </div>
          </div>
        </div>
      </div>

      <!-- 리밸런싱 상세 테이블 -->
      <div class="tax-card">
        <div class="detail-table-wrap" style="border-radius:10px;">
          <table class="detail-table" style="min-width:580px;">
            <thead>
              <tr>
                <th style="text-align:left;">항목</th>
                <th style="text-align:right;">현재 평가액</th>
                <th style="text-align:right;">현재 비중</th>
                <th style="text-align:center;">목표 비중 (%)</th>
                <th style="text-align:right;">괴리</th>
                <th style="text-align:right;">권장 매수 / 매도</th>
                <th style="text-align:right;">실행 후 비중</th>
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>
        </div>
      </div>
    </div>
  `;

  // Event bindings
  container.querySelectorAll('[data-reb-mode]').forEach(btn => {
    btn.addEventListener('click', () => {
      cfg.mode = btn.dataset.rebMode;
      saveState();
      renderRebalanceTab();
    });
  });
  container.querySelectorAll('[data-reb-calc]').forEach(btn => {
    btn.addEventListener('click', () => {
      cfg.calcMode = btn.dataset.rebCalc;
      saveState();
      renderRebalanceTab();
    });
  });
  container.querySelectorAll('[data-reb-scope]').forEach(btn => {
    btn.addEventListener('click', () => {
      cfg.tagScope = btn.dataset.rebScope;
      saveState();
      renderRebalanceTab();
    });
  });
  const incReChk = document.getElementById('rebIncludeReChk');
  if (incReChk) {
    incReChk.addEventListener('change', () => {
      cfg.includeRealEstate = !!incReChk.checked;
      saveState();
      renderRebalanceTab();
    });
  }
  const cashInp = document.getElementById('rebExtraCashInp');
  if (cashInp) {
    cashInp.addEventListener('input', () => {
      const fmt = formatCommaInputStr(cashInp.value, false);
      if (cashInp.value !== fmt) cashInp.value = fmt;
    });
    cashInp.addEventListener('change', () => {
      cfg.extraCash = Math.max(0, Math.round(parseNum(cashInp.value) || 0));
      saveState();
      renderRebalanceTab();
    });
  }
  container.querySelectorAll('[data-reb-add-cash]').forEach(btn => {
    btn.addEventListener('click', () => {
      cfg.extraCash = Math.max(0, (Number(cfg.extraCash) || 0) + (Number(btn.dataset.rebAddCash) || 0));
      saveState();
      renderRebalanceTab();
    });
  });
  const clrCashBtn = document.getElementById('rebClearCashBtn');
  if (clrCashBtn) {
    clrCashBtn.addEventListener('click', () => {
      cfg.extraCash = 0;
      saveState();
      renderRebalanceTab();
    });
  }
  container.querySelectorAll('[data-reb-target]').forEach(inp => {
    inp.addEventListener('change', () => {
      const k = inp.dataset.rebTarget;
      const v = Math.max(0, Math.min(100, Number(inp.value) || 0));
      targetsMap[k] = Number(v.toFixed(1));
      saveState();
      renderRebalanceTab();
    });
  });
  const resetCurBtn = document.getElementById('rebResetToCurBtn');
  if (resetCurBtn) {
    resetCurBtn.addEventListener('click', () => {
      initTargetsFromCurrent(items, targetsMap);
      saveState();
      renderRebalanceTab();
      showToast('현재 자산 비중으로 목표 비중이 초기화되었습니다.');
    });
  }
  const normBtn = document.getElementById('rebNormalize100Btn');
  if (normBtn) {
    normBtn.addEventListener('click', () => {
      const s = items.reduce((acc, it) => acc + Math.max(0, Number(targetsMap[it.key]) || 0), 0);
      if (s <= 0) {
        initTargetsFromCurrent(items, targetsMap);
      } else {
        let accSum = 0;
        items.forEach((it, idx) => {
          if (idx === items.length - 1) {
            targetsMap[it.key] = Math.max(0, Number((100 - accSum).toFixed(1)));
          } else {
            const np = Number(((Math.max(0, Number(targetsMap[it.key]) || 0) / s) * 100).toFixed(1));
            targetsMap[it.key] = np;
            accSum += np;
          }
        });
      }
      saveState();
      renderRebalanceTab();
      showToast('목표 비중 합계를 100%로 자동 맞춤했습니다.');
    });
  }
}
