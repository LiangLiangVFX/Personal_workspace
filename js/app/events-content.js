/* ==========================================================================
   事件绑定：空间 Dock / 左侧分组 / 书签主内容区 / 仪表盘便签待办
   ========================================================================== */

import { KEYS } from '../shared/constants.js';
import { flushPendingChangesAndSync, searchHandlers } from './app-runtime.js';
import { clearAllQuickSaves, deleteBookmark, dismissQuickSave, openBookmarkModal, openMoveGroupModal, togglePinBookmark } from './data-center.js';
import { bindNavDropDelegation, bindPointerDrag, clearAllDragClasses, finishDragUpdate, moveBookmarkTo } from './dnd.js';
import { handleIconError, handleIconLoad } from './icons.js';
import { bindSpotlightContainer, deleteGroup, openCardContextMenu, renameGroup, renderMainContent, renderSingleGroupSectionHtml, switchSpace } from './render.js';
import { clearSearchQuiet, syncKeyboardHighlight } from './search.js';
import { state } from './state.js';
import { markLocalChangeAndSync, writeStoreInternal } from './storage.js';
import { addTodoItem, changeWeatherCity, fetchWeatherData, flushMemoWriteNow, handleMemoInput, initClockAndCNY, openBookmarkUrl, renderTodoList, saveTodos, stopClockAndCNY, switchNoteTab, updateMemoCount } from './telemetry.js';
import { openToolModal } from './tools.js';
import { openConfirmDialog, showToast } from './ui-utils.js';

