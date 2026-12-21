/* ==========================================================================
   后台域：GitHub 私有 Gist 可靠推送（双文件分离 + 冲突检测 + Alarms 退避补推）
   ========================================================================== */

import {
  KEYS,
  GIST_FILENAME,
  GIST_ICONS_FILENAME,
  DEFAULT_WEATHER_CITY,
  getAppVersion
} from '../shared/constants.js';
import {
  fetchWithTimeout,
  buildGhHeaders,
  buildGistFilesPayload,
  createSyncHttpError,
  extractGistRevision,
  getResponseEtag,
  getRetryAfterSeconds,
  hashString,
  isRemoteGistChanged,
  pruneTombstones,
  resolveGistFileContent
} from '../shared/net.js';
import { logEvent } from '../shared/diagnostics.js';
import { getAllIcons } from '../app/icon-db.js';

export const SYNC_RETRY_ALARM = 'ws_sync_retry';
const SYNC_LOCK_KEY = 'ws_bg_sync_lock';
const SYNC_LOCK_TTL_MS = 45000;
const RETRY_DELAYS_MIN = [1, 3, 10, 20, 30];
const RATE_LIMIT_RETRY_DELAYS_MIN = [5, 15, 30, 60];

let bgSyncing = false;
let bgPendingPush = false;
let bgForceNext = false;

async function acquireSessionLock() {
  if (bgSyncing) return false;
  if (chrome.storage?.session) {
    try {
      const data = await chrome.storage.session.get([SYNC_LOCK_KEY]);
      const lockAt = data?.[SYNC_LOCK_KEY] || 0;
      if (lockAt && Date.now() - lockAt < SYNC_LOCK_TTL_MS) return false;
      await chrome.storage.session.set({ [SYNC_LOCK_KEY]: Date.now() });
    } catch {}
  }
  bgSyncing = true;
  return true;
}

async function releaseSessionLock() {
  bgSyncing = false;
  if (chrome.storage?.session) {
    try { await chrome.storage.session.remove([SYNC_LOCK_KEY]); } catch {}
  }
}

async function markSyncMeta(patch) {
  const saved = await chrome.storage.local.get([KEYS.syncMeta]);
  const prev = (saved[KEYS.syncMeta] && typeof saved[KEYS.syncMeta] === 'object') ? saved[KEYS.syncMeta] : {};
  const next = { dirty: false, dirtyAt: 0, retryCount: 0, lastError: '', ...prev, ...patch };
  await chrome.storage.local.set({ [KEYS.syncMeta]: next });
  return next;
}

async function scheduleRetryAlarm(retryCount, delayMinutesOverride = 0) {
  if (!chrome.alarms) return;
  const idx = Math.min(Math.max(0, retryCount - 1), RETRY_DELAYS_MIN.length - 1);
  const delay = delayMinutesOverride > 0 ? delayMinutesOverride : RETRY_DELAYS_MIN[idx];
  await chrome.alarms.create(SYNC_RETRY_ALARM, { delayInMinutes: delay });
}

async function clearRetryAlarm() {
  if (!chrome.alarms) return;
  try { await chrome.alarms.clear(SYNC_RETRY_ALARM); } catch {}
}

/**
 * 解析后台有效 Token：
 * - 先读取 ws_v13_token_session_only 配置；开启会话态时严格只读 chrome.storage.session，
 *   即使 session 为空也绝不回退读取 local 中可能残留的 ghSync.token
 * - 仅当未开启会话态时，才使用本地持久化 Token
 */
export async function resolveBackgroundToken(cfg) {
  let sessionOnly = cfg?.tokenSessionOnly === true;
  try {
    if (chrome.storage?.local) {
      const pref = await chrome.storage.local.get([KEYS.tokenSessionOnly]);
      if (pref && typeof pref === 'object' && KEYS.tokenSessionOnly in pref) {
        sessionOnly = pref[KEYS.tokenSessionOnly] === true;
      }
    }
  } catch {}
  if (sessionOnly) {
    if (!chrome.storage?.session) return '';
    try {
      const res = await chrome.storage.session.get(KEYS.sessionToken);
      return typeof res?.[KEYS.sessionToken] === 'string' ? res[KEYS.sessionToken] : '';
    } catch {
      return '';
    }
  }
  return cfg && typeof cfg.token === 'string' ? cfg.token : '';
}

