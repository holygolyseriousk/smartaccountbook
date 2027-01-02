/* js/12-app-init.js — 하단 내비게이션, 사용자 드롭다운 동기화, renderAll, 비동기 IndexedDB 부팅 및 PWA 등록 */

/* ================= NAVIGATION ================= */
document.querySelectorAll('.nav-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    if (typeof storageRuntime !== 'undefined' && !storageRuntime.ready) return;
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
    } else if (target === 'invest') {
      if (typeof activeInvestSubTab !== 'undefined' && activeInvestSubTab === 'goal' && typeof renderGoalRetirementTab === 'function') {
        renderGoalRetirementTab();
      } else if (typeof activeInvestSubTab !== 'undefined' && activeInvestSubTab === 'debt' && typeof renderDebtAnalysisTab === 'function') {
        renderDebtAnalysisTab();
      }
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
    sel.innerHTML = opts.map(n => `<option value="${escapeHtml(n)}">${escapeHtml(n)}</option>`).join('');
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
  if (typeof renderMobileSimpleViews === 'function') renderMobileSimpleViews();
  if (typeof renderCloudSyncSettingsCard === 'function') renderCloudSyncSettingsCard();
}

function bindStorageManagementButtons() {
  const flushBtn = document.getElementById('storageFlushNowBtn');
  if (flushBtn && !flushBtn._boundStorage) {
    flushBtn._boundStorage = true;
    flushBtn.addEventListener('click', async () => {
      flushBtn.disabled = true;
      const prevTxt = flushBtn.textContent;
      flushBtn.textContent = '저장 중…';
      try {
        const res = typeof flushSaveState === 'function' ? await flushSaveState({ forceToast: true }) : { ok: true };
        if (typeof refreshStorageStatusUI === 'function') refreshStorageStatusUI(true);
        if (res && res.ok) {
          const sz = typeof formatStorageBytes === 'function' ? formatStorageBytes(res.bytes) : '';
          showToast(`저장소 점검 및 즉시 저장 완료 (${res.engine === 'indexeddb' ? 'IndexedDB' : 'localStorage'}${sz ? ` · ${sz}` : ''})`);
        } else {
          showToast(`저장 실패: ${(res && res.error) || '저장소 오류'}`, { type: 'error', duration: 5400 });
        }
      } finally {
        flushBtn.disabled = false;
        flushBtn.textContent = prevTxt;
      }
    });
  }

  const clearLegacyBtn = document.getElementById('storageClearLegacyLsBtn');
  if (clearLegacyBtn && !clearLegacyBtn._boundStorage) {
    clearLegacyBtn._boundStorage = true;
    clearLegacyBtn.addEventListener('click', async () => {
      if (!confirm('IndexedDB에 데이터가 안전하게 보관 중입니다. 구버전 localStorage 사본을 비워 브라우저 여유 공간(API 키 등)을 확보하시겠습니까?')) return;
      clearLegacyBtn.disabled = true;
      try {
        const res = typeof clearLegacyLocalStorageCopy === 'function'
          ? await clearLegacyLocalStorageCopy()
          : { ok: false, error: '지원되지 않음' };
        if (typeof refreshStorageStatusUI === 'function') refreshStorageStatusUI(true);
        if (res && res.ok) {
          const freed = typeof formatStorageBytes === 'function' ? formatStorageBytes(res.freedBytes) : '';
          showToast(`구버전 localStorage 사본(${freed})을 정리했습니다.`);
        } else {
          showToast(`정리 실패: ${(res && res.error) || '오류 발생'}`, { type: 'error', duration: 4800 });
        }
      } finally {
        clearLegacyBtn.disabled = false;
      }
    });
  }
}

function bindStorageLifecycleFlush() {
  const triggerFlush = () => {
    if (typeof storageRuntime !== 'undefined' && storageRuntime.dirty && typeof flushSaveState === 'function') {
      flushSaveState({ immediate: true });
    }
  };
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') triggerFlush();
  });
  window.addEventListener('pagehide', triggerFlush);
  window.addEventListener('beforeunload', triggerFlush);
}

// v37.30: 앱을 켜 둔 채 자정이 지난 뒤 복귀(visibilitychange/focus/pageshow)할 때만 오늘 날짜로 자동 전환
// (같은 날 내부에서 사용자가 과거 날짜를 수동 조회할 때는 덮어쓰지 않음)
function bindDateAutoSyncLifecycle() {
  if (typeof window === 'undefined' || window._dateAutoSyncBound) return;
  window._dateAutoSyncBound = true;
  const checkRealTodayRollover = () => {
    if (typeof storageRuntime !== 'undefined' && !storageRuntime.ready) return;
    if (typeof syncAppDateToTodayIfNeeded === 'function') {
      syncAppDateToTodayIfNeeded(false, { recompute: true, save: true, render: true, toast: true });
    }
  };
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') checkRealTodayRollover();
  });
  window.addEventListener('focus', checkRealTodayRollover);
  window.addEventListener('pageshow', checkRealTodayRollover);
}

// Initial async boot (IndexedDB load + auto-migration from legacy localStorage)
async function bootApp() {
  const overlay = document.getElementById('idbBootOverlay');
  let overlayTimer = null;
  if (overlay) {
    overlayTimer = setTimeout(() => {
      overlay.classList.add('show');
    }, 150);
  }

  let bootRes = { engine: 'localstorage', migratedFromLS: false, error: '' };
  try {
    if (typeof initStorageEngine === 'function') {
      bootRes = await initStorageEngine();
    }
  } catch (e) {
    bootRes = { engine: 'localstorage', migratedFromLS: false, error: String(e) };
  } finally {
    if (overlayTimer) clearTimeout(overlayTimer);
    if (overlay) overlay.classList.remove('show');
  }

  // v37.30: IndexedDB 로드 완료 직후 실제 오늘 날짜로 기준일 자동 동기화
  const dateSyncedOnBoot = typeof syncAppDateToTodayIfNeeded === 'function'
    ? syncAppDateToTodayIfNeeded(true, { recompute: false, save: false, render: false })
    : false;

  // Re-sync 03-dashboard.js top-level date wheel variables after IndexedDB state is loaded
  if (typeof tempYear !== 'undefined' && state && state.currentYear) tempYear = state.currentYear;
  if (typeof tempMonth !== 'undefined' && state && state.currentMonth) tempMonth = state.currentMonth;
  if (typeof tempDay !== 'undefined' && state && state.currentDay) tempDay = state.currentDay;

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
  if (dateSyncedOnBoot && typeof saveState === 'function') saveState();
  renderAll();
  if (typeof initMobileSimpleModeOnBoot === 'function') initMobileSimpleModeOnBoot();
  if (typeof initFirebaseCloudSyncOnBoot === 'function') initFirebaseCloudSyncOnBoot();
  updateExpInstallmentLock();
  updateExpBenefitAndPreview();
  updateIncPreview();
  updateDebtPreview();
  updateAssetPreview();

  bindStorageManagementButtons();
  bindStorageLifecycleFlush();
  bindDateAutoSyncLifecycle();

  if (bootRes.migratedFromLS) {
    showToast('기존 데이터를 IndexedDB 대용량 저장소로 안전하게 이관했습니다.', { duration: 3600 });
  } else if (bootRes.engine === 'localstorage' && bootRes.error) {
    showToast('IndexedDB를 사용할 수 없어 localStorage 폴백 모드로 실행 중입니다. (.txt 백업 권장)', { type: 'warn', duration: 4200 });
  }
}

bootApp();

/* ================= PWA SERVICE WORKER REGISTRATION ================= */
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}
