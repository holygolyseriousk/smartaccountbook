/* js/10-settings-cat-acct.js — 설정: 3단 분류 관리 모달, 금융사·상품·계좌·카드혜택·실적제외 관리 모달 */

/* ================= 5. SETTINGS TAB (v22 Icon Hub + 3-Tier Category Modal) ================= */
let catModalSec = 'expense';     // 'income' | 'expense' | 'asset' | 'debt'
let catModalL1Id = null;         // selected 대분류 id (null -> viewing Level 1 대분류)
let catModalL2Id = null;         // selected 중분류 id (null -> viewing Level 2 중분류, non-null -> Level 3 소분류)
let catModalEditingId = null;    // item id currently being edited at current level

function getCatModalLevel() {
  if (!catModalL1Id) return 1;
  if (!catModalL2Id) return 2;
  return 3;
}

function getActiveL1Cat() {
  return (state.categories[catModalSec] || []).find(c => c.id === catModalL1Id) || null;
}

function getActiveL2Cat() {
  const l1 = getActiveL1Cat();
  if (!l1 || !Array.isArray(l1.subcategories)) return null;
  return l1.subcategories.find(m => m.id === catModalL2Id) || null;
}

function resetCatModalEditState() {
  catModalEditingId = null;
  document.getElementById('catModalEditBanner').style.display = 'none';
  document.getElementById('catModalCancelEditBtn').style.display = 'none';
  document.getElementById('catModalSubmitBtn').textContent = '등록';
  document.getElementById('catModalNameInput').value = '';
}

function renderCategorySettingsModal() {
  ensureCategoryHierarchy(state);
  const meta = SECTION_META[catModalSec];
  const modalWin = document.getElementById('catSettingsModalWindow');
  modalWin.style.setProperty('--modal-accent', meta.colorVar);

  // Validate drill-down pointers still exist
  if (catModalL1Id && !getActiveL1Cat()) { catModalL1Id = null; catModalL2Id = null; resetCatModalEditState(); }
  if (catModalL2Id && !getActiveL2Cat()) { catModalL2Id = null; resetCatModalEditState(); }

  const level = getCatModalLevel();
  const l1 = getActiveL1Cat();
  const l2 = getActiveL2Cat();

  // Update section tabs
  document.querySelectorAll('#catSecTabs .cat-sec-tab').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.catSec === catModalSec);
  });

  // Update submit button accent color
  const subBtn = document.getElementById('catModalSubmitBtn');
  subBtn.style.background = meta.colorVar;
  subBtn.style.borderColor = meta.colorVar;

  // Breadcrumb & level badge
  const trailEl = document.getElementById('catBreadcrumbTrail');
  const levelNames = { 1: '대분류', 2: '중분류', 3: '소분류' };
  document.getElementById('catLevelPill').textContent = levelNames[level];
  document.getElementById('catBackLevelBtn').style.display = level > 1 ? '' : 'none';

  let trailHtml = `<button type="button" class="cat-crumb-btn ${level === 1 ? 'current' : ''}" data-crumb="1">${meta.label}</button>`;
  if (l1) {
    trailHtml += `<span>›</span><button type="button" class="cat-crumb-btn ${level === 2 ? 'current' : ''}" data-crumb="2">${l1.name}</button>`;
  }
  if (l2) {
    trailHtml += `<span>›</span><button type="button" class="cat-crumb-btn current" data-crumb="3">${l2.name}</button>`;
  }
  trailEl.innerHTML = trailHtml;
  trailEl.querySelectorAll('[data-crumb]').forEach(btn => {
    btn.addEventListener('click', () => {
      const targetLv = Number(btn.dataset.crumb);
      if (targetLv === 1) { catModalL1Id = null; catModalL2Id = null; resetCatModalEditState(); renderCategorySettingsModal(); }
      else if (targetLv === 2 && l1) { catModalL2Id = null; resetCatModalEditState(); renderCategorySettingsModal(); }
    });
  });

  // Form labels
  const nameLabel = document.getElementById('catModalNameLabel');
  const nameInput = document.getElementById('catModalNameInput');
  const captionEl = document.getElementById('catModalListCaption');

  if (level === 1) {
    nameLabel.textContent = `${meta.label} 대분류명`;
    nameInput.placeholder = '예: 식비, 부수입, 여행비, ISA 등';
    captionEl.textContent = '대분류 항목을 누르면 아래단 중분류로 이동합니다.';
  } else if (level === 2) {
    nameLabel.textContent = `'${l1.name}' 하위 중분류명`;
    nameInput.placeholder = '예: 외식, 카페/간식, 정기급여 등';
    captionEl.textContent = '중분류 항목을 누르면 아래단 소분류로 이동합니다.';
  } else {
    nameLabel.textContent = `'${l2.name}' 하위 소분류명`;
    nameInput.placeholder = '예: 점심식사, 커피/음료, 배달음식 등';
    captionEl.textContent = '소분류 항목을 등록·수정·삭제할 수 있습니다.';
  }

  // Build list items for current level
  const listEl = document.getElementById('catModalList');
  let items = [];
  if (level === 1) items = state.categories[catModalSec] || [];
  else if (level === 2) items = (l1 && l1.subcategories) || [];
  else items = (l2 && l2.items) || [];

  document.getElementById('catModalListCount').textContent = `총 ${items.length}개`;

  if (!items.length) {
    listEl.innerHTML = `<div class="cat-empty-hint">등록된 ${levelNames[level]} 항목이 없습니다.<br/>위 입력칸에서 새 ${levelNames[level]}를 등록해 보세요.</div>`;
    return;
  }

  listEl.innerHTML = items.map((item, idx) => {
    const isEditing = catModalEditingId === item.id;
    const ordBtns = `
      <span class="mgr-ord-group">
        <button type="button" class="mgr-ord-btn" data-cat-move="-1" data-cat-idx="${idx}" ${idx === 0 ? 'disabled' : ''} title="위로 이동">▲</button>
        <button type="button" class="mgr-ord-btn" data-cat-move="1" data-cat-idx="${idx}" ${idx === items.length - 1 ? 'disabled' : ''} title="아래로 이동">▼</button>
      </span>
    `;
    if (level === 1) {
      const midCnt = (item.subcategories || []).length;
      const smCnt = (item.subcategories || []).reduce((s, m) => s + ((m.items || []).length), 0);
      const previewMid = (item.subcategories || []).slice(0, 4).map(m => m.name).join(', ');
      return `
        <div class="cat-mgr-item clickable ${isEditing ? 'editing-row' : ''}" data-drill-id="${item.id}">
          <div class="cat-mgr-main">
            <div class="cat-mgr-name-row">
              <span class="cat-mgr-name">${escapeHtml(item.name)}</span>
              <span class="cat-mgr-count">중분류 ${midCnt}${smCnt > 0 ? ` · 소분류 ${smCnt}` : ''}</span>
            </div>
            <div class="cat-mgr-sub">${previewMid || '등록된 중분류 없음'}</div>
          </div>
          <div class="cat-mgr-actions">
            ${ordBtns}
            <button type="button" class="btn-copy" data-cat-edit="${item.id}">수정</button>
            <button type="button" class="btn-danger" data-cat-del="${item.id}">삭제</button>
            <span class="cat-drill-arrow">▸</span>
          </div>
        </div>
      `;
    }
    if (level === 2) {
      const smCnt = (item.items || []).length;
      const previewSm = (item.items || []).slice(0, 4).map(s => s.name).join(', ');
      return `
        <div class="cat-mgr-item clickable ${isEditing ? 'editing-row' : ''}" data-drill-id="${item.id}">
          <div class="cat-mgr-main">
            <div class="cat-mgr-name-row">
              <span class="cat-mgr-name">${escapeHtml(item.name)}</span>
              <span class="cat-mgr-count">소분류 ${smCnt}</span>
            </div>
            <div class="cat-mgr-sub">${previewSm || '등록된 소분류 없음'}</div>
          </div>
          <div class="cat-mgr-actions">
            ${ordBtns}
            <button type="button" class="btn-copy" data-cat-edit="${item.id}">수정</button>
            <button type="button" class="btn-danger" data-cat-del="${item.id}">삭제</button>
            <span class="cat-drill-arrow">▸</span>
          </div>
        </div>
      `;
    }
    return `
      <div class="cat-mgr-item ${isEditing ? 'editing-row' : ''}">
        <div class="cat-mgr-main">
          <div class="cat-mgr-name-row">
            <span class="cat-mgr-name">${escapeHtml(item.name)}</span>
          </div>
        </div>
        <div class="cat-mgr-actions">
          ${ordBtns}
          <button type="button" class="btn-copy" data-cat-edit="${item.id}">수정</button>
          <button type="button" class="btn-danger" data-cat-del="${item.id}">삭제</button>
        </div>
      </div>
    `;
  }).join('');

  // Reorder handler for Category Settings (L1 / L2 / L3)
  listEl.querySelectorAll('[data-cat-move]').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      const idx = Number(btn.dataset.catIdx);
      const dir = Number(btn.dataset.catMove);
      if (moveArrayItem(items, idx, idx + dir)) {
        saveState();
        renderAll();
        renderCategorySettingsModal();
      }
    });
  });

  // Drill-down click handler (Level 1 -> Level 2, Level 2 -> Level 3)
  listEl.querySelectorAll('[data-drill-id]').forEach(row => {
    row.addEventListener('click', () => {
      const id = row.dataset.drillId;
      if (level === 1) {
        catModalL1Id = id;
        catModalL2Id = null;
        resetCatModalEditState();
        renderCategorySettingsModal();
      } else if (level === 2) {
        catModalL2Id = id;
        resetCatModalEditState();
        renderCategorySettingsModal();
      }
    });
  });

  // Edit button handler (same across L1, L2, L3)
  listEl.querySelectorAll('[data-cat-edit]').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      const id = btn.dataset.catEdit;
      const target = items.find(x => x.id === id);
      if (!target) return;
      catModalEditingId = id;
      document.getElementById('catModalEditBanner').style.display = 'flex';
      document.getElementById('catModalEditBannerText').textContent = `'${target.name}' (${levelNames[level]}) 수정 중`;
      document.getElementById('catModalCancelEditBtn').style.display = '';
      document.getElementById('catModalSubmitBtn').textContent = '수정 저장';
      document.getElementById('catModalNameInput').value = target.name || '';
      renderCategorySettingsModal();
      document.getElementById('catModalNameInput').focus();
    });
  });

  // Delete button handler (same across L1, L2, L3)
  listEl.querySelectorAll('[data-cat-del]').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      const id = btn.dataset.catDel;
      const target = items.find(x => x.id === id);
      if (!target) return;
      if (!confirm(`'${target.name}' ${levelNames[level]} 항목을 삭제하시겠습니까?`)) return;

      if (level === 1) {
        state.categories[catModalSec] = (state.categories[catModalSec] || []).filter(c => c.id !== id);
        if (catModalSec === 'asset') {
          state.assetDetails = (state.assetDetails || []).filter(d => d.catId !== id);
        }
      } else if (level === 2 && l1) {
        l1.subcategories = (l1.subcategories || []).filter(m => m.id !== id);
      } else if (level === 3 && l2) {
        l2.items = (l2.items || []).filter(s => s.id !== id);
      }

      if (catModalEditingId === id) resetCatModalEditState();
      if (catModalSec === 'asset') {
        if (typeof ensureCashAndTransferPaymentMethods === 'function') ensureCashAndTransferPaymentMethods(state);
        if (typeof recomputeNonSecAssetDetails === 'function') recomputeNonSecAssetDetails();
      }
      saveState();
      renderAll();
      renderCategorySettingsModal();
      showToast(`'${target.name}' 항목이 삭제되었습니다.`);
    });
  });
}

function propagateCategoryRename(sec, level, oldName, newName, l1Name, l2Name) {
  if (!oldName || oldName === newName) return;
  if (sec === 'expense') {
    (state.expenseTransactions || []).forEach(tx => {
      if (level === 1 && tx.cat1 === oldName) tx.cat1 = newName;
      else if (level === 2 && tx.cat1 === l1Name && tx.cat2 === oldName) tx.cat2 = newName;
      else if (level === 3 && tx.cat1 === l1Name && tx.cat2 === l2Name && tx.cat3 === oldName) tx.cat3 = newName;
    });
    (state.accountHierarchy || []).forEach(inst => {
      if (!inst.isCardCompany) return;
      (inst.products || []).forEach(prod => {
        if (Array.isArray(prod.perfExcludedCats)) {
          prod.perfExcludedCats = prod.perfExcludedCats.map(t => (t === oldName ? newName : t));
        }
        (prod.benefitCategories || []).forEach(svc => {
          if (Array.isArray(svc.expenseTargets)) {
            svc.expenseTargets = svc.expenseTargets.map(t => (t === oldName ? newName : t));
          }
          if (svc.targetLimits && typeof svc.targetLimits === 'object' && Object.prototype.hasOwnProperty.call(svc.targetLimits, oldName)) {
            svc.targetLimits[newName] = svc.targetLimits[oldName];
            delete svc.targetLimits[oldName];
          }
          if (svc.targetDailyCounts && typeof svc.targetDailyCounts === 'object' && Object.prototype.hasOwnProperty.call(svc.targetDailyCounts, oldName)) {
            svc.targetDailyCounts[newName] = svc.targetDailyCounts[oldName];
            delete svc.targetDailyCounts[oldName];
          }
          if (svc.targetMonthlyCounts && typeof svc.targetMonthlyCounts === 'object' && Object.prototype.hasOwnProperty.call(svc.targetMonthlyCounts, oldName)) {
            svc.targetMonthlyCounts[newName] = svc.targetMonthlyCounts[oldName];
            delete svc.targetMonthlyCounts[oldName];
          }
        });
      });
    });
    syncAccountRegistryToApp(state);
  } else if (sec === 'income') {
    (state.incomeTransactions || []).forEach(tx => {
      if (level === 1 && tx.cat1 === oldName) tx.cat1 = newName;
      else if (level === 2 && tx.cat1 === l1Name && tx.cat2 === oldName) tx.cat2 = newName;
    });
  } else if (sec === 'asset' && level === 1) {
    (state.assetTransactions || []).forEach(tx => { if (tx.category === oldName) tx.category = newName; });
  } else if (sec === 'asset' && l1Name === '대체/기타자산' && (level === 2 || level === 3)) {
    (state.expenseTransactions || []).forEach(tx => {
      if (!tx) return;
      if (level === 2) {
        if ((tx.payType === '상품권/선불' || tx.payType === '포인트') && tx.payInst === oldName) tx.payInst = newName;
        if (tx.isVoucherCharge && tx.voucherGroup === oldName) tx.voucherGroup = newName;
      } else if (level === 3) {
        if ((tx.payType === '상품권/선불' || tx.payType === '포인트') && tx.payInst === l2Name && tx.payProd === oldName) tx.payProd = newName;
        if (tx.isVoucherCharge && tx.voucherGroup === l2Name && tx.voucherItem === oldName) tx.voucherItem = newName;
      }
    });
    (state.assetTransactions || []).forEach(tx => {
      if (!tx) return;
      const isPp = tx.isPrepaidItem || tx.isVoucherRedeem || tx.isPrepaidSnapshot || tx.category === '대체/기타자산';
      if (!isPp) return;
      if (level === 2 && tx.bank === oldName) {
        tx.bank = newName;
      } else if (level === 3 && tx.bank === l2Name) {
        if (tx.account === oldName) tx.account = newName;
        if (tx.itemName === oldName) tx.itemName = newName;
      }
    });
  } else if (sec === 'debt' && level === 1) {
    (state.debtTransactions || []).forEach(tx => { if (tx.category === oldName) tx.category = newName; });
  }
  if ((sec === 'asset' || sec === 'debt') && (level === 1 || level === 2)) {
    const oldTag = `#${oldName}`, newTag = `#${newName}`;
    (state.accountHierarchy || []).forEach(inst => {
      (inst.products || []).forEach(prod => {
        if (Array.isArray(prod.hashtags)) {
          prod.hashtags = prod.hashtags.map(t => (t === oldTag ? newTag : t));
        }
      });
    });
    syncAccountRegistryToApp(state);
  }
}

