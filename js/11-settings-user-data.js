/* js/11-settings-user-data.js — 설정: 사용자 관리, 세율·기준비율, Gemini API 키 설정, 데이터 백업·복원·초기화 */

/* ================= 5-C. USER MANAGEMENT MODAL (사용자 등록 · 수정 · 삭제 · 순서변경) ================= */
let userModalEditingId = null;
let userModalSelectedColor = USER_COLOR_PALETTE[0];

function renderUserColorPicker() {
  const el = document.getElementById('userColorPicker');
  if (!el) return;
  el.innerHTML = USER_COLOR_PALETTE.map(hex => `
    <button type="button" class="user-color-swatch ${userModalSelectedColor === hex ? 'selected' : ''}" data-ucolor="${hex}" style="background:${hex};" title="${hex}"></button>
  `).join('');
  el.querySelectorAll('[data-ucolor]').forEach(btn => {
    btn.addEventListener('click', () => {
      userModalSelectedColor = btn.dataset.ucolor;
      renderUserColorPicker();
    });
  });
}

function resetUserModalEditState() {
  userModalEditingId = null;
  document.getElementById('userModalEditBanner').style.display = 'none';
  document.getElementById('userModalCancelEditBtn').style.display = 'none';
  document.getElementById('userModalSubmitBtn').textContent = '등록';
  document.getElementById('userModalNameInput').value = '';
  document.getElementById('userModalNoteInput').value = '';
  ensureUsersList(state);
  userModalSelectedColor = USER_COLOR_PALETTE[state.users.length % USER_COLOR_PALETTE.length];
  renderUserColorPicker();
}

function propagateUserRename(oldName, newName) {
  if (!oldName || oldName === newName) return;
  if (selectedUserFilter.has(oldName)) {
    selectedUserFilter.delete(oldName);
    selectedUserFilter.add(newName);
  }
  (state.expenseTransactions || []).forEach(tx => { if (tx.user === oldName) tx.user = newName; });
  (state.incomeTransactions || []).forEach(tx => { if (tx.user === oldName) tx.user = newName; });
  (state.virtualIncomeTransactions || []).forEach(tx => { if (tx.user === oldName) tx.user = newName; });
  (state.leaseContracts || []).forEach(l => { if (l.user === oldName) l.user = newName; });
  (state.fxTransactions || []).forEach(f => { if (f.user === oldName) f.user = newName; });
  (state.debtTransactions || []).forEach(tx => { if (tx.debtor === oldName) tx.debtor = newName; });
  (state.assetTransactions || []).forEach(tx => { if (tx.owner === oldName) tx.owner = newName; });
  (state.payrollRecords || []).forEach(p => { if (p.user === oldName) p.user = newName; });
}

function countUserTransactions(userName) {
  let cnt = 0;
  (state.expenseTransactions || []).forEach(t => { if (t.user === userName) cnt++; });
  (state.incomeTransactions || []).forEach(t => { if (t.user === userName) cnt++; });
  (state.debtTransactions || []).forEach(t => { if (t.debtor === userName) cnt++; });
  (state.assetTransactions || []).forEach(t => { if (t.owner === userName) cnt++; });
  (state.payrollRecords || []).forEach(p => { if (p.user === userName) cnt++; });
  return cnt;
}

function renderUserSettingsModal() {
  ensureUsersList(state);
  renderUserColorPicker();

  const listEl = document.getElementById('userModalList');
  const items = state.users || [];
  document.getElementById('userModalListCount').textContent = `총 ${items.length}명`;

  if (!items.length) {
    listEl.innerHTML = `<div class="cat-empty-hint">등록된 사용자가 없습니다.</div>`;
    return;
  }

  listEl.innerHTML = items.map((u, idx) => {
    const isEditing = userModalEditingId === u.id;
    const txCnt = countUserTransactions(u.name);
    const ordBtns = `
      <span class="mgr-ord-group">
        <button type="button" class="mgr-ord-btn" data-user-move="-1" data-user-idx="${idx}" ${idx === 0 ? 'disabled' : ''} title="위로 이동">▲</button>
        <button type="button" class="mgr-ord-btn" data-user-move="1" data-user-idx="${idx}" ${idx === items.length - 1 ? 'disabled' : ''} title="아래로 이동">▼</button>
      </span>
    `;
    return `
      <div class="cat-mgr-item ${isEditing ? 'editing-row' : ''}">
        <div class="cat-mgr-main">
          <div class="cat-mgr-name-row">
            <span class="user-dot" style="background:${u.color || '#2563eb'};"></span>
            <span class="cat-mgr-name">${escapeHtml(u.name)}</span>
            <span class="cat-mgr-count">거래 ${txCnt}건</span>
          </div>
          <div class="cat-mgr-sub">${u.note ? escapeHtml(u.note) : '설명 없음'}</div>
        </div>
        <div class="cat-mgr-actions">
          ${ordBtns}
          <button type="button" class="btn-copy" data-user-edit="${u.id}">수정</button>
          <button type="button" class="btn-danger" data-user-del="${u.id}">삭제</button>
        </div>
      </div>
    `;
  }).join('');

  listEl.querySelectorAll('[data-user-move]').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      const idx = Number(btn.dataset.userIdx);
      const dir = Number(btn.dataset.userMove);
      if (moveArrayItem(state.users, idx, idx + dir)) {
        saveState();
        renderAll();
        renderUserSettingsModal();
      }
    });
  });

  listEl.querySelectorAll('[data-user-edit]').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      const target = items.find(u => u.id === btn.dataset.userEdit);
      if (!target) return;
      userModalEditingId = target.id;
      document.getElementById('userModalEditBanner').style.display = 'flex';
      document.getElementById('userModalEditBannerText').textContent = `'${target.name}' 사용자 수정 중`;
      document.getElementById('userModalCancelEditBtn').style.display = '';
      document.getElementById('userModalSubmitBtn').textContent = '수정 저장';
      document.getElementById('userModalNameInput').value = target.name || '';
      document.getElementById('userModalNoteInput').value = target.note || '';
      userModalSelectedColor = target.color || USER_COLOR_PALETTE[0];
      renderUserSettingsModal();
      document.getElementById('userModalNameInput').focus();
    });
  });

  listEl.querySelectorAll('[data-user-del]').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      if (items.length <= 1) {
        showToast('최소 1명의 사용자는 유지해야 합니다.');
        return;
      }
      const target = items.find(u => u.id === btn.dataset.userDel);
      if (!target) return;
      if (!confirm(`'${target.name}' 사용자를 삭제하시겠습니까?
(기존 입력 내역의 사용자 이름은 그대로 유지됩니다.)`)) return;
      state.users = state.users.filter(u => u.id !== target.id);
      selectedUserFilter.delete(target.name);
      if (userModalEditingId === target.id) resetUserModalEditState();
      saveState();
      renderAll();
      renderUserSettingsModal();
      showToast(`'${target.name}' 사용자가 삭제되었습니다.`);
    });
  });
}

document.getElementById('userModalCancelEditBtn').addEventListener('click', () => {
  resetUserModalEditState();
  renderUserSettingsModal();
});
document.getElementById('userModalCancelEditTopBtn').addEventListener('click', () => {
  resetUserModalEditState();
  renderUserSettingsModal();
});

document.getElementById('userModalForm').addEventListener('submit', e => {
  e.preventDefault();
  ensureUsersList(state);
  const name = document.getElementById('userModalNameInput').value.trim();
  const note = document.getElementById('userModalNoteInput').value.trim();
  if (!name) { showToast('사용자명을 입력하세요.'); return; }

  if (state.users.some(u => u.name === name && u.id !== userModalEditingId)) {
    showToast('이미 같은 이름의 사용자가 있습니다.');
    return;
  }

  if (userModalEditingId) {
    const target = state.users.find(u => u.id === userModalEditingId);
    if (target) {
      const oldName = target.name;
      target.name = name;
      target.note = note;
      target.color = userModalSelectedColor;
      propagateUserRename(oldName, name);
      showToast(`'${name}' 사용자가 수정되었습니다.`);
    }
  } else {
    state.users.push({
      id: `usr_${Date.now()}`,
      name,
      color: userModalSelectedColor,
      note
    });
    showToast(`'${name}' 사용자가 등록되었습니다.`);
  }

  saveState();
  resetUserModalEditState();
  renderAll();
  renderUserSettingsModal();
});

// Modal Open / Close Bindings for Settings Hub
function openSettingsModal(id) {
  document.getElementById(id).classList.add('open');
}
function closeSettingsModal(id) {
  document.getElementById(id).classList.remove('open');
}

document.getElementById('openCatSettingsBtn').addEventListener('click', () => {
  catModalL1Id = null;
  catModalL2Id = null;
  resetCatModalEditState();
  renderCategorySettingsModal();
  openSettingsModal('catSettingsModal');
});
document.getElementById('openAcctSettingsBtn').addEventListener('click', () => {
  acctModalInstId = null;
  acctModalProdId = null;
  resetAcctModalEditState();
  renderAccountSettingsModal();
  openSettingsModal('acctSettingsModal');
});
document.getElementById('openUserSettingsBtn').addEventListener('click', () => {
  resetUserModalEditState();
  renderUserSettingsModal();
  openSettingsModal('userSettingsModal');
});
function syncTaxRatesModalUI() {
  const tr = typeof getEffectiveTaxRates === 'function' ? getEffectiveTaxRates() : { domDividendTaxPct: 15.4, forDividendTaxPct: 15.0, lowDepositTaxPct: 1.4, finTaxThreshold: 20000000 };
  const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
  setVal('setDomDivTaxRateInput', tr.domDividendTaxPct);
  setVal('setForDivTaxRateInput', tr.forDividendTaxPct);
  setVal('setLowDepTaxRateInput', tr.lowDepositTaxPct);
  const thrEl = document.getElementById('setFinTaxThresholdInput');
  if (thrEl) {
    if (typeof setCommaVal === 'function') setCommaVal(thrEl, tr.finTaxThreshold, false);
    else thrEl.value = fmtNum(tr.finTaxThreshold);
  }
  setVal('setRentConvRateInput', Number(state.rentConversionRate ?? 0));
  setVal('setMileageUnitKrwInput', Number(tr.mileageUnitKrw ?? 15));
  const milIncChk = document.getElementById('setMileageIncludeNetWorthChk');
  if (milIncChk) milIncChk.checked = !!tr.includeMileageInNetWorth;

  const box = document.getElementById('retroDivTaxPreviewBox');
  const forBtn = document.getElementById('applyRetroForDivTaxBtn');
  const allBtn = document.getElementById('applyRetroAllDivTaxBtn');
  const undoBtn = document.getElementById('undoRetroDivTaxBtn');
  if (box && typeof previewRetroactiveDividendTaxFix === 'function') {
    const pv = previewRetroactiveDividendTaxFix();
    if (pv.totalCount > 0) {
      const parts = [];
      if (pv.foreignCount > 0) parts.push(`해외배당 <strong style="color:var(--col-asset);">${pv.foreignCount}건</strong> (예상 차감 -$${pv.foreignTaxUsd.toLocaleString('en-US', { maximumFractionDigits: 2 })} / 약 -${fmtNum(pv.foreignTaxKrw)}원)`);
      if (pv.domesticCount > 0) parts.push(`국내 일반계좌 <strong style="color:var(--col-purple);">${pv.domesticCount}건</strong> (예상 차감 약 -${fmtNum(pv.domesticTaxKrw)}원)`);
      box.innerHTML = `보정 대상: ${parts.join(' · ')}`;
    } else {
      box.innerHTML = `<span style="color:var(--col-income);">✓ 미차감 과세 배당 내역이 없습니다. (모든 대상 반영 완료)</span>`;
    }
    if (forBtn) forBtn.disabled = pv.foreignCount === 0;
    if (allBtn) allBtn.disabled = pv.totalCount === 0;
    if (undoBtn) undoBtn.style.display = pv.undoCount > 0 ? '' : 'none';
  }
}

document.getElementById('openRentSettingsBtn').addEventListener('click', () => {
  syncTaxRatesModalUI();
  openSettingsModal('rentRateSettingsModal');
});
document.getElementById('openDataSettingsBtn').addEventListener('click', () => {
  initDataManagementModal();
  openSettingsModal('dataSettingsModal');
});

function populateGeminiModelSelect(modelsList, selectedModel) {
  const modSel = document.getElementById('geminiApiModelSelect');
  if (!modSel) return;
  const baseList = Array.isArray(modelsList) && modelsList.length ? modelsList : FALLBACK_GEMINI_MODELS;
  const uniq = [...new Set(baseList)];
  if (selectedModel && selectedModel !== 'auto' && !uniq.includes(selectedModel)) {
    uniq.unshift(selectedModel);
  }
  modSel.innerHTML = `<option value="auto">자동 선택 (권장 · 사용 가능 최신 모델 자동 매칭)</option>`
    + uniq.map(m => `<option value="${m}">${m}</option>`).join('');
  modSel.value = selectedModel || 'auto';
}

function openApiSettingsModal() {
  const cfg = loadGeminiApiConfig();
  const keyInp = document.getElementById('geminiApiKeyInput');
  const msgEl = document.getElementById('apiCfgTestMsg');
  if (keyInp) {
    keyInp.value = cfg.apiKey;
    keyInp.classList.add('api-key-masked');
  }
  const visBtn = document.getElementById('toggleApiKeyVisBtn');
  if (visBtn) visBtn.textContent = '보기';
  populateGeminiModelSelect(FALLBACK_GEMINI_MODELS, cfg.model || 'auto');
  if (msgEl) {
    const resolvedInfo = (cfg.model === 'auto' && cfg.resolvedModel) ? ` (자동 매칭: ${cfg.resolvedModel})` : '';
    msgEl.textContent = cfg.apiKey ? `저장된 API 키가 있습니다.${resolvedInfo}` : 'API 키를 입력하고 저장하세요.';
  }
  const proxyInp = document.getElementById('customProxyUrlInput');
  const proxyMsg = document.getElementById('proxyUrlTestMsg');
  const savedProxy = loadCustomProxyUrl();
  if (proxyInp) proxyInp.value = savedProxy;
  if (proxyMsg) {
    proxyMsg.textContent = savedProxy
      ? '저장된 개인 중계 프록시가 미국주식·배당·실거래가 조회에 우선 사용됩니다.'
      : '미설정 시 공용 프록시를 사용합니다. (미국주식·실거래가 조회 시 Workers URL 등록 권장)';
  }
  const dgInp = document.getElementById('dataGoKrKeyInput');
  const dgVis = document.getElementById('toggleDataGoKrVisBtn');
  const dgMsg = document.getElementById('dataGoKrTestMsg');
  const savedDgKey = loadDataGoKrApiKey();
  if (dgInp) {
    dgInp.value = savedDgKey;
    dgInp.classList.add('api-key-masked');
  }
  if (dgVis) dgVis.textContent = '보기';
  if (dgMsg) {
    dgMsg.textContent = savedDgKey
      ? '저장된 공공데이터포털 서비스 키가 있습니다.'
      : '국토부 아파트·오피스텔 실거래가 조회 시 서비스 키를 입력하세요.';
  }
  openSettingsModal('apiSettingsModal');
}

document.getElementById('openApiSettingsBtn').addEventListener('click', openApiSettingsModal);

document.getElementById('toggleApiKeyVisBtn').addEventListener('click', () => {
  const inp = document.getElementById('geminiApiKeyInput');
  const btn = document.getElementById('toggleApiKeyVisBtn');
  const isMasked = inp.classList.toggle('api-key-masked');
  btn.textContent = isMasked ? '보기' : '숨김';
});

const refreshApiModelsBtnEl = document.getElementById('refreshApiModelsBtn');
if (refreshApiModelsBtnEl) {
  refreshApiModelsBtnEl.addEventListener('click', async () => {
    const k = document.getElementById('geminiApiKeyInput').value.trim();
    const msgEl = document.getElementById('apiCfgTestMsg');
    if (!k) { msgEl.innerHTML = `<span style="color:var(--col-expense);">먼저 API 키를 입력하세요.</span>`; return; }
    refreshApiModelsBtnEl.disabled = true;
    msgEl.innerHTML = `<span style="color:var(--col-asset);">내 API 키로 사용 가능한 모델 목록을 불러오는 중...</span>`;
    try {
      const models = await fetchAvailableGeminiModels(k);
      if (!models.length) throw new Error('사용 가능한 Gemini 모델이 없습니다.');
      const curSel = document.getElementById('geminiApiModelSelect').value || 'auto';
      populateGeminiModelSelect(models, curSel);
      msgEl.innerHTML = `<span style="color:var(--col-income);">✓ 사용 가능 모델 ${models.length}개를 불러왔습니다. (최신 권장: ${models[0]})</span>`;
    } catch (err) {
      msgEl.innerHTML = `<span style="color:var(--col-expense);">${escapeHtml(err.message)}</span>`;
    } finally {
      refreshApiModelsBtnEl.disabled = false;
    }
  });
}

document.getElementById('saveApiCfgBtn').addEventListener('click', () => {
  const k = document.getElementById('geminiApiKeyInput').value.trim();
  const m = document.getElementById('geminiApiModelSelect').value || 'auto';
  saveGeminiApiConfig(k, m, m === 'auto' ? '' : m);
  document.getElementById('apiCfgTestMsg').innerHTML = k
    ? `<span style="color:var(--col-income);">✓ 브라우저 로컬에 저장되었습니다. (${m === 'auto' ? '자동 선택' : m})</span>`
    : `<span style="color:var(--text-muted);">API 키가 비워졌습니다.</span>`;
  showToast(k ? 'Gemini API 설정이 저장되었습니다.' : 'API 키가 해제되었습니다.');
});

document.getElementById('clearApiCfgBtn').addEventListener('click', () => {
  saveGeminiApiConfig('', 'auto', '');
  document.getElementById('geminiApiKeyInput').value = '';
  document.getElementById('apiCfgTestMsg').textContent = '저장된 API 키가 삭제되었습니다.';
  showToast('API 키가 삭제되었습니다.');
});

const saveProxyUrlBtnEl = document.getElementById('saveProxyUrlBtn');
if (saveProxyUrlBtnEl) {
  saveProxyUrlBtnEl.addEventListener('click', () => {
    const raw = (document.getElementById('customProxyUrlInput').value || '').trim();
    const msgEl = document.getElementById('proxyUrlTestMsg');
    if (raw && !/^https?:\/\//i.test(raw)) {
      if (msgEl) msgEl.innerHTML = `<span style="color:var(--col-expense);">https:// 로 시작하는 올바른 주소를 입력하세요.</span>`;
      return;
    }
    const saved = saveCustomProxyUrl(raw);
    document.getElementById('customProxyUrlInput').value = saved;
    if (msgEl) {
      msgEl.innerHTML = saved
        ? `<span style="color:var(--col-income);">✓ 저장되었습니다. 이제 미국주식·배당 조회 시 개인 프록시가 우선 적용됩니다.</span>`
        : `<span style="color:var(--text-muted);">프록시 주소가 비워졌습니다.</span>`;
    }
    showToast(saved ? '개인 중계 프록시 주소가 저장되었습니다.' : '프록시 주소가 해제되었습니다.');
  });
}

const clearProxyUrlBtnEl = document.getElementById('clearProxyUrlBtn');
if (clearProxyUrlBtnEl) {
  clearProxyUrlBtnEl.addEventListener('click', () => {
    saveCustomProxyUrl('');
    document.getElementById('customProxyUrlInput').value = '';
    const msgEl = document.getElementById('proxyUrlTestMsg');
    if (msgEl) msgEl.textContent = '저장된 프록시 주소가 삭제되었습니다.';
    showToast('프록시 주소가 삭제되었습니다.');
  });
}

const testProxyUrlBtnEl = document.getElementById('testProxyUrlBtn');
if (testProxyUrlBtnEl) {
  testProxyUrlBtnEl.addEventListener('click', async () => {
    const raw = (document.getElementById('customProxyUrlInput').value || '').trim().replace(/\/+$/, '');
    const msgEl = document.getElementById('proxyUrlTestMsg');
    if (!raw || !/^https?:\/\//i.test(raw)) {
      if (msgEl) msgEl.innerHTML = `<span style="color:var(--col-expense);">먼저 https:// 로 시작하는 Workers 주소를 입력하세요.</span>`;
      return;
    }
    testProxyUrlBtnEl.disabled = true;
    if (msgEl) msgEl.innerHTML = `<span style="color:var(--col-asset);">프록시로 미국주식(AAPL) 시세를 조회하는 중...</span>`;
    try {
      const testTarget = encodeURIComponent('https://query1.finance.yahoo.com/v8/finance/chart/AAPL?interval=1d&range=5d');
      const sep = raw.includes('?') ? '&' : '?';
      const data = await fetchJsonWithTimeout(`${raw}${sep}url=${testTarget}`, 6000, false);
      const meta = data && data.chart && data.chart.result && data.chart.result[0] && data.chart.result[0].meta;
      const price = meta && (meta.regularMarketPrice || meta.previousClose);
      if (!(price > 0)) throw new Error('시세 응답 형식이 올바르지 않습니다.');
      saveCustomProxyUrl(raw);
      if (msgEl) msgEl.innerHTML = `<span style="color:var(--col-income);">✓ 정상 연결 및 저장 완료! (AAPL 현재가 $${Number(price).toFixed(2)})</span>`;
      showToast(`프록시 연결 성공! (AAPL $${Number(price).toFixed(2)})`);
    } catch (err) {
      if (msgEl) msgEl.innerHTML = `<span style="color:var(--col-expense);">연결 실패: ${escapeHtml(err.message)}</span>`;
    } finally {
      testProxyUrlBtnEl.disabled = false;
    }
  });
}

