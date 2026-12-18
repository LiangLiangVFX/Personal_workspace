/* 工具：JSON 格式化 / 压缩 / 校验 */
import { escapeHtml } from '../../shared/url-utils.js';
import { icon } from '../../shared/svg-icons.js';

export const title = 'JSON 格式化 / 压缩 / 校验器';

function runJsonTool(mode, ctx) {
  const el = document.getElementById('jsonInput');
  const status = document.getElementById('jsonStatus');
  if (!el) return;
  if (mode === 'copy') {
    navigator.clipboard.writeText(el.value);
    ctx.showToast('📋 JSON 已复制');
    return;
  }
  try {
    const obj = JSON.parse(el.value);
    el.value = mode === 'pretty' ? JSON.stringify(obj, null, 2) : JSON.stringify(obj);
    ctx.toolSessionCache.json = el.value;
    status.innerHTML = `${icon('check-circle')} JSON 校验通过`;
    status.className = 'text-xs font-mono text-emerald-500';
  } catch (err) {
    status.innerHTML = `${icon('x-circle')} 语法错误: ${escapeHtml(err.message)}`;
    status.className = 'text-xs font-mono text-rose-500';
  }
}

export function mount(container, ctx) {
  container.innerHTML = `
    <div data-tool-root class="space-y-3">
      <textarea id="jsonInput" rows="8" placeholder="在此粘贴 JSON 字符串（关闭弹窗自动暂存）..." class="w-full p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-xs focus:outline-none focus:border-indigo-500">${escapeHtml(ctx.toolSessionCache.json)}</textarea>
      <div class="flex flex-wrap gap-2">
        <button type="button" data-tool-btn="json-pretty" class="px-4 py-2 rounded-xl theme-solid-bg text-white text-xs font-semibold">${icon('sparkle')} 格式化美化</button>
        <button type="button" data-tool-btn="json-minify" class="px-4 py-2 rounded-xl bg-slate-200 dark:bg-slate-800 text-xs font-semibold">${icon('package')} 压缩为单行</button>
        <button type="button" data-tool-btn="json-copy" class="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold">${icon('copy')} 复制结果</button>
      </div>
      <div id="jsonStatus" class="text-xs font-mono text-slate-400">等待输入...</div>
    </div>`;

  const root = container.firstElementChild;
  root.addEventListener('input', e => {
    if (e.target.id === 'jsonInput') ctx.toolSessionCache.json = e.target.value;
  });
  root.addEventListener('click', e => {
    const btn = e.target.closest('[data-tool-btn]');
    if (!btn) return;
    const act = btn.getAttribute('data-tool-btn');
    if (act === 'json-pretty') runJsonTool('pretty', ctx);
    else if (act === 'json-minify') runJsonTool('minify', ctx);
    else if (act === 'json-copy') runJsonTool('copy', ctx);
  });
}
