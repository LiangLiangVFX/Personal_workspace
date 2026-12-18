/* ==========================================================================
   管理模式与拖拽排序、跨空间/分组移动引擎
   ========================================================================== */

import { state } from './state.js';
import { getGroupsForSpace, saveCoreState } from './storage.js';
import { renderWorkspaceViews } from './render.js';
import { showToast } from './ui-utils.js';
import { splitEmojiPrefix } from '../shared/svg-icons.js';

export function clearAllDragClasses() {
  document.querySelectorAll('.dragging-card, .drag-over-card, .nav-drop-target, .section-drop-target, .group-dragging').forEach(el => {
    el.classList.remove('dragging-card', 'drag-over-card', 'nav-drop-target', 'section-drop-target', 'group-dragging');
  });
}

export function finishDragUpdate(toastMsg) {
  state.draggedBookmarkId = null;
  state.draggedGroupInfo = null;
  clearAllDragClasses();
  saveCoreState();
  renderWorkspaceViews({ preserveScroll: true });
  if (toastMsg) showToast(toastMsg);
}

export function moveBookmarkTo(bmId, targetSpace, targetGroup) {
  const bm = state.bookmarks.find(b => b.id === bmId);
  if (!bm) return;
  if (bm.space === targetSpace && bm.group === targetGroup) return;
  bm.space = targetSpace;
  bm.group = targetGroup;
  bm.updatedAt = Date.now();
  if (!state.spaceGroups[targetSpace]) state.spaceGroups[targetSpace] = [];
  if (!state.spaceGroups[targetSpace].includes(targetGroup)) state.spaceGroups[targetSpace].push(targetGroup);
  finishDragUpdate(`已将「${bm.title}」移至「${splitEmojiPrefix(targetGroup).text || targetGroup}」`);
}

export function toggleEditMode() {
  state.isEditMode = !state.isEditMode;
  document.body.classList.toggle('edit-mode', state.isEditMode);
  const textEl = document.getElementById('editModeText');
  const btnEl = document.getElementById('editModeBtn');
  const bannerEl = document.getElementById('editModeBanner');
  const logoOverlay = document.getElementById('brandLogoEditOverlay');

  if (textEl) textEl.textContent = state.isEditMode ? '退出管理' : '管理模式';
  if (btnEl) {
    btnEl.className = state.isEditMode
      ? 'px-2.5 py-2 rounded-xl bg-amber-500 text-white text-xs font-bold flex items-center justify-center gap-1 transition-all shadow-sm shadow-amber-500/30'
      : 'px-2.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800/90 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold flex items-center justify-center gap-1 transition-all border border-slate-200/70 dark:border-slate-700/70';
  }
  if (bannerEl) bannerEl.classList.toggle('hidden', !state.isEditMode);
  if (logoOverlay) logoOverlay.classList.toggle('hidden', !state.isEditMode);

  renderWorkspaceViews({ preserveScroll: true });
  showToast(state.isEditMode ? '已进入管理模式：可拖拽排序、调整分组顺序或跨空间移动' : '已退出管理模式，更改已保存');
}

/** 卡片拖拽排序（HTML5 DnD 与触屏 Pointer 拖拽共用） */
export function reorderBookmarkTo(draggedId, targetBmId) {
  const fromIdx = state.bookmarks.findIndex(b => b.id === draggedId);
  const toIdx = state.bookmarks.findIndex(b => b.id === targetBmId);
  if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return false;
  const [movedItem] = state.bookmarks.splice(fromIdx, 1);
  const targetItem = state.bookmarks.find(b => b.id === targetBmId);
  const isVirtualView = state.currentSpace === 'home' || !!state.searchQuery.trim();
  if (!isVirtualView && targetItem) {
    movedItem.space = targetItem.space;
    movedItem.group = targetItem.group;
  }
  movedItem.updatedAt = Date.now();
  const newToIdx = state.bookmarks.findIndex(b => b.id === targetBmId);
  state.bookmarks.splice(fromIdx < toIdx ? newToIdx + 1 : newToIdx, 0, movedItem);
  finishDragUpdate(`已调整「${movedItem.title}」的顺序`);
  return true;
}

