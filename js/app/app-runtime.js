/* ==========================================================================
   前端应用运行时编排：搜索处理器、命令面板、存储变更监听与离开页面前同步
   ========================================================================== */

import { KEYS } from '../shared/constants.js';
import { splitEmojiPrefix } from '../shared/svg-icons.js';
import { sanitizeBookmarksList } from '../shared/url-utils.js';
import { createCommandPalette } from './command-palette.js';
import { checkDeadLinks, exportData, openDataCenterModal } from './data-center.js';
import { toggleEditMode } from './dnd.js';
import { stripRedundantDictionaryIcons } from './icons.js';
import { renderMainContent, renderSpaceDock, scheduleWorkspaceRefresh, toggleRightPanel, updateSpaceDockActiveState } from './render.js';
import { createSearchHandlers } from './search.js';
import { INITIAL_SPACE_GROUPS, IS_EXTENSION, SPACES_CONFIG, state } from './state.js';
import { absorbPendingSaves, flushStorageWrites, isInternalWritePending, saveCoreState, setStorageErrorHandler, setSyncScheduler, writeStoreInternal } from './storage.js';
import { hideSyncConflictBanner, pullFromGist, pushToGist, saveGhSyncConfigFromModal, scheduleAutoSync, showSyncConflictBanner, updateSyncBadgeUI } from './sync.js';
import { flushMemoWriteNow, openBookmarkUrl } from './telemetry.js';
import { openToolModal } from './tools.js';
import { showToast, toggleTheme } from './ui-utils.js';

setSyncScheduler(scheduleAutoSync);
setStorageErrorHandler(msg => showToast(msg, { duration: 4800 }));

let lastFlushSyncTs = 0;

export function flushPendingChangesAndSync(fromUnload = false) {
  let hasUnsyncedChange = false;
  if (state.memoWriteTimer) {
    const area = document.getElementById('quickMemoArea');
    flushMemoWriteNow(area ? area.value : '', true);
    state.localUpdatedAt = Date.now();
    writeStoreInternal({ [KEYS.updatedAt]: state.localUpdatedAt });
    hasUnsyncedChange = true;
  }
  if (state.autoSyncTimer) {
    clearTimeout(state.autoSyncTimer);
    state.autoSyncTimer = null;
    hasUnsyncedChange = true;
  }
  flushStorageWrites();

  if (hasUnsyncedChange && state.ghSyncConfig.token && state.ghSyncConfig.autoSync !== false) {
    const now = Date.now();
    if (now - lastFlushSyncTs < 500) return;
    lastFlushSyncTs = now;
    pushToGist(true, false, { keepalive: fromUnload });
  }
}

export const searchHandlers = createSearchHandlers({
  renderSpaceDock,
  syncSpaceDock: updateSpaceDockActiveState,
  renderMainContent,
  openToolModal,
  openBookmarkUrl
});

export const commandPalette = createCommandPalette({
  onCommand: id => {
    if (id === 'theme') toggleTheme();
    else if (id === 'sync-push') { saveGhSyncConfigFromModal(false).then(() => pushToGist(false, true)); }
    else if (id === 'sync-pull') { saveGhSyncConfigFromModal(false).then(() => pullFromGist(false)); }
    else if (id === 'export') exportData();
    else if (id === 'dead-links') { openDataCenterModal(); checkDeadLinks(); }
    else if (id === 'data-center') openDataCenterModal();
    else if (id === 'edit-mode') toggleEditMode();
    else if (id === 'right-panel') toggleRightPanel();
  },
  onOpenBookmark: (id, url) => openBookmarkUrl(id, url, false),
  onOpenTool: type => openToolModal(type)
});

