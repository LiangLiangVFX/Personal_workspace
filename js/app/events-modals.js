/* ==========================================================================
   事件绑定：右键菜单 / 书签与数据中心弹窗 / 工具箱 / Toast 与回到顶部
   ========================================================================== */

import { KEYS } from '../shared/constants.js';
import { canonicalUrlKey } from '../shared/url-utils.js';
import { abortRunningLinkCheck, autoDetectSiteMetadata, checkDeadLinks, clearAllLocalBookmarks, closeBookmarkImportModal, closeBookmarkModal, closeDataCenterModal, closeMoveGroupModal, confirmBookmarkImport, confirmMoveBookmarkGroup, deleteBookmark, dismissQuickSave, exportData, handleBookmarksHtmlFile, importData, importFromChromeBookmarks, mergeMissingDefaultBookmarks, openBookmarkModal, openMoveGroupModal, populateSelectGroups, releaseLinkCheckPermission, resetDefaultData, resetUiAndCaches, restorePreResetSnapshot, saveBookmark, scanDuplicateBookmarks, togglePinBookmark } from './data-center.js';
import { refreshBookmarkIcon } from './icons.js';
import { renderMainContent, renderWorkspaceViews } from './render.js';
import { state } from './state.js';
import { recordTombstones, saveCoreState, writeStoreInternal } from './storage.js';
import { getVisitStatKey, openBookmarkUrl } from './telemetry.js';
import { bindToolsEvents } from './tools.js';
import { closeCardContextMenu, showToast } from './ui-utils.js';

