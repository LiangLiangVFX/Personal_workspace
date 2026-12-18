/* 工具：Prompt / 参数片段库（变量模板，支持跨端墓碑同步） */
import { escapeHtml, generateId } from '../../shared/url-utils.js';
import { KEYS } from '../../shared/constants.js';
import { prunePrompts } from '../../shared/net.js';
import { state } from '../state.js';
import { markLocalChangeAndSync, writeStoreInternal } from '../storage.js';
import { icon } from '../../shared/svg-icons.js';

export const title = 'Prompt / 参数片段库（变量模板）';
export const PROMPT_CATEGORIES = ['AI 绘画', 'LLM 提示词', 'UE5 控制台命令', 'FFmpeg 常用参数', '其他'];

let selectedId = null;
let filterCategory = '全部';

/** 识别模板中的 {{变量名}} 占位符（去重，保持出现顺序） */
export function extractTemplateVars(content) {
  const out = [];
  const seen = new Set();
  const re = /\{\{\s*([^{}]+?)\s*\}\}/g;
  const text = String(content || '');
  let m;
  while ((m = re.exec(text)) !== null) {
    const name = m[1].trim();
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(name);
  }
  return out;
}

/** 用变量值替换 {{变量名}}；未填写的变量保留占位符原样 */
export function fillTemplate(content, values = {}) {
  const lower = {};
  Object.keys(values || {}).forEach(k => { lower[k.toLowerCase()] = values[k]; });
  return String(content || '').replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (match, name) => {
    const key = String(name).trim();
    const val = values[key] !== undefined ? values[key] : lower[key.toLowerCase()];
    return val !== undefined && String(val).trim() !== '' ? String(val) : match;
  });
}

