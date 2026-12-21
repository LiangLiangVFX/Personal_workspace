/* ==========================================================================
   书签死链体检：后台长连接 / 非扩展降级探测、并发调度与四级结果分级
   ========================================================================== */

import { escapeHtml, isPrivateOrLocalUrl, sanitizeUrl } from '../../shared/url-utils.js';
import { IS_EXTENSION, state } from '../state.js';
import { showToast } from '../ui-utils.js';
import { icon } from '../../shared/svg-icons.js';

export const LINK_CHECK_ORIGINS = ['https://*/*', 'http://*/*'];

let linkCheckStoppedRenderer = null;

export function abortRunningLinkCheck() {
  const renderStopped = linkCheckStoppedRenderer;
  linkCheckStoppedRenderer = null;
  if (state.activeLinkCheckPort) {
    try { state.activeLinkCheckPort.postMessage({ type: 'ABORT' }); } catch {}
    try { state.activeLinkCheckPort.disconnect(); } catch {}
    state.activeLinkCheckPort = null;
  }
  if (state.linkCheckAbortController) {
    state.linkCheckAbortController.abort();
    state.linkCheckAbortController = null;
  }
  if (renderStopped) {
    try { renderStopped(); } catch {}
  }
}

export function closeDataCenterModal() {
  abortRunningLinkCheck();
  document.getElementById('dataCenterModal')?.classList.add('hidden');
}