export function bindContentEvents() {
  const searchInput = document.getElementById('searchInput');
  // 4) 底部居中玻璃空间 Dock
  const dock = document.getElementById('spaceDockBar');
  dock?.addEventListener('click', e => {
    const btn = e.target.closest('[data-dock-space]');
    if (btn) { clearSearchQuiet(); switchSpace(btn.getAttribute('data-dock-space'), 'all'); }
  });
  bindNavDropDelegation(dock);

  // 5) 左侧分组目录
  const catNav = document.getElementById('categoryNav');
  catNav?.addEventListener('click', e => {
    const opBtn = e.target.closest('[data-group-op]');
    if (opBtn) {
      e.stopPropagation();
      const op = opBtn.getAttribute('data-group-op');
      const sp = opBtn.getAttribute('data-op-space');
      const gr = opBtn.getAttribute('data-op-group');
      if (op === 'rename') renameGroup(sp, gr);
      else if (op === 'delete') deleteGroup(sp, gr);
      return;
    }
    const toolBtn = e.target.closest('[data-open-tool]');
    if (toolBtn) { openToolModal(toolBtn.getAttribute('data-open-tool')); return; }
    const navBtn = e.target.closest('[data-nav-space]');
    if (navBtn) switchSpace(navBtn.getAttribute('data-nav-space'), navBtn.getAttribute('data-nav-group') || 'all');
  });
  catNav?.addEventListener('dragstart', e => {
    if (!state.isEditMode) return;
    const btn = e.target.closest('[data-drag-group-name]');
    if (!btn) return;
    state.draggedBookmarkId = null;
    state.draggedGroupInfo = { spaceId: btn.getAttribute('data-drag-group-space'), groupName: btn.getAttribute('data-drag-group-name') };
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', 'GROUP::' + state.draggedGroupInfo.groupName);
    setTimeout(() => btn.classList.add('group-dragging'), 0);
  });
  catNav?.addEventListener('dragend', () => {
    state.draggedBookmarkId = null;
    state.draggedGroupInfo = null;
    clearAllDragClasses();
  });
  bindNavDropDelegation(catNav);
  bindPointerDrag(catNav);

  // 6) 中栏主内容区 & 右侧仪表盘事件委托
  bindSpotlightContainer(document.getElementById('rightTelemetryPanel'));
  const main = document.getElementById('mainContent');
  bindSpotlightContainer(main);
  if (main) {
    main.addEventListener('load', e => {
      if (e.target.tagName === 'IMG' && e.target.classList.contains('icon-img')) handleIconLoad(e.target);
    }, true);
    main.addEventListener('error', e => {
      if (e.target.tagName === 'IMG' && e.target.classList.contains('icon-img')) handleIconError(e.target);
    }, true);

    main.addEventListener('auxclick', e => {
      if (e.button !== 1) return;
      const bmCard = e.target.closest('.bookmark-card[data-bm-id]');
      if (!bmCard || e.target.closest('.card-action-bar')) return;
      e.preventDefault();
      const id = bmCard.getAttribute('data-bm-id');
      const bm = state.bookmarks.find(b => b.id === id);
      openBookmarkUrl(id, bm ? bm.url : bmCard.getAttribute('data-kbd-url'), true);
    });

    main.addEventListener('click', e => {
      const tagChip = e.target.closest('[data-tag-filter]');
      if (tagChip) {
        e.stopPropagation();
        const tag = tagChip.getAttribute('data-tag-filter');
        searchHandlers.setSearchEngine('local');
        if (searchInput) searchInput.value = `#${tag}`;
        searchHandlers.applySearchQueryNow(`#${tag}`);
        showToast(`已按标签筛选 #${tag}`);
        return;
      }
      const cardAct = e.target.closest('[data-card-action]');
      if (cardAct) {
        e.stopPropagation();
        const act = cardAct.getAttribute('data-card-action');
        const id = cardAct.getAttribute('data-bm-id');
        if (act === 'pin') togglePinBookmark(id);
        else if (act === 'move') openMoveGroupModal(id);
        else if (act === 'edit') openBookmarkModal(id);
        else if (act === 'delete') deleteBookmark(id);
        else if (act === 'dismiss-quick') dismissQuickSave(id);
        return;
      }
      if (e.target.closest('[data-clear-all-quick]')) { clearAllQuickSaves(); return; }
      const collapseBtn = e.target.closest('[data-collapse-key]');
      if (collapseBtn) {
        const key = collapseBtn.getAttribute('data-collapse-key');
        state.collapsedGroups[key] = !state.collapsedGroups[key];
        writeStoreInternal({ [KEYS.collapsed]: state.collapsedGroups });
        markLocalChangeAndSync();
        const secEl = collapseBtn.closest('section[data-section-collapse-key]');
        const singleHtml = secEl ? renderSingleGroupSectionHtml(key) : '';
        if (secEl && singleHtml) {
          secEl.outerHTML = singleHtml;
          syncKeyboardHighlight(false);
        } else {
          renderMainContent(false);
        }
        return;
      }
      if (e.target.closest('[data-goto-tools]')) { switchSpace('tools', 'all'); return; }
      if (e.target.closest('[data-empty-add-bm]')) { openBookmarkModal(); return; }
      if (e.target.closest('[data-reset-home]')) { searchHandlers.clearSearch(); switchSpace('home', 'all'); return; }

      const toolCard = e.target.closest('[data-open-tool]');
      if (toolCard) { openToolModal(toolCard.getAttribute('data-open-tool')); return; }

      const bmCard = e.target.closest('.bookmark-card[data-bm-id]');
      if (bmCard && !e.target.closest('.card-action-bar')) {
        const id = bmCard.getAttribute('data-bm-id');
        const bm = state.bookmarks.find(b => b.id === id);
        openBookmarkUrl(id, bm ? bm.url : bmCard.getAttribute('data-kbd-url'), e.ctrlKey || e.metaKey);
      }
    });

    main.addEventListener('contextmenu', e => {
      const bmCard = e.target.closest('.bookmark-card[data-bm-id]');
      if (bmCard) openCardContextMenu(e, bmCard.getAttribute('data-bm-id'));
    });

    // 键盘可达性：卡片聚焦后按 Enter / Space 打开书签或工具
    main.addEventListener('keydown', e => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      if (e.target.closest('button, a, input, textarea, select')) return;
      const card = e.target.closest('.bookmark-card');
      if (!card) return;
      e.preventDefault();
      if (card.getAttribute('data-kbd-type') === 'tool') {
        const toolType = card.getAttribute('data-open-tool');
        if (toolType) openToolModal(toolType);
        return;
      }
      const id = card.getAttribute('data-bm-id');
      if (id) {
        const bm = state.bookmarks.find(b => b.id === id);
        openBookmarkUrl(id, bm ? bm.url : card.getAttribute('data-kbd-url'), e.ctrlKey || e.metaKey);
      }
    });

    main.addEventListener('dragstart', e => {
      if (!state.isEditMode) return;
      const card = e.target.closest('.bookmark-card[data-bm-id]');
      if (!card) return;
      state.draggedGroupInfo = null;
      state.draggedBookmarkId = card.getAttribute('data-bm-id');
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', state.draggedBookmarkId);
      setTimeout(() => card.classList.add('dragging-card'), 0);
    });

    main.addEventListener('dragover', e => {
      if (!state.isEditMode || !state.draggedBookmarkId) return;
      if (e.target.closest('.bookmark-card[data-bm-id]') || e.target.closest('[data-drop-section-group]')) {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
      }
    });

    main.addEventListener('dragenter', e => {
      if (!state.isEditMode || !state.draggedBookmarkId) return;
      const card = e.target.closest('.bookmark-card[data-bm-id]');
      if (card && card.getAttribute('data-bm-id') !== state.draggedBookmarkId) { card.classList.add('drag-over-card'); return; }
      const sec = e.target.closest('[data-drop-section-group]');
      if (sec) sec.classList.add('section-drop-target');
    });

    main.addEventListener('dragleave', e => {
      const card = e.target.closest('.bookmark-card[data-bm-id]');
      if (card && !card.contains(e.relatedTarget)) card.classList.remove('drag-over-card');
      const sec = e.target.closest('[data-drop-section-group]');
      if (sec && !sec.contains(e.relatedTarget)) sec.classList.remove('section-drop-target');
    });

    main.addEventListener('drop', e => {
      if (!state.isEditMode || !state.draggedBookmarkId) return;
      const card = e.target.closest('.bookmark-card[data-bm-id]');
      if (card) {
        e.preventDefault();
        e.stopPropagation();
        card.classList.remove('drag-over-card');
        const targetBmId = card.getAttribute('data-bm-id');
        if (!targetBmId || targetBmId === state.draggedBookmarkId) return;
        const srcCard = main.querySelector(`.bookmark-card[data-bm-id="${CSS.escape(state.draggedBookmarkId)}"]`);
        if (card.closest('[data-non-sortable="1"]') || srcCard?.closest('[data-non-sortable="1"]')) {
          state.draggedBookmarkId = null;
          clearAllDragClasses();
          showToast('此区域按规则自动排序，可拖至左侧分组或顶部空间');
          return;
        }
        const fromIdx = state.bookmarks.findIndex(b => b.id === state.draggedBookmarkId);
        const toIdx = state.bookmarks.findIndex(b => b.id === targetBmId);
        if (fromIdx === -1 || toIdx === -1) return;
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
        return;
      }
      const sec = e.target.closest('[data-drop-section-group]');
      if (sec) {
        e.preventDefault();
        e.stopPropagation();
        sec.classList.remove('section-drop-target');
        moveBookmarkTo(state.draggedBookmarkId, sec.getAttribute('data-drop-section-space'), sec.getAttribute('data-drop-section-group'));
      }
    });

    main.addEventListener('dragend', () => {
      state.draggedBookmarkId = null;
      state.draggedGroupInfo = null;
      clearAllDragClasses();
    });
    bindPointerDrag(main);
  }

  // 7) 右栏天气、便签与待办
  document.getElementById('citySelector')?.addEventListener('change', e => changeWeatherCity(e.target.value, true, false));
  const retryWeather = () => fetchWeatherData(state.lastWeatherArgs.lat, state.lastWeatherArgs.lon, state.lastWeatherArgs.cityName, true);
  document.getElementById('weatherIcon')?.addEventListener('click', retryWeather);
  document.getElementById('weatherCityBadge')?.addEventListener('click', retryWeather);

  document.getElementById('tabBtnMemo')?.addEventListener('click', () => switchNoteTab('memo'));
  document.getElementById('tabBtnTodo')?.addEventListener('click', () => switchNoteTab('todo'));
  document.getElementById('quickMemoArea')?.addEventListener('input', e => handleMemoInput(e.target.value));
  window.addEventListener('pagehide', () => {
    flushPendingChangesAndSync(true);
    stopClockAndCNY();
  });
  window.addEventListener('pageshow', e => {
    if (e.persisted) initClockAndCNY();
  });
  document.getElementById('insertMemoTimeBtn')?.addEventListener('click', () => {
    const area = document.getElementById('quickMemoArea');
    if (!area) return;
    const now = new Date();
    const stamp = `[${now.getMonth() + 1}/${now.getDate()} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}] `;
    area.value += (area.value && !area.value.endsWith('\n') ? '\n' : '') + stamp;
    area.focus();
    handleMemoInput(area.value);
  });
  document.getElementById('copyMemoBtn')?.addEventListener('click', () => {
    const area = document.getElementById('quickMemoArea');
    if (!area || !area.value.trim()) { showToast('便签内容为空'); return; }
    navigator.clipboard.writeText(area.value).then(() => showToast('便签内容已复制'));
  });
  document.getElementById('clearMemoBtn')?.addEventListener('click', async () => {
    const area = document.getElementById('quickMemoArea');
    if (!area || !area.value) return;
    const confirmed = await openConfirmDialog({
      title: '清空便签',
      message: '确定清空当前便签内容吗？',
      confirmText: '确认清空',
      danger: true
    });
    if (confirmed) {
      area.value = '';
      flushMemoWriteNow('', false);
      updateMemoCount('');
      showToast('便签已清空');
    }
  });
  document.getElementById('todoForm')?.addEventListener('submit', e => {
    e.preventDefault();
    const input = document.getElementById('todoInput');
    const text = (input?.value || '').trim();
    if (!text) return;
    addTodoItem(text);
    input.value = '';
  });
  document.getElementById('todoList')?.addEventListener('change', e => {
    const cb = e.target.closest('[data-todo-toggle]');
    if (!cb) return;
    const item = state.todos.find(t => t.id === cb.getAttribute('data-todo-toggle'));
    if (item) { item.done = cb.checked; item.updatedAt = Date.now(); saveTodos(); renderTodoList(); }
  });
  document.getElementById('todoList')?.addEventListener('click', e => {
    const del = e.target.closest('[data-todo-del]');
    if (!del) return;
    const item = state.todos.find(t => t.id === del.getAttribute('data-todo-del'));
    if (item) { item.deleted = true; item.updatedAt = Date.now(); saveTodos(); renderTodoList(); }
  });
  document.getElementById('clearDoneTodosBtn')?.addEventListener('click', () => {
    const nowTs = Date.now();
    let removed = 0;
    state.todos.forEach(t => {
      if (!t.deleted && t.done) { t.deleted = true; t.updatedAt = nowTs; removed++; }
    });
    if (removed === 0) { showToast('没有已完成的待办项'); return; }
    saveTodos();
    renderTodoList();
    showToast(`已清理 ${removed} 条已完成待办`);
  });

}