/**
 * 触屏 / 触控笔 Pointer Events 拖拽排序（管理模式）
 * 鼠标仍走原生 HTML5 Drag & Drop；触屏设备通过 pointerdown/move/up 支持卡片排序与分组调序
 */
export function bindPointerDrag(container) {
  if (!container) return;
  let drag = null;

  const clearHover = () => {
    container.querySelectorAll('.drag-over-card, .nav-drop-target, .section-drop-target').forEach(el => {
      el.classList.remove('drag-over-card', 'nav-drop-target', 'section-drop-target');
    });
  };

  container.addEventListener('pointerdown', e => {
    if (!state.isEditMode || e.pointerType === 'mouse') return;
    if (e.target.closest('button, a, input, textarea, select')) return;
    const card = e.target.closest('.bookmark-card[data-bm-id]');
    if (card) {
      drag = { kind: 'bookmark', id: card.getAttribute('data-bm-id'), startX: e.clientX, startY: e.clientY, active: false, el: card, pointerId: e.pointerId };
      return;
    }
    const groupBtn = e.target.closest('[data-drag-group-name]');
    if (groupBtn) {
      drag = {
        kind: 'group',
        spaceId: groupBtn.getAttribute('data-drag-group-space'),
        name: groupBtn.getAttribute('data-drag-group-name'),
        startX: e.clientX,
        startY: e.clientY,
        active: false,
        el: groupBtn,
        pointerId: e.pointerId
      };
    }
  });

  container.addEventListener('pointermove', e => {
    if (!drag) return;
    if (!drag.active) {
      if (Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) < 8) return;
      drag.active = true;
      drag.el.classList.add(drag.kind === 'group' ? 'group-dragging' : 'dragging-card');
      try { drag.el.setPointerCapture?.(drag.pointerId); } catch {}
    }
    e.preventDefault();
    clearHover();
    const under = document.elementFromPoint(e.clientX, e.clientY);
    if (!under) return;
    if (drag.kind === 'bookmark') {
      const card = under.closest('.bookmark-card[data-bm-id]');
      if (card && card.getAttribute('data-bm-id') !== drag.id) {
        card.classList.add('drag-over-card');
        return;
      }
      const dropEl = under.closest('[data-drop-type]');
      if (dropEl) {
        dropEl.classList.add('nav-drop-target');
        return;
      }
      const sec = under.closest('[data-drop-section-group]');
      if (sec) sec.classList.add('section-drop-target');
    } else {
      const g = under.closest('[data-drag-group-name]');
      if (g && g.getAttribute('data-drag-group-name') !== drag.name) g.classList.add('nav-drop-target');
    }
  });

  const finish = e => {
    if (!drag) return;
    const d = drag;
    drag = null;
    clearHover();
    if (!d.active) return;
    try { d.el.releasePointerCapture?.(d.pointerId); } catch {}
    const under = document.elementFromPoint(e.clientX, e.clientY);
    if (!under) { clearAllDragClasses(); return; }

    if (d.kind === 'bookmark') {
      const card = under.closest('.bookmark-card[data-bm-id]');
      if (card && card.getAttribute('data-bm-id') !== d.id) {
        if (card.closest('[data-non-sortable="1"]')) {
          clearAllDragClasses();
          showToast('此区域按规则排序，可拖至左侧分组或顶部空间');
          return;
        }
        reorderBookmarkTo(d.id, card.getAttribute('data-bm-id'));
        return;
      }
      const dropEl = under.closest('[data-drop-type]');
      if (dropEl) {
        const type = dropEl.getAttribute('data-drop-type');
        if (type === 'group') {
          moveBookmarkTo(d.id, dropEl.getAttribute('data-drop-space'), dropEl.getAttribute('data-drop-group'));
        } else if (type === 'space') {
          const sp = dropEl.getAttribute('data-drop-space');
          const groups = getGroupsForSpace(sp);
          moveBookmarkTo(d.id, sp, groups[0] || '📁 默认分组');
        } else if (type === 'pin') {
          const bm = state.bookmarks.find(b => b.id === d.id);
          if (bm) {
            bm.pinned = true;
            bm.updatedAt = Date.now();
            finishDragUpdate(`已将「${bm.title}」置顶到首页`);
            return;
          }
        }
        clearAllDragClasses();
        return;
      }
      const sec = under.closest('[data-drop-section-group]');
      if (sec) {
        moveBookmarkTo(d.id, sec.getAttribute('data-drop-section-space'), sec.getAttribute('data-drop-section-group'));
        return;
      }
      clearAllDragClasses();
      return;
    }

    // 分组触屏调序
    const g = under.closest('[data-drag-group-name]');
    if (g && g.getAttribute('data-drag-group-name') !== d.name && g.getAttribute('data-drag-group-space') === d.spaceId) {
      const list = getGroupsForSpace(d.spaceId);
      const fromIdx = list.indexOf(d.name);
      const toIdx = list.indexOf(g.getAttribute('data-drag-group-name'));
      if (fromIdx > -1 && toIdx > -1) {
        list.splice(fromIdx, 1);
        list.splice(toIdx, 0, d.name);
        state.spaceGroups[d.spaceId] = list;
        finishDragUpdate(`已调整分组「${d.name}」的顺序`);
        return;
      }
    }
    clearAllDragClasses();
  };

  container.addEventListener('pointerup', finish);
  container.addEventListener('pointercancel', () => {
    drag = null;
    clearAllDragClasses();
  });
}

