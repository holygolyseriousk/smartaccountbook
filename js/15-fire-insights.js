/* js/15-fire-insights.js — #2 순자산 목표·은퇴 시뮬레이터 & #3 대시보드 고정비·이상지출 인사이트 (v37.05) */

/* ================= #2. 순자산 목표 & 은퇴 시뮬레이터 (투자분석 › 목표·은퇴) ================= */
function getFireConfig() {
  const cfg = (state.fireSimConfig && typeof state.fireSimConfig === 'object') ? state.fireSimConfig : {};
  return {
    years: Math.max(1, Math.min(40, Number(cfg.years) || 10)),
    monthlySave: Number(cfg.monthlySave) >= 0 && cfg.monthlySave !== undefined ? Number(cfg.monthlySave) : 2500000,
    targetNetWorth: Number(cfg.targetNetWorth) > 0 ? Number(cfg.targetNetWorth) : 2000000000,
    lumpYear: Math.max(0, Number(cfg.lumpYear) || 0),
    lumpAmount: Number(cfg.lumpAmount) || 0
  };
}

function calcFireTrajectory(startNet, monthlySave, annualRatePct, years, lumpYear, lumpAmount) {
  const r = (annualRatePct / 100) / 12;
  const pts = [{ year: 0, val: Math.round(startNet) }];
  let cur = startNet;
  for (let yr = 1; yr <= years; yr++) {
    for (let mo = 0; mo < 12; mo++) {
      cur = cur * (1 + r) + monthlySave;
    }
    if (lumpYear === yr && lumpAmount !== 0) {
      cur += lumpAmount;
    }
    pts.push({ year: yr, val: Math.round(cur) });
  }
  return pts;
}

