/* ==========================================================================
   个人效率工作台 — Manifest V3 后台服务入口 (v13.0 · ES Module)
   按职责域拆分至 js/background/*：
     - workspace.js  工具栏图标单实例启动 / 聚焦工作台
     - quick-save.js 右键菜单 / Alt+S 收藏、自动归类、元数据补抓与图标缓存
     - omnibox.js    地址栏 ws 拼音/多词直搜书签
     - link-check.js 后台真实状态码四级死链体检
     - sync.js       GitHub 私有 Gist 双文件推送 + 冲突检测 + Alarms 退避补推
   ========================================================================== */

import { openOrFocusWorkspace } from './js/background/workspace.js';
import { registerContextMenus, bindQuickSaveListeners } from './js/background/quick-save.js';
import { bindOmniboxListeners } from './js/background/omnibox.js';
import { bindLinkCheckPort } from './js/background/link-check.js';
import { bindSyncListeners } from './js/background/sync.js';
import { getDiagnostics, setDiagnosticContext } from './js/shared/diagnostics.js';

// 后台 Service Worker 上下文日志来源标记
setDiagnosticContext('background');

// 对外导出保持与旧版 background.js 100% 兼容
export { openOrFocusWorkspace } from './js/background/workspace.js';
export { inferSpaceAndGroup, quickSaveUrl, registerContextMenus } from './js/background/quick-save.js';
export { probeLinkStatus } from './js/background/link-check.js';
export { executeBackgroundPush, triggerBackgroundPush, resolveBackgroundToken } from './js/background/sync.js';

chrome.action.onClicked.addListener(() => openOrFocusWorkspace());
bindQuickSaveListeners();
bindOmniboxListeners();
bindLinkCheckPort();
bindSyncListeners({ onInstalled: registerContextMenus });

// 轻量只读消息：页面导出诊断报告时拉取后台环形缓冲区日志（已脱敏）
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === 'GET_BG_DIAGNOSTICS') {
    sendResponse({ ok: true, logs: getDiagnostics() });
    return true;
  }
});
