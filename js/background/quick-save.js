/* ==========================================================================
   后台域：右键菜单 / Alt+S 快捷收藏、自动归类、标题描述补抓与图标缓存
   ========================================================================== */

import { KEYS, MAX_SYNC_ICON_LENGTH } from '../shared/constants.js';
import { generateId, canonicalUrlKey, isPrivateOrLocalUrl } from '../shared/url-utils.js';
import { fetchWithTimeout } from '../shared/net.js';
import { putIcon } from '../app/icon-db.js';
import { logEvent } from '../shared/diagnostics.js';
import { triggerBackgroundPush } from './sync.js';

export const QUICK_SAVE_PARENT_ID = 'ws-quick-save-parent';
export const QUICK_SAVE_MENUS = [
  { id: 'ws-qs-auto',     title: '收藏到首页', space: 'auto', pin: false },
  { id: 'ws-qs-pin',      title: '收藏并置顶到首页', space: 'auto', pin: true },
  { id: 'ws-qs-ai',       title: '存入 AI 创作', space: 'ai', pin: false },
  { id: 'ws-qs-cg',       title: '存入 CG & 3D', space: 'cg', pin: false },
  { id: 'ws-qs-media',    title: '存入媒体设计', space: 'media', pin: false },
  { id: 'ws-qs-software', title: '存入软件运维', space: 'software', pin: false }
];

const DEFAULT_GROUP_BY_SPACE = {
  ai: '🧠 对话与搜索',
  cg: '🎮 UE5 与实时特效',
  media: '🔥 社区与工作台',
  software: '💻 绿色软件与脚本'
};

const AUTO_CLASSIFY_RULES = [
  {
    match: /(openai|chatgpt|gemini|claude|deepseek|kimi|perplexity|civitai|liblib|comfyui|huggingface|flux|pixverse|heygen|fish\.audio|siliconflow|coze|ai\b)/i,
    space: 'ai',
    subRules: [
      { match: /(civitai|liblib|comfyui|flux|krea|openart|prompt|stability|upscal)/i, group: '🎨 绘画与 ComfyUI' },
      { match: /(video|pixverse|heygen|domoai|audio|podcast|tts|swapface)/i, group: '🎬 视频与音频' }
    ],
    defaultGroup: '🧠 对话与搜索'
  },
  {
    match: /(unreal|ue5|fab\.com|artstation|cgtrader|sketchfab|kitbash|daz3d|polyhaven|ambientcg|hdri|pbr|cgpersia|vfx|blender|houdini|3d)/i,
    space: 'cg',
    subRules: [
      { match: /(polyhaven|ambientcg|texture|hdri|pbr)/i, group: '🌍 PBR 材质与 HDRI' },
      { match: /(unreal|ue5|fab\.com|vfx|niagara|magesbox)/i, group: '🎮 UE5 与实时特效' }
    ],
    defaultGroup: '🧊 3D 模型与扫描'
  },
  {
    match: /(github\.com|vercel|cloudflare|namesilo|qiniu|dogecloud|wordpress|clash|vpn|ghxi|repack|download)/i,
    space: 'software',
    subRules: [
      { match: /(vercel|cloudflare|namesilo|qiniu|dogecloud|pagespeed|wordpress)/i, group: '🌐 建站与云服务' }
    ],
    defaultGroup: '💻 绿色软件与脚本'
  }
];

export function inferSpaceAndGroup(url, title) {
  const str = `${url} ${title}`.toLowerCase();
  for (const rule of AUTO_CLASSIFY_RULES) {
    if (!rule.match.test(str)) continue;
    const matchedSub = rule.subRules?.find(sub => sub.match.test(str));
    return { space: rule.space, group: matchedSub ? matchedSub.group : rule.defaultGroup };
  }
  return { space: 'media', group: '🔥 社区与工作台' };
}

function flashBadge(text, color) {
  chrome.action.setBadgeBackgroundColor({ color });
  chrome.action.setBadgeText({ text });
  setTimeout(() => chrome.action.setBadgeText({ text: '' }), 2200);
}

let storageWriteQueue = Promise.resolve();
function enqueueStorageMutation(task) {
  const next = storageWriteQueue.then(task, task);
  storageWriteQueue = next.catch(() => {});
  return next;
}