document.querySelectorAll('#catSecTabs .cat-sec-tab').forEach(btn => {
  btn.addEventListener('click', () => {
    catModalSec = btn.dataset.catSec;
    catModalL1Id = null;
    catModalL2Id = null;
    resetCatModalEditState();
    renderCategorySettingsModal();
  });
});

document.getElementById('catBackLevelBtn').addEventListener('click', () => {
  const lv = getCatModalLevel();
  if (lv === 3) catModalL2Id = null;
  else if (lv === 2) catModalL1Id = null;
  resetCatModalEditState();
  renderCategorySettingsModal();
});

document.getElementById('catModalCancelEditBtn').addEventListener('click', () => {
  resetCatModalEditState();
  renderCategorySettingsModal();
});
document.getElementById('catModalCancelEditTopBtn').addEventListener('click', () => {
  resetCatModalEditState();
  renderCategorySettingsModal();
});

document.getElementById('catModalForm').addEventListener('submit', e => {
  e.preventDefault();
  const name = document.getElementById('catModalNameInput').value.trim();
  if (!name) { showToast('분류명을 입력하세요.'); return; }

  const level = getCatModalLevel();
  const l1 = getActiveL1Cat();
  const l2 = getActiveL2Cat();
  if (level === 1) {
    const list = state.categories[catModalSec] || [];
    const dup = list.find(c => c.name === name && c.id !== catModalEditingId);
    if (dup) { showToast('이미 같은 이름의 대분류가 있습니다.'); return; }

    if (catModalEditingId) {
      const target = list.find(c => c.id === catModalEditingId);
      if (target) {
        const oldName = target.name;
        target.name = name;
        if (catModalSec === 'asset') {
          const grp = (state.assetDetails || []).find(d => d.catId === target.id);
          if (grp) grp.name = name;
        }
        propagateCategoryRename(catModalSec, 1, oldName, name);
        showToast(`'${name}' 대분류가 수정되었습니다.`);
      }
    } else {
      list.push({
        id: `${catModalSec}_${Date.now()}`,
        name,
        ref: 0,
        history: { [ymKey(state.currentYear, state.currentMonth)]: 0 },
        subcategories: [],
        reason: '신규 등록된 대분류 항목입니다.'
      });
      showToast(`'${name}' 대분류가 등록되었습니다.`);
    }
  } else if (level === 2 && l1) {
    l1.subcategories = l1.subcategories || [];
    const dup = l1.subcategories.find(m => m.name === name && m.id !== catModalEditingId);
    if (dup) { showToast('이미 같은 이름의 중분류가 있습니다.'); return; }

    if (catModalEditingId) {
      const target = l1.subcategories.find(m => m.id === catModalEditingId);
      if (target) {
        const oldName = target.name;
        target.name = name;
        propagateCategoryRename(catModalSec, 2, oldName, name, l1.name);
        showToast(`'${name}' 중분류가 수정되었습니다.`);
      }
    } else {
      l1.subcategories.push({ id: `mid_${Date.now()}`, name, items: [] });
      showToast(`'${name}' 중분류가 등록되었습니다.`);
    }
  } else if (level === 3 && l1 && l2) {
    l2.items = l2.items || [];
    const dup = l2.items.find(s => s.name === name && s.id !== catModalEditingId);
    if (dup) { showToast('이미 같은 이름의 소분류가 있습니다.'); return; }

    if (catModalEditingId) {
      const target = l2.items.find(s => s.id === catModalEditingId);
      if (target) {
        const oldName = target.name;
        target.name = name;
        propagateCategoryRename(catModalSec, 3, oldName, name, l1.name, l2.name);
        showToast(`'${name}' 소분류가 수정되었습니다.`);
      }
    } else {
      l2.items.push({ id: `sm_${Date.now()}`, name });
      showToast(`'${name}' 소분류가 등록되었습니다.`);
    }
  }

  resetCatModalEditState();
  if (catModalSec === 'asset') {
    if (typeof ensureCashAndTransferPaymentMethods === 'function') ensureCashAndTransferPaymentMethods(state);
    if (typeof recomputeNonSecAssetDetails === 'function') recomputeNonSecAssetDetails();
  }
  saveState();
  renderAll();
  renderCategorySettingsModal();
});

/* ================= 5-B. 3-TIER ACCOUNT & CARD MANAGER (v27: 순서변경 + 카드사/한도/할인서비스) ================= */
let acctModalInstId = null;     // selected 금융사 id (null -> Level 1 금융사)
let acctModalProdId = null;     // selected 상품 id (null -> Level 2 상품, non-null -> Level 3 계좌 or 카드 할인서비스)
let acctModalEditingId = null;  // currently editing item id
let acctIsCardCoToggle = false;
let acctIsSecToggle = false;
let acctIsForeignToggle = false;
let acctIncludeTaxCreditToggle = true;
let acctIsReceivableToggle = false;
let acctSvcSelectedExpCats = new Set(); // selected expense category names for card discount service
let acctSvcTargetLimits = {};          // { [expCatName]: perTxLimitInKRW }
let acctSvcTargetDailyCounts = {};     // { [expCatName]: dailyCountLimit (0=여러번, 1=일1회...) }
let acctSvcTargetMonthlyCounts = {};   // { [expCatName]: monthlyCountLimit (0=무제한, 10=월10회...) }
let acctCardTierLimitsMap = {};        // { [amountInKRW]: totalCardMonthlyLimit }
let acctCardNoPerfTotalLimit = 0;      // 무실적 카드 전체 월 통합한도 (선택)
let acctSvcUseTierDiff = false;        // 혜택 서비스의 실적 구간별 차등 적용 여부
let acctSvcTierRulesMap = {};          // { [step]: { limit, rate, fixedAmount } }
let acctCardPerfExcludedCats = new Set(); // Level 2 카드 상품 실적제외 카테고리
let acctCardPerfExclPickerOpen = false;
let acctCardLinkedBank = '';
let acctCardLinkedAccount = '';
const DEFAULT_PERF_EXCL_PRESET = ['해외결제', '상품권', '국세', '지방세', '과태료', '관리비', '연회비', '수수료', '연체료'];

function getAcctModalLevel() {
  if (!acctModalInstId) return 1;
  if (!acctModalProdId) return 2;
  return 3;
}

function getActiveAcctInst() {
  return (state.accountHierarchy || []).find(i => i.id === acctModalInstId) || null;
}

function getActiveAcctProd() {
  const inst = getActiveAcctInst();
  if (!inst || !Array.isArray(inst.products)) return null;
  return inst.products.find(p => p.id === acctModalProdId) || null;
}

function parsePerfTiersInput(raw, existingLimitsMap = null) {
  const tokens = String(raw || '')
    .split(/[,\s\/]+/)
    .map(s => s.replace(/[^0-9.]/g, ''))
    .filter(s => s !== '');
  if (!tokens.length) return [];

  const nums = tokens
    .map(Number)
    .filter(n => Number.isFinite(n) && n >= 0)
    .sort((a, b) => a - b);
  const uniq = [...new Set(nums)];

  // 0만 입력된 경우 → 무실적 카드(perfTiers = [])로 인식
  if (!uniq.length || (uniq.length === 1 && uniq[0] === 0)) {
    return [];
  }

  return uniq.map((val, i) => {
    const amt = val === 0 ? 0 : (val < 10000 ? Math.round(val * 10000) : Math.round(val));
    const totalLimit = existingLimitsMap ? (Number(existingLimitsMap[amt]) || 0) : 0;
    return {
      step: i + 1,
      label: amt === 0 ? '기본(무실적)' : `${i + 1}단계`,
      amount: amt,
      totalLimit
    };
  });
}

function formatPerfTiersForInput(tiers) {
  if (!Array.isArray(tiers) || !tiers.length) return '0';
  return tiers.map(t => (t.amount >= 10000 ? Math.round(t.amount / 10000) : t.amount)).join(', ');
}

function renderAcctCardTierLimitsEditor() {
  const box = document.getElementById('acctCardTierLimitsBox');
  if (!box) return;
  const rawVal = document.getElementById('acctCardPerfInput').value;
  const tiers = parsePerfTiersInput(rawVal, acctCardTierLimitsMap);

  box.style.display = 'flex';
  if (!tiers.length) {
    const limStr = acctCardNoPerfTotalLimit > 0 ? formatCommaInputStr(acctCardNoPerfTotalLimit, false) : '';
    box.innerHTML = `
      <div class="tier-status-banner noperf">
        <span>✓ 무실적 카드로 인식됩니다 (전월실적 무관 · 항상 혜택 적용)</span>
      </div>
      <div class="tier-rule-row two-col">
        <span class="tier-step-label">카드 전체 월 통합한도 <span class="tier-step-sub">(선택)</span></span>
        <div class="tier-input-cell">
          <input type="text" inputmode="numeric" id="acctCardNoPerfLimitInput" value="${limStr}" placeholder="무제한" />
          <span>원</span>
        </div>
      </div>
    `;
    const noPerfInp = document.getElementById('acctCardNoPerfLimitInput');
    if (noPerfInp) {
      noPerfInp.addEventListener('input', () => {
        const fmt = formatCommaInputStr(noPerfInp.value, false);
        if (noPerfInp.value !== fmt) noPerfInp.value = fmt;
        acctCardNoPerfTotalLimit = parseNum(fmt);
      });
    }
    return;
  }

  const pBasisEl = document.getElementById('acctCardPerfBasisVal');
  const isCurBill = pBasisEl && pBasisEl.value === 'cur_bill';
  const basisTxt = isCurBill ? '금월 회수금액' : '전월실적';
  const minAmt = Number(tiers[0].amount) || 0;
  const bannerTxt = minAmt > 0
    ? (isCurBill
      ? `금월 회수금액 ${Math.round(minAmt / 10000)}만원 미만 시 0원 · 달성 시 당월 전체 자동 소급 반영`
      : `전월실적 ${Math.round(minAmt / 10000)}만원 미만(미달) 시 혜택 0원 자동 처리`)
    : `0원 구간 포함: 무실적 기본 구간 + ${basisTxt} 구간별 차등 적용`;

  const rowsHtml = tiers.map(t => {
    const limVal = Number(acctCardTierLimitsMap[t.amount]) || 0;
    const limStr = limVal > 0 ? formatCommaInputStr(limVal, false) : '';
    const amtLbl = t.amount === 0 ? '무실적(0원↑)' : `${Math.round(t.amount / 10000)}만원↑`;
    return `
      <div class="tier-rule-row two-col">
        <span class="tier-step-label">${t.step}단계 <span class="tier-step-sub">${amtLbl}</span></span>
        <div class="tier-input-cell">
          <input type="text" inputmode="numeric" data-card-tlim-amt="${t.amount}" value="${limStr}" placeholder="제한없음" />
          <span>원</span>
        </div>
      </div>
    `;
  }).join('');

  box.innerHTML = `
    <div class="tier-status-banner tiered">
      <span>■ ${bannerTxt}</span>
    </div>
    <div class="tier-editor-head">
      <span>실적 구간별 카드 전체 월 통합한도 (선택 · 비우면 제한없음)</span>
    </div>
    ${rowsHtml}
  `;

  box.querySelectorAll('[data-card-tlim-amt]').forEach(inp => {
    inp.addEventListener('input', () => {
      const amtKey = Number(inp.dataset.cardTlimAmt);
      const fmt = formatCommaInputStr(inp.value, false);
      if (inp.value !== fmt) inp.value = fmt;
      const n = parseNum(fmt);
      if (n > 0) acctCardTierLimitsMap[amtKey] = n;
      else delete acctCardTierLimitsMap[amtKey];
    });
  });
}


function renderAcctCardPerfExclPicker() {
  const summaryEl = document.getElementById('acctCardPerfExclSummary');
  const pickerEl = document.getElementById('acctCardPerfExclPicker');
  const toggleBtn = document.getElementById('acctCardPerfExclToggleBtn');
  if (!summaryEl || !pickerEl) return;

  const selectedArr = [...acctCardPerfExcludedCats];
  if (selectedArr.length) {
    summaryEl.innerHTML = `<span>제외 카테고리 (<strong style="color:var(--col-debt);">${selectedArr.length}개</strong>): ${selectedArr.join(', ')}</span>`;
  } else {
    summaryEl.innerHTML = `<span style="color:var(--text-muted);">등록된 실적제외 카테고리가 없습니다. (우측 버튼으로 선택)</span>`;
  }

  if (toggleBtn) {
    toggleBtn.textContent = acctCardPerfExclPickerOpen ? '선택 접기' : '선택 열기';
  }
  pickerEl.style.display = acctCardPerfExclPickerOpen ? 'flex' : 'none';
  if (!acctCardPerfExclPickerOpen) return;

  const expCats = state.categories.expense || [];
  if (!expCats.length) {
    pickerEl.innerHTML = `<div style="font-size:11.5px; color:var(--text-muted); text-align:center; padding:8px;">등록된 지출 카테고리가 없습니다.</div>`;
    return;
  }

  const specialAttrGroupHtml = `
    <div class="exp-cat-picker-group">
      <div class="exp-cat-picker-head" style="color:#0284c7;">■ 결제 속성 (국내/해외)</div>
      <div class="acct-tag-chips">
        <button type="button" class="exp-cat-chip excl-chip l1-chip ${acctCardPerfExcludedCats.has('해외결제') ? 'selected' : ''}" data-pick-perf-excl="해외결제" title="지출 입력 시 [해외] 토글이 켜진 결제를 실적에서 자동 제외">해외결제</button>
      </div>
    </div>
  `;
  pickerEl.innerHTML = specialAttrGroupHtml + expCats.map(c1 => {
    const chips = [{ name: c1.name, cls: 'l1-chip', title: `${c1.name} (대분류 전체 제외)` }];
    (c1.subcategories || []).forEach(c2 => {
      chips.push({ name: c2.name, cls: 'mid-chip', title: `${c1.name} › ${c2.name} (중분류 전체 제외)` });
      (c2.items || []).forEach(c3 => {
        chips.push({ name: c3.name, cls: '', title: `${c1.name} › ${c2.name} › ${c3.name}` });
      });
    });
    return `
      <div class="exp-cat-picker-group">
        <div class="exp-cat-picker-head" style="color:var(--col-debt);">■ ${c1.name}</div>
        <div class="acct-tag-chips">
          ${chips.map(ch => `
            <button type="button" class="exp-cat-chip excl-chip ${ch.cls} ${acctCardPerfExcludedCats.has(ch.name) ? 'selected' : ''}" data-pick-perf-excl="${ch.name}" title="${ch.title}">${ch.name}</button>
          `).join('')}
        </div>
      </div>
    `;
  }).join('');

  pickerEl.querySelectorAll('[data-pick-perf-excl]').forEach(btn => {
    btn.addEventListener('click', () => {
      const nm = btn.dataset.pickPerfExcl;
      if (acctCardPerfExcludedCats.has(nm)) acctCardPerfExcludedCats.delete(nm);
      else acctCardPerfExcludedCats.add(nm);
      renderAcctCardPerfExclPicker();
    });
  });
}

