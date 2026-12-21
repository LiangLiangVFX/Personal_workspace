/* ==========================================================================
   数据备份与维护：JSON 导出/导入、重置前快照、恢复默认/清空本机、界面重置、默认书签补全
   ========================================================================== */

import { DEFAULT_WEATHER_CITY, KEYS, PRE_RESET_SNAPSHOT_KEY, getAppVersion } from '../../shared/constants.js';
import {
  canonicalUrlKey,
  escapeHtml,
  extractDomain,
  generateId,
  sanitizeBookmarksList,
  sanitizeImageSrc,
  sanitizeUrl
} from '../../shared/url-utils.js';
import {
  hdUpgradedCache,
  iconBustMap,
  INITIAL_BOOKMARKS,
  INITIAL_SPACE_GROUPS,
  state
} from '../state.js';
import {
  clearTombstones,
  markLocalChangeAndSync,
  saveCoreState,
  storeGetAll,
  writeStoreInternal
} from '../storage.js';
import { applyThemeUI, applyRightPanelUI, openConfirmDialog, setAccentColor, showToast } from '../ui-utils.js';
import {
  findOfflineBase64,
  getAllIconDataMap,
  initIconCache,
  migrateLegacyIconsToDb,
  stripRedundantDictionaryIcons
} from '../icons.js';
import { bulkPutIcons } from '../icon-db.js';
import { renderWorkspaceViews, switchSpace } from '../render.js';
import { changeWeatherCity, handleMemoInput, renderTodoList, saveTodos } from '../telemetry.js';
import { applySettingsPayload, collectCurrentSettings, resetRemoteSyncAnchors } from '../sync.js';
import { prunePrompts } from '../../shared/net.js';
import { closeDataCenterModal } from './link-checker.js';
import { filterNewBookmarks, parseBookmarksHtml } from './bookmarks-html.js';

let pendingHtmlImport = { items: [], fresh: [], skippedExisting: 0, skippedDuplicate: 0 };

/** 打开展示去重后的导入预览弹窗（HTML 文件导入与 Chrome 书签直读共用） */
function openBookmarkImportPreview(items) {
  const { fresh, skippedExisting, skippedDuplicate } = filterNewBookmarks(items, state.bookmarks);
  pendingHtmlImport = { items, fresh, skippedExisting, skippedDuplicate };

  const folders = new Set(items.map(i => i.folder));
  const summary = document.getElementById('biSummary');
  if (summary) {
    summary.textContent = `识别到 ${folders.size} 个分组 / ${fresh.length} 条新书签 / ${skippedExisting + skippedDuplicate} 条已存在或重复（自动跳过）`;
  }
  const spSel = document.getElementById('biSpaceSelect');
  if (spSel) {
    const defSpace = ['ai', 'cg', 'media', 'software'].includes(state.currentSpace) ? state.currentSpace : 'media';
    spSel.value = defSpace;
  }
  const modeSel = document.getElementById('biGroupMode');
  if (modeSel) modeSel.value = 'folder';
  const singleWrap = document.getElementById('biSingleGroupWrap');
  if (singleWrap) singleWrap.classList.add('hidden');

  const listEl = document.getElementById('biPreviewList');
  if (listEl) {
    const preview = fresh.slice(0, 60);
    listEl.innerHTML = preview.length === 0
      ? `<div class="text-center py-3 text-slate-400">没有需要导入的新书签</div>`
      : preview.map(it => `
          <div class="flex items-center justify-between gap-2 py-1 border-b border-slate-200/50 dark:border-slate-800 last:border-0">
            <span class="truncate font-semibold">${escapeHtml(it.title)}</span>
            <span class="text-[10px] font-mono text-slate-400 shrink-0">${escapeHtml(it.folder)}</span>
          </div>
        `).join('') + (fresh.length > preview.length
          ? `<div class="text-[10px] text-slate-400 pt-1">… 其余 ${fresh.length - preview.length} 条未展开</div>`
          : '');
  }
  const confirmBtn = document.getElementById('biConfirmBtn');
  if (confirmBtn) {
    confirmBtn.disabled = fresh.length === 0;
    confirmBtn.textContent = `确认导入 ${fresh.length} 条`;
  }
  document.getElementById('bookmarkImportModal')?.classList.remove('hidden');
}

/** 解析浏览器导出的 bookmarks.html，展示去重后的导入预览 */
export async function handleBookmarksHtmlFile(file) {
  if (!file) return;
  try {
    const text = await file.text();
    const items = parseBookmarksHtml(text);
    if (items.length === 0) {
      showToast('⚠️ 未在 HTML 文件中识别到有效书签');
      return;
    }
    openBookmarkImportPreview(items);
  } catch {
    showToast('❌ 解析书签 HTML 文件失败');
  }
}

