/* ==========================================================================
   双层渐进式超清图标引擎（支持 48×48 WebP 压缩、单站刷新与冗余字典剥离）
   ========================================================================== */

import {
  BROKEN_BASE64_HOSTS,
  KEYS,
  MAX_SYNC_ICON_LENGTH,
  OFFICIAL_BRAND_SVGS
} from '../shared/constants.js';
import {
  escapeHtml,
  extractDomain,
  getOriginAndPath,
  isPrivateOrLocalUrl,
  normalizeUrl,
  sanitizeImageSrc
} from '../shared/url-utils.js';
import { fetchWithTimeout } from '../shared/net.js';
import {
  hdUpgradedCache,
  iconBustMap,
  offlineIconMapByHost,
  offlineIconMapByUrl,
  state
} from './state.js';
import { saveCoreState, writeStoreInternal } from './storage.js';
import { showToast } from './ui-utils.js';
import { bulkPutIcons, deleteIcon, getAllIcons, getIcon, putIcon } from './icon-db.js';

const OFFICIAL_BRAND_ENTRIES = Object.entries(OFFICIAL_BRAND_SVGS);
const OFFICIAL_BRAND_MAP = new Map(OFFICIAL_BRAND_ENTRIES.map(([host, svg]) => [host.toLowerCase(), svg]));
const ICON_LOCALIZE_CONCURRENCY = 4;
let offlineIconScriptPromise = null;
/** 有上限的 LRU 内存图标缓存：key -> dataUrl（按当前视图按需从 IndexedDB 载入） */
export const ICON_CACHE_LIMIT = 200;
const FAILED_REMOTE_ICON_TTL_MS = 24 * 60 * 60 * 1000;
const FAILED_REMOTE_ICON_MAX = 500;
const failedRemoteIconHosts = new Map();
const iconDataCache = new Map();
const iconLoadInflight = new Map();

/** 构造 Chrome MV3 原生本地 favicon 地址（网页降级环境返回空串） */
export function buildChromeFaviconUrl(pageUrl, size = 32) {
  if (!pageUrl) return '';
  try {
    if (typeof chrome !== 'undefined' && chrome.runtime?.getURL) {
      return chrome.runtime.getURL(`/_favicon/?pageUrl=${encodeURIComponent(pageUrl)}&size=${size}`);
    }
  } catch {}
  return '';
}

/** 远程图标负缓存：host 的第三方图标全部探测失败后 24 小时内不再重复请求 */
export function isRemoteIconHostFailed(host) {
  const key = String(host || '').toLowerCase();
  if (!key) return false;
  const expiresAt = failedRemoteIconHosts.get(key);
  if (!expiresAt) return false;
  if (Date.now() >= expiresAt) {
    failedRemoteIconHosts.delete(key);
    return false;
  }
  return true;
}

export function markRemoteIconHostFailed(host) {
  const key = String(host || '').toLowerCase();
  if (!key) return;
  hdUpgradedCache.delete(key);
  if (failedRemoteIconHosts.has(key)) failedRemoteIconHosts.delete(key);
  failedRemoteIconHosts.set(key, Date.now() + FAILED_REMOTE_ICON_TTL_MS);
  while (failedRemoteIconHosts.size > FAILED_REMOTE_ICON_MAX) {
    const oldestKey = failedRemoteIconHosts.keys().next().value;
    failedRemoteIconHosts.delete(oldestKey);
  }
}

export function clearRemoteIconHostFailure(host) {
  const key = String(host || '').toLowerCase();
  if (key) failedRemoteIconHosts.delete(key);
}

function cacheGet(key) {
  if (!key || !iconDataCache.has(key)) return '';
  const value = iconDataCache.get(key);
  iconDataCache.delete(key);
  iconDataCache.set(key, value);
  return value;
}