function setAcctSvcTierDiffUI(isOn) {
  const prod = getActiveAcctProd();
  const tiers = (prod && Array.isArray(prod.perfTiers)) ? prod.perfTiers : [];
  const canTier = tiers.length > 0;
  acctSvcUseTierDiff = canTier && !!isOn;

  const wrap = document.getElementById('acctSvcTierToggleWrap');
  const btn = document.getElementById('acctSvcTierDiffToggleBtn');
  const limWrap = document.getElementById('acctSvcLimitWrap');
  const rateWrap = document.getElementById('acctSvcRateWrap');
  const fixedWrap = document.getElementById('acctSvcFixedWrap');
  const rulesBox = document.getElementById('acctSvcTierRulesBox');

  if (wrap) wrap.style.display = canTier ? '' : 'none';
  const tierHintEl = document.getElementById('acctSvcTierHint');
  if (tierHintEl && prod) {
    tierHintEl.textContent = prod.perfBasis === 'cur_bill'
      ? '금월 회수금액 1단계 미달 시 혜택 0원 (달성 시 당월 자동 소급)'
      : '전월실적 1단계 미달 시 혜택 0원 자동 처리';
  }
  if (btn) setColorToggleBtn(btn, acctSvcUseTierDiff, '실적 구간별 차등 ON', '실적 구간별 한도·비율 차등 설정');

  const cMode = document.getElementById('acctSvcCalcModeVal').value === 'fixed' ? 'fixed' : 'rate';
  if (acctSvcUseTierDiff) {
    if (limWrap) limWrap.style.display = 'none';
    if (rateWrap) rateWrap.style.display = 'none';
    if (fixedWrap) fixedWrap.style.display = 'none';
    if (rulesBox) {
      rulesBox.style.display = 'flex';
      renderAcctSvcTierRulesEditor();
    }
  } else {
    if (limWrap) limWrap.style.display = '';
    if (rateWrap) rateWrap.style.display = cMode === 'rate' ? '' : 'none';
    if (fixedWrap) fixedWrap.style.display = cMode === 'fixed' ? '' : 'none';
    if (rulesBox) rulesBox.style.display = 'none';
  }
}

function renderAcctSvcTierRulesEditor() {
  const box = document.getElementById('acctSvcTierRulesBox');
  const prod = getActiveAcctProd();
  if (!box || !prod) return;
  const tiers = Array.isArray(prod.perfTiers) ? prod.perfTiers : [];
  if (!tiers.length || !acctSvcUseTierDiff) {
    box.style.display = 'none';
    return;
  }

  const bType = document.getElementById('acctSvcBenefitTypeVal').value === 'point' ? 'point' : 'discount';
  const cMode = document.getElementById('acctSvcCalcModeVal').value === 'fixed' ? 'fixed' : 'rate';
  const bWord = bType === 'point' ? '적립' : '할인';
  const baseLim = parseNum(document.getElementById('acctSvcLimitInput').value) || 0;
  const baseRate = Number(document.getElementById('acctSvcRateInput').value) || 0;
  const baseFixed = parseNum(document.getElementById('acctSvcFixedAmtInput').value) || 0;

  const rowsHtml = tiers.map(t => {
    if (!acctSvcTierRulesMap[t.step]) {
      acctSvcTierRulesMap[t.step] = { limit: baseLim, rate: baseRate, fixedAmount: baseFixed };
    }
    const r = acctSvcTierRulesMap[t.step];
    const limStr = Number(r.limit) > 0 ? formatCommaInputStr(r.limit, false) : '';
    const amtLbl = t.amount === 0 ? '무실적' : `${Math.round(t.amount / 10000)}만↑`;
    const secondCell = cMode === 'fixed'
      ? `<div class="tier-input-cell"><input type="text" inputmode="numeric" data-svc-tfixed="${t.step}" value="${Number(r.fixedAmount) > 0 ? formatCommaInputStr(r.fixedAmount, false) : ''}" placeholder="정액" /><span>원</span></div>`
      : `<div class="tier-input-cell rate-cell"><input type="number" step="0.1" min="0" max="100" data-svc-trate="${t.step}" value="${Number(r.rate) > 0 ? r.rate : ''}" placeholder="0" /><span>%</span></div>`;
    return `
      <div class="tier-rule-row">
        <span class="tier-step-label">${t.step}단계 <span class="tier-step-sub">${amtLbl}</span></span>
        <div class="tier-input-cell">
          <input type="text" inputmode="numeric" data-svc-tlim="${t.step}" value="${limStr}" placeholder="무제한" />
          <span>원</span>
        </div>
        ${secondCell}
      </div>
    `;
  }).join('');

  box.style.display = 'flex';
  box.innerHTML = `
    <div class="tier-editor-head">
      <span>구간별 월 ${bWord}한도(원) · ${cMode === 'fixed' ? `1회 정액 ${bWord}액(원)` : `${bWord}율(%)`}</span>
    </div>
    ${rowsHtml}
  `;

  box.querySelectorAll('[data-svc-tlim]').forEach(inp => {
    inp.addEventListener('input', () => {
      const step = Number(inp.dataset.svcTlim);
      const fmt = formatCommaInputStr(inp.value, false);
      if (inp.value !== fmt) inp.value = fmt;
      if (!acctSvcTierRulesMap[step]) acctSvcTierRulesMap[step] = { limit: 0, rate: 0, fixedAmount: 0 };
      acctSvcTierRulesMap[step].limit = parseNum(fmt);
    });
  });

  box.querySelectorAll('[data-svc-trate]').forEach(inp => {
    inp.addEventListener('input', () => {
      const step = Number(inp.dataset.svcTrate);
      if (!acctSvcTierRulesMap[step]) acctSvcTierRulesMap[step] = { limit: 0, rate: 0, fixedAmount: 0 };
      acctSvcTierRulesMap[step].rate = Number(inp.value) || 0;
    });
  });

  box.querySelectorAll('[data-svc-tfixed]').forEach(inp => {
    inp.addEventListener('input', () => {
      const step = Number(inp.dataset.svcTfixed);
      const fmt = formatCommaInputStr(inp.value, false);
      if (inp.value !== fmt) inp.value = fmt;
      if (!acctSvcTierRulesMap[step]) acctSvcTierRulesMap[step] = { limit: 0, rate: 0, fixedAmount: 0 };
      acctSvcTierRulesMap[step].fixedAmount = parseNum(fmt);
    });
  });
}

function setAcctCardCoToggleUI(isOn) {
  acctIsCardCoToggle = !!isOn;
  const btn = document.getElementById('acctIsCardCoToggleBtn');
  const box = document.getElementById('acctCardLimitBox');
  setColorToggleBtn(btn, acctIsCardCoToggle, '카드사 ON', '카드사로 등록');
  box.style.display = acctIsCardCoToggle ? 'flex' : 'none';
}

function setAcctCardBenefitTypeUI(bType) {
  const val = bType === 'point' ? 'point' : 'discount';
  document.getElementById('acctCardBenefitTypeVal').value = val;
  document.querySelectorAll('#acctCardBenefitTypeSeg .svc-seg-btn').forEach(btn => {
    const active = btn.dataset.cardBtype === val;
    btn.classList.toggle('active', active);
    btn.classList.toggle('point-mode', active && val === 'point');
  });
}

function setAcctCardPerfBasisUI(pBasis) {
  const val = pBasis === 'cur_bill' ? 'cur_bill' : 'prev_perf';
  const hiddenEl = document.getElementById('acctCardPerfBasisVal');
  if (hiddenEl) hiddenEl.value = val;
  document.querySelectorAll('#acctCardPerfBasisSeg .svc-seg-btn').forEach(btn => {
    const active = btn.dataset.cardPbasis === val;
    btn.classList.toggle('active', active);
    btn.classList.toggle('fixed-mode', active && val === 'cur_bill');
  });
  const lbl = document.getElementById('acctCardPerfLabel');
  if (lbl) {
    lbl.innerHTML = val === 'cur_bill'
      ? '금월 회수금액 구간 (만원, 쉼표구분 · <strong>0 또는 비움 = 무실적 카드</strong>)'
      : '전월실적 구간 (만원, 쉼표구분 · <strong>0 또는 비움 = 무실적 카드</strong>)';
  }
  renderAcctCardTierLimitsEditor();
}

function setAcctCardRecUI(mode) {
  const val = mode === 'exclude' ? 'exclude' : 'include';
  const hidden = document.getElementById('acctCardRecVal');
  if (hidden) hidden.value = val;
  document.querySelectorAll('#acctCardRecSeg .svc-seg-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.cardRec === val);
  });
}

function refreshAcctCardOnnuriTargets(preserveGroup = '', preserveItem = '') {
  const sel = document.getElementById('acctCardOnnuriTargetSel');
  if (!sel || typeof getPrepaidCatalog !== 'function') return;
  const items = getPrepaidCatalog().filter(c => !c.isPoint);
  if (!items.length) {
    sel.innerHTML = '<option value="">등록된 상품권/선불 없음 (대체/기타자산에 추가)</option>';
    return;
  }
  const wantKey = (preserveGroup && preserveItem) ? `${preserveGroup}|${preserveItem}` : '';
  const autoOnnuri = items.find(c => /온누리/.test(`${c.group} ${c.item}`)) || items[0];
  const pickKey = items.some(c => `${c.group}|${c.item}` === wantKey)
    ? wantKey
    : `${autoOnnuri.group}|${autoOnnuri.item}`;
  sel.innerHTML = items.map(c => {
    const k = `${c.group}|${c.item}`;
    return `<option value="${k.replace(/"/g, '&quot;')}">${c.group} › ${c.item}</option>`;
  }).join('');
  sel.value = pickKey;
}

function setAcctCardOnnuriUI(isOn, preserveGroup = '', preserveItem = '') {
  const val = isOn ? 'on' : 'off';
  const hidden = document.getElementById('acctCardOnnuriVal');
  if (hidden) hidden.value = val;
  document.querySelectorAll('#acctCardOnnuriSeg .svc-seg-btn').forEach(btn => {
    const act = btn.dataset.cardOnnuri === val;
    btn.classList.toggle('active', act);
    btn.classList.toggle('fixed-mode', act && val === 'on');
  });
  const wrap = document.getElementById('acctCardOnnuriTargetWrap');
  if (wrap) wrap.style.display = isOn ? '' : 'none';
  if (isOn) refreshAcctCardOnnuriTargets(preserveGroup, preserveItem);
}

function refreshAcctSvcLabels() {
  const bType = document.getElementById('acctSvcBenefitTypeVal').value === 'point' ? 'point' : 'discount';
  const cMode = document.getElementById('acctSvcCalcModeVal').value === 'fixed' ? 'fixed' : 'rate';
  const bWord = bType === 'point' ? '적립' : '할인';

  const limLbl = document.getElementById('acctSvcLimitLabel');
  const rateLbl = document.getElementById('acctSvcRateLabel');
  const fixedLbl = document.getElementById('acctSvcFixedLabel');
  const rateWrap = document.getElementById('acctSvcRateWrap');
  const fixedWrap = document.getElementById('acctSvcFixedWrap');

  if (limLbl) limLbl.textContent = `월 통합 ${bWord}한도 (원 · 0=무제한)`;
  if (rateLbl) rateLbl.textContent = `기본 ${bWord}율 (%)`;
  if (fixedLbl) fixedLbl.textContent = `1회 정액 ${bWord}액 (원)`;
  if (acctSvcUseTierDiff) {
    if (rateWrap) rateWrap.style.display = 'none';
    if (fixedWrap) fixedWrap.style.display = 'none';
    renderAcctSvcTierRulesEditor();
  } else {
    if (rateWrap) rateWrap.style.display = cMode === 'rate' ? '' : 'none';
    if (fixedWrap) fixedWrap.style.display = cMode === 'fixed' ? '' : 'none';
  }
}

function setAcctSvcBenefitTypeUI(bType) {
  const val = bType === 'point' ? 'point' : 'discount';
  document.getElementById('acctSvcBenefitTypeVal').value = val;
  document.querySelectorAll('#acctSvcBenefitTypeSeg .svc-seg-btn').forEach(btn => {
    const active = btn.dataset.svcBtype === val;
    btn.classList.toggle('active', active);
    btn.classList.toggle('point-mode', active && val === 'point');
  });
  refreshAcctSvcLabels();
}

function setAcctSvcCalcModeUI(cMode) {
  const val = cMode === 'fixed' ? 'fixed' : 'rate';
  document.getElementById('acctSvcCalcModeVal').value = val;
  document.querySelectorAll('#acctSvcCalcModeSeg .svc-seg-btn').forEach(btn => {
    const active = btn.dataset.svcCmode === val;
    btn.classList.toggle('active', active);
    btn.classList.toggle('fixed-mode', active && val === 'fixed');
  });
  refreshAcctSvcLabels();
}

function setAcctReceivableToggleUI(isOn, show = true) {
  acctIsReceivableToggle = !!isOn;
  const btn = document.getElementById('acctIsReceivableToggleBtn');
  const note = document.getElementById('acctReceivableNoteBox');
  if (btn) {
    btn.style.display = show ? '' : 'none';
    setColorToggleBtn(btn, acctIsReceivableToggle, '미수금 계좌 ON', '미수금 계좌');
  }
  if (note) note.style.display = (show && acctIsReceivableToggle) ? '' : 'none';
}

