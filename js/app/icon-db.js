/* ==========================================================================
   IndexedDB 图标资产库（零依赖）
   数据库：ws_icon_store_v1 · ObjectStore：icons（主键 key）
   记录：{ key, dataUrl, updatedAt, source: 'custom' | 'cache' }
   受限环境（隐私模式/无 IndexedDB）自动降级为内存 Map，保证页面不崩溃。
   ========================================================================== */

import { logEvent } from '../shared/diagnostics.js';

const DB_NAME = 'ws_icon_store_v1';
const DB_VERSION = 1;
const STORE_NAME = 'icons';

let dbPromise = null;
let fallbackMap = null;

let fallbackLogged = false;
function getFallbackMap() {
  if (!fallbackMap) fallbackMap = new Map();
  if (!fallbackLogged) {
    fallbackLogged = true;
    logEvent('degrade', 'IndexedDB 图标库不可用，已降级为内存 Map', { level: 'warn' });
  }
  return fallbackMap;
}

function normalizeRecord(entry) {
  if (!entry || typeof entry !== 'object') return null;
  const key = typeof entry.key === 'string' ? entry.key.trim() : '';
  const dataUrl = typeof entry.dataUrl === 'string' ? entry.dataUrl : '';
  if (!key || !dataUrl) return null;
  return {
    key,
    dataUrl,
    updatedAt: typeof entry.updatedAt === 'number' ? entry.updatedAt : Date.now(),
    source: entry.source === 'cache' ? 'cache' : 'custom'
  };
}

function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined' || !indexedDB) {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    let req;
    try {
      req = indexedDB.open(DB_NAME, DB_VERSION);
    } catch (err) {
      reject(err);
      return;
    }
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB open failed'));
    req.onblocked = () => reject(new Error('IndexedDB blocked'));
  }).catch(err => {
    dbPromise = null;
    throw err;
  });
  return dbPromise;
}

function runTx(mode, executor) {
  return openDb().then(db => new Promise((resolve, reject) => {
    let tx;
    try {
      tx = db.transaction(STORE_NAME, mode);
    } catch (err) {
      reject(err);
      return;
    }
    const store = tx.objectStore(STORE_NAME);
    let request;
    try {
      request = executor(store);
    } catch (err) {
      reject(err);
      return;
    }
    tx.oncomplete = () => {
      resolve(request && typeof request === 'object' && 'result' in request ? request.result : request);
    };
    tx.onerror = () => reject(tx.error || new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted'));
  }));
}

export async function getIcon(key) {
  if (!key) return null;
  const k = String(key);
  try {
    const rec = await runTx('readonly', store => store.get(k));
    return rec || null;
  } catch {
    return getFallbackMap().get(k) || null;
  }
}

export async function putIcon(key, dataUrl, source = 'custom', updatedAt = Date.now()) {
  const record = normalizeRecord({ key, dataUrl, source, updatedAt });
  if (!record) return false;
  try {
    await runTx('readwrite', store => store.put(record));
    return true;
  } catch {
    getFallbackMap().set(record.key, record);
    return false;
  }
}

export async function deleteIcon(key) {
  if (!key) return false;
  const k = String(key);
  try {
    await runTx('readwrite', store => store.delete(k));
    return true;
  } catch {
    return getFallbackMap().delete(k);
  }
}

export async function getAllIcons(source) {
  let list = [];
  try {
    const res = await runTx('readonly', store => store.getAll());
    list = Array.isArray(res) ? res : [];
  } catch {
    list = Array.from(getFallbackMap().values());
  }
  return source ? list.filter(r => r && r.source === source) : list;
}

export async function bulkPutIcons(entries) {
  const list = (Array.isArray(entries) ? entries : []).map(normalizeRecord).filter(Boolean);
  if (list.length === 0) return 0;
  try {
    await runTx('readwrite', store => {
      list.forEach(record => store.put(record));
      return null;
    });
    return list.length;
  } catch {
    const fb = getFallbackMap();
    list.forEach(record => fb.set(record.key, record));
    return list.length;
  }
}

/** 仅用于测试：重置内存降级缓存与连接缓存 */
export function __resetIconDbForTests() {
  fallbackMap = new Map();
  dbPromise = null;
  fallbackLogged = false;
}