const toggleDataGoKrVisBtnEl = document.getElementById('toggleDataGoKrVisBtn');
if (toggleDataGoKrVisBtnEl) {
  toggleDataGoKrVisBtnEl.addEventListener('click', () => {
    const inp = document.getElementById('dataGoKrKeyInput');
    if (!inp) return;
    const isMasked = inp.classList.toggle('api-key-masked');
    toggleDataGoKrVisBtnEl.textContent = isMasked ? '보기' : '숨김';
  });
}

const saveDataGoKrKeyBtnEl = document.getElementById('saveDataGoKrKeyBtn');
if (saveDataGoKrKeyBtnEl) {
  saveDataGoKrKeyBtnEl.addEventListener('click', () => {
    const k = (document.getElementById('dataGoKrKeyInput').value || '').trim();
    const saved = saveDataGoKrApiKey(k);
    const msgEl = document.getElementById('dataGoKrTestMsg');
    if (msgEl) {
      msgEl.innerHTML = saved
        ? `<span style="color:var(--col-income);">✓ 공공데이터포털 서비스 키가 브라우저 로컬에 저장되었습니다.</span>`
        : `<span style="color:var(--text-muted);">서비스 키가 비워졌습니다.</span>`;
    }
    showToast(saved ? '공공데이터포털 서비스 키가 저장되었습니다.' : '서비스 키가 해제되었습니다.');
  });
}

const clearDataGoKrKeyBtnEl = document.getElementById('clearDataGoKrKeyBtn');
if (clearDataGoKrKeyBtnEl) {
  clearDataGoKrKeyBtnEl.addEventListener('click', () => {
    saveDataGoKrApiKey('');
    const inp = document.getElementById('dataGoKrKeyInput');
    if (inp) inp.value = '';
    const msgEl = document.getElementById('dataGoKrTestMsg');
    if (msgEl) msgEl.textContent = '저장된 서비스 키가 삭제되었습니다.';
    showToast('공공데이터포털 서비스 키가 삭제되었습니다.');
  });
}

const testDataGoKrKeyBtnEl = document.getElementById('testDataGoKrKeyBtn');
if (testDataGoKrKeyBtnEl) {
  testDataGoKrKeyBtnEl.addEventListener('click', async () => {
    const k = (document.getElementById('dataGoKrKeyInput').value || '').trim();
    const msgEl = document.getElementById('dataGoKrTestMsg');
    if (!k) {
      if (msgEl) msgEl.innerHTML = `<span style="color:var(--col-expense);">먼저 공공데이터포털 서비스 키를 입력하세요.</span>`;
      return;
    }
    testDataGoKrKeyBtnEl.disabled = true;
    if (msgEl) msgEl.innerHTML = `<span style="color:var(--col-asset);">국토부 실거래가 API 연결 테스트 중...</span>`;
    try {
      const res = await fetchMolitRealEstateTrades({
        propType: '오피스텔',
        lawdCd: '41135',
        complexName: '',
        areaSqm: 0,
        months: 2,
        serviceKeyOverride: k
      });
      saveDataGoKrApiKey(k);
      if (msgEl) {
        msgEl.innerHTML = `<span style="color:var(--col-income);">✓ 정상 연결 및 저장 완료! (최근 2개월 분당구 오피스텔 실거래 ${res.totalInRegion}건 확인)</span>`;
      }
      showToast('공공데이터포털 실거래가 API 연결 성공!');
    } catch (err) {
      if (msgEl) msgEl.innerHTML = `<span style="color:var(--col-expense);">연결 실패: ${escapeHtml(err.message)}</span>`;
    } finally {
      testDataGoKrKeyBtnEl.disabled = false;
    }
  });
}

document.getElementById('testApiCfgBtn').addEventListener('click', async () => {
  const k = document.getElementById('geminiApiKeyInput').value.trim();
  const selectedM = document.getElementById('geminiApiModelSelect').value || 'auto';
  const msgEl = document.getElementById('apiCfgTestMsg');
  if (!k) { msgEl.innerHTML = `<span style="color:var(--col-expense);">먼저 API 키를 입력하세요.</span>`; return; }

  msgEl.innerHTML = `<span style="color:var(--col-asset);">실제 응답 가능한 모델을 확인하는 중...</span>`;
  try {
    // Also populate dropdown with live models in background
    fetchAvailableGeminiModels(k).then(ms => {
      if (ms.length) populateGeminiModelSelect(ms, document.getElementById('geminiApiModelSelect').value || selectedM);
    }).catch(() => {});

    const pingPayload = {
      contents: [{ parts: [{ text: 'OK' }] }],
      generationConfig: { maxOutputTokens: 4 }
    };
    const { model: workingModel, switchedFrom } = await callGeminiGenerateWithFallback(
      k,
      selectedM,
      pingPayload,
      tryingM => { msgEl.innerHTML = `<span style="color:var(--col-asset);">연결 테스트 중... (${tryingM})</span>`; }
    );

    if (selectedM === 'auto') {
      saveGeminiApiConfig(k, 'auto', workingModel);
    } else {
      saveGeminiApiConfig(k, workingModel, workingModel);
      populateGeminiModelSelect([workingModel, ...FALLBACK_GEMINI_MODELS], workingModel);
    }

    const note = (switchedFrom && switchedFrom !== workingModel)
      ? ` ('${switchedFrom}' 미지원 → '${workingModel}' 자동 적용)`
      : ` (${workingModel} 정상 작동)`;
    msgEl.innerHTML = `<span style="color:var(--col-income);">✓ 정상 연결되었습니다!${note}</span>`;
    showToast(`Gemini API 연결 성공! (${workingModel})`);
  } catch (err) {
    msgEl.innerHTML = `<span style="color:var(--col-expense);">연결 실패: ${escapeHtml(err.message)}</span>`;
  }
});

[
  ['closeCatSettingsModal', 'catSettingsModal'],
  ['closeAcctSettingsModal', 'acctSettingsModal'],
  ['closeRentSettingsModal', 'rentRateSettingsModal'],
  ['closeUserSettingsModal', 'userSettingsModal'],
  ['closeDataSettingsModal', 'dataSettingsModal'],
  ['closeTaxMappingModal', 'taxMappingModal'],
  ['closeApiSettingsModal', 'apiSettingsModal']
].forEach(([btnId, modalId]) => {
  document.getElementById(btnId).addEventListener('click', () => closeSettingsModal(modalId));
  document.getElementById(modalId).addEventListener('click', e => {
    if (e.target.id === modalId) closeSettingsModal(modalId);
  });
});

function renderSettings() {
  const convInp = document.getElementById('setRentConvRateInput');
  if (convInp) convInp.value = Number(state.rentConversionRate ?? 0);

  // Update Settings Icon Tile Summary Badges
  let l1Cnt = 0, l2Cnt = 0, l3Cnt = 0;
  ['income', 'expense', 'asset', 'debt'].forEach(sec => {
    (state.categories[sec] || []).forEach(c => {
      l1Cnt++;
      (c.subcategories || []).forEach(m => {
        l2Cnt++;
        l3Cnt += (m.items || []).length;
      });
    });
  });
  const catBadge = document.getElementById('tileCatSummary');
  if (catBadge) catBadge.textContent = `대 ${l1Cnt} · 중 ${l2Cnt} · 소 ${l3Cnt}`;

  const insts = state.accountHierarchy || [];
  let cardCoCnt = 0, cardProdCnt = 0, accCnt = 0;
  insts.forEach(i => {
    if (i.isCardCompany) {
      cardCoCnt++;
      cardProdCnt += (i.products || []).length;
    } else {
      (i.products || []).forEach(p => { accCnt += (p.accounts || []).length; });
    }
  });
  const acctBadge = document.getElementById('tileAcctSummary');
  if (acctBadge) acctBadge.textContent = `금융사 ${insts.length} · 계좌 ${accCnt} · 카드 ${cardProdCnt}`;

  const userBadge = document.getElementById('tileUserSummary');
  if (userBadge) userBadge.textContent = `사용자 ${(state.users || []).length}명`;

  const trBadge = typeof getEffectiveTaxRates === 'function' ? getEffectiveTaxRates() : { domDividendTaxPct: 15.4, forDividendTaxPct: 15.0 };
  const rentBadge = document.getElementById('tileRentSummary');
  const milUnitBadge = Number(trBadge.mileageUnitKrw ?? 15);
  if (rentBadge) rentBadge.textContent = `배당 ${trBadge.domDividendTaxPct}%/${trBadge.forDividendTaxPct}% · 전환 ${Number(state.rentConversionRate ?? 0)}% · 마일 ${milUnitBadge}원`;

  ensureTaxCategoryRules(state);
  const taxRuleCount = ['medical', 'transit', 'culture', 'market', 'education', 'donation', 'rent', 'excluded']
    .reduce((s, k) => s + ((state.taxCategoryRules[k] || []).length), 0);
  const taxMapBadge = document.getElementById('tileTaxMapSummary');
  if (taxMapBadge) taxMapBadge.textContent = taxRuleCount > 0 ? `매핑 ${taxRuleCount}개` : '미설정';

  refreshApiStatusBadges();
  refreshStorageStatusUI(false);
}

function refreshStorageStatusUI(withEstimate = false) {
  if (typeof getStorageStatusSnapshot !== 'function') return;
  const snap = getStorageStatusSnapshot();
  const fmtB = typeof formatStorageBytes === 'function' ? formatStorageBytes : (b => `${Math.round((Number(b) || 0) / 1024)} KB`);

  // 1) Settings hub tile badge
  const tileBadge = document.getElementById('tileDataSummary');
  if (tileBadge) {
    if (snap.lastError) {
      tileBadge.textContent = '저장 오류!';
      tileBadge.style.color = 'var(--col-expense)';
    } else if (snap.engine === 'indexeddb') {
      tileBadge.textContent = `IDB · ${fmtB(snap.utf8Bytes || snap.bytes)}`;
      tileBadge.style.color = '';
    } else if (snap.engine === 'localstorage') {
      tileBadge.textContent = `LS · ${fmtB(snap.bytes)}`;
      tileBadge.style.color = 'var(--col-debt)';
    } else {
      tileBadge.textContent = '백업/초기화';
      tileBadge.style.color = '';
    }
  }

  // 2) Storage status card inside Data Management Modal
  const card = document.getElementById('storageStatusCard');
  if (!card) return;

  const pillEl = document.getElementById('storageEnginePill');
  if (pillEl) {
    pillEl.classList.remove('idb', 'ls', 'err');
    if (snap.lastError) {
      pillEl.textContent = '저장 오류';
      pillEl.classList.add('err');
    } else if (snap.engine === 'indexeddb') {
      pillEl.textContent = 'IndexedDB 대용량';
      pillEl.classList.add('idb');
    } else if (snap.engine === 'localstorage') {
      pillEl.textContent = 'localStorage 폴백';
      pillEl.classList.add('ls');
    } else {
      pillEl.textContent = '초기화 중';
    }
  }

  const sizeEl = document.getElementById('storageSizeVal');
  if (sizeEl) {
    const dispSize = snap.engine === 'indexeddb' ? fmtB(snap.utf8Bytes || snap.bytes) : fmtB(snap.bytes);
    sizeEl.textContent = `${dispSize} (${snap.txCount.toLocaleString('ko-KR')}건)`;
  }

  const persistEl = document.getElementById('storagePersistVal');
  if (persistEl) {
    const pTxt = snap.persisted === true ? '영구보호' : (snap.persisted === false ? '일반보호' : '확인중');
    if (snap.quotaTotal && snap.quotaTotal > 0) {
      const usedTxt = fmtB(snap.quotaUsage || 0);
      const totTxt = fmtB(snap.quotaTotal);
      persistEl.textContent = `${pTxt} · ${usedTxt} / ${totTxt}`;
    } else {
      persistEl.textContent = pTxt;
    }
  }

  const timeEl = document.getElementById('storageLastSavedVal');
  if (timeEl) {
    if (snap.dirty) {
      timeEl.textContent = '저장 중…';
    } else if (snap.lastSavedAt) {
      const d = new Date(snap.lastSavedAt);
      const hh = String(d.getHours()).padStart(2, '0');
      const mm = String(d.getMinutes()).padStart(2, '0');
      const ss = String(d.getSeconds()).padStart(2, '0');
      timeEl.textContent = `최근 저장 ${hh}:${mm}:${ss}`;
    } else {
      timeEl.textContent = '정상 연결됨';
    }
  }

  const bMeta = typeof loadBackupMeta === 'function' ? loadBackupMeta() : {};
  const restAtEl = document.getElementById('storageLastRestoreVal');
  const restStampEl = document.getElementById('storageRestoredStampVal');
  const restFileEl = document.getElementById('storageRestoredFileVal');
  const lastExpEl = document.getElementById('storageLastExportVal');
  if (restAtEl) {
    restAtEl.textContent = bMeta.lastRestoredAt ? formatLocalDateTime(bMeta.lastRestoredAt) : '기록 없음';
  }
  if (restStampEl) {
    restStampEl.textContent = bMeta.restoredFileStamp || '-';
  }
  if (restFileEl) {
    restFileEl.textContent = bMeta.restoredFileName ? `파일: ${bMeta.restoredFileName}` : '파일: -';
    restFileEl.title = bMeta.restoredFileName || '';
  }
  if (lastExpEl) {
    lastExpEl.textContent = bMeta.lastExportedAt ? formatLocalDateTime(bMeta.lastExportedAt) : '-';
  }
  if (tileBadge && !snap.lastError && snap.engine === 'indexeddb' && bMeta.restoredFileStamp) {
    tileBadge.textContent = `IDB · 복구 ${bMeta.restoredFileStamp.slice(0, 14)}`;
  }

  const errBox = document.getElementById('storageErrorBox');
  if (errBox) {
    if (snap.lastError) {
      errBox.style.display = 'block';
      errBox.textContent = `⚠ ${snap.lastError} — 백업 탭에서 .txt 백업을 권장합니다.`;
    } else {
      errBox.style.display = 'none';
      errBox.textContent = '';
    }
  }

  const legacyRow = document.getElementById('storageLegacyRow');
  const legacyTxt = document.getElementById('storageLegacyText');
  if (legacyRow) {
    if (snap.engine === 'indexeddb' && snap.legacyLsExists) {
      legacyRow.style.display = 'flex';
      if (legacyTxt) {
        legacyTxt.textContent = `구버전 localStorage 사본 (${fmtB(snap.legacyLsBytes)}) — 정리 시 API키 등 공간 확보`;
      }
    } else {
      legacyRow.style.display = 'none';
    }
  }

  if (withEstimate && typeof refreshStorageQuotaEstimate === 'function') {
    refreshStorageQuotaEstimate().then(() => refreshStorageStatusUI(false)).catch(() => {});
  }
}

document.getElementById('saveRentConvRateBtn').addEventListener('click', () => {
  const domRate = Number(document.getElementById('setDomDivTaxRateInput') && document.getElementById('setDomDivTaxRateInput').value);
  const forRate = Number(document.getElementById('setForDivTaxRateInput') && document.getElementById('setForDivTaxRateInput').value);
  const lowRate = Number(document.getElementById('setLowDepTaxRateInput') && document.getElementById('setLowDepTaxRateInput').value);
  const finThr = parseNum(document.getElementById('setFinTaxThresholdInput') && document.getElementById('setFinTaxThresholdInput').value);
  const rentVal = Number(document.getElementById('setRentConvRateInput').value);
  const milInpEl = document.getElementById('setMileageUnitKrwInput');
  const milUnitVal = milInpEl ? Number(milInpEl.value) : 15;
  const milIncludeChk = !!(document.getElementById('setMileageIncludeNetWorthChk') && document.getElementById('setMileageIncludeNetWorthChk').checked);
  if (isNaN(domRate) || domRate < 0 || domRate > 100) { showToast('올바른 국내 배당·이자 세율(0~100%)을 입력하세요.'); return; }
  if (isNaN(forRate) || forRate < 0 || forRate > 100) { showToast('올바른 해외 배당 세율(0~100%)을 입력하세요.'); return; }
  if (isNaN(lowRate) || lowRate < 0 || lowRate > 100) { showToast('올바른 저율과세 세율(0~100%)을 입력하세요.'); return; }
  if (isNaN(finThr) || finThr < 0) { showToast('올바른 금융소득종합과세 기준금액을 입력하세요.'); return; }
  if (isNaN(rentVal) || rentVal < 0) { showToast('올바른 전월세전환율을 입력하세요.'); return; }
  if (isNaN(milUnitVal) || milUnitVal < 0 || milUnitVal > 10000) { showToast('올바른 마일리지 환산단가(0~10,000원/M)를 입력하세요.'); return; }

  state.taxRates = {
    domDividendTaxPct: domRate,
    forDividendTaxPct: forRate,
    lowDepositTaxPct: lowRate,
    finTaxThreshold: Math.round(finThr),
    mileageUnitKrw: milUnitVal,
    includeMileageInNetWorth: milIncludeChk
  };
  state.rentConversionRate = rentVal;
  recomputeAllDerivedLedgers();
  saveState();
  if (document.getElementById('debtCatSelect') && document.getElementById('debtCatSelect').value === '임대보증금') {
    setCommaVal('debtRateInput', rentVal, true);
    updateDebtPreview();
  }
  renderAll();
  syncTaxRatesModalUI();
  showToast(`세율·기준비율 저장 완료 (마일리지 ${milUnitVal}원/M · 순자산 ${milIncludeChk ? '합산' : '제외'})`);
});

const resetTaxRatesBtn = document.getElementById('resetTaxRatesDefaultBtn');
if (resetTaxRatesBtn) {
  resetTaxRatesBtn.addEventListener('click', () => {
    const def = typeof getDefaultTaxRates === 'function'
      ? getDefaultTaxRates()
      : { domDividendTaxPct: 15.4, forDividendTaxPct: 15.0, lowDepositTaxPct: 1.4, finTaxThreshold: 20000000, mileageUnitKrw: 15, includeMileageInNetWorth: false };
    state.taxRates = def;
    recomputeAllDerivedLedgers();
    saveState();
    renderAll();
    syncTaxRatesModalUI();
    showToast('세율·기준비율을 법정 기본값(15.4% / 15% / 1.4% / 2,000만원)으로 복원했습니다.');
  });
}

const bindRetroDivFixBtn = (btnId, scope, label) => {
  const btn = document.getElementById(btnId);
  if (!btn) return;
  btn.addEventListener('click', () => {
    if (typeof previewRetroactiveDividendTaxFix !== 'function' || typeof applyRetroactiveDividendTaxFix !== 'function') return;
    const pv = previewRetroactiveDividendTaxFix();
    const targetCnt = scope === 'foreign' ? pv.foreignCount : pv.totalCount;
    const targetKrw = scope === 'foreign' ? pv.foreignTaxKrw : pv.totalTaxKrw;
    if (!(targetCnt > 0)) {
      showToast('보정할 미차감 배당 내역이 없습니다.');
      return;
    }
    const usdNote = (scope === 'foreign' || pv.foreignCount > 0) && pv.foreignTaxUsd > 0 ? ` (USD -$${pv.foreignTaxUsd.toLocaleString('en-US', { maximumFractionDigits: 2 })})` : '';
    if (!confirm(`${label} ${targetCnt}건에 원천징수세액 약 -${fmtNum(targetKrw)}원${usdNote}을 일괄 반영할까요?\n(계좌 예수금과 금융소득이 세후 실수령 기준으로 재계산되며, 언제든 되돌릴 수 있습니다.)`)) return;
    const res = applyRetroactiveDividendTaxFix(scope);
    renderAll();
    syncTaxRatesModalUI();
    showToast(`${label} ${res.updatedCount}건 세후 보정 완료 (차감 세액 -${fmtNum(res.totalTaxKrw)}원)`);
  });
};
bindRetroDivFixBtn('applyRetroForDivTaxBtn', 'foreign', '해외배당');
bindRetroDivFixBtn('applyRetroAllDivTaxBtn', 'all', '국내+해외 일반계좌 배당');

const undoRetroDivBtn = document.getElementById('undoRetroDivTaxBtn');
if (undoRetroDivBtn) {
  undoRetroDivBtn.addEventListener('click', () => {
    if (typeof undoRetroactiveDividendTaxFix !== 'function') return;
    if (!confirm('직전에 일괄 보정한 배당 원천징수 차감을 원래대로 되돌릴까요?')) return;
    const res = undoRetroactiveDividendTaxFix();
    renderAll();
    syncTaxRatesModalUI();
    showToast(`배당 일괄 보정 ${res.restoredCount}건을 원래대로 복원했습니다.`);
  });
}

