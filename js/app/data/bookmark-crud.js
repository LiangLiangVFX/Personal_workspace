/* ==========================================================================
   书签 CRUD（含 Tombstone 与撤销）、快捷收藏、跨分组移动与元数据自动识别
   ========================================================================== */

import { KEYS, SITE_METADATA_DICT } from '../../shared/constants.js';
import {
  canonicalUrlKey,
  escapeHtml,
  extractDomain,
  generateId,
  sanitizeImageSrc,
  sanitizeUrl
} from '../../shared/url-utils.js';
import { fetchWithTimeout } from '../../shared/net.js';
import { normalizeTags } from '../../shared/tags.js';
import { iconBustMap, pushUndo, state } from '../state.js';
import {
  clearTombstones,
  getGroupsForSpace,
  markLocalChangeAndSync,
  recordTombstones,
  saveCoreState,
  writeStoreInternal
} from '../storage.js';
import { showToast } from '../ui-utils.js';
import { clearBookmarkCustomIconData, setBookmarkCustomIconData } from '../icons.js';
import { renderWorkspaceViews, switchSpace } from '../render.js';
import { finishDragUpdate } from '../dnd.js';
import { splitEmojiPrefix } from '../../shared/svg-icons.js';
import { getVisitStatKey } from '../telemetry.js';

export function populateSelectGroups(selectEl, spaceId, selectedGroup = '') {
  if (!selectEl) return;
  const groups = getGroupsForSpace(spaceId);
  selectEl.innerHTML = groups.map(g => `<option value="${escapeHtml(g)}">${escapeHtml(splitEmojiPrefix(g).text || g)}</option>`).join('');
  if (selectedGroup && groups.includes(selectedGroup)) selectEl.value = selectedGroup;
}

export function openBookmarkModal(id = null) {
  const modal = document.getElementById('bookmarkModal');
  const spaceSel = document.getElementById('bmSpaceSelect');
  const groupSel = document.getElementById('bmGroupSelect');
  document.getElementById('bmNewGroup').value = '';

  if (id) {
    const target = state.bookmarks.find(b => b.id === id);
    if (!target) return;
    document.getElementById('modalTitle').textContent = '编辑书签信息';
    document.getElementById('bmId').value = target.id;
    spaceSel.value = target.space || 'media';
    populateSelectGroups(groupSel, target.space || 'media', target.group);
    document.getElementById('bmUrl').value = target.url || '';
    document.getElementById('bmTitle').value = target.title || '';
    document.getElementById('bmDesc').value = target.desc || '';
    document.getElementById('bmPinned').checked = !!target.pinned;
    const tagsInput = document.getElementById('bmTags');
    if (tagsInput) tagsInput.value = Array.isArray(target.tags) ? target.tags.join(', ') : '';
    const iconInput = document.getElementById('bmCustomIcon');
    iconInput.value = target.customIcon || '';
    if (target.iconKey) {
      iconInput.dataset.hasStoredIcon = '1';
      iconInput.placeholder = '已存本地自定义图标（留空保持不变；输入新链接/Base64 可替换）';
    } else {
      delete iconInput.dataset.hasStoredIcon;
      iconInput.placeholder = '留空自动匹配';
    }
  } else {
    document.getElementById('modalTitle').textContent = '新增书签';
    document.getElementById('bmId').value = '';
    const defSpace = ['ai', 'cg', 'media', 'software'].includes(state.currentSpace) ? state.currentSpace : 'media';
    spaceSel.value = defSpace;
    const defGroup = (state.currentSpace === defSpace && state.currentGroup !== 'all') ? state.currentGroup : '';
    populateSelectGroups(groupSel, defSpace, defGroup);
    document.getElementById('bmUrl').value = '';
    document.getElementById('bmTitle').value = '';
    document.getElementById('bmDesc').value = '';
    document.getElementById('bmPinned').checked = (state.currentSpace === 'home');
    const tagsInput = document.getElementById('bmTags');
    if (tagsInput) tagsInput.value = '';
    const iconInput = document.getElementById('bmCustomIcon');
    iconInput.value = '';
    delete iconInput.dataset.hasStoredIcon;
    iconInput.placeholder = '留空自动匹配';
  }

  modal.classList.remove('hidden');
  setTimeout(() => document.getElementById('bmUrl').focus(), 50);
}

export function closeBookmarkModal() {
  document.getElementById('bookmarkModal')?.classList.add('hidden');
}