/** 可选：直接从当前 Chrome 读取原生书签（按需申请 bookmarks 权限） */
export async function importFromChromeBookmarks() {
  if (typeof chrome === 'undefined' || !chrome.bookmarks) {
    showToast('💡 仅 Chrome 扩展环境支持直接读取浏览器书签');
    return;
  }
  if (chrome.permissions?.request) {
    try {
      const granted = await chrome.permissions.request({ permissions: ['bookmarks'] });
      if (!granted) {
        showToast('⚠️ 未授予读取浏览器书签权限');
        return;
      }
    } catch {
      showToast('⚠️ 请求读取书签权限失败');
      return;
    }
  }
  try {
    const tree = await chrome.bookmarks.getTree();
    const items = [];
    const walk = (node, path) => {
      if (!node) return;
      if (node.url) {
        const safeUrl = sanitizeUrl(node.url);
        if (safeUrl) {
          const folders = path.filter(Boolean);
          items.push({
            title: (node.title || safeUrl).trim(),
            url: safeUrl,
            folder: folders.length > 0 ? folders[folders.length - 1] : '未分类',
            folderPath: folders
          });
        }
      }
      (node.children || []).forEach(child => {
        if (child.url) walk(child, path);
        else walk(child, [...path, child.title || '未命名文件夹']);
      });
    };
    (tree || []).forEach(root => walk(root, []));
    if (items.length === 0) {
      showToast('⚠️ 未读取到浏览器书签');
      return;
    }
    openBookmarkImportPreview(items);
  } catch {
    showToast('❌ 读取浏览器书签失败');
  }
}

export function closeBookmarkImportModal() {
  document.getElementById('bookmarkImportModal')?.classList.add('hidden');
  pendingHtmlImport = { items: [], fresh: [], skippedExisting: 0, skippedDuplicate: 0 };
}

export function confirmBookmarkImport() {
  const fresh = pendingHtmlImport.fresh || [];
  if (fresh.length === 0) {
    showToast('💡 没有需要导入的新书签');
    return;
  }
  const space = document.getElementById('biSpaceSelect')?.value || 'media';
  const mode = document.getElementById('biGroupMode')?.value || 'folder';
  const singleRaw = (document.getElementById('biSingleGroupInput')?.value || '导入书签').trim();
  const singleGroup = singleRaw.match(/^\S+\s+/) ? singleRaw : `📁 ${singleRaw}`;
  const nowTs = Date.now();
  let imported = 0;
  const importedUrls = [];

  fresh.forEach(item => {
    const folderRaw = (item.folder || '未分类').trim();
    const folderGroup = folderRaw.match(/^\S+\s+/) ? folderRaw : `📁 ${folderRaw}`;
    const group = mode === 'single' ? singleGroup : folderGroup;
    if (!state.spaceGroups[space]) state.spaceGroups[space] = [];
    if (!state.spaceGroups[space].includes(group)) state.spaceGroups[space].push(group);
    const host = extractDomain(item.url);
    const shortTitle = item.title.slice(0, 80);
    state.bookmarks.push({
      id: generateId('bm'),
      space,
      group,
      url: item.url,
      title: shortTitle,
      desc: `${shortTitle.slice(0, 40)} (${host.replace(/^www\./, '')}) 从浏览器书签导入`,
      updatedAt: nowTs
    });
    importedUrls.push(item.url);
    imported++;
  });

  clearTombstones(importedUrls);
  stripRedundantDictionaryIcons(false);
  saveCoreState();
  closeBookmarkImportModal();
  closeDataCenterModal();
  switchSpace(space, 'all');
  showToast(`📥 已从浏览器书签导入 ${imported} 条书签`, { duration: 3600 });
}

