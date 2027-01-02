/* js/20-cloud-sync.js — Firebase Auth(Google) + Firestore 영역별·연도별 분할 완전 실시간 동기화 (v38.16) */

const CLOUD_FIREBASE_CONFIG = {
  apiKey: "AIzaSyC3RH-gRr6QLg-hBWxif0zhLm3PlbKjkk0",
  authDomain: "smartaccountbook-6dc40.firebaseapp.com",
  projectId: "smartaccountbook-6dc40",
  storageBucket: "smartaccountbook-6dc40.firebasestorage.app",
  messagingSenderId: "771208049011",
  appId: "1:771208049011:web:86fc8b49c80bf6b8aed506"
};

const CS_DEVICE_ID_KEY = 'smartview_cloud_device_id_v1';
const CS_LAST_REV_KEY = 'smartview_cloud_last_rev_v1';
const CS_LOCAL_TS_KEY = 'smartview_local_saved_ts_v1';
const CS_MAX_DOC_CHARS = 220000; // 한글 3바이트 기준 최대 ~660KB (Firestore 1MB 제한 안전 회피)

const cloudSyncState = {
  sdkAvailable: false,
  initialized: false,
  app: null,
  auth: null,
  db: null,
  user: null,
  status: 'idle', // 'idle' | 'connecting' | 'synced' | 'syncing' | 'offline' | 'error'
  statusText: '미연결',
  lastSyncAt: 0,
  lastRev: 0,
  lastError: '',
  chunkInfo: '',
  unsubscribe: null,
  pushTimer: null,
  suppressPush: false,
  initialSnapshotHandled: false,
  lastPushedHashes: new Map(),
  knownCloudExpYears: new Set(),
  knownCloudDocIds: new Set()
};

function csEsc(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function getCloudDeviceId() {
  try {
    let id = localStorage.getItem(CS_DEVICE_ID_KEY);
    if (!id) {
      id = 'dev_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
      localStorage.setItem(CS_DEVICE_ID_KEY, id);
    }
    return id;
  } catch (e) {
    return 'dev_session_' + Math.random().toString(36).slice(2, 8);
  }
}

function csHashString(str) {
  let h1 = 0xdeadbeef ^ str.length;
  let h2 = 0x41c6ce57 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36) + '_' + str.length;
}

