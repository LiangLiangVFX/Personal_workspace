/* ==========================================================================
   数据中心门面（对外统一导出）
   具体实现拆分在：
     - ./data/bookmark-crud.js  书签 CRUD / 撤销栈 / 移动分组 / 元数据识别
     - ./data/link-checker.js   死链体检长连接、并发调度与结果分级
     - ./data/backup-io.js      JSON 备份导入导出、快照、重置维护
   ========================================================================== */

import { PRE_RESET_SNAPSHOT_KEY, SCHEMA_VERSION, getAppVersion } from '../shared/constants.js';
import { formatDiagnosticReport, logEvent } from '../shared/diagnostics.js';
import { canonicalUrlKey, escapeHtml } from '../shared/url-utils.js';
import { INITIAL_BOOKMARKS, IS_EXTENSION, state } from './state.js';
import { storeGetAll } from './storage.js';
import { showToast } from './ui-utils.js';
import { populateSyncModalFields } from './sync.js';
import { LINK_CHECK_ORIGINS, abortRunningLinkCheck } from './data/link-checker.js';
import { icon } from '../shared/svg-icons.js';
import { enhanceGlassTabs } from './liquid-glass.js';

export {
  populateSelectGroups,
  openBookmarkModal,
  closeBookmarkModal,
  saveBookmark,
  deleteBookmark,
  undoLastAction,
  undoLastDelete,
  togglePinBookmark,
  dismissQuickSave,
  clearAllQuickSaves,
  openMoveGroupModal,
  closeMoveGroupModal,
  confirmMoveBookmarkGroup,
  autoDetectSiteMetadata
} from './data/bookmark-crud.js';

export { abortRunningLinkCheck, checkDeadLinks, closeDataCenterModal } from './data/link-checker.js';

export {
  exportData,
  importData,
  mergeMissingDefaultBookmarks,
  resetUiAndCaches,
  savePreResetSnapshot,
  restorePreResetSnapshot,
  resetDefaultData,
  clearAllLocalBookmarks,
  handleBookmarksHtmlFile,
  closeBookmarkImportModal,
  confirmBookmarkImport,
  importFromChromeBookmarks
} from './data/backup-io.js';

const EXTRA_OPTIONAL_PERMISSIONS = ['bookmarks'];

async function fetchBackgroundDiagnostics(timeoutMs = 800) {
  if (!IS_EXTENSION || !chrome.runtime?.sendMessage) return [];
  try {
    const response = await Promise.race([
      chrome.runtime.sendMessage({ type: 'GET_BG_DIAGNOSTICS' }),
      new Promise(resolve => setTimeout(() => resolve(null), timeoutMs))
    ]);
    const logs = Array.isArray(response) ? response : (Array.isArray(response?.logs) ? response.logs : []);
    return logs;
  } catch {
    return [];
  }
}