function zeroAllDataOnly(targetState) {
  if (!targetState) return;
  targetState.secTransactions = [];
  targetState.expenseTransactions = [];
  targetState.incomeTransactions = [];
  targetState.debtTransactions = [];
  targetState.assetTransactions = [];
  targetState.leaseContracts = [];
  targetState.fxTransactions = [];
  targetState.fxRatesCache = {};
  targetState.fxRatesSyncedAt = '';
  targetState.virtualIncomeTransactions = [];
  targetState.autoDepositInterestTxs = [];
  targetState.payrollRecords = [];
  targetState.annualSalaryOverride = 0;
  targetState.taxExtraInputs = {};
  targetState.nationalPensionBase = { amount: 0, asOfDate: '', memo: '' };
  targetState.nationalPensionVoluntary = [];
  targetState.logs = [];
  targetState.lastPriceSync = null;
  targetState.secPriceCache = {};

  ['income', 'expense', 'asset', 'debt'].forEach(sec => {
    (targetState.categories[sec] || []).forEach(c => {
      c.history = {};
      if (c.baseHistory) c.baseHistory = {};
      c.reason = '';
    });
  });

  (targetState.paymentHierarchy || []).forEach(inst => {
    (inst.methods || []).forEach(m => {
      if (m.creditUsed !== undefined) m.creditUsed = 0;
      (m.products || []).forEach(p => {
        p.history = {};
        p.perfHistory = {};
        (p.benefitCategories || []).forEach(bc => {
          (bc.areas || []).forEach(a => { a.amount = 0; a.count = 0; });
        });
      });
    });
  });

  (targetState.accountHierarchy || []).forEach(inst => {
    (inst.products || []).forEach(p => {
      (p.accounts || []).forEach(acc => {
        acc.baseCash = 0;
        acc.baseYtdDeposit = 0;
        delete acc.isaTaxAnchor;
      });
    });
  });

  (targetState.assetDetails || []).forEach(grp => {
    if (grp.baseItems) grp.baseItems = [];
    grp.items = [];
    if (Array.isArray(grp.disposedItems)) grp.disposedItems = [];
    if (grp.nationalPensionTotal !== undefined) grp.nationalPensionTotal = 0;
    if (grp.accountMeta) grp.accountMeta = {};
    if (Array.isArray(grp.prepaidItems)) grp.prepaidItems = [];
    if (Array.isArray(grp.prepaidStats)) grp.prepaidStats = [];
    if (grp.prepaidTotalStats !== undefined) grp.prepaidTotalStats = null;
  });
}

function getEmptyState() {
  const empty = getDefaultState();
  ensureCategoryHierarchy(empty);
  zeroAllDataOnly(empty);
  syncAccountRegistryToApp(empty);
  return empty;
}

function clearSavedSettingsOnly(targetState) {
  if (!targetState) return;
  targetState.categories = {
    income: [],
    expense: [],
    asset: [],
    debt: []
  };
  targetState.accountHierarchy = [];
  targetState.paymentHierarchy = [];
  targetState.investAccounts = [];
  targetState.users = [];
  targetState.rentConversionRate = 0;
  targetState.taxRates = typeof getDefaultTaxRates === 'function' ? getDefaultTaxRates() : { domDividendTaxPct: 15.4, forDividendTaxPct: 15.0, lowDepositTaxPct: 1.4, finTaxThreshold: 20000000 };
  targetState.annualSalaryOverride = 0;
  targetState.salaryHistory = {};
  targetState.taxCategoryRules = getDefaultTaxCategoryRules();
  targetState.taxExtraInputs = {};
  targetState.subscriptions = [];
  targetState.subscriptionDismissed = [];
  targetState.cashflowConfig = { cmaAccountKey: '', creditLineId: '' };
}

function snapshotPresetSetup(curState) {
  if (!curState) return null;
  const clone = (v) => {
    try { return JSON.parse(JSON.stringify(v)); } catch (e) { return null; }
  };
  ensureTaxCategoryRules(curState);
  return {
    categories: clone(curState.categories),
    accountHierarchy: clone(curState.accountHierarchy),
    paymentHierarchy: clone(curState.paymentHierarchy),
    users: clone(curState.users),
    rentConvRate: curState.rentConversionRate,
    taxRates: clone(typeof ensureTaxRates === 'function' ? ensureTaxRates(curState) : curState.taxRates),
    taxCategoryRules: clone(curState.taxCategoryRules),
    annualSalaryOverride: Number(curState.annualSalaryOverride) || 0,
    salaryHistory: clone(typeof ensureSalaryHistory === 'function' ? ensureSalaryHistory(curState) : (curState.salaryHistory || {})),
    subscriptions: clone(Array.isArray(curState.subscriptions) ? curState.subscriptions : []),
    subscriptionDismissed: clone(Array.isArray(curState.subscriptionDismissed) ? curState.subscriptionDismissed : []),
    cashflowConfig: clone(curState.cashflowConfig && typeof curState.cashflowConfig === 'object' ? curState.cashflowConfig : { cmaAccountKey: '', creditLineId: '' })
  };
}

function applyPresetSetup(targetState, snap) {
  if (!targetState || !snap) return;
  if (snap.categories) targetState.categories = snap.categories;
  if (snap.accountHierarchy) targetState.accountHierarchy = snap.accountHierarchy;
  if (snap.paymentHierarchy) targetState.paymentHierarchy = snap.paymentHierarchy;
  if (snap.users) targetState.users = snap.users;
  if (typeof snap.rentConvRate === 'number' && !isNaN(snap.rentConvRate)) {
    targetState.rentConversionRate = snap.rentConvRate;
  }
  if (snap.taxRates && typeof snap.taxRates === 'object') {
    targetState.taxRates = snap.taxRates;
    if (typeof ensureTaxRates === 'function') ensureTaxRates(targetState);
  }
  if (snap.taxCategoryRules && typeof snap.taxCategoryRules === 'object') {
    targetState.taxCategoryRules = snap.taxCategoryRules;
    ensureTaxCategoryRules(targetState);
  }
  if (typeof snap.annualSalaryOverride === 'number' && snap.annualSalaryOverride > 0) {
    targetState.annualSalaryOverride = snap.annualSalaryOverride;
  }
  if (snap.salaryHistory && typeof snap.salaryHistory === 'object') {
    targetState.salaryHistory = snap.salaryHistory;
    if (typeof ensureSalaryHistory === 'function') ensureSalaryHistory(targetState);
  }
  if (Array.isArray(snap.subscriptions)) targetState.subscriptions = snap.subscriptions;
  if (Array.isArray(snap.subscriptionDismissed)) targetState.subscriptionDismissed = snap.subscriptionDismissed;
  if (snap.cashflowConfig && typeof snap.cashflowConfig === 'object') targetState.cashflowConfig = snap.cashflowConfig;
}

document.getElementById('clearAllDataBtn').addEventListener('click', async () => {
  if (!confirm('입력된 모든 데이터(지출·수입·증권·자산·부채·급여·잔액·이력)를 삭제하시겠습니까? (샘플 데이터는 복원되지 않습니다)')) return;
  const keepSetup = snapshotPresetSetup(state);
  state = getEmptyState();
  applyPresetSetup(state, keepSetup);
  zeroAllDataOnly(state);
  // Preserve Year-End Tax mapping & optional salary setting across data-only reset
  if (keepSetup && keepSetup.taxCategoryRules) {
    state.taxCategoryRules = keepSetup.taxCategoryRules;
    ensureTaxCategoryRules(state);
  }
  if (keepSetup && keepSetup.annualSalaryOverride > 0) {
    state.annualSalaryOverride = keepSetup.annualSalaryOverride;
  }
  ensureCategoryHierarchy(state);
  syncAccountRegistryToApp(state);
  recomputeAllDerivedLedgers();
  zeroAllDataOnly(state);
  if (keepSetup && keepSetup.annualSalaryOverride > 0) {
    state.annualSalaryOverride = keepSetup.annualSalaryOverride;
  }
  const saveRes = typeof flushSaveState === 'function' ? await flushSaveState({ forceToast: true }) : (saveState(), { ok: true });
  resetExpEditMode();
  resetIncEditMode();
  resetPayrollEditMode();
  resetDebtEditMode();
  resetAssetEditMode();
  resetSecEditMode();
  resetGenEditMode();
  renderAll();
  closeSettingsModal('dataSettingsModal');
  if (saveRes && !saveRes.ok) {
    showToast(`초기화 후 저장 실패: ${saveRes.error || '저장소 오류'}`, { type: 'error', duration: 5400 });
  } else {
    showToast('입력된 모든 데이터가 삭제되었습니다.');
  }
});

document.getElementById('resetDataBtn').addEventListener('click', async () => {
  if (!confirm('저장된 모든 설정 데이터(계좌·카드·분류·사용자·연말정산·세율·기준비율)를 삭제하시겠습니까?')) return;
  clearSavedSettingsOnly(state);
  const saveRes = typeof flushSaveState === 'function' ? await flushSaveState({ forceToast: true }) : (saveState(), { ok: true });
  renderAll();
  closeSettingsModal('dataSettingsModal');
  if (saveRes && !saveRes.ok) {
    showToast(`설정 초기화 후 저장 실패: ${saveRes.error || '저장소 오류'}`, { type: 'error', duration: 5400 });
  } else {
    showToast('저장된 모든 설정 데이터가 삭제되었습니다. 백업본으로 복원하세요.');
  }
});

/* ================= 5-C. DATA MANAGEMENT: SETTINGS TEXT BACKUP & TX .TXT EXPORT/RESTORE (v26) ================= */
const DATA_TX_META = {
  expense:    { label: '지출', key: 'expenseTransactions', dateField: 'date' },
  income:     { label: '수입', key: 'incomeTransactions',  dateField: 'date' },
  securities: { label: '증권', key: 'secTransactions',     dateField: 'date' },
  asset:      { label: '자산', key: 'assetTransactions',   dateField: 'date' },
  debt:       { label: '부채', key: 'debtTransactions',    dateField: 'startDate' },
  payroll:    { label: '급여명세서', key: 'payrollRecords', dateField: 'payDate' },
  lease:      { label: '임대계약', key: 'leaseContracts',   dateField: 'startDate' },
  fx:         { label: '외화환전', key: 'fxTransactions',   dateField: 'date' }
};
const ALL_TX_TYPES = ['expense', 'income', 'securities', 'asset', 'debt', 'payroll', 'lease', 'fx'];

let selectedExportCats = new Set(ALL_TX_TYPES);
let dataExpStartIso = '';
let dataExpEndIso = '';
let pendingImportTxPayload = null;
let pendingImportFileName = '';
const BACKUP_META_STORAGE_KEY = 'smartview_backup_meta_v1';