export async function exportData() {
  const memo = document.getElementById('quickMemoArea')?.value || '';
  const settings = await collectCurrentSettings();
  const iconsMap = await getAllIconDataMap();
  const cleanBookmarks = state.bookmarks.map(b => {
    const item = { id: b.id, space: b.space, group: b.group, title: b.title, url: b.url, desc: b.desc };
    if (b.pinned) item.pinned = true;
    if (b.quickSavedAt) item.quickSavedAt = b.quickSavedAt;
    if (b.updatedAt) item.updatedAt = b.updatedAt;
    if (b.iconKey) item.iconKey = b.iconKey;

    if (Array.isArray(b.tags) && b.tags.length > 0) item.tags = b.tags;
    if (b.customIcon) item.customIcon = b.customIcon;
    if (b.icon && b.icon !== findOfflineBase64(b.url)) item.icon = b.icon;
    return item;
  });
  // 图标资产单独放入 icons 字典（来自 IndexedDB），书签仅保留 iconKey
  const payload = { version: getAppVersion(), spaceGroups: state.spaceGroups, bookmarks: cleanBookmarks, icons: iconsMap, todos: state.todos, prompts: state.prompts, memo, tombstones: state.tombstones, settings, visitStats: state.visitStats || {}, recentVisits: state.recentVisits || [] };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `workspace_backup_${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast('📤 已导出完整 JSON 备份（含界面偏好，不含私密 Token）');
}

export function importData(file) {
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async e => {
    try {
      const parsed = JSON.parse(e.target.result);
      if (parsed && Array.isArray(parsed.bookmarks)) {
        state.bookmarks = sanitizeBookmarksList(parsed.bookmarks);
        if (parsed.icons && typeof parsed.icons === 'object') {
          const entries = Object.entries(parsed.icons)
            .filter(([key, dataUrl]) => typeof key === 'string' && typeof dataUrl === 'string' && sanitizeImageSrc(dataUrl))
            .map(([key, dataUrl]) => ({ key, dataUrl: sanitizeImageSrc(dataUrl), source: 'custom', updatedAt: Date.now() }));
          if (entries.length > 0) {
            await bulkPutIcons(entries);
            await initIconCache();
          }
        }
        // 兼容旧版备份：内嵌 base64 customIcon 迁移进 IndexedDB
        await migrateLegacyIconsToDb(state.bookmarks);
        if (parsed.spaceGroups) state.spaceGroups = parsed.spaceGroups;
        if (parsed.tombstones && typeof parsed.tombstones === 'object') state.tombstones = parsed.tombstones;
        if (Array.isArray(parsed.todos)) { state.todos = parsed.todos; saveTodos(true); renderTodoList(); }
        if (parsed.visitStats && typeof parsed.visitStats === 'object') {
          state.visitStats = parsed.visitStats;
          writeStoreInternal({ [KEYS.visitStats]: state.visitStats });
        }
        if (Array.isArray(parsed.recentVisits)) {
          state.recentVisits = parsed.recentVisits;
          writeStoreInternal({ [KEYS.recentVisits]: state.recentVisits });
        }
        if (Array.isArray(parsed.prompts)) { state.prompts = prunePrompts(parsed.prompts); writeStoreInternal({ [KEYS.prompts]: state.prompts }); }
        if (typeof parsed.memo === 'string') {
          const area = document.getElementById('quickMemoArea');
          if (area) { area.value = parsed.memo; handleMemoInput(parsed.memo, true); }
        }
        if (parsed.settings) applySettingsPayload(parsed.settings);
      } else if (Array.isArray(parsed) && parsed.length > 0 && parsed[0].space) {
        state.bookmarks = sanitizeBookmarksList(parsed);
        await migrateLegacyIconsToDb(state.bookmarks);
      } else {
        showToast('❌ JSON 格式不兼容当前架构');
        return;
      }
      clearTombstones(state.bookmarks.map(b => b.url));
      stripRedundantDictionaryIcons(false);
      saveCoreState();
      closeDataCenterModal();
      switchSpace('home', 'all');
      showToast(`📥 成功恢复 ${state.bookmarks.length} 个书签与偏好设置`);
    } catch { showToast('❌ 解析 JSON 备份文件失败'); }
  };
  reader.readAsText(file);
}

export function mergeMissingDefaultBookmarks() {
  if (INITIAL_BOOKMARKS.length === 0) {
    showToast('⚠️ 未检测到 js/default-bookmarks.js，无法补全');
    return;
  }
  const existingKeys = new Set(state.bookmarks.map(b => canonicalUrlKey(b.url)));
  let added = 0;
  const addedUrls = [];

  INITIAL_BOOKMARKS.forEach(seed => {
    const key = canonicalUrlKey(seed.url);
    if (!existingKeys.has(key)) {
      const cloned = JSON.parse(JSON.stringify(seed));
      cloned.updatedAt = Date.now();
      state.bookmarks.push(cloned);
      existingKeys.add(key);
      addedUrls.push(cloned.url);
      if (!state.spaceGroups[cloned.space]) state.spaceGroups[cloned.space] = [];
      if (!state.spaceGroups[cloned.space].includes(cloned.group)) {
        state.spaceGroups[cloned.space].push(cloned.group);
      }
      added++;
    }
  });

  if (added === 0) {
    showToast(`✅ 当前书签库已包含全部 ${INITIAL_BOOKMARKS.length} 条默认站点，无需补全`);
    return;
  }

  clearTombstones(addedUrls);
  stripRedundantDictionaryIcons(false);
  saveCoreState(false);
  const el = document.getElementById('dcTotalCount');
  if (el) el.textContent = `${state.bookmarks.length} 个书签`;
  renderWorkspaceViews({ preserveScroll: true });
  showToast(`✨ 已安全补全 ${added} 条缺失的默认书签（自建内容不受影响）`);
}

export async function resetUiAndCaches() {
  const confirmed = await openConfirmDialog({
    title: '重置界面与缓存',
    message: '将恢复默认主题、默认强调色、展开全部分组，并清理天气与图标缓存。\n\n书签、便签和待办不受影响，是否继续？',
    confirmText: '确认重置'
  });
  if (!confirmed) return;
  applyThemeUI('dark');
  setAccentColor('indigo', false, true);
  state.isRightPanelCollapsed = false;
  applyRightPanelUI();
  state.collapsedGroups = {};
  state.weatherCacheMap = {};
  hdUpgradedCache.clear();
  iconBustMap.clear();

  writeStoreInternal({
    [KEYS.theme]: 'dark',
    [KEYS.accent]: 'indigo',
    [KEYS.rightPanel]: 'expanded',
    [KEYS.collapsed]: {},
    [KEYS.weatherCache]: {},
    [KEYS.city]: DEFAULT_WEATHER_CITY
  });

  const citySel = document.getElementById('citySelector');
  if (citySel) citySel.value = DEFAULT_WEATHER_CITY;
  changeWeatherCity(DEFAULT_WEATHER_CITY, false, true);
  markLocalChangeAndSync();
  renderWorkspaceViews({ dock: false, sidebar: false, main: true, preserveScroll: true });
  showToast('🎨 已重置界面外观与本地缓存（书签与便签完好保留）');
}

export async function savePreResetSnapshot() {
  if (state.bookmarks.length === 0) return;
  const cleanBms = state.bookmarks.map(b => {
    const item = { id: b.id, space: b.space, group: b.group, title: b.title, url: b.url, desc: b.desc };
    if (b.pinned) item.pinned = true;
    if (b.quickSavedAt) item.quickSavedAt = b.quickSavedAt;
    if (b.updatedAt) item.updatedAt = b.updatedAt;
    if (b.iconKey) item.iconKey = b.iconKey;

    if (Array.isArray(b.tags) && b.tags.length > 0) item.tags = b.tags;
    if (b.customIcon) item.customIcon = b.customIcon;
    return item;
  });
  const memo = document.getElementById('quickMemoArea')?.value || '';
  const snapshot = {
    savedAt: Date.now(),
    bookmarks: cleanBms,
    icons: await getAllIconDataMap(),
    spaceGroups: JSON.parse(JSON.stringify(state.spaceGroups)),
    todos: JSON.parse(JSON.stringify(state.todos)),
    prompts: JSON.parse(JSON.stringify(state.prompts || [])),
    visitStats: JSON.parse(JSON.stringify(state.visitStats || {})),
    recentVisits: JSON.parse(JSON.stringify(state.recentVisits || [])),
    memo
  };
  writeStoreInternal({ [PRE_RESET_SNAPSHOT_KEY]: snapshot });

  try {
    const blob = new Blob([JSON.stringify({ version: getAppVersion(), ...snapshot }, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `pre_reset_backup_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch {}
}