export async function saveBookmark(e) {
  e.preventDefault();
  const id = document.getElementById('bmId').value.trim();
  const space = document.getElementById('bmSpaceSelect').value;
  const newGroupRaw = document.getElementById('bmNewGroup').value.trim();
  const group = newGroupRaw ? (newGroupRaw.match(/^\S+\s+/) ? newGroupRaw : `📁 ${newGroupRaw}`) : document.getElementById('bmGroupSelect').value;
  let url = document.getElementById('bmUrl').value.trim();
  const title = document.getElementById('bmTitle').value.trim();
  let desc = document.getElementById('bmDesc').value.trim();
  const pinned = document.getElementById('bmPinned').checked;
  const tags = normalizeTags(document.getElementById('bmTags')?.value || '');
  const iconInput = document.getElementById('bmCustomIcon');
  const customIconRaw = iconInput.value.trim();
  const hasStoredIcon = iconInput.dataset.hasStoredIcon === '1';

  if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
  const safeUrl = sanitizeUrl(url);
  if (!safeUrl) {
    showToast('⚠️ 请输入有效的 http:// 或 https:// 网址');
    return;
  }
  url = safeUrl;
  const customIcon = customIconRaw ? sanitizeImageSrc(customIconRaw) : '';
  if (customIconRaw && !customIcon) {
    showToast('⚠️ 自定义图标仅支持 http(s) 图片链接或有效图片 Base64');
    return;
  }
  const host = extractDomain(url);
  if (!desc || desc.toLowerCase() === host.toLowerCase()) {
    desc = `${title || host} (${host.replace(/^www\./, '')}) 在线工作台与数字资源平台`;
  }

  if (!state.spaceGroups[space]) state.spaceGroups[space] = [];
  if (!state.spaceGroups[space].includes(group)) state.spaceGroups[space].push(group);

  const nowTs = Date.now();
  clearTombstones([url]);

  if (id) {
    const idx = state.bookmarks.findIndex(b => b.id === id);
    if (idx > -1) {
      const nextBm = { ...state.bookmarks[idx], space, group, url, title, desc, pinned, updatedAt: nowTs };
      if (tags.length > 0) nextBm.tags = tags;
      else delete nextBm.tags;
      state.bookmarks[idx] = nextBm;
      if (customIcon) {
        await clearBookmarkCustomIconData(nextBm);
        if (customIcon.startsWith('data:image')) await setBookmarkCustomIconData(nextBm, customIcon, 'custom');
        else nextBm.customIcon = customIcon;
      } else if (!hasStoredIcon) {
        await clearBookmarkCustomIconData(nextBm);
      }
      iconBustMap.delete(id);
      showToast('✅ 书签已更新并自动保存');
    }
  } else {
    const newBm = {
      id: generateId('bm'),
      space,
      group,
      url,
      title,
      desc,
      pinned,
      updatedAt: nowTs,
      ...(tags.length > 0 ? { tags } : {})
    };
    state.bookmarks.unshift(newBm);
    if (customIcon) {
      if (customIcon.startsWith('data:image')) await setBookmarkCustomIconData(newBm, customIcon, 'custom');
      else newBm.customIcon = customIcon;
    }
    showToast('🎉 新书签已添加并自动保存');
  }

  saveCoreState();
  closeBookmarkModal();
  switchSpace(space, group);
}

export function deleteBookmark(id) {
  const idx = state.bookmarks.findIndex(b => b.id === id);
  if (idx === -1) return;
  const target = state.bookmarks[idx];
  const removedVisit = state.recentVisits.find(r => r.id === id) || null;
  const statKey = getVisitStatKey(target.url);
  const removedStat = (state.visitStats && statKey && state.visitStats[statKey]) ? { ...state.visitStats[statKey] } : null;
  pushUndo({ type: 'bookmark-delete', bm: { ...target }, index: idx, visit: removedVisit, visitStatKey: statKey, visitStat: removedStat });

  state.bookmarks.splice(idx, 1);
  if (!state.bookmarks.some(b => canonicalUrlKey(b.url) === canonicalUrlKey(target.url))) {
    recordTombstones([target.url]);
  }
  state.recentVisits = state.recentVisits.filter(r => r.id !== id);
  const statPatch = { [KEYS.recentVisits]: state.recentVisits };
  if (state.visitStats && statKey && statKey in state.visitStats) {
    delete state.visitStats[statKey];
    statPatch[KEYS.visitStats] = state.visitStats;
  }
  writeStoreInternal(statPatch);
  saveCoreState();
  renderWorkspaceViews({ preserveScroll: true });

  showToast(`已删除「${target.title}」`, { label: '撤销', duration: 5500 });
}