export async function executeBackgroundPush(force = false) {
  const allKeys = [
    KEYS.bookmarks, KEYS.spaceGroups, KEYS.todos, KEYS.prompts, KEYS.memo, KEYS.updatedAt, KEYS.ghSync,
    KEYS.theme, KEYS.accent, KEYS.rightPanel, KEYS.city, KEYS.collapsed, KEYS.customLogo,
    KEYS.tombstones, KEYS.iconSyncHash
  ];
  const saved = await chrome.storage.local.get(allKeys);
  const cfg = saved[KEYS.ghSync];
  const token = await resolveBackgroundToken(cfg);
  if (!token) return { ok: false, error: '未配置 GitHub Token' };
  if (!force && cfg.autoSync === false) return { ok: false, skipped: true };

  const rawBms = Array.isArray(saved[KEYS.bookmarks]) ? saved[KEYS.bookmarks] : [];
  if (rawBms.length === 0) return { ok: false, error: '本地书签为空，跳过推送' };

  const headers = buildGhHeaders(token);

  if (!force && cfg.gistId) {
    try {
      const checkHeaders = buildGhHeaders(token, { ifNoneMatch: cfg.lastRemoteEtag || '' });
      const checkRes = await fetchWithTimeout(
        `https://api.github.com/gists/${encodeURIComponent(cfg.gistId)}`,
        { headers: checkHeaders, cache: 'no-store' },
        9000
      );
      if (checkRes.status !== 304) {
        if (!checkRes.ok) {
          throw createSyncHttpError(checkRes.status, {
            retryAfterSeconds: getRetryAfterSeconds(checkRes),
            action: '冲突检测'
          });
        }
        const remoteJson = await checkRes.json();
        const remoteRevision = extractGistRevision(remoteJson);
        const fileObj = remoteJson.files?.[GIST_FILENAME] || Object.values(remoteJson.files || {}).find(f => f.filename?.endsWith('.json'));
        if (fileObj) {
          const content = await resolveGistFileContent(fileObj);
          const remoteData = JSON.parse(content);
          const remoteUpdatedAt = typeof remoteData.updatedAt === 'number' ? remoteData.updatedAt : 0;
          const lastKnownRemote = typeof cfg.lastRemoteUpdatedAt === 'number' ? cfg.lastRemoteUpdatedAt : 0;
          const lastKnownRevision = typeof cfg.lastRemoteRevision === 'string' ? cfg.lastRemoteRevision : '';
          const remoteHasBookmarks = Array.isArray(remoteData.bookmarks) && remoteData.bookmarks.length > 0;
          const localUpdatedAt = typeof saved[KEYS.updatedAt] === 'number' ? saved[KEYS.updatedAt] : 0;
          const useRevision = !!(lastKnownRevision && remoteRevision);
          const remoteChanged = useRevision
            ? isRemoteGistChanged({ lastRemoteRevision: lastKnownRevision, remoteRevision })
            : isRemoteGistChanged({ lastRemoteUpdatedAt: lastKnownRemote, remoteUpdatedAt });
          const isUnlinkedGistWithData = !useRevision && lastKnownRemote === 0 && remoteHasBookmarks && (!cfg.lastSyncAt || remoteUpdatedAt > localUpdatedAt);

          if (remoteChanged || isUnlinkedGistWithData) {
            await chrome.storage.local.set({
              [KEYS.syncConflict]: {
                detectedAt: Date.now(),
                remoteUpdatedAt,
                localUpdatedAt: localUpdatedAt || Date.now()
              }
            });
            await markSyncMeta({ dirty: false, retryCount: 0, lastError: '' });
            await clearRetryAlarm();
            logEvent('sync', '后台推送检测到云端冲突，已暂停', { level: 'warn', meta: { remoteUpdatedAt, remoteRevision } });
            return { ok: false, conflict: true, remoteUpdatedAt };
          }
        }
      }
      // 304 Not Modified：云端自上次同步后无变化，直接放行进入 PATCH
    } catch (err) {
      // 冲突检测阶段任何失败都必须立即中止，严禁继续 PATCH/POST 覆盖云端
      const wrapped = err?.status || err?.fatal
        ? err
        : Object.assign(
          new Error(`后台冲突检测失败，已中止推送：${err?.message || '云端数据异常'}`),
          { fatal: false, conflictCheck: true }
        );
      wrapped.conflictCheck = true;
      logEvent('sync', '后台冲突检测失败，已中止推送', {
        level: 'error',
        meta: { error: wrapped.message || String(wrapped), status: wrapped.status || 0, fatal: !!wrapped.fatal }
      });
      throw wrapped;
    }
  }

  const nowTs = Math.max(Date.now(), typeof saved[KEYS.updatedAt] === 'number' ? saved[KEYS.updatedAt] : 0);
  const tombstones = pruneTombstones(saved[KEYS.tombstones], nowTs);
  const iconRecords = await getAllIcons('custom');
  const iconDataByKey = {};
  iconRecords.forEach(rec => {
    if (rec && rec.key && rec.dataUrl) iconDataByKey[rec.key] = rec.dataUrl;
  });
  const files = buildGistFilesPayload({
    rawBms,
    spaceGroups: saved[KEYS.spaceGroups] || {},
    todos: saved[KEYS.todos],
    prompts: saved[KEYS.prompts],
    memo: saved[KEYS.memo],
    tombstones,
    nowTs,
    iconDataByKey,
    settings: {
      theme: saved[KEYS.theme] || 'dark',
      accent: saved[KEYS.accent] || 'indigo',
      rightPanel: saved[KEYS.rightPanel] || 'expanded',
      city: saved[KEYS.city] || DEFAULT_WEATHER_CITY,
      collapsed: saved[KEYS.collapsed] || {},
      customLogo: saved[KEYS.customLogo] || ''
    }
  });

  const isCreate = !cfg.gistId;
  const iconsHash = files[GIST_ICONS_FILENAME] ? hashString(files[GIST_ICONS_FILENAME].content) : '';
  if (!isCreate) {
    // 自定义图标与 Logo 未变化时跳过图标文件上传，仅 PATCH 主数据文件
    const savedHash = saved[KEYS.iconSyncHash];
    if (savedHash && savedHash === iconsHash) delete files[GIST_ICONS_FILENAME];
  }
  const endpoint = isCreate
    ? 'https://api.github.com/gists'
    : `https://api.github.com/gists/${encodeURIComponent(cfg.gistId)}`;

  const body = {
    description: `Personal Workspace OS - Private Sync Data (v${getAppVersion()})`,
    files
  };
  if (isCreate) body.public = false;

  const res = await fetchWithTimeout(endpoint, {
    method: isCreate ? 'POST' : 'PATCH',
    headers,
    body: JSON.stringify(body)
  }, 12000);

  if (!res.ok) {
    throw createSyncHttpError(res.status, {
      retryAfterSeconds: getRetryAfterSeconds(res),
      action: isCreate ? '创建 Gist' : '推送数据'
    });
  }

  const json = await res.json();
  const nextRevision = extractGistRevision(json);
  const nextEtag = getResponseEtag(res);
  const latestSaved = await chrome.storage.local.get([KEYS.ghSync]);
  const latestCfg = (latestSaved[KEYS.ghSync] && typeof latestSaved[KEYS.ghSync] === 'object') ? latestSaved[KEYS.ghSync] : cfg;
  const nextCfg = {
    ...latestCfg,
    gistId: isCreate && json.id ? json.id : (latestCfg.gistId || cfg.gistId),
    lastSyncAt: Date.now(),
    lastRemoteUpdatedAt: nowTs,
    lastRemoteEtag: nextEtag,
    lastRemoteRevision: nextRevision
  };
  // 会话态 Token 绝不落盘到 local
  if (nextCfg.tokenSessionOnly) nextCfg.token = '';

  await chrome.storage.local.set({
    [KEYS.ghSync]: nextCfg,
    [KEYS.updatedAt]: nowTs,
    [KEYS.tombstones]: tombstones,
    [KEYS.iconSyncHash]: iconsHash,
    [KEYS.syncConflict]: null
  });
  await markSyncMeta({ dirty: false, dirtyAt: 0, retryCount: 0, lastError: '' });
  await clearRetryAlarm();
  logEvent('sync', isCreate ? '后台创建 Gist 并上传' : '后台推送完成', { level: 'info', meta: { gistId: nextCfg.gistId, updatedAt: nowTs, iconSkipped: !files[GIST_ICONS_FILENAME] } });

  return { ok: true, isCreate, gistId: nextCfg.gistId, updatedAt: nowTs, iconSkipped: !files[GIST_ICONS_FILENAME], revision: nextRevision, etag: nextEtag };
}