function csFormatTime(ts) {
  if (!ts) return '-';
  const d = new Date(ts);
  const p = n => String(n).padStart(2, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

function csHasMeaningfulLocalData(st) {
  if (!st || typeof st !== 'object') return false;
  return (
    (Array.isArray(st.expenseTransactions) && st.expenseTransactions.length > 0) ||
    (Array.isArray(st.incomeTransactions) && st.incomeTransactions.length > 0) ||
    (Array.isArray(st.assetTransactions) && st.assetTransactions.length > 0) ||
    (Array.isArray(st.secTransactions) && st.secTransactions.length > 0) ||
    (Array.isArray(st.debtTransactions) && st.debtTransactions.length > 0) ||
    (Array.isArray(st.paymentHierarchy) && st.paymentHierarchy.length > 0)
  );
}

/* ---- 영역별 + 연도별 분할 직렬화 ---- */
const CS_INCOME_KEYS = ['incomeTransactions', 'payrollRecords', 'virtualIncomeTransactions', 'salaryHistory'];
const CS_ASSET_DEBT_KEYS = ['assetTransactions', 'debtTransactions', 'secTransactions', 'fxTransactions', 'leaseContracts', 'assetDetails'];

function splitStateIntoCloudChunks(targetState) {
  const compact = typeof buildCompactStateForStorage === 'function'
    ? buildCompactStateForStorage(targetState)
    : Object.assign({}, targetState);

  const chunks = new Map();

  // 1) 연도별 지출 분할 (exp_YYYY)
  const expByYear = new Map();
  (compact.expenseTransactions || []).forEach(tx => {
    const yr = (tx && typeof tx.date === 'string' && /^\d{4}/.test(tx.date)) ? tx.date.slice(0, 4) : 'other';
    if (!expByYear.has(yr)) expByYear.set(yr, []);
    expByYear.get(yr).push(tx);
  });
  const expYears = [...expByYear.keys()].sort();
  expYears.forEach(yr => {
    const payload = JSON.stringify(expByYear.get(yr));
    chunks.set(`exp_${yr}`, { payload, hash: csHashString(payload) });
  });

  // 2) 수입 영역 (incomes)
  const incObj = {};
  CS_INCOME_KEYS.forEach(k => { if (compact[k] !== undefined) incObj[k] = compact[k]; });
  const incPayload = JSON.stringify(incObj);
  chunks.set('incomes', { payload: incPayload, hash: csHashString(incPayload) });

  // 3) 자산·부채·증권 영역 (assets_debts)
  const adObj = {};
  CS_ASSET_DEBT_KEYS.forEach(k => { if (compact[k] !== undefined) adObj[k] = compact[k]; });
  const adPayload = JSON.stringify(adObj);
  chunks.set('assets_debts', { payload: adPayload, hash: csHashString(adPayload) });

  // 4) 메타·설정 영역 (meta)
  const skipKeys = new Set(['expenseTransactions', ...CS_INCOME_KEYS, ...CS_ASSET_DEBT_KEYS]);
  const metaObj = {};
  Object.keys(compact).forEach(k => {
    if (!skipKeys.has(k) && compact[k] !== undefined) {
      metaObj[k] = compact[k];
    }
  });
  const metaPayload = JSON.stringify(metaObj);
  chunks.set('meta', { payload: metaPayload, hash: csHashString(metaPayload), expYears });

  return { chunks, expYears };
}


function expandLogicalChunksToPhysicalDocs(logicalChunks) {
  const phys = new Map();
  logicalChunks.forEach((ch, baseId) => {
    const str = String(ch.payload || '');
    if (str.length <= CS_MAX_DOC_CHARS) {
      phys.set(baseId, {
        payload: str,
        hash: ch.hash,
        partCount: 1,
        expYears: ch.expYears
      });
    } else {
      const parts = [];
      for (let i = 0; i < str.length; i += CS_MAX_DOC_CHARS) {
        parts.push(str.slice(i, i + CS_MAX_DOC_CHARS));
      }
      phys.set(baseId, {
        payload: parts[0],
        hash: csHashString(parts[0] + '|' + parts.length),
        partCount: parts.length,
        expYears: ch.expYears
      });
      for (let i = 1; i < parts.length; i++) {
        const pId = `${baseId}__p${i}`;
        phys.set(pId, {
          payload: parts[i],
          hash: csHashString(parts[i]),
          partOf: baseId,
          partIndex: i
        });
      }
    }
  });
  return phys;
}

function readCombinedPayloadFromDocs(docsById, baseId) {
  const root = docsById.get(baseId);
  if (!root || typeof root.payload !== 'string') return null;
  const cnt = Number(root.partCount) || 1;
  if (cnt <= 1) return root.payload;
  let full = root.payload;
  for (let i = 1; i < cnt; i++) {
    const partDoc = docsById.get(`${baseId}__p${i}`);
    if (!partDoc || typeof partDoc.payload !== 'string') return null;
    full += partDoc.payload;
  }
  return full;
}

function reassembleStateFromCloudDocs(docsById) {
  const metaDoc = docsById.get('meta');
  const metaStr = readCombinedPayloadFromDocs(docsById, 'meta');
  if (!metaDoc || !metaStr) return null;

  const metaObj = JSON.parse(metaStr);
  const merged = Object.assign({}, metaObj);

  // 수입 복원
  const incStr = readCombinedPayloadFromDocs(docsById, 'incomes');
  if (incStr) {
    Object.assign(merged, JSON.parse(incStr));
  }

  // 자산·부채 복원
  const adStr = readCombinedPayloadFromDocs(docsById, 'assets_debts');
  if (adStr) {
    Object.assign(merged, JSON.parse(adStr));
  }

  // 연도별 지출 병합
  const expYears = Array.isArray(metaDoc.expYears) ? metaDoc.expYears : [];
  const allExp = [];
  expYears.forEach(yr => {
    const eStr = readCombinedPayloadFromDocs(docsById, `exp_${yr}`);
    if (eStr) {
      const arr = JSON.parse(eStr);
      if (Array.isArray(arr)) {
        for (let i = 0; i < arr.length; i++) allExp.push(arr[i]);
      }
    }
  });
  merged.expenseTransactions = allExp;
  return merged;
}

function setCloudSyncStatus(status, statusText, errMsg = '') {
  cloudSyncState.status = status;
  cloudSyncState.statusText = statusText;
  cloudSyncState.lastError = errMsg || '';
  renderCloudSyncHeaderDot();
  renderCloudSyncSettingsCard();
}

function renderCloudSyncHeaderDot() {
  const headerRight = document.querySelector('.header-right');
  if (!headerRight) return;
  let btn = document.getElementById('cloudSyncHeaderDot');
  if (!btn) {
    btn = document.createElement('button');
    btn.id = 'cloudSyncHeaderDot';
    btn.type = 'button';
    btn.className = 'cloud-sync-header-dot';
    btn.title = '클라우드 실시간 동기화 설정 열기';
    btn.addEventListener('click', () => {
      const setBtn = document.querySelector('.nav-btn[data-tab="settings"]');
      if (setBtn) setBtn.click();
    });
    const pill = document.getElementById('screenModeHeaderPill');
    const verEl = headerRight.querySelector('.version-text');
    if (pill) headerRight.insertBefore(btn, pill);
    else if (verEl) headerRight.insertBefore(btn, verEl);
    else headerRight.appendChild(btn);
  }

  btn.classList.remove('is-connected', 'is-syncing', 'is-error');
  if (!cloudSyncState.user) {
    btn.style.display = 'none';
    return;
  }
  btn.style.display = 'inline-flex';
  if (cloudSyncState.status === 'syncing' || cloudSyncState.status === 'connecting') {
    btn.classList.add('is-syncing');
    btn.innerHTML = `<span class="cs-dot"></span><span>동기화</span>`;
  } else if (cloudSyncState.status === 'error') {
    btn.classList.add('is-error');
    btn.innerHTML = `<span class="cs-dot"></span><span>오류</span>`;
  } else if (cloudSyncState.status === 'offline') {
    btn.innerHTML = `<span class="cs-dot"></span><span>오프라인</span>`;
  } else {
    btn.classList.add('is-connected');
    btn.innerHTML = `<span class="cs-dot"></span><span>실시간</span>`;
  }
}

function renderCloudSyncSettingsCard() {
  const tabSettings = document.getElementById('tab-settings');
  if (!tabSettings) return;
  let card = document.getElementById('cloudSyncSettingsCard');
  if (!card) {
    card = document.createElement('div');
    card.id = 'cloudSyncSettingsCard';
    card.className = 'cloud-sync-card';
    const smCard = document.getElementById('screenModeSettingsCard');
    if (smCard && smCard.nextSibling) tabSettings.insertBefore(card, smCard.nextSibling);
    else if (smCard) tabSettings.appendChild(card);
    else tabSettings.insertBefore(card, tabSettings.firstChild);
  }

  const u = cloudSyncState.user;
  const badgeCol = cloudSyncState.status === 'synced'
    ? 'var(--col-income)'
    : (cloudSyncState.status === 'error' ? 'var(--col-expense)' : 'var(--col-asset)');

  if (!cloudSyncState.sdkAvailable) {
    card.innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; flex-wrap:wrap;">
        <div style="font-size:13px; font-weight:900; color:var(--text);">☁️ 실시간 클라우드 동기화 (Firebase)</div>
        <span class="cat-mgr-count" style="color:var(--text-muted); font-size:11px;">오프라인 / SDK 대기</span>
      </div>
      <div style="font-size:11px; color:var(--text-muted);">
        인터넷 연결 시 자동으로 Firebase 실시간 동기화를 사용할 수 있습니다. (현재 로컬 IndexedDB로 정상 작동 중)
      </div>
    `;
    return;
  }

  if (!u) {
    card.innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; flex-wrap:wrap;">
        <div>
          <div style="font-size:13px; font-weight:900; color:var(--text);">☁️ 실시간 클라우드 동기화 (Firebase)</div>
          <div style="font-size:11px; color:var(--text-muted); margin-top:2px;">
            PC · 태블릿 · 스마트폰을 구글 계정으로 실시간 연동 (연도별·영역별 분할 저장)
          </div>
        </div>
        <span class="cat-mgr-count" style="color:var(--text-muted); font-size:11px;">미연결</span>
      </div>
      <div class="cloud-sync-btn-row">
        <button type="button" class="cloud-sync-google-btn" id="csGoogleLoginBtn">
          <span>G</span><span>Google 계정으로 로그인 · 실시간 연동 시작</span>
        </button>
      </div>
      ${cloudSyncState.lastError ? `<div style="font-size:11px; color:var(--col-expense);">${csEsc(cloudSyncState.lastError)}</div>` : ''}
    `;
    const loginBtn = card.querySelector('#csGoogleLoginBtn');
    if (loginBtn) loginBtn.addEventListener('click', () => startCloudGoogleLogin());
    return;
  }

  card.innerHTML = `
    <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; flex-wrap:wrap;">
      <div>
        <div style="font-size:13px; font-weight:900; color:var(--text);">☁️ 실시간 클라우드 동기화 (Firebase)</div>
        <div style="font-size:11px; color:var(--text-muted); margin-top:2px;">
          계정: <strong style="color:var(--text);">${csEsc(u.email || u.displayName || u.uid)}</strong>
          ${cloudSyncState.lastSyncAt ? ` · 마지막 동기화 ${csFormatTime(cloudSyncState.lastSyncAt)}` : ''}
        </div>
      </div>
      <span class="cat-mgr-count" style="color:${badgeCol}; border-color:${badgeCol}; font-size:11px;">
        ${csEsc(cloudSyncState.statusText)}
      </span>
    </div>
    ${cloudSyncState.chunkInfo ? `<div style="font-size:10.5px; color:var(--text-muted);">${csEsc(cloudSyncState.chunkInfo)}</div>` : ''}
    ${cloudSyncState.lastError ? `<div style="font-size:11px; color:var(--col-expense);">${csEsc(cloudSyncState.lastError)}</div>` : ''}
    <div class="cloud-sync-btn-row">
      <button type="button" class="btn-mini accent" id="csManualPushBtn">지금 올리기 (↑)</button>
      <button type="button" class="btn-mini" id="csManualPullBtn">지금 받기 (↓)</button>
      <button type="button" class="btn-mini" id="csLogoutBtn" style="color:var(--col-expense);">연동 해제(로그아웃)</button>
    </div>
  `;

  const pushBtn = card.querySelector('#csManualPushBtn');
  if (pushBtn) pushBtn.addEventListener('click', () => pushStateToCloud({ forceAll: true, showResultToast: true }));
  const pullBtn = card.querySelector('#csManualPullBtn');
  if (pullBtn) pullBtn.addEventListener('click', () => pullStateFromCloudOnce({ forceApply: true, showResultToast: true }));
  const outBtn = card.querySelector('#csLogoutBtn');
  if (outBtn) outBtn.addEventListener('click', () => logoutCloudSync());
}

async function startCloudGoogleLogin() {
  if (!cloudSyncState.auth) return;
  try {
    setCloudSyncStatus('connecting', '로그인 중...');
    const provider = new firebase.auth.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    await cloudSyncState.auth.signInWithPopup(provider);
  } catch (err) {
    const code = err && err.code ? String(err.code) : '';
    if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
      try {
        const provider = new firebase.auth.GoogleAuthProvider();
        await cloudSyncState.auth.signInWithRedirect(provider);
        return;
      } catch (e2) {
        setCloudSyncStatus('error', '로그인 실패', String(e2.message || e2));
        return;
      }
    }
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      setCloudSyncStatus('idle', '미연결');
      return;
    }
    setCloudSyncStatus('error', '로그인 실패', `${code ? `[${code}] ` : ''}${err.message || err}`);
    if (typeof showToast === 'function') {
      showToast('Google 로그인 실패: 승인된 도메인 설정을 확인해 주세요.', { type: 'error', duration: 4500 });
    }
  }
}