function renderGoalRetirementTab() {
  const container = document.getElementById('goalAnalysisContainer');
  if (!container) return;

  const { currentYear: y, currentMonth: m } = state;
  const totalAsset = typeof getSectionTotal === 'function' ? getSectionTotal('asset', y, m) : 0;
  const totalDebt = typeof getSectionTotal === 'function' ? getSectionTotal('debt', y, m) : 0;
  const curNetWorth = Math.round(totalAsset - totalDebt);

  const cfg = getFireConfig();
  const sLow  = calcFireTrajectory(curNetWorth, cfg.monthlySave, 3, cfg.years, cfg.lumpYear, cfg.lumpAmount);
  const sBase = calcFireTrajectory(curNetWorth, cfg.monthlySave, 5, cfg.years, cfg.lumpYear, cfg.lumpAmount);
  const sHigh = calcFireTrajectory(curNetWorth, cfg.monthlySave, 7, cfg.years, cfg.lumpYear, cfg.lumpAmount);

  const endLow  = sLow[sLow.length - 1].val;
  const endBase = sBase[sBase.length - 1].val;
  const endHigh = sHigh[sHigh.length - 1].val;
  const curAchievePct = cfg.targetNetWorth > 0 ? Math.min(100, Math.max(0, (curNetWorth / cfg.targetNetWorth) * 100)) : 0;
  const baseAchievePct = cfg.targetNetWorth > 0 ? (endBase / cfg.targetNetWorth) * 100 : 0;

  // Build 3-scenario SVG chart
  const allVals = [...sLow, ...sBase, ...sHigh].map(p => p.val).concat([cfg.targetNetWorth]);
  const maxV = Math.max(...allVals, 1);
  const minV = Math.min(...allVals, 0);
  const hi = maxV * 1.08, lo = Math.min(0, minV);
  const w = 620, h = 210, lx = 48, rx = 595, ty = 18, by = 178;
  const mapX = (yr) => lx + (yr / Math.max(1, cfg.years)) * (rx - lx);
  const mapY = (v) => by - ((v - lo) / Math.max(1, hi - lo)) * (by - ty);
  const toPoly = (arr) => arr.map(p => `${mapX(p.year).toFixed(1)},${mapY(p.val).toFixed(1)}`).join(' ');
  const tgtY = mapY(cfg.targetNetWorth);

  const stepTick = cfg.years <= 10 ? 1 : (cfg.years <= 20 ? 2 : 5);
  const xLabels = [];
  for (let yr = 0; yr <= cfg.years; yr += stepTick) {
    xLabels.push(`<text x="${mapX(yr).toFixed(1)}" y="${h - 8}" text-anchor="middle" font-size="10.5" font-weight="700" fill="var(--text-muted)">${y + yr}년</text>`);
  }

  const tableRows = sBase.filter((_, idx) => idx === 0 || idx === sBase.length - 1 || idx % stepTick === 0).map(p => {
    const loV = sLow[p.year].val;
    const hiV = sHigh[p.year].val;
    return `
      <tr>
        <td style="font-weight:800;">${y + p.year}년 (${p.year}년 후)</td>
        <td style="text-align:right; font-variant-numeric:tabular-nums;">${fmtCompact(loV)}원</td>
        <td style="text-align:right; font-weight:800; color:var(--col-asset); font-variant-numeric:tabular-nums;">${fmtCompact(p.val)}원</td>
        <td style="text-align:right; color:var(--col-purple); font-variant-numeric:tabular-nums;">${fmtCompact(hiV)}원</td>
      </tr>
    `;
  }).join('');

  container.innerHTML = `
    <!-- 상단 KPI 4칸 -->
    <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(210px, 1fr)); gap:10px; margin-bottom:12px;">
      <div class="kpi-card" style="--kpi-accent: var(--col-asset);">
        <div class="kpi-label">현재 순자산 (${y}.${pad2(m)})</div>
        <div class="kpi-val-row">
          <div class="kpi-val" style="color:var(--col-asset);">${fmtCompact(curNetWorth)}원</div>
          <div class="kpi-sub">목표 대비 ${curAchievePct.toFixed(1)}%</div>
        </div>
      </div>
      <div class="kpi-card" style="--kpi-accent: var(--col-teal);">
        <div class="kpi-label">${cfg.years}년 후 보수 (연 3%)</div>
        <div class="kpi-val-row">
          <div class="kpi-val" style="color:var(--col-teal);">${fmtCompact(endLow)}원</div>
          <div class="kpi-sub">${y + cfg.years}년 예상</div>
        </div>
      </div>
      <div class="kpi-card" style="--kpi-accent: var(--col-income);">
        <div class="kpi-label">${cfg.years}년 후 기본 (연 5%)</div>
        <div class="kpi-val-row">
          <div class="kpi-val" style="color:var(--col-income);">${fmtCompact(endBase)}원</div>
          <div class="kpi-sub">목표 달성률 ${baseAchievePct.toFixed(1)}%</div>
        </div>
      </div>
      <div class="kpi-card" style="--kpi-accent: var(--col-purple);">
        <div class="kpi-label">${cfg.years}년 후 적극 (연 7%)</div>
        <div class="kpi-val-row">
          <div class="kpi-val" style="color:var(--col-purple);">${fmtCompact(endHigh)}원</div>
          <div class="kpi-sub">월 저축 ${fmtCompact(cfg.monthlySave)} 기준</div>
        </div>
      </div>
    </div>

    <!-- 시뮬레이션 파라미터 설정 바 -->
    <div class="tax-salary-bar" style="margin-bottom:12px; flex-wrap:wrap; gap:8px;">
      <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap; font-size:12px;">
        <label>기간 <input type="number" id="fireYearsInp" min="1" max="40" value="${cfg.years}" style="width:48px; padding:3px 6px; border:1px solid var(--border); border-radius:6px; background:var(--surface); color:var(--text);" />년</label>
        <label>월 저축 <input type="text" inputmode="numeric" id="fireSaveInp" value="${fmtNum(cfg.monthlySave)}" style="width:105px; padding:3px 6px; text-align:right; border:1px solid var(--border); border-radius:6px; background:var(--surface); color:var(--text);" />원</label>
        <label>목표 순자산 <input type="text" inputmode="numeric" id="fireTargetInp" value="${fmtNum(cfg.targetNetWorth)}" style="width:125px; padding:3px 6px; text-align:right; border:1px solid var(--border); border-radius:6px; background:var(--surface); color:var(--text);" />원</label>
        <label>목돈(선택) <input type="number" id="fireLumpYrInp" min="0" max="40" value="${cfg.lumpYear}" placeholder="년후" style="width:44px; padding:3px 5px; border:1px solid var(--border); border-radius:6px; background:var(--surface); color:var(--text);" />년후
          <input type="text" inputmode="numeric" id="fireLumpAmtInp" value="${cfg.lumpAmount ? fmtNum(cfg.lumpAmount) : ''}" placeholder="±금액" style="width:95px; padding:3px 6px; text-align:right; border:1px solid var(--border); border-radius:6px; background:var(--surface); color:var(--text);" />원</label>
        <button type="button" class="btn-mini accent" id="fireApplyBtn">적용</button>
      </div>
    </div>

    <!-- 3-시나리오 곡선 그래프 -->
    <div style="background:var(--surface); border:1px solid var(--border); border-radius:12px; padding:14px 16px; margin-bottom:12px;">
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:6px;">
        <span style="font-size:13px; font-weight:800; color:var(--text);">■ 순자산 성장 시나리오 (${y}년 → ${y + cfg.years}년)</span>
        <span style="font-size:11px; font-weight:700; display:flex; gap:10px;">
          <span style="color:var(--col-teal);">● 보수 3%</span>
          <span style="color:var(--col-income);">● 기본 5%</span>
          <span style="color:var(--col-purple);">● 적극 7%</span>
          <span style="color:var(--col-expense);">--- 목표 ${fmtCompact(cfg.targetNetWorth)}</span>
        </span>
      </div>
      <svg viewBox="0 0 ${w} ${h}" style="width:100%; height:215px; display:block;">
        <line x1="${lx}" y1="${tgtY.toFixed(1)}" x2="${rx}" y2="${tgtY.toFixed(1)}" stroke="var(--col-expense)" stroke-width="1.5" stroke-dasharray="5 4" />
        <polyline fill="none" stroke="var(--col-teal)" stroke-width="2.2" points="${toPoly(sLow)}" />
        <polyline fill="none" stroke="var(--col-income)" stroke-width="2.8" points="${toPoly(sBase)}" />
        <polyline fill="none" stroke="var(--col-purple)" stroke-width="2.2" points="${toPoly(sHigh)}" />
        <text x="${lx - 4}" y="${ty + 6}" text-anchor="end" font-size="9.5" fill="var(--text-muted)">${fmtCompact(hi)}</text>
        <text x="${lx - 4}" y="${by}" text-anchor="end" font-size="9.5" fill="var(--text-muted)">${fmtCompact(lo)}</text>
        ${xLabels.join('')}
      </svg>
    </div>

    <!-- 연도별 요약 테이블 -->
    <div style="background:var(--surface); border:1px solid var(--border); border-radius:12px; padding:12px 14px;">
      <div style="font-size:12.5px; font-weight:800; color:var(--text); margin-bottom:6px;">연도별 예상 순자산 추이</div>
      <table class="detail-table" style="width:100%;">
        <thead>
          <tr><th>시점</th><th style="text-align:right;">보수 (3%)</th><th style="text-align:right;">기본 (5%)</th><th style="text-align:right;">적극 (7%)</th></tr>
        </thead>
        <tbody>${tableRows}</tbody>
      </table>
    </div>
  `;

  ['fireSaveInp', 'fireTargetInp'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.addEventListener('input', () => { const f = formatCommaInputStr(el.value, false); if (el.value !== f) el.value = f; });
  });
  const applyBtn = document.getElementById('fireApplyBtn');
  if (applyBtn) {
    applyBtn.addEventListener('click', () => {
      state.fireSimConfig = {
        years: Math.max(1, Math.min(40, Number(document.getElementById('fireYearsInp').value) || 10)),
        monthlySave: Math.max(0, parseNum(document.getElementById('fireSaveInp').value)),
        targetNetWorth: Math.max(10000000, parseNum(document.getElementById('fireTargetInp').value)),
        lumpYear: Math.max(0, Number(document.getElementById('fireLumpYrInp').value) || 0),
        lumpAmount: parseNum(document.getElementById('fireLumpAmtInp').value) || 0
      };
      if (typeof saveState === 'function') saveState();
      renderGoalRetirementTab();
      if (typeof showToast === 'function') showToast('은퇴·목표 시뮬레이션 설정이 반영되었습니다.');
    });
  }
}