function setAcctSecToggleUI(isOn) {
  acctIsSecToggle = !!isOn;
  const secBtn = document.getElementById('acctIsSecToggleBtn');
  const fxBtn = document.getElementById('acctIsForeignToggleBtn');
  const box = document.getElementById('acctSecOptsBox');
  setColorToggleBtn(secBtn, acctIsSecToggle, '증권계좌 수수료 설정 ON', '증권계좌 수수료 설정');
  fxBtn.style.display = acctIsSecToggle ? '' : 'none';
  box.style.display = acctIsSecToggle ? 'flex' : 'none';
  if (!acctIsSecToggle) setAcctForeignToggleUI(false);
  if (acctIsSecToggle && acctIsReceivableToggle) setAcctReceivableToggleUI(false, false);
  else {
    const recBtn = document.getElementById('acctIsReceivableToggleBtn');
    if (recBtn && getAcctModalLevel() === 3) setAcctReceivableToggleUI(acctIsReceivableToggle, !acctIsSecToggle);
  }
}

function setAcctForeignToggleUI(isOn) {
  acctIsForeignToggle = !!isOn;
  const fxBtn = document.getElementById('acctIsForeignToggleBtn');
  setColorToggleBtn(fxBtn, acctIsForeignToggle, '해외계좌 (USD) 적용', '해외계좌 (USD)');
}

function isPensionLikeContext(prod, prodCls) {
  if (prodCls && prodCls.isPension) return true;
  if (!prod) return false;
  const tags = normalizeHashtags(prod.hashtags).join(' ');
  const pName = String(prod.name || '');
  return tags.includes('연금') || tags.includes('IRP') || pName.includes('연금') || pName.includes('IRP');
}

function setAcctTaxCreditToggleUI(isOn, show = true) {
  acctIncludeTaxCreditToggle = !!isOn;
  const btn = document.getElementById('acctTaxCreditToggleBtn');
  const note = document.getElementById('acctTaxCreditNoteBox');
  if (btn) {
    btn.style.display = show ? '' : 'none';
    setColorToggleBtn(btn, acctIncludeTaxCreditToggle, '세액공제 한도 포함', '세액공제 한도 제외');
  }
  if (note) note.style.display = show ? '' : 'none';
}

function isIsaLikeContext(prod, acctNameStr = '', targetAcc = null) {
  if (targetAcc && (targetAcc.isaType === 'seomin' || targetAcc.isaType === 'general')) return true;
  const pool = [
    prod && prod.name,
    prod ? normalizeHashtags(prod.hashtags).join(' ') : '',
    acctNameStr
  ].filter(Boolean).join(' ');
  return /ISA/i.test(pool);
}

function setAcctIsaTypeUI(val, show = true) {
  const safeVal = val === 'seomin' ? 'seomin' : 'general';
  const wrap = document.getElementById('acctIsaTypeWrap');
  const hidden = document.getElementById('acctIsaTypeVal');
  if (hidden) hidden.value = safeVal;
  if (wrap) wrap.style.display = show ? '' : 'none';
  document.querySelectorAll('#acctIsaTypeSeg .svc-seg-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.isaType === safeVal);
  });
}

function renderAcctSvcTargetLimitsEditor() {
  const box = document.getElementById('acctSvcTargetLimitsBox');
  if (!box) return;
  const selectedArr = [...acctSvcSelectedExpCats];
  if (!selectedArr.length) {
    box.style.display = 'none';
    box.innerHTML = '';
    return;
  }

  const dailyOpts = [
    { v: 0, l: '여러번' },
    { v: 1, l: '일 1회' },
    { v: 2, l: '일 2회' },
    { v: 3, l: '일 3회' },
    { v: 5, l: '일 5회' }
  ];

  box.style.display = 'flex';
  const bulkHtml = selectedArr.length >= 2 ? `
    <div class="svc-bulk-row">
      <input type="text" inputmode="numeric" id="acctSvcBulkLimitInput" placeholder="일괄 1회한도" />
      <select id="acctSvcBulkDailySelect" title="일괄 1일 횟수제한">
        <option value="KEEP">일횟수 유지</option>
        <option value="0">여러번(무제한)</option>
        <option value="1">일 1회</option>
        <option value="2">일 2회</option>
        <option value="3">일 3회</option>
        <option value="5">일 5회</option>
      </select>
      <input type="number" min="0" max="99" inputmode="numeric" id="acctSvcBulkMonthlyInput" placeholder="월횟수(0=해제)" title="일괄 월 횟수제한 (예: 10 · 0=해제)" style="width:94px;" />
      <button type="button" class="btn-mini" id="acctSvcBulkApplyBtn">일괄적용</button>
    </div>
  ` : '';

  const rowsHtml = selectedArr.map(nm => {
    const val = Number(acctSvcTargetLimits[nm]) || 0;
    const valStr = val > 0 ? formatCommaInputStr(val, false) : '';
    const dCnt = Number(acctSvcTargetDailyCounts[nm]) || 0;
    const mCnt = Number(acctSvcTargetMonthlyCounts[nm]) || 0;
    const optsHtml = dailyOpts.map(o => `<option value="${o.v}" ${dCnt === o.v ? 'selected' : ''}>${o.l}</option>`).join('');
    return `
      <div class="svc-target-limit-row">
        <span class="svc-tlim-name" title="${nm}">${nm}</span>
        <div class="svc-tlim-input-wrap">
          <input type="text" inputmode="numeric" data-tlim-cat="${nm}" value="${valStr}" placeholder="제한없음" />
          <span>원</span>
        </div>
        <select class="svc-tdaily-select ${dCnt > 0 ? 'limited' : ''}" data-tdaily-cat="${nm}" title="1일 혜택 가능 횟수 (여러번 또는 일 1~5회)">
          ${optsHtml}
        </select>
        <div class="svc-tmonth-input-wrap ${mCnt > 0 ? 'limited' : ''}" title="월 혜택 가능 횟수 (0 또는 비움=무제한 · 예: 10)">
          <span>월</span>
          <input type="number" min="0" max="99" inputmode="numeric" data-tmonth-cat="${nm}" value="${mCnt > 0 ? mCnt : ''}" placeholder="무제한" />
          <span>회</span>
        </div>
        <button type="button" class="svc-tlim-remove" data-tlim-rm="${nm}" title="선택 해제">&times;</button>
      </div>
    `;
  }).join('');

  box.innerHTML = `
    <div class="svc-target-limits-head">
      <span>개별 카테고리별 1회 혜택한도(원) · 1일/월 횟수제한</span>
      ${bulkHtml}
    </div>
    ${rowsHtml}
  `;

  // Comma formatting & live state update for per-category 1회 limit inputs
  box.querySelectorAll('[data-tlim-cat]').forEach(inp => {
    inp.addEventListener('input', () => {
      const nm = inp.dataset.tlimCat;
      const formatted = formatCommaInputStr(inp.value, false);
      if (inp.value !== formatted) inp.value = formatted;
      const num = parseNum(formatted);
      if (num > 0) acctSvcTargetLimits[nm] = num;
      else delete acctSvcTargetLimits[nm];
    });
  });

  // Daily count select live update
  box.querySelectorAll('[data-tdaily-cat]').forEach(sel => {
    sel.addEventListener('change', () => {
      const nm = sel.dataset.tdailyCat;
      const cnt = Number(sel.value) || 0;
      if (cnt > 0) acctSvcTargetDailyCounts[nm] = cnt;
      else delete acctSvcTargetDailyCounts[nm];
      sel.classList.toggle('limited', cnt > 0);
    });
  });

  // Monthly count input live update (v36.85)
  box.querySelectorAll('[data-tmonth-cat]').forEach(inp => {
    inp.addEventListener('input', () => {
      const nm = inp.dataset.tmonthCat;
      const cnt = Math.max(0, Math.min(99, Math.floor(Number(inp.value) || 0)));
      if (cnt > 0) acctSvcTargetMonthlyCounts[nm] = cnt;
      else delete acctSvcTargetMonthlyCounts[nm];
      if (inp.parentElement) inp.parentElement.classList.toggle('limited', cnt > 0);
    });
  });

  box.querySelectorAll('[data-tlim-rm]').forEach(btn => {
    btn.addEventListener('click', () => {
      const nm = btn.dataset.tlimRm;
      acctSvcSelectedExpCats.delete(nm);
      delete acctSvcTargetLimits[nm];
      delete acctSvcTargetDailyCounts[nm];
      delete acctSvcTargetMonthlyCounts[nm];
      renderAcctExpCatPicker();
    });
  });

  const bulkInp = document.getElementById('acctSvcBulkLimitInput');
  const bulkDailySel = document.getElementById('acctSvcBulkDailySelect');
  const bulkMonthlyInp = document.getElementById('acctSvcBulkMonthlyInput');
  const bulkBtn = document.getElementById('acctSvcBulkApplyBtn');
  if (bulkInp && bulkBtn) {
    bulkInp.addEventListener('input', () => {
      const formatted = formatCommaInputStr(bulkInp.value, false);
      if (bulkInp.value !== formatted) bulkInp.value = formatted;
    });
    bulkBtn.addEventListener('click', () => {
      const rawAmt = bulkInp.value.trim();
      const dailyMode = bulkDailySel ? bulkDailySel.value : 'KEEP';
      const rawMonthly = bulkMonthlyInp ? bulkMonthlyInp.value.trim() : '';
      const appliedParts = [];

      if (rawAmt !== '') {
        const num = parseNum(rawAmt);
        selectedArr.forEach(nm => {
          if (num > 0) acctSvcTargetLimits[nm] = num;
          else delete acctSvcTargetLimits[nm];
        });
        appliedParts.push(num > 0 ? `1회 ${fmtNum(num)}원` : '1회한도 해제');
      }
      if (dailyMode !== 'KEEP') {
        const cnt = Number(dailyMode) || 0;
        selectedArr.forEach(nm => {
          if (cnt > 0) acctSvcTargetDailyCounts[nm] = cnt;
          else delete acctSvcTargetDailyCounts[nm];
        });
        appliedParts.push(cnt > 0 ? `일 ${cnt}회` : '일 여러번(무제한)');
      }
      if (rawMonthly !== '') {
        const mCnt = Math.max(0, Math.min(99, Math.floor(Number(rawMonthly) || 0)));
        selectedArr.forEach(nm => {
          if (mCnt > 0) acctSvcTargetMonthlyCounts[nm] = mCnt;
          else delete acctSvcTargetMonthlyCounts[nm];
        });
        appliedParts.push(mCnt > 0 ? `월 ${mCnt}회` : '월횟수 해제');
      }
      if (!appliedParts.length) {
        showToast('일괄 적용할 1회 한도, 1일 횟수 또는 월 횟수를 입력하세요.');
        return;
      }
      renderAcctSvcTargetLimitsEditor();
      showToast(`선택된 ${selectedArr.length}개 카테고리에 [${appliedParts.join(' · ')}] 일괄 적용됨`);
    });
  }
}

function renderAcctExpCatPicker() {
  const pickerEl = document.getElementById('acctExpCatPicker');
  const summaryEl = document.getElementById('acctSvcSelectedSummary');
  if (!pickerEl || !summaryEl) return;

  const selectedArr = [...acctSvcSelectedExpCats];
  if (selectedArr.length) {
    summaryEl.innerHTML = `<span>선택된 지출 카테고리 (${selectedArr.length}개): <strong style="color:var(--col-expense);">${selectedArr.join(', ')}</strong></span>`;
  } else {
    summaryEl.innerHTML = `<span style="color:var(--text-muted);">카테고리를 선택하지 않으면 '전가맹점(전체) 기본 혜택'으로 자동 적용됩니다. (특정 카테고리 혜택 우선)</span>`;
  }

  const expCats = state.categories.expense || [];
  if (!expCats.length) {
    pickerEl.innerHTML = `<div style="font-size:11.5px; color:var(--text-muted); text-align:center; padding:8px;">등록된 지출 카테고리가 없습니다.</div>`;
    renderAcctSvcTargetLimitsEditor();
    return;
  }

  const specialSvcAttrHtml = `
    <div class="exp-cat-picker-group">
      <div class="exp-cat-picker-head" style="color:#0284c7;">■ 결제 속성 (해외 특화 혜택)</div>
      <div class="acct-tag-chips">
        <button type="button" class="exp-cat-chip mid-chip ${acctSvcSelectedExpCats.has('해외결제') ? 'selected' : ''}" data-pick-expcat="해외결제" title="지출 입력 시 [해외] 토글이 켜진 결제에 이 혜택을 우선 적용">해외결제</button>
      </div>
    </div>
  `;
  pickerEl.innerHTML = specialSvcAttrHtml + expCats.map(c1 => {
    const chips = [];
    (c1.subcategories || []).forEach(c2 => {
      chips.push({ name: c2.name, isMid: true, title: `${c1.name} › ${c2.name} (중분류 전체)` });
      (c2.items || []).forEach(c3 => {
        chips.push({ name: c3.name, isMid: false, title: `${c1.name} › ${c2.name} › ${c3.name}` });
      });
    });
    if (!chips.length) {
      chips.push({ name: c1.name, isMid: true, title: c1.name });
    }
    return `
      <div class="exp-cat-picker-group">
        <div class="exp-cat-picker-head">■ ${c1.name}</div>
        <div class="acct-tag-chips">
          ${chips.map(ch => `
            <button type="button" class="exp-cat-chip ${ch.isMid ? 'mid-chip' : ''} ${acctSvcSelectedExpCats.has(ch.name) ? 'selected' : ''}" data-pick-expcat="${ch.name}" title="${ch.title}">${ch.name}</button>
          `).join('')}
        </div>
      </div>
    `;
  }).join('');

  pickerEl.querySelectorAll('[data-pick-expcat]').forEach(btn => {
    btn.addEventListener('click', () => {
      const nm = btn.dataset.pickExpcat;
      if (acctSvcSelectedExpCats.has(nm)) {
        acctSvcSelectedExpCats.delete(nm);
        delete acctSvcTargetLimits[nm];
        delete acctSvcTargetDailyCounts[nm];
        delete acctSvcTargetMonthlyCounts[nm];
      } else {
        acctSvcSelectedExpCats.add(nm);
      }
      renderAcctExpCatPicker();
    });
  });

  renderAcctSvcTargetLimitsEditor();
}