export async function restorePreResetSnapshot() {
  const saved = await storeGetAll([PRE_RESET_SNAPSHOT_KEY]);
  const snap = saved[PRE_RESET_SNAPSHOT_KEY];
  if (!snap || !Array.isArray(snap.bookmarks)) {
    showToast('💡 暂无可恢复的重置前快照');
    return;
  }
  state.bookmarks = sanitizeBookmarksList(snap.bookmarks);
  if (snap.icons && typeof snap.icons === 'object') {
    const entries = Object.entries(snap.icons)
      .filter(([key, dataUrl]) => typeof key === 'string' && typeof dataUrl === 'string' && sanitizeImageSrc(dataUrl))
      .map(([key, dataUrl]) => ({ key, dataUrl: sanitizeImageSrc(dataUrl), source: 'custom', updatedAt: Date.now() }));
    if (entries.length > 0) {
      await bulkPutIcons(entries);
      await initIconCache();
    }
  }
  await migrateLegacyIconsToDb(state.bookmarks);
  if (snap.spaceGroups) state.spaceGroups = { ...JSON.parse(JSON.stringify(INITIAL_SPACE_GROUPS)), ...snap.spaceGroups };
  if (Array.isArray(snap.todos)) { state.todos = snap.todos; saveTodos(true); renderTodoList(); }
  if (snap.visitStats && typeof snap.visitStats === 'object') {
    state.visitStats = snap.visitStats;
    writeStoreInternal({ [KEYS.visitStats]: state.visitStats });
  }
  if (Array.isArray(snap.recentVisits)) {
    state.recentVisits = snap.recentVisits;
    writeStoreInternal({ [KEYS.recentVisits]: state.recentVisits });
  }
  if (Array.isArray(snap.prompts)) { state.prompts = prunePrompts(snap.prompts); writeStoreInternal({ [KEYS.prompts]: state.prompts }); }
  if (typeof snap.memo === 'string') {
    const area = document.getElementById('quickMemoArea');
    if (area) area.value = snap.memo;
    handleMemoInput(snap.memo, true);
  }
  stripRedundantDictionaryIcons(false);
  saveCoreState();
  closeDataCenterModal();
  switchSpace('home', 'all');
  showToast(`↩️ 已成功恢复重置前的 ${state.bookmarks.length} 条书签与便签数据`);
}