export function undoLastAction() {
  const entry = state.undoStack.pop();
  if (!entry) {
    showToast('💡 没有可撤销的操作');
    return false;
  }
  if (entry.type === 'bookmark-delete') {
    const { bm, index, visit, visitStatKey, visitStat } = entry;
    const restoredUrls = [bm.url];
    clearTombstones(restoredUrls);
    if (!state.bookmarks.some(b => b.id === bm.id)) {
      const safeIdx = Math.min(Math.max(0, index), state.bookmarks.length);
      state.bookmarks.splice(safeIdx, 0, { ...bm, updatedAt: Date.now() });
      if (!state.spaceGroups[bm.space]) state.spaceGroups[bm.space] = [];
      if (!state.spaceGroups[bm.space].includes(bm.group)) state.spaceGroups[bm.space].push(bm.group);
    }
    if (visit && !state.recentVisits.some(r => r.id === visit.id)) {
      state.recentVisits.unshift(visit);
      writeStoreInternal({ [KEYS.recentVisits]: state.recentVisits });
    }
    if (visitStat && visitStatKey && state.visitStats && !(visitStatKey in state.visitStats)) {
      state.visitStats[visitStatKey] = visitStat;
      writeStoreInternal({ [KEYS.visitStats]: state.visitStats });
    }
    saveCoreState(true);
    markLocalChangeAndSync();
    renderWorkspaceViews({ preserveScroll: true });
    showToast(`↩️ 已恢复书签「${bm.title}」`);
    return true;
  }
  if (entry.type === 'group-delete') {
    const { spaceId, groupName, groupIndex, movedIds } = entry;
    if (!state.spaceGroups[spaceId]) state.spaceGroups[spaceId] = [];
    if (!state.spaceGroups[spaceId].includes(groupName)) {
      const insertAt = Math.min(Math.max(0, groupIndex), state.spaceGroups[spaceId].length);
      state.spaceGroups[spaceId].splice(insertAt, 0, groupName);
    }
    const idSet = new Set(movedIds);
    const restoredUrls = [];
    const nowTs = Date.now();
    state.bookmarks.forEach(b => {
      if (idSet.has(b.id) && b.space === spaceId) {
        b.group = groupName;
        b.updatedAt = nowTs;
        restoredUrls.push(b.url);
      }
    });
    // 清理恢复书签的墓碑，防止下次拉取/合并时被旧墓碑再次误删
    clearTombstones(restoredUrls);
    if (state.currentGroup === entry.fallbackGroup) state.currentGroup = 'all';
    saveCoreState(true);
    markLocalChangeAndSync();
    renderWorkspaceViews({ preserveScroll: true });
    showToast(`已恢复分组「${splitEmojiPrefix(groupName).text || groupName}」及其书签`);
    return true;
  }
  return false;
}

// 兼容旧调用名
export const undoLastDelete = undoLastAction;

export function togglePinBookmark(id) {
  const bm = state.bookmarks.find(b => b.id === id);
  if (!bm) return;
  bm.pinned = !bm.pinned;
  bm.updatedAt = Date.now();
  saveCoreState();
  renderWorkspaceViews({ preserveScroll: true });
  showToast(bm.pinned ? `已将「${bm.title}」置顶到首页` : `已取消「${bm.title}」的首页置顶`);
}

export function dismissQuickSave(bmId) {
  const bm = state.bookmarks.find(b => b.id === bmId);
  if (!bm || !bm.quickSavedAt) return;
  delete bm.quickSavedAt;
  bm.updatedAt = Date.now();
  saveCoreState();
  renderWorkspaceViews({ dock: false, sidebar: true, main: true, preserveScroll: true });
  showToast(`已将「${bm.title}」移出快捷收藏（书签保留在「${splitEmojiPrefix(bm.group).text || bm.group}」）`);
}

export function clearAllQuickSaves() {
  const nowTs = Date.now();
  let count = 0;
  state.bookmarks.forEach(b => {
    if (b.quickSavedAt) {
      delete b.quickSavedAt;
      b.updatedAt = nowTs;
      count++;
    }
  });
  if (count === 0) return;
  saveCoreState();
  renderWorkspaceViews({ dock: false, sidebar: true, main: true, preserveScroll: true });
  showToast(`🧹 已清空 ${count} 条快捷收藏收件箱（所有书签均完好保留在原分组）`);
}