function resetAcctModalEditState() {
  acctModalEditingId = null;
  document.getElementById('acctModalEditBanner').style.display = 'none';
  document.getElementById('acctModalCancelEditBtn').style.display = 'none';
  document.getElementById('acctModalSubmitBtn').textContent = '등록';
  document.getElementById('acctModalNameInput').value = '';
  document.getElementById('acctModalNoInput').value = '';
  document.getElementById('acctCardLimitInput').value = '';
  document.getElementById('acctProdTagsInput').value = '';
  document.getElementById('acctCardTypeSelect').value = '신용카드';
  document.getElementById('acctCardPerfInput').value = '';
  document.getElementById('acctFeeRateInput').value = '';
  document.getElementById('acctSellTaxRateInput').value = '';
  document.getElementById('acctTaxLimitInput').value = '';
  document.getElementById('acctSvcLimitInput').value = '';
  document.getElementById('acctSvcRateInput').value = '';
  document.getElementById('acctSvcFixedAmtInput').value = '';
  acctSvcSelectedExpCats.clear();
  acctSvcTargetLimits = {};
  acctSvcTargetDailyCounts = {};
  acctSvcTargetMonthlyCounts = {};
  acctCardTierLimitsMap = {};
  acctCardNoPerfTotalLimit = 0;
  acctSvcTierRulesMap = {};
  acctCardPerfExcludedCats.clear();
  acctCardPerfExclPickerOpen = false;
  setAcctCardCoToggleUI(false);
  setAcctCardBenefitTypeUI('discount');
  setAcctCardPerfBasisUI('prev_perf');
  setAcctCardRecUI('include');
  setAcctCardOnnuriUI(false);
  acctCardLinkedBank = '';
  acctCardLinkedAccount = '';
  setAcctSvcTierDiffUI(false);

  const inst = getActiveAcctInst();
  const prod = getActiveAcctProd();
  const isCardMode = !!(inst && inst.isCardCompany);
  setAcctSvcBenefitTypeUI((isCardMode && prod && prod.benefitType === 'point') ? 'point' : 'discount');
  setAcctSvcCalcModeUI('rate');
  const pCls = (!isCardMode && prod) ? resolveProductClassification(prod.hashtags) : null;
  if (getAcctModalLevel() === 3 && !isCardMode) {
    const isPenCtx = isPensionLikeContext(prod, pCls);
    const autoSec = !!(pCls && pCls.isSecurities);
    const autoForeign = !!(prod && normalizeHashtags(prod.hashtags).some(t => t.includes('해외')));
    setAcctTaxCreditToggleUI(true, isPenCtx);
    setAcctIsaTypeUI('general', isIsaLikeContext(prod, '', null));
    setAcctSecToggleUI(autoSec);
    setAcctForeignToggleUI(autoSec && autoForeign);
    setAcctReceivableToggleUI(false, !autoSec);
    if (autoSec) {
      document.getElementById('acctFeeRateInput').value = autoForeign ? '0.07' : '0.015';
      document.getElementById('acctSellTaxRateInput').value = (pCls && pCls.isPension) || autoForeign ? '0' : '0.15';
    }
    document.getElementById('acctTaxLimitWrap').style.display = (pCls && pCls.isPension) ? '' : 'none';
  }
  updateAcctProdTagPreviewAndChips();
  renderAcctExpCatPicker();
}

function updateAcctProdTagPreviewAndChips() {
  const previewEl = document.getElementById('acctProdAutoPreview');
  const pickerEl = document.getElementById('acctTagChipPicker');
  if (!previewEl || !pickerEl) return;

  const currentTags = normalizeHashtags(document.getElementById('acctProdTagsInput').value);
  const cls = resolveProductClassification(currentTags);

  if (cls) {
    const secTag = cls.isPension
      ? `<span class="auto-class-pill pen">연금·증권계좌 연동</span>`
      : (cls.isSecurities ? `<span class="auto-class-pill sec">증권계좌 연동</span>` : '');
    previewEl.style.borderLeftColor = cls.section === 'asset' ? 'var(--col-asset)' : 'var(--col-debt)';
    previewEl.innerHTML = `
      <span>자동 분류: <strong style="color:${cls.section === 'asset' ? 'var(--col-asset)' : 'var(--col-debt)'};">[${cls.sectionLabel}] ${cls.catName}${cls.subName ? ` › ${cls.subName}` : ''}</strong></span>
      ${secTag}
    `;
  } else {
    previewEl.style.borderLeftColor = 'var(--border-strong)';
    previewEl.innerHTML = `<span style="color:var(--text-muted);">아래 자산·부채 중분류 해시태그를 선택하면 상품이 자동 분류됩니다.</span>`;
  }

  const buildGroupHtml = (secKey, label, colorVar) => {
    const chips = [];
    (state.categories[secKey] || []).forEach(cat => {
      const subs = cat.subcategories || [];
      if (subs.length) {
        subs.forEach(m => chips.push({ tag: `#${m.name}`, title: `${cat.name} › ${m.name}` }));
      } else {
        chips.push({ tag: `#${cat.name}`, title: cat.name });
      }
    });
    return `
      <div class="acct-tag-group-row">
        <div class="acct-tag-group-label"><span style="color:${colorVar};">■ ${label} 중분류 해시태그</span></div>
        <div class="acct-tag-chips">
          ${chips.map(ch => `<button type="button" class="acct-htag-chip ${currentTags.includes(ch.tag) ? 'selected' : ''}" data-pick-acct-tag="${ch.tag}" style="--chip-col:${colorVar};" title="${ch.title}">${ch.tag}</button>`).join('')}
        </div>
      </div>
    `;
  };

  pickerEl.innerHTML = buildGroupHtml('asset', '자산', 'var(--col-asset)') + buildGroupHtml('debt', '부채', 'var(--col-debt)');

  pickerEl.querySelectorAll('[data-pick-acct-tag]').forEach(btn => {
    btn.addEventListener('click', () => {
      const tag = btn.dataset.pickAcctTag;
      const inp = document.getElementById('acctProdTagsInput');
      const tags = normalizeHashtags(inp.value);
      if (tags.includes(tag)) {
        inp.value = tags.filter(t => t !== tag).join(' ');
      } else {
        inp.value = [tag, ...tags].join(' ');
      }
      updateAcctProdTagPreviewAndChips();
    });
  });
}