export async function resetDefaultData() {
  if (INITIAL_BOOKMARKS.length === 0) {
    showToast('⚠️ 未检测到 js/default-bookmarks.js，无法恢复默认');
    return;
  }
  const msg = `当前本机共有 ${state.bookmarks.length} 条书签，确定要替换为默认的 ${INITIAL_BOOKMARKS.length} 条书签吗？\n\n安全说明：\n1. 重置前会自动保存本机快照并下载 JSON 备份（随时可还原）\n2. 仅重置本机，不会自动覆盖 GitHub 云端 Gist`;
  const confirmed = await openConfirmDialog({
    title: '恢复默认数据',
    message: msg,
    confirmText: '确认恢复默认',
    danger: true
  });
  if (!confirmed) return;

  await savePreResetSnapshot();
  clearTimeout(state.autoSyncTimer);
  state.autoSyncTimer = null;

  const nowTs = Date.now();
  // 为恢复的默认书签写入 updatedAt，避免旧墓碑在后续合并时把它们误判为"已删除"再次剔除
  state.bookmarks = JSON.parse(JSON.stringify(INITIAL_BOOKMARKS)).map(b => ({ ...b, updatedAt: nowTs }));
  state.spaceGroups = JSON.parse(JSON.stringify(INITIAL_SPACE_GROUPS));
  state.collapsedGroups = {};
  state.tombstones = {};
  state.recentVisits = [];
  state.visitStats = {};
  hdUpgradedCache.clear();
  iconBustMap.clear();
  state.localUpdatedAt = nowTs;
  await resetRemoteSyncAnchors();
  writeStoreInternal({ [KEYS.collapsed]: state.collapsedGroups, [KEYS.tombstones]: state.tombstones, [KEYS.recentVisits]: state.recentVisits, [KEYS.visitStats]: state.visitStats });
  stripRedundantDictionaryIcons(false);
  saveCoreState(true);

  closeDataCenterModal();
  switchSpace('home', 'all');
  showToast(`🔄 本机已恢复默认 ${state.bookmarks.length} 条书签（已自动保存快照，云端数据不受影响）`, { duration: 4500 });
}

export async function clearAllLocalBookmarks() {
  if (state.bookmarks.length === 0) {
    showToast('💡 本机书签列表已经是空的');
    return;
  }
  const msg = `高危操作：确定要清空本机全部 ${state.bookmarks.length} 条书签吗？\n\n执行前会自动保存快照并下载 JSON 备份，且不会覆盖 GitHub 云端数据。`;
  const confirmed = await openConfirmDialog({
    title: '清空全部本机书签',
    message: msg,
    confirmText: '确认全部清空',
    danger: true
  });
  if (!confirmed) return;

  await savePreResetSnapshot();
  clearTimeout(state.autoSyncTimer);
  state.autoSyncTimer = null;

  state.bookmarks = [];
  state.spaceGroups = JSON.parse(JSON.stringify(INITIAL_SPACE_GROUPS));
  state.collapsedGroups = {};
  state.recentVisits = [];
  state.visitStats = {};
  state.localUpdatedAt = Date.now();
  await resetRemoteSyncAnchors();
  writeStoreInternal({ [KEYS.collapsed]: state.collapsedGroups, [KEYS.recentVisits]: state.recentVisits, [KEYS.visitStats]: state.visitStats, [KEYS.initialized]: true });
  saveCoreState(true);

  closeDataCenterModal();
  switchSpace('home', 'all');
  showToast('🧹 已清空本机书签（可在数据中心恢复快照或拉取云端）', { duration: 4500 });
}