function cacheSet(key, dataUrl) {
  if (!key || !dataUrl) return;
  if (iconDataCache.has(key)) iconDataCache.delete(key);
  iconDataCache.set(key, dataUrl);
  while (iconDataCache.size > ICON_CACHE_LIMIT) {
    const oldestKey = iconDataCache.keys().next().value;
    iconDataCache.delete(oldestKey);
  }
}

/** 仅清空内存缓存；图标改为渲染时按需从 IndexedDB 读取（不再启动全量载入） */
export async function initIconCache() {
  iconDataCache.clear();
  iconLoadInflight.clear();
  return iconDataCache.size;
}

export function getIconCacheSize() {
  return iconDataCache.size;
}

export function getIconDataByKey(key) {
  return key ? cacheGet(key) : '';
}

export function getIconDataMap() {
  const out = {};
  iconDataCache.forEach((dataUrl, key) => { out[key] = dataUrl; });
  return out;
}

export function setIconCacheEntry(key, dataUrl) {
  cacheSet(key, dataUrl);
}

/** 仅在导出备份 / 云同步等需要全量资产的场景从 IndexedDB 读取全部图标 */
export async function getAllIconDataMap() {
  const all = await getAllIcons();
  const out = {};
  all.forEach(rec => {
    if (rec && rec.key && rec.dataUrl) out[rec.key] = rec.dataUrl;
  });
  return out;
}

/** 按需加载单个图标（IndexedDB → LRU 缓存），同一 key 并发请求合并 */
export async function ensureIconLoaded(key) {
  if (!key) return '';
  const cached = cacheGet(key);
  if (cached) return cached;
  if (iconLoadInflight.has(key)) return iconLoadInflight.get(key);
  const task = getIcon(key)
    .then(rec => {
      const url = rec && rec.dataUrl ? sanitizeImageSrc(rec.dataUrl) : '';
      if (url) cacheSet(key, url);
      return url;
    })
    .catch(() => '')
    .finally(() => iconLoadInflight.delete(key));
  iconLoadInflight.set(key, task);
  return task;
}