export async function exportDiagnosticReport() {
  const backgroundLogs = await fetchBackgroundDiagnostics(800);
  const report = formatDiagnosticReport({
    appVersion: getAppVersion(),
    schemaVersion: state.schemaVersion || SCHEMA_VERSION,
    storageMode: IS_EXTENSION ? 'chrome.storage.local' : 'localStorage',
    backgroundLogs,
    counts: {
      bookmarks: state.bookmarks.length,
      todos: (state.todos || []).filter(t => !t.deleted).length,
      prompts: (state.prompts || []).filter(p => !p.deleted).length,
      tombstones: Object.keys(state.tombstones || {}).length,
      spaceGroups: Object.keys(state.spaceGroups || {}).length
    },
    settings: {
      theme: document.documentElement.classList.contains('dark') ? 'dark' : 'light',
      accent: document.body.getAttribute('data-accent') || 'indigo',
      autoSync: state.ghSyncConfig.autoSync !== false,
      tokenSessionOnly: state.ghSyncConfig.tokenSessionOnly === true,
      tokenConfigured: !!state.ghSyncConfig.token,
      gistConfigured: !!state.ghSyncConfig.gistId
    }
  });
  try {
    const blob = new Blob([report], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    a.href = url;
    a.download = `workspace_diagnostics_${stamp}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    logEvent('diagnostics', '已导出脱敏诊断报告', { level: 'info', meta: { counts: { bookmarks: state.bookmarks.length } } });
    showToast('诊断报告已导出（已脱敏）');
  } catch (err) {
    showToast('诊断报告导出失败');
  }
}

export async function releaseLinkCheckPermission() {
  if (!IS_EXTENSION || !chrome.permissions?.remove) {
    showToast('仅扩展环境可管理探测权限');
    return;
  }
  let removedAny = false;
  try {
    if (await chrome.permissions.contains({ origins: LINK_CHECK_ORIGINS })) {
      removedAny = (await chrome.permissions.remove({ origins: LINK_CHECK_ORIGINS })) || removedAny;
    }
  } catch {}
  try {
    if (await chrome.permissions.contains({ permissions: EXTRA_OPTIONAL_PERMISSIONS })) {
      removedAny = (await chrome.permissions.remove({ permissions: EXTRA_OPTIONAL_PERMISSIONS })) || removedAny;
    }
  } catch {}
  showToast(removedAny ? '已释放敏感权限：全网探测与浏览器书签读取' : '当前未授予敏感权限');
  refreshMaintenanceUI();
}

export async function refreshMaintenanceUI() {
  document.getElementById('dcDangerBox')?.classList.add('hidden');
  const arrow = document.getElementById('dcDangerArrow');
  if (arrow) {
    arrow.innerHTML = icon('arrow-down');
    arrow.classList.remove('rotate-180');
  }

  const resetBtn = document.getElementById('dcResetBtn');
  if (resetBtn) {
    resetBtn.innerHTML = INITIAL_BOOKMARKS.length > 0
      ? `${icon('refresh')} 恢复默认（${INITIAL_BOOKMARKS.length} 条）`
      : `${icon('refresh')} 恢复默认`;
  }

  const releaseBtn = document.getElementById('dcReleasePermBtn');
  if (releaseBtn) {
    let granted = false;
    if (IS_EXTENSION && chrome.permissions?.contains) {
      try {
        granted = await chrome.permissions.contains({ origins: LINK_CHECK_ORIGINS });
        if (!granted) granted = await chrome.permissions.contains({ permissions: EXTRA_OPTIONAL_PERMISSIONS });
      } catch {}
    }
    releaseBtn.classList.toggle('hidden', !granted);
  }

  const chromeImportBtn = document.getElementById('dcImportChromeBmBtn');
  if (chromeImportBtn) chromeImportBtn.classList.toggle('hidden', !IS_EXTENSION);

  const snapBtn = document.getElementById('dcRestoreSnapshotBtn');
  const snapText = document.getElementById('dcRestoreSnapshotText');
  if (!snapBtn) return;
  const saved = await storeGetAll([PRE_RESET_SNAPSHOT_KEY]);
  const snap = saved[PRE_RESET_SNAPSHOT_KEY];
  if (snap && Array.isArray(snap.bookmarks) && snap.bookmarks.length > 0) {
    const tStr = snap.savedAt
      ? new Date(snap.savedAt).toLocaleString([], { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
      : '';
    if (snapText) snapText.textContent = `恢复重置前快照 (${snap.bookmarks.length} 条${tStr ? ' · ' + tStr : ''})`;
    snapBtn.classList.remove('hidden');
  } else {
    snapBtn.classList.add('hidden');
  }
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(updateDataCenterScrollFade);
}

const DC_TAB_IDS = ['sync', 'import', 'health', 'maintain'];
let dcActiveTab = 'sync';
let dcTabsApi = null;
let dcTabsBound = false;

export function activateDataCenterTab(tabId) {
  const next = DC_TAB_IDS.includes(tabId) ? tabId : 'sync';
  dcActiveTab = next;
  const tabs = document.querySelectorAll('#dcTabs .dc-tab');
  tabs.forEach(tab => {
    const active = tab.getAttribute('data-dc-tab') === next;
    tab.classList.toggle('dc-tab-active', active);
    tab.setAttribute('aria-selected', String(active));
    tab.setAttribute('tabindex', active ? '0' : '-1');
  });
  DC_TAB_IDS.forEach(id => {
    document.getElementById(`dcPanel${id[0].toUpperCase()}${id.slice(1)}`)?.classList.toggle('hidden', id !== next);
  });
  if (dcTabsApi?.position) dcTabsApi.position();
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(updateDataCenterScrollFade);
  updateDataCenterScrollFade();
}

function bindDataCenterTabs() {
  const container = document.getElementById('dcTabs');
  if (!container || dcTabsBound) return;
  dcTabsBound = true;
  dcTabsApi = enhanceGlassTabs(container, { itemSelector: '.dc-tab', activeClass: 'dc-tab-active' });
  container.addEventListener('click', e => {
    const tab = e.target.closest('.dc-tab');
    if (tab) activateDataCenterTab(tab.getAttribute('data-dc-tab'));
  });
  container.addEventListener('keydown', e => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    const idx = DC_TAB_IDS.indexOf(dcActiveTab);
    let nextIdx = idx;
    if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + DC_TAB_IDS.length) % DC_TAB_IDS.length;
    else if (e.key === 'ArrowRight') nextIdx = (idx + 1) % DC_TAB_IDS.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = DC_TAB_IDS.length - 1;
    const nextTab = DC_TAB_IDS[nextIdx];
    activateDataCenterTab(nextTab);
    container.querySelector(`[data-dc-tab="${nextTab}"]`)?.focus();
  });
}

let dcScrollFadeBound = false;

export function updateDataCenterScrollFade() {
  const body = document.getElementById('dcScrollBody');
  const fade = document.getElementById('dcScrollFade');
  if (!body || !fade) return;
  const atBottom = body.scrollTop + body.clientHeight >= body.scrollHeight - 4;
  const noScroll = body.scrollHeight <= body.clientHeight + 1;
  fade.classList.toggle('is-hidden', atBottom || noScroll);
}

function bindDataCenterScrollFade() {
  const body = document.getElementById('dcScrollBody');
  if (!body || dcScrollFadeBound) return;
  dcScrollFadeBound = true;
  body.addEventListener('scroll', updateDataCenterScrollFade, { passive: true });
  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(updateDataCenterScrollFade);
    ro.observe(body);
  }
}

export function openDataCenterModal() {
  const el = document.getElementById('dcTotalCount');
  if (el) el.textContent = `${state.bookmarks.length} 个书签`;
  const report = document.getElementById('duplicateReportBox');
  if (report) { report.innerHTML = ''; report.classList.add('hidden'); }
  populateSyncModalFields();
  refreshMaintenanceUI();
  bindDataCenterScrollFade();
  bindDataCenterTabs();
  document.getElementById('dataCenterModal')?.classList.remove('hidden');
  activateDataCenterTab('sync');
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(updateDataCenterScrollFade);
  setTimeout(updateDataCenterScrollFade, 80);
}

export function scanDuplicateBookmarks() {
  abortRunningLinkCheck();
  const box = document.getElementById('duplicateReportBox');
  if (!box) return;
  const map = new Map();
  state.bookmarks.forEach(bm => {
    const key = canonicalUrlKey(bm.url);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(bm);
  });

  const dupGroups = Array.from(map.values()).filter(arr => arr.length > 1);
  box.classList.remove('hidden');

  if (dupGroups.length === 0) {
    box.innerHTML = `<div class="text-center py-2 text-emerald-500 font-semibold">${icon('check-circle')} 未发现重复网址（共 ${state.bookmarks.length} 个书签）</div>`;
    return;
  }

  const dupTotal = dupGroups.reduce((acc, g) => acc + (g.length - 1), 0);
  box.innerHTML = `
    <div class="flex items-center justify-between pb-1.5 border-b border-slate-200/70 dark:border-slate-700/70">
      <span class="font-bold text-amber-500">发现 ${dupGroups.length} 组重复（共 ${dupTotal} 条冗余）</span>
      <button type="button" data-dup-clean-all="1" class="px-2.5 py-1 rounded-lg bg-rose-500 hover:bg-rose-400 text-white text-[11px] font-bold transition">${icon('broom')} 去重</button>
    </div>
    ${dupGroups.map(g => `
      <div class="space-y-1 py-1 border-b border-slate-200/40 dark:border-slate-800 last:border-0">
        <div class="font-mono text-[10px] text-slate-400 truncate">${escapeHtml(g[0].url)}</div>
        ${g.map((item, idx) => `
          <div class="flex items-center justify-between gap-2 pl-2">
            <span class="truncate">${idx === 0 ? `${icon('check-circle')} 保留：` : `${icon('warning')} 重复：`}${escapeHtml(item.title)} <span class="text-slate-400">(${escapeHtml(item.group)})</span></span>
            ${idx > 0 ? `<button type="button" data-dup-del-id="${escapeHtml(item.id)}" class="text-rose-500 hover:underline shrink-0">删除</button>` : ''}
          </div>
        `).join('')}
      </div>
    `).join('')}
  `;
}