export function bindExtensionStorageWatcher() {
  if (!IS_EXTENSION) return;

  if (chrome.runtime?.onMessage) {
    chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      if (msg?.type === 'APPLY_SEARCH_QUERY') {
        const q = (msg.query || '').trim();
        const sInput = document.getElementById('searchInput');
        searchHandlers.setSearchEngine('local');
        if (sInput) sInput.value = q;
        searchHandlers.applySearchQueryNow(q);
        sendResponse?.({ ok: true });
      }
    });
  }

  if (!chrome.storage?.onChanged) return;
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== 'local') return;
    const isInternal = key => isInternalWritePending(key);

    if (!isInternal(KEYS.syncConflict) && changes[KEYS.syncConflict]) {
      const cf = changes[KEYS.syncConflict].newValue;
      if (cf) showSyncConflictBanner(cf);
      else hideSyncConflictBanner();
    }
    if (!isInternal(KEYS.lastQuickSave) && changes[KEYS.lastQuickSave]?.newValue) {
      const qs = changes[KEYS.lastQuickSave].newValue;
      const spName = SPACES_CONFIG.find(s => s.id === qs.space)?.name || qs.space;
      const qsGroup = splitEmojiPrefix(qs.group).text || qs.group;
      showToast(qs.existed ? `「${qs.title}」已在「${spName} · ${qsGroup}」` : `已收藏「${qs.title}」至「${spName} · ${qsGroup}」`, { duration: 4000 });
    }
    if (!isInternal(KEYS.pendingSaves) && Array.isArray(changes[KEYS.pendingSaves]?.newValue) && changes[KEYS.pendingSaves].newValue.length > 0) {
      const merged = absorbPendingSaves(changes[KEYS.pendingSaves].newValue);
      writeStoreInternal({ [KEYS.pendingSaves]: [] });
      if (merged > 0) {
        saveCoreState(false);
        scheduleWorkspaceRefresh({ preserveScroll: true });
      }
    }

    // 按变更键判断是否为本页内部写入（短宽限窗口内跳过自写回环），并按变更键做局部刷新
    let needDock = false;
    let needSidebar = false;
    let needMain = false;
    if (!isInternal(KEYS.bookmarks) && Array.isArray(changes[KEYS.bookmarks]?.newValue)) {
      state.bookmarks = sanitizeBookmarksList(changes[KEYS.bookmarks].newValue);
      stripRedundantDictionaryIcons(false);
      needDock = true;
      needSidebar = true;
      needMain = true;
    }
    if (!isInternal(KEYS.spaceGroups) && changes[KEYS.spaceGroups]?.newValue) {
      state.spaceGroups = { ...JSON.parse(JSON.stringify(INITIAL_SPACE_GROUPS)), ...changes[KEYS.spaceGroups].newValue };
      needSidebar = true;
      needMain = true;
    }
    if (!isInternal(KEYS.collapsed) && changes[KEYS.collapsed]?.newValue && typeof changes[KEYS.collapsed].newValue === 'object') {
      state.collapsedGroups = changes[KEYS.collapsed].newValue;
      needMain = true;
    }
    if (!isInternal(KEYS.tombstones) && changes[KEYS.tombstones]?.newValue && typeof changes[KEYS.tombstones].newValue === 'object') {
      state.tombstones = changes[KEYS.tombstones].newValue;
    }
    if (!isInternal(KEYS.ghSync) && changes[KEYS.ghSync]?.newValue) {
      const nextCfg = { token: '', gistId: '', autoSync: true, lastSyncAt: 0, lastRemoteUpdatedAt: 0, ...changes[KEYS.ghSync].newValue };
      if (state.ghSyncConfig.tokenSessionOnly) nextCfg.token = state.ghSyncConfig.token;
      state.ghSyncConfig = nextCfg;
      updateSyncBadgeUI();
    }
    if (!isInternal(KEYS.updatedAt) && typeof changes[KEYS.updatedAt]?.newValue === 'number') {
      state.localUpdatedAt = changes[KEYS.updatedAt].newValue;
    }
    if (needDock || needSidebar || needMain) {
      scheduleWorkspaceRefresh({ dock: needDock, sidebar: needSidebar, main: needMain, preserveScroll: true });
    }
  });
}
