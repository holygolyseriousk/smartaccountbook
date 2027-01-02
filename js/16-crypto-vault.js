/* js/16-crypto-vault.js — 2단 키(DEK/KEK) + 비상 복구키 백업 암호화 엔진 (Web Crypto API · AES-256-GCM · PBKDF2-SHA-256 · gzip · 클라우드 E2EE 확장 호환) (v37.46) */

const CRYPTO_VAULT_STORAGE_KEY = 'smartview_crypto_vault_v1';
const CRYPTO_ENC_PREF_KEY = 'smartview_crypto_enc_pref_v1';
const CRYPTO_PBKDF2_PW_ITER = 310000;
const CRYPTO_PBKDF2_RK_ITER = 100000;
const CRYPTO_RK_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; // Crockford Base32 (O/I/L 제외)
const CRYPTO_RK_BODY_LEN = 28; // 28 * 5 = 140 bits entropy

let _vaultSessionDek = null;     // CryptoKey (AES-GCM-256, extractable: false, in-memory only)
let _vaultSessionVaultId = '';   // vaultId bound to _vaultSessionDek

function isCryptoVaultSupported() {
  return !!(typeof window !== 'undefined'
    && window.crypto
    && window.crypto.subtle
    && typeof window.crypto.getRandomValues === 'function'
    && typeof TextEncoder !== 'undefined'
    && typeof TextDecoder !== 'undefined');
}

function cryptoBytesToBase64(bytes) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < arr.length; i += chunk) {
    bin += String.fromCharCode.apply(null, arr.subarray(i, i + chunk));
  }
  return btoa(bin);
}