async function logoutCloudSync() {
  if (!cloudSyncState.auth) return;
  if (cloudSyncState.unsubscribe) {
    try { cloudSyncState.unsubscribe(); } catch (e) {}
    cloudSyncState.unsubscribe = null;
  }
  if (cloudSyncState.pushTimer) {
    clearTimeout(cloudSyncState.pushTimer);
    cloudSyncState.pushTimer = null;
  }
  cloudSyncState.initialSnapshotHandled = false;
  cloudSyncState.lastPushedHashes.clear();
  cloudSyncState.knownCloudExpYears.clear();
  cloudSyncState.knownCloudDocIds.clear();
  try {
    await cloudSyncState.auth.signOut();
    if (typeof showToast === 'function') showToast('클라우드 실시간 연동을 해제했습니다. (로컬 데이터 유지)');
  } catch (e) {
    setCloudSyncStatus('error', '로그아웃 오류', String(e.message || e));
  }
}

async function pushStateToCloud(opts = {}) {
  const { forceAll = false, showResultToast = false } = opts;
  if (!cloudSyncState.user || !cloudSyncState.db) return { ok: false };
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    setCloudSyncStatus('offline', '오프라인 대기');
    return { ok: false, offline: true };
  }

  try {
    setCloudSyncStatus('syncing', '업로드 중...');
    const uid = cloudSyncState.user.uid;
    const deviceId = getCloudDeviceId();
    const rev = Date.now();
    const colRef = cloudSyncState.db.collection('users').doc(uid).collection('ledger');

    const { chunks: logicalChunks, expYears } = splitStateIntoCloudChunks(state);
    const physDocs = expandLogicalChunksToPhysicalDocs(logicalChunks);

    const batch = cloudSyncState.db.batch();
    let changedCount = 0;

    physDocs.forEach((ch, docId) => {
      if (docId === 'meta') return;
      const prevHash = cloudSyncState.lastPushedHashes.get(docId);
      if (forceAll || prevHash !== ch.hash) {
        const docPayload = {
          payload: ch.payload,
          hash: ch.hash,
          rev,
          deviceId
        };
        if (ch.partCount && ch.partCount > 1) docPayload.partCount = ch.partCount;
        if (ch.partOf) { docPayload.partOf = ch.partOf; docPayload.partIndex = ch.partIndex; }
        batch.set(colRef.doc(docId), docPayload);
        changedCount++;
      }
    });

    // 더 이상 사용하지 않는 구버전 문서(삭제된 연도 또는 축소된 파트) 정리
    const curDocIdSet = new Set(physDocs.keys());
    cloudSyncState.knownCloudDocIds.forEach(oldId => {
      if (!curDocIdSet.has(oldId)) {
        batch.delete(colRef.doc(oldId));
        cloudSyncState.lastPushedHashes.delete(oldId);
        changedCount++;
      }
    });

    const curYearSet = new Set(expYears);
    const metaCh = physDocs.get('meta');
    const prevMetaHash = cloudSyncState.lastPushedHashes.get('meta');
    if (forceAll || changedCount > 0 || prevMetaHash !== metaCh.hash) {
      const metaDocPayload = {
        payload: metaCh.payload,
        hash: metaCh.hash,
        expYears,
        rev,
        deviceId,
        appVersion: state.appVersion || 'v38.20.4',
        updatedByEmail: cloudSyncState.user.email || ''
      };
      if (metaCh.partCount && metaCh.partCount > 1) metaDocPayload.partCount = metaCh.partCount;
      batch.set(colRef.doc('meta'), metaDocPayload);
      changedCount++;
    }

    if (changedCount === 0) {
      setCloudSyncStatus('synced', '실시간 연결됨');
      if (showResultToast && typeof showToast === 'function') showToast('변경된 내용이 없어 최신 상태입니다.');
      return { ok: true, skipped: true };
    }

    await batch.commit();

    // 로컬 해시 및 리비전 기록
    physDocs.forEach((ch, docId) => cloudSyncState.lastPushedHashes.set(docId, ch.hash));
    cloudSyncState.knownCloudDocIds = curDocIdSet;
    cloudSyncState.knownCloudExpYears = curYearSet;
    cloudSyncState.lastRev = rev;
    cloudSyncState.lastSyncAt = Date.now();
    cloudSyncState.chunkInfo = `분할 동기화: 지출(${expYears.length}개 연도) · 수입 · 자산/부채 · 설정 (최근 변경 ${changedCount}개 문서)`;
    try { localStorage.setItem(CS_LAST_REV_KEY, String(rev)); } catch (e) {}

    setCloudSyncStatus('synced', '실시간 연결됨');
    if (showResultToast && typeof showToast === 'function') {
      showToast(`클라우드 업로드 완료 (${changedCount}개 영역 반영)`);
    }
    return { ok: true, changedCount };
  } catch (err) {
    const msg = err && err.message ? err.message : String(err);
    setCloudSyncStatus('error', '업로드 오류', msg);
    if (showResultToast && typeof showToast === 'function') {
      showToast(`클라우드 업로드 실패: ${msg}`, { type: 'error', duration: 4500 });
    }
    return { ok: false, error: msg };
  }
}