function renderAccountSettingsModal() {
  ensureCategoryHierarchy(state);
  if (!Array.isArray(state.accountHierarchy)) state.accountHierarchy = [];

  if (acctModalInstId && !getActiveAcctInst()) { acctModalInstId = null; acctModalProdId = null; resetAcctModalEditState(); }
  if (acctModalProdId && !getActiveAcctProd()) { acctModalProdId = null; resetAcctModalEditState(); }

  const level = getAcctModalLevel();
  const inst = getActiveAcctInst();
  const prod = getActiveAcctProd();
  const isCardMode = !!(inst && inst.isCardCompany);
  const prodCls = (!isCardMode && prod) ? resolveProductClassification(prod.hashtags) : null;

  const modalWin = document.getElementById('acctSettingsModalWindow');
  const accent = isCardMode ? 'var(--col-expense)' : 'var(--col-income)';
  modalWin.style.setProperty('--modal-accent', accent);
  const submitBtn = document.getElementById('acctModalSubmitBtn');
  submitBtn.style.background = accent;
  submitBtn.style.borderColor = accent;

  const levelNames = isCardMode
    ? { 1: '금융사', 2: '카드 상품', 3: '혜택 서비스' }
    : { 1: '금융사', 2: '상품', 3: '계좌' };
  document.getElementById('acctLevelPill').textContent = levelNames[level];
  document.getElementById('acctBackLevelBtn').style.display = level > 1 ? '' : 'none';

  // Breadcrumb
  const trailEl = document.getElementById('acctBreadcrumbTrail');
  let trailHtml = `<button type="button" class="cat-crumb-btn ${level === 1 ? 'current' : ''}" data-acrumb="1">금융사 목록</button>`;
  if (inst) trailHtml += `<span>›</span><button type="button" class="cat-crumb-btn ${level === 2 ? 'current' : ''}" data-acrumb="2">${inst.name}</button>`;
  if (prod) trailHtml += `<span>›</span><button type="button" class="cat-crumb-btn current" data-acrumb="3">${prod.name}</button>`;
  trailEl.innerHTML = trailHtml;
  trailEl.querySelectorAll('[data-acrumb]').forEach(btn => {
    btn.addEventListener('click', () => {
      const lv = Number(btn.dataset.acrumb);
      if (lv === 1) { acctModalInstId = null; acctModalProdId = null; resetAcctModalEditState(); renderAccountSettingsModal(); }
      else if (lv === 2 && inst) { acctModalProdId = null; resetAcctModalEditState(); renderAccountSettingsModal(); }
    });
  });

  // Configure Form visibility for Level 1 / 2 / 3 (Bank vs Card Company)
  const nameLabel = document.getElementById('acctModalNameLabel');
  const nameInput = document.getElementById('acctModalNameInput');
  const noWrap = document.getElementById('acctModalNoWrap');
  const instCardArea = document.getElementById('acctInstCardArea');
  const prodTagArea = document.getElementById('acctProductTagArea');
  const cardProdArea = document.getElementById('acctCardProdArea');
  const lv3OptsArea = document.getElementById('acctLevel3OptsArea');
  const cardSvcArea = document.getElementById('acctCardSvcArea');
  const captionEl = document.getElementById('acctModalListCaption');

  noWrap.style.display = 'none';
  instCardArea.style.display = 'none';
  prodTagArea.style.display = 'none';
  cardProdArea.style.display = 'none';
  lv3OptsArea.style.display = 'none';
  cardSvcArea.style.display = 'none';

  if (level === 1) {
    nameLabel.textContent = '금융사명';
    nameInput.placeholder = '예: 신한투자증권, 국민은행, 신한카드';
    instCardArea.style.display = '';
    captionEl.textContent = '금융사를 누르면 하위 상품으로 이동합니다. (▲▼로 순서 변경)';
  } else if (level === 2 && !isCardMode) {
    nameLabel.textContent = `'${inst.name}' 상품명`;
    nameInput.placeholder = '예: 중개형 ISA, 정기예금, 직장인 신용대출';
    prodTagArea.style.display = '';
    captionEl.textContent = '상품을 누르면 하위 계좌 및 수수료 설정으로 이동합니다.';
    updateAcctProdTagPreviewAndChips();
  } else if (level === 2 && isCardMode) {
    nameLabel.textContent = `'${inst.name}' 카드 상품명`;
    nameInput.placeholder = '예: 신한 Mr.Life, 삼성 iD ON, 현대 ZERO';
    cardProdArea.style.display = 'flex';
    captionEl.textContent = `카드사 통합한도 ${fmtNum(inst.creditLimit || 0)}원 · 카드 상품을 누르면 혜택(할인/적립) 서비스 설정으로 이동합니다.`;
    renderAcctCardTierLimitsEditor();
    renderAcctCardPerfExclPicker();
    syncCheckCardLinkedAccountRowUI();
  } else if (level === 3 && !isCardMode) {
    nameLabel.textContent = `'${prod.name}' 계좌명`;
    nameInput.placeholder = '예: 중개형 ISA, 급여통장, 신용대출 계좌';
    noWrap.style.display = '';
    lv3OptsArea.style.display = '';
    setAcctTaxCreditToggleUI(acctIncludeTaxCreditToggle, isPensionLikeContext(prod, prodCls));
    const curEditAcc = acctModalEditingId && prod && Array.isArray(prod.accounts)
      ? prod.accounts.find(a => a.id === acctModalEditingId)
      : null;
    const curIsaVal = (document.getElementById('acctIsaTypeVal') && document.getElementById('acctIsaTypeVal').value) || 'general';
    setAcctIsaTypeUI(curIsaVal, isIsaLikeContext(prod, nameInput.value, curEditAcc));
    setAcctReceivableToggleUI(acctIsReceivableToggle, !acctIsSecToggle);
    document.getElementById('acctTaxLimitWrap').style.display = (prodCls && prodCls.isPension) ? '' : 'none';
    captionEl.textContent = prodCls
      ? `상위 상품 자동분류: [${prodCls.sectionLabel}] ${prodCls.catName}${prodCls.subName ? ` › ${prodCls.subName}` : ''}`
      : '계좌를 등록·수정·삭제 및 순서 변경할 수 있습니다.';
  } else {
    // Level 3 for Card Company: 혜택(할인/적립) 서비스 카테고리 설정
    nameLabel.textContent = `'${prod.name}' 혜택 서비스 카테고리명`;
    nameInput.placeholder = '예: 월납요금(공과금), TIME할인(통합), 생활적립';
    cardSvcArea.style.display = 'flex';
    captionEl.textContent = '지출 카테고리에서 선택한 항목에 할인·적립 혜택이 자동 연동됩니다.';
    setAcctSvcTierDiffUI(acctSvcUseTierDiff);
    refreshAcctSvcLabels();
    renderAcctExpCatPicker();
  }

  // Build item list for current level
  const listEl = document.getElementById('acctModalList');
  let items = [];
  if (level === 1) items = state.accountHierarchy || [];
  else if (level === 2) items = (inst && inst.products) || [];
  else if (level === 3 && !isCardMode) items = (prod && prod.accounts) || [];
  else items = (prod && prod.benefitCategories) || [];

  document.getElementById('acctModalListCount').textContent = `총 ${items.length}개`;

  if (!items.length) {
    listEl.innerHTML = `<div class="cat-empty-hint">등록된 ${levelNames[level]} 항목이 없습니다.<br/>위 입력칸에서 새 ${levelNames[level]}를 등록해 보세요.</div>`;
    return;
  }

  listEl.innerHTML = items.map((item, idx) => {
    const isEditing = acctModalEditingId === item.id;
    const ordBtns = `
      <span class="mgr-ord-group">
        <button type="button" class="mgr-ord-btn" data-acct-move="-1" data-acct-idx="${idx}" ${idx === 0 ? 'disabled' : ''} title="위로 이동">▲</button>
        <button type="button" class="mgr-ord-btn" data-acct-move="1" data-acct-idx="${idx}" ${idx === items.length - 1 ? 'disabled' : ''} title="아래로 이동">▼</button>
      </span>
    `;

    if (level === 1) {
      const prodCnt = (item.products || []).length;
      const preview = (item.products || []).slice(0, 4).map(p => p.name).join(', ');
      if (item.isCardCompany) {
        const limTxt = Number(item.creditLimit) > 0 ? `한도 ${fmtNum(item.creditLimit)}원` : '한도 미설정';
        return `
          <div class="cat-mgr-item clickable ${isEditing ? 'editing-row' : ''}" data-adrill-id="${item.id}">
            <div class="cat-mgr-main">
              <div class="cat-mgr-name-row">
                <span class="cat-mgr-name">${escapeHtml(item.name)}</span>
                <span class="auto-class-pill card">카드사 · ${limTxt}</span>
                <span class="cat-mgr-count">카드 ${prodCnt}</span>
              </div>
              <div class="cat-mgr-sub">${preview || '등록된 카드 상품 없음'}</div>
            </div>
            <div class="cat-mgr-actions">
              ${ordBtns}
              <button type="button" class="btn-copy" data-acct-edit="${item.id}">수정</button>
              <button type="button" class="btn-danger" data-acct-del="${item.id}">삭제</button>
              <span class="cat-drill-arrow">▸</span>
            </div>
          </div>
        `;
      }
      const accCnt = (item.products || []).reduce((s, p) => s + ((p.accounts || []).length), 0);
      return `
        <div class="cat-mgr-item clickable ${isEditing ? 'editing-row' : ''}" data-adrill-id="${item.id}">
          <div class="cat-mgr-main">
            <div class="cat-mgr-name-row">
              <span class="cat-mgr-name">${escapeHtml(item.name)}</span>
              <span class="cat-mgr-count">상품 ${prodCnt} · 계좌 ${accCnt}</span>
            </div>
            <div class="cat-mgr-sub">${preview || '등록된 상품 없음'}</div>
          </div>
          <div class="cat-mgr-actions">
            ${ordBtns}
            <button type="button" class="btn-copy" data-acct-edit="${item.id}">수정</button>
            <button type="button" class="btn-danger" data-acct-del="${item.id}">삭제</button>
            <span class="cat-drill-arrow">▸</span>
          </div>
        </div>
      `;
    }

    if (level === 2 && !isCardMode) {
      const accCnt = (item.accounts || []).length;
      const tags = normalizeHashtags(item.hashtags);
      const cls = resolveProductClassification(tags);
      const clsBadge = cls
        ? `<span class="auto-class-pill ${cls.section}">${cls.sectionLabel} · ${cls.catName}${cls.subName ? ` › ${cls.subName}` : ''}</span>`
        : `<span class="cat-mgr-count">미분류</span>`;
      const tagsHtml = tags.map(t => `<span class="inline-htag">${t}</span>`).join(' ');
      return `
        <div class="cat-mgr-item clickable ${isEditing ? 'editing-row' : ''}" data-adrill-id="${item.id}">
          <div class="cat-mgr-main">
            <div class="cat-mgr-name-row">
              <span class="cat-mgr-name">${escapeHtml(item.name)}</span>
              <span class="cat-mgr-count">계좌 ${accCnt}</span>
              ${clsBadge}
            </div>
            <div class="cat-mgr-sub" style="display:flex; gap:4px; flex-wrap:wrap; align-items:center; margin-top:2px;">
              ${tagsHtml || '해시태그 미지정'}
            </div>
          </div>
          <div class="cat-mgr-actions">
            ${ordBtns}
            <button type="button" class="btn-copy" data-acct-edit="${item.id}">수정</button>
            <button type="button" class="btn-danger" data-acct-del="${item.id}">삭제</button>
            <span class="cat-drill-arrow">▸</span>
          </div>
        </div>
      `;
    }

    if (level === 2 && isCardMode) {
      const svcCnt = (item.benefitCategories || []).length;
      const cType = item.cardType === '체크카드' ? '체크카드' : '신용카드';
      const isPointCard = item.benefitType === 'point';
      const isCurBillCard = item.perfBasis === 'cur_bill';
      const perfBasisPrefix = isCurBillCard ? '금월회수' : '전월실적';
      const perfTxt = (item.perfTiers || []).length
        ? `${perfBasisPrefix} ${(item.perfTiers || []).map(t => {
            const aStr = t.amount === 0 ? '0원' : `${Math.round(t.amount / 10000)}만`;
            return Number(t.totalLimit) > 0 ? `${aStr}(한도${fmtCompact(t.totalLimit)})` : aStr;
          }).join(' / ')}`
        : `무실적 카드${Number(item.noPerfTotalLimit) > 0 ? ` (통합 ${fmtCompact(item.noPerfTotalLimit)})` : ''}`;
      const svcPreview = (item.benefitCategories || []).slice(0, 3).map(s => s.name).join(', ');
      return `
        <div class="cat-mgr-item clickable ${isEditing ? 'editing-row' : ''}" data-adrill-id="${item.id}">
          <div class="cat-mgr-main">
            <div class="cat-mgr-name-row">
              <span class="cat-mgr-name">${escapeHtml(item.name)}</span>
              <span class="auto-class-pill ${cType === '신용카드' ? 'card' : 'asset'}">${cType}</span>
              <span class="auto-class-pill ${isPointCard ? 'point' : 'card'}">${isPointCard ? '적립형' : '할인형'}</span>
              ${(isCurBillCard && (item.perfTiers || []).length) ? `<span class="auto-class-pill sec">금월회수 기준</span>` : ''}
              ${item.isOnnuriCard ? `<span class="auto-class-pill sec">🎫 온누리(${item.onnuriVoucherItem || '상품권'})</span>` : ''}
              <span class="cat-mgr-count">서비스 ${svcCnt}</span>
              ${(() => {
                const recOn = typeof isCardIncludedInRecommend === 'function'
                  ? isCardIncludedInRecommend(item, inst.name, cType)
                  : (item.excludeFromRecommend !== true);
                return `<button type="button" class="card-rec-pill-btn ${recOn ? 'on' : 'off'}" data-acct-toggle-rec="${item.id}" title="클릭하여 지출 입력 카드 추천 포함/제외 전환">${recOn ? '★ 추천' : '추천제외'}</button>`;
              })()}
            </div>
            <div class="cat-mgr-sub">${perfTxt}${svcPreview ? ` · ${svcPreview}` : ' · 혜택서비스 미등록'}</div>
            ${(Array.isArray(item.perfExcludedCats) && item.perfExcludedCats.length) ? `<div class="cat-mgr-sub" style="color:var(--col-debt); margin-top:1px;">실적제외(${item.perfExcludedCats.length}): ${item.perfExcludedCats.slice(0, 5).join(', ')}${item.perfExcludedCats.length > 5 ? ` 외 ${item.perfExcludedCats.length - 5}` : ''}</div>` : ''}
          </div>
          <div class="cat-mgr-actions">
            ${ordBtns}
            <button type="button" class="btn-copy" data-acct-edit="${item.id}">수정</button>
            <button type="button" class="btn-danger" data-acct-del="${item.id}">삭제</button>
            <span class="cat-drill-arrow">▸</span>
          </div>
        </div>
      `;
    }

    if (level === 3 && !isCardMode) {
      const isSec = !!item.isSecurities || !!(prodCls && prodCls.isSecurities);
      const secBadges = isSec
        ? `<span class="auto-class-pill ${item.isForeign ? 'pen' : 'sec'}">${item.isForeign ? '해외/USD' : '증권'} · 수수료 ${Number(item.feeRate || 0)}% / 세금 ${Number(item.sellTaxRate || 0)}%</span>`
        : '';
      const recBadge = item.isReceivable
        ? `<span class="auto-class-pill receivable">미수금 · 유동성제외</span>`
        : '';
      const showTaxFlag = isPensionLikeContext(prod, prodCls) || item.includeTaxCredit === false;
      const taxCreditBadge = showTaxFlag
        ? (item.includeTaxCredit === false
          ? `<span class="auto-class-pill missed">세액공제 한도 제외</span>`
          : `<span class="auto-class-pill asset">세액공제 한도 포함</span>`)
        : '';
      const isaBadge = isIsaLikeContext(prod, item.name, item)
        ? (item.isaType === 'seomin'
          ? `<span class="auto-class-pill asset">ISA 서민형 · 400만</span>`
          : `<span class="auto-class-pill sec">ISA 일반형 · 200만</span>`)
        : '';
      const limitInfo = Number(item.taxLimit) > 0 ? ` · 세액공제 한도 ${fmtCompact(Number(item.taxLimit))}` : '';
      const noInfo = item.accountNo ? `계좌번호 ${escapeHtml(item.accountNo)}` : '계좌번호 미입력';
      return `
        <div class="cat-mgr-item ${isEditing ? 'editing-row' : ''}">
          <div class="cat-mgr-main">
            <div class="cat-mgr-name-row">
              <span class="cat-mgr-name">${escapeHtml(item.name)}</span>
              ${recBadge}
              ${isaBadge}
              ${taxCreditBadge}
              ${secBadges}
            </div>
            <div class="cat-mgr-sub">${noInfo}${limitInfo}</div>
          </div>
          <div class="cat-mgr-actions">
            ${ordBtns}
            <button type="button" class="btn-copy" data-acct-edit="${item.id}">수정</button>
            <button type="button" class="btn-danger" data-acct-del="${item.id}">삭제</button>
          </div>
        </div>
      `;
    }

    // Level 3 for Card Company: 혜택(할인/적립) 서비스 카테고리 항목
    const isPointSvc = item.benefitType === 'point';
    const bWord = isPointSvc ? '적립' : '할인';
    const isFixedSvc = item.calcMode === 'fixed';
    let limStr = Number(item.limit) > 0 ? `월 한도 ${fmtNum(item.limit)}원` : '한도 무제한';
    let valStr = isFixedSvc
      ? (Number(item.fixedAmount) > 0 ? `정액 ${fmtNum(item.fixedAmount)}원` : '')
      : (Number(item.discountRate) > 0 ? `${bWord}율 ${Number(item.discountRate)}%` : '');
    if (item.useTierDiff && Array.isArray(item.tierRules) && item.tierRules.length) {
      const ruleSummaries = item.tierRules.map(r => {
        const lTxt = Number(r.limit) > 0 ? fmtCompact(r.limit) : '무제한';
        const vTxt = isFixedSvc ? `${fmtNum(r.fixedAmount || 0)}원` : `${Number(r.rate || 0)}%`;
        return `${r.step}단:${lTxt}/${vTxt}`;
      }).join(' · ');
      limStr = `구간차등`;
      valStr = ruleSummaries;
    }
    const tLimits = (item.targetLimits && typeof item.targetLimits === 'object') ? item.targetLimits : {};
    const tDailyCounts = (item.targetDailyCounts && typeof item.targetDailyCounts === 'object') ? item.targetDailyCounts : {};
    const tMonthlyCounts = (item.targetMonthlyCounts && typeof item.targetMonthlyCounts === 'object') ? item.targetMonthlyCounts : {};
    const chipColor = isPointSvc ? 'var(--col-purple)' : 'var(--col-expense)';
    const targetChips = (item.expenseTargets || []).map(t => {
      const cap = Number(tLimits[t]) || 0;
      const dCnt = Number(tDailyCounts[t]) || 0;
      const mCnt = Number(tMonthlyCounts[t]) || 0;
      const meta = [];
      if (cap > 0) meta.push(`1회 ${fmtNum(cap)}원`);
      if (dCnt > 0) meta.push(`일 ${dCnt}회`);
      if (mCnt > 0) meta.push(`월 ${mCnt}회`);
      else if (cap > 0 && dCnt === 0) meta.push('여러번');
      return `<span class="inline-htag" style="color:${chipColor};">${t}${meta.length ? ` (${meta.join(' · ')})` : ''}</span>`;
    }).join(' ');
    return `
      <div class="cat-mgr-item ${isEditing ? 'editing-row' : ''}">
        <div class="cat-mgr-main">
          <div class="cat-mgr-name-row">
            <span class="cat-mgr-name">${escapeHtml(item.name)}</span>
            <span class="auto-class-pill ${isPointSvc ? 'point' : 'card'}">${bWord} · ${limStr}${valStr ? ` · ${valStr}` : ''}</span>
          </div>
          <div class="cat-mgr-sub" style="display:flex; gap:4px; flex-wrap:wrap; align-items:center; margin-top:2px;">
            ${targetChips || '<span class="inline-htag" style="color:var(--col-teal);">전가맹점 기본 적용 (전체)</span>'}
          </div>
        </div>
        <div class="cat-mgr-actions">
          ${ordBtns}
          <button type="button" class="btn-copy" data-acct-edit="${item.id}">수정</button>
          <button type="button" class="btn-danger" data-acct-del="${item.id}">삭제</button>
        </div>
      </div>
    `;
  }).join('');

  // Reorder handler (▲ / ▼) across ALL levels
  listEl.querySelectorAll('[data-acct-move]').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      const idx = Number(btn.dataset.acctIdx);
      const dir = Number(btn.dataset.acctMove);
      if (moveArrayItem(items, idx, idx + dir)) {
        syncAccountRegistryToApp(state);
        saveState();
        renderAll();
        renderAccountSettingsModal();
      }
    });
  });

  // Drill-down handler
  listEl.querySelectorAll('[data-adrill-id]').forEach(row => {
    row.addEventListener('click', () => {
      const id = row.dataset.adrillId;
      if (level === 1) {
        acctModalInstId = id;
        acctModalProdId = null;
        resetAcctModalEditState();
        renderAccountSettingsModal();
      } else if (level === 2) {
        acctModalProdId = id;
        resetAcctModalEditState();
        renderAccountSettingsModal();
      }
    });
  });

  // 1-click Card Recommend Include/Exclude toggle handler (v36.84)
  listEl.querySelectorAll('[data-acct-toggle-rec]').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      const id = btn.dataset.acctToggleRec;
      const target = items.find(x => x.id === id);
      if (!target || !inst) return;
      const curOn = typeof isCardIncludedInRecommend === 'function'
        ? isCardIncludedInRecommend(target, inst.name, target.cardType || '신용카드')
        : (target.excludeFromRecommend !== true);
      target.excludeFromRecommend = curOn;
      syncAccountRegistryToApp(state);
      saveState();
      renderAll();
      renderAccountSettingsModal();
      showToast(`'${target.name}' 카드가 지출 추천에서 ${curOn ? '제외' : '포함'}되었습니다.`);
    });
  });

  // Edit handler
  listEl.querySelectorAll('[data-acct-edit]').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      const id = btn.dataset.acctEdit;
      const target = items.find(x => x.id === id);
      if (!target) return;

      acctModalEditingId = id;
      document.getElementById('acctModalEditBanner').style.display = 'flex';
      document.getElementById('acctModalEditBannerText').textContent = `'${target.name}' (${levelNames[level]}) 수정 중`;
      document.getElementById('acctModalCancelEditBtn').style.display = '';
      document.getElementById('acctModalSubmitBtn').textContent = '수정 저장';
      document.getElementById('acctModalNameInput').value = target.name || '';

      if (level === 1) {
        setAcctCardCoToggleUI(!!target.isCardCompany);
        setCommaVal('acctCardLimitInput', Number(target.creditLimit) > 0 ? target.creditLimit : '', false);
      } else if (level === 2 && !isCardMode) {
        document.getElementById('acctProdTagsInput').value = normalizeHashtags(target.hashtags).join(' ');
        updateAcctProdTagPreviewAndChips();
      } else if (level === 2 && isCardMode) {
        document.getElementById('acctCardTypeSelect').value = target.cardType === '체크카드' ? '체크카드' : '신용카드';
        acctCardLinkedBank = target.linkedBank || '';
        acctCardLinkedAccount = target.linkedAccount || '';
        setAcctCardBenefitTypeUI(target.benefitType === 'point' ? 'point' : 'discount');
        setAcctCardPerfBasisUI(target.perfBasis === 'cur_bill' ? 'cur_bill' : 'prev_perf');
        const curRecOn = typeof isCardIncludedInRecommend === 'function'
          ? isCardIncludedInRecommend(target, inst.name, target.cardType || '신용카드')
          : (target.excludeFromRecommend !== true);
        setAcctCardRecUI(curRecOn ? 'include' : 'exclude');
        setAcctCardOnnuriUI(!!target.isOnnuriCard, target.onnuriVoucherGroup || '', target.onnuriVoucherItem || '');
        acctCardTierLimitsMap = {};
        (target.perfTiers || []).forEach(t => {
          if (Number(t.totalLimit) > 0) acctCardTierLimitsMap[Number(t.amount) || 0] = Number(t.totalLimit);
        });
        acctCardNoPerfTotalLimit = Number(target.noPerfTotalLimit) || 0;
        document.getElementById('acctCardPerfInput').value = formatPerfTiersForInput(target.perfTiers);
        acctCardPerfExcludedCats = new Set(Array.isArray(target.perfExcludedCats) ? target.perfExcludedCats : []);
        acctCardPerfExclPickerOpen = acctCardPerfExcludedCats.size > 0;
      } else if (level === 3 && !isCardMode) {
        document.getElementById('acctModalNoInput').value = target.accountNo || '';
        setAcctTaxCreditToggleUI(target.includeTaxCredit !== false, isPensionLikeContext(prod, prodCls) || target.includeTaxCredit === false);
        setAcctIsaTypeUI(target.isaType === 'seomin' ? 'seomin' : 'general', isIsaLikeContext(prod, target.name, target));
        const isSec = !!target.isSecurities || !!(prodCls && prodCls.isSecurities);
        setAcctSecToggleUI(isSec);
        setAcctForeignToggleUI(!!target.isForeign);
        setAcctReceivableToggleUI(!isSec && !!target.isReceivable, !isSec);
        document.getElementById('acctFeeRateInput').value = Number(target.feeRate || 0);
        document.getElementById('acctSellTaxRateInput').value = Number(target.sellTaxRate || 0);
        setCommaVal('acctTaxLimitInput', Number(target.taxLimit) > 0 ? target.taxLimit : '', false);
        document.getElementById('acctTaxLimitWrap').style.display = ((prodCls && prodCls.isPension) || Number(target.taxLimit) > 0) ? '' : 'none';
      } else {
        // Level 3 Card Benefit Service
        setAcctSvcBenefitTypeUI(target.benefitType === 'point' ? 'point' : 'discount');
        setAcctSvcCalcModeUI(target.calcMode === 'fixed' ? 'fixed' : 'rate');
        setCommaVal('acctSvcLimitInput', Number(target.limit) > 0 ? target.limit : '', false);
        document.getElementById('acctSvcRateInput').value = Number(target.discountRate || 0) || '';
        setCommaVal('acctSvcFixedAmtInput', Number(target.fixedAmount) > 0 ? target.fixedAmount : '', false);
        acctSvcTierRulesMap = {};
        (target.tierRules || []).forEach(r => {
          acctSvcTierRulesMap[Number(r.step)] = {
            limit: Number(r.limit) || 0,
            rate: Number(r.rate) || 0,
            fixedAmount: Number(r.fixedAmount) || 0
          };
        });
        setAcctSvcTierDiffUI(!!target.useTierDiff);
        acctSvcSelectedExpCats = new Set(Array.isArray(target.expenseTargets) ? target.expenseTargets : []);
        acctSvcTargetLimits = (target.targetLimits && typeof target.targetLimits === 'object') ? JSON.parse(JSON.stringify(target.targetLimits)) : {};
        acctSvcTargetDailyCounts = (target.targetDailyCounts && typeof target.targetDailyCounts === 'object') ? JSON.parse(JSON.stringify(target.targetDailyCounts)) : {};
        acctSvcTargetMonthlyCounts = (target.targetMonthlyCounts && typeof target.targetMonthlyCounts === 'object') ? JSON.parse(JSON.stringify(target.targetMonthlyCounts)) : {};
        renderAcctExpCatPicker();
      }
      renderAccountSettingsModal();
      document.getElementById('acctModalNameInput').focus();
    });
  });

  // Delete handler
  listEl.querySelectorAll('[data-acct-del]').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      const id = btn.dataset.acctDel;
      const target = items.find(x => x.id === id);
      if (!target) return;
      if (!confirm(`'${target.name}' ${levelNames[level]} 항목을 삭제하시겠습니까?`)) return;

      if (level === 1) {
        state.accountHierarchy = (state.accountHierarchy || []).filter(i => i.id !== id);
      } else if (level === 2 && inst) {
        inst.products = (inst.products || []).filter(p => p.id !== id);
      } else if (level === 3 && prod && !isCardMode) {
        prod.accounts = (prod.accounts || []).filter(a => a.id !== id);
      } else if (level === 3 && prod && isCardMode) {
        prod.benefitCategories = (prod.benefitCategories || []).filter(s => s.id !== id);
      }

      if (acctModalEditingId === id) resetAcctModalEditState();
      syncAccountRegistryToApp(state);
      recomputeAllDerivedLedgers();
      saveState();
      renderAll();
      renderAccountSettingsModal();
      showToast(`'${target.name}' 항목이 삭제되었습니다.`);
    });
  });
}