/** 按书签子集批量按需加载图标（并发受限），加载完成后刷新对应卡片 */
export async function preloadIconsForBookmarks(bookmarks, { concurrency = 6 } = {}) {
  if (!Array.isArray(bookmarks) || bookmarks.length === 0) return 0;
  const queue = [];
  const seen = new Set();
  bookmarks.forEach(bm => {
    if (!bm || !bm.id || !bm.iconKey || seen.has(bm.iconKey)) return;
    if (cacheGet(bm.iconKey)) return;
    seen.add(bm.iconKey);
    queue.push({ id: bm.id, key: bm.iconKey });
  });
  if (queue.length === 0) return 0;
  let loaded = 0;
  let cursor = 0;
  const worker = async () => {
    while (cursor < queue.length) {
      const item = queue[cursor++];
      const url = await ensureIconLoaded(item.key);
      if (url) {
        loaded++;
        updateCardIconDom(item.id);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, worker));
  return loaded;
}

/** 按当前渲染视图中的书签 ID 批量按需加载图标（兼容旧调用） */
export async function preloadIconsForBookmarkIds(ids, opts = {}) {
  if (!Array.isArray(ids) || ids.length === 0) return 0;
  const bmMap = new Map(state.bookmarks.map(b => [b.id, b]));
  return preloadIconsForBookmarks(ids.map(id => bmMap.get(id)).filter(Boolean), opts);
}

/** 首屏预热：仅加载当前空间前 limit 条带 iconKey 的书签图标，短超时绝不阻塞首屏渲染 */
export async function preloadFirstScreenIcons({ limit = 18, timeoutMs = 60 } = {}) {
  const max = Math.max(1, Math.min(20, Number(limit) || 18));
  const pool = state.currentSpace === 'home'
    ? [...state.bookmarks.filter(b => b.pinned), ...state.bookmarks.filter(b => !b.pinned)]
    : state.bookmarks.filter(b => b.space === state.currentSpace);
  const ids = [];
  for (const bm of pool) {
    if (!bm || !bm.iconKey) continue;
    ids.push(bm.id);
    if (ids.length >= max) break;
  }
  if (ids.length === 0) return 0;
  const task = preloadIconsForBookmarkIds(ids, { concurrency: 6 });
  if (!(timeoutMs > 0)) return task;
  return Promise.race([
    task,
    new Promise(resolve => setTimeout(() => resolve(0), timeoutMs))
  ]);
}

export function getBookmarkIconData(bm) {
  if (!bm) return '';
  const direct = sanitizeImageSrc(bm.customIcon);
  if (direct) return direct;
  if (bm.iconKey) return sanitizeImageSrc(cacheGet(bm.iconKey) || '');
  return '';
}

/** 将 base64 图标写入 IndexedDB，书签对象只保留轻量 iconKey */
export async function setBookmarkCustomIconData(bm, dataUrl, source = 'custom') {
  if (!bm || !bm.id) return '';
  const safe = sanitizeImageSrc(dataUrl);
  if (!safe) return '';
  const key = bm.iconKey || `custom:${bm.id}`;
  cacheSet(key, safe);
  await putIcon(key, safe, source, Date.now());
  bm.iconKey = key;
  bm.iconUpdatedAt = Date.now();
  delete bm.customIcon;
  return key;
}

export async function clearBookmarkCustomIconData(bm) {
  if (!bm) return;
  if (bm.iconKey) {
    iconDataCache.delete(bm.iconKey);
    await deleteIcon(bm.iconKey);
  }
  delete bm.iconKey;
  delete bm.iconUpdatedAt;
  delete bm.customIcon;
}

/** 一次性迁移：把旧数据中内嵌的 data:image customIcon 搬入 IndexedDB，替换为 iconKey */
export async function migrateLegacyIconsToDb(bookmarks) {
  if (!Array.isArray(bookmarks) || bookmarks.length === 0) return 0;
  const entries = [];
  let migrated = 0;
  const nowTs = Date.now();
  bookmarks.forEach(bm => {
    if (!bm || typeof bm !== 'object') return;
    const raw = typeof bm.customIcon === 'string' ? bm.customIcon.trim() : '';
    if (!raw.startsWith('data:image')) return;
    const safe = sanitizeImageSrc(raw);
    if (!safe) {
      delete bm.customIcon;
      return;
    }
    const key = bm.iconKey || `custom:${bm.id}`;
    entries.push({ key, dataUrl: safe, source: 'custom', updatedAt: nowTs });
    cacheSet(key, safe);
    bm.iconKey = key;
    bm.iconUpdatedAt = nowTs;
    delete bm.customIcon;
    migrated++;
  });
  if (entries.length > 0) await bulkPutIcons(entries);
  return migrated;
}

/**
 * 按需异步加载 242KB 的离线图标字典（js/bookmarks-data.js），避免首屏 HTML 解析阻塞。
 * 若页面已提前加载过（window.DEFAULT_BOOKMARKS 存在）则直接建索引。
 */
export function loadOfflineIconDictionary() {
  if (Array.isArray(window.DEFAULT_BOOKMARKS)) {
    buildOfflineIconMaps();
    return Promise.resolve(true);
  }
  if (offlineIconScriptPromise) return offlineIconScriptPromise;
  offlineIconScriptPromise = new Promise(resolve => {
    const script = document.createElement('script');
    script.src = 'js/bookmarks-data.js';
    script.async = true;
    script.onload = () => {
      buildOfflineIconMaps();
      resolve(true);
    };
    script.onerror = () => {
      offlineIconScriptPromise = null;
      resolve(false);
    };
    (document.head || document.documentElement).appendChild(script);
  });
  return offlineIconScriptPromise;
}

export function buildOfflineIconMaps() {
  if (!Array.isArray(window.DEFAULT_BOOKMARKS)) return;
  window.DEFAULT_BOOKMARKS.forEach(item => {
    if (item.icon && item.icon.startsWith('data:image')) {
      const h = (item.host || extractDomain(item.url)).toLowerCase();
      if (BROKEN_BASE64_HOSTS.has(h)) return;
      if (item.url) {
        offlineIconMapByUrl.set(normalizeUrl(item.url), item.icon);
        const cleanPath = getOriginAndPath(item.url);
        if (cleanPath) offlineIconMapByUrl.set(cleanPath, item.icon);
      }
      if (h && !(h === 'github.com' && item.id === 'bm_4')) {
        if (!offlineIconMapByHost.has(h)) offlineIconMapByHost.set(h, item.icon);
        const rootH = h.replace(/^www\./, '');
        if (!offlineIconMapByHost.has(rootH)) offlineIconMapByHost.set(rootH, item.icon);
      }
    }
  });
  if (offlineIconMapByHost.has('www.unrealengine.com')) {
    offlineIconMapByHost.set('www.fab.com', offlineIconMapByHost.get('www.unrealengine.com'));
    offlineIconMapByHost.set('fab.com', offlineIconMapByHost.get('www.unrealengine.com'));
  }
}

export function findOfflineBase64(url) {
  if (!url) return '';
  const norm = normalizeUrl(url);
  const pathKey = getOriginAndPath(url);
  const h = extractDomain(url).toLowerCase();
  const rootH = h.replace(/^www\./, '');
  return offlineIconMapByUrl.get(norm) ||
    offlineIconMapByUrl.get(pathKey) ||
    offlineIconMapByHost.get(h) ||
    offlineIconMapByHost.get(rootH) ||
    '';
}

export function stripRedundantDictionaryIcons(persistIfChanged = false) {
  let changed = false;
  state.bookmarks.forEach(bm => {
    if (!bm.icon) return;
    const dictIcon = findOfflineBase64(bm.url);
    if (dictIcon && bm.icon === dictIcon) {
      delete bm.icon;
      changed = true;
    }
  });
  if (changed && persistIfChanged) {
    writeStoreInternal({ [KEYS.bookmarks]: state.bookmarks });
  }
  return changed;
}

/** O(1) 品牌图标查找：精确域名 + 逐级父域名匹配 */
export function lookupOfficialBrandSvg(host) {
  let cur = String(host || '').toLowerCase();
  while (cur) {
    const hit = OFFICIAL_BRAND_MAP.get(cur);
    if (hit) return hit;
    const dot = cur.indexOf('.');
    if (dot === -1) break;
    cur = cur.slice(dot + 1);
  }
  return '';
}

export function getHighDefIconInfo(bm) {
  const host = extractDomain(bm.url).toLowerCase();
  const cleanHost = host.replace(/^www\./, '');
  const bustTs = iconBustMap.get(bm.id);
  const safeCustomIcon = getBookmarkIconData(bm);

  if (safeCustomIcon && !bustTs) {
    return { primarySrc: safeCustomIcon, hd1: '', hd2: '', fb1: '', host, chain: [safeCustomIcon] };
  }

  if (!bustTs) {
    const brandSvg = lookupOfficialBrandSvg(cleanHost);
    if (brandSvg) return { primarySrc: brandSvg, hd1: '', hd2: '', fb1: '', host, chain: [brandSvg] };
  }

  const isPrivateHost = isPrivateOrLocalUrl(host);
  const remoteFailed = isRemoteIconHostFailed(host);
  const offlineBase64 = (bm.icon && bm.icon.startsWith('data:image')) ? bm.icon : findOfflineBase64(bm.url);
  const chromeFav = remoteFailed ? '' : buildChromeFaviconUrl(bm.url, 32);
  const suffix = bustTs ? `&_t=${bustTs}` : '';
  const iowenSuffix = bustTs ? `?_t=${bustTs}` : '';
  const allowThirdParty = !isPrivateHost && !remoteFailed;
  const favImHd = allowThirdParty ? `https://favicon.im/${host}?larger=true${suffix}` : '';
  const googleHd = allowThirdParty ? `https://www.google.com/s2/favicons?domain=${host}&sz=128${suffix}` : '';
  const iowenHd = allowThirdParty ? `https://api.iowen.cn/favicon/${host}.png${iowenSuffix}` : '';
  const remoteCandidates = [chromeFav, favImHd, googleHd, iowenHd].filter(Boolean);

  if (!bustTs && !remoteFailed && hdUpgradedCache.has(host)) {
    const cached = hdUpgradedCache.get(host);
    return { primarySrc: cached, hd1: '', hd2: '', fb1: offlineBase64 || '', host, chain: [cached, offlineBase64].filter(Boolean) };
  }

  if (offlineBase64) {
    const chain = [offlineBase64, ...remoteCandidates].filter((v, i, arr) => v && arr.indexOf(v) === i);
    return {
      primarySrc: offlineBase64,
      hd1: chromeFav || favImHd || googleHd || '',
      hd2: favImHd || googleHd || iowenHd || '',
      fb1: iowenHd || googleHd || chromeFav || '',
      host,
      chain
    };
  }

  if (remoteCandidates.length > 0) {
    const primarySrc = remoteCandidates[0];
    return {
      primarySrc,
      hd1: '',
      hd2: '',
      fb1: remoteCandidates[1] || '',
      host,
      chain: remoteCandidates
    };
  }

  return { primarySrc: '', hd1: '', hd2: '', fb1: '', host, chain: [] };
}

export function renderCardIconInnerHtml(bm) {
  const host = extractDomain(bm.url);
  const firstChar = ((bm.title || host || 'W').replace(/[^\w\u4e00-\u9fa5]/g, '')[0] || 'W').toUpperCase();
  const { primarySrc, hd1, hd2, fb1, chain = [] } = getHighDefIconInfo(bm);
  const orderedChain = Array.isArray(chain) && chain.length > 0
    ? chain.filter((v, i, arr) => v && arr.indexOf(v) === i)
    : [primarySrc, fb1, hd2].filter(Boolean);
  const fallbackChain = orderedChain.slice(1);
  const hasRemote = orderedChain.some(src => /^https?:\/\/(favicon\.im\/|www\.google\.com\/s2\/favicons|api\.iowen\.cn\/)/i.test(src));
  return primarySrc ? `
    <img
      src="${escapeHtml(primarySrc)}"
      data-hd1="${escapeHtml(hd1)}"
      data-hd2="${escapeHtml(hd2)}"
      data-fb1="${escapeHtml(fb1)}"
      data-fallback-chain="${escapeHtml(JSON.stringify(fallbackChain))}"
      data-remote-icon="${hasRemote ? '1' : '0'}"
      data-host="${escapeHtml(host)}"
      data-step="0"
      alt=""
      loading="lazy"
      class="icon-img w-full h-full object-contain"
    >
    <span class="hidden icon-img w-full h-full items-center justify-center font-extrabold text-sm bg-slate-600 text-white rounded-lg">${escapeHtml(firstChar)}</span>
  ` : `
    <span class="icon-img w-full h-full flex items-center justify-center font-extrabold text-sm bg-slate-600 text-white rounded-lg">${escapeHtml(firstChar)}</span>
  `;
}

export function updateCardIconDom(bmId) {
  const bm = state.bookmarks.find(b => b.id === bmId);
  if (!bm) return false;
  if (typeof document === 'undefined' || typeof CSS === 'undefined') return false;
  const containers = document.querySelectorAll(`#mainContent .bookmark-card[data-bm-id="${CSS.escape(bmId)}"] .icon-container`);
  if (!containers.length) return false;
  const inner = renderCardIconInnerHtml(bm);
  containers.forEach(c => { c.innerHTML = inner; });
  return true;
}

export function handleIconError(imgEl) {
  const host = imgEl.getAttribute('data-host') || '';
  const remoteFlag = imgEl.getAttribute('data-remote-icon') === '1';
  const chainRaw = imgEl.getAttribute('data-fallback-chain');
  if (chainRaw !== null) {
    let chain = [];
    try {
      const parsed = JSON.parse(chainRaw);
      if (Array.isArray(parsed)) chain = parsed.filter(x => typeof x === 'string' && x);
    } catch {}
    let step = parseInt(imgEl.getAttribute('data-step') || '0', 10) || 0;
    while (step < chain.length) {
      const next = chain[step++];
      if (next && imgEl.src !== next) {
        imgEl.setAttribute('data-step', String(step));
        imgEl.src = next;
        return;
      }
    }
    imgEl.setAttribute('data-step', String(chain.length));
    if (remoteFlag && host) markRemoteIconHostFailed(host);
    imgEl.style.display = 'none';
    if (imgEl.nextElementSibling) imgEl.nextElementSibling.style.display = 'flex';
    return;
  }
  const step = parseInt(imgEl.getAttribute('data-step') || '0', 10);
  const fb1 = imgEl.getAttribute('data-fb1') || '';
  const hd2 = imgEl.getAttribute('data-hd2') || '';
  if (step === 0 && fb1 && imgEl.src !== fb1) { imgEl.setAttribute('data-step', '1'); imgEl.src = fb1; return; }
  if (step <= 1 && hd2 && imgEl.src !== hd2) { imgEl.setAttribute('data-step', '2'); imgEl.src = hd2; return; }
  if (remoteFlag && host) markRemoteIconHostFailed(host);
  imgEl.style.display = 'none';
  if (imgEl.nextElementSibling) imgEl.nextElementSibling.style.display = 'flex';
}

export function handleIconLoad(imgEl) {
  if (imgEl.naturalWidth > 0 && imgEl.naturalWidth <= 1 && imgEl.naturalHeight <= 1) {
    handleIconError(imgEl);
    return;
  }
  if (imgEl.getAttribute('data-hd-upgraded') !== '1' && imgEl.naturalWidth > 0 && imgEl.naturalWidth < 48) {
    const hd1 = imgEl.getAttribute('data-hd1');
    const hd2 = imgEl.getAttribute('data-hd2');
    const host = imgEl.getAttribute('data-host') || '';
    if (!hd1 && !hd2) return;
    imgEl.setAttribute('data-hd-upgraded', '1');
    const tryUpgrade = (srcUrl, nextUrl) => {
      if (!srcUrl) return;
      const probe = new Image();
      probe.onload = () => {
        if (probe.naturalWidth >= 32 && probe.naturalWidth > imgEl.naturalWidth) {
          imgEl.src = srcUrl;
          if (host) hdUpgradedCache.set(host, srcUrl);
        } else if (nextUrl) {
          tryUpgrade(nextUrl, '');
        }
      };
      probe.onerror = () => { if (nextUrl) tryUpgrade(nextUrl, ''); };
      probe.src = srcUrl;
    };
    tryUpgrade(hd1, hd2);
  }
}

export async function fetchIconAsLocalBase64(url) {
  const res = await fetchWithTimeout(url, { cache: 'no-store' }, 4500);
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const blob = await res.blob();
  if (!blob || blob.size < 60) throw new Error('empty');
  if (blob.type && !blob.type.startsWith('image/') && !blob.type.includes('icon') && blob.type !== 'application/octet-stream') {
    throw new Error('not-image');
  }

  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });

  if (blob.type && blob.type.includes('svg') && typeof dataUrl === 'string' && dataUrl.length <= MAX_SYNC_ICON_LENGTH) {
    return dataUrl;
  }

  const img = await new Promise((resolve, reject) => {
    const el = new Image();
    el.onload = () => (el.naturalWidth >= 16 && el.naturalHeight >= 16 ? resolve(el) : reject(new Error('too-small')));
    el.onerror = reject;
    el.src = dataUrl;
  });

  const maxSide = 48;
  const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(16, Math.round(img.naturalWidth * scale));
  const h = Math.max(16, Math.round(img.naturalHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  let webp = canvas.toDataURL('image/webp', 0.80);
  if (webp.length > MAX_SYNC_ICON_LENGTH) {
    webp = canvas.toDataURL('image/webp', 0.62);
  }
  return webp;
}

export async function fetchFastestHostIconBase64(host, pageUrl = '') {
  const isPrivate = isPrivateOrLocalUrl(host);
  const chromeLocal = buildChromeFaviconUrl(pageUrl, 64);

  if (isPrivate) {
    const localSources = [chromeLocal, host ? `https://${host}/favicon.ico` : ''].filter(Boolean);
    for (const src of localSources) {
      try { return await fetchIconAsLocalBase64(src); } catch {}
    }
    throw new Error('private-icon-fail');
  }

  if (chromeLocal) {
    try { return await fetchIconAsLocalBase64(chromeLocal); } catch {}
  }

  const ts = Date.now();
  const candidates = [
    `https://www.google.com/s2/favicons?domain=${host}&sz=128&_t=${ts}`,
    `https://api.iowen.cn/favicon/${host}.png?_t=${ts}`,
    `https://favicon.im/${host}?larger=true&_t=${ts}`
  ];
  try {
    return await Promise.any(candidates.map(url => fetchIconAsLocalBase64(url)));
  } catch {
    markRemoteIconHostFailed(host);
    throw new Error('all-icon-sources-failed');
  }
}

export async function refreshBookmarkIcon(bmId, fallbackRender) {
  const bm = state.bookmarks.find(b => b.id === bmId);
  if (!bm) return;
  const host = extractDomain(bm.url).toLowerCase();
  if (!host) { showToast('⚠️ 无法解析域名'); return; }

  clearRemoteIconHostFailure(host);
  hdUpgradedCache.delete(host);
  iconBustMap.delete(bm.id);
  showToast('🔄 正在刷新图标...');

  try {
    const base64Icon = await fetchFastestHostIconBase64(host, bm.url);
    await setBookmarkCustomIconData(bm, base64Icon, 'custom');
    bm.updatedAt = Date.now();
    hdUpgradedCache.set(host, base64Icon);
    saveCoreState();
    if (!updateCardIconDom(bmId)) fallbackRender?.();
    showToast('✅ 图标已刷新并缓存');
  } catch {
    showToast('⚠️ 图标刷新失败');
  }
}

export async function localizeRemoteCustomIcons() {
  if (!Array.isArray(state.bookmarks) || state.bookmarks.length === 0) return;
  const targets = state.bookmarks.filter(b =>
    typeof b.customIcon === 'string' && /^https?:\/\//i.test(b.customIcon)
  );
  if (targets.length === 0) return;

  let converted = 0;
  const updatedIds = [];
  let cursor = 0;

  const processNext = async () => {
    while (cursor < targets.length) {
      const target = targets[cursor++];
      if (!target) continue;
      const host = extractDomain(target.url).toLowerCase();
      let base64Icon = '';
      try {
        base64Icon = await fetchIconAsLocalBase64(target.customIcon);
      } catch {
        if (host) {
          try { base64Icon = await fetchFastestHostIconBase64(host, target.url); } catch {}
        }
      }
      if (base64Icon) {
        const liveBm = state.bookmarks.find(b => b.id === target.id);
        if (liveBm) {
          await setBookmarkCustomIconData(liveBm, base64Icon, 'custom');
          if (host) hdUpgradedCache.set(host, base64Icon);
          updatedIds.push(liveBm.id);
          converted++;
        }
      }
    }
  };

  const workerCount = Math.min(ICON_LOCALIZE_CONCURRENCY, targets.length);
  await Promise.all(Array.from({ length: workerCount }, processNext));

  if (converted > 0) {
    saveCoreState(true);
    updatedIds.forEach(id => updateCardIconDom(id));
    showToast(`⚡ 已自动将 ${converted} 个在线图标转为本地离线缓存`);
  }
}
