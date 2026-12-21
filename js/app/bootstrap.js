/* ==========================================================================
   应用启动入口：初始化流程、DOMContentLoaded 与全局错误诊断
   ========================================================================== */

import { DEFAULT_WEATHER_CITY, getAppVersion, KEYS } from '../shared/constants.js';
import { logEvent } from '../shared/diagnostics.js';
import { prunePrompts, pruneTodos } from '../shared/net.js';
import { hydrateIcons } from '../shared/svg-icons.js';
import { sanitizeBookmarksList } from '../shared/url-utils.js';
import { bindExtensionStorageWatcher, commandPalette, flushPendingChangesAndSync } from './app-runtime.js';
import { initCalendar } from './calendar.js';
import { bindContentEvents } from './events-content.js';
import { bindGlobalEvents } from './events-global.js';
import { bindModalEvents } from './events-modals.js';
import { bindShellEvents } from './events-shell.js';
import { initIconCache, loadOfflineIconDictionary, localizeRemoteCustomIcons, preloadFirstScreenIcons, stripRedundantDictionaryIcons } from './icons.js';
import { initLiquidGlass } from './liquid-glass.js';
import { runAppMigrations } from './migrations.js';
import { switchSpace } from './render.js';
import { readSessionToken } from './session-token.js';
import { INITIAL_BOOKMARKS, INITIAL_SPACE_GROUPS, IS_EXTENSION, state } from './state.js';
import { absorbPendingSaves, saveCoreState, storeGetAll, writeStoreInternal } from './storage.js';
import { autoSyncOnStartup, showSyncConflictBanner, updateSyncBadgeUI } from './sync.js';
import { initClockAndCNY, initWeather, renderTodoList, switchNoteTab, updateMemoCount } from './telemetry.js';
import { applyRightPanelUI, applyThemeUI, bindOverlayInert, initBrandLogo, setAccentColor, showToast } from './ui-utils.js';

