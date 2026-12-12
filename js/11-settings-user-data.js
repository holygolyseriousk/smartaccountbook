/* js/11-settings-user-data.js — 설정: 사용자 관리, 임대 전환율, Gemini API 키 설정, 데이터 백업·복원·초기화 */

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
  (state.debtTransactions || []).forEach(tx => { if (tx.debtor === oldName) tx.debtor = newName; });
  (state.assetTransactions || []).forEach(tx => { if (tx.owner === oldName) tx.owner = newName; });
}

function countUserTransactions(userName) {
  let cnt = 0;
  (state.expenseTransactions || []).forEach(t => { if (t.user === userName) cnt++; });
  (state.incomeTransactions || []).forEach(t => { if (t.user === userName) cnt++; });
  (state.debtTransactions || []).forEach(t => { if (t.debtor === userName) cnt++; });
  (state.assetTransactions || []).forEach(t => { if (t.owner === userName) cnt++; });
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
            <span class="cat-mgr-name">${u.name}</span>
            <span class="cat-mgr-count">거래 ${txCnt}건</span>
          </div>
          <div class="cat-mgr-sub">${u.note || '설명 없음'}</div>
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
      document.getElementById('userModalEditBannerText').textContent = `✎ '${target.name}' 사용자 수정 중`;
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
document.getElementById('openRentSettingsBtn').addEventListener('click', () => {
  const convInp = document.getElementById('setRentConvRateInput');
  if (convInp) convInp.value = Number(state.rentConversionRate ?? 0);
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
      msgEl.innerHTML = `<span style="color:var(--col-expense);">${err.message}</span>`;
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
      if (msgEl) msgEl.innerHTML = `<span style="color:var(--col-expense);">연결 실패: ${err.message}</span>`;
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
      if (msgEl) msgEl.innerHTML = `<span style="color:var(--col-expense);">연결 실패: ${err.message}</span>`;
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
    msgEl.innerHTML = `<span style="color:var(--col-expense);">연결 실패: ${err.message}</span>`;
  }
});

[
  ['closeCatSettingsModal', 'catSettingsModal'],
  ['closeAcctSettingsModal', 'acctSettingsModal'],
  ['closeRentSettingsModal', 'rentRateSettingsModal'],
  ['closeUserSettingsModal', 'userSettingsModal'],
  ['closeDataSettingsModal', 'dataSettingsModal'],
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

  const rentBadge = document.getElementById('tileRentSummary');
  if (rentBadge) rentBadge.textContent = `연 ${Number(state.rentConversionRate ?? 0)}%`;

  refreshApiStatusBadges();
}

document.getElementById('saveRentConvRateBtn').addEventListener('click', () => {
  const val = Number(document.getElementById('setRentConvRateInput').value);
  if (isNaN(val) || val < 0) { showToast('올바른 전월세전환율을 입력하세요.'); return; }
  state.rentConversionRate = val;
  saveState();
  if (document.getElementById('debtCatSelect').value === '임대보증금') {
    setCommaVal('debtRateInput', val, true);
    updateDebtPreview();
  }
  renderSettings();
  showToast(`기본 전월세전환율이 연 ${val}%로 저장되었습니다.`);
});