async function applyRemoteDocsToApp(docsById, opts = {}) {
  const { silent = false } = opts;
  const metaDoc = docsById.get('meta');
  if (!metaDoc || !metaDoc.payload) return false;

  const merged = reassembleStateFromCloudDocs(docsById);
  if (!merged) return false;

  const normalized = typeof normalizeLoadedState === 'function' ? normalizeLoadedState(merged) : merged;
  if (!normalized) return false;

  // 현재 기기에서 보고 있는 기준 날짜(연·월·일)는 유지해 화면 튐 방지
  const keepY = state && state.currentYear;
  const keepM = state && state.currentMonth;
  const keepD = state && state.currentDay;

  cloudSyncState.suppressPush = true;
  try {
    state = normalized;
    if (keepY && keepM && keepD) {
      state.currentYear = keepY;
      state.currentMonth = keepM;
      state.currentDay = keepD;
    }
    if (typeof ensureCategoryHierarchy === 'function') ensureCategoryHierarchy(state);
    if (typeof syncAccountRegistryToApp === 'function') syncAccountRegistryToApp(state);
    if (typeof recomputeAllDerivedLedgers === 'function') recomputeAllDerivedLedgers();

    // 해시 동기화 (방금 내려받은 내용을 다시 업로드하지 않도록)
    docsById.forEach((docData, docId) => {
      if (docData && docData.hash) cloudSyncState.lastPushedHashes.set(docId, docData.hash);
    });
    cloudSyncState.knownCloudDocIds = new Set(docsById.keys());
    cloudSyncState.knownCloudExpYears = new Set(Array.isArray(metaDoc.expYears) ? metaDoc.expYears : []);
    cloudSyncState.lastRev = Number(metaDoc.rev) || Date.now();
    cloudSyncState.lastSyncAt = Date.now();
    cloudSyncState.chunkInfo = `분할 동기화: 지출(${cloudSyncState.knownCloudExpYears.size}개 연도) · 수입 · 자산/부채 · 설정`;
    try { localStorage.setItem(CS_LAST_REV_KEY, String(cloudSyncState.lastRev)); } catch (e) {}

    if (typeof flushSaveState === 'function') {
      await flushSaveState({ forceToast: false });
    }
    if (typeof renderAll === 'function') renderAll();
    setCloudSyncStatus('synced', '실시간 연결됨');
    if (!silent && typeof showToast === 'function') {
      showToast('다른 기기의 변경사항이 실시간 반영되었습니다.', { duration: 2400 });
    }
    return true;
  } finally {
    setTimeout(() => { cloudSyncState.suppressPush = false; }, 350);
  }
}