function loadBackupMeta() {
  try {
    const raw = localStorage.getItem(BACKUP_META_STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch (e) {
    return {};
  }
}

function saveBackupMeta(patch) {
  const next = Object.assign({}, loadBackupMeta(), patch || {});
  try {
    localStorage.setItem(BACKUP_META_STORAGE_KEY, JSON.stringify(next));
  } catch (e) {}
  return next;
}

function formatLocalDateTime(isoStr, withSec = false) {
  if (!isoStr) return '';
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return '';
  const y = String(d.getFullYear()).slice(2);
  const mo = pad2(d.getMonth() + 1);
  const day = pad2(d.getDate());
  const hh = pad2(d.getHours());
  const mm = pad2(d.getMinutes());
  const ss = pad2(d.getSeconds());
  return withSec ? `${y}.${mo}.${day} ${hh}:${mm}:${ss}` : `${y}.${mo}.${day} ${hh}:${mm}`;
}

function parseBackupTimestampFromFilename(filename) {
  const name = String(filename || '');
  // 예: smartview_통합백업_20261222_073512.txt 또는 (1) 접미사 포함
  let m = name.match(/(20\d{2})(\d{2})(\d{2})[_-](\d{2})(\d{2})(\d{2})?/);
  if (m) {
    const [, y, mo, d, hh, mm, ss = ''] = m;
    return `${y.slice(2)}.${mo}.${d} ${hh}:${mm}${ss ? `:${ss}` : ''}`;
  }
  // 예: 2026-12-22_07-35-12
  m = name.match(/(20\d{2})[-.](\d{2})[-.](\d{2})[_ T-](\d{2})[-:](\d{2})(?:[-:](\d{2}))?/);
  if (m) {
    const [, y, mo, d, hh, mm, ss = ''] = m;
    return `${y.slice(2)}.${mo}.${d} ${hh}:${mm}${ss ? `:${ss}` : ''}`;
  }
  return '';
}

function escBackupHtml(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function getBackupDateTimeStamp() {
  const now = new Date();
  return `${now.getFullYear()}${pad2(now.getMonth() + 1)}${pad2(now.getDate())}_${pad2(now.getHours())}${pad2(now.getMinutes())}${pad2(now.getSeconds())}`;
}

function downloadTextFile(filename, content) {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, 100);
}

const ALL_SETTINGS_SECTIONS = ['categories', 'accounts', 'users', 'tax'];
const SETTINGS_SECTION_LABELS = { categories: '분류', accounts: '계좌', users: '사용자', tax: '연말정산' };
const selectedSettingsCats = new Set(ALL_SETTINGS_SECTIONS);

function setDataSubTab(tabKey) {
  document.querySelectorAll('#dataSubTabs .data-sub-tab').forEach(b => {
    b.classList.toggle('active', b.dataset.dsub === tabKey);
  });
  ['backup', 'restore', 'reset'].forEach(k => {
    const panel = document.getElementById(`data-sub-${k}`);
    if (panel) panel.classList.toggle('active', k === tabKey);
  });
  if (tabKey === 'backup') {
    renderVaultBackupCard();
    updateFullBackupSummary();
    updateSettingsExportSummary();
    updateTxExportSummary();
  }
}

document.querySelectorAll('#dataSubTabs .data-sub-tab').forEach(btn => {
  btn.addEventListener('click', () => setDataSubTab(btn.dataset.dsub));
});

function updateSettingsExportPillsUI() {
  const allSelected = ALL_SETTINGS_SECTIONS.every(k => selectedSettingsCats.has(k));
  document.querySelectorAll('#dataExportSetPills .data-cat-pill').forEach(btn => {
    const k = btn.dataset.setcat;
    if (k === 'all') btn.classList.toggle('active', allSelected);
    else btn.classList.toggle('active', selectedSettingsCats.has(k));
  });
}

function updateSettingsExportSummary() {
  const el = document.getElementById('dataSetMatchSummary');
  if (!el) return;
  if (!selectedSettingsCats.size) {
    el.innerHTML = `<span style="color:var(--col-expense);">백업할 기본설정 항목을 1개 이상 선택하세요.</span>`;
    return;
  }
  const parts = [];
  if (selectedSettingsCats.has('categories')) {
    const cnt = ['income', 'expense', 'asset', 'debt'].reduce((s, sec) => s + ((state.categories[sec] || []).length), 0);
    parts.push(`분류 ${cnt}개`);
  }
  if (selectedSettingsCats.has('accounts')) {
    parts.push(`계좌/금융사 ${(state.accountHierarchy || []).length}개(전환율)`);
  }
  if (selectedSettingsCats.has('users')) {
    parts.push(`사용자 ${(state.users || []).length}명`);
  }
  if (selectedSettingsCats.has('tax')) {
    ensureTaxCategoryRules(state);
    const taxCnt = ['insurance', 'medical', 'transit', 'culture', 'market', 'education', 'donation', 'rent', 'excluded']
      .reduce((s, k) => s + ((state.taxCategoryRules[k] || []).length), 0);
    const kwCnt = (state.taxCategoryRules.marketKeywords || []).length;
    const extraYrs = Object.keys(state.taxExtraInputs || {}).length;
    parts.push(`연말정산 ${taxCnt}개(키워드 ${kwCnt}${extraYrs > 0 ? ` · 추가입력 ${extraYrs}년` : ''} · 세율 포함)`);
  }
  el.innerHTML = `<span>대상: <strong style="color:var(--col-teal);">${parts.join(' · ')}</strong></span><span style="font-size:11px; color:var(--text-muted);">.txt 파일</span>`;
}


/* ================= 5-D. 2단 키(DEK/KEK) + 복구키 백업 암호화 금고 UI (v37.46) ================= */
let _vaultDrawerMode = null;          // null | 'setup' | 'unlock' | 'manage'
let _vaultManageSubTab = 'pw';        // 'pw' | 'rk' | 'reset'
let _vaultUnlockMode = 'password';    // 'password' | 'recovery'
let _vaultChangeCurMode = 'password'; // 'password' | 'recovery'
let _vaultFreshRecoveryKey = '';      // 방금 발급·재발급된 복구키 (확인 전까지 1회 표시)
let _pendingEncryptedExportJob = null;// 잠금 해제 직후 이어서 실행할 백업 작업
let _pendingEncryptedEnvelope = null; // 복구 탭에서 선택된 암호화 봉투
let _pendingRestoreDecryptMode = 'password'; // 'password' | 'recovery'
let _pendingAdoptedVault = null;      // 복호화 성공 시 이 기기에 연동할 { keyringCandidate, dekKey }

function resetRestoreDecryptState() {
  _pendingEncryptedEnvelope = null;
  _pendingAdoptedVault = null;
  _pendingRestoreDecryptMode = 'password';
  const box = document.getElementById('importDecryptBox');
  if (box) {
    box.style.display = 'none';
    box.innerHTML = '';
    box.classList.remove('is-decrypted');
  }
}

function renderVaultBackupCard() {
  const slot = document.getElementById('vaultBackupCardSlot');
  if (!slot) return;

  if (typeof isCryptoVaultSupported !== 'function' || !isCryptoVaultSupported()) {
    slot.innerHTML = `
      <div class="vault-card is-plain-warn">
        <div class="vault-head">
          <span class="vault-title-wrap"><span>🔒 백업 암호화 (2단 키 · 복구키)</span><span class="vault-status-pill unset">지원 불가 환경</span></span>
        </div>
        <div class="vault-sub-note">현재 브라우저 환경에서는 Web Crypto API가 비활성화되어 평문 백업만 지원됩니다. (GitHub Pages HTTPS 또는 localhost에서 사용 가능)</div>
      </div>
    `;
    return;
  }

  const kr = loadVaultKeyring();
  const hasVault = !!kr;
  const unlocked = isVaultUnlocked();
  const encOn = hasVault && getEncryptExportPref();
  const rkHint = (kr && kr.slots && kr.slots.recovery && kr.slots.recovery.hint) || '';

  let freshRkHtml = '';
  if (_vaultFreshRecoveryKey) {
    freshRkHtml = `
      <div class="vault-recovery-box">
        <div style="font-size:12px; font-weight:800; color:var(--col-debt);">⚠️ 비상 복구키가 발급되었습니다 (지금 반드시 보관하세요)</div>
        <div style="font-size:11px; color:var(--text-sub); margin-top:2px; line-height:1.4;">
          비밀번호를 잊어버렸을 때 이 복구키로 백업을 복호화하거나 비밀번호를 재설정할 수 있습니다. 창을 닫으면 다시 확인할 수 없습니다.
        </div>
        <div class="vault-recovery-code" id="vaultFreshRkCode">${escBackupHtml(_vaultFreshRecoveryKey)}</div>
        <div style="display:flex; gap:6px; flex-wrap:wrap; justify-content:flex-end;">
          <button type="button" class="btn-mini" id="vaultCopyRkBtn">📋 복구키 복사</button>
          <button type="button" class="btn-mini accent" id="vaultDownloadRkBtn">💾 복구키 .txt 저장</button>
          <button type="button" class="btn-mini" id="vaultDismissRkBtn" style="border-color:var(--col-income); color:var(--col-income); font-weight:800;">✓ 보관 완료</button>
        </div>
      </div>
    `;
  }

  let drawerHtml = '';
  if (_vaultDrawerMode === 'setup') {
    drawerHtml = `
      <div class="vault-drawer">
        <div style="display:flex; justify-content:space-between; align-items:center;">
          <strong style="font-size:12px; color:var(--col-asset);">🔑 2단 키(DEK/KEK) · 비상 복구키 최초 설정</strong>
          <button type="button" class="btn-mini" id="vaultCloseDrawerBtn">닫기 ✕</button>
        </div>
        <div style="font-size:11px; color:var(--text-muted); line-height:1.45;">
          데이터 암호화 키(DEK)를 <strong>비밀번호</strong>와 <strong>28자리 비상 복구키</strong> 두 슬롯으로 각각 감싸 저장합니다. 비밀번호를 바꿔도 기존 DEK가 유지되어 향후 클라우드 동기화에도 그대로 호환됩니다.
        </div>
        <div class="vault-input-row">
          <div class="vault-field">
            <label for="vaultSetupPw1">백업 비밀번호 (8자 이상 · 12자+ 권장)</label>
            <input type="password" id="vaultSetupPw1" autocomplete="new-password" placeholder="영문·숫자·기호 조합" />
          </div>
          <div class="vault-field">
            <label for="vaultSetupPw2">비밀번호 확인</label>
            <input type="password" id="vaultSetupPw2" autocomplete="new-password" placeholder="비밀번호 재입력" />
          </div>
        </div>
        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
          <span style="font-size:10.5px; color:var(--text-muted);">평문 비밀번호·DEK는 브라우저에 저장되지 않습니다.</span>
          <button type="button" class="btn-mini accent" id="vaultDoSetupBtn" style="padding:5px 12px; background:var(--col-income); border-color:var(--col-income); color:#fff;">2단 키 생성 & 복구키 발급</button>
        </div>
      </div>
    `;
  } else if (_vaultDrawerMode === 'unlock' && hasVault) {
    const isRk = _vaultUnlockMode === 'recovery';
    const pendingMsg = _pendingEncryptedExportJob
      ? `<div style="font-size:11px; font-weight:800; color:var(--col-teal);">↳ 잠금 해제 후 '${escBackupHtml(_pendingEncryptedExportJob.toastLabel)}' 암호화 저장이 자동 실행됩니다.</div>`
      : '';
    drawerHtml = `
      <div class="vault-drawer">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; flex-wrap:wrap;">
          <div class="vault-seg">
            <button type="button" class="vault-seg-btn ${!isRk ? 'active' : ''}" data-vault-umode="password">비밀번호 잠금해제</button>
            <button type="button" class="vault-seg-btn ${isRk ? 'active' : ''}" data-vault-umode="recovery">복구키로 해제</button>
          </div>
          <button type="button" class="btn-mini" id="vaultCloseDrawerBtn">닫기 ✕</button>
        </div>
        ${pendingMsg}
        <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">
          <input type="${isRk ? 'text' : 'password'}" id="vaultUnlockSecretInp" autocomplete="current-password" placeholder="${isRk ? `복구키 입력 (${rkHint || 'SVRK-XXXX-...'})` : '백업 비밀번호 입력'}" style="flex:1; min-width:180px; padding:6px 9px; font-size:12px; font-weight:700; border:1px solid var(--border-strong); border-radius:7px; background:var(--surface); color:var(--text);" />
          <button type="button" class="btn-mini accent" id="vaultDoUnlockBtn" style="padding:6px 13px;">🔓 ${_pendingEncryptedExportJob ? '해제 & 백업 저장' : '잠금 해제'}</button>
        </div>
      </div>
    `;
  } else if (_vaultDrawerMode === 'manage' && hasVault) {
    let subHtml = '';
    if (_vaultManageSubTab === 'pw') {
      const useRk = _vaultChangeCurMode === 'recovery';
      subHtml = `
        <div style="display:flex; align-items:center; justify-content:space-between; gap:6px; flex-wrap:wrap;">
          <span style="font-size:11px; color:var(--text-muted);">기존 데이터키(DEK)를 유지한 채 비밀번호 슬롯만 안전하게 교체합니다.</span>
          <div class="vault-seg">
            <button type="button" class="vault-seg-btn ${!useRk ? 'active' : ''}" data-vault-cmode="password">현재 비밀번호</button>
            <button type="button" class="vault-seg-btn ${useRk ? 'active' : ''}" data-vault-cmode="recovery">복구키로 재설정</button>
          </div>
        </div>
        <div class="vault-field">
          <label for="vaultChgCurInp">${useRk ? `비상 복구키 입력 (${escBackupHtml(rkHint)})` : '현재 비밀번호'}</label>
          <input type="${useRk ? 'text' : 'password'}" id="vaultChgCurInp" placeholder="${useRk ? 'SVRK-XXXX-XXXX-...' : '현재 비밀번호 입력'}" />
        </div>
        <div class="vault-input-row">
          <div class="vault-field">
            <label for="vaultChgNew1">새 비밀번호 (8자 이상)</label>
            <input type="password" id="vaultChgNew1" autocomplete="new-password" placeholder="새 비밀번호" />
          </div>
          <div class="vault-field">
            <label for="vaultChgNew2">새 비밀번호 확인</label>
            <input type="password" id="vaultChgNew2" autocomplete="new-password" placeholder="새 비밀번호 재입력" />
          </div>
        </div>
        <div style="display:flex; justify-content:flex-end;">
          <button type="button" class="btn-mini accent" id="vaultDoChgPwBtn" style="padding:5px 12px;">비밀번호 변경 저장</button>
        </div>
      `;
    } else if (_vaultManageSubTab === 'rk') {
      subHtml = `
        <div style="font-size:11px; color:var(--text-muted); line-height:1.45;">
          기존 데이터키(DEK)를 유지한 채 <strong>새 비상 복구키</strong>를 발급합니다. (현재 복구키 힌트: <code>${escBackupHtml(rkHint || '-')}</code>)
        </div>
        <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">
          <input type="password" id="vaultRegenRkPwInp" placeholder="현재 비밀번호 입력" style="flex:1; min-width:170px; padding:6px 9px; font-size:12px; font-weight:700; border:1px solid var(--border-strong); border-radius:7px; background:var(--surface); color:var(--text);" />
          <button type="button" class="btn-mini accent" id="vaultDoRegenRkBtn" style="padding:6px 12px;">새 복구키 발급</button>
        </div>
      `;
    } else {
      subHtml = `
        <div style="font-size:11px; color:var(--text-muted); line-height:1.45;">
          이 기기에 저장된 암호화 금고 설정(<code>${escBackupHtml(kr.vaultId)}</code>)만 삭제합니다. 이미 다운로드한 암호화 백업 파일은 해당 시점의 비밀번호·복구키로 언제든 복구할 수 있습니다.
        </div>
        <div style="display:flex; gap:6px; justify-content:flex-end; flex-wrap:wrap;">
          ${unlocked ? `<button type="button" class="btn-mini" id="vaultDoLockNowBtn">🔒 지금 세션 잠그기</button>` : ''}
          <button type="button" class="btn-danger" id="vaultDoResetBtn" style="padding:5px 10px; font-size:11.5px;">금고 설정 삭제</button>
        </div>
      `;
    }

    drawerHtml = `
      <div class="vault-drawer">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; flex-wrap:wrap;">
          <div class="vault-seg">
            <button type="button" class="vault-seg-btn ${_vaultManageSubTab === 'pw' ? 'active' : ''}" data-vault-mtab="pw">비밀번호 변경</button>
            <button type="button" class="vault-seg-btn ${_vaultManageSubTab === 'rk' ? 'active' : ''}" data-vault-mtab="rk">복구키 재발급</button>
            <button type="button" class="vault-seg-btn ${_vaultManageSubTab === 'reset' ? 'active' : ''}" data-vault-mtab="reset">잠금 · 삭제</button>
          </div>
          <button type="button" class="btn-mini" id="vaultCloseDrawerBtn">닫기 ✕</button>
        </div>
        ${subHtml}
      </div>
    `;
  }

  if (!hasVault) {
    slot.innerHTML = `
      <div class="vault-card">
        <div class="vault-head">
          <span class="vault-title-wrap">
            <span>🔐 백업 암호화 금고 (2단 키 · 복구키)</span>
            <span class="vault-status-pill unset">미설정 · 평문 저장 중</span>
          </span>
          <div class="vault-actions-row">
            <button type="button" class="btn-mini accent" id="vaultOpenSetupBtn" style="padding:4px 10px;">암호화 키 설정</button>
          </div>
        </div>
        <div class="vault-sub-note">
          AES-256-GCM + gzip 압축(2단 DEK/KEK · 복구키)으로 백업 파일을 암호화합니다. 미설정 시 기존 평문 <code>.txt</code>로 저장됩니다.
        </div>
        ${drawerHtml}
      </div>
    `;
  } else {
    const cardCls = encOn ? 'vault-card is-active' : 'vault-card is-plain-warn';
    const statusPill = unlocked
      ? `<span class="vault-status-pill unlocked">세션 잠금해제</span>`
      : `<span class="vault-status-pill locked">잠김 (저장 시 1회 입력)</span>`;
    slot.innerHTML = `
      <div class="${cardCls}">
        <div class="vault-head">
          <span class="vault-title-wrap">
            <span>🔒 2단 키 암호화 금고</span>
            ${statusPill}
          </span>
          <div class="vault-actions-row">
            <button type="button" class="vault-enc-toggle ${encOn ? 'on' : ''}" id="vaultToggleEncPrefBtn" title="백업 저장 시 암호화 적용 여부 전환">
              ${encOn ? '암호화 저장 ON' : '평문 저장 (암호화 OFF)'}
            </button>
            ${!unlocked ? `<button type="button" class="btn-mini accent" id="vaultOpenUnlockBtn">🔓 잠금해제</button>` : ''}
            <button type="button" class="btn-mini" id="vaultOpenManageBtn">키 관리</button>
          </div>
        </div>
        <div class="vault-sub-note">
          ${encOn
            ? `AES-256-GCM + gzip 자동 암호화 · 복구키 힌트 <code>${escBackupHtml(rkHint || '-')}</code> · 향후 클라우드 E2EE 호환`
            : `<strong style="color:var(--col-debt);">주의:</strong> 암호화가 꺼져 있어 금융정보가 평문으로 저장됩니다. 다시 켜려면 위 버튼을 누르세요.`}
        </div>
        ${freshRkHtml}
        ${drawerHtml}
      </div>
    `;
  }

  // Bind vault card events
  const openSetupBtn = slot.querySelector('#vaultOpenSetupBtn');
  if (openSetupBtn) openSetupBtn.addEventListener('click', () => {
    _vaultDrawerMode = _vaultDrawerMode === 'setup' ? null : 'setup';
    renderVaultBackupCard();
    if (_vaultDrawerMode === 'setup') {
      const i1 = document.getElementById('vaultSetupPw1');
      if (i1) i1.focus();
    }
  });
  const closeDrawerBtn = slot.querySelector('#vaultCloseDrawerBtn');
  if (closeDrawerBtn) closeDrawerBtn.addEventListener('click', () => {
    _vaultDrawerMode = null;
    _pendingEncryptedExportJob = null;
    renderVaultBackupCard();
  });
  const toggleEncBtn = slot.querySelector('#vaultToggleEncPrefBtn');
  if (toggleEncBtn) toggleEncBtn.addEventListener('click', () => {
    const next = !getEncryptExportPref();
    setEncryptExportPref(next);
    renderVaultBackupCard();
    showToast(next ? '백업 암호화 저장이 켜졌습니다.' : '백업 암호화가 꺼졌습니다. (평문 저장 모드)', { type: next ? 'info' : 'warn' });
  });
  const openUnlockBtn = slot.querySelector('#vaultOpenUnlockBtn');
  if (openUnlockBtn) openUnlockBtn.addEventListener('click', () => {
    _pendingEncryptedExportJob = null;
    _vaultDrawerMode = _vaultDrawerMode === 'unlock' ? null : 'unlock';
    renderVaultBackupCard();
    if (_vaultDrawerMode === 'unlock') {
      const inp = document.getElementById('vaultUnlockSecretInp');
      if (inp) inp.focus();
    }
  });
  const openManageBtn = slot.querySelector('#vaultOpenManageBtn');
  if (openManageBtn) openManageBtn.addEventListener('click', () => {
    _pendingEncryptedExportJob = null;
    _vaultDrawerMode = _vaultDrawerMode === 'manage' ? null : 'manage';
    renderVaultBackupCard();
  });

  // Setup submit
  const doSetupBtn = slot.querySelector('#vaultDoSetupBtn');
  if (doSetupBtn) doSetupBtn.addEventListener('click', async () => {
    const p1 = (document.getElementById('vaultSetupPw1') && document.getElementById('vaultSetupPw1').value) || '';
    const p2 = (document.getElementById('vaultSetupPw2') && document.getElementById('vaultSetupPw2').value) || '';
    if (p1.length < 8) { showToast('비밀번호는 8자 이상 입력하세요.', { type: 'warn' }); return; }
    if (p1 !== p2) { showToast('비밀번호 확인이 일치하지 않습니다.', { type: 'warn' }); return; }
    doSetupBtn.disabled = true;
    doSetupBtn.textContent = '키 생성 중…';
    try {
      const res = await setupNewCryptoVault(p1);
      _vaultFreshRecoveryKey = res.recoveryKey;
      _vaultDrawerMode = null;
      renderVaultBackupCard();
      showToast('2단 암호화 키가 생성되었습니다. 화면의 비상 복구키를 꼭 보관하세요!', { duration: 4800 });
    } catch (err) {
      showToast(err.message || '암호화 키 생성 실패', { type: 'error', duration: 4800 });
      renderVaultBackupCard();
    }
  });

  // Fresh recovery key actions
  const copyRkBtn = slot.querySelector('#vaultCopyRkBtn');
  if (copyRkBtn) copyRkBtn.addEventListener('click', () => {
    if (typeof copyTextWithFallback === 'function') copyTextWithFallback(_vaultFreshRecoveryKey);
    showToast('비상 복구키가 클립보드에 복사되었습니다.');
  });
  const dlRkBtn = slot.querySelector('#vaultDownloadRkBtn');
  if (dlRkBtn) dlRkBtn.addEventListener('click', () => {
    const stamp = getBackupDateTimeStamp();
    const fname = `smartview_복구키_${stamp}.txt`;
    downloadTextFile(fname, buildRecoveryKeyDocumentText(_vaultFreshRecoveryKey, loadVaultKeyring()));
    showToast(`비상 복구키가 '${fname}' 파일로 저장되었습니다.`);
  });
  const disRkBtn = slot.querySelector('#vaultDismissRkBtn');
  if (disRkBtn) disRkBtn.addEventListener('click', () => {
    if (!confirm('비상 복구키를 안전한 곳에 보관하셨나요? 닫으면 다시 표시되지 않습니다.')) return;
    _vaultFreshRecoveryKey = '';
    renderVaultBackupCard();
  });

  // Unlock submit
  slot.querySelectorAll('[data-vault-umode]').forEach(btn => {
    btn.addEventListener('click', () => {
      _vaultUnlockMode = btn.dataset.vaultUmode === 'recovery' ? 'recovery' : 'password';
      renderVaultBackupCard();
      const inp = document.getElementById('vaultUnlockSecretInp');
      if (inp) inp.focus();
    });
  });
  const doUnlock = async () => {
    const inp = document.getElementById('vaultUnlockSecretInp');
    const btn = document.getElementById('vaultDoUnlockBtn');
    const secret = inp ? inp.value : '';
    if (btn) { btn.disabled = true; btn.textContent = '확인 중…'; }
    try {
      await unlockCryptoVaultSession(secret, _vaultUnlockMode);
      const pendingJob = _pendingEncryptedExportJob;
      _pendingEncryptedExportJob = null;
      _vaultDrawerMode = null;
      renderVaultBackupCard();
      if (pendingJob) {
        await finalizeAndDownloadBackup(pendingJob.payload, pendingJob.baseFilename, pendingJob.metaType, pendingJob.toastLabel, pendingJob.metaPreview);
      } else {
        showToast('암호화 금고가 잠금 해제되었습니다.');
      }
    } catch (err) {
      showToast(err.message || '잠금 해제 실패', { type: 'error', duration: 4200 });
      if (btn) { btn.disabled = false; btn.textContent = _pendingEncryptedExportJob ? '🔓 해제 & 백업 저장' : '🔓 잠금 해제'; }
      if (inp) inp.focus();
    }
  };
  const doUnlockBtn = slot.querySelector('#vaultDoUnlockBtn');
  if (doUnlockBtn) doUnlockBtn.addEventListener('click', doUnlock);
  const unlockInpEl = slot.querySelector('#vaultUnlockSecretInp');
  if (unlockInpEl) unlockInpEl.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); doUnlock(); } });

  // Manage sub-tabs
  slot.querySelectorAll('[data-vault-mtab]').forEach(btn => {
    btn.addEventListener('click', () => {
      _vaultManageSubTab = btn.dataset.vaultMtab || 'pw';
      renderVaultBackupCard();
    });
  });
  slot.querySelectorAll('[data-vault-cmode]').forEach(btn => {
    btn.addEventListener('click', () => {
      _vaultChangeCurMode = btn.dataset.vaultCmode === 'recovery' ? 'recovery' : 'password';
      renderVaultBackupCard();
    });
  });
  const doChgPwBtn = slot.querySelector('#vaultDoChgPwBtn');
  if (doChgPwBtn) doChgPwBtn.addEventListener('click', async () => {
    const curVal = (document.getElementById('vaultChgCurInp') && document.getElementById('vaultChgCurInp').value) || '';
    const n1 = (document.getElementById('vaultChgNew1') && document.getElementById('vaultChgNew1').value) || '';
    const n2 = (document.getElementById('vaultChgNew2') && document.getElementById('vaultChgNew2').value) || '';
    if (n1.length < 8) { showToast('새 비밀번호는 8자 이상 입력하세요.', { type: 'warn' }); return; }
    if (n1 !== n2) { showToast('새 비밀번호 확인이 일치하지 않습니다.', { type: 'warn' }); return; }
    doChgPwBtn.disabled = true;
    doChgPwBtn.textContent = '변경 중…';
    try {
      await changeCryptoVaultPassword(curVal, _vaultChangeCurMode, n1);
      _vaultDrawerMode = null;
      renderVaultBackupCard();
      showToast('백업 비밀번호가 변경되었습니다. (기존 데이터키 DEK 유지됨)');
    } catch (err) {
      showToast(err.message || '비밀번호 변경 실패', { type: 'error', duration: 4200 });
      renderVaultBackupCard();
    }
  });
  const doRegenRkBtn = slot.querySelector('#vaultDoRegenRkBtn');
  if (doRegenRkBtn) doRegenRkBtn.addEventListener('click', async () => {
    const pw = (document.getElementById('vaultRegenRkPwInp') && document.getElementById('vaultRegenRkPwInp').value) || '';
    if (!pw) { showToast('현재 비밀번호를 입력하세요.', { type: 'warn' }); return; }
    doRegenRkBtn.disabled = true;
    doRegenRkBtn.textContent = '발급 중…';
    try {
      const res = await regenerateCryptoRecoveryKey(pw);
      _vaultFreshRecoveryKey = res.recoveryKey;
      _vaultDrawerMode = null;
      renderVaultBackupCard();
      showToast('새 비상 복구키가 발급되었습니다. 꼭 안전하게 보관하세요!', { duration: 4800 });
    } catch (err) {
      showToast(err.message || '복구키 재발급 실패', { type: 'error', duration: 4200 });
      renderVaultBackupCard();
    }
  });
  const doLockNowBtn = slot.querySelector('#vaultDoLockNowBtn');
  if (doLockNowBtn) doLockNowBtn.addEventListener('click', () => {
    lockVaultSession();
    _vaultDrawerMode = null;
    renderVaultBackupCard();
    showToast('암호화 금고 세션이 잠겼습니다.');
  });
  const doResetBtn = slot.querySelector('#vaultDoResetBtn');
  if (doResetBtn) doResetBtn.addEventListener('click', () => {
    if (!confirm('이 기기의 암호화 금고 설정을 삭제할까요?\n(이미 저장한 암호화 백업 파일은 해당 비밀번호·복구키로 계속 복구할 수 있습니다.)')) return;
    clearVaultKeyring();
    _vaultFreshRecoveryKey = '';
    _vaultDrawerMode = null;
    _pendingEncryptedExportJob = null;
    renderVaultBackupCard();
    showToast('이 기기의 암호화 금고 설정이 삭제되었습니다.');
  });
}