export async function triggerBackgroundPush(force = false) {
  await markSyncMeta({ dirty: true, dirtyAt: Date.now() });

  if (!(await acquireSessionLock())) {
    bgPendingPush = true;
    if (force) bgForceNext = true;
    return { ok: true, queued: true };
  }

  let lastResult = { ok: false };
  let currentForce = force;

  try {
    do {
      bgPendingPush = false;
      bgForceNext = false;
      lastResult = await executeBackgroundPush(currentForce);
      currentForce = bgForceNext;
    } while (bgPendingPush && !lastResult.conflict);
  } catch (err) {
    const errMsg = err?.message || '请检查网络';
    lastResult = { ok: false, error: errMsg, status: err?.status || 0, fatal: !!err?.fatal, retryAfterMs: err?.retryAfterMs || 0 };
    logEvent('sync', err?.conflictCheck ? '后台冲突检测失败，推送已中止' : '后台推送异常', {
      level: 'error',
      meta: { error: errMsg, fatal: !!err?.fatal, status: err?.status || 0 }
    });
    if (!err?.fatal) {
      const saved = await chrome.storage.local.get([KEYS.syncMeta]);
      const retryCount = (saved[KEYS.syncMeta]?.retryCount || 0) + 1;
      await markSyncMeta({ dirty: retryCount <= 5, retryCount, lastError: errMsg });
      if (retryCount <= 5) {
        let delayMinutes = 0;
        if (err?.rateLimited) {
          const idx = Math.min(Math.max(0, retryCount - 1), RATE_LIMIT_RETRY_DELAYS_MIN.length - 1);
          delayMinutes = err.retryAfterMs > 0
            ? Math.max(1, Math.ceil(err.retryAfterMs / 60000))
            : RATE_LIMIT_RETRY_DELAYS_MIN[idx];
        }
        await scheduleRetryAlarm(retryCount, delayMinutes);
      }
    } else {
      await markSyncMeta({ dirty: false, lastError: errMsg });
      await clearRetryAlarm();
    }
  } finally {
    await releaseSessionLock();
  }

  return lastResult;
}

export function bindSyncListeners({ onInstalled } = {}) {
  chrome.runtime.onInstalled.addListener(() => {
    if (typeof onInstalled === 'function') onInstalled();
  });

  chrome.runtime.onStartup.addListener(async () => {
    if (typeof onInstalled === 'function') onInstalled();
    const saved = await chrome.storage.local.get([KEYS.syncMeta, KEYS.ghSync]);
    const cfg = saved[KEYS.ghSync];
    const token = await resolveBackgroundToken(cfg);
    if (saved[KEYS.syncMeta]?.dirty && token && cfg?.autoSync !== false) {
      triggerBackgroundPush(false);
    }
  });

  chrome.alarms?.onAlarm.addListener(alarm => {
    if (alarm?.name === SYNC_RETRY_ALARM) {
      triggerBackgroundPush(false);
    }
  });

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.type === 'SYNC_PUSH') {
      triggerBackgroundPush(!!msg.force).then(sendResponse);
      return true;
    }
  });
}