export function registerContextMenus() {
  chrome.contextMenus.removeAll(() => {
    void chrome.runtime.lastError;
    chrome.contextMenus.create({
      id: QUICK_SAVE_PARENT_ID,
      title: '收藏到效率工作台',
      contexts: ['page', 'link']
    }, () => void chrome.runtime.lastError);
    QUICK_SAVE_MENUS.forEach(item => {
      chrome.contextMenus.create({
        id: item.id,
        parentId: QUICK_SAVE_PARENT_ID,
        title: item.title,
        contexts: ['page', 'link']
      }, () => void chrome.runtime.lastError);
    });
  });
}

async function enrichSavedBookmarkMetadata(bmId, rawUrl, fallbackDesc, isRawUrlTitle) {
  try {
    if (isPrivateOrLocalUrl(rawUrl)) return;

    const res = await fetchWithTimeout(`https://api.microlink.io/?url=${encodeURIComponent(rawUrl)}`, { cache: 'no-store' }, 6500);
    if (!res.ok) return;
    const json = await res.json();
    if (!json || json.status !== 'success' || !json.data) return;

    const fetchedTitle = (json.data.title || '').trim();
    const fetchedDesc = (json.data.description || '').trim();
    if (!fetchedDesc && (!isRawUrlTitle || !fetchedTitle)) return;

    await enqueueStorageMutation(async () => {
      const saved = await chrome.storage.local.get([KEYS.bookmarks, KEYS.pendingSaves]);

      const patchList = list => {
        if (!Array.isArray(list)) return false;
        const item = list.find(b => b.id === bmId);
        if (!item) return false;
        let changed = false;
        if (fetchedDesc && item.desc === fallbackDesc) {
          item.desc = fetchedDesc.length > 92 ? fetchedDesc.slice(0, 92) + '...' : fetchedDesc;
          changed = true;
        }
        if (isRawUrlTitle && fetchedTitle) {
          item.title = fetchedTitle.length > 44 ? fetchedTitle.slice(0, 44) : fetchedTitle;
          changed = true;
        }
        if (changed) item.updatedAt = Date.now();
        return changed;
      };

      if (patchList(saved[KEYS.bookmarks])) {
        await chrome.storage.local.set({
          [KEYS.bookmarks]: saved[KEYS.bookmarks],
          [KEYS.updatedAt]: Date.now()
        });
        triggerBackgroundPush(false);
      } else if (patchList(saved[KEYS.pendingSaves])) {
        await chrome.storage.local.set({ [KEYS.pendingSaves]: saved[KEYS.pendingSaves] });
      }
    });
  } catch {}
}

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

async function fetchIconAsDataUrlInBg(url) {
  const res = await fetchWithTimeout(url, { cache: 'no-store' }, 5000);
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const blob = await res.blob();
  if (!blob || blob.size < 60) throw new Error('empty');
  const mime = (blob.type || '').toLowerCase();
  if (mime && !mime.startsWith('image/') && !mime.includes('icon') && mime !== 'application/octet-stream') {
    throw new Error('not-image');
  }
  if (mime.includes('svg') && blob.size <= 8192) {
    const svgData = `data:image/svg+xml;base64,${arrayBufferToBase64(await blob.arrayBuffer())}`;
    if (svgData.length <= MAX_SYNC_ICON_LENGTH) return svgData;
  }
  if (typeof createImageBitmap === 'function' && typeof OffscreenCanvas === 'function') {
    const bmp = await createImageBitmap(blob);
    try {
      if (bmp.width < 16 || bmp.height < 16) throw new Error('too-small');
      const scale = Math.min(1, 48 / Math.max(bmp.width, bmp.height));
      const w = Math.max(16, Math.round(bmp.width * scale));
      const h = Math.max(16, Math.round(bmp.height * scale));
      const canvas = new OffscreenCanvas(w, h);
      const ctx = canvas.getContext('2d');
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(bmp, 0, 0, w, h);
      const webpBlob = await canvas.convertToBlob({ type: 'image/webp', quality: 0.80 });
      const dataUrl = `data:image/webp;base64,${arrayBufferToBase64(await webpBlob.arrayBuffer())}`;
      if (dataUrl.length <= MAX_SYNC_ICON_LENGTH) return dataUrl;
      const smallBlob = await canvas.convertToBlob({ type: 'image/webp', quality: 0.65 });
      return `data:image/webp;base64,${arrayBufferToBase64(await smallBlob.arrayBuffer())}`;
    } finally {
      bmp.close();
    }
  }
  if (blob.size <= 8192) {
    return `data:${mime || 'image/png'};base64,${arrayBufferToBase64(await blob.arrayBuffer())}`;
  }
  throw new Error('too-large');
}