function zeroAllDataOnly(targetState) {
  if (!targetState) return;
  targetState.secTransactions = [];
  targetState.expenseTransactions = [];
  targetState.incomeTransactions = [];
  targetState.debtTransactions = [];
  targetState.assetTransactions = [];
  targetState.virtualIncomeTransactions = [];
  targetState.payrollRecords = [];
  targetState.annualSalaryOverride = 0;
  targetState.logs = [];
  targetState.lastPriceSync = null;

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
      });
    });
  });

  (targetState.assetDetails || []).forEach(grp => {
    if (grp.baseItems) grp.baseItems = [];
    grp.items = [];
    if (grp.accountMeta) grp.accountMeta = {};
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
}

function snapshotPresetSetup(curState) {
  if (!curState) return null;
  const clone = (v) => {
    try { return JSON.parse(JSON.stringify(v)); } catch (e) { return null; }
  };
  return {
    categories: clone(curState.categories),
    accountHierarchy: clone(curState.accountHierarchy),
    paymentHierarchy: clone(curState.paymentHierarchy),
    users: clone(curState.users),
    rentConvRate: curState.rentConversionRate
  };
}

function applyPresetSetup(targetState, snap) {
  if (!targetState || !snap) return;
  if (snap.categories) targetState.categories = snap.categories;
  if (snap.accountHierarchy) targetState.accountHierarchy = snap.accountHierarchy;
  if (snap.paymentHierarchy) targetState.paymentHierarchy = snap.paymentHierarchy;
  if (snap.users) targetState.users = snap.users;
  if (typeof snap.rentConvRate === 'number' && !isNaN(snap.rentConvRate)) {
    targetState.rentConvRate = snap.rentConvRate;
  }
}

document.getElementById('clearAllDataBtn').addEventListener('click', () => {
  if (!confirm('입력된 모든 데이터(지출·수입·증권·자산·부채·급여·잔액·이력)를 삭제하시겠습니까? (샘플 데이터는 복원되지 않습니다)')) return;
  const keepSetup = snapshotPresetSetup(state);
  state = getEmptyState();
  applyPresetSetup(state, keepSetup);
  zeroAllDataOnly(state);
  ensureCategoryHierarchy(state);
  syncAccountRegistryToApp(state);
  recomputeAllDerivedLedgers();
  zeroAllDataOnly(state);
  saveState();
  resetExpEditMode();
  resetIncEditMode();
  resetPayrollEditMode();
  resetDebtEditMode();
  resetAssetEditMode();
  resetSecEditMode();
  resetGenEditMode();
  renderAll();
  closeSettingsModal('dataSettingsModal');
  showToast('입력된 모든 데이터가 삭제되었습니다.');
});

document.getElementById('resetDataBtn').addEventListener('click', () => {
  if (!confirm('저장된 모든 설정 데이터(계좌·카드·분류·사용자·임대전환율)를 삭제하시겠습니까?')) return;
  clearSavedSettingsOnly(state);
  saveState();
  renderAll();
  closeSettingsModal('dataSettingsModal');
  showToast('저장된 모든 설정 데이터가 삭제되었습니다. 백업본으로 복원하세요.');
});

/* ================= 5-C. DATA MANAGEMENT: SETTINGS TEXT BACKUP & TX .TXT EXPORT/RESTORE (v26) ================= */
const DATA_TX_META = {
  expense:    { label: '지출', key: 'expenseTransactions', dateField: 'date' },
  income:     { label: '수입', key: 'incomeTransactions',  dateField: 'date' },
  securities: { label: '증권', key: 'secTransactions',     dateField: 'date' },
  asset:      { label: '자산', key: 'assetTransactions',   dateField: 'date' },
  debt:       { label: '부채', key: 'debtTransactions',    dateField: 'startDate' },
  payroll:    { label: '급여명세서', key: 'payrollRecords', dateField: 'payDate' }
};
const ALL_TX_TYPES = ['expense', 'income', 'securities', 'asset', 'debt', 'payroll'];

let selectedExportCats = new Set(ALL_TX_TYPES);
let dataExpStartIso = '';
let dataExpEndIso = '';
let pendingImportTxPayload = null;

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

function setDataSubTab(tabKey) {
  document.querySelectorAll('#dataSubTabs .data-sub-tab').forEach(b => {
    b.classList.toggle('active', b.dataset.dsub === tabKey);
  });
  ['settings', 'txdata', 'reset'].forEach(k => {
    document.getElementById(`data-sub-${k}`).classList.toggle('active', k === tabKey);
  });
  if (tabKey === 'txdata') updateTxExportSummary();
}

document.querySelectorAll('#dataSubTabs .data-sub-tab').forEach(btn => {
  btn.addEventListener('click', () => setDataSubTab(btn.dataset.dsub));
});

function initDataManagementModal() {
  const y = state.currentYear, m = state.currentMonth;
  if (!dataExpStartIso) dataExpStartIso = `${y}-${pad2(m)}-01`;
  if (!dataExpEndIso) dataExpEndIso = `${y}-${pad2(m)}-${pad2(daysInMonth(y, m))}`;
  document.getElementById('dataExpStartDisp').textContent = formatCompactDateDisplay(dataExpStartIso);
  document.getElementById('dataExpEndDisp').textContent = formatCompactDateDisplay(dataExpEndIso);
  pendingImportTxPayload = null;
  document.getElementById('importTxFileInput').value = '';
  document.getElementById('importTxFileInfo').textContent = '선택된 파일 없음 (.txt 파일을 선택하세요)';
  document.getElementById('confirmImportTxBtn').disabled = true;
  updateExportCatPillsUI();
  updateTxExportSummary();
}

/* ---- 1) 현재 설정 세팅값 텍스트 백업 / 복원 ---- */
function buildSettingsBackupPayload() {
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
          perfBasis: p.perfBasis === 'cur_bill' ? 'cur_bill' : 'prev_perf',
          noPerfTotalLimit: Number(p.noPerfTotalLimit) || 0,
          perfTiers: JSON.parse(JSON.stringify(p.perfTiers || [])),
          perfExcludedCats: Array.isArray(p.perfExcludedCats) ? p.perfExcludedCats.slice() : [],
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
            targetDailyCounts: (s.targetDailyCounts && typeof s.targetDailyCounts === 'object') ? JSON.parse(JSON.stringify(s.targetDailyCounts)) : {}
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
          taxType: a.taxType || ''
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
        perfBasis: p.perfBasis === 'cur_bill' ? 'cur_bill' : 'prev_perf',
        perfTiers: JSON.parse(JSON.stringify(p.perfTiers || [])),
        benefitCategories: (p.benefitCategories || []).map(bc => ({
          name: bc.name,
          limit: Number(bc.limit) || 0,
          areas: (bc.areas || []).map(ar => ({ name: ar.name, perTxLimit: Number(ar.perTxLimit) || 0, dailyCountLimit: Number(ar.dailyCountLimit) || 0 }))
        }))
      }))
    }))
  }));

  return {
    type: 'smartview_settings_v1',
    appVersion: 'v36',
    exportedAt: new Date().toISOString(),
    settings: {
      rentConversionRate: Number(state.rentConversionRate ?? 0),
      users: (state.users || getDefaultUsers()).map(u => ({
        id: u.id,
        name: u.name,
        color: u.color || '#2563eb',
        note: u.note || ''
      })),
      categories: cleanCategories,
      accountHierarchy: cleanAccounts,
      paymentHierarchy: cleanPayments
    }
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
  if (Array.isArray(cfg.users) && cfg.users.length) {
    state.users = cfg.users.map((u, idx) => ({
      id: u.id || `usr_${Date.now()}_${idx}`,
      name: u.name || `사용자${idx + 1}`,
      color: u.color || USER_COLOR_PALETTE[idx % USER_COLOR_PALETTE.length],
      note: u.note || ''
    }));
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
            perfBasis: p.perfBasis === 'cur_bill' ? 'cur_bill' : 'prev_perf',
            noPerfTotalLimit: Number(p.noPerfTotalLimit) || 0,
            perfTiers: Array.isArray(p.perfTiers) ? JSON.parse(JSON.stringify(p.perfTiers)) : [],
            perfExcludedCats: Array.isArray(p.perfExcludedCats) ? p.perfExcludedCats.slice() : [],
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
              targetDailyCounts: (s.targetDailyCounts && typeof s.targetDailyCounts === 'object') ? JSON.parse(JSON.stringify(s.targetDailyCounts)) : {}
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
              perfBasis: p.perfBasis === 'cur_bill' ? 'cur_bill' : 'prev_perf',
              perfTiers: JSON.parse(JSON.stringify(p.perfTiers || [])),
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
                      dailyCountLimit: Number(ar.dailyCountLimit) || (oldAr ? (Number(oldAr.dailyCountLimit) || 0) : 0)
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

document.getElementById('genSettingsTextBtn').addEventListener('click', () => {
  const jsonStr = JSON.stringify(buildSettingsBackupPayload(), null, 2);
  const ta = document.getElementById('settingsBackupTextarea');
  ta.value = jsonStr;
  ta.scrollTop = 0;
  showToast('현재 설정 세팅값이 텍스트로 생성되었습니다.');
});

document.getElementById('copySettingsTextBtn').addEventListener('click', async () => {
  const ta = document.getElementById('settingsBackupTextarea');
  if (!ta.value.trim()) {
    ta.value = JSON.stringify(buildSettingsBackupPayload(), null, 2);
  }
  try {
    await navigator.clipboard.writeText(ta.value);
    showToast('설정 백업 텍스트가 클립보드에 복사되었습니다.');
  } catch (e) {
    ta.select();
    document.execCommand('copy');
    showToast('설정 백업 텍스트가 복사되었습니다.');
  }
});

document.getElementById('downloadSettingsTxtBtn').addEventListener('click', () => {
  const ta = document.getElementById('settingsBackupTextarea');
  const text = ta.value.trim() || JSON.stringify(buildSettingsBackupPayload(), null, 2);
  ta.value = text;
  const stamp = getTodayISO().replace(/-/g, '');
  downloadTextFile(`smartview_설정백업_${stamp}.txt`, text);
  showToast('설정 백업 .txt 파일이 저장되었습니다.');
});

document.getElementById('uploadSettingsTxtBtn').addEventListener('click', () => {
  document.getElementById('uploadSettingsTxtInput').click();
});

document.getElementById('uploadSettingsTxtInput').addEventListener('change', e => {
  const file = e.target.files && e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    document.getElementById('settingsBackupTextarea').value = String(reader.result || '');
    showToast(`'${file.name}' 파일을 불러왔습니다. '텍스트로 설정 복원'을 눌러 적용하세요.`);
  };
  reader.readAsText(file, 'utf-8');
  e.target.value = '';
});

document.getElementById('restoreSettingsTextBtn').addEventListener('click', () => {
  const raw = document.getElementById('settingsBackupTextarea').value.trim();
  if (!raw) { showToast('복원할 설정 텍스트를 먼저 붙여넣어 주세요.'); return; }
  try {
    const parsed = JSON.parse(raw);
    if (parsed.type !== 'smartview_settings_v1' || !parsed.settings) {
      showToast('설정 백업 형식이 아닙니다. (smartview_settings_v1 필요)');
      return;
    }
    if (!confirm('입력한 텍스트로 현재 분류·계좌·수수료·결제수단·임대전환율 설정을 복원하시겠습니까?')) return;
    applySettingsBackupPayload(parsed);
    showToast('설정 세팅값이 성공적으로 복원되었습니다.');
  } catch (err) {
    showToast('텍스트 파싱 오류: 올바른 JSON 백업 텍스트인지 확인하세요.');
  }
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

document.getElementById('exportTxTxtBtn').addEventListener('click', () => {
  if (!selectedExportCats.size) { showToast('내보낼 입력분류를 1개 이상 선택하세요.'); return; }
  const { range, data, counts, total } = collectFilteredExportData();
  const catsArr = ALL_TX_TYPES.filter(k => selectedExportCats.has(k));
  const catTag = catsArr.length === ALL_TX_TYPES.length
    ? '전체'
    : (catsArr.length === 1 ? DATA_TX_META[catsArr[0]].label : `${DATA_TX_META[catsArr[0]].label}외${catsArr.length - 1}`);

  const payload = {
    type: 'smartview_transactions_v1',
    appVersion: 'v36',
    exportedAt: new Date().toISOString(),
    categories: catsArr,
    period: { mode: range.mode, label: range.label, start: range.start, end: range.end },
    counts,
    totalCount: total,
    data
  };

  const filename = `smartview_입력데이터_${catTag}_${range.tag}.txt`;
  downloadTextFile(filename, JSON.stringify(payload, null, 2));
  showToast(`입력데이터 ${total}건이 '${filename}' 파일로 저장되었습니다.`);
});

document.getElementById('pickImportTxFileBtn').addEventListener('click', () => {
  document.getElementById('importTxFileInput').click();
});

document.getElementById('importTxFileInput').addEventListener('change', e => {
  const file = e.target.files && e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const parsed = JSON.parse(String(reader.result || ''));
      if (!parsed || parsed.type !== 'smartview_transactions_v1' || !parsed.data || typeof parsed.data !== 'object') {
        pendingImportTxPayload = null;
        document.getElementById('importTxFileInfo').innerHTML = `<span style="color:var(--col-expense);">오류: 올바른 입력데이터 .txt 파일이 아닙니다.</span>`;
        document.getElementById('confirmImportTxBtn').disabled = true;
        return;
      }
      const includedTypes = ALL_TX_TYPES.filter(k => Array.isArray(parsed.data[k]));
      if (!includedTypes.length) {
        pendingImportTxPayload = null;
        document.getElementById('importTxFileInfo').innerHTML = `<span style="color:var(--col-expense);">복원할 입력데이터 항목이 비어 있습니다.</span>`;
        document.getElementById('confirmImportTxBtn').disabled = true;
        return;
      }
      pendingImportTxPayload = parsed;
      const summaryStr = includedTypes.map(k => `${DATA_TX_META[k].label} ${parsed.data[k].length}건`).join(' · ');
      const periodStr = (parsed.period && parsed.period.label) ? ` [${parsed.period.label}]` : '';
      document.getElementById('importTxFileInfo').innerHTML = `<strong>${file.name}</strong>${periodStr}<br/><span style="color:var(--col-income);">${summaryStr}</span>`;
      document.getElementById('confirmImportTxBtn').disabled = false;
    } catch (err) {
      pendingImportTxPayload = null;
      document.getElementById('importTxFileInfo').innerHTML = `<span style="color:var(--col-expense);">파일 읽기 오류: 올바른 .txt 백업 파일인지 확인하세요.</span>`;
      document.getElementById('confirmImportTxBtn').disabled = true;
    }
  };
  reader.readAsText(file, 'utf-8');
  e.target.value = '';
});

document.getElementById('confirmImportTxBtn').addEventListener('click', () => {
  if (!pendingImportTxPayload || !pendingImportTxPayload.data) {
    showToast('먼저 복원할 .txt 파일을 선택하세요.');
    return;
  }
  const mode = document.getElementById('dataImportMode').value || 'merge';
  const data = pendingImportTxPayload.data;
  const includedTypes = ALL_TX_TYPES.filter(k => Array.isArray(data[k]));
  const modeLabel = mode === 'replace' ? '분류별 덮어쓰기' : '병합 복원';
  const catLabels = includedTypes.map(k => `${DATA_TX_META[k].label}(${data[k].length}건)`).join(', ');

  if (!confirm(`[${modeLabel}] 방식으로 ${catLabels} 데이터를 복원하시겠습니까?`)) return;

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
    incoming.forEach(tx => {
      if (mode === 'replace' || !tx.id || !existingIds.has(tx.id)) {
        if (!tx.id) tx.id = `${typeKey.slice(0, 3)}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        state[stateKey].push(tx);
        applyDelta(tx, +1);
        existingIds.add(tx.id);
        addedTotal++;
      }
    });
  });

  recomputeAllDerivedLedgers();
  saveState();
  resetExpEditMode();
  resetIncEditMode();
  resetPayrollEditMode();
  resetDebtEditMode();
  resetAssetEditMode();
  resetSecEditMode();
  renderAll();

  pendingImportTxPayload = null;
  document.getElementById('importTxFileInfo').textContent = '선택된 파일 없음 (.txt 파일을 선택하세요)';
  document.getElementById('confirmImportTxBtn').disabled = true;
  updateTxExportSummary();
  showToast(`입력데이터 ${addedTotal}건이 복원(${modeLabel})되었습니다.`);
});
