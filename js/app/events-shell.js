/* ==========================================================================
   事件绑定：左栏控件 / 云同步配置 / 搜索舱与热门快筛
   ========================================================================== */

import { KEYS } from '../shared/constants.js';
import { commandPalette, searchHandlers } from './app-runtime.js';
import { exportDiagnosticReport, openBookmarkModal, openDataCenterModal } from './data-center.js';
import { toggleEditMode } from './dnd.js';
import { promptAddGroup, switchSpace, toggleRightPanel } from './render.js';
import { clearSearchQuiet } from './search.js';
import { state } from './state.js';
import { writeStoreInternal } from './storage.js';
import { mergeConflictWithRemote, pullFromGist, pushToGist, saveGhSyncConfigFromModal } from './sync.js';
import { clearVisitTelemetry, getVisitStatKey, openBookmarkUrl, renderRecentVisitsList, toggleRecentPopover } from './telemetry.js';
import { closeRecentPopover, handleBrandLogoUpload, setAccentColor, showToast, toggleAccentPopover, toggleTheme } from './ui-utils.js';

export function bindShellEvents() {
  // 1) 左栏控件 & 云同步配置
  document.getElementById('brandLogoBtn')?.addEventListener('click', e => {
    if (state.isEditMode) { e.stopPropagation(); document.getElementById('brandLogoInput')?.click(); }
    else { clearSearchQuiet(); switchSpace('home', 'all'); }
  });
  document.getElementById('brandLogoInput')?.addEventListener('change', e => {
    handleBrandLogoUpload(e.target.files?.[0]);
    e.target.value = '';
  });
  document.getElementById('addGroupBtn')?.addEventListener('click', promptAddGroup);
  document.getElementById('openAddBookmarkBtn')?.addEventListener('click', () => openBookmarkModal());
  document.getElementById('editModeBtn')?.addEventListener('click', toggleEditMode);
  document.getElementById('exitEditModeBtn')?.addEventListener('click', toggleEditMode);
  document.getElementById('openDataCenterBtn')?.addEventListener('click', openDataCenterModal);
  document.getElementById('storageBadgePill')?.addEventListener('click', openDataCenterModal);

  document.getElementById('conflictMergeBtn')?.addEventListener('click', mergeConflictWithRemote);
  document.getElementById('conflictPullBtn')?.addEventListener('click', () => pullFromGist(false));
  document.getElementById('conflictForcePushBtn')?.addEventListener('click', () => pushToGist(false, true));

  const autoSaveGhInputs = () => {
    clearTimeout(state.configSaveTimer);
    state.configSaveTimer = setTimeout(() => {
      saveGhSyncConfigFromModal(false);
      const st = document.getElementById('ghSyncStatusText');
      if (st && state.ghSyncConfig.token) st.textContent = '配置已自动保存';
    }, 350);
  };
  document.getElementById('ghTokenInput')?.addEventListener('input', autoSaveGhInputs);
  document.getElementById('ghGistIdInput')?.addEventListener('input', autoSaveGhInputs);
  document.getElementById('ghAutoSyncToggle')?.addEventListener('change', () => {
    saveGhSyncConfigFromModal(false);
    showToast(state.ghSyncConfig.autoSync ? '已开启自动云同步' : '已暂停自动云同步，仍可手动上传或拉取');
  });

  document.getElementById('ghTokenSessionOnlyToggle')?.addEventListener('change', async () => {
    await saveGhSyncConfigFromModal(false);
    showToast(state.ghSyncConfig.tokenSessionOnly ? 'Token 仅在当前会话保存' : 'Token 已恢复本地持久化');
  });

  document.getElementById('ghSaveConfigBtn')?.addEventListener('click', () => saveGhSyncConfigFromModal(true));
  document.getElementById('dcExportDiagBtn')?.addEventListener('click', exportDiagnosticReport);
  document.getElementById('ghPushBtn')?.addEventListener('click', async () => { await saveGhSyncConfigFromModal(false); pushToGist(false, true); });
  document.getElementById('ghPullBtn')?.addEventListener('click', async () => { await saveGhSyncConfigFromModal(false); pullFromGist(false); });
  document.getElementById('ghCopyGistIdBtn')?.addEventListener('click', () => {
    const gid = (document.getElementById('ghGistIdInput')?.value || state.ghSyncConfig.gistId || '').trim();
    if (!gid) { showToast('请先点击「立即上传」自动生成 Gist ID'); return; }
    navigator.clipboard.writeText(gid).then(() => showToast('Gist ID 已复制'));
  });

  // 2) 搜索舱右上角图标与弹窗
  document.getElementById('searchCmdKBtn')?.addEventListener('click', () => commandPalette.open());
  document.getElementById('accentPopoverBtn')?.addEventListener('click', toggleAccentPopover);
  document.getElementById('accentColorPopover')?.addEventListener('click', e => {
    e.stopPropagation();
    const dot = e.target.closest('[data-color]');
    if (dot) setAccentColor(dot.getAttribute('data-color'));
  });
  document.getElementById('themeBtn')?.addEventListener('click', toggleTheme);
  document.getElementById('recentPopoverBtn')?.addEventListener('click', toggleRecentPopover);
  document.getElementById('recentVisitsPopover')?.addEventListener('click', e => e.stopPropagation());
  document.getElementById('closeRecentPopoverBtn')?.addEventListener('click', closeRecentPopover);
  document.getElementById('clearAllHistoryBtn')?.addEventListener('click', () => {
    if (!state.recentVisits.length && Object.keys(state.visitStats || {}).length === 0) return;
    clearVisitTelemetry();
    renderRecentVisitsList();
    showToast('已清空访问足迹');
  });
  document.getElementById('recentVisitsList')?.addEventListener('click', e => {
    const delBtn = e.target.closest('[data-recent-del-id]');
    if (delBtn) {
      e.stopPropagation();
      const delId = delBtn.getAttribute('data-recent-del-id');
      const removed = state.recentVisits.find(r => r.id === delId);
      state.recentVisits = state.recentVisits.filter(r => r.id !== delId);
      writeStoreInternal({ [KEYS.recentVisits]: state.recentVisits });
      if (removed?.url && state.visitStats && typeof state.visitStats === 'object') {
        const key = getVisitStatKey(removed.url);
        if (key && key in state.visitStats) {
          delete state.visitStats[key];
          writeStoreInternal({ [KEYS.visitStats]: state.visitStats });
        }
      }
      renderRecentVisitsList();
      return;
    }
    const openItem = e.target.closest('[data-recent-open-url]');
    if (openItem) {
      openBookmarkUrl(openItem.getAttribute('data-recent-open-id'), openItem.getAttribute('data-recent-open-url'), e.ctrlKey || e.metaKey);
    }
  });
  document.getElementById('toggleRightPanelBtn')?.addEventListener('click', toggleRightPanel);

  // 3) 搜索引擎、搜索框与热门快筛
  document.getElementById('searchEngineTabs')?.addEventListener('click', e => {
    const tab = e.target.closest('[data-engine]');
    if (tab) searchHandlers.setSearchEngine(tab.getAttribute('data-engine'));
  });
  document.getElementById('searchForm')?.addEventListener('submit', searchHandlers.handleSearchSubmit);
  const searchInput = document.getElementById('searchInput');
  searchInput?.addEventListener('compositionstart', () => { state.isSearchComposing = true; });
  searchInput?.addEventListener('compositionend', e => {
    state.isSearchComposing = false;
    searchHandlers.handleSearchInput(e.target.value);
  });
  searchInput?.addEventListener('input', e => searchHandlers.handleSearchInput(e.target.value));
  searchInput?.addEventListener('keydown', searchHandlers.handleSearchKeydown);
  document.getElementById('clearSearchBtn')?.addEventListener('click', searchHandlers.clearSearch);
  document.getElementById('hotFilterBar')?.addEventListener('click', e => {
    const tagBtn = e.target.closest('[data-quick-tag]');
    if (tagBtn) {
      const tag = tagBtn.getAttribute('data-quick-tag');
      searchHandlers.setSearchEngine('local');
      if (searchInput) searchInput.value = tag;
      searchHandlers.applySearchQueryNow(tag);
      showToast(`已筛选「${tag}」相关站点`);
      return;
    }
    const spBtn = e.target.closest('[data-quick-space]');
    if (spBtn) {
      clearSearchQuiet();
      switchSpace(spBtn.getAttribute('data-quick-space'), spBtn.getAttribute('data-quick-group') || 'all');
    }
  });

}