async function finalizeAndDownloadBackup(payload, baseFilename, metaType, toastLabel, metaPreview = {}) {
  const canCrypto = typeof isCryptoVaultSupported === 'function' && isCryptoVaultSupported();
  const hasVault = canCrypto && !!loadVaultKeyring();
  const wantEncrypt = hasVault && getEncryptExportPref();

  if (wantEncrypt) {
    if (!isVaultUnlocked()) {
      _pendingEncryptedExportJob = { payload, baseFilename, metaType, toastLabel, metaPreview };
      _vaultDrawerMode = 'unlock';
      _vaultUnlockMode = 'password';
      renderVaultBackupCard();
      const inp = document.getElementById('vaultUnlockSecretInp');
      if (inp) {
        inp.focus();
        inp.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      showToast('암호화 백업을 위해 비밀번호(또는 복구키)로 금고를 잠금 해제해 주세요.');
      return false;
    }
    try {
      const envelope = await encryptBackupPayloadWithVault(payload, metaPreview);
      const encFilename = baseFilename.replace(/\.txt$/i, '_암호화.txt');
      const outStr = JSON.stringify(envelope);
      downloadTextFile(encFilename, outStr);
      saveBackupMeta({
        lastExportedAt: payload.exportedAt,
        lastExportFileName: encFilename,
        lastExportType: metaType
      });
      refreshStorageStatusUI(false);
      const kbStr = typeof formatStorageBytes === 'function' ? ` · ${formatStorageBytes(measureUtf8Bytes(outStr))}` : '';
      showToast(`🔒 암호화 ${toastLabel}${kbStr}이 '${encFilename}' 파일로 저장되었습니다.`);
      return true;
    } catch (err) {
      showToast(`암호화 백업 실패: ${err.message || '오류 발생'}`, { type: 'error', duration: 4800 });
      return false;
    }
  }

  if (hasVault && !wantEncrypt) {
    if (!confirm('암호화가 꺼져 있습니다. 금융정보가 평문 .txt로 저장됩니다. 계속할까요?')) return false;
  }
  const plainStr = metaType === 'full' ? JSON.stringify(payload) : JSON.stringify(payload, null, 2);
  downloadTextFile(baseFilename, plainStr);
  saveBackupMeta({
    lastExportedAt: payload.exportedAt,
    lastExportFileName: baseFilename,
    lastExportType: metaType
  });
  refreshStorageStatusUI(false);
  showToast(`${toastLabel}이 '${baseFilename}' 파일로 저장되었습니다.`);
  return true;
}

function renderEncryptedImportDecryptBox(envelope, fileName, fStamp) {
  const box = document.getElementById('importDecryptBox');
  if (!box) return;
  const bTypeMap = {
    smartview_full_v1: '통합 전체 백업',
    smartview_settings_v1: '기본설정 백업',
    smartview_transactions_v1: '데이터 백업'
  };
  const bLbl = bTypeMap[envelope.backupType] || (envelope.metaPreview && envelope.metaPreview.label) || '백업';
  const rkHint = (envelope.slots && envelope.slots.recovery && envelope.slots.recovery.hint) || '';
  const isRk = _pendingRestoreDecryptMode === 'recovery';
  const curKr = typeof loadVaultKeyring === 'function' ? loadVaultKeyring() : null;
  const showAdoptOpt = !curKr || curKr.vaultId !== envelope.vaultId;

  document.getElementById('importTxFileInfo').innerHTML =
    `<strong>🔒 ${escBackupHtml(fileName)}</strong> [암호화 ${escBackupHtml(bLbl)}]<br/>` +
    `<span style="color:var(--col-asset);">${fStamp ? `백업 시점: ${escBackupHtml(fStamp)} · ` : ''}AES-256-GCM 2단 키${rkHint ? ` · 복구키 지원` : ''}</span>`;

  box.classList.remove('is-decrypted');
  box.style.display = '';
  box.innerHTML = `
    <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; flex-wrap:wrap; margin-bottom:7px;">
      <strong style="font-size:12px; color:var(--col-asset);">🔑 암호화 파일 복호화</strong>
      <div class="vault-seg">
        <button type="button" class="vault-seg-btn ${!isRk ? 'active' : ''}" data-imp-dmode="password">비밀번호로 풀기</button>
        <button type="button" class="vault-seg-btn ${isRk ? 'active' : ''}" data-imp-dmode="recovery">복구키로 풀기</button>
      </div>
    </div>
    ${isRk && rkHint ? `<div style="font-size:11px; color:var(--text-muted); margin-bottom:5px;">복구키 힌트: <code>${escBackupHtml(rkHint)}</code> (하이픈 생략·소문자 입력 가능)</div>` : ''}
    <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">
      <input type="${isRk ? 'text' : 'password'}" id="importDecryptSecretInp" placeholder="${isRk ? '비상 복구키 입력 (SVRK-XXXX-...)' : '백업 비밀번호 입력'}" style="flex:1; min-width:180px; padding:6px 9px; font-size:12px; font-weight:700; border:1px solid var(--border-strong); border-radius:7px; background:var(--surface); color:var(--text);" />
      <button type="button" class="btn-mini accent" id="importDoDecryptBtn" style="padding:6px 12px;">🔓 복호화 & 미리보기</button>
    </div>
    ${showAdoptOpt ? `
      <label style="display:flex; align-items:center; gap:6px; margin-top:7px; font-size:11px; font-weight:700; color:var(--text-sub); cursor:pointer;">
        <input type="checkbox" id="importAdoptVaultChk" checked style="width:auto;" />
        <span>복구 시 이 백업의 암호화 금고(비밀번호·복구키)를 이 기기에도 자동 적용</span>
      </label>
    ` : ''}
    <div id="importDecryptErrMsg" style="display:none; margin-top:6px; font-size:11.5px; font-weight:700; color:var(--col-expense);"></div>
  `;

  box.querySelectorAll('[data-imp-dmode]').forEach(btn => {
    btn.addEventListener('click', () => {
      _pendingRestoreDecryptMode = btn.dataset.impDmode === 'recovery' ? 'recovery' : 'password';
      renderEncryptedImportDecryptBox(envelope, fileName, fStamp);
      const inp = document.getElementById('importDecryptSecretInp');
      if (inp) inp.focus();
    });
  });

  const runDecrypt = async () => {
    const inp = document.getElementById('importDecryptSecretInp');
    const btn = document.getElementById('importDoDecryptBtn');
    const errEl = document.getElementById('importDecryptErrMsg');
    const adoptChk = document.getElementById('importAdoptVaultChk');
    const secret = inp ? inp.value : '';
    if (errEl) { errEl.style.display = 'none'; errEl.textContent = ''; }
    if (btn) { btn.disabled = true; btn.textContent = '복호화 중…'; }
    try {
      const dec = await decryptBackupEnvelope(envelope, secret, _pendingRestoreDecryptMode);
      const shouldAdopt = !!(adoptChk && adoptChk.checked);
      _pendingAdoptedVault = shouldAdopt ? { keyringCandidate: dec.vaultKeyringCandidate, dekKey: dec.dekKey } : null;
      const ok = previewParsedBackupPayload(dec.payload, fileName, fStamp, '🔓 복호화 완료');
      if (ok) {
        box.classList.add('is-decrypted');
        box.innerHTML = `<div style="font-size:11.5px; font-weight:800; color:var(--col-income);">🔓 복호화 및 무결성(AES-GCM) 검증 완료${shouldAdopt ? ' · 복구 시 이 기기에 암호화 금고 자동 적용' : ''} — 아래 복구 버튼을 누르면 적용됩니다.</div>`;
      }
    } catch (err) {
      if (errEl) {
        errEl.textContent = err.message || '복호화에 실패했습니다.';
        errEl.style.display = '';
      }
      if (btn) { btn.disabled = false; btn.textContent = '🔓 복호화 & 미리보기'; }
      if (inp) inp.focus();
    }
  };
  const decBtn = box.querySelector('#importDoDecryptBtn');
  if (decBtn) decBtn.addEventListener('click', runDecrypt);
  const decInp = box.querySelector('#importDecryptSecretInp');
  if (decInp) decInp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); runDecrypt(); } });
}

function previewParsedBackupPayload(parsed, fileName, fStamp, badgePrefix = '') {
  const modeWrap = document.getElementById('dataImportModeWrap');
  const tagPref = badgePrefix ? `${badgePrefix} · ` : '';

  if (parsed && parsed.type === 'smartview_full_v1' && parsed.state && typeof parsed.state === 'object') {
    const testNorm = typeof normalizeLoadedState === 'function'
      ? normalizeLoadedState(JSON.parse(JSON.stringify(parsed.state)))
      : parsed.state;
    if (!testNorm) {
      pendingImportTxPayload = null;
      pendingImportFileName = '';
      if (modeWrap) modeWrap.style.display = 'none';
      document.getElementById('importTxFileInfo').innerHTML = `<span style="color:var(--col-expense);">통합 백업 데이터 구조가 올바르지 않습니다.</span>`;
      document.getElementById('confirmImportTxBtn').disabled = true;
      return false;
    }
    const txCnt = ALL_TX_TYPES.reduce((s, k) => s + ((testNorm[DATA_TX_META[k].key] || []).length), 0);
    pendingImportTxPayload = parsed;
    if (modeWrap) modeWrap.style.display = 'none';
    document.getElementById('importTxFileInfo').innerHTML =
      `<strong>${escBackupHtml(fileName)}</strong> [${tagPref}통합 전체 백업]<br/>` +
      `<span style="color:var(--col-teal);">${fStamp ? `백업 시점: ${escBackupHtml(fStamp)} · ` : ''}거래 ${txCnt.toLocaleString('ko-KR')}건 · 금융사 ${(testNorm.accountHierarchy || []).length}개</span>`;
    document.getElementById('confirmImportTxBtn').disabled = false;
    return true;
  }

  if (parsed && parsed.type === 'smartview_settings_v1' && parsed.settings) {
    const cfg = parsed.settings;
    const secLabels = [];
    if (cfg.categories) secLabels.push('분류');
    if (Array.isArray(cfg.accountHierarchy) || Array.isArray(cfg.paymentHierarchy)) secLabels.push('계좌');
    if (typeof cfg.rentConversionRate === 'number' && cfg.rentConversionRate >= 0) secLabels.push(`전환율 ${cfg.rentConversionRate}%`);
    if (Array.isArray(cfg.users)) secLabels.push(`사용자 ${cfg.users.length}명`);
    if (Array.isArray(cfg.subscriptions) && cfg.subscriptions.length) secLabels.push(`구독 ${cfg.subscriptions.length}건`);
    if (cfg.salaryHistory && typeof cfg.salaryHistory === 'object' && Object.keys(cfg.salaryHistory).length) {
      secLabels.push(`계약연봉 ${Object.keys(cfg.salaryHistory).length}개년`);
    }
    if (cfg.taxCategoryRules || typeof cfg.annualSalaryOverride === 'number' || cfg.taxExtraInputs || (cfg.taxRates && typeof cfg.taxRates === 'object')) {
      secLabels.push(cfg.taxRates && typeof cfg.taxRates === 'object' ? '연말정산·세율' : '연말정산');
    }
    if (!secLabels.length) {
      pendingImportTxPayload = null;
      if (modeWrap) modeWrap.style.display = 'none';
      document.getElementById('importTxFileInfo').innerHTML = `<span style="color:var(--col-expense);">복구할 기본설정 항목이 비어 있습니다.</span>`;
      document.getElementById('confirmImportTxBtn').disabled = true;
      return false;
    }
    pendingImportTxPayload = parsed;
    if (modeWrap) modeWrap.style.display = 'none';
    document.getElementById('importTxFileInfo').innerHTML = `<strong>${escBackupHtml(fileName)}</strong> [${tagPref}기본설정 백업]<br/><span style="color:var(--col-teal);">포함 항목: ${secLabels.join(' · ')}</span>`;
    document.getElementById('confirmImportTxBtn').disabled = false;
    return true;
  }

  if (parsed && parsed.type === 'smartview_transactions_v1' && parsed.data && typeof parsed.data === 'object') {
    const includedTypes = ALL_TX_TYPES.filter(k => Array.isArray(parsed.data[k]));
    if (!includedTypes.length) {
      pendingImportTxPayload = null;
      if (modeWrap) modeWrap.style.display = 'none';
      document.getElementById('importTxFileInfo').innerHTML = `<span style="color:var(--col-expense);">복구할 데이터 항목이 비어 있습니다.</span>`;
      document.getElementById('confirmImportTxBtn').disabled = true;
      return false;
    }
    pendingImportTxPayload = parsed;
    if (modeWrap) modeWrap.style.display = '';
    const summaryStr = includedTypes.map(k => `${DATA_TX_META[k].label} ${parsed.data[k].length}건`).join(' · ');
    const periodStr = (parsed.period && parsed.period.label) ? ` [${escBackupHtml(parsed.period.label)}]` : '';
    const hasMetaRates = parsed.meta && ((parsed.meta.taxRates && typeof parsed.meta.taxRates === 'object') || typeof parsed.meta.rentConversionRate === 'number');
    const rateHint = hasMetaRates ? ' · 세율·기준비율 포함' : '';
    document.getElementById('importTxFileInfo').innerHTML = `<strong>${escBackupHtml(fileName)}</strong> [${tagPref}데이터 백업]${periodStr}<br/><span style="color:var(--col-income);">${summaryStr}${rateHint}</span>`;
    document.getElementById('confirmImportTxBtn').disabled = false;
    return true;
  }

  pendingImportTxPayload = null;
  if (modeWrap) modeWrap.style.display = 'none';
  document.getElementById('importTxFileInfo').innerHTML = `<span style="color:var(--col-expense);">오류: 올바른 가계자산관리앱 .txt 백업 파일이 아닙니다.</span>`;
  document.getElementById('confirmImportTxBtn').disabled = true;
  return false;
}

function initDataManagementModal() {
  const y = state.currentYear, m = state.currentMonth;
  if (!dataExpStartIso) dataExpStartIso = `${y}-${pad2(m)}-01`;
  if (!dataExpEndIso) dataExpEndIso = `${y}-${pad2(m)}-${pad2(daysInMonth(y, m))}`;
  document.getElementById('dataExpStartDisp').textContent = formatCompactDateDisplay(dataExpStartIso);
  document.getElementById('dataExpEndDisp').textContent = formatCompactDateDisplay(dataExpEndIso);
  pendingImportTxPayload = null;
  pendingImportFileName = '';
  _vaultDrawerMode = null;
  _pendingEncryptedExportJob = null;
  resetRestoreDecryptState();
  renderVaultBackupCard();
  document.getElementById('importTxFileInput').value = '';
  document.getElementById('importTxFileInfo').textContent = '선택된 파일 없음 (.txt 백업 파일을 선택하세요)';
  document.getElementById('confirmImportTxBtn').disabled = true;
  const modeWrap = document.getElementById('dataImportModeWrap');
  if (modeWrap) modeWrap.style.display = 'none';
  updateFullBackupSummary();
  updateSettingsExportPillsUI();
  updateSettingsExportSummary();
  updateExportCatPillsUI();
  updateTxExportSummary();
  refreshStorageStatusUI(true);
}

/* ---- 0) 통합 전체 백업 (설정 + 입력데이터 + 시뮬레이션 단일 파일) (v37.14) ---- */
function buildFullBackupPayload() {
  ensureCategoryHierarchy(state);
  ensureTaxCategoryRules(state);
  const txCount = ALL_TX_TYPES.reduce((s, k) => s + ((state[DATA_TX_META[k].key] || []).length), 0);
  const catCount = ['income', 'expense', 'asset', 'debt']
    .reduce((s, sec) => s + ((state.categories[sec] || []).length), 0);
  const compactState = typeof buildCompactStateForStorage === 'function'
    ? buildCompactStateForStorage(state)
    : JSON.parse(JSON.stringify(state));

  return {
    type: 'smartview_full_v1',
    appVersion: 'v38.20.1',
    exportedAt: new Date().toISOString(),
    summary: {
      txCount,
      catCount,
      acctCount: (state.accountHierarchy || []).length,
      userCount: (state.users || []).length
    },
    state: compactState
  };
}

function updateFullBackupSummary() {
  const el = document.getElementById('dataFullBackupSummary');
  if (!el) return;
  const txCount = ALL_TX_TYPES.reduce((s, k) => s + ((state[DATA_TX_META[k].key] || []).length), 0);
  const acctCnt = (state.accountHierarchy || []).length;
  const userCnt = (state.users || []).length;
  el.innerHTML = `<span>포함: <strong style="color:var(--col-teal);">거래 ${txCount.toLocaleString('ko-KR')}건 · 금융사 ${acctCnt}개 · 사용자 ${userCnt}명 · 전체 설정/시뮬</strong></span><span style="font-size:11px; color:var(--text-muted);">.txt 1개</span>`;
}

const exportFullTxtBtnEl = document.getElementById('exportFullTxtBtn');
if (exportFullTxtBtnEl) {
  exportFullTxtBtnEl.addEventListener('click', async () => {
    const payload = buildFullBackupPayload();
    const stamp = getBackupDateTimeStamp();
    const filename = `smartview_통합백업_${stamp}.txt`;
    await finalizeAndDownloadBackup(payload, filename, 'full', `통합 백업(${payload.summary.txCount}건)`, {
      label: '통합 전체 백업',
      txCount: payload.summary.txCount,
      acctCount: payload.summary.acctCount
    });
  });
}

/* ---- 1) 현재 설정 세팅값 텍스트 백업 / 복원 ---- */
function buildSettingsBackupPayload(selectedSet = null) {
  ensureCategoryHierarchy(state);
  const cleanCategories = {};
  ['income', 'expense', 'asset', 'debt'].forEach(sec => {
    cleanCategories[sec] = (state.categories[sec] || []).map(c => ({
      id: c.id,
      name: c.name,
      subcategories: (c.subcategories || []).map(m => ({
        id: m.id,
        name: m.name,
        items: (m.items || []).map(s => ({ id: s.id, name: s.name }))
      }))
    }));
  });

  const cleanAccounts = (state.accountHierarchy || []).map(inst => {
    if (inst.isCardCompany) {
      return {
        id: inst.id,
        name: inst.name,
        isCardCompany: true,
        creditLimit: Number(inst.creditLimit) || 0,
        products: (inst.products || []).map(p => ({
          id: p.id,
          name: p.name,
          cardType: p.cardType || '신용카드',
          benefitType: p.benefitType === 'point' ? 'point' : 'discount',
          perfBasis: (p.perfBasis === 'cur_bill' || p.perfBasis === 'prev_bill') ? 'cur_bill' : 'prev_perf',
          noPerfTotalLimit: Number(p.noPerfTotalLimit) || 0,
          perfTiers: JSON.parse(JSON.stringify(p.perfTiers || [])),
          perfExcludedCats: Array.isArray(p.perfExcludedCats) ? p.perfExcludedCats.slice() : [],
          ...(typeof p.excludeFromRecommend === 'boolean' ? { excludeFromRecommend: p.excludeFromRecommend } : {}),
          ...(p.isOnnuriCard ? { isOnnuriCard: true, onnuriVoucherGroup: p.onnuriVoucherGroup || '', onnuriVoucherItem: p.onnuriVoucherItem || '' } : {}),
          benefitCategories: (p.benefitCategories || []).map(s => ({
            id: s.id,
            name: s.name,
            benefitType: s.benefitType === 'point' ? 'point' : 'discount',
            calcMode: s.calcMode === 'fixed' ? 'fixed' : 'rate',
            limit: Number(s.limit) || 0,
            discountRate: Number(s.discountRate) || 0,
            fixedAmount: Number(s.fixedAmount) || 0,
            useTierDiff: !!s.useTierDiff,
            tierRules: Array.isArray(s.tierRules) ? JSON.parse(JSON.stringify(s.tierRules)) : [],
            expenseTargets: Array.isArray(s.expenseTargets) ? s.expenseTargets.slice() : [],
            targetLimits: (s.targetLimits && typeof s.targetLimits === 'object') ? JSON.parse(JSON.stringify(s.targetLimits)) : {},
            targetDailyCounts: (s.targetDailyCounts && typeof s.targetDailyCounts === 'object') ? JSON.parse(JSON.stringify(s.targetDailyCounts)) : {},
            targetMonthlyCounts: (s.targetMonthlyCounts && typeof s.targetMonthlyCounts === 'object') ? JSON.parse(JSON.stringify(s.targetMonthlyCounts)) : {}
          }))
        }))
      };
    }
    return {
      id: inst.id,
      name: inst.name,
      isCardCompany: false,
      creditLimit: 0,
      products: (inst.products || []).map(p => ({
        id: p.id,
        name: p.name,
        hashtags: normalizeHashtags(p.hashtags),
        accounts: (p.accounts || []).map(a => ({
          id: a.id,
          name: a.name,
          accountNo: a.accountNo || '',
          includeTaxCredit: a.includeTaxCredit !== false,
          isSecurities: !!a.isSecurities,
          isForeign: !!a.isForeign,
          feeRate: Number(a.feeRate) || 0,
          sellTaxRate: Number(a.sellTaxRate) || 0,
          taxLimit: Number(a.taxLimit) || 0,
          taxType: a.taxType || '',
          ...(a.isaType ? { isaType: a.isaType } : {}),
          ...(a.isaTaxAnchor ? { isaTaxAnchor: JSON.parse(JSON.stringify(a.isaTaxAnchor)) } : {})
        }))
      }))
    };
  });

  const cleanPayments = (state.paymentHierarchy || []).map(inst => ({
    id: inst.id,
    name: inst.name,
    methods: (inst.methods || []).map(m => ({
      id: m.id,
      name: m.name,
      isCredit: !!m.isCredit,
      creditLimit: Number(m.creditLimit) || 0,
      products: (m.products || []).map(p => ({
        id: p.id,
        name: p.name,
        perfBasis: (p.perfBasis === 'cur_bill' || p.perfBasis === 'prev_bill') ? 'cur_bill' : 'prev_perf',
        perfTiers: JSON.parse(JSON.stringify(p.perfTiers || [])),
        ...(p.isOnnuriCard ? { isOnnuriCard: true, onnuriVoucherGroup: p.onnuriVoucherGroup || '', onnuriVoucherItem: p.onnuriVoucherItem || '' } : {}),
        benefitCategories: (p.benefitCategories || []).map(bc => ({
          name: bc.name,
          limit: Number(bc.limit) || 0,
          areas: (bc.areas || []).map(ar => ({ name: ar.name, perTxLimit: Number(ar.perTxLimit) || 0, dailyCountLimit: Number(ar.dailyCountLimit) || 0, monthlyCountLimit: Number(ar.monthlyCountLimit) || 0 }))
        }))
      }))
    }))
  }));

  const incSet = selectedSet instanceof Set ? selectedSet : new Set(ALL_SETTINGS_SECTIONS);
  const includedSections = ALL_SETTINGS_SECTIONS.filter(k => incSet.has(k));
  const settingsObj = {};
  if (incSet.has('categories')) {
    settingsObj.categories = cleanCategories;
  }
  if (incSet.has('accounts')) {
    settingsObj.rentConversionRate = Number(state.rentConversionRate ?? 0);
    settingsObj.accountHierarchy = cleanAccounts;
    settingsObj.paymentHierarchy = cleanPayments;
  }
  if (incSet.has('users')) {
    settingsObj.users = (state.users || getDefaultUsers()).map(u => ({
      id: u.id,
      name: u.name,
      color: u.color || '#2563eb',
      note: u.note || ''
    }));
  }
  if (incSet.has('tax')) {
    ensureTaxCategoryRules(state);
    settingsObj.taxCategoryRules = JSON.parse(JSON.stringify(state.taxCategoryRules));
    if (Number(state.annualSalaryOverride) > 0) {
      settingsObj.annualSalaryOverride = Number(state.annualSalaryOverride);
    }
    if (state.salaryHistory && typeof state.salaryHistory === 'object' && Object.keys(state.salaryHistory).length) {
      settingsObj.salaryHistory = JSON.parse(JSON.stringify(typeof ensureSalaryHistory === 'function' ? ensureSalaryHistory(state) : state.salaryHistory));
    }
    if (state.taxExtraInputs && typeof state.taxExtraInputs === 'object' && Object.keys(state.taxExtraInputs).length) {
      settingsObj.taxExtraInputs = JSON.parse(JSON.stringify(state.taxExtraInputs));
    }
    if (typeof ensureTaxRates === 'function') {
      settingsObj.taxRates = JSON.parse(JSON.stringify(ensureTaxRates(state)));
    }
  }
  // v37.11: 은퇴·DSR·비상금 버퍼 시뮬레이션 설정 백업 포함
  if (state.fireSimConfig && typeof state.fireSimConfig === 'object' && Object.keys(state.fireSimConfig).length) {
    settingsObj.fireSimConfig = JSON.parse(JSON.stringify(state.fireSimConfig));
  }
  if (Number(state.dsrSalaryOverride) > 0) settingsObj.dsrSalaryOverride = Number(state.dsrSalaryOverride);
  if (typeof state.dsrStressAdd === 'number' && state.dsrStressAdd >= 0) settingsObj.dsrStressAdd = state.dsrStressAdd;
  if (Number(state.dsrMortRate) > 0) settingsObj.dsrMortRate = Number(state.dsrMortRate);
  if (Number(state.dsrCredRate) > 0) settingsObj.dsrCredRate = Number(state.dsrCredRate);
  if (Number(state.debtSimExtraAmt) > 0) settingsObj.debtSimExtraAmt = Number(state.debtSimExtraAmt);
  if (Number(state.cfBufferAmount) > 0) settingsObj.cfBufferAmount = Number(state.cfBufferAmount);
  if (state.rebalanceConfig && typeof state.rebalanceConfig === 'object') settingsObj.rebalanceConfig = JSON.parse(JSON.stringify(state.rebalanceConfig));
  if (Array.isArray(state.subscriptions) && state.subscriptions.length) settingsObj.subscriptions = JSON.parse(JSON.stringify(state.subscriptions));
  if (Array.isArray(state.subscriptionDismissed) && state.subscriptionDismissed.length) settingsObj.subscriptionDismissed = state.subscriptionDismissed.slice();
  if (state.cashflowConfig && typeof state.cashflowConfig === 'object' && (state.cashflowConfig.cmaAccountKey || state.cashflowConfig.creditLineId)) {
    settingsObj.cashflowConfig = JSON.parse(JSON.stringify(state.cashflowConfig));
  }

  return {
    type: 'smartview_settings_v1',
    appVersion: 'v38.20.1',
    exportedAt: new Date().toISOString(),
    includedSections,
    settings: settingsObj
  };
}