document.getElementById('acctBackLevelBtn').addEventListener('click', () => {
  const lv = getAcctModalLevel();
  if (lv === 3) acctModalProdId = null;
  else if (lv === 2) acctModalInstId = null;
  resetAcctModalEditState();
  renderAccountSettingsModal();
});

document.getElementById('acctModalCancelEditBtn').addEventListener('click', () => {
  resetAcctModalEditState();
  renderAccountSettingsModal();
});
document.getElementById('acctModalCancelEditTopBtn').addEventListener('click', () => {
  resetAcctModalEditState();
  renderAccountSettingsModal();
});
document.getElementById('acctModalNameInput').addEventListener('input', e => {
  // Auto-suggest 카드사 toggle when creating a new financial institution containing '카드'
  if (getAcctModalLevel() === 1 && !acctModalEditingId) {
    if (e.target.value.includes('카드') && !acctIsCardCoToggle) {
      setAcctCardCoToggleUI(true);
    }
  }
  // v37.41: 계좌명에 'ISA' 입력 시 일반형/서민형 토글 즉시 표시
  if (getAcctModalLevel() === 3) {
    const instCur = getActiveAcctInst();
    const prodCur = getActiveAcctProd();
    if (!(instCur && instCur.isCardCompany)) {
      const editAcc = acctModalEditingId && prodCur && Array.isArray(prodCur.accounts)
        ? prodCur.accounts.find(a => a.id === acctModalEditingId)
        : null;
      const curVal = (document.getElementById('acctIsaTypeVal') && document.getElementById('acctIsaTypeVal').value) || 'general';
      setAcctIsaTypeUI(curVal, isIsaLikeContext(prodCur, e.target.value, editAcc));
    }
  }
});
document.getElementById('acctIsCardCoToggleBtn').addEventListener('click', () => setAcctCardCoToggleUI(!acctIsCardCoToggle));
document.getElementById('acctProdTagsInput').addEventListener('input', updateAcctProdTagPreviewAndChips);
document.getElementById('acctTaxCreditToggleBtn').addEventListener('click', () => setAcctTaxCreditToggleUI(!acctIncludeTaxCreditToggle, true));
document.getElementById('acctIsSecToggleBtn').addEventListener('click', () => setAcctSecToggleUI(!acctIsSecToggle));
document.getElementById('acctIsForeignToggleBtn').addEventListener('click', () => setAcctForeignToggleUI(!acctIsForeignToggle));
const _recToggleBtn10 = document.getElementById('acctIsReceivableToggleBtn');
if (_recToggleBtn10) {
  _recToggleBtn10.addEventListener('click', () => {
    const nextOn = !acctIsReceivableToggle;
    if (nextOn && acctIsSecToggle) setAcctSecToggleUI(false);
    setAcctReceivableToggleUI(nextOn, true);
  });
}
document.querySelectorAll('#acctIsaTypeSeg .svc-seg-btn').forEach(btn => {
  btn.addEventListener('click', () => setAcctIsaTypeUI(btn.dataset.isaType, true));
});
document.querySelectorAll('#acctCardBenefitTypeSeg .svc-seg-btn').forEach(btn => {
  btn.addEventListener('click', () => setAcctCardBenefitTypeUI(btn.dataset.cardBtype));
});
document.querySelectorAll('#acctCardPerfBasisSeg .svc-seg-btn').forEach(btn => {
  btn.addEventListener('click', () => setAcctCardPerfBasisUI(btn.dataset.cardPbasis));
});
document.querySelectorAll('#acctCardRecSeg .svc-seg-btn').forEach(btn => {
  btn.addEventListener('click', () => setAcctCardRecUI(btn.dataset.cardRec));
});
document.querySelectorAll('#acctCardOnnuriSeg .svc-seg-btn').forEach(btn => {
  btn.addEventListener('click', () => setAcctCardOnnuriUI(btn.dataset.cardOnnuri === 'on'));
});
document.querySelectorAll('#acctSvcBenefitTypeSeg .svc-seg-btn').forEach(btn => {
  btn.addEventListener('click', () => setAcctSvcBenefitTypeUI(btn.dataset.svcBtype));
});
document.querySelectorAll('#acctSvcCalcModeSeg .svc-seg-btn').forEach(btn => {
  btn.addEventListener('click', () => setAcctSvcCalcModeUI(btn.dataset.svcCmode));
});
const cardTypeSelEl10 = document.getElementById('acctCardTypeSelect');
if (cardTypeSelEl10) cardTypeSelEl10.addEventListener('change', () => syncCheckCardLinkedAccountRowUI());
document.getElementById('acctCardPerfInput').addEventListener('input', renderAcctCardTierLimitsEditor);
document.getElementById('acctSvcTierDiffToggleBtn').addEventListener('click', () => setAcctSvcTierDiffUI(!acctSvcUseTierDiff));
document.getElementById('acctCardPerfExclToggleBtn').addEventListener('click', () => {
  acctCardPerfExclPickerOpen = !acctCardPerfExclPickerOpen;
  renderAcctCardPerfExclPicker();
});
document.getElementById('acctCardPerfExclPresetBtn').addEventListener('click', () => {
  // Pick preset items that exist in current expense categories (or add directly)
  DEFAULT_PERF_EXCL_PRESET.forEach(nm => acctCardPerfExcludedCats.add(nm));
  acctCardPerfExclPickerOpen = true;
  renderAcctCardPerfExclPicker();
  showToast(`기본 실적제외 ${DEFAULT_PERF_EXCL_PRESET.length}개 항목이 선택되었습니다.`);
});
document.getElementById('acctCardPerfExclClearBtn').addEventListener('click', () => {
  acctCardPerfExcludedCats.clear();
  renderAcctCardPerfExclPicker();
});