async function pullStateFromCloudOnce(opts = {}) {
  const { forceApply = false, showResultToast = false } = opts;
  if (!cloudSyncState.user || !cloudSyncState.db) return false;
  try {
    setCloudSyncStatus('syncing', '불러오는 중...');
    const uid = cloudSyncState.user.uid;
    const snap = await cloudSyncState.db.collection('users').doc(uid).collection('ledger').get();
    if (snap.empty) {
      setCloudSyncStatus('synced', '클라우드 비어있음');
      if (showResultToast && typeof showToast === 'function') {
        showToast('클라우드에 저장된 데이터가 없습니다. 먼저 [지금 올리기]를 눌러주세요.');
      }
      return false;
    }
    const docsById = new Map();
    snap.forEach(doc => docsById.set(doc.id, doc.data()));
    const ok = await applyRemoteDocsToApp(docsById, { silent: !showResultToast });
    if (ok && showResultToast && typeof showToast === 'function') {
      showToast('클라우드 최신 데이터를 이 기기에 반영했습니다.');
    }
    return ok;
  } catch (err) {
    const msg = err && err.message ? err.message : String(err);
    setCloudSyncStatus('error', '불러오기 오류', msg);
    if (showResultToast && typeof showToast === 'function') {
      showToast(`불러오기 실패: ${msg}`, { type: 'error', duration: 4500 });
    }
    return false;
  }
}

