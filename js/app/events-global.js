/* ==========================================================================
   事件绑定：全局快捷键 / Focus Trap / 可见性与唤醒拉取 / 滚动状态
   ========================================================================== */

import { checkCalendarDateRollover } from './calendar.js';
import { closeBookmarkImportModal, closeBookmarkModal, closeDataCenterModal, closeMoveGroupModal, undoLastAction } from './data-center.js';
import { switchSpace } from './render.js';
import { clearSearchQuiet } from './search.js';
import { SPACES_CONFIG, state } from './state.js';
import { pullFromGist } from './sync.js';
import { initClockAndCNY, stopClockAndCNY } from './telemetry.js';
import { closeToolModal } from './tools.js';
import { closeAccentPopover, closeActiveDialogModal, closeCardContextMenu, closeRecentPopover } from './ui-utils.js';

export function bindGlobalEvents({ commandPalette, flushPendingChangesAndSync }) {
  const searchInput = document.getElementById('searchInput');
  const closeShortcutHelp = () => document.getElementById('shortcutHelpModal')?.classList.add('hidden');
  // 11) Toast、回到顶部、全局快捷键与唤醒拉取
  document.getElementById('toastContainer')?.addEventListener('click', e => {
    const undoBtn = e.target.closest('[data-toast-undo]');
    if (undoBtn) {
      undoLastAction();
      undoBtn.closest('.toast-animate')?.remove();
      return;
    }
    if (e.target.closest('[data-toast-close]')) e.target.closest('.toast-animate')?.remove();
  });
  document.getElementById('backToTopBtn')?.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));

  document.addEventListener('keydown', e => {
    const tag = (e.target.tagName || '').toLowerCase();
    const isTyping = tag === 'input' || tag === 'textarea' || tag === 'select' || e.target.isContentEditable;
    const dialogEl = document.getElementById('dialogModal');
    const isDialogOpen = dialogEl && !dialogEl.classList.contains('hidden');
    const modalIds = ['bookmarkModal', 'moveGroupModal', 'dataCenterModal', 'toolModal', 'bookmarkImportModal', 'shortcutHelpModal'];
    const openModalEl = isDialogOpen
      ? dialogEl
      : modalIds.map(id => document.getElementById(id)).find(el => el && !el.classList.contains('hidden'));
    const hasOpenModal = !!openModalEl || commandPalette.isOpen();

    // 模态框打开时锁定焦点循环（Focus Trap）
    if (e.key === 'Tab' && openModalEl) {
      const focusables = Array.from(
        openModalEl.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')
      ).filter(el => !el.disabled && el.offsetParent !== null);
      if (focusables.length > 0) {
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && (document.activeElement === first || !openModalEl.contains(document.activeElement))) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && (document.activeElement === last || !openModalEl.contains(document.activeElement))) {
          e.preventDefault();
          first.focus();
        }
      }
      return;
    }

    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      if (isDialogOpen) return;
      e.preventDefault();
      if (commandPalette.isOpen()) commandPalette.close();
      else commandPalette.open();
    } else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !hasOpenModal && e.key.toLowerCase() === 'z') {
      // 输入控件聚焦时把撤销权交还浏览器原生行为，避免误触发书签撤销
      const ae = document.activeElement;
      const aeTag = (ae?.tagName || '').toLowerCase();
      if (isTyping || aeTag === 'input' || aeTag === 'textarea' || aeTag === 'select' || ae?.isContentEditable) return;
      e.preventDefault(); undoLastAction();
    } else if (e.key === '?' && !isTyping && !hasOpenModal && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      document.getElementById('shortcutHelpModal')?.classList.remove('hidden');
    } else if (e.key === '/' && !isTyping && !hasOpenModal && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault(); searchInput?.focus(); searchInput?.select();
    } else if (!isTyping && !hasOpenModal && !e.ctrlKey && !e.metaKey && !e.altKey && /^[1-6]$/.test(e.key)) {
      const sp = SPACES_CONFIG[parseInt(e.key, 10) - 1];
      if (sp) { clearSearchQuiet(); switchSpace(sp.id, 'all'); }
    } else if (e.key === 'Escape') {
      if (isDialogOpen) {
        closeActiveDialogModal();
        return;
      }
      closeBookmarkModal(); closeMoveGroupModal(); closeDataCenterModal();
      closeToolModal(); closeRecentPopover(); closeAccentPopover(); closeCardContextMenu();
      closeBookmarkImportModal(); closeShortcutHelp(); commandPalette.close();
    }
  });

  document.addEventListener('click', () => { closeRecentPopover(); closeAccentPopover(); closeCardContextMenu(); });

  const checkRemoteOnWake = () => {
    if (document.visibilityState === 'hidden') return;
    if (!state.ghSyncConfig.token || !state.ghSyncConfig.gistId || !state.ghSyncConfig.autoSync) return;
    const now = Date.now();
    if (now - state.lastWakePullAt < 60000) return;
    state.lastWakePullAt = now;
    pullFromGist(true);
  };
  document.addEventListener('visibilitychange', () => {
    const hidden = document.visibilityState === 'hidden';
    document.documentElement.classList.toggle('page-hidden', hidden);
    if (hidden) {
      flushPendingChangesAndSync(true);
      stopClockAndCNY();
    } else {
      initClockAndCNY();
      checkCalendarDateRollover();
      checkRemoteOnWake();
    }
  });
  window.addEventListener('focus', checkRemoteOnWake);

  const backBtn = document.getElementById('backToTopBtn');
  let scrollRafId = 0;
  let lastShowBackBtn = null;
  window.addEventListener('scroll', () => {
    if (state.contextMenuBmId !== null) closeCardContextMenu();
    if (!backBtn || scrollRafId) return;
    scrollRafId = requestAnimationFrame(() => {
      scrollRafId = 0;
      const show = window.scrollY > 260;
      if (show === lastShowBackBtn) return;
      lastShowBackBtn = show;
      backBtn.classList.toggle('opacity-0', !show);
      backBtn.classList.toggle('pointer-events-none', !show);
      backBtn.classList.toggle('translate-y-4', !show);
      backBtn.classList.toggle('opacity-100', show);
      backBtn.classList.toggle('translate-y-0', show);
    });
  }, { passive: true });
}
