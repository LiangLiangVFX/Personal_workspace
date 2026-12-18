/* 工具：字数统计 & 文本按行去重 */
import { escapeHtml } from '../../shared/url-utils.js';
import { icon } from '../../shared/svg-icons.js';

export const title = '字数统计 & 文本按行去重工具';

function updateTextStats() {
  const val = document.getElementById('textToolInput')?.value || '';
  const set = (id, v) => {
    const e = document.getElementById(id);
    if (e) e.textContent = v;
  };
  set('stTotal', val.length);
  set('stCN', (val.match(/[\u4e00-\u9fa5]/g) || []).length);
  set('stEN', (val.trim().match(/[a-zA-Z0-9_]+/g) || []).length);
  set('stLines', val ? val.split(/\r?\n/).length : 0);
}

export function mount(container, ctx) {
  container.innerHTML = `
    <div data-tool-root class="space-y-3">
      <textarea id="textToolInput" rows="7" placeholder="在此输入或粘贴文本、Prompt 提示词..." class="w-full p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs focus:outline-none focus:border-indigo-500">${escapeHtml(ctx.toolSessionCache.text)}</textarea>
      <div class="grid grid-cols-4 gap-2 text-center text-xs">
        <div class="p-2.5 rounded-xl bg-slate-100 dark:bg-slate-800"><div class="text-slate-400">总字符</div><div id="stTotal" class="text-base font-extrabold font-mono theme-text">0</div></div>
        <div class="p-2.5 rounded-xl bg-slate-100 dark:bg-slate-800"><div class="text-slate-400">中文字数</div><div id="stCN" class="text-base font-extrabold font-mono text-purple-500">0</div></div>
        <div class="p-2.5 rounded-xl bg-slate-100 dark:bg-slate-800"><div class="text-slate-400">英文单词</div><div id="stEN" class="text-base font-extrabold font-mono text-cyan-500">0</div></div>
        <div class="p-2.5 rounded-xl bg-slate-100 dark:bg-slate-800"><div class="text-slate-400">总行数</div><div id="stLines" class="text-base font-extrabold font-mono text-emerald-500">0</div></div>
      </div>
      <div class="flex flex-wrap gap-2">
        <button type="button" data-tool-btn="text-dedup" class="px-4 py-2 rounded-xl theme-solid-bg text-white text-xs font-semibold">${icon('broom')} 按行去重并清理空行</button>
        <button type="button" data-tool-btn="text-copy" class="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold">${icon('copy')} 复制文本</button>
      </div>
    </div>`;

  const root = container.firstElementChild;
  root.addEventListener('input', e => {
    if (e.target.id === 'textToolInput') {
      ctx.toolSessionCache.text = e.target.value;
      updateTextStats();
    }
  });
  root.addEventListener('click', e => {
    const btn = e.target.closest('[data-tool-btn]');
    if (!btn) return;
    const act = btn.getAttribute('data-tool-btn');
    if (act === 'text-dedup') {
      const el = document.getElementById('textToolInput');
      if (el) {
        el.value = Array.from(new Set(el.value.split(/\r?\n/).map(s => s.trim()).filter(Boolean))).join('\n');
        ctx.toolSessionCache.text = el.value;
        updateTextStats();
        ctx.showToast('🧹 已按行去重');
      }
    } else if (act === 'text-copy') {
      navigator.clipboard.writeText(document.getElementById('textToolInput')?.value || '');
      ctx.showToast('📋 已复制文本');
    }
  });
  updateTextStats();
}