function applySettingsBackupPayload(parsed) {
  if (!parsed || parsed.type !== 'smartview_settings_v1' || !parsed.settings) {
    throw new Error('올바른 설정 백업 텍스트 형식이 아닙니다.');
  }
  const cfg = parsed.settings;
  const curKey = ymKey(state.currentYear, state.currentMonth);

  if (typeof cfg.rentConversionRate === 'number' && cfg.rentConversionRate >= 0) {
    state.rentConversionRate = cfg.rentConversionRate;
  }
  if (cfg.taxRates && typeof cfg.taxRates === 'object') {
    state.taxRates = JSON.parse(JSON.stringify(cfg.taxRates));
    if (typeof ensureTaxRates === 'function') ensureTaxRates(state);
  }
  if (Array.isArray(cfg.users) && cfg.users.length) {
    state.users = cfg.users.map((u, idx) => ({
      id: u.id || `usr_${Date.now()}_${idx}`,
      name: u.name || `사용자${idx + 1}`,
      color: u.color || USER_COLOR_PALETTE[idx % USER_COLOR_PALETTE.length],
      note: u.note || ''
    }));
  }

  if (cfg.taxCategoryRules && typeof cfg.taxCategoryRules === 'object') {
    state.taxCategoryRules = JSON.parse(JSON.stringify(cfg.taxCategoryRules));
    ensureTaxCategoryRules(state);
  }
  if (typeof cfg.annualSalaryOverride === 'number' && cfg.annualSalaryOverride >= 0) {
    state.annualSalaryOverride = cfg.annualSalaryOverride;
  }
  if (cfg.salaryHistory && typeof cfg.salaryHistory === 'object') {
    state.salaryHistory = Object.assign({}, state.salaryHistory || {}, JSON.parse(JSON.stringify(cfg.salaryHistory)));
    if (typeof ensureSalaryHistory === 'function') ensureSalaryHistory(state);
  }
  if (cfg.taxExtraInputs && typeof cfg.taxExtraInputs === 'object') {
    if (!state.taxExtraInputs || typeof state.taxExtraInputs !== 'object') state.taxExtraInputs = {};
    Object.entries(cfg.taxExtraInputs).forEach(([yk, obj]) => {
      if (obj && typeof obj === 'object') {
        state.taxExtraInputs[yk] = Object.assign({}, state.taxExtraInputs[yk] || {}, JSON.parse(JSON.stringify(obj)));
      }
    });
  }
  // v37.11: 은퇴·DSR·비상금 버퍼 시뮬레이션 설정 복원
  if (cfg.fireSimConfig && typeof cfg.fireSimConfig === 'object') {
    state.fireSimConfig = JSON.parse(JSON.stringify(cfg.fireSimConfig));
  }
  if (typeof cfg.dsrSalaryOverride === 'number' && cfg.dsrSalaryOverride >= 0) state.dsrSalaryOverride = cfg.dsrSalaryOverride;
  if (typeof cfg.dsrStressAdd === 'number' && cfg.dsrStressAdd >= 0) state.dsrStressAdd = cfg.dsrStressAdd;
  if (typeof cfg.dsrMortRate === 'number' && cfg.dsrMortRate > 0) state.dsrMortRate = cfg.dsrMortRate;
  if (typeof cfg.dsrCredRate === 'number' && cfg.dsrCredRate > 0) state.dsrCredRate = cfg.dsrCredRate;
  if (typeof cfg.debtSimExtraAmt === 'number' && cfg.debtSimExtraAmt >= 0) state.debtSimExtraAmt = cfg.debtSimExtraAmt;
  if (typeof cfg.cfBufferAmount === 'number' && cfg.cfBufferAmount >= 0) state.cfBufferAmount = cfg.cfBufferAmount;
  if (cfg.rebalanceConfig && typeof cfg.rebalanceConfig === 'object') state.rebalanceConfig = JSON.parse(JSON.stringify(cfg.rebalanceConfig));
  if (Array.isArray(cfg.subscriptions)) state.subscriptions = JSON.parse(JSON.stringify(cfg.subscriptions));
  if (Array.isArray(cfg.subscriptionDismissed)) state.subscriptionDismissed = cfg.subscriptionDismissed.slice();
  if (cfg.cashflowConfig && typeof cfg.cashflowConfig === 'object') {
    state.cashflowConfig = Object.assign({ cmaAccountKey: '', creditLineId: '' }, JSON.parse(JSON.stringify(cfg.cashflowConfig)));
  }
  // 1. Categories: restore structure while preserving existing history for matched id/name
  if (cfg.categories && typeof cfg.categories === 'object') {
    ['income', 'expense', 'asset', 'debt'].forEach(sec => {
      if (!Array.isArray(cfg.categories[sec])) return;
      const prevList = state.categories[sec] || [];
      state.categories[sec] = cfg.categories[sec].map(c => {
        const old = prevList.find(p => p.id === c.id || p.name === c.name);
        const nextObj = {
          id: c.id || `${sec}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          name: c.name,
          history: old && old.history ? JSON.parse(JSON.stringify(old.history)) : { [curKey]: 0 },
          subcategories: Array.isArray(c.subcategories) ? JSON.parse(JSON.stringify(c.subcategories)) : [],
          reason: (old && old.reason) || '설정 백업에서 복원된 항목입니다.'
        };
        if (old && old.baseHistory) nextObj.baseHistory = JSON.parse(JSON.stringify(old.baseHistory));
        return nextObj;
      });
    });
  }

  // 2. Account Hierarchy: preserve existing baseCash/baseYtdDeposit on matching institution|account
  if (Array.isArray(cfg.accountHierarchy)) {
    const prevAccMap = new Map();
    (state.accountHierarchy || []).forEach(inst => {
      (inst.products || []).forEach(p => {
        (p.accounts || []).forEach(a => prevAccMap.set(`${inst.name}|${a.name}`, a));
      });
    });
    state.accountHierarchy = cfg.accountHierarchy.map(inst => {
      if (inst.isCardCompany) {
        return {
          id: inst.id || `fin_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          name: inst.name,
          isCardCompany: true,
          creditLimit: Number(inst.creditLimit) || 0,
          products: (inst.products || []).map(p => ({
            id: p.id || `cprod_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
            name: p.name,
            cardType: p.cardType || '신용카드',
            benefitType: p.benefitType === 'point' ? 'point' : 'discount',
            perfBasis: (p.perfBasis === 'cur_bill' || p.perfBasis === 'prev_bill') ? 'cur_bill' : 'prev_perf',
            noPerfTotalLimit: Number(p.noPerfTotalLimit) || 0,
            perfTiers: Array.isArray(p.perfTiers) ? JSON.parse(JSON.stringify(p.perfTiers)) : [],
            perfExcludedCats: Array.isArray(p.perfExcludedCats) ? p.perfExcludedCats.slice() : [],
            ...(typeof p.excludeFromRecommend === 'boolean' ? { excludeFromRecommend: p.excludeFromRecommend } : {}),
            ...(p.isOnnuriCard ? { isOnnuriCard: true, onnuriVoucherGroup: p.onnuriVoucherGroup || '', onnuriVoucherItem: p.onnuriVoucherItem || '' } : {}),
            benefitCategories: (p.benefitCategories || []).map(s => ({
              id: s.id || `svc_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
              name: s.name,
              benefitType: s.benefitType === 'point' ? 'point' : 'discount',
              calcMode: s.calcMode === 'fixed' ? 'fixed' : 'rate',
              limit: Number(s.limit) || 0,
              discountRate: Number(s.discountRate) || 0,
              fixedAmount: Number(s.fixedAmount) || 0,
              useTierDiff: !!s.useTierDiff,
              tierRules: Array.isArray(s.tierRules) ? JSON.parse(JSON.stringify(s.tierRules)) : [],
              expenseTargets: Array.isArray(s.expenseTargets) ? s.expenseTargets.slice() : [],
              targetLimits: (s.targetLimits && typeof s.targetLimits === 'object') ? JSON.parse(JSON.stringify(s.targetLimits)) : {},
              targetDailyCounts: (s.targetDailyCounts && typeof s.targetDailyCounts === 'object') ? JSON.parse(JSON.stringify(s.targetDailyCounts)) : {},
              targetMonthlyCounts: (s.targetMonthlyCounts && typeof s.targetMonthlyCounts === 'object') ? JSON.parse(JSON.stringify(s.targetMonthlyCounts)) : {}
            }))
          }))
        };
      }
      return {
        id: inst.id || `fin_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        name: inst.name,
        isCardCompany: false,
        creditLimit: 0,
        products: (inst.products || []).map(p => ({
          id: p.id || `fprod_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          name: p.name,
          hashtags: normalizeHashtags(p.hashtags),
          accounts: (p.accounts || []).map(a => {
            const oldA = prevAccMap.get(`${inst.name}|${a.name}`);
            return {
              id: a.id || `facct_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
              name: a.name,
              accountNo: a.accountNo || '',
              includeTaxCredit: a.includeTaxCredit !== false,
              isSecurities: !!a.isSecurities,
              isForeign: !!a.isForeign,
              feeRate: Number(a.feeRate) || 0,
              sellTaxRate: Number(a.sellTaxRate) || 0,
              taxLimit: Number(a.taxLimit) || 0,
              taxType: a.taxType || '',
              isaType: a.isaType === 'seomin' ? 'seomin' : (a.isaType === 'general' ? 'general' : ''),
              ...(a.isaTaxAnchor ? { isaTaxAnchor: JSON.parse(JSON.stringify(a.isaTaxAnchor)) } : (oldA && oldA.isaTaxAnchor ? { isaTaxAnchor: JSON.parse(JSON.stringify(oldA.isaTaxAnchor)) } : {})),
              baseCash: oldA ? (Number(oldA.baseCash) || 0) : 0,
              baseYtdDeposit: oldA ? (Number(oldA.baseYtdDeposit) || 0) : 0
            };
          })
        }))
      };
    });
  }

  // 3. Payment Hierarchy: restore structure while preserving existing monthly history/benefit amounts
  if (Array.isArray(cfg.paymentHierarchy)) {
    const prevProdMap = new Map();
    const prevMethodMap = new Map();
    (state.paymentHierarchy || []).forEach(inst => {
      (inst.methods || []).forEach(m => {
        prevMethodMap.set(`${inst.name}|${m.name}`, m);
        (m.products || []).forEach(p => prevProdMap.set(`${inst.name}|${m.name}|${p.name}`, p));
      });
    });
    state.paymentHierarchy = cfg.paymentHierarchy.map(inst => ({
      id: inst.id,
      name: inst.name,
      methods: (inst.methods || []).map(m => {
        const oldM = prevMethodMap.get(`${inst.name}|${m.name}`);
        return {
          id: m.id,
          name: m.name,
          isCredit: !!m.isCredit,
          creditLimit: Number(m.creditLimit) || 0,
          creditUsed: oldM && oldM.creditUsed !== undefined ? oldM.creditUsed : 0,
          products: (m.products || []).map(p => {
            const oldP = prevProdMap.get(`${inst.name}|${m.name}|${p.name}`);
            return {
              id: p.id,
              name: p.name,
              perfBasis: (p.perfBasis === 'cur_bill' || p.perfBasis === 'prev_bill') ? 'cur_bill' : 'prev_perf',
              perfTiers: JSON.parse(JSON.stringify(p.perfTiers || [])),
              ...(p.isOnnuriCard ? { isOnnuriCard: true, onnuriVoucherGroup: p.onnuriVoucherGroup || '', onnuriVoucherItem: p.onnuriVoucherItem || '' } : {}),
              history: oldP && oldP.history ? JSON.parse(JSON.stringify(oldP.history)) : { [curKey]: 0 },
              perfHistory: oldP && oldP.perfHistory ? JSON.parse(JSON.stringify(oldP.perfHistory)) : { [curKey]: 0 },
              benefitCategories: (p.benefitCategories || []).map(bc => {
                const oldBC = oldP && (oldP.benefitCategories || []).find(ob => ob.name === bc.name);
                return {
                  name: bc.name,
                  limit: Number(bc.limit) || 0,
                  areas: (bc.areas || []).map(ar => {
                    const oldAr = oldBC && (oldBC.areas || []).find(oa => oa.name === ar.name);
                    return {
                      name: ar.name,
                      amount: oldAr ? (Number(oldAr.amount) || 0) : 0,
                      count: oldAr ? (Number(oldAr.count) || 0) : 0,
                      perTxLimit: Number(ar.perTxLimit) || (oldAr ? (Number(oldAr.perTxLimit) || 0) : 0),
                      dailyCountLimit: Number(ar.dailyCountLimit) || (oldAr ? (Number(oldAr.dailyCountLimit) || 0) : 0),
                      monthlyCountLimit: Number(ar.monthlyCountLimit) || (oldAr ? (Number(oldAr.monthlyCountLimit) || 0) : 0)
                    };
                  })
                };
              })
            };
          })
        };
      })
    }));
  }

  ensureCategoryHierarchy(state);
  syncAccountRegistryToApp(state);
  recomputeAllDerivedLedgers();
  saveState();
  renderAll();
}

document.querySelectorAll('#dataExportSetPills .data-cat-pill').forEach(btn => {
  btn.addEventListener('click', () => {
    const k = btn.dataset.setcat;
    if (k === 'all') {
      const allSel = ALL_SETTINGS_SECTIONS.every(t => selectedSettingsCats.has(t));
      if (allSel) selectedSettingsCats.clear();
      else ALL_SETTINGS_SECTIONS.forEach(t => selectedSettingsCats.add(t));
    } else {
      if (selectedSettingsCats.has(k)) selectedSettingsCats.delete(k);
      else selectedSettingsCats.add(k);
    }
    updateSettingsExportPillsUI();
    updateSettingsExportSummary();
  });
});

document.getElementById('exportSettingsTxtBtn').addEventListener('click', async () => {
  if (!selectedSettingsCats.size) { showToast('백업할 기본설정 항목을 1개 이상 선택하세요.'); return; }
  const payload = buildSettingsBackupPayload(selectedSettingsCats);
  const secs = payload.includedSections || [];
  const tag = secs.length === ALL_SETTINGS_SECTIONS.length
    ? '전체'
    : secs.map(k => SETTINGS_SECTION_LABELS[k] || k).join('_');
  const stamp = getBackupDateTimeStamp();
  const filename = `smartview_기본설정_${tag}_${stamp}.txt`;
  await finalizeAndDownloadBackup(payload, filename, 'settings', `기본설정(${tag})`, {
    label: `기본설정(${tag})`
  });
});

/* ---- 2) 입력데이터값 입력분류별·기간별 .txt 내보내기 / 복원 ---- */
function updateExportCatPillsUI() {
  const allSelected = ALL_TX_TYPES.every(k => selectedExportCats.has(k));
  document.querySelectorAll('#dataExportCatPills .data-cat-pill').forEach(btn => {
    const k = btn.dataset.excat;
    if (k === 'all') btn.classList.toggle('active', allSelected);
    else btn.classList.toggle('active', selectedExportCats.has(k));
  });
}

function getActiveExportDateRange() {
  const mode = document.getElementById('dataExpPeriodMode').value || 'all';
  if (mode === 'month') {
    const y = state.currentYear, m = state.currentMonth;
    return {
      mode,
      label: `${y}.${pad2(m)}`,
      tag: `${y}${pad2(m)}`,
      start: `${y}-${pad2(m)}-01`,
      end: `${y}-${pad2(m)}-${pad2(daysInMonth(y, m))}`
    };
  }
  if (mode === 'year') {
    const y = state.currentYear;
    return { mode, label: `${y}년 전체`, tag: `${y}년`, start: `${y}-01-01`, end: `${y}-12-31` };
  }
  if (mode === 'custom') {
    const s = dataExpStartIso || `${state.currentYear}-${pad2(state.currentMonth)}-01`;
    const e = dataExpEndIso || `${state.currentYear}-${pad2(state.currentMonth)}-${pad2(daysInMonth(state.currentYear, state.currentMonth))}`;
    const start = s <= e ? s : e;
    const end = s <= e ? e : s;
    return { mode, label: `${start} ~ ${end}`, tag: `${start.replace(/-/g, '')}-${end.replace(/-/g, '')}`, start, end };
  }
  return { mode: 'all', label: '전체 기간', tag: '전체기간', start: '', end: '' };
}

function collectFilteredExportData() {
  const range = getActiveExportDateRange();
  const data = {};
  const counts = {};
  let total = 0;

  ALL_TX_TYPES.forEach(typeKey => {
    if (!selectedExportCats.has(typeKey)) return;
    const meta = DATA_TX_META[typeKey];
    const rawList = state[meta.key] || [];
    const filtered = rawList.filter(tx => {
      if (!range.start && !range.end) return true;
      const d = tx[meta.dateField] || tx.date || '';
      if (!d) return false;
      if (range.start && d < range.start) return false;
      if (range.end && d > range.end) return false;
      return true;
    });
    data[typeKey] = JSON.parse(JSON.stringify(filtered));
    counts[typeKey] = filtered.length;
    total += filtered.length;
  });

  return { range, data, counts, total };
}

function updateTxExportSummary() {
  const mode = document.getElementById('dataExpPeriodMode').value || 'all';
  document.getElementById('dataExpCustomRange').style.display = mode === 'custom' ? 'grid' : 'none';

  const { range, counts, total } = collectFilteredExportData();
  const summaryEl = document.getElementById('dataExpMatchSummary');
  if (!selectedExportCats.size) {
    summaryEl.innerHTML = `<span style="color:var(--col-expense);">내보낼 입력분류를 1개 이상 선택하세요.</span>`;
    return;
  }
  const detailParts = ALL_TX_TYPES
    .filter(k => selectedExportCats.has(k))
    .map(k => `${DATA_TX_META[k].label} ${counts[k] || 0}`);
  summaryEl.innerHTML = `
    <span>대상: <strong style="color:var(--col-asset);">총 ${total}건</strong> (${detailParts.join(' · ')})</span>
    <span style="font-size:11px; color:var(--text-muted);">${range.label}</span>
  `;
}

document.querySelectorAll('#dataExportCatPills .data-cat-pill').forEach(btn => {
  btn.addEventListener('click', () => {
    const k = btn.dataset.excat;
    if (k === 'all') {
      const allSelected = ALL_TX_TYPES.every(t => selectedExportCats.has(t));
      if (allSelected) selectedExportCats.clear();
      else ALL_TX_TYPES.forEach(t => selectedExportCats.add(t));
    } else {
      if (selectedExportCats.has(k)) selectedExportCats.delete(k);
      else selectedExportCats.add(k);
    }
    updateExportCatPillsUI();
    updateTxExportSummary();
  });
});

document.getElementById('dataExpPeriodMode').addEventListener('change', updateTxExportSummary);
document.getElementById('dataExpStartBtn').addEventListener('click', () => {
  openFullDatePicker(dataExpStartIso || getTodayISO(), iso => {
    dataExpStartIso = iso;
    document.getElementById('dataExpStartDisp').textContent = formatCompactDateDisplay(iso);
    updateTxExportSummary();
  });
});
document.getElementById('dataExpEndBtn').addEventListener('click', () => {
  openFullDatePicker(dataExpEndIso || getTodayISO(), iso => {
    dataExpEndIso = iso;
    document.getElementById('dataExpEndDisp').textContent = formatCompactDateDisplay(iso);
    updateTxExportSummary();
  });
});

document.getElementById('exportTxTxtBtn').addEventListener('click', async () => {
  if (!selectedExportCats.size) { showToast('내보낼 입력분류를 1개 이상 선택하세요.'); return; }
  const { range, data, counts, total } = collectFilteredExportData();
  const catsArr = ALL_TX_TYPES.filter(k => selectedExportCats.has(k));
  const catTag = catsArr.length === ALL_TX_TYPES.length
    ? '전체'
    : (catsArr.length === 1 ? DATA_TX_META[catsArr[0]].label : `${DATA_TX_META[catsArr[0]].label}외${catsArr.length - 1}`);

  const extraMeta = {};
  if (selectedExportCats.has('asset') || selectedExportCats.has('payroll')) {
    if (state.nationalPensionBase && typeof state.nationalPensionBase === 'object') {
      extraMeta.nationalPensionBase = JSON.parse(JSON.stringify(state.nationalPensionBase));
    }
    if (Array.isArray(state.nationalPensionVoluntary) && state.nationalPensionVoluntary.length) {
      extraMeta.nationalPensionVoluntary = JSON.parse(JSON.stringify(state.nationalPensionVoluntary));
    }
  }
  if (selectedExportCats.has('asset')) {
    const reGrp = (state.assetDetails || []).find(g => g.type === 'realestate' || g.catId === 'ast_re');
    if (reGrp && Array.isArray(reGrp.items) && reGrp.items.length) {
      extraMeta.realestateMeta = reGrp.items.map(it => ({
        sourceAssetTxId: it.sourceAssetTxId || '',
        name: it.name || '',
        location: it.location || '',
        propType: it.propType || '부동산',
        bizTaxType: it.bizTaxType || 'none',
        bizClosedDate: it.bizClosedDate || '',
        vatClawbackAmt: Number(it.vatClawbackAmt) || 0,
        bizHistoryNote: it.bizHistoryNote || '',
        currentValue: Number(it.currentValue) || 0,
        deposit: Number(it.deposit) || 0,
        monthlyRent: Number(it.monthlyRent) || 0,
        lawdCd: it.lawdCd || '',
        complexName: it.complexName || '',
        areaSqm: Number(it.areaSqm) || 0,
        lastRealPriceDate: it.lastRealPriceDate || '',
        note: it.note || ''
      }));
    }
  }
  if (selectedExportCats.has('fx') || selectedExportCats.has('asset')) {
    if (state.fxRatesCache && typeof state.fxRatesCache === 'object' && Object.keys(state.fxRatesCache).length) {
      extraMeta.fxRatesCache = JSON.parse(JSON.stringify(state.fxRatesCache));
    }
    if (state.fxRatesSyncedAt) extraMeta.fxRatesSyncedAt = state.fxRatesSyncedAt;
  }
  if (selectedExportCats.has('securities')) {
    const secCurPrices = {};
    (state.assetDetails || []).forEach(grp => {
      if (grp.catId !== 'ast_sec' && grp.catId !== 'ast_pen') return;
      (grp.items || []).forEach(it => {
        if (Number(it.curPrice) > 0) {
          secCurPrices[`${it.institution}|${it.account}|${it.name}`] = Number(it.curPrice);
        }
      });
    });
    if (Object.keys(secCurPrices).length) {
      extraMeta.secCurPrices = secCurPrices;
    }
    if (state.lastPriceSync) {
      extraMeta.lastPriceSync = state.lastPriceSync;
    }
    const isaTaxAnchors = {};
    (state.accountHierarchy || []).forEach(inst => {
      if (inst.isCardCompany) return;
      (inst.products || []).forEach(p => {
        (p.accounts || []).forEach(a => {
          if (a && a.isaTaxAnchor && a.isaTaxAnchor.date) {
            isaTaxAnchors[`${inst.name}|${a.name}`] = JSON.parse(JSON.stringify(a.isaTaxAnchor));
          }
        });
      });
    });
    if (Object.keys(isaTaxAnchors).length) {
      extraMeta.isaTaxAnchors = isaTaxAnchors;
    }
  }
  if (selectedExportCats.has('payroll') && Number(state.annualSalaryOverride) > 0) {
    extraMeta.annualSalaryOverride = Number(state.annualSalaryOverride) || 0;
  }
  if (state.salaryHistory && typeof state.salaryHistory === 'object' && Object.keys(state.salaryHistory).length) {
    extraMeta.salaryHistory = JSON.parse(JSON.stringify(typeof ensureSalaryHistory === 'function' ? ensureSalaryHistory(state) : state.salaryHistory));
  }
  // v37.39: 입력데이터 단독 백업 시에도 세율·기준비율 및 전월세전환율 메타 포함
  if (typeof ensureTaxRates === 'function') {
    extraMeta.taxRates = JSON.parse(JSON.stringify(ensureTaxRates(state)));
  } else if (state.taxRates && typeof state.taxRates === 'object') {
    extraMeta.taxRates = JSON.parse(JSON.stringify(state.taxRates));
  }
  if (typeof state.rentConversionRate === 'number' && state.rentConversionRate >= 0) {
    extraMeta.rentConversionRate = state.rentConversionRate;
  }
  if ((selectedExportCats.has('payroll') || selectedExportCats.has('expense') || selectedExportCats.has('asset') || selectedExportCats.has('debt'))
      && state.taxExtraInputs && typeof state.taxExtraInputs === 'object' && Object.keys(state.taxExtraInputs).length) {
    extraMeta.taxExtraInputs = JSON.parse(JSON.stringify(state.taxExtraInputs));
  }
  if (Array.isArray(state.cashflowRules) && state.cashflowRules.length) {
    extraMeta.cashflowRules = JSON.parse(JSON.stringify(state.cashflowRules));
  }
  if (state.cashflowSkips && typeof state.cashflowSkips === 'object' && Object.keys(state.cashflowSkips).length) {
    extraMeta.cashflowSkips = JSON.parse(JSON.stringify(state.cashflowSkips));
  }
  // v37.11: 은퇴·DSR·비상금 버퍼 시뮬레이션 설정 메타 백업
  if (state.fireSimConfig && typeof state.fireSimConfig === 'object' && Object.keys(state.fireSimConfig).length) {
    extraMeta.fireSimConfig = JSON.parse(JSON.stringify(state.fireSimConfig));
  }
  if (Number(state.dsrSalaryOverride) > 0) extraMeta.dsrSalaryOverride = Number(state.dsrSalaryOverride);
  if (typeof state.dsrStressAdd === 'number' && state.dsrStressAdd >= 0) extraMeta.dsrStressAdd = state.dsrStressAdd;
  if (Number(state.dsrMortRate) > 0) extraMeta.dsrMortRate = Number(state.dsrMortRate);
  if (Number(state.dsrCredRate) > 0) extraMeta.dsrCredRate = Number(state.dsrCredRate);
  if (Number(state.debtSimExtraAmt) > 0) extraMeta.debtSimExtraAmt = Number(state.debtSimExtraAmt);
  if (Number(state.cfBufferAmount) > 0) extraMeta.cfBufferAmount = Number(state.cfBufferAmount);
  if (state.rebalanceConfig && typeof state.rebalanceConfig === 'object') extraMeta.rebalanceConfig = JSON.parse(JSON.stringify(state.rebalanceConfig));
  if (Array.isArray(state.subscriptions) && state.subscriptions.length) extraMeta.subscriptions = JSON.parse(JSON.stringify(state.subscriptions));
  if (Array.isArray(state.subscriptionDismissed) && state.subscriptionDismissed.length) extraMeta.subscriptionDismissed = state.subscriptionDismissed.slice();
  if (state.cashflowConfig && typeof state.cashflowConfig === 'object' && (state.cashflowConfig.cmaAccountKey || state.cashflowConfig.creditLineId)) {
    extraMeta.cashflowConfig = JSON.parse(JSON.stringify(state.cashflowConfig));
  }

  const payload = {
    type: 'smartview_transactions_v1',
    appVersion: 'v38.20.1',
    exportedAt: new Date().toISOString(),
    categories: catsArr,
    period: { mode: range.mode, label: range.label, start: range.start, end: range.end },
    counts,
    totalCount: total,
    meta: extraMeta,
    data
  };

  const nowStamp = getBackupDateTimeStamp();
  const filename = `smartview_입력데이터_${catTag}_${range.tag}_${nowStamp}.txt`;
  await finalizeAndDownloadBackup(payload, filename, 'data', `입력데이터 ${total}건`, {
    label: `입력데이터(${catTag})`,
    txCount: total
  });
});

document.getElementById('pickImportTxFileBtn').addEventListener('click', () => {
  document.getElementById('importTxFileInput').click();
});

document.getElementById('importTxFileInput').addEventListener('change', e => {
  const file = e.target.files && e.target.files[0];
  if (!file) return;
  pendingImportFileName = file.name || '';
  pendingImportTxPayload = null;
  resetRestoreDecryptState();
  const modeWrap = document.getElementById('dataImportModeWrap');
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const parsed = JSON.parse(String(reader.result || ''));
      const fStamp = parseBackupTimestampFromFilename(file.name) || formatLocalDateTime(parsed && parsed.exportedAt, true) || '';

      if (typeof isEncryptedBackupEnvelope === 'function' && isEncryptedBackupEnvelope(parsed)) {
        _pendingEncryptedEnvelope = parsed;
        if (modeWrap) modeWrap.style.display = 'none';
        document.getElementById('confirmImportTxBtn').disabled = true;
        renderEncryptedImportDecryptBox(parsed, file.name, fStamp);
        const inp = document.getElementById('importDecryptSecretInp');
        if (inp) inp.focus();
        return;
      }

      previewParsedBackupPayload(parsed, file.name, fStamp, '');
    } catch (err) {
      pendingImportTxPayload = null;
      resetRestoreDecryptState();
      if (modeWrap) modeWrap.style.display = 'none';
      document.getElementById('importTxFileInfo').innerHTML = `<span style="color:var(--col-expense);">파일 읽기 오류: 올바른 .txt 백업 파일인지 확인하세요.</span>`;
      document.getElementById('confirmImportTxBtn').disabled = true;
    }
  };
  reader.readAsText(file, 'utf-8');
  e.target.value = '';
});

document.getElementById('confirmImportTxBtn').addEventListener('click', async () => {
  if (!pendingImportTxPayload) {
    showToast('먼저 복구할 .txt 파일을 선택하세요.');
    return;
  }

  // Case 0: Unified Full Backup (.txt) (v37.14)
  if (pendingImportTxPayload.type === 'smartview_full_v1' && pendingImportTxPayload.state) {
    const fileStamp = parseBackupTimestampFromFilename(pendingImportFileName)
      || formatLocalDateTime(pendingImportTxPayload.exportedAt, true)
      || '시각 미상';
    if (!confirm(`통합 백업본(${fileStamp})으로 현재 기기의 모든 설정과 데이터를 교체하시겠습니까?`)) return;

    const restored = typeof normalizeLoadedState === 'function'
      ? normalizeLoadedState(JSON.parse(JSON.stringify(pendingImportTxPayload.state)))
      : JSON.parse(JSON.stringify(pendingImportTxPayload.state));
    if (!restored) {
      showToast('통합 백업 데이터를 해석하지 못했습니다.', { type: 'error', duration: 4800 });
      return;
    }
    state = restored;
    const dateSyncedOnRestore = typeof syncAppDateToTodayIfNeeded === 'function'
      ? syncAppDateToTodayIfNeeded(true, { recompute: false, save: false, render: false })
      : false;
    ensureCategoryHierarchy(state);
    ensureTaxCategoryRules(state);
    syncAccountRegistryToApp(state);
    recomputeAllDerivedLedgers();

    const saveRes = typeof flushSaveState === 'function'
      ? await flushSaveState({ forceToast: true })
      : (saveState(), { ok: true });

    if (!saveRes || saveRes.ok !== false) {
      saveBackupMeta({
        lastRestoredAt: new Date().toISOString(),
        restoredFileName: pendingImportFileName || '(파일명 없음)',
        restoredFileStamp: fileStamp,
        restoredType: 'full',
        restoredAppVersion: pendingImportTxPayload.appVersion || ''
      });
    }

    if (typeof resetExpEditMode === 'function') resetExpEditMode();
    if (typeof resetIncEditMode === 'function') resetIncEditMode();
    if (typeof resetPayrollEditMode === 'function') resetPayrollEditMode();
    if (typeof resetDebtEditMode === 'function') resetDebtEditMode();
    if (typeof resetAssetEditMode === 'function') resetAssetEditMode();
    if (typeof resetSecEditMode === 'function') resetSecEditMode();
    if (typeof resetGenEditMode === 'function') resetGenEditMode();
    renderAll();

    if (_pendingAdoptedVault && typeof adoptVaultKeyringAndSession === 'function') {
      adoptVaultKeyringAndSession(_pendingAdoptedVault.keyringCandidate, _pendingAdoptedVault.dekKey);
    }
    pendingImportTxPayload = null;
    pendingImportFileName = '';
    resetRestoreDecryptState();
    renderVaultBackupCard();
    document.getElementById('importTxFileInput').value = '';
    document.getElementById('importTxFileInfo').textContent = '선택된 파일 없음 (.txt 백업 파일을 선택하세요)';
    document.getElementById('confirmImportTxBtn').disabled = true;
    const modeWrap0 = document.getElementById('dataImportModeWrap');
    if (modeWrap0) modeWrap0.style.display = 'none';
    updateFullBackupSummary();
    updateSettingsExportSummary();
    updateTxExportSummary();
    refreshStorageStatusUI(true);

    if (saveRes && !saveRes.ok) {
      showToast(`통합 복구 후 저장 실패: ${saveRes.error || '저장소 오류'}`, { type: 'error', duration: 5400 });
    } else {
      const dayNote = dateSyncedOnRestore
        ? ` · 기준일 오늘(${state.currentYear}.${pad2(state.currentMonth)}.${pad2(state.currentDay)}) 동기화`
        : '';
      showToast(`통합 백업(${fileStamp})이 복구되어 저장되었습니다.${dayNote}`);
    }
    return;
  }

  // Case A: Settings Backup (.txt)
  if (pendingImportTxPayload.type === 'smartview_settings_v1' && pendingImportTxPayload.settings) {
    if (!confirm('선택한 기본설정 .txt 파일로 해당 설정 항목을 복구하시겠습니까?')) return;
    const setStamp = parseBackupTimestampFromFilename(pendingImportFileName)
      || formatLocalDateTime(pendingImportTxPayload.exportedAt, true)
      || '시각 미상';
    const setFname = pendingImportFileName || '(파일명 없음)';
    const setVer = pendingImportTxPayload.appVersion || '';
    applySettingsBackupPayload(pendingImportTxPayload);
    const setSaveRes = typeof flushSaveState === 'function' ? await flushSaveState({ forceToast: true }) : { ok: true };
    if (!setSaveRes || setSaveRes.ok !== false) {
      saveBackupMeta({
        lastRestoredAt: new Date().toISOString(),
        restoredFileName: setFname,
        restoredFileStamp: setStamp,
        restoredType: 'settings',
        restoredAppVersion: setVer
      });
    }
    if (_pendingAdoptedVault && typeof adoptVaultKeyringAndSession === 'function') {
      adoptVaultKeyringAndSession(_pendingAdoptedVault.keyringCandidate, _pendingAdoptedVault.dekKey);
    }
    pendingImportTxPayload = null;
    pendingImportFileName = '';
    resetRestoreDecryptState();
    renderVaultBackupCard();
    document.getElementById('importTxFileInfo').textContent = '선택된 파일 없음 (.txt 백업 파일을 선택하세요)';
    document.getElementById('confirmImportTxBtn').disabled = true;
    updateFullBackupSummary();
    updateSettingsExportSummary();
    refreshStorageStatusUI(true);
    if (setSaveRes && !setSaveRes.ok) {
      showToast(`기본설정 복구 후 저장 실패: ${setSaveRes.error || '저장소 오류'}`, { type: 'error', duration: 5400 });
    } else {
      showToast('기본설정이 성공적으로 복구되었습니다.');
    }
    return;
  }

  // Case B: Transactions Data Backup (.txt)
  if (!pendingImportTxPayload.data) {
    showToast('복구할 데이터가 없습니다.');
    return;
  }
  const mode = document.getElementById('dataImportMode').value || 'merge';
  const data = pendingImportTxPayload.data;
  const includedTypes = ALL_TX_TYPES.filter(k => Array.isArray(data[k]));
  const modeLabel = mode === 'replace' ? '분류별 덮어쓰기' : '병합 복구';
  const catLabels = includedTypes.map(k => `${DATA_TX_META[k].label}(${data[k].length}건)`).join(', ');

  if (!confirm(`[${modeLabel}] 방식으로 ${catLabels} 데이터를 복구하시겠습니까?`)) return;

  let addedTotal = 0;

  includedTypes.forEach(typeKey => {
    const incoming = (data[typeKey] || []).map(item => JSON.parse(JSON.stringify(item)));
    const stateKey = DATA_TX_META[typeKey].key;
    if (!Array.isArray(state[stateKey])) state[stateKey] = [];

    if (typeKey === 'payroll') {
      if (mode === 'replace') {
        state.payrollRecords = incoming;
        addedTotal += incoming.length;
      } else {
        const existingIds = new Set(state.payrollRecords.map(p => p.id));
        incoming.forEach(p => {
          if (!p.id || !existingIds.has(p.id)) {
            if (!p.id) p.id = `pay_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
            state.payrollRecords.push(p);
            existingIds.add(p.id);
            addedTotal++;
          }
        });
      }
      return;
    }

    if (typeKey === 'fx') {
      if (mode === 'replace') {
        state.fxTransactions = incoming;
        addedTotal += incoming.length;
      } else {
        const existingIds = new Set(state.fxTransactions.map(f => f.id));
        incoming.forEach(f => {
          if (!f.id || !existingIds.has(f.id)) {
            if (!f.id) f.id = `fx_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
            state.fxTransactions.push(f);
            existingIds.add(f.id);
            addedTotal++;
          }
        });
      }
      return;
    }

    if (typeKey === 'lease') {
      if (mode === 'replace') {
        state.leaseContracts = incoming;
        addedTotal += incoming.length;
      } else {
        const existingIds = new Set(state.leaseContracts.map(l => l.id));
        incoming.forEach(l => {
          if (!l.id || !existingIds.has(l.id)) {
            if (!l.id) l.id = `lease_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
            state.leaseContracts.push(l);
            existingIds.add(l.id);
            addedTotal++;
          }
        });
      }
      return;
    }

    if (typeKey === 'securities') {
      if (mode === 'replace') {
        state.secTransactions = incoming;
        addedTotal += incoming.length;
      } else {
        const existingIds = new Set(state.secTransactions.map(t => t.id));
        incoming.forEach(tx => {
          if (!tx.id || !existingIds.has(tx.id)) {
            if (!tx.id) tx.id = `stx_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
            state.secTransactions.push(tx);
            existingIds.add(tx.id);
            addedTotal++;
          }
        });
      }
      return;
    }

    const deltaFnMap = {
      expense: applyExpenseTransactionDelta,
      income: applyIncomeTransactionDelta,
      asset: applyAssetTransactionDelta,
      debt: applyDebtTransactionDelta
    };
    const applyDelta = deltaFnMap[typeKey];

    if (mode === 'replace') {
      state[stateKey].forEach(oldTx => applyDelta(oldTx, -1));
      state[stateKey] = [];
    }

    const existingIds = new Set(state[stateKey].map(t => t.id));
    const existingCardBillKeys = typeKey === 'asset'
      ? new Set(state[stateKey].filter(t => t && t.isCardBillPayment && t.cardInst && t.billYM).map(t => `${t.cardInst}|${t.billYM}`))
      : null;
    const existingMonthlyCbKeys = typeKey === 'income'
      ? new Set(state[stateKey].filter(t => t && t.isCheckCardCashback && t.isMonthlyCheckCardCashback && t.cashbackCardInst && t.cashbackCardProd && t.cashbackUsageYM).map(t => `${t.cashbackCardInst}|${t.cashbackCardProd}|${t.cashbackUsageYM}`))
      : null;
    incoming.forEach(tx => {
      const cbpKey = (typeKey === 'asset' && tx && tx.isCardBillPayment && tx.cardInst && tx.billYM) ? `${tx.cardInst}|${tx.billYM}` : '';
      const isDupCardBill = mode !== 'replace' && cbpKey && existingCardBillKeys && existingCardBillKeys.has(cbpKey);
      const mcbKey = (typeKey === 'income' && tx && tx.isCheckCardCashback && tx.isMonthlyCheckCardCashback && tx.cashbackCardInst && tx.cashbackCardProd && tx.cashbackUsageYM) ? `${tx.cashbackCardInst}|${tx.cashbackCardProd}|${tx.cashbackUsageYM}` : '';
      const isDupMonthlyCb = mode !== 'replace' && mcbKey && existingMonthlyCbKeys && existingMonthlyCbKeys.has(mcbKey);
      if (!isDupCardBill && !isDupMonthlyCb && (mode === 'replace' || !tx.id || !existingIds.has(tx.id))) {
        if (!tx.id) tx.id = `${typeKey.slice(0, 3)}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        state[stateKey].push(tx);
        applyDelta(tx, +1);
        existingIds.add(tx.id);
        if (cbpKey && existingCardBillKeys) existingCardBillKeys.add(cbpKey);
        if (mcbKey && existingMonthlyCbKeys) existingMonthlyCbKeys.add(mcbKey);
        addedTotal++;
      }
    });
  });

  // Restore extra metadata (국민연금 기존적립분, 부동산 실거래가 메타, 증권 최신현재가, 연봉 오버라이드)
  const meta = pendingImportTxPayload.meta;
  if (meta && typeof meta === 'object') {
    if (meta.nationalPensionBase && typeof meta.nationalPensionBase === 'object') {
      state.nationalPensionBase = JSON.parse(JSON.stringify(meta.nationalPensionBase));
    }
    if (Array.isArray(meta.nationalPensionVoluntary)) {
      if (mode === 'replace') {
        state.nationalPensionVoluntary = JSON.parse(JSON.stringify(meta.nationalPensionVoluntary));
      } else {
        if (!Array.isArray(state.nationalPensionVoluntary)) state.nationalPensionVoluntary = [];
        const existIds = new Set(state.nationalPensionVoluntary.map(x => x && x.id).filter(Boolean));
        meta.nationalPensionVoluntary.forEach(item => {
          if (!item) return;
          if (!item.id || !existIds.has(item.id)) {
            const clone = JSON.parse(JSON.stringify(item));
            if (!clone.id) clone.id = `npsv_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
            state.nationalPensionVoluntary.push(clone);
            existIds.add(clone.id);
          }
        });
      }
    }
    if (typeof meta.annualSalaryOverride === 'number' && meta.annualSalaryOverride > 0) {
      state.annualSalaryOverride = meta.annualSalaryOverride;
    }
    if (meta.salaryHistory && typeof meta.salaryHistory === 'object') {
      if (mode === 'replace') {
        state.salaryHistory = JSON.parse(JSON.stringify(meta.salaryHistory));
      } else {
        if (!state.salaryHistory || typeof state.salaryHistory !== 'object') state.salaryHistory = {};
        Object.entries(meta.salaryHistory).forEach(([yk, entry]) => {
          if (!state.salaryHistory[yk] && entry && typeof entry === 'object') {
            state.salaryHistory[yk] = JSON.parse(JSON.stringify(entry));
          }
        });
      }
      if (typeof ensureSalaryHistory === 'function') ensureSalaryHistory(state);
    }
    // v37.39: 입력데이터 단독 복원 시 세율·기준비율 및 전월세전환율 복구
    if (meta.taxRates && typeof meta.taxRates === 'object') {
      state.taxRates = JSON.parse(JSON.stringify(meta.taxRates));
      if (typeof ensureTaxRates === 'function') ensureTaxRates(state);
    }
    if (typeof meta.rentConversionRate === 'number' && meta.rentConversionRate >= 0) {
      state.rentConversionRate = meta.rentConversionRate;
    }
    if (meta.fxRatesCache && typeof meta.fxRatesCache === 'object') {
      state.fxRatesCache = Object.assign({}, state.fxRatesCache || {}, JSON.parse(JSON.stringify(meta.fxRatesCache)));
    }
    if (meta.fxRatesSyncedAt) state.fxRatesSyncedAt = meta.fxRatesSyncedAt;
    if (Array.isArray(meta.cashflowRules)) state.cashflowRules = JSON.parse(JSON.stringify(meta.cashflowRules));
    if (meta.cashflowSkips && typeof meta.cashflowSkips === 'object') {
      state.cashflowSkips = Object.assign({}, state.cashflowSkips || {}, JSON.parse(JSON.stringify(meta.cashflowSkips)));
    }
    if (meta.lastPriceSync) {
      state.lastPriceSync = meta.lastPriceSync;
    }
    if (meta.isaTaxAnchors && typeof meta.isaTaxAnchors === 'object') {
      (state.accountHierarchy || []).forEach(inst => {
        if (inst.isCardCompany) return;
        (inst.products || []).forEach(p => {
          (p.accounts || []).forEach(a => {
            const k = `${inst.name}|${a.name}`;
            if (meta.isaTaxAnchors[k] && typeof meta.isaTaxAnchors[k] === 'object') {
              a.isaTaxAnchor = JSON.parse(JSON.stringify(meta.isaTaxAnchors[k]));
            }
          });
        });
      });
      if (typeof syncAccountRegistryToApp === 'function') syncAccountRegistryToApp(state);
    }
    if (meta.taxExtraInputs && typeof meta.taxExtraInputs === 'object') {
      if (!state.taxExtraInputs || typeof state.taxExtraInputs !== 'object') state.taxExtraInputs = {};
      Object.entries(meta.taxExtraInputs).forEach(([yk, obj]) => {
        if (obj && typeof obj === 'object') {
          state.taxExtraInputs[yk] = Object.assign({}, state.taxExtraInputs[yk] || {}, JSON.parse(JSON.stringify(obj)));
        }
      });
    }
    // v37.11: 은퇴·DSR·비상금 버퍼 시뮬레이션 설정 복원
    if (meta.fireSimConfig && typeof meta.fireSimConfig === 'object') {
      state.fireSimConfig = JSON.parse(JSON.stringify(meta.fireSimConfig));
    }
    if (typeof meta.dsrSalaryOverride === 'number' && meta.dsrSalaryOverride >= 0) state.dsrSalaryOverride = meta.dsrSalaryOverride;
    if (typeof meta.dsrStressAdd === 'number' && meta.dsrStressAdd >= 0) state.dsrStressAdd = meta.dsrStressAdd;
    if (typeof meta.dsrMortRate === 'number' && meta.dsrMortRate > 0) state.dsrMortRate = meta.dsrMortRate;
    if (typeof meta.dsrCredRate === 'number' && meta.dsrCredRate > 0) state.dsrCredRate = meta.dsrCredRate;
    if (typeof meta.debtSimExtraAmt === 'number' && meta.debtSimExtraAmt >= 0) state.debtSimExtraAmt = meta.debtSimExtraAmt;
    if (typeof meta.cfBufferAmount === 'number' && meta.cfBufferAmount >= 0) state.cfBufferAmount = meta.cfBufferAmount;
  if (meta.rebalanceConfig && typeof meta.rebalanceConfig === 'object') state.rebalanceConfig = JSON.parse(JSON.stringify(meta.rebalanceConfig));
    if (Array.isArray(meta.subscriptions)) {
      if (mode === 'replace') {
        state.subscriptions = JSON.parse(JSON.stringify(meta.subscriptions));
      } else {
        if (!Array.isArray(state.subscriptions)) state.subscriptions = [];
        const existSubIds = new Set(state.subscriptions.map(s => s && s.id).filter(Boolean));
        meta.subscriptions.forEach(sub => {
          if (!sub || (sub.id && existSubIds.has(sub.id))) return;
          const clone = JSON.parse(JSON.stringify(sub));
          if (!clone.id) clone.id = `sub_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
          state.subscriptions.push(clone);
          existSubIds.add(clone.id);
        });
      }
    }
    if (Array.isArray(meta.subscriptionDismissed)) {
      if (mode === 'replace') {
        state.subscriptionDismissed = meta.subscriptionDismissed.slice();
      } else {
        const mergedDis = new Set([...(Array.isArray(state.subscriptionDismissed) ? state.subscriptionDismissed : []), ...meta.subscriptionDismissed]);
        state.subscriptionDismissed = [...mergedDis];
      }
    }
    if (meta.cashflowConfig && typeof meta.cashflowConfig === 'object') {
      state.cashflowConfig = Object.assign({ cmaAccountKey: '', creditLineId: '' }, state.cashflowConfig || {}, JSON.parse(JSON.stringify(meta.cashflowConfig)));
    }
  }

  ensureCategoryHierarchy(state);
  recomputeAllDerivedLedgers();

  // Apply item-level metadata AFTER ledger replay builds items, then re-sync Dashboard totals
  if (meta && typeof meta === 'object') {
    let needSecondRecompute = false;
    if (Array.isArray(meta.realestateMeta) && meta.realestateMeta.length) {
      const reGrp = (state.assetDetails || []).find(g => g.type === 'realestate' || g.catId === 'ast_re');
      if (reGrp && Array.isArray(reGrp.items)) {
        meta.realestateMeta.forEach(rm => {
          const target = reGrp.items.find(it =>
            (rm.sourceAssetTxId && it.sourceAssetTxId === rm.sourceAssetTxId) ||
            (rm.name && it.name === rm.name)
          );
          if (target) {
            if (rm.location) target.location = rm.location;
            if (rm.propType) target.propType = rm.propType;
            if (rm.bizTaxType) target.bizTaxType = rm.bizTaxType;
            if (rm.bizClosedDate) target.bizClosedDate = rm.bizClosedDate;
            if (Number(rm.vatClawbackAmt) > 0) target.vatClawbackAmt = Number(rm.vatClawbackAmt);
            if (rm.bizHistoryNote) target.bizHistoryNote = rm.bizHistoryNote;
            if (Number(rm.currentValue) > 0) target.currentValue = Number(rm.currentValue);
            if (Number(rm.deposit) > 0) target.deposit = Number(rm.deposit);
            if (Number(rm.monthlyRent) > 0) target.monthlyRent = Number(rm.monthlyRent);
            if (rm.lawdCd) target.lawdCd = rm.lawdCd;
            if (rm.complexName) target.complexName = rm.complexName;
            if (Number(rm.areaSqm) > 0) target.areaSqm = Number(rm.areaSqm);
            if (rm.lastRealPriceDate) target.lastRealPriceDate = rm.lastRealPriceDate;
            if (rm.note) target.note = rm.note;
            needSecondRecompute = true;
          }
        });
      }
    }
    if (meta.secCurPrices && typeof meta.secCurPrices === 'object') {
      if (!state.secPriceCache || typeof state.secPriceCache !== 'object') state.secPriceCache = {};
      Object.entries(meta.secCurPrices).forEach(([k, v]) => {
        if (Number(v) > 0) state.secPriceCache[k] = Number(v);
      });
      (state.assetDetails || []).forEach(grp => {
        if (grp.catId !== 'ast_sec' && grp.catId !== 'ast_pen') return;
        (grp.items || []).forEach(it => {
          const k = `${it.institution}|${it.account}|${it.name}`;
          if (Number(meta.secCurPrices[k]) > 0) {
            it.curPrice = Number(meta.secCurPrices[k]);
            needSecondRecompute = true;
          }
        });
      });
    }
    if (needSecondRecompute) {
      recomputeAllDerivedLedgers();
    }
  }
  const saveRes = typeof flushSaveState === 'function' ? await flushSaveState({ forceToast: true }) : (saveState(), { ok: true });
  resetExpEditMode();
  resetIncEditMode();
  resetPayrollEditMode();
  resetDebtEditMode();
  resetAssetEditMode();
  resetSecEditMode();
  renderAll();

  if (!saveRes || saveRes.ok !== false) {
    const txStamp = parseBackupTimestampFromFilename(pendingImportFileName)
      || formatLocalDateTime(pendingImportTxPayload && pendingImportTxPayload.exportedAt, true)
      || '시각 미상';
    saveBackupMeta({
      lastRestoredAt: new Date().toISOString(),
      restoredFileName: pendingImportFileName || '(파일명 없음)',
      restoredFileStamp: txStamp,
      restoredType: 'data',
      restoredAppVersion: (pendingImportTxPayload && pendingImportTxPayload.appVersion) || ''
    });
  }
  if (_pendingAdoptedVault && typeof adoptVaultKeyringAndSession === 'function') {
    adoptVaultKeyringAndSession(_pendingAdoptedVault.keyringCandidate, _pendingAdoptedVault.dekKey);
  }
  pendingImportTxPayload = null;
  pendingImportFileName = '';
  resetRestoreDecryptState();
  renderVaultBackupCard();
  document.getElementById('importTxFileInfo').textContent = '선택된 파일 없음 (.txt 백업 파일을 선택하세요)';
  document.getElementById('confirmImportTxBtn').disabled = true;
  const modeWrap = document.getElementById('dataImportModeWrap');
  if (modeWrap) modeWrap.style.display = 'none';
  updateFullBackupSummary();
  updateTxExportSummary();
  refreshStorageStatusUI(true);
  if (saveRes && !saveRes.ok) {
    showToast(`데이터 복구 후 저장 실패: ${saveRes.error || '저장소 오류'}`, { type: 'error', duration: 5600 });
  } else {
    showToast(`데이터 ${addedTotal}건이 복구(${modeLabel})되어 저장되었습니다.`);
  }
});