// 四级真实状态码死链体检（扩展模式通过后台 Service Worker + optional_host_permissions 实现）
export async function checkDeadLinks() {
  const box = document.getElementById('duplicateReportBox');
  if (!box) return;

  if (state.activeLinkCheckPort || state.linkCheckAbortController) {
    abortRunningLinkCheck();
    showToast('已停止书签连通性体检');
    return;
  }

  let hasFullOriginPerm = false;
  if (IS_EXTENSION && chrome.permissions?.request) {
    try {
      hasFullOriginPerm = await chrome.permissions.request({ origins: LINK_CHECK_ORIGINS });
    } catch {
      hasFullOriginPerm = false;
    }
    if (!hasFullOriginPerm) {
      showToast('⚠️ 未授予全网 HTTP 状态探测权限，请在弹窗中允许后重试');
      return;
    }
  }

  const total = state.bookmarks.length;
  const deadList = [];
  const verifyList = [];
  const slowList = [];
  let skippedCount = 0;
  let checked = 0;

  box.classList.remove('hidden');

  const renderItemRow = (item, level) => {
    let badge = '';
    if (level === 'dead') {
      badge = `<span class="px-1.5 py-0.2 rounded bg-rose-500/10 text-rose-500 border border-rose-500/20 text-[9px] font-mono shrink-0">${escapeHtml(item.reason || '失效')}</span>`;
    } else if (level === 'verify') {
      badge = `<span class="px-1.5 py-0.2 rounded bg-violet-500/10 text-violet-500 dark:text-violet-300 border border-violet-500/20 text-[9px] font-mono shrink-0">${escapeHtml(item.reason || '需复核')}</span>`;
    } else {
      badge = `<span class="px-1.5 py-0.2 rounded bg-amber-500/12 text-amber-500 border border-amber-500/25 text-[9px] font-mono shrink-0">${(item.ms / 1000).toFixed(1)}s 较慢</span>`;
    }
    return `
      <div data-dead-row="1" data-dead-level="${level}" class="flex items-center justify-between gap-2 py-1 border-b border-slate-200/40 dark:border-slate-800 last:border-0">
        <div class="min-w-0 flex-1">
          <div class="flex items-center gap-1.5">
            ${badge}
            <span class="font-semibold truncate text-slate-700 dark:text-slate-200">${escapeHtml(item.bm.title)}</span>
          </div>
          <div class="font-mono text-[10px] text-slate-400 truncate">${escapeHtml(item.bm.url)}</div>
        </div>
        <div class="flex items-center gap-1.5 shrink-0">
          <button type="button" data-dead-open-url="${escapeHtml(sanitizeUrl(item.bm.url) || '#')}" class="theme-text hover:underline">验证</button>
          <button type="button" data-dead-del-id="${escapeHtml(item.bm.id)}" class="text-rose-500 hover:underline">删除</button>
        </div>
      </div>
    `;
  };

  const renderProgress = (done = false, modeLabel = '真实 HTTP 状态码探测', stopped = false) => {
    const pct = total ? Math.round((checked / total) * 100) : 100;
    const rows = [
      ...deadList.map(item => renderItemRow(item, 'dead')),
      ...verifyList.map(item => renderItemRow(item, 'verify')),
      ...slowList.map(item => renderItemRow(item, 'slow'))
    ].join('');

    const summaryHtml = `
      <div class="flex flex-wrap gap-1.5 text-[10px] font-mono">
        <span class="px-2 py-0.5 rounded-lg bg-rose-500/10 text-rose-500 border border-rose-500/20">失效/异常 <span id="deadCountBadge">${deadList.length}</span></span>
        <span class="px-2 py-0.5 rounded-lg bg-violet-500/10 text-violet-500 dark:text-violet-300 border border-violet-500/20">拦截需复核 <span id="verifyCountBadge">${verifyList.length}</span></span>
        <span class="px-2 py-0.5 rounded-lg bg-amber-500/12 text-amber-500 border border-amber-500/25">响应较慢 <span id="slowCountBadge">${slowList.length}</span></span>
        <span class="px-2 py-0.5 rounded-lg bg-cyan-500/10 text-cyan-600 dark:text-cyan-300 border border-cyan-500/20">内网跳过 ${skippedCount}</span>
      </div>
    `;

    const titleHtml = stopped
      ? `已停止体检（已探测 ${checked}/${total}，以下为已发现结果）`
      : (done ? '连通性体检完成' : `正在探测 (${checked}/${total} · ${pct}%)…`);
    const titleClass = done && !stopped ? 'text-emerald-500' : (stopped ? 'text-amber-500' : 'theme-text');
    const emptyHtml = rows || (done && !stopped ? `<div class="text-center py-2 text-emerald-500 font-semibold">${icon('check-circle')} 所有可检测书签均正常返回 2xx/3xx 且响应迅速</div>` : '');

    box.innerHTML = `
      <div class="space-y-1.5 pb-1.5 border-b border-slate-200/70 dark:border-slate-700/70">
        <div class="flex items-center justify-between">
          <span class="font-bold ${titleClass}">
            ${titleHtml}
          </span>
          ${!done && !stopped ? `<button type="button" data-dead-stop="1" class="px-2 py-0.5 rounded-lg bg-slate-200 dark:bg-slate-700 text-[10px] font-bold">停止</button>` : ''}
        </div>
        <div class="w-full h-1.5 bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
          <div class="h-full theme-solid-bg rounded-full transition-all" style="width:${pct}%"></div>
        </div>
        ${summaryHtml}
        <div class="text-[10px] text-slate-400">模式：${escapeHtml(modeLabel)}（401/403/429 多为防爬或登录墙，删前请点「验证」复核）</div>
      </div>
      ${emptyHtml}
    `;
  };

  let activeModeLabel = '真实 HTTP 状态码探测';
  linkCheckStoppedRenderer = () => renderProgress(true, activeModeLabel, true);

  if (IS_EXTENSION && chrome.runtime?.connect && hasFullOriginPerm) {
    activeModeLabel = '后台 Service Worker HEAD/GET 真实状态码';
    renderProgress(false, activeModeLabel);
    const port = chrome.runtime.connect({ name: 'ws-link-check' });
    state.activeLinkCheckPort = port;

    port.onMessage.addListener(msg => {
      if (state.activeLinkCheckPort !== port) return;
      if (msg?.type === 'ITEM') {
        checked = msg.checked;
        const lv = msg.result?.level;
        if (lv === 'skipped') skippedCount++;
        else if (lv === 'dead') deadList.push({ bm: msg.bm, ms: msg.result.ms, reason: msg.result.reason });
        else if (lv === 'verify') verifyList.push({ bm: msg.bm, ms: msg.result.ms, reason: msg.result.reason });
        else if (lv === 'slow') slowList.push({ bm: msg.bm, ms: msg.result.ms, reason: msg.result.reason });
        if (checked % 3 === 0 || checked === total) renderProgress(false, activeModeLabel);
      } else if (msg?.type === 'DONE') {
        state.activeLinkCheckPort = null;
        linkCheckStoppedRenderer = null;
        try { port.disconnect(); } catch {}
        renderProgress(true, activeModeLabel);
      }
    });

    port.onDisconnect.addListener(() => {
      if (state.activeLinkCheckPort === port) {
        state.activeLinkCheckPort = null;
        const renderStopped = linkCheckStoppedRenderer;
        linkCheckStoppedRenderer = null;
        if (renderStopped) { try { renderStopped(); } catch {} }
      }
    });

    port.postMessage({
      type: 'START',
      bookmarks: state.bookmarks.map(b => ({ id: b.id, title: b.title, url: b.url }))
    });
    return;
  }

  // 非扩展页面降级兜底
  activeModeLabel = '浏览器受限模式（仅连通性与超时检测）';
  const controller = new AbortController();
  state.linkCheckAbortController = controller;
  renderProgress(false, activeModeLabel);
  const queue = [...state.bookmarks];
  const probeOne = async bm => {
    if (controller.signal.aborted) return;
    if (isPrivateOrLocalUrl(bm.url)) {
      skippedCount++;
    } else {
      const tCtrl = new AbortController();
      const timer = setTimeout(() => tCtrl.abort(), 5500);
      const onParentAbort = () => tCtrl.abort();
      controller.signal.addEventListener('abort', onParentAbort, { once: true });
      const startMs = Date.now();
      try {
        await fetch(bm.url, { mode: 'no-cors', cache: 'no-store', signal: tCtrl.signal });
        const elapsed = Date.now() - startMs;
        if (!controller.signal.aborted && elapsed >= 2800) slowList.push({ bm, ms: elapsed, reason: '较慢' });
      } catch {
        if (!controller.signal.aborted) deadList.push({ bm, ms: Date.now() - startMs, reason: '超时/失败' });
      } finally {
        clearTimeout(timer);
        controller.signal.removeEventListener('abort', onParentAbort);
      }
    }
    checked++;
    if (!controller.signal.aborted && (checked % 4 === 0 || checked === total)) {
      renderProgress(false, activeModeLabel);
    }
  };
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (queue.length > 0 && !controller.signal.aborted) await probeOne(queue.shift());
  }));
  if (state.linkCheckAbortController === controller) {
    state.linkCheckAbortController = null;
    linkCheckStoppedRenderer = null;
    renderProgress(true, activeModeLabel);
  }
}