export function bindModalEvents() {
  // 8) 右键菜单
  document.getElementById('cardContextMenu')?.addEventListener('click', e => {
    e.stopPropagation();
    const btn = e.target.closest('[data-ctx-action]');
    if (!btn) return;
    const action = btn.getAttribute('data-ctx-action');
    const id = state.contextMenuBmId;
    closeCardContextMenu();
    const bm = state.bookmarks.find(b => b.id === id);
    if (!bm) return;
    if (action === 'open-bg') openBookmarkUrl(id, bm.url, true);
    else if (action === 'pin') togglePinBookmark(id);
    else if (action === 'copy') navigator.clipboard.writeText(bm.url).then(() => showToast('网址已复制'));
    else if (action === 'refresh-icon') refreshBookmarkIcon(id, () => renderMainContent(false));
    else if (action === 'dismiss-quick') dismissQuickSave(id);
    else if (action === 'move') openMoveGroupModal(id);
    else if (action === 'edit') openBookmarkModal(id);
    else if (action === 'delete') deleteBookmark(id);
  });

  // 9) 书签、移动分组、数据中心弹窗
  document.getElementById('bookmarkModal')?.addEventListener('click', e => { if (e.target.id === 'bookmarkModal') closeBookmarkModal(); });
  document.getElementById('closeBookmarkModalBtn')?.addEventListener('click', closeBookmarkModal);
  document.getElementById('cancelBookmarkModalBtn')?.addEventListener('click', closeBookmarkModal);
  document.getElementById('bookmarkForm')?.addEventListener('submit', saveBookmark);
  document.getElementById('bmSpaceSelect')?.addEventListener('change', e => populateSelectGroups(document.getElementById('bmGroupSelect'), e.target.value));
  document.getElementById('autoDetectBtn')?.addEventListener('click', () => autoDetectSiteMetadata(true));
  document.getElementById('bmUrl')?.addEventListener('blur', () => autoDetectSiteMetadata(false));

  document.getElementById('moveGroupModal')?.addEventListener('click', e => { if (e.target.id === 'moveGroupModal') closeMoveGroupModal(); });
  document.getElementById('closeMoveGroupModalBtn')?.addEventListener('click', closeMoveGroupModal);
  document.getElementById('cancelMoveGroupModalBtn')?.addEventListener('click', closeMoveGroupModal);
  document.getElementById('moveSpaceSelect')?.addEventListener('change', e => populateSelectGroups(document.getElementById('moveGroupSelect'), e.target.value));
  document.getElementById('confirmMoveGroupBtn')?.addEventListener('click', confirmMoveBookmarkGroup);

  document.getElementById('dataCenterModal')?.addEventListener('click', e => { if (e.target.id === 'dataCenterModal') closeDataCenterModal(); });
  document.getElementById('closeDataCenterModalBtn')?.addEventListener('click', closeDataCenterModal);
  document.getElementById('closeDataCenterFooterBtn')?.addEventListener('click', closeDataCenterModal);
  document.getElementById('dcExportBtn')?.addEventListener('click', exportData);
  document.getElementById('importFile')?.addEventListener('change', e => { importData(e.target.files?.[0]); e.target.value = ''; });
  document.getElementById('bookmarksHtmlFile')?.addEventListener('change', e => {
    const file = e.target.files?.[0];
    e.target.value = '';
    handleBookmarksHtmlFile(file);
  });
  document.getElementById('bookmarkImportModal')?.addEventListener('click', e => { if (e.target.id === 'bookmarkImportModal') closeBookmarkImportModal(); });
  document.getElementById('biCloseBtn')?.addEventListener('click', closeBookmarkImportModal);
  document.getElementById('biCancelBtn')?.addEventListener('click', closeBookmarkImportModal);
  document.getElementById('biConfirmBtn')?.addEventListener('click', confirmBookmarkImport);
  document.getElementById('biGroupMode')?.addEventListener('change', e => {
    document.getElementById('biSingleGroupWrap')?.classList.toggle('hidden', e.target.value !== 'single');
  });
  const shortcutHelpModal = document.getElementById('shortcutHelpModal');
  const closeShortcutHelp = () => shortcutHelpModal?.classList.add('hidden');
  shortcutHelpModal?.addEventListener('click', e => { if (e.target.id === 'shortcutHelpModal') closeShortcutHelp(); });
  document.getElementById('shortcutHelpCloseBtn')?.addEventListener('click', closeShortcutHelp);
  document.getElementById('dcScanDupBtn')?.addEventListener('click', scanDuplicateBookmarks);
  document.getElementById('dcCheckLinksBtn')?.addEventListener('click', checkDeadLinks);
  document.getElementById('dcMergeDefaultBtn')?.addEventListener('click', mergeMissingDefaultBookmarks);
  document.getElementById('dcResetUiBtn')?.addEventListener('click', resetUiAndCaches);
  document.getElementById('dcRestoreSnapshotBtn')?.addEventListener('click', restorePreResetSnapshot);
  document.getElementById('dcReleasePermBtn')?.addEventListener('click', releaseLinkCheckPermission);
  document.getElementById('dcImportChromeBmBtn')?.addEventListener('click', importFromChromeBookmarks);
  document.getElementById('dcDangerToggleBtn')?.addEventListener('click', () => {
    const box = document.getElementById('dcDangerBox');
    const arrow = document.getElementById('dcDangerArrow');
    if (!box) return;
    const hidden = box.classList.toggle('hidden');
    if (arrow) arrow.textContent = hidden ? '▾' : '▴';
  });
  document.getElementById('dcResetBtn')?.addEventListener('click', resetDefaultData);
  document.getElementById('dcClearAllBtn')?.addEventListener('click', clearAllLocalBookmarks);

  document.getElementById('duplicateReportBox')?.addEventListener('click', e => {
    if (e.target.closest('[data-dead-stop]')) {
      abortRunningLinkCheck();
      showToast('已停止体检');
      return;
    }
    const openDead = e.target.closest('[data-dead-open-url]');
    if (openDead) {
      window.open(openDead.getAttribute('data-dead-open-url'), '_blank', 'noopener,noreferrer');
      return;
    }
    const delDead = e.target.closest('[data-dead-del-id]');
    if (delDead) {
      const id = delDead.getAttribute('data-dead-del-id');
      const row = delDead.closest('[data-dead-row]') || delDead.closest('.flex.items-center.justify-between');
      const level = row?.getAttribute('data-dead-level');
      deleteBookmark(id);
      document.getElementById('dcTotalCount').textContent = `${state.bookmarks.length} 个书签`;
      const badgeMap = { dead: 'deadCountBadge', verify: 'verifyCountBadge', slow: 'slowCountBadge' };
      const badgeEl = badgeMap[level] ? document.getElementById(badgeMap[level]) : null;
      if (badgeEl) badgeEl.textContent = String(Math.max(0, parseInt(badgeEl.textContent || '0', 10) - 1));
      row?.remove();
      return;
    }
    if (e.target.closest('[data-dup-clean-all]')) {
      const seen = new Set();
      const removedIds = new Set();
      state.bookmarks = state.bookmarks.filter(bm => {
        const k = canonicalUrlKey(bm.url);
        if (seen.has(k)) { removedIds.add(bm.id); return false; }
        seen.add(k);
        return true;
      });
      if (removedIds.size > 0) {
        const removedUrls = state.recentVisits.filter(r => removedIds.has(r.id)).map(r => r.url).filter(Boolean);
        state.recentVisits = state.recentVisits.filter(r => !removedIds.has(r.id));
        writeStoreInternal({ [KEYS.recentVisits]: state.recentVisits });
        if (state.visitStats && typeof state.visitStats === 'object') {
          removedUrls.forEach(u => { const k = getVisitStatKey(u); if (k) delete state.visitStats[k]; });
          writeStoreInternal({ [KEYS.visitStats]: state.visitStats });
        }
        saveCoreState();
        document.getElementById('dcTotalCount').textContent = `${state.bookmarks.length} 个书签`;
        renderWorkspaceViews({ preserveScroll: true }); scanDuplicateBookmarks();
        showToast(`已清理 ${removedIds.size} 条重复书签`);
      }
      return;
    }
    const delOne = e.target.closest('[data-dup-del-id]');
    if (delOne) {
      const id = delOne.getAttribute('data-dup-del-id');
      const removed = state.bookmarks.find(b => b.id === id);
      state.bookmarks = state.bookmarks.filter(b => b.id !== id);
      if (removed && !state.bookmarks.some(b => canonicalUrlKey(b.url) === canonicalUrlKey(removed.url))) {
        recordTombstones([removed.url]);
      }
      state.recentVisits = state.recentVisits.filter(r => r.id !== id);
      writeStoreInternal({ [KEYS.recentVisits]: state.recentVisits });
      if (removed?.url && state.visitStats && typeof state.visitStats === 'object') {
        const k = getVisitStatKey(removed.url);
        if (k && k in state.visitStats) { delete state.visitStats[k]; writeStoreInternal({ [KEYS.visitStats]: state.visitStats }); }
      }
      saveCoreState();
      document.getElementById('dcTotalCount').textContent = `${state.bookmarks.length} 个书签`;
      renderWorkspaceViews({ preserveScroll: true }); scanDuplicateBookmarks();
      showToast('已移除重复书签');
    }
  });

  // 10) 工具箱事件委托
  bindToolsEvents();

}