/* ================= 5-E. YEAR-END TAX CATEGORY MAPPING MODAL (v36.47) ================= */
function populateTaxMapCat1Dropdown() {
  ensureCategoryHierarchy(state);
  const c1Sel = document.getElementById('taxMapCat1Select');
  if (!c1Sel) return;
  const expCats = (state.categories && state.categories.expense) || [];
  const prev = c1Sel.value;
  c1Sel.innerHTML = expCats.map(c => `<option value="${escapeHtml(c.name)}">${escapeHtml(c.name)}</option>`).join('');
  if (prev && expCats.some(c => c.name === prev)) c1Sel.value = prev;
  populateTaxMapCat2Dropdown();
}

function populateTaxMapCat2Dropdown() {
  const c1Sel = document.getElementById('taxMapCat1Select');
  const c2Sel = document.getElementById('taxMapCat2Select');
  if (!c1Sel || !c2Sel) return;
  const c1Obj = ((state.categories && state.categories.expense) || []).find(c => c.name === c1Sel.value);
  const subs = (c1Obj && c1Obj.subcategories) || [];
  c2Sel.innerHTML = `<option value="__ALL__">중분류 전체 (대분류 일괄)</option>`
    + subs.map(m => `<option value="${m.name}">${m.name}</option>`).join('');
  populateTaxMapCat3Dropdown();
}