document.getElementById('acctModalForm').addEventListener('submit', e => {
  e.preventDefault();
  const name = document.getElementById('acctModalNameInput').value.trim();
  if (!name) { showToast('이름을 입력하세요.'); return; }

  const level = getAcctModalLevel();
  const inst = getActiveAcctInst();
  const prod = getActiveAcctProd();
  const isCardMode = !!(inst && inst.isCardCompany);

  if (level === 1) {
    const list = state.accountHierarchy || [];
    if (list.some(i => i.name === name && i.id !== acctModalEditingId)) {
      showToast('이미 등록된 금융사입니다.'); return;
    }
    const cardLim = acctIsCardCoToggle ? (parseNum(document.getElementById('acctCardLimitInput').value) || 0) : 0;
    if (acctModalEditingId) {
      const target = list.find(i => i.id === acctModalEditingId);
      if (target) {
        const oldName = target.name;
        target.name = name;
        target.isCardCompany = acctIsCardCoToggle;
        target.creditLimit = cardLim;
        if (oldName !== name) {
          (state.secTransactions || []).forEach(t => { if (t.institution === oldName) t.institution = name; });
          (state.incomeTransactions || []).forEach(t => { if (t.bank === oldName) t.bank = name; });
          (state.assetTransactions || []).forEach(t => { if (t.bank === oldName) t.bank = name; });
          (state.debtTransactions || []).forEach(t => { if (t.bank === oldName) t.bank = name; });
          (state.expenseTransactions || []).forEach(t => { if (t.payInst === oldName) t.payInst = name; });
          (state.paymentHierarchy || []).forEach(pi => { if (pi.name === oldName) pi.name = name; });
        }
        showToast(`'${name}' 금융사가 수정되었습니다.`);
      }
    } else {
      list.push({
        id: `fin_${Date.now()}`,
        name,
        isCardCompany: acctIsCardCoToggle,
        creditLimit: cardLim,
        products: []
      });
      showToast(acctIsCardCoToggle ? `'${name}' 카드사(한도 ${fmtNum(cardLim)}원)가 등록되었습니다.` : `'${name}' 금융사가 등록되었습니다.`);
    }
  } else if (level === 2 && inst && !isCardMode) {
    inst.products = inst.products || [];
    if (inst.products.some(p => p.name === name && p.id !== acctModalEditingId)) {
      showToast('이미 같은 이름의 상품이 있습니다.'); return;
    }
    const tags = normalizeHashtags(document.getElementById('acctProdTagsInput').value);
    const cls = resolveProductClassification(tags);

    if (acctModalEditingId) {
      const target = inst.products.find(p => p.id === acctModalEditingId);
      if (target) {
        target.name = name;
        target.hashtags = tags;
        if (cls && cls.isSecurities) {
          (target.accounts || []).forEach(a => { a.isSecurities = true; });
        }
        showToast(`'${name}' 상품이 수정되었습니다.`);
      }
    } else {
      inst.products.push({ id: `fprod_${Date.now()}`, name, hashtags: tags, accounts: [] });
      showToast(cls ? `'${name}' 등록 (${cls.sectionLabel} · ${cls.catName} 자동분류)` : `'${name}' 상품이 등록되었습니다.`);
    }
  } else if (level === 2 && inst && isCardMode) {
    inst.products = inst.products || [];
    if (inst.products.some(p => p.name === name && p.id !== acctModalEditingId)) {
      showToast('이미 같은 이름의 카드 상품이 있습니다.'); return;
    }
    const cardType = document.getElementById('acctCardTypeSelect').value || '신용카드';
    const linkedRaw = cardType === '체크카드' ? ((document.getElementById('acctCardLinkedAcctSel') && document.getElementById('acctCardLinkedAcctSel').value) || '') : '';
    const [linkedBank, linkedAccount] = linkedRaw.includes('|') ? linkedRaw.split('|') : ['', ''];
    const benefitType = document.getElementById('acctCardBenefitTypeVal').value === 'point' ? 'point' : 'discount';
    const perfBasis = document.getElementById('acctCardPerfBasisVal').value === 'cur_bill' ? 'cur_bill' : 'prev_perf';
    const perfTiers = parsePerfTiersInput(document.getElementById('acctCardPerfInput').value, acctCardTierLimitsMap);
    const noPerfTotalLimit = perfTiers.length === 0 ? (Number(acctCardNoPerfTotalLimit) || 0) : 0;
    const perfExcludedCats = [...acctCardPerfExcludedCats];
    const excludeFromRecommend = (document.getElementById('acctCardRecVal') && document.getElementById('acctCardRecVal').value) === 'exclude';
    const isOnnuriCard = (document.getElementById('acctCardOnnuriVal') && document.getElementById('acctCardOnnuriVal').value) === 'on';
    const onnuriRaw = isOnnuriCard ? ((document.getElementById('acctCardOnnuriTargetSel') && document.getElementById('acctCardOnnuriTargetSel').value) || '') : '';
    const [onnuriVoucherGroup, onnuriVoucherItem] = onnuriRaw.includes('|') ? onnuriRaw.split('|') : ['', ''];

    if (acctModalEditingId) {
      const target = inst.products.find(p => p.id === acctModalEditingId);
      if (target) {
        const oldName = target.name;
        target.name = name;
        target.cardType = cardType;
        target.linkedBank = linkedBank || '';
        target.linkedAccount = linkedAccount || '';
        target.benefitType = benefitType;
        target.perfBasis = perfBasis;
        target.perfTiers = perfTiers;
        target.noPerfTotalLimit = noPerfTotalLimit;
        target.perfExcludedCats = perfExcludedCats;
        target.excludeFromRecommend = excludeFromRecommend;
        target.isOnnuriCard = isOnnuriCard;
        target.onnuriVoucherGroup = isOnnuriCard ? onnuriVoucherGroup : '';
        target.onnuriVoucherItem = isOnnuriCard ? onnuriVoucherItem : '';
        if (oldName !== name) {
          (state.expenseTransactions || []).forEach(t => { if (t.payInst === inst.name && t.payProd === oldName) t.payProd = name; });
        }
        showToast(`'${name}' 카드 상품이 수정되었습니다.`);
      }
    } else {
      inst.products.push({
        id: `cprod_${Date.now()}`,
        name,
        cardType,
        linkedBank: linkedBank || '',
        linkedAccount: linkedAccount || '',
        benefitType,
        perfBasis,
        noPerfTotalLimit,
        perfTiers,
        perfExcludedCats,
        excludeFromRecommend,
        isOnnuriCard,
        onnuriVoucherGroup: isOnnuriCard ? onnuriVoucherGroup : '',
        onnuriVoucherItem: isOnnuriCard ? onnuriVoucherItem : '',
        benefitCategories: []
      });
      const basisStr = perfBasis === 'cur_bill' ? '금월회수' : '전월실적';
      showToast(`'${name}' (${cardType} · ${perfTiers.length ? `${basisStr} ${perfTiers.length}구간` : '무실적'}) 카드 상품이 등록되었습니다.`);
    }
  } else if (level === 3 && inst && prod && !isCardMode) {
    prod.accounts = prod.accounts || [];
    if (prod.accounts.some(a => a.name === name && a.id !== acctModalEditingId)) {
      showToast('이미 같은 이름의 계좌가 있습니다.'); return;
    }
    const accountNo = document.getElementById('acctModalNoInput').value.trim();
    const feeRate = acctIsSecToggle ? (Number(document.getElementById('acctFeeRateInput').value) || 0) : 0;
    const sellTaxRate = acctIsSecToggle ? (Number(document.getElementById('acctSellTaxRateInput').value) || 0) : 0;
    const taxLimit = acctIsSecToggle ? (parseNum(document.getElementById('acctTaxLimitInput').value) || 0) : 0;

    const isPenAccount = isPensionLikeContext(prod, resolveProductClassification(prod.hashtags)) || acctIsSecToggle;
    const incTaxCredit = isPenAccount ? acctIncludeTaxCreditToggle : true;
    const rawIsaType = (document.getElementById('acctIsaTypeVal') && document.getElementById('acctIsaTypeVal').value) === 'seomin' ? 'seomin' : 'general';

    if (acctModalEditingId) {
      const target = prod.accounts.find(a => a.id === acctModalEditingId);
      if (target) {
        const oldName = target.name;
        const isIsaCtx = isIsaLikeContext(prod, name, target);
        target.name = name;
        target.accountNo = accountNo;
        target.includeTaxCredit = incTaxCredit;
        target.isSecurities = acctIsSecToggle;
        target.isForeign = acctIsSecToggle && acctIsForeignToggle;
        target.isReceivable = !acctIsSecToggle && acctIsReceivableToggle;
        target.feeRate = feeRate;
        target.sellTaxRate = sellTaxRate;
        target.taxLimit = taxLimit;
        target.isaType = isIsaCtx ? rawIsaType : '';
        if (oldName !== name) {
          (state.secTransactions || []).forEach(t => { if (t.institution === inst.name && t.account === oldName) t.account = name; });
          (state.incomeTransactions || []).forEach(t => { if (t.bank === inst.name && t.account === oldName) t.account = name; });
          (state.assetTransactions || []).forEach(t => { if (t.bank === inst.name && t.account === oldName) t.account = name; });
          (state.debtTransactions || []).forEach(t => { if (t.bank === inst.name && t.account === oldName) t.account = name; });
        }
        showToast(`'${name}' 계좌가 수정되었습니다.`);
      }
    } else {
      prod.accounts.push({
        id: `facct_${Date.now()}`,
        name,
        accountNo,
        includeTaxCredit: incTaxCredit,
        isSecurities: acctIsSecToggle,
        isForeign: acctIsSecToggle && acctIsForeignToggle,
        isReceivable: !acctIsSecToggle && acctIsReceivableToggle,
        feeRate,
        sellTaxRate,
        taxLimit,
        taxType: taxLimit > 0 ? `세액공제 한도 ${fmtCompact(taxLimit)}` : '',
        isaType: isIsaLikeContext(prod, name, null) ? rawIsaType : '',
        baseCash: 0,
        baseYtdDeposit: 0
      });
      showToast(`'${name}' 계좌가 등록되었습니다.`);
    }
  } else if (level === 3 && inst && prod && isCardMode) {
    prod.benefitCategories = prod.benefitCategories || [];
    if (prod.benefitCategories.some(s => s.name === name && s.id !== acctModalEditingId)) {
      showToast('이미 같은 이름의 할인 서비스가 있습니다.'); return;
    }
    const svcBType = document.getElementById('acctSvcBenefitTypeVal').value === 'point' ? 'point' : 'discount';
    const svcCMode = document.getElementById('acctSvcCalcModeVal').value === 'fixed' ? 'fixed' : 'rate';
    const prodTiers = Array.isArray(prod.perfTiers) ? prod.perfTiers : [];
    const useTierDiff = acctSvcUseTierDiff && prodTiers.length > 0;
    const tierRules = useTierDiff
      ? prodTiers.map(t => {
          const r = acctSvcTierRulesMap[t.step] || {};
          return {
            step: t.step,
            minAmount: Number(t.amount) || 0,
            limit: Number(r.limit) || 0,
            rate: svcCMode === 'rate' ? (Number(r.rate) || 0) : 0,
            fixedAmount: svcCMode === 'fixed' ? (Number(r.fixedAmount) || 0) : 0
          };
        })
      : [];
    const svcLimit = useTierDiff ? (tierRules[0] ? tierRules[0].limit : 0) : (parseNum(document.getElementById('acctSvcLimitInput').value) || 0);
    const svcRate = useTierDiff ? (tierRules[0] ? tierRules[0].rate : 0) : (svcCMode === 'rate' ? (Number(document.getElementById('acctSvcRateInput').value) || 0) : 0);
    const svcFixedAmt = useTierDiff ? (tierRules[0] ? tierRules[0].fixedAmount : 0) : (svcCMode === 'fixed' ? (parseNum(document.getElementById('acctSvcFixedAmtInput').value) || 0) : 0);
    const expTargets = [...acctSvcSelectedExpCats];
    const cleanTargetLimits = {};
    const cleanTargetDailyCounts = {};
    const cleanTargetMonthlyCounts = {};
    expTargets.forEach(nm => {
      const cap = Number(acctSvcTargetLimits[nm]) || 0;
      if (cap > 0) cleanTargetLimits[nm] = cap;
      const dCnt = Number(acctSvcTargetDailyCounts[nm]) || 0;
      if (dCnt > 0) cleanTargetDailyCounts[nm] = dCnt;
      const mCnt = Number(acctSvcTargetMonthlyCounts[nm]) || 0;
      if (mCnt > 0) cleanTargetMonthlyCounts[nm] = mCnt;
    });
    const bWord = svcBType === 'point' ? '적립' : '할인';

    if (acctModalEditingId) {
      const target = prod.benefitCategories.find(s => s.id === acctModalEditingId);
      if (target) {
        target.name = name;
        target.benefitType = svcBType;
        target.calcMode = svcCMode;
        target.limit = svcLimit;
        target.discountRate = svcRate;
        target.fixedAmount = svcFixedAmt;
        target.useTierDiff = useTierDiff;
        target.tierRules = tierRules;
        target.expenseTargets = expTargets;
        target.targetLimits = cleanTargetLimits;
        target.targetDailyCounts = cleanTargetDailyCounts;
        target.targetMonthlyCounts = cleanTargetMonthlyCounts;
        showToast(`'${name}' ${bWord} 서비스가 수정되었습니다.`);
      }
    } else {
      prod.benefitCategories.push({
        id: `svc_${Date.now()}`,
        name,
        benefitType: svcBType,
        calcMode: svcCMode,
        limit: svcLimit,
        discountRate: svcRate,
        fixedAmount: svcFixedAmt,
        useTierDiff,
        tierRules,
        expenseTargets: expTargets,
        targetLimits: cleanTargetLimits,
        targetDailyCounts: cleanTargetDailyCounts,
        targetMonthlyCounts: cleanTargetMonthlyCounts
      });
      showToast(`'${name}' ${bWord} 서비스가 등록되었습니다.`);
    }
  }

  syncAccountRegistryToApp(state);
  if (isCardMode && inst && typeof recomputeCurBillCardBenefits === 'function') {
    const curYMKey = ymKey(state.currentYear, state.currentMonth);
    (inst.products || []).forEach(cp => {
      if (cp.perfBasis === 'cur_bill') {
        recomputeCurBillCardBenefits(cp.cardType === '체크카드' ? '체크카드' : '신용카드', inst.name, cp.name, curYMKey);
      }
    });
  }
  recomputeAllDerivedLedgers();
  saveState();
  resetAcctModalEditState();
  renderAll();
  renderAccountSettingsModal();
});


function buildCheckCardLinkedAccountOptionsHtml(selBank = '', selAcct = '') {
  const curVal = (selBank && selAcct) ? `${selBank}|${selAcct}` : '';
  const list = [];
  const seen = new Set();
  const addOpt = (bank, acct, tag) => {
    const b = String(bank || '').trim();
    const a = String(acct || '').trim();
    if (!b || !a) return;
    const v = `${b}|${a}`;
    if (seen.has(v)) return;
    seen.add(v);
    list.push({ v, label: `${b} · ${a}${tag ? ` [${tag}]` : ''}` });
  };
  if (typeof getRegisteredLiquidAccounts === 'function') {
    getRegisteredLiquidAccounts(true).forEach(a => {
      if (a.isSecurities && !/CMA/i.test(`${a.bank}|${a.account}`)) return;
      addOpt(a.bank, a.account, a.isSecurities ? 'CMA' : '입출금');
    });
  }
  (state.accountHierarchy || []).forEach(inst => {
    if (!inst || inst.isCardCompany) return;
    (inst.methods || []).forEach(m => {
      (m.products || []).forEach(p => {
        (p.accounts || []).forEach(acc => addOpt(inst.name, acc.name, /CMA/i.test(acc.name) ? 'CMA' : '입출금'));
      });
    });
  });
  return `<option value="">연결 계좌 미지정 (자동 매칭)</option>` + list.map(o =>
    `<option value="${o.v.replace(/"/g, '&quot;')}"${o.v === curVal ? ' selected' : ''}>${escapeHtml(o.label)}</option>`
  ).join('');
}

function syncCheckCardLinkedAccountRowUI() {
  const cTypeEl = document.getElementById('acctCardTypeSelect');
  const rowEl = document.getElementById('acctCardLinkedAcctRow');
  const selEl = document.getElementById('acctCardLinkedAcctSel');
  if (!rowEl) return;
  const isCheck = cTypeEl && cTypeEl.value === '체크카드';
  rowEl.style.display = isCheck ? 'flex' : 'none';
  if (isCheck && selEl) {
    selEl.innerHTML = buildCheckCardLinkedAccountOptionsHtml(acctCardLinkedBank, acctCardLinkedAccount);
  }
}

(function initCheckCardLinkedAcctRowHook() {
  if (typeof renderAccountSettingsModal !== 'function' || window._chkCardLinkedRowHooked) return;
  window._chkCardLinkedRowHooked = true;
  const _orig = renderAccountSettingsModal;
  renderAccountSettingsModal = function() {
    const res = _orig.apply(this, arguments);
    const area = document.getElementById('acctCardProdArea');
    if (area && !document.getElementById('acctCardLinkedAcctRow')) {
      const row = document.createElement('div');
      row.id = 'acctCardLinkedAcctRow';
      row.style.cssText = 'display:none; align-items:center; gap:8px; flex-wrap:wrap; padding:7px 9px; border-radius:8px; background:var(--surface-2); border:1px solid var(--border); font-size:11.5px;';
      row.innerHTML = `
        <strong style="color:var(--col-teal); white-space:nowrap;">💳 연결 출금계좌(입출금·CMA)</strong>
        <select id="acctCardLinkedAcctSel" style="flex:1; min-width:180px; padding:4px 7px; border:1px solid var(--border); border-radius:6px; background:var(--surface); color:var(--text); font-size:11.5px;"></select>
        <span style="font-size:10.5px; color:var(--text-muted);">결제 즉시 잔고 차감 &amp; 현금흐름 실지출 반영</span>
      `;
      area.parentNode.insertBefore(row, area.nextSibling);
      const sel = row.querySelector('#acctCardLinkedAcctSel');
      if (sel) {
        sel.addEventListener('change', () => {
          const v = sel.value || '';
          const [b, a] = v.includes('|') ? v.split('|') : ['', ''];
          acctCardLinkedBank = b || '';
          acctCardLinkedAccount = a || '';
        });
      }
    }
    syncCheckCardLinkedAccountRowUI();
    return res;
  };
})();