export function mount(container, ctx) {
  if (!Array.isArray(state.prompts)) state.prompts = [];

  const visiblePrompts = () => state.prompts.filter(p => !p.deleted);
  const allCategories = () => {
    const set = new Set(PROMPT_CATEGORIES);
    visiblePrompts().forEach(p => { if (p.category) set.add(p.category); });
    return Array.from(set);
  };
  const getSelected = () => visiblePrompts().find(p => p.id === selectedId) || null;

  const persist = () => {
    state.prompts = prunePrompts(state.prompts);
    writeStoreInternal({ [KEYS.prompts]: state.prompts });
    markLocalChangeAndSync();
  };

  const render = () => {
    const cats = allCategories();
    if (filterCategory !== '全部' && !cats.includes(filterCategory)) filterCategory = '全部';
    const list = visiblePrompts().filter(p => filterCategory === '全部' || p.category === filterCategory);
    if (!getSelected() && list.length > 0) selectedId = list[0].id;
    const current = getSelected();

    container.innerHTML = `
      <div data-tool-root class="space-y-3 text-xs">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <label class="text-slate-400">分类筛选</label>
            <select id="plFilter" class="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs">
              <option value="全部">全部 (${visiblePrompts().length})</option>
              ${cats.map(c => `<option value="${escapeHtml(c)}" ${c === filterCategory ? 'selected' : ''}>${escapeHtml(c)}</option>`).join('')}
            </select>
          </div>
          <button type="button" id="plNewBtn" class="px-3 py-1.5 rounded-lg theme-solid-bg text-white font-semibold">＋ 新建片段</button>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-5 gap-3 min-h-[320px]">
          <div class="sm:col-span-2 space-y-1.5 max-h-80 overflow-y-auto pr-1">
            ${list.length === 0
              ? `<div class="h-full min-h-[280px] p-4 rounded-xl bg-slate-100 dark:bg-slate-800/70 flex items-center justify-center text-center text-slate-400 leading-relaxed">暂无片段，点击右上角新建</div>`
              : list.map(p => `
                  <button type="button" data-pl-select="${escapeHtml(p.id)}" class="w-full text-left p-2.5 rounded-xl border transition ${p.id === selectedId ? 'theme-badge border-indigo-500/40 font-semibold' : 'bg-slate-100/80 dark:bg-slate-800/60 border-slate-200/70 dark:border-slate-700/70 hover:bg-slate-200/60 dark:hover:bg-slate-800'}">
                    <div class="flex items-center justify-between gap-2">
                      <span class="truncate">${escapeHtml(p.title || '未命名片段')}</span>
                      <span class="text-[10px] font-mono text-slate-400 shrink-0">${escapeHtml(p.category || '其他')}</span>
                    </div>
                    <div class="text-[10px] text-slate-400 truncate mt-0.5">${escapeHtml((p.content || '').replace(/\s+/g, ' ').slice(0, 48))}</div>
                  </button>
                `).join('')}
          </div>
          <div class="sm:col-span-3 space-y-2.5">
            ${current ? `
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label class="block text-slate-400 mb-1">片段标题</label>
                  <input type="text" id="plTitle" value="${escapeHtml(current.title || '')}" class="field-input text-xs" placeholder="例如：ComfyUI 人像提示词模板">
                </div>
                <div>
                  <label class="block text-slate-400 mb-1">分类</label>
                  <input type="text" id="plCategory" list="plCatList" value="${escapeHtml(current.category || '其他')}" class="field-input text-xs">
                  <datalist id="plCatList">${cats.map(c => `<option value="${escapeHtml(c)}"></option>`).join('')}</datalist>
                </div>
              </div>
              <div>
                <label class="block text-slate-400 mb-1">模板内容（使用 <span class="font-mono">{{变量名}}</span> 定义占位符）</label>
                <textarea id="plContent" rows="5" class="field-input text-xs font-mono" placeholder="例如：masterpiece, {{subject}}, {{style}}, 8k">${escapeHtml(current.content || '')}</textarea>
              </div>
              <div class="p-2.5 rounded-xl bg-slate-100/80 dark:bg-slate-800/60 space-y-2">
                <div class="font-bold text-[11px]">变量填充</div>
                <div id="plVars" class="grid grid-cols-1 sm:grid-cols-2 gap-2"></div>
              </div>
              <div>
                <div class="flex items-center justify-between mb-1">
                  <label class="text-slate-400">成品预览</label>
                  <button type="button" id="plCopyBtn" class="px-3 py-1 rounded-lg bg-emerald-600 text-white font-semibold">${icon('copy')} 复制成品</button>
                </div>
                <pre id="plPreview" class="p-2.5 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-[11px] whitespace-pre-wrap break-words max-h-32 overflow-y-auto"></pre>
              </div>
              <div class="flex justify-between gap-2 pt-1">
                <button type="button" id="plDeleteBtn" class="px-3 py-1.5 rounded-lg bg-rose-500/10 text-rose-500 hover:bg-rose-500 hover:text-white font-semibold transition">${icon('trash')} 删除片段</button>
                <button type="button" id="plSaveBtn" class="px-4 py-1.5 rounded-lg theme-solid-bg text-white font-semibold">${icon('save')} 保存片段</button>
              </div>
            ` : `
              <div class="h-full min-h-[280px] p-8 rounded-xl bg-slate-100 dark:bg-slate-800/70 flex items-center justify-center text-center text-slate-400 leading-relaxed">选择左侧片段进行编辑，或新建一个模板</div>
            `}
          </div>
        </div>
      </div>`;

    const root = container.firstElementChild;

    const readVarValues = () => {
      const values = {};
      root.querySelectorAll('[data-pl-var]').forEach(inp => { values[inp.getAttribute('data-pl-var')] = inp.value; });
      return values;
    };

    const refreshPreview = () => {
      const contentEl = root.querySelector('#plContent');
      const previewEl = root.querySelector('#plPreview');
      if (!contentEl || !previewEl) return;
      previewEl.textContent = fillTemplate(contentEl.value, readVarValues());
    };

    const rebuildVars = () => {
      const contentEl = root.querySelector('#plContent');
      const varsWrap = root.querySelector('#plVars');
      if (!contentEl || !varsWrap) return;
      const prev = {};
      varsWrap.querySelectorAll('[data-pl-var]').forEach(inp => { prev[inp.getAttribute('data-pl-var').toLowerCase()] = inp.value; });
      const vars = extractTemplateVars(contentEl.value);
      varsWrap.innerHTML = vars.length === 0
        ? `<div class="text-[11px] text-slate-400 sm:col-span-2">未检测到 {{变量}} 占位符；可在正文中使用 {{变量名}} 定义动态参数。</div>`
        : vars.map(name => `
            <div>
              <label class="block text-[11px] text-slate-400 mb-1">${escapeHtml(name)}</label>
              <input type="text" data-pl-var="${escapeHtml(name)}" value="${escapeHtml(prev[name.toLowerCase()] || '')}" class="field-input text-xs" placeholder="填写 ${escapeHtml(name)}">
            </div>
          `).join('');
      refreshPreview();
    };

    root.addEventListener('click', e => {
      const selBtn = e.target.closest('[data-pl-select]');
      if (selBtn) {
        selectedId = selBtn.getAttribute('data-pl-select');
        render();
        return;
      }
      if (e.target.closest('#plNewBtn')) {
        const newPrompt = {
          id: generateId('pm'),
          title: '新片段',
          category: filterCategory === '全部' ? 'AI 绘画' : filterCategory,
          content: '',
          updatedAt: Date.now(),
          deleted: false
        };
        state.prompts.unshift(newPrompt);
        selectedId = newPrompt.id;
        persist();
        render();
        return;
      }
      if (e.target.closest('#plSaveBtn')) {
        const target = state.prompts.find(p => p.id === selectedId && !p.deleted);
        if (!target) return;
        target.title = (root.querySelector('#plTitle')?.value || '').trim() || '未命名片段';
        target.category = (root.querySelector('#plCategory')?.value || '').trim() || '其他';
        target.content = root.querySelector('#plContent')?.value || '';
        target.updatedAt = Date.now();
        persist();
        ctx.showToast('💾 片段已保存');
        render();
        return;
      }
      if (e.target.closest('#plCopyBtn')) {
        refreshPreview();
        const text = root.querySelector('#plPreview')?.textContent || '';
        navigator.clipboard.writeText(text);
        ctx.showToast('📋 已复制成品文本');
        return;
      }
      if (e.target.closest('#plDeleteBtn')) {
        const target = state.prompts.find(p => p.id === selectedId && !p.deleted);
        if (!target) return;
        target.deleted = true;
        target.updatedAt = Date.now();
        selectedId = null;
        persist();
        ctx.showToast('🗑️ 已删除片段');
        render();
      }
    });

    root.addEventListener('change', e => {
      if (e.target.id === 'plFilter') {
        filterCategory = e.target.value;
        render();
      }
    });

    root.addEventListener('input', e => {
      if (e.target.id === 'plContent') rebuildVars();
      else if (e.target.hasAttribute('data-pl-var')) refreshPreview();
    });

    rebuildVars();
  };

  render();
}