function populateTaxMapCat3Dropdown() {
  const c1Sel = document.getElementById('taxMapCat1Select');
  const c2Sel = document.getElementById('taxMapCat2Select');
  const c3Sel = document.getElementById('taxMapCat3Select');
  if (!c1Sel || !c2Sel || !c3Sel) return;
  if (c2Sel.value === '__ALL__') {
    c3Sel.innerHTML = `<option value="__ALL__">소분류 전체</option>`;
    c3Sel.disabled = true;
    return;
  }
  c3Sel.disabled = false;
  const c1Obj = ((state.categories && state.categories.expense) || []).find(c => c.name === c1Sel.value);
  const mObj = ((c1Obj && c1Obj.subcategories) || []).find(m => m.name === c2Sel.value);
  const items = (mObj && mObj.items) || [];
  c3Sel.innerHTML = `<option value="__ALL__">소분류 전체 (중분류 일괄)</option>`
    + items.map(s => `<option value="${s.name}">${s.name}</option>`).join('');
}

function renderTaxMappingModal() {
  ensureTaxCategoryRules(state);
  const bucketSel = document.getElementById('taxMapBucketSelect');
  if (bucketSel && !bucketSel.options.length && typeof TAX_RULE_BUCKETS !== 'undefined') {
    bucketSel.innerHTML = TAX_RULE_BUCKETS.map(b => `<option value="${b.key}">${b.label} (${b.short})</option>`).join('');
  }
  populateTaxMapCat1Dropdown();

  const kwInp = document.getElementById('taxMarketKeywordsInput');
  if (kwInp) {
    kwInp.value = (state.taxCategoryRules.marketKeywords || []).join(', ');
  }

  const listEl = document.getElementById('taxMapBucketsContainer');
  if (!listEl || typeof TAX_RULE_BUCKETS === 'undefined') return;

  listEl.innerHTML = TAX_RULE_BUCKETS.map(b => {
    const arr = state.taxCategoryRules[b.key] || [];
    const chipsHtml = arr.length
      ? arr.map((rp, idx) => `
          <span class="tax-map-chip">
            <span>${rp}</span>
            <button type="button" class="tax-map-chip-del" data-tax-del-bucket="${b.key}" data-tax-del-idx="${idx}" title="삭제">&times;</button>
          </span>
        `).join('')
      : `<span style="font-size:11px; color:var(--text-muted);">등록된 지출 분류 없음</span>`;
    return `
      <div class="tax-map-bucket-card" style="--bucket-col:${b.color};">
        <div class="tax-map-bucket-head">
          <span class="tax-map-bucket-title">${b.label} <span class="exp-tax-badge-mini" style="background:${b.color};">${b.short}</span></span>
          <span class="cat-mgr-count">${arr.length}개</span>
        </div>
        <div class="tax-map-bucket-desc">${b.desc}</div>
        <div class="tax-map-chips">${chipsHtml}</div>
      </div>
    `;
  }).join('');

  listEl.querySelectorAll('[data-tax-del-bucket]').forEach(btn => {
    btn.addEventListener('click', () => {
      const bk = btn.dataset.taxDelBucket;
      const idx = Number(btn.dataset.taxDelIdx);
      if (!Array.isArray(state.taxCategoryRules[bk])) return;
      state.taxCategoryRules[bk].splice(idx, 1);
      saveState();
      renderTaxMappingModal();
      renderAll();
    });
  });
}

function openTaxMappingModal() {
  renderTaxMappingModal();
  openSettingsModal('taxMappingModal');
}

const openTaxMapSettingsBtnEl = document.getElementById('openTaxMapSettingsBtn');
if (openTaxMapSettingsBtnEl) {
  openTaxMapSettingsBtnEl.addEventListener('click', openTaxMappingModal);
}

const taxMapCat1SelEl = document.getElementById('taxMapCat1Select');
if (taxMapCat1SelEl) taxMapCat1SelEl.addEventListener('change', populateTaxMapCat2Dropdown);
const taxMapCat2SelEl = document.getElementById('taxMapCat2Select');
if (taxMapCat2SelEl) taxMapCat2SelEl.addEventListener('change', populateTaxMapCat3Dropdown);

const addTaxMapRuleBtnEl = document.getElementById('addTaxMapRuleBtn');
if (addTaxMapRuleBtnEl) {
  addTaxMapRuleBtnEl.addEventListener('click', () => {
    ensureTaxCategoryRules(state);
    const bk = (document.getElementById('taxMapBucketSelect') && document.getElementById('taxMapBucketSelect').value) || 'medical';
    const c1 = (document.getElementById('taxMapCat1Select') && document.getElementById('taxMapCat1Select').value) || '';
    const c2 = (document.getElementById('taxMapCat2Select') && document.getElementById('taxMapCat2Select').value) || '__ALL__';
    const c3 = (document.getElementById('taxMapCat3Select') && document.getElementById('taxMapCat3Select').value) || '__ALL__';
    if (!c1) { showToast('먼저 지출 대분류를 선택하세요.'); return; }
    const path = c2 === '__ALL__' ? c1 : (c3 === '__ALL__' ? `${c1} › ${c2}` : `${c1} › ${c2} › ${c3}`);
    const arr = state.taxCategoryRules[bk] || [];
    if (arr.includes(path)) {
      showToast('이미 해당 항목에 등록된 분류입니다.');
      return;
    }
    arr.push(path);
    state.taxCategoryRules[bk] = arr;
    saveState();
    renderTaxMappingModal();
    renderAll();
    showToast(`'${path}' 분류가 추가되었습니다.`);
  });
}

const autoSuggestTaxMapBtnEl = document.getElementById('autoSuggestTaxMapBtn');
if (autoSuggestTaxMapBtnEl) {
  autoSuggestTaxMapBtnEl.addEventListener('click', () => {
    if (typeof getSuggestedTaxRulesFromExpenseCategories !== 'function') return;
    ensureTaxCategoryRules(state);
    const sug = getSuggestedTaxRulesFromExpenseCategories();
    let added = 0;
    Object.keys(sug).forEach(k => {
      const arr = state.taxCategoryRules[k] || [];
      sug[k].forEach(p => {
        if (!arr.includes(p)) { arr.push(p); added++; }
      });
      state.taxCategoryRules[k] = arr;
    });
    saveState();
    renderTaxMappingModal();
    renderAll();
    showToast(added > 0 ? `현재 지출 분류에서 추천 규칙 ${added}건을 자동 매핑했습니다.` : '새로 추가할 추천 분류가 없습니다. 직접 선택해 추가하세요.');
  });
}

const clearAllTaxMapBtnEl = document.getElementById('clearAllTaxMapBtn');
if (clearAllTaxMapBtnEl) {
  clearAllTaxMapBtnEl.addEventListener('click', () => {
    if (!confirm('등록된 모든 연말정산 분류 매핑을 비우시겠습니까? (전통시장 키워드는 유지)')) return;
    ensureTaxCategoryRules(state);
    ['medical', 'transit', 'culture', 'market', 'education', 'donation', 'rent', 'excluded'].forEach(k => {
      state.taxCategoryRules[k] = [];
    });
    saveState();
    renderTaxMappingModal();
    renderAll();
    showToast('연말정산 분류 매핑이 초기화되었습니다.');
  });
}

const saveTaxMarketKwBtnEl = document.getElementById('saveTaxMarketKwBtn');
if (saveTaxMarketKwBtnEl) {
  saveTaxMarketKwBtnEl.addEventListener('click', () => {
    ensureTaxCategoryRules(state);
    const raw = (document.getElementById('taxMarketKeywordsInput') && document.getElementById('taxMarketKeywordsInput').value) || '';
    const kws = [...new Set(raw.split(/[,，\n]/).map(s => s.trim()).filter(Boolean))];
    state.taxCategoryRules.marketKeywords = kws;
    saveState();
    renderTaxMappingModal();
    renderAll();
    showToast(`전통시장 자동인식 키워드 ${kws.length}개가 저장되었습니다.`);
  });
}