async function cacheQuickSaveIconBg(bmId, rawUrl, favIconUrl = '') {
  let host = '';
  try { host = new URL(rawUrl).hostname.toLowerCase(); } catch {}
  const isPrivate = isPrivateOrLocalUrl(host);

  const orderedTry = [];
  if (favIconUrl && /^https?:\/\//i.test(favIconUrl)) orderedTry.push(favIconUrl);
  orderedTry.push(chrome.runtime.getURL(`/_favicon/?pageUrl=${encodeURIComponent(rawUrl)}&size=64`));
  if (!isPrivate) {
    const ts = Date.now();
    orderedTry.push(
      `https://www.google.com/s2/favicons?domain=${host}&sz=128&_t=${ts}`,
      `https://api.iowen.cn/favicon/${host}.png?_t=${ts}`,
      `https://favicon.im/${host}?larger=true&_t=${ts}`
    );
  }

  let dataUrl = '';
  for (const src of orderedTry) {
    try {
      dataUrl = await fetchIconAsDataUrlInBg(src);
      if (dataUrl) break;
    } catch {}
  }
  if (!dataUrl) return;

  const iconKey = `custom:${bmId}`;
  await putIcon(iconKey, dataUrl, 'custom', Date.now());

  await enqueueStorageMutation(async () => {
    const saved = await chrome.storage.local.get([KEYS.bookmarks, KEYS.pendingSaves]);
    const patchList = list => {
      if (!Array.isArray(list)) return false;
      const item = list.find(b => b.id === bmId);
      if (!item) return false;
      item.iconKey = iconKey;
      item.iconUpdatedAt = Date.now();
      delete item.customIcon;
      item.updatedAt = Date.now();
      return true;
    };

    if (patchList(saved[KEYS.bookmarks])) {
      await chrome.storage.local.set({
        [KEYS.bookmarks]: saved[KEYS.bookmarks],
        [KEYS.updatedAt]: Date.now()
      });
      triggerBackgroundPush(false);
    } else if (patchList(saved[KEYS.pendingSaves])) {
      await chrome.storage.local.set({ [KEYS.pendingSaves]: saved[KEYS.pendingSaves] });
    }
  });
}

export async function quickSaveUrl(rawUrl, rawTitle = '', favIconUrl = '', opts = {}) {
  if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) {
    flashBadge('!', '#f43f5e');
    return;
  }

  let host = '';
  try { host = new URL(rawUrl).hostname.replace(/^www\./, ''); } catch {}
  const isRawUrlTitle = !rawTitle || /^https?:\/\//i.test(rawTitle.trim());
  const cleanTitle = (rawTitle || host || '新建书签').trim().slice(0, 48);

  const actionResult = await enqueueStorageMutation(async () => {
    const saved = await chrome.storage.local.get([
      KEYS.bookmarks, KEYS.spaceGroups, KEYS.pendingSaves, KEYS.initialized, KEYS.tombstones
    ]);
    const list = Array.isArray(saved[KEYS.bookmarks]) ? saved[KEYS.bookmarks] : [];
    const groups = (saved[KEYS.spaceGroups] && typeof saved[KEYS.spaceGroups] === 'object') ? saved[KEYS.spaceGroups] : {};
    const tombstones = (saved[KEYS.tombstones] && typeof saved[KEYS.tombstones] === 'object') ? { ...saved[KEYS.tombstones] } : {};
    const isInitialized = !!saved[KEYS.initialized] || list.length > 0;

    let { space, group } = inferSpaceAndGroup(rawUrl, cleanTitle);
    if (opts.space && opts.space !== 'auto' && DEFAULT_GROUP_BY_SPACE[opts.space]) {
      space = opts.space;
      group = (Array.isArray(groups[space]) && groups[space][0]) || DEFAULT_GROUP_BY_SPACE[space];
    }

    const nowTs = Date.now();
    const newKey = canonicalUrlKey(rawUrl);
    if (newKey in tombstones) delete tombstones[newKey];

    const existing = list.find(b => canonicalUrlKey(b.url) === newKey);
    if (existing) {
      existing.quickSavedAt = nowTs;
      existing.updatedAt = nowTs;
      if (opts.pin) existing.pinned = true;
      await chrome.storage.local.set({
        [KEYS.bookmarks]: list,
        [KEYS.tombstones]: tombstones,
        [KEYS.updatedAt]: nowTs,
        [KEYS.lastQuickSave]: { title: existing.title, space: existing.space, group: existing.group, existed: true, savedAt: nowTs }
      });
      return {
        existed: true,
        bmId: existing.id,
        needIconCache: !existing.iconKey && (!existing.customIcon || /^https?:\/\//i.test(existing.customIcon))
      };
    }

    const fallbackDesc = `${cleanTitle} (${host || 'Web'}) 快速收藏站点`;
    const newBm = {
      id: generateId('bm'),
      space,
      group,
      title: cleanTitle,
      url: rawUrl,
      desc: fallbackDesc,
      quickSavedAt: nowTs,
      updatedAt: nowTs,
      ...(opts.pin ? { pinned: true } : {}),
      ...(favIconUrl && /^https?:\/\//i.test(favIconUrl) ? { customIcon: favIconUrl } : {})
    };

    if (!isInitialized && list.length === 0) {
      const pending = Array.isArray(saved[KEYS.pendingSaves]) ? saved[KEYS.pendingSaves] : [];
      pending.unshift(newBm);
      await chrome.storage.local.set({
        [KEYS.pendingSaves]: pending,
        [KEYS.tombstones]: tombstones,
        [KEYS.lastQuickSave]: { title: cleanTitle, space, group, existed: false, savedAt: nowTs }
      });
      return { existed: false, pendingOnly: true, bmId: newBm.id, fallbackDesc };
    }

    list.unshift(newBm);
    if (!Array.isArray(groups[space])) groups[space] = [];
    if (!groups[space].includes(group)) groups[space].push(group);

    await chrome.storage.local.set({
      [KEYS.bookmarks]: list,
      [KEYS.spaceGroups]: groups,
      [KEYS.tombstones]: tombstones,
      [KEYS.updatedAt]: nowTs,
      [KEYS.initialized]: true,
      [KEYS.lastQuickSave]: { title: cleanTitle, space, group, existed: false, savedAt: nowTs }
    });
    return { existed: false, pendingOnly: false, bmId: newBm.id, fallbackDesc };
  });

  if (!actionResult) return;

  if (actionResult.existed) {
    flashBadge('已存', '#f59e0b');
    triggerBackgroundPush(false);
    if (actionResult.needIconCache) {
      cacheQuickSaveIconBg(actionResult.bmId, rawUrl, favIconUrl);
    }
    return;
  }

  flashBadge('✓', '#10b981');
  logEvent('quick-save', '快捷收藏成功', { level: 'info', meta: { url: rawUrl, space: opts.space || 'auto' } });
  if (!actionResult.pendingOnly) {
    triggerBackgroundPush(false);
  }
  enrichSavedBookmarkMetadata(actionResult.bmId, rawUrl, actionResult.fallbackDesc, isRawUrlTitle);
  cacheQuickSaveIconBg(actionResult.bmId, rawUrl, favIconUrl);
}

export function bindQuickSaveListeners() {
  chrome.contextMenus.onClicked.addListener((info, tab) => {
    const menuCfg = QUICK_SAVE_MENUS.find(m => m.id === info.menuItemId);
    if (!menuCfg) return;
    const url = info.linkUrl || info.pageUrl || tab?.url || '';
    const title = info.linkUrl ? (info.selectionText || info.linkUrl) : (tab?.title || '');
    const icon = info.linkUrl ? '' : (tab?.favIconUrl || '');
    quickSaveUrl(url, title, icon, { space: menuCfg.space, pin: menuCfg.pin });
  });

  chrome.commands.onCommand.addListener(async command => {
    if (command !== 'quick-save-tab') return;
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.url) quickSaveUrl(tab.url, tab.title || '', tab.favIconUrl || '', { space: 'auto', pin: false });
  });
}