/* ================= #3. 대시보드 고정비·구독 요약 & 이상지출 알림 ================= */
function renderDashboardInsights() {
  const slot = document.getElementById('dashboardInsightsSlot');
  if (!slot) return;

  const { currentYear: y, currentMonth: m } = state;
  // (A) 고정비 · 구독 (cashflowRules 지출 규칙)
  const expRules = (state.cashflowRules || []).filter(r => r && r.enabled !== false && r.type !== 'income');
  const fixedSum = expRules.reduce((s, r) => s + (Number(r.amount) || 0), 0);
  const topRules = expRules.slice().sort((a, b) => (Number(b.amount) || 0) - (Number(a.amount) || 0)).slice(0, 4);

  // (B) 이상지출 감지 (당월 카테고리 지출이 직전 3개월 평균 대비 +30% 이상 & +5만원 이상)
  const anomalies = [];
  const expCats = (state.categories && state.categories.expense) || [];
  expCats.forEach(cat => {
    const curVal = typeof getCatValue === 'function' ? getCatValue(cat, y, m) : 0;
    if (!(curVal >= 50000)) return;
    let sum3 = 0, cnt3 = 0;
    for (let k = 1; k <= 3; k++) {
      const p = getPrevYM(y, m, k);
      const pv = typeof getCatValue === 'function' ? getCatValue(cat, p.y, p.m) : 0;
      if (pv > 0) { sum3 += pv; cnt3++; }
    }
    if (cnt3 === 0) return;
    const avg3 = sum3 / cnt3;
    const diff = curVal - avg3;
    const pct = avg3 > 0 ? (diff / avg3) * 100 : 0;
    if (pct >= 30 && diff >= 50000) {
      anomalies.push({ name: cat.name, curVal, avg3: Math.round(avg3), diff: Math.round(diff), pct });
    }
  });
  anomalies.sort((a, b) => b.diff - a.diff);

  const fixedChips = topRules.length
    ? topRules.map(r => `<span class="cat-mgr-count" style="font-size:11px;">${r.label || r.keyword} ${fmtCompact(r.amount)}</span>`).join(' ')
    : '<span style="font-size:11.5px; color:var(--text-muted);">현금흐름 › 키워드 규칙에 고정비 등록 시 자동 집계</span>';

  const anomalyHtml = anomalies.length
    ? anomalies.slice(0, 3).map(a => `
        <div style="display:flex; justify-content:space-between; align-items:center; font-size:12px; padding:3px 0;">
          <span style="font-weight:800; color:var(--text);">${a.name}</span>
          <span style="color:var(--col-expense); font-weight:800; font-variant-numeric:tabular-nums;">+${a.pct.toFixed(0)}% <span style="font-size:11px; color:var(--text-muted); font-weight:600;">(평균 ${fmtCompact(a.avg3)} → ${fmtCompact(a.curVal)})</span></span>
        </div>
      `).join('')
    : `<div style="font-size:12px; color:var(--col-income); font-weight:700;">✓ 최근 3개월 평균 대비 30% 이상 급증한 이상지출이 없습니다.</div>`;

  slot.innerHTML = `
    <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(290px, 1fr)); gap:10px;">
      <div style="background:var(--surface); border:1px solid var(--border); border-radius:12px; padding:11px 14px; border-left:3px solid var(--col-teal);">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:5px;">
          <span style="font-size:12.5px; font-weight:800; color:var(--text);">📌 월 고정비 · 구독 요약 (${expRules.length}건)</span>
          <span style="font-size:14px; font-weight:900; color:var(--col-teal); font-variant-numeric:tabular-nums;">${fmtNum(fixedSum)}원/월</span>
        </div>
        <div style="display:flex; flex-wrap:wrap; gap:5px;">${fixedChips}</div>
      </div>

      <div style="background:var(--surface); border:1px solid var(--border); border-radius:12px; padding:11px 14px; border-left:3px solid ${anomalies.length ? 'var(--col-expense)' : 'var(--col-income)'};">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:5px;">
          <span style="font-size:12.5px; font-weight:800; color:var(--text);">🔔 ${m}월 이상지출 알림 (3개월 평균 +30%↑)</span>
          <span class="cat-mgr-count" style="color:${anomalies.length ? 'var(--col-expense)' : 'var(--col-income)'};">${anomalies.length ? `${anomalies.length}건 주의` : '안정'}</span>
        </div>
        ${anomalyHtml}
      </div>
    </div>
  `;
}

(function initFireAndInsightsHooks() {
  if (typeof renderDashboard === 'function') {
    const _origRenderDash = renderDashboard;
    renderDashboard = function() {
      const res = _origRenderDash.apply(this, arguments);
      renderDashboardInsights();
      return res;
    };
  }
  if (typeof renderInvestAnalysis === 'function') {
    const _origRenderInv2 = renderInvestAnalysis;
    renderInvestAnalysis = function() {
      const res = _origRenderInv2.apply(this, arguments);
      if (typeof activeInvestSubTab !== 'undefined' && activeInvestSubTab === 'goal') {
        renderGoalRetirementTab();
      }
      return res;
    };
  }
  setTimeout(() => {
    if (document.getElementById('dashboardInsightsSlot')) renderDashboardInsights();
  }, 50);
})();