function subscribeCloudLedger(uid) {
  if (!cloudSyncState.db || !uid) return;
  if (cloudSyncState.unsubscribe) {
    try { cloudSyncState.unsubscribe(); } catch (e) {}
    cloudSyncState.unsubscribe = null;
  }
  cloudSyncState.initialSnapshotHandled = false;
  setCloudSyncStatus('connecting', '연결 중...');

  const myDeviceId = getCloudDeviceId();
  const colRef = cloudSyncState.db.collection('users').doc(uid).collection('ledger');

  cloudSyncState.unsubscribe = colRef.onSnapshot(
    async (snap) => {
      if (snap.metadata && snap.metadata.hasPendingWrites) return;

      const docsById = new Map();
      snap.forEach(doc => docsById.set(doc.id, doc.data()));
      const metaDoc = docsById.get('meta');

      // 최초 연결 스냅샷 처리
      if (!cloudSyncState.initialSnapshotHandled) {
        cloudSyncState.initialSnapshotHandled = true;
        if (!metaDoc || !metaDoc.payload) {
          // 클라우드가 비어있으면 현재 로컬 데이터를 자동 업로드
          if (csHasMeaningfulLocalData(state)) {
            await pushStateToCloud({ forceAll: true, showResultToast: false });
            if (typeof showToast === 'function') {
              showToast('클라우드 첫 연동 완료: 현재 기기 데이터를 업로드했습니다.', { duration: 3200 });
            }
          } else {
            setCloudSyncStatus('synced', '실시간 연결됨');
          }
          return;
        }

        const cloudRev = Number(metaDoc.rev) || 0;
        const lastSyncedRev = Number(localStorage.getItem(CS_LAST_REV_KEY) || 0);
        const localSavedTs = Number(localStorage.getItem(CS_LOCAL_TS_KEY) || 0);
        const localHasData = csHasMeaningfulLocalData(state);

        if (!localHasData || cloudRev > Math.max(lastSyncedRev, localSavedTs)) {
          await applyRemoteDocsToApp(docsById, { silent: false });
        } else {
          // 로컬이 더 최신이면 해시 초기화 후 클라우드로 반영
          docsById.forEach((docData, docId) => {
            if (docData && docData.hash) cloudSyncState.lastPushedHashes.set(docId, docData.hash);
          });
          cloudSyncState.knownCloudDocIds = new Set(docsById.keys());
    cloudSyncState.knownCloudExpYears = new Set(Array.isArray(metaDoc.expYears) ? metaDoc.expYears : []);
          cloudSyncState.lastRev = cloudRev;
          if (localSavedTs > cloudRev) {
            await pushStateToCloud({ forceAll: false, showResultToast: false });
          } else {
            cloudSyncState.lastSyncAt = Date.now();
            cloudSyncState.chunkInfo = `분할 동기화: 지출(${cloudSyncState.knownCloudExpYears.size}개 연도) · 수입 · 자산/부채 · 설정`;
            setCloudSyncStatus('synced', '실시간 연결됨');
          }
        }
        return;
      }

      // 이후 실시간 업데이트 처리
      if (!metaDoc || !metaDoc.payload) return;
      const cloudRev = Number(metaDoc.rev) || 0;
      if (metaDoc.deviceId === myDeviceId && cloudRev <= cloudSyncState.lastRev) return;
      if (cloudRev <= cloudSyncState.lastRev) return;

      await applyRemoteDocsToApp(docsById, { silent: false });
    },
    (err) => {
      const msg = err && err.message ? err.message : String(err);
      setCloudSyncStatus('error', '연결 오류', msg);
    }
  );
}