function cryptoBase64ToBytes(b64) {
  const clean = String(b64 || '').replace(/\s+/g, '');
  const bin = atob(clean);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function cryptoRandomBytes(len) {
  const buf = new Uint8Array(len);
  window.crypto.getRandomValues(buf);
  return buf;
}

function cryptoRandomHex(lenBytes) {
  const b = cryptoRandomBytes(lenBytes);
  return Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
}

function formatRecoveryKeyFromBody(body28) {
  const parts = [];
  for (let i = 0; i < body28.length; i += 4) {
    parts.push(body28.slice(i, i + 4));
  }
  return `SVRK-${parts.join('-')}`;
}

function generateRecoveryKeyString() {
  const rnd = cryptoRandomBytes(CRYPTO_RK_BODY_LEN);
  let body = '';
  for (let i = 0; i < CRYPTO_RK_BODY_LEN; i++) {
    body += CRYPTO_RK_ALPHABET[rnd[i] & 31];
  }
  const full = formatRecoveryKeyFromBody(body);
  const hint = `SVRK-${body.slice(0, 4)}-••••-${body.slice(-4)}`;
  return { recoveryKey: full, hint };
}

function normalizeRecoveryKey(raw) {
  let s = String(raw || '').trim().toUpperCase();
  if (!s) return '';
  s = s.replace(/[\s_-]+/g, '');
  if (s.startsWith('SVRK')) s = s.slice(4);
  s = s.replace(/O/g, '0').replace(/[IL]/g, '1');
  if (s.length !== CRYPTO_RK_BODY_LEN) return '';
  for (let i = 0; i < s.length; i++) {
    if (CRYPTO_RK_ALPHABET.indexOf(s[i]) < 0) return '';
  }
  return formatRecoveryKeyFromBody(s);
}

function loadVaultKeyring() {
  try {
    const raw = localStorage.getItem(CRYPTO_VAULT_STORAGE_KEY);
    if (!raw) return null;
    const obj = JSON.parse(raw);
    if (!obj || typeof obj !== 'object' || !obj.vaultId || !obj.slots || !obj.slots.password) return null;
    return obj;
  } catch (e) {
    return null;
  }
}

function saveVaultKeyring(keyring) {
  if (!keyring || typeof keyring !== 'object') return false;
  try {
    localStorage.setItem(CRYPTO_VAULT_STORAGE_KEY, JSON.stringify(keyring));
    return true;
  } catch (e) {
    return false;
  }
}

function clearVaultKeyring() {
  _vaultSessionDek = null;
  _vaultSessionVaultId = '';
  try {
    localStorage.removeItem(CRYPTO_VAULT_STORAGE_KEY);
    localStorage.removeItem(CRYPTO_ENC_PREF_KEY);
  } catch (e) {}
}

function getEncryptExportPref() {
  const kr = loadVaultKeyring();
  if (!kr) return false;
  try {
    const v = localStorage.getItem(CRYPTO_ENC_PREF_KEY);
    if (v === '0' || v === 'false') return false;
    return true;
  } catch (e) {
    return true;
  }
}

function setEncryptExportPref(enabled) {
  try {
    localStorage.setItem(CRYPTO_ENC_PREF_KEY, enabled ? '1' : '0');
  } catch (e) {}
}

function isVaultUnlocked() {
  const kr = loadVaultKeyring();
  return !!(kr && _vaultSessionDek && _vaultSessionVaultId === kr.vaultId);
}

function lockVaultSession() {
  _vaultSessionDek = null;
  _vaultSessionVaultId = '';
}

async function cryptoDeriveKek(secretStr, saltBytes, iterations) {
  const enc = new TextEncoder();
  const baseKey = await window.crypto.subtle.importKey(
    'raw',
    enc.encode(String(secretStr)),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return window.crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: saltBytes,
      iterations: Number(iterations) || CRYPTO_PBKDF2_PW_ITER,
      hash: 'SHA-256'
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

async function cryptoWrapRawDek(rawDekBytes, secretStr, vaultId, slotName, iterations) {
  const salt = cryptoRandomBytes(16);
  const iv = cryptoRandomBytes(12);
  const kek = await cryptoDeriveKek(secretStr, salt, iterations);
  const aad = new TextEncoder().encode(`v2|${vaultId}|slot:${slotName}`);
  const wrappedBuf = await window.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: aad },
    kek,
    rawDekBytes
  );
  return {
    iter: iterations,
    salt: cryptoBytesToBase64(salt),
    iv: cryptoBytesToBase64(iv),
    wrappedDek: cryptoBytesToBase64(new Uint8Array(wrappedBuf))
  };
}

async function cryptoUnwrapRawDek(slotObj, secretStr, vaultId, slotName, fallbackIter = CRYPTO_PBKDF2_PW_ITER) {
  if (!slotObj || !slotObj.salt || !slotObj.iv || !slotObj.wrappedDek) {
    throw new Error('키 슬롯 정보가 올바르지 않습니다.');
  }
  const salt = cryptoBase64ToBytes(slotObj.salt);
  const iv = cryptoBase64ToBytes(slotObj.iv);
  const wrapped = cryptoBase64ToBytes(slotObj.wrappedDek);
  const iter = Number(slotObj.iter) || fallbackIter;
  const kek = await cryptoDeriveKek(secretStr, salt, iter);
  const aad = new TextEncoder().encode(`v2|${vaultId}|slot:${slotName}`);
  const plainBuf = await window.crypto.subtle.decrypt(
    { name: 'AES-GCM', iv, additionalData: aad },
    kek,
    wrapped
  );
  const rawDek = new Uint8Array(plainBuf);
  if (rawDek.length !== 32) {
    rawDek.fill(0);
    throw new Error('데이터 키(DEK) 길이가 올바르지 않습니다.');
  }
  return rawDek;
}

async function cryptoImportSessionDek(rawDekBytes) {
  return window.crypto.subtle.importKey(
    'raw',
    rawDekBytes,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

async function cryptoCompressUtf8(text) {
  const rawBytes = new TextEncoder().encode(String(text));
  if (typeof CompressionStream === 'function') {
    try {
      const cs = new CompressionStream('gzip');
      const writer = cs.writable.getWriter();
      const writePromise = writer.write(rawBytes).then(() => writer.close());
      const respPromise = new Response(cs.readable).arrayBuffer();
      const [, ab] = await Promise.all([writePromise, respPromise]);
      return { bytes: new Uint8Array(ab), compression: 'gzip' };
    } catch (e) {
      // Fallback to uncompressed UTF-8
    }
  }
  return { bytes: rawBytes, compression: 'none' };
}

async function cryptoDecompressToUtf8(bytes, compression) {
  if (compression === 'gzip') {
    if (typeof DecompressionStream !== 'function') {
      throw new Error('이 브라우저는 gzip 압축 해제를 지원하지 않습니다. 최신 브라우저에서 복구해 주세요.');
    }
    const ds = new DecompressionStream('gzip');
    const writer = ds.writable.getWriter();
    const writePromise = writer.write(bytes).then(() => writer.close());
    const respPromise = new Response(ds.readable).arrayBuffer();
    const [, ab] = await Promise.all([writePromise, respPromise]);
    return new TextDecoder().decode(new Uint8Array(ab));
  }
  return new TextDecoder().decode(bytes);
}

async function setupNewCryptoVault(password) {
  if (!isCryptoVaultSupported()) {
    throw new Error('이 환경(비보안 HTTP/file://)에서는 Web Crypto 암호화를 사용할 수 없습니다.');
  }
  const pw = String(password || '');
  if (pw.length < 8) {
    throw new Error('비밀번호는 8자 이상으로 입력하세요.');
  }
  const vaultId = `vlt_${Date.now().toString(36)}_${cryptoRandomHex(4)}`;
  const rawDek = cryptoRandomBytes(32);
  const { recoveryKey, hint } = generateRecoveryKeyString();
  const nowIso = new Date().toISOString();

  try {
    const pwSlot = await cryptoWrapRawDek(rawDek, pw, vaultId, 'password', CRYPTO_PBKDF2_PW_ITER);
    const rkSlot = await cryptoWrapRawDek(rawDek, recoveryKey, vaultId, 'recovery', CRYPTO_PBKDF2_RK_ITER);
    rkSlot.hint = hint;

    const keyring = {
      version: 2,
      vaultId,
      createdAt: nowIso,
      updatedAt: nowIso,
      kdf: { alg: 'PBKDF2', hash: 'SHA-256' },
      slots: {
        password: pwSlot,
        recovery: rkSlot
      }
    };
    const dekKey = await cryptoImportSessionDek(rawDek);
    saveVaultKeyring(keyring);
    setEncryptExportPref(true);
    _vaultSessionDek = dekKey;
    _vaultSessionVaultId = vaultId;
    return { keyring, recoveryKey, hint };
  } finally {
    rawDek.fill(0);
  }
}

async function unlockCryptoVaultSession(secret, mode = 'password') {
  if (!isCryptoVaultSupported()) {
    throw new Error('이 환경에서는 Web Crypto 암호화를 사용할 수 없습니다.');
  }
  const kr = loadVaultKeyring();
  if (!kr || !kr.slots) {
    throw new Error('설정된 암호화 금고가 없습니다.');
  }
  const slotName = mode === 'recovery' ? 'recovery' : 'password';
  const slotObj = kr.slots[slotName];
  if (!slotObj) {
    throw new Error(slotName === 'recovery' ? '복구키 슬롯이 없습니다.' : '비밀번호 슬롯이 없습니다.');
  }
  let normalizedSecret = String(secret || '');
  if (slotName === 'recovery') {
    normalizedSecret = normalizeRecoveryKey(normalizedSecret);
    if (!normalizedSecret) {
      throw new Error('복구키 형식이 올바르지 않습니다. (예: SVRK-XXXX-XXXX-...)');
    }
  } else if (!normalizedSecret) {
    throw new Error('비밀번호를 입력하세요.');
  }

  let rawDek = null;
  try {
    const defIter = slotName === 'recovery' ? CRYPTO_PBKDF2_RK_ITER : CRYPTO_PBKDF2_PW_ITER;
    rawDek = await cryptoUnwrapRawDek(slotObj, normalizedSecret, kr.vaultId, slotName, defIter);
    _vaultSessionDek = await cryptoImportSessionDek(rawDek);
    _vaultSessionVaultId = kr.vaultId;
    return { ok: true, vaultId: kr.vaultId, mode: slotName };
  } catch (e) {
    throw new Error(slotName === 'recovery'
      ? '복구키가 일치하지 않습니다. 철자(28자리)를 다시 확인하세요.'
      : '비밀번호가 일치하지 않습니다.');
  } finally {
    if (rawDek) rawDek.fill(0);
  }
}

async function changeCryptoVaultPassword(currentSecret, currentMode, newPassword) {
  if (!isCryptoVaultSupported()) throw new Error('Web Crypto를 사용할 수 없습니다.');
  const kr = loadVaultKeyring();
  if (!kr || !kr.slots) throw new Error('설정된 암호화 금고가 없습니다.');
  const newPw = String(newPassword || '');
  if (newPw.length < 8) throw new Error('새 비밀번호는 8자 이상으로 입력하세요.');

  const slotName = currentMode === 'recovery' ? 'recovery' : 'password';
  const slotObj = kr.slots[slotName];
  let secretUse = String(currentSecret || '');
  if (slotName === 'recovery') {
    secretUse = normalizeRecoveryKey(secretUse);
    if (!secretUse) throw new Error('복구키 형식이 올바르지 않습니다.');
  } else if (!secretUse) {
    throw new Error('현재 비밀번호를 입력하세요.');
  }

  let rawDek = null;
  try {
    const defIter = slotName === 'recovery' ? CRYPTO_PBKDF2_RK_ITER : CRYPTO_PBKDF2_PW_ITER;
    try {
      rawDek = await cryptoUnwrapRawDek(slotObj, secretUse, kr.vaultId, slotName, defIter);
    } catch (e) {
      throw new Error(slotName === 'recovery' ? '현재 복구키가 일치하지 않습니다.' : '현재 비밀번호가 일치하지 않습니다.');
    }
    const nextPwSlot = await cryptoWrapRawDek(rawDek, newPw, kr.vaultId, 'password', CRYPTO_PBKDF2_PW_ITER);
    kr.slots.password = nextPwSlot;
    kr.updatedAt = new Date().toISOString();
    saveVaultKeyring(kr);
    _vaultSessionDek = await cryptoImportSessionDek(rawDek);
    _vaultSessionVaultId = kr.vaultId;
    return { ok: true, vaultId: kr.vaultId };
  } finally {
    if (rawDek) rawDek.fill(0);
  }
}

async function regenerateCryptoRecoveryKey(currentPassword) {
  if (!isCryptoVaultSupported()) throw new Error('Web Crypto를 사용할 수 없습니다.');
  const kr = loadVaultKeyring();
  if (!kr || !kr.slots || !kr.slots.password) throw new Error('설정된 암호화 금고가 없습니다.');
  const pw = String(currentPassword || '');
  if (!pw) throw new Error('현재 비밀번호를 입력하세요.');

  let rawDek = null;
  try {
    try {
      rawDek = await cryptoUnwrapRawDek(kr.slots.password, pw, kr.vaultId, 'password', CRYPTO_PBKDF2_PW_ITER);
    } catch (e) {
      throw new Error('현재 비밀번호가 일치하지 않습니다.');
    }
    const { recoveryKey, hint } = generateRecoveryKeyString();
    const nextRkSlot = await cryptoWrapRawDek(rawDek, recoveryKey, kr.vaultId, 'recovery', CRYPTO_PBKDF2_RK_ITER);
    nextRkSlot.hint = hint;
    kr.slots.recovery = nextRkSlot;
    kr.updatedAt = new Date().toISOString();
    saveVaultKeyring(kr);
    _vaultSessionDek = await cryptoImportSessionDek(rawDek);
    _vaultSessionVaultId = kr.vaultId;
    return { ok: true, recoveryKey, hint };
  } finally {
    if (rawDek) rawDek.fill(0);
  }
}

function isEncryptedBackupEnvelope(parsed) {
  return !!(parsed && typeof parsed === 'object'
    && parsed.type === 'smartview_encrypted_v2'
    && parsed.vaultId
    && parsed.slots
    && parsed.cipher
    && parsed.cipher.iv
    && typeof parsed.payload === 'string'
    && parsed.payload.length > 0);
}

async function encryptBackupPayloadWithVault(payloadObj, metaPreview = {}) {
  if (!isCryptoVaultSupported()) {
    throw new Error('Web Crypto를 지원하지 않는 환경입니다.');
  }
  const kr = loadVaultKeyring();
  if (!kr || !isVaultUnlocked()) {
    throw new Error('VAULT_LOCKED');
  }
  const backupType = (payloadObj && payloadObj.type) || 'smartview_full_v1';
  const appVersion = (payloadObj && payloadObj.appVersion) || 'v38.20.1';
  const exportedAt = (payloadObj && payloadObj.exportedAt) || new Date().toISOString();

  const jsonStr = JSON.stringify(payloadObj);
  const { bytes: dataBytes, compression } = await cryptoCompressUtf8(jsonStr);
  const iv = cryptoRandomBytes(12);
  const aad = new TextEncoder().encode(`v2|${kr.vaultId}|${backupType}|${compression}`);
  const cipherBuf = await window.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: aad },
    _vaultSessionDek,
    dataBytes
  );

  return {
    type: 'smartview_encrypted_v2',
    schemaVersion: 2,
    appVersion,
    backupType,
    exportedAt,
    vaultId: kr.vaultId,
    metaPreview: metaPreview || {},
    compression,
    kdf: kr.kdf || { alg: 'PBKDF2', hash: 'SHA-256' },
    slots: JSON.parse(JSON.stringify(kr.slots)),
    cipher: {
      alg: 'AES-256-GCM',
      iv: cryptoBytesToBase64(iv)
    },
    payload: cryptoBytesToBase64(new Uint8Array(cipherBuf))
  };
}

async function decryptBackupEnvelope(envelope, secret, mode = 'password') {
  if (!isCryptoVaultSupported()) {
    throw new Error('이 환경에서는 암호화 백업을 복호화할 수 없습니다. (HTTPS 또는 localhost 필요)');
  }
  if (!isEncryptedBackupEnvelope(envelope)) {
    throw new Error('올바른 암호화 백업 파일 형식이 아닙니다.');
  }
  const slotName = mode === 'recovery' ? 'recovery' : 'password';
  const slotObj = envelope.slots && envelope.slots[slotName];
  if (!slotObj) {
    throw new Error(slotName === 'recovery' ? '이 파일에는 복구키 슬롯이 포함되어 있지 않습니다.' : '이 파일에는 비밀번호 슬롯이 포함되어 있지 않습니다.');
  }

  let secretUse = String(secret || '');
  if (slotName === 'recovery') {
    secretUse = normalizeRecoveryKey(secretUse);
    if (!secretUse) {
      throw new Error('복구키 형식이 올바르지 않습니다. (예: SVRK-XXXX-XXXX-...)');
    }
  } else if (!secretUse) {
    throw new Error('비밀번호를 입력하세요.');
  }

  const defIter = slotName === 'recovery' ? CRYPTO_PBKDF2_RK_ITER : CRYPTO_PBKDF2_PW_ITER;
  let rawDek = null;
  try {
    try {
      rawDek = await cryptoUnwrapRawDek(slotObj, secretUse, envelope.vaultId, slotName, defIter);
    } catch (e) {
      throw new Error(slotName === 'recovery'
        ? '복구키가 일치하지 않습니다. 복구키를 다시 확인해 주세요.'
        : '비밀번호가 일치하지 않습니다. 비밀번호가 기억나지 않으면 [복구키로 풀기]를 사용하세요.');
    }

    const dekKey = await cryptoImportSessionDek(rawDek);
    const iv = cryptoBase64ToBytes(envelope.cipher.iv);
    const cipherBytes = cryptoBase64ToBytes(envelope.payload);
    const comp = envelope.compression || 'none';
    const bType = envelope.backupType || 'smartview_full_v1';
    const aad = new TextEncoder().encode(`v2|${envelope.vaultId}|${bType}|${comp}`);

    let plainBytes;
    try {
      const plainBuf = await window.crypto.subtle.decrypt(
        { name: 'AES-GCM', iv, additionalData: aad },
        dekKey,
        cipherBytes
      );
      plainBytes = new Uint8Array(plainBuf);
    } catch (e) {
      throw new Error('백업 파일 무결성 검증에 실패했습니다. 파일이 손상되었거나 변조되었습니다.');
    }

    const jsonText = await cryptoDecompressToUtf8(plainBytes, comp);
    const parsedInner = JSON.parse(jsonText);
    return {
      payload: parsedInner,
      dekKey,
      vaultKeyringCandidate: {
        version: 2,
        vaultId: envelope.vaultId,
        createdAt: envelope.exportedAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        kdf: envelope.kdf || { alg: 'PBKDF2', hash: 'SHA-256' },
        slots: JSON.parse(JSON.stringify(envelope.slots))
      }
    };
  } finally {
    if (rawDek) rawDek.fill(0);
  }
}

function adoptVaultKeyringAndSession(keyringCandidate, dekKey) {
  if (!keyringCandidate || !keyringCandidate.vaultId || !dekKey) return false;
  saveVaultKeyring(keyringCandidate);
  setEncryptExportPref(true);
  _vaultSessionDek = dekKey;
  _vaultSessionVaultId = keyringCandidate.vaultId;
  return true;
}

function buildRecoveryKeyDocumentText(recoveryKey, keyring) {
  const dt = new Date().toLocaleString('ko-KR');
  const vid = (keyring && keyring.vaultId) || '-';
  return [
    '============================================================',
    '  가계자산관리앱 (SmartAccountBook) 비상 복구키 보관 문서',
    '============================================================',
    '',
    `발급 일시 : ${dt}`,
    `금고 ID   : ${vid}`,
    `암호화 방식: 2단 키 래핑 (DEK AES-256-GCM + KEK PBKDF2-SHA-256)`,
    '',
    '▶ 비상 복구키 (Recovery Key):',
    `   ${recoveryKey}`,
    '',
    '------------------------------------------------------------',
    '[보관 안내]',
    '1. 백업 비밀번호를 잊어버렸을 때 위 복구키로 암호화 백업을',
    '   복호화하거나 새 비밀번호로 재설정할 수 있습니다.',
    '2. 이 파일은 암호화 백업 파일과 별도의 안전한 장소(비밀번호',
    '   관리자, 개인 오프라인 메모 등)에 보관하세요.',
    '3. 이 파일 자체에는 금융 거래 내역이나 비밀번호가 들어있지 않습니다.',
    '4. 복구키를 재발급하면 이전에 발급된 복구키는 새 백업에서',
    '   사용되지 않으나, 과거 백업 파일 복구에는 해당 시점의 복구키가',
    '   필요합니다.',
    '============================================================',
    ''
  ].join('\n');
}

function copyTextWithFallback(text) {
  const str = String(text || '');
  try {
    const ta = document.createElement('textarea');
    ta.value = str;
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    ta.style.top = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
  } catch (e) {}
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    navigator.clipboard.writeText(str).catch(() => {});
  }
}