export async function initApp() {
  hydrateIcons(document);
  const badgeEl = document.getElementById('storageStatusBadge');
  if (badgeEl) {
    badgeEl.textContent = IS_EXTENSION ? 'Chrome 扩展本地存储 (chrome.storage.local)' : '浏览器本地存储 (localStorage)';
  }
  const versionBadge = document.getElementById('appVersionBadge');
  if (versionBadge) {
    const ver = getAppVersion();
    versionBadge.textContent = `v${ver.split('.').slice(0, 2).join('.')}`;
  }

  await loadOfflineIconDictionary();
  const saved = await storeGetAll(Object.values(KEYS));

  // 首次无本地主题记录时跟随系统 prefers-color-scheme，之后以用户手动切换为准
  const savedTheme = saved[KEYS.theme];
  const prefersDark = typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-color-scheme: dark)').matches
    : true;
  applyThemeUI(savedTheme === 'light' || savedTheme === 'dark' ? savedTheme : (prefersDark ? 'dark' : 'light'));
  setAccentColor(saved[KEYS.accent] || 'indigo', false, true);
  state.isRightPanelCollapsed = saved[KEYS.rightPanel] === 'collapsed';
  applyRightPanelUI();
  initBrandLogo(saved[KEYS.customLogo] || '');

  if (Array.isArray(saved[KEYS.bookmarks]) && saved[KEYS.bookmarks].length > 0 && saved[KEYS.bookmarks][0].space) {
    state.bookmarks = sanitizeBookmarksList(saved[KEYS.bookmarks]);
    if (!saved[KEYS.initialized]) writeStoreInternal({ [KEYS.initialized]: true });
  } else if (Array.isArray(saved[KEYS.bookmarks]) && saved[KEYS.bookmarks].length === 0 && saved[KEYS.initialized]) {
    state.bookmarks = [];
  } else {
    state.bookmarks = JSON.parse(JSON.stringify(INITIAL_BOOKMARKS));
    writeStoreInternal({ [KEYS.bookmarks]: state.bookmarks, [KEYS.initialized]: true });
  }

  if (saved[KEYS.spaceGroups] && typeof saved[KEYS.spaceGroups] === 'object') {
    state.spaceGroups = { ...JSON.parse(JSON.stringify(INITIAL_SPACE_GROUPS)), ...saved[KEYS.spaceGroups] };
  } else {
    state.spaceGroups = JSON.parse(JSON.stringify(INITIAL_SPACE_GROUPS));
    writeStoreInternal({ [KEYS.spaceGroups]: state.spaceGroups });
  }

  state.tombstones = (saved[KEYS.tombstones] && typeof saved[KEYS.tombstones] === 'object') ? saved[KEYS.tombstones] : {};

  if (Array.isArray(saved[KEYS.pendingSaves]) && saved[KEYS.pendingSaves].length > 0) {
    const merged = absorbPendingSaves(saved[KEYS.pendingSaves]);
    writeStoreInternal({ [KEYS.pendingSaves]: [] });
    if (merged > 0) saveCoreState(false);
  }

  await initIconCache();

  state.collapsedGroups = (saved[KEYS.collapsed] && typeof saved[KEYS.collapsed] === 'object') ? saved[KEYS.collapsed] : {};
  state.recentVisits = Array.isArray(saved[KEYS.recentVisits]) ? saved[KEYS.recentVisits] : [];
  state.visitStats = (saved[KEYS.visitStats] && typeof saved[KEYS.visitStats] === 'object') ? saved[KEYS.visitStats] : {};
  state.todos = pruneTodos(Array.isArray(saved[KEYS.todos]) ? saved[KEYS.todos] : []);
  state.prompts = prunePrompts(Array.isArray(saved[KEYS.prompts]) ? saved[KEYS.prompts] : []);
  state.weatherCacheMap = (saved[KEYS.weatherCache] && typeof saved[KEYS.weatherCache] === 'object') ? saved[KEYS.weatherCache] : {};

  // 统一 Schema 版本迁移（v1 图标迁移 / v2 集合规范化 / v3 同步元数据基线），失败自动回滚
  const migrationResult = await runAppMigrations(saved);
  state.schemaVersion = migrationResult.version;
  if (migrationResult.failed) {
    showToast('数据迁移未完成，已回滚并保留原数据', { duration: 4500 });
  }

  if (saved[KEYS.ghSync] && typeof saved[KEYS.ghSync] === 'object') {
    state.ghSyncConfig = {
      token: '',
      gistId: '',
      autoSync: true,
      lastSyncAt: 0,
      lastRemoteUpdatedAt: 0,
      lastRemoteEtag: '',
      lastRemoteRevision: '',
      tokenSessionOnly: saved[KEYS.tokenSessionOnly] === true,
      ...saved[KEYS.ghSync]
    };
  }
  state.ghSyncConfig.tokenSessionOnly = saved[KEYS.tokenSessionOnly] === true;
  if (state.ghSyncConfig.tokenSessionOnly) {
    const sessionToken = await readSessionToken();
    state.ghSyncConfig.token = sessionToken || '';
    if (saved[KEYS.ghSync]?.token) {
      writeStoreInternal({ [KEYS.ghSync]: { ...saved[KEYS.ghSync], token: '' } });
    }
  }
  state.localUpdatedAt = typeof saved[KEYS.updatedAt] === 'number' ? saved[KEYS.updatedAt] : 0;

  if (saved[KEYS.syncConflict]) showSyncConflictBanner(saved[KEYS.syncConflict]);

  stripRedundantDictionaryIcons(true);

  const memoArea = document.getElementById('quickMemoArea');
  const savedMemo = typeof saved[KEYS.memo] === 'string' ? saved[KEYS.memo] : '';
  if (memoArea) memoArea.value = savedMemo;
  updateMemoCount(savedMemo);
  renderTodoList();
  switchNoteTab(saved[KEYS.noteTab] || 'memo', false);

  bindShellEvents();
  bindContentEvents();
  bindModalEvents();
  bindGlobalEvents({ commandPalette, flushPendingChangesAndSync });
  bindExtensionStorageWatcher();

  const urlQ = new URLSearchParams(window.location.search).get('q');
  if (urlQ && urlQ.trim()) {
    const sInput = document.getElementById('searchInput');
    if (sInput) sInput.value = urlQ.trim();
    state.searchQuery = urlQ.trim();
    state.kbdSelectedIndex = 0;
    document.getElementById('clearSearchBtn')?.classList.remove('hidden');
  }

  // 首屏渲染前预热当前空间前 18 个自定义图标（60ms 短超时，不阻塞首屏）
  await preloadFirstScreenIcons({ limit: 18, timeoutMs: 60 });
  switchSpace('home', 'all');
  bindOverlayInert();
  initLiquidGlass();
  initClockAndCNY();
  initCalendar();
  initWeather(saved[KEYS.city] || DEFAULT_WEATHER_CITY);
  updateSyncBadgeUI();
  autoSyncOnStartup();

  if (state.bookmarks.length === 0 && INITIAL_BOOKMARKS.length === 0) {
    showToast('未检测到 js/default-bookmarks.js，请确认文件位于 js/ 目录并在 index.html 中引入', { duration: 6000 });
  }
}

window.addEventListener('DOMContentLoaded', initApp);
window.addEventListener('load', () => { setTimeout(localizeRemoteCustomIcons, 1200); });
window.addEventListener('error', e => {
  logEvent('runtime', '未捕获异常', { level: 'error', meta: { message: e.message || '', source: e.filename || '', line: e.lineno || 0 } });
});
window.addEventListener('unhandledrejection', e => {
  logEvent('runtime', '未处理的 Promise 拒绝', { level: 'error', meta: { reason: String(e.reason?.message || e.reason || '') } });
});