function notifyCloudSyncLocalChange() {
  if (cloudSyncState.suppressPush) return;
  try { localStorage.setItem(CS_LOCAL_TS_KEY, String(Date.now())); } catch (e) {}
  if (!cloudSyncState.user || !cloudSyncState.db) return;

  if (cloudSyncState.pushTimer) clearTimeout(cloudSyncState.pushTimer);
  cloudSyncState.pushTimer = setTimeout(() => {
    cloudSyncState.pushTimer = null;
    if (!cloudSyncState.suppressPush && cloudSyncState.user) {
      pushStateToCloud({ forceAll: false, showResultToast: false });
    }
  }, 1500);
}

function initFirebaseCloudSyncOnBoot() {
  if (cloudSyncState.initialized) {
    renderCloudSyncHeaderDot();
    renderCloudSyncSettingsCard();
    return;
  }
  cloudSyncState.initialized = true;

  if (typeof firebase === 'undefined' || !firebase.initializeApp) {
    cloudSyncState.sdkAvailable = false;
    renderCloudSyncSettingsCard();
    return;
  }

  try {
    cloudSyncState.sdkAvailable = true;
    cloudSyncState.app = firebase.apps && firebase.apps.length
      ? firebase.apps[0]
      : firebase.initializeApp(CLOUD_FIREBASE_CONFIG);
    cloudSyncState.auth = firebase.auth();
    cloudSyncState.db = firebase.firestore();

    cloudSyncState.auth.onAuthStateChanged((user) => {
      cloudSyncState.user = user || null;
      if (user) {
        subscribeCloudLedger(user.uid);
      } else {
        if (cloudSyncState.unsubscribe) {
          try { cloudSyncState.unsubscribe(); } catch (e) {}
          cloudSyncState.unsubscribe = null;
        }
        setCloudSyncStatus('idle', '미연결');
      }
    });

    window.addEventListener('online', () => {
      if (cloudSyncState.user) {
        pushStateToCloud({ forceAll: false, showResultToast: false });
      }
    });
    window.addEventListener('offline', () => {
      if (cloudSyncState.user) setCloudSyncStatus('offline', '오프라인 대기');
    });
  } catch (err) {
    setCloudSyncStatus('error', '초기화 오류', String(err.message || err));
  }

  renderCloudSyncHeaderDot();
  renderCloudSyncSettingsCard();
}
