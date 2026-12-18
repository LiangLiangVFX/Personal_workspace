/* ==========================================================================
   前后台共享网络请求、Gist 双文件拆装与 Tombstone 裁剪工具
   ========================================================================== */

import {
  GIST_FILENAME,
  GIST_ICONS_FILENAME,
  MAX_SYNC_ICON_LENGTH,
  MAX_SYNC_LOGO_LENGTH,
  TOMBSTONE_MAX_AGE_MS,
  TOMBSTONE_MAX_COUNT,
  getAppVersion
} from './constants.js';
import { canonicalUrlKey, sanitizeBookmarksList, sanitizeImageSrc } from './url-utils.js';

export async function fetchWithTimeout(url, options = {}, timeoutMs = 10000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  if (options.signal) {
    if (options.signal.aborted) controller.abort();
    else options.signal.addEventListener('abort', () => controller.abort(), { once: true });
  }
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export function buildGhHeaders(token) {
  return {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
    'X-GitHub-Api-Version': '2022-11-28'
  };
}

/**
 * 墓碑 Key 归一化：旧版本墓碑以 "host/path?query"（无协议）形式存储，
 * 升级到带追踪参数清洗的新 canonicalUrlKey 规则后，需要把旧 Key 对齐到新规则。
 */
export function normalizeTombstoneKey(rawKey) {
  if (!rawKey || typeof rawKey !== 'string') return '';
  const trimmed = rawKey.trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return canonicalUrlKey(trimmed);
  try {
    return canonicalUrlKey(`https://${trimmed}`);
  } catch {
    return canonicalUrlKey(trimmed);
  }
}

export function pruneTombstones(rawMap, now = Date.now()) {
  if (!rawMap || typeof rawMap !== 'object' || Array.isArray(rawMap)) return {};
  const minTs = now - TOMBSTONE_MAX_AGE_MS;
  const merged = new Map();
  for (const [k, ts] of Object.entries(rawMap)) {
    if (typeof ts !== 'number' || !(ts > minTs)) continue;
    const nk = normalizeTombstoneKey(k);
    if (!nk) continue;
    if (!merged.has(nk) || ts > merged.get(nk)) merged.set(nk, ts);
  }
  const entries = Array.from(merged.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, TOMBSTONE_MAX_COUNT);
  return Object.fromEntries(entries);
}

export function mergeTombstones(localMap, remoteMap, now = Date.now()) {
  const merged = {};
  for (const src of [localMap, remoteMap]) {
    if (!src || typeof src !== 'object') continue;
    for (const [k, ts] of Object.entries(src)) {
      if (typeof ts === 'number' && (!merged[k] || ts > merged[k])) {
        merged[k] = ts;
      }
    }
  }
  return pruneTombstones(merged, now);
}

async function readGistFileContent(fileObj) {
  if (!fileObj) return '';
  if (fileObj.truncated && fileObj.raw_url) {
    const rawRes = await fetchWithTimeout(fileObj.raw_url, { cache: 'no-store' }, 10000);
    if (rawRes.ok) return rawRes.text();
  }
  return fileObj.content || '';
}

export async function parseGistFilesPayload(gistJson) {
  const files = gistJson?.files || {};
  const mainFile = files[GIST_FILENAME] || Object.values(files).find(f => f?.filename?.endsWith('.json') && f.filename !== GIST_ICONS_FILENAME);
  if (!mainFile) throw new Error('Gist 中未找到同步数据文件');

  const mainRaw = await readGistFileContent(mainFile);
  const data = JSON.parse(mainRaw);
  const cleanBms = sanitizeBookmarksList(data.bookmarks);

  const iconsFile = files[GIST_ICONS_FILENAME];
  if (iconsFile) {
    try {
      const iconsRaw = await readGistFileContent(iconsFile);
      const iconsPayload = JSON.parse(iconsRaw);
      const iconDict = iconsPayload?.icons && typeof iconsPayload.icons === 'object' ? iconsPayload.icons : {};
      cleanBms.forEach(bm => {
        const k = canonicalUrlKey(bm.url);
        if (!bm.customIcon && iconDict[k]) {
          const safe = sanitizeImageSrc(iconDict[k]);
          if (safe) bm.customIcon = safe;
        }
      });
      if (iconsPayload?.customLogo && (!data.settings || !data.settings.customLogo)) {
        const safeLogo = sanitizeImageSrc(iconsPayload.customLogo);
        if (safeLogo) {
          data.settings = { ...(data.settings || {}), customLogo: safeLogo };
        }
      }
    } catch {}
  }

  data.bookmarks = cleanBms;
  data.tombstones = pruneTombstones(data.tombstones);
  return data;
}

/** FNV-1a 32 位字符串哈希（用于判断云端图标文件是否需要重新打包上传） */
export function hashString(str) {
  const s = String(str || '');
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export function buildGistFilesPayload({ rawBms, spaceGroups, todos, prompts, memo, settings, tombstones, nowTs, iconDataByKey = {} }) {
  const iconsMap = {};
  const cleanBookmarks = (Array.isArray(rawBms) ? rawBms : []).map(b => {
    const item = { id: b.id, space: b.space, group: b.group, title: b.title, url: b.url, desc: b.desc };
    if (b.pinned) item.pinned = true;
    if (b.quickSavedAt) item.quickSavedAt = b.quickSavedAt;
    if (typeof b.updatedAt === 'number' && b.updatedAt > 0) item.updatedAt = b.updatedAt;
    if (Array.isArray(b.tags) && b.tags.length > 0) item.tags = b.tags;
    // 自定义图标：优先从 IndexedDB 图标库按 iconKey 取数，兼容旧数据中的 customIcon 字段
    const rawIcon = (b.iconKey && iconDataByKey[b.iconKey]) || b.customIcon;
    if (rawIcon) {
      const safeIcon = sanitizeImageSrc(rawIcon);
      if (safeIcon) {
        if (safeIcon.startsWith('data:image')) {
          if (safeIcon.length <= MAX_SYNC_ICON_LENGTH) {
            iconsMap[canonicalUrlKey(b.url)] = safeIcon;
          }
        } else {
          item.customIcon = safeIcon;
        }
      }
    }
    return item;
  });

  const rawLogo = typeof settings?.customLogo === 'string' && settings.customLogo.length <= MAX_SYNC_LOGO_LENGTH
    ? sanitizeImageSrc(settings.customLogo)
    : '';
  const cleanSettings = { ...(settings || {}), customLogo: '' };

  const mainPayload = {
    version: getAppVersion(),
    updatedAt: nowTs,
    spaceGroups: spaceGroups || {},
    bookmarks: cleanBookmarks,
    todos: Array.isArray(todos) ? todos : [],
    prompts: prunePrompts(Array.isArray(prompts) ? prompts : [], nowTs),
    memo: typeof memo === 'string' ? memo : '',
    tombstones: pruneTombstones(tombstones, nowTs),
    settings: cleanSettings
  };

  const files = {
    [GIST_FILENAME]: { content: JSON.stringify(mainPayload, null, 2) },
    // 始终写入图标文件：即使为空也覆盖旧文件，避免删除自定义 Logo/图标后在云端"复活"
    // 内容不包含易变的 updatedAt，确保图标与 Logo 未变化时哈希稳定、可跳过上传
    [GIST_ICONS_FILENAME]: {
      content: JSON.stringify({ version: getAppVersion(), customLogo: rawLogo, icons: iconsMap })
    }
  };

  return files;
}

export const TODO_TOMBSTONE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

export function normalizeTodo(t) {
  if (!t || typeof t !== 'object' || !t.id) return null;
  return {
    ...t,
    text: typeof t.text === 'string' ? t.text : '',
    done: !!t.done,
    updatedAt: typeof t.updatedAt === 'number' ? t.updatedAt : 0,
    deleted: !!t.deleted
  };
}

export function pruneTodos(list, now = Date.now()) {
  if (!Array.isArray(list)) return [];
  return list
    .map(normalizeTodo)
    .filter(Boolean)
    .filter(t => !(t.deleted && t.updatedAt > 0 && now - t.updatedAt > TODO_TOMBSTONE_MAX_AGE_MS));
}

/**
 * 待办真同步合并：按 id 取 updatedAt 更新的一方；时间相同则"删除优先"，
 * 防止已删除的待办在合并时复活。已删除记录保留 30 天后由 pruneTodos 物理清理。
 */
export function mergeTodos(localTodos, remoteTodos, now = Date.now()) {
  const map = new Map();
  const put = raw => {
    const t = normalizeTodo(raw);
    if (!t) return;
    const cur = map.get(t.id);
    if (!cur) { map.set(t.id, t); return; }
    const curTs = cur.updatedAt || 0;
    const newTs = t.updatedAt || 0;
    if (newTs > curTs) map.set(t.id, t);
    else if (newTs === curTs && t.deleted && !cur.deleted) map.set(t.id, t);
  };
  (Array.isArray(localTodos) ? localTodos : []).forEach(put);
  (Array.isArray(remoteTodos) ? remoteTodos : []).forEach(put);
  return pruneTodos(Array.from(map.values()), now);
}

export const PROMPT_TOMBSTONE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

export function normalizePrompt(p) {
  if (!p || typeof p !== 'object' || !p.id) return null;
  return {
    ...p,
    title: typeof p.title === 'string' ? p.title : '',
    category: typeof p.category === 'string' && p.category.trim() ? p.category.trim() : '其他',
    content: typeof p.content === 'string' ? p.content : '',
    updatedAt: typeof p.updatedAt === 'number' ? p.updatedAt : 0,
    deleted: !!p.deleted
  };
}

export function prunePrompts(list, now = Date.now()) {
  if (!Array.isArray(list)) return [];
  return list
    .map(normalizePrompt)
    .filter(Boolean)
    .filter(p => !(p.deleted && p.updatedAt > 0 && now - p.updatedAt > PROMPT_TOMBSTONE_MAX_AGE_MS));
}

/** Prompt 片段真同步合并：按 id 取 updatedAt 更新方，时间相同删除优先 */
export function mergePrompts(localPrompts, remotePrompts, now = Date.now()) {
  const map = new Map();
  const put = raw => {
    const p = normalizePrompt(raw);
    if (!p) return;
    const cur = map.get(p.id);
    if (!cur) { map.set(p.id, p); return; }
    const curTs = cur.updatedAt || 0;
    const newTs = p.updatedAt || 0;
    if (newTs > curTs) map.set(p.id, p);
    else if (newTs === curTs && p.deleted && !cur.deleted) map.set(p.id, p);
  };
  (Array.isArray(localPrompts) ? localPrompts : []).forEach(put);
  (Array.isArray(remotePrompts) ? remotePrompts : []).forEach(put);
  return prunePrompts(Array.from(map.values()), now);
}

export function mergeBookmarksWithTombstones(localBms, remoteBms, localTombs = {}, remoteTombs = {}, now = Date.now()) {
  // 先归一化双方墓碑 Key（兼容升级前无协议的旧墓碑 Key），再参与比对
  const normLocalTombs = pruneTombstones(localTombs, now);
  const normRemoteTombs = pruneTombstones(remoteTombs, now);
  const mergedTombstones = mergeTombstones(normLocalTombs, normRemoteTombs, now);
  const localList = Array.isArray(localBms) ? localBms : [];
  const remoteList = Array.isArray(remoteBms) ? remoteBms : [];

  const remoteMap = new Map();
  remoteList.forEach(rb => {
    const k = canonicalUrlKey(rb.url);
    if (k && !remoteMap.has(k)) remoteMap.set(k, rb);
  });

  const result = [];
  const seenKeys = new Set();
  let removedByRemote = 0;
  let addedFromRemote = 0;
  let skippedByLocalTomb = 0;

  localList.forEach(lb => {
    const k = canonicalUrlKey(lb.url);
    if (!k || seenKeys.has(k)) return;
    seenKeys.add(k);

    const rb = remoteMap.get(k);
    const lbTime = typeof lb.updatedAt === 'number' ? lb.updatedAt : 0;

    if (rb) {
      const rbTime = typeof rb.updatedAt === 'number' ? rb.updatedAt : 0;
      const maxBmTime = Math.max(lbTime, rbTime);
      const tombTime = mergedTombstones[k] || 0;
      if (tombTime > maxBmTime) {
        removedByRemote++;
        return;
      }
      if (rbTime > lbTime) {
        result.push({ ...lb, ...rb, customIcon: rb.customIcon || lb.customIcon, tags: Array.isArray(rb.tags) ? rb.tags : [] });
      } else {
        const next = { ...lb };
        if (rb.pinned && !next.pinned) next.pinned = true;
        if (!next.customIcon && rb.customIcon) next.customIcon = rb.customIcon;
        if ((!Array.isArray(next.tags) || next.tags.length === 0) && Array.isArray(rb.tags)) next.tags = rb.tags;
        result.push(next);
      }
    } else {
      const remoteTombAt = normRemoteTombs[k] || 0;
      if (remoteTombAt > lbTime) {
        removedByRemote++;
        return;
      }
      result.push(lb);
    }
  });

  remoteList.forEach(rb => {
    const k = canonicalUrlKey(rb.url);
    if (!k || seenKeys.has(k)) return;
    seenKeys.add(k);

    const rbTime = typeof rb.updatedAt === 'number' ? rb.updatedAt : 0;
    const localTombAt = normLocalTombs[k] || 0;
    if (localTombAt > rbTime) {
      skippedByLocalTomb++;
      return;
    }
    result.push(rb);
    addedFromRemote++;
  });

  result.forEach(bm => {
    const k = canonicalUrlKey(bm.url);
    const bmTime = typeof bm.updatedAt === 'number' ? bm.updatedAt : 0;
    if (k in mergedTombstones && bmTime >= mergedTombstones[k]) {
      delete mergedTombstones[k];
    }
  });

  return {
    bookmarks: result,
    tombstones: pruneTombstones(mergedTombstones, now),
    addedFromRemote,
    removedByRemote,
    skippedByLocalTomb
  };
}