export function openMoveGroupModal(bmId) {
  const bm = state.bookmarks.find(b => b.id === bmId);
  if (!bm) return;
  document.getElementById('moveBmId').value = bm.id;
  document.getElementById('moveTargetTitle').textContent = `当前书签：${bm.title}`;
  const spSel = document.getElementById('moveSpaceSelect');
  spSel.value = bm.space || 'media';
  document.getElementById('moveNewGroupInput').value = '';
  populateSelectGroups(document.getElementById('moveGroupSelect'), bm.space || 'media', bm.group);
  document.getElementById('moveGroupModal').classList.remove('hidden');
}

export function closeMoveGroupModal() {
  document.getElementById('moveGroupModal')?.classList.add('hidden');
}

export function confirmMoveBookmarkGroup() {
  const bmId = document.getElementById('moveBmId').value;
  const targetSpace = document.getElementById('moveSpaceSelect').value;
  const newG = document.getElementById('moveNewGroupInput').value.trim();
  const targetGroup = newG ? (newG.match(/^\S+\s+/) ? newG : `📁 ${newG}`) : document.getElementById('moveGroupSelect').value;
  const bm = state.bookmarks.find(b => b.id === bmId);
  if (bm && (bm.space !== targetSpace || bm.group !== targetGroup)) {
    bm.space = targetSpace;
    bm.group = targetGroup;
    bm.updatedAt = Date.now();
    if (!state.spaceGroups[targetSpace]) state.spaceGroups[targetSpace] = [];
    if (!state.spaceGroups[targetSpace].includes(targetGroup)) state.spaceGroups[targetSpace].push(targetGroup);
    finishDragUpdate(`已将「${bm.title}」移至「${splitEmojiPrefix(targetGroup).text || targetGroup}」`);
  }
  closeMoveGroupModal();
}

export async function autoDetectSiteMetadata(forceOverwrite = false) {
  const urlInput = document.getElementById('bmUrl');
  const titleInput = document.getElementById('bmTitle');
  const descInput = document.getElementById('bmDesc');
  const btnText = document.getElementById('autoDetectBtnText');
  if (!urlInput) return;

  let rawUrl = urlInput.value.trim();
  if (!rawUrl) { if (forceOverwrite) showToast('💡 请先粘贴网址链接'); return; }
  if (!/^https?:\/\//i.test(rawUrl)) { rawUrl = 'https://' + rawUrl; urlInput.value = rawUrl; }

  const currentHost = extractDomain(rawUrl).toLowerCase();
  const hasTitle = titleInput.value.trim() && titleInput.value.trim().toLowerCase() !== currentHost;
  const hasDesc = descInput.value.trim() && descInput.value.trim().toLowerCase() !== currentHost;
  if (!forceOverwrite && hasTitle && hasDesc) return;

  const cleanHost = currentHost.replace(/^www\./, '');
  for (const [domainKey, meta] of Object.entries(SITE_METADATA_DICT)) {
    if (cleanHost === domainKey || cleanHost.endsWith('.' + domainKey)) {
      if (forceOverwrite || !hasTitle) titleInput.value = meta.title;
      if (forceOverwrite || !hasDesc) descInput.value = meta.desc;
      if (forceOverwrite) showToast('⚡ 已自动识别网站名称与描述');
      return;
    }
  }

  if (btnText) btnText.textContent = '抓取中...';
  try {
    const res = await fetchWithTimeout(`https://api.microlink.io/?url=${encodeURIComponent(rawUrl)}`, {}, 5000);
    const json = await res.json();
    if (json && json.status === 'success' && json.data) {
      const ft = (json.data.title || '').trim();
      const fd = (json.data.description || '').trim();
      if (ft && (forceOverwrite || !hasTitle)) titleInput.value = ft.length > 42 ? ft.slice(0, 42) : ft;
      if (fd && (forceOverwrite || !hasDesc)) descInput.value = fd.length > 90 ? fd.slice(0, 90) + '...' : fd;
      if (btnText) btnText.textContent = '自动识别名称与描述';
      showToast('🎉 已成功抓取网站名称与功能说明');
      return;
    }
  } catch {}

  if (btnText) btnText.textContent = '自动识别名称与描述';
  const brand = cleanHost.split('.')[0];
  const fmtBrand = brand ? brand.charAt(0).toUpperCase() + brand.slice(1) : '站点';
  if (forceOverwrite || !hasTitle) titleInput.value = `${fmtBrand} 官方平台`;
  if (forceOverwrite || !hasDesc) descInput.value = `${fmtBrand} (${cleanHost}) 在线创作工具与数字资源平台`;
}
