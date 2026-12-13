/* js/12-app-init.js — 하단 내비게이션, 사용자 드롭다운 동기화, renderAll, 초기 부팅 및 PWA 등록 */

/* ================= NAVIGATION ================= */
document.querySelectorAll('.nav-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    const target = btn.dataset.tab;
    document.querySelectorAll('.nav-btn').forEach(b => b.classList.toggle('active', b === btn));
    document.querySelectorAll('.tab-panel').forEach(p => p.classList.toggle('active', p.id === `tab-${target}`));
    if (target === 'input') {
      refreshExpenseFormDropdowns();
      refreshIncomeFormDropdowns();
      refreshPayrollDropdowns();
      refreshDebtFormDropdowns();
      refreshAssetFormDropdowns();
      refreshSecuritiesFormDropdowns();
    }
  });
});

function ensureUsersList(targetState = state) {
  if (!targetState) return;
  if (!Array.isArray(targetState.users) || !targetState.users.length) {
    targetState.users = getDefaultUsers();
  }
}

function syncUserDropdowns(overrides = {}) {
  ensureUsersList(state);
  const userNames = state.users.map(u => u.name);
  const pairs = [
    ['expUserSelect', overrides.expUser],
    ['incUserSelect', overrides.incUser],
    ['payUserSelect', overrides.payUser],
    ['debtorSelect', overrides.debtor],
    ['assetOwnerSelect', overrides.owner]
  ];
  pairs.forEach(([id, preset]) => {
    const sel = document.getElementById(id);
    if (!sel) return;
    const desired = preset || sel.value || userNames[0] || '본인';
    const opts = userNames.slice();
    if (desired && !opts.includes(desired)) opts.push(desired);
    sel.innerHTML = opts.map(n => `<option value="${n}">${n}</option>`).join('');
    sel.value = desired;
  });
}

function renderAll() {
  syncUserDropdowns();
  renderDashboard();
  renderExpenseAnalysis();
  renderInvestAnalysis();
  refreshExpenseFormDropdowns();
  renderExpRecentLogs();
  refreshIncomeFormDropdowns();
  renderIncRecentLogs();
  refreshPayrollDropdowns();
  renderPayrollRecentLogs();
  refreshDebtFormDropdowns();
  renderDebtRecentLogs();
  refreshAssetFormDropdowns();
  renderAssetRecentLogs();
  refreshSecuritiesFormDropdowns();
  renderSecRecentLogs();
  syncInputCategories();
  renderLogs();
  renderSettings();
}

// Initial boot
ensureCategoryHierarchy(state);
syncAccountRegistryToApp(state);
bindCommaInputs();
if (typeof bindRecentLogAccordions === 'function') bindRecentLogAccordions();
setExpDateValue(getTodayISO());
setIncDateValue(getTodayISO());
setPayDateValue(getTodayISO());
payDraftEarnings = getDefaultPayrollEarnings();
renderPayEarningsEditor();
renderPayOtherDedsEditor();
setDebtStartDateValue(getTodayISO());
setDebtEndDateValue(getOneYearLaterISO(getTodayISO()));
setAssetDateValue(getTodayISO());
setSecDateValue(getTodayISO());
recomputeAllDerivedLedgers();
renderAll();
updateExpInstallmentLock();
updateExpBenefitAndPreview();
updateIncPreview();
updateDebtPreview();
updateAssetPreview();

/* ================= PWA SERVICE WORKER REGISTRATION ================= */
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}