export function bindNavDropDelegation(container) {
  if (!container) return;
  container.addEventListener('dragover', e => {
    if (!state.isEditMode || (!state.draggedBookmarkId && !state.draggedGroupInfo)) return;
    if (e.target.closest('[data-drop-type]')) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
    }
  });
  container.addEventListener('dragenter', e => {
    if (!state.isEditMode || (!state.draggedBookmarkId && !state.draggedGroupInfo)) return;
    const target = e.target.closest('[data-drop-type]');
    if (target) target.classList.add('nav-drop-target');
  });
  container.addEventListener('dragleave', e => {
    const target = e.target.closest('[data-drop-type]');
    if (target && !target.contains(e.relatedTarget)) target.classList.remove('nav-drop-target');
  });
  container.addEventListener('drop', e => {
    if (!state.isEditMode) return;
    const target = e.target.closest('[data-drop-type]');
    if (!target) return;
    e.preventDefault();
    e.stopPropagation();
    target.classList.remove('nav-drop-target');
    const type = target.getAttribute('data-drop-type');

    if (type === 'group') {
      const sp = target.getAttribute('data-drop-space');
      const gr = target.getAttribute('data-drop-group');
      if (state.draggedGroupInfo && state.draggedGroupInfo.spaceId === sp) {
        const srcName = state.draggedGroupInfo.groupName;
        if (srcName === gr) return;
        const list = getGroupsForSpace(sp);
        const fromIdx = list.indexOf(srcName);
        const toIdx = list.indexOf(gr);
        if (fromIdx === -1 || toIdx === -1) return;
        list.splice(fromIdx, 1);
        list.splice(toIdx, 0, srcName);
        state.spaceGroups[sp] = list;
        finishDragUpdate(`已调整分组「${srcName}」的顺序`);
      } else if (state.draggedBookmarkId) {
        moveBookmarkTo(state.draggedBookmarkId, sp, gr);
      }
    } else if (type === 'space' && state.draggedBookmarkId) {
      const sp = target.getAttribute('data-drop-space');
      const groups = getGroupsForSpace(sp);
      moveBookmarkTo(state.draggedBookmarkId, sp, groups[0] || '📁 默认分组');
    } else if (type === 'pin' && state.draggedBookmarkId) {
      const bm = state.bookmarks.find(b => b.id === state.draggedBookmarkId);
      if (bm) {
        bm.pinned = true;
        bm.updatedAt = Date.now();
        finishDragUpdate(`已将「${bm.title}」置顶到首页`);
      }
    }
  });
}
